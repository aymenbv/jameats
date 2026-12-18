use crate::auth;
use crate::db::{get_db, now_iso};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{PlatformSettings, UserRole};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use wasm_bindgen::JsValue;
use worker::{Cors, D1Database, D1PreparedStatement, Request, Response, Result, RouteContext};

// ---------------------------------------------------------------------------------------------
// Shared SQL fragments
// ---------------------------------------------------------------------------------------------

const VENDOR_COLUMNS: &str = "id, owner_id, name, name_ar, username, description, cuisine, image_url, phone, address, wilaya, is_active, is_verified, delivery_enabled, delivery_radius_km, delivery_price_da, panic_mode, panic_until, commission_rate, subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at";

const COMMISSION_SELECT: &str = "SELECT c.id, c.restaurant_id, r.name AS restaurant_name, r.subscription_tier, c.order_id, o.order_number, c.order_total_da, c.commission_rate, c.amount_da, c.is_paid, c.paid_at, c.created_at FROM commissions c JOIN restaurants r ON r.id = c.restaurant_id LEFT JOIN orders o ON o.id = c.order_id";

const SUBSCRIPTION_SELECT: &str = "SELECT s.id, s.restaurant_id, r.name AS restaurant_name, s.tier, s.price_da, s.status, s.starts_at, s.ends_at, s.created_at FROM subscriptions s LEFT JOIN restaurants r ON r.id = s.restaurant_id";

const REFERRAL_SELECT: &str = "SELECT r.id, r.referrer_id, u1.name AS referrer_name, u1.phone AS referrer_phone, r.referrer_role, r.referred_id, u2.name AS referred_name, u2.phone AS referred_phone, r.reward_type, r.reward_label, r.status, r.reward_claimed_at, r.created_at FROM referrals r LEFT JOIN users u1 ON u1.id = r.referrer_id LEFT JOIN users u2 ON u2.id = r.referred_id";

const SETTINGS_SELECT: &str = "SELECT default_commission_rate, pro_plan_price_da, customer_referral_reward_da, vendor_referral_free_months, maintenance_mode, support_phone, updated_at FROM platform_settings WHERE id = 'default'";

// ---------------------------------------------------------------------------------------------
// Bind / parse helpers
// ---------------------------------------------------------------------------------------------

fn js_str(value: &str) -> JsValue {
    JsValue::from_str(value)
}

fn js_i64(value: i64) -> JsValue {
    JsValue::from_f64(value as f64)
}

fn js_f64(value: f64) -> JsValue {
    JsValue::from_f64(value)
}

fn opt_i64(value: Option<i64>) -> JsValue {
    value.map(js_i64).unwrap_or_else(JsValue::null)
}

fn opt_f64(value: Option<f64>) -> JsValue {
    value.map(js_f64).unwrap_or_else(JsValue::null)
}

fn opt_bool_i64(value: Option<bool>) -> JsValue {
    value
        .map(|b| js_i64(if b { 1 } else { 0 }))
        .unwrap_or_else(JsValue::null)
}

fn opt_str(value: Option<&str>) -> JsValue {
    value.map(js_str).unwrap_or_else(JsValue::null)
}

fn query_param(req: &Request, key: &str) -> Option<String> {
    let url = req.url().ok()?;
    url.query_pairs()
        .find(|(k, _)| k.as_ref() == key)
        .map(|(_, v)| v.into_owned())
}

fn respond<T: Serialize>(result: ApiResult<T>, cors: &Cors, status: u16) -> Result<Response> {
    match result {
        Ok(data) => json_ok(&data, status, cors),
        Err(err) => err.into_response(cors),
    }
}

fn require_admin(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<()> {
    auth::require_role(req, &ctx.env, &[UserRole::Admin]).map(|_| ())
}

// ---------------------------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------------------------

const MILLIS_PER_DAY: u64 = 86_400_000;

fn months_to_millis(months: i64) -> u64 {
    if months <= 0 {
        0
    } else {
        (months as u64) * 30 * MILLIS_PER_DAY
    }
}

fn iso_from_millis(ms: u64) -> String {
    let date = worker::js_sys::Date::new(&JsValue::from_f64(ms as f64));
    date.to_iso_string()
        .as_string()
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

fn millis_from_iso(iso: &str) -> Option<u64> {
    let date = worker::js_sys::Date::new(&JsValue::from_str(iso));
    let millis = date.get_time();
    if millis.is_finite() && millis > 0.0 {
        Some(millis as u64)
    } else {
        None
    }
}

// ---------------------------------------------------------------------------------------------
// D1 row types
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
struct OrderTotalsRow {
    delivered_revenue_da: i64,
    total_orders: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct CommissionAmountRow {
    amount_da: i64,
    is_paid: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct VendorRow {
    id: String,
    owner_id: String,
    name: String,
    name_ar: Option<String>,
    username: String,
    description: Option<String>,
    cuisine: Option<String>,
    image_url: Option<String>,
    phone: Option<String>,
    address: Option<String>,
    wilaya: Option<String>,
    is_active: i64,
    is_verified: i64,
    delivery_enabled: i64,
    delivery_radius_km: f64,
    delivery_price_da: i64,
    panic_mode: i64,
    panic_until: Option<String>,
    commission_rate: f64,
    subscription_tier: String,
    rating: f64,
    review_count: i64,
    pickup_time: i64,
    price_level: i64,
    created_at: String,
    updated_at: Option<String>,
}

/// `pending` = unverified (`is_verified = 0`); `suspended` = verified but inactive; `active` = both.
fn vendor_status(is_active: i64, is_verified: i64) -> &'static str {
    if is_verified == 0 {
        "pending"
    } else if is_active == 0 {
        "suspended"
    } else {
        "active"
    }
}

impl VendorRow {
    fn to_json(&self) -> Value {
        json!({
            "id": &self.id,
            "owner_id": &self.owner_id,
            "name": &self.name,
            "name_ar": &self.name_ar,
            "username": &self.username,
            "description": &self.description,
            "cuisine": &self.cuisine,
            "image_url": &self.image_url,
            "phone": &self.phone,
            "address": &self.address,
            "wilaya": &self.wilaya,
            "is_active": self.is_active != 0,
            "is_verified": self.is_verified != 0,
            "status": vendor_status(self.is_active, self.is_verified),
            "delivery_enabled": self.delivery_enabled != 0,
            "delivery_radius_km": self.delivery_radius_km,
            "delivery_price_da": self.delivery_price_da,
            "panic_mode": self.panic_mode != 0,
            "panic_until": &self.panic_until,
            "commission_rate": self.commission_rate,
            "subscription_tier": &self.subscription_tier,
            "rating": self.rating,
            "review_count": self.review_count,
            "pickup_time": self.pickup_time,
            "price_level": self.price_level,
            "created_at": &self.created_at,
            "updated_at": &self.updated_at,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
struct CommissionRow {
    id: String,
    restaurant_id: String,
    restaurant_name: Option<String>,
    subscription_tier: String,
    order_id: String,
    order_number: Option<i64>,
    order_total_da: i64,
    commission_rate: f64,
    amount_da: i64,
    is_paid: i64,
    paid_at: Option<String>,
    created_at: String,
}

impl CommissionRow {
    fn is_paid_bool(&self) -> bool {
        self.is_paid != 0
    }

    fn to_json(&self) -> Value {
        json!({
            "id": &self.id,
            "restaurant_id": &self.restaurant_id,
            "restaurant_name": &self.restaurant_name,
            "subscription_tier": &self.subscription_tier,
            "order_id": &self.order_id,
            "order_number": &self.order_number,
            "order_total_da": self.order_total_da,
            "commission_rate": self.commission_rate,
            "amount_da": self.amount_da,
            "is_paid": self.is_paid_bool(),
            "paid_at": &self.paid_at,
            "created_at": &self.created_at,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
struct SubscriptionRow {
    id: String,
    restaurant_id: String,
    restaurant_name: Option<String>,
    tier: String,
    price_da: i64,
    status: String,
    starts_at: String,
    ends_at: String,
    created_at: String,
}

impl SubscriptionRow {
    fn to_json(&self, now_iso: &str) -> Value {
        json!({
            "id": &self.id,
            "restaurant_id": &self.restaurant_id,
            "restaurant_name": &self.restaurant_name,
            "tier": &self.tier,
            "price_da": self.price_da,
            "status": effective_subscription_status(&self.status, &self.ends_at, now_iso),
            "starts_at": &self.starts_at,
            "ends_at": &self.ends_at,
            "created_at": &self.created_at,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
struct ReferralRow {
    id: String,
    referrer_id: String,
    referrer_name: Option<String>,
    referrer_phone: Option<String>,
    referrer_role: String,
    referred_id: String,
    referred_name: Option<String>,
    referred_phone: Option<String>,
    reward_type: String,
    reward_label: String,
    status: String,
    reward_claimed_at: Option<String>,
    created_at: String,
}

impl ReferralRow {
    fn to_json(&self) -> ApiResult<Value> {
        let role = UserRole::from_str(&self.referrer_role).ok_or_else(|| {
            ApiError::internal(format!(
                "Invalid referrer_role '{}' on referral {}",
                self.referrer_role, self.id
            ))
        })?;
        Ok(json!({
            "id": &self.id,
            "referrer_id": &self.referrer_id,
            "referrer_name": &self.referrer_name,
            "referrer_phone": &self.referrer_phone,
            "referrer_role": role,
            "referred_id": &self.referred_id,
            "referred_name": &self.referred_name,
            "referred_phone": &self.referred_phone,
            "reward_type": &self.reward_type,
            "reward_label": &self.reward_label,
            "status": &self.status,
            "reward_claimed_at": &self.reward_claimed_at,
            "created_at": &self.created_at,
        }))
    }
}

#[derive(Debug, Clone, Deserialize)]
struct SettingsRow {
    default_commission_rate: f64,
    pro_plan_price_da: i64,
    customer_referral_reward_da: i64,
    vendor_referral_free_months: i64,
    maintenance_mode: i64,
    support_phone: String,
    updated_at: String,
}

impl SettingsRow {
    fn into_settings(self) -> PlatformSettings {
        PlatformSettings {
            default_commission_rate: self.default_commission_rate,
            pro_plan_price_da: self.pro_plan_price_da,
            customer_referral_reward_da: self.customer_referral_reward_da,
            vendor_referral_free_months: self.vendor_referral_free_months,
            maintenance_mode: self.maintenance_mode != 0,
            support_phone: self.support_phone,
            updated_at: self.updated_at,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
struct RestaurantIdRow {
    id: String,
    name: String,
}

#[derive(Debug, Clone, Deserialize)]
struct ActiveSubscriptionRow {
    id: String,
    ends_at: String,
}

// ---------------------------------------------------------------------------------------------
// Pure aggregation / filter helpers (unit-tested)
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum VendorFilter {
    All,
    Active,
    Pending,
    Suspended,
}

impl VendorFilter {
    fn parse(raw: Option<&str>) -> ApiResult<Self> {
        match raw.unwrap_or("all").trim() {
            "" | "all" => Ok(Self::All),
            "active" => Ok(Self::Active),
            "pending" => Ok(Self::Pending),
            "suspended" => Ok(Self::Suspended),
            other => Err(ApiError::bad_request(
                "INVALID_STATUS_FILTER",
                format!("Unsupported vendor status filter: {other}"),
            )),
        }
    }

    fn as_str(&self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Active => "active",
            Self::Pending => "pending",
            Self::Suspended => "suspended",
        }
    }

    fn matches(&self, is_active: i64, is_verified: i64) -> bool {
        let status = vendor_status(is_active, is_verified);
        match self {
            Self::All => true,
            Self::Active => status == "active",
            Self::Pending => status == "pending",
            Self::Suspended => status == "suspended",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CommissionFilter {
    All,
    Pending,
    Paid,
    Pro,
}

impl CommissionFilter {
    fn parse(raw: Option<&str>) -> ApiResult<Self> {
        match raw.unwrap_or("all").trim() {
            "" | "all" => Ok(Self::All),
            "pending" => Ok(Self::Pending),
            "paid" => Ok(Self::Paid),
            "pro" => Ok(Self::Pro),
            other => Err(ApiError::bad_request(
                "INVALID_COMMISSION_FILTER",
                format!("Unsupported commission filter: {other}"),
            )),
        }
    }

    fn as_str(&self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Pending => "pending",
            Self::Paid => "paid",
            Self::Pro => "pro",
        }
    }

    /// `all` includes PRO (0-amount) rows; `pending` requires an unpaid, non-zero amount;
    /// `paid` matches collected rows; `pro` matches restaurants on the PRO tier.
    fn matches(&self, is_paid: bool, amount_da: i64, subscription_tier: &str) -> bool {
        match self {
            Self::All => true,
            Self::Pending => !is_paid && amount_da > 0,
            Self::Paid => is_paid,
            Self::Pro => subscription_tier == "pro",
        }
    }
}

fn commission_totals<I>(rows: I) -> (i64, i64)
where
    I: IntoIterator<Item = (i64, bool)>,
{
    let mut total_pending_da = 0i64;
    let mut total_collected_da = 0i64;
    for (amount_da, is_paid) in rows {
        if is_paid {
            total_collected_da += amount_da;
        } else if amount_da > 0 {
            total_pending_da += amount_da;
        }
    }
    (total_pending_da, total_collected_da)
}

fn vendor_kpis<I>(rows: I) -> (i64, i64)
where
    I: IntoIterator<Item = (i64, i64)>,
{
    let mut active_vendors = 0i64;
    let mut pending_vendors = 0i64;
    for (is_active, is_verified) in rows {
        if is_active != 0 {
            active_vendors += 1;
        }
        if is_verified == 0 {
            pending_vendors += 1;
        }
    }
    (active_vendors, pending_vendors)
}

fn effective_subscription_status(stored_status: &str, ends_at: &str, now_iso: &str) -> String {
    if stored_status == "active" && ends_at < now_iso {
        "expired".to_string()
    } else {
        stored_status.to_string()
    }
}

fn subscription_stats<'a, I>(rows: I, now_iso: &str) -> (i64, i64)
where
    I: IntoIterator<Item = &'a SubscriptionRow>,
{
    let mut active_pro_count = 0i64;
    let mut total_pro_revenue_da = 0i64;
    for row in rows {
        if row.tier != "pro" {
            continue;
        }
        let status = effective_subscription_status(&row.status, &row.ends_at, now_iso);
        if status == "active" {
            active_pro_count += 1;
        }
        if row.status != "cancelled" {
            total_pro_revenue_da += row.price_da;
        }
    }
    (active_pro_count, total_pro_revenue_da)
}

fn referral_counts<'a, I>(statuses: I) -> (i64, i64, i64)
where
    I: IntoIterator<Item = &'a str>,
{
    let mut total_referrals = 0i64;
    let mut pending_count = 0i64;
    let mut claimed_count = 0i64;
    for status in statuses {
        total_referrals += 1;
        if status == "pending" {
            pending_count += 1;
        } else if status == "claimed" {
            claimed_count += 1;
        }
    }
    (total_referrals, pending_count, claimed_count)
}

// ---------------------------------------------------------------------------------------------
// Shared loaders
// ---------------------------------------------------------------------------------------------

async fn load_settings(db: &D1Database) -> ApiResult<PlatformSettings> {
    let row = db
        .prepare(SETTINGS_SELECT)
        .bind(&[])?
        .first::<SettingsRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Platform settings row 'default' not found"))?;
    Ok(row.into_settings())
}

async fn load_vendor(db: &D1Database, id: &str) -> ApiResult<Option<VendorRow>> {
    let sql = format!("SELECT {VENDOR_COLUMNS} FROM restaurants WHERE id = ?1");
    Ok(db.prepare(sql).bind(&[js_str(id)])?.first::<VendorRow>(None).await?)
}

async fn load_commission(db: &D1Database, id: &str) -> ApiResult<Option<CommissionRow>> {
    let sql = format!("{COMMISSION_SELECT} WHERE c.id = ?1");
    Ok(db.prepare(sql).bind(&[js_str(id)])?.first::<CommissionRow>(None).await?)
}

// ---------------------------------------------------------------------------------------------
// 1. GET /api/admin/overview
// ---------------------------------------------------------------------------------------------

pub async fn overview(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    match overview_inner(&ctx).await {
        Ok(value) => json_ok(&value, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn overview_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let db = get_db(&ctx.env)?;
    let now = now_iso();

    // One D1 batch = one consistent snapshot of orders, restaurants, commissions and subscriptions.
    let order_sql = "SELECT COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_da ELSE 0 END), 0) AS delivered_revenue_da, COUNT(*) AS total_orders FROM orders";
    let vendor_sql = format!("SELECT {VENDOR_COLUMNS} FROM restaurants ORDER BY created_at DESC");
    let commission_sql = "SELECT amount_da, is_paid FROM commissions";
    let subscription_sql = format!("{SUBSCRIPTION_SELECT} ORDER BY s.created_at DESC");

    let statements = vec![
        db.prepare(order_sql).bind(&[])?,
        db.prepare(vendor_sql).bind(&[])?,
        db.prepare(commission_sql).bind(&[])?,
        db.prepare(subscription_sql).bind(&[])?,
    ];
    let results = db.batch(statements).await?;
    let mut iter = results.into_iter();

    let orders_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing orders aggregate result"))?;
    let vendors_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing vendors result"))?;
    let commissions_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing commissions result"))?;
    let subscriptions_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing subscriptions result"))?;

    let orders = orders_res
        .results::<OrderTotalsRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty orders aggregate result"))?;
    let vendors = vendors_res.results::<VendorRow>()?;
    let commission_rows = commissions_res.results::<CommissionAmountRow>()?;
    let subscriptions = subscriptions_res.results::<SubscriptionRow>()?;

    let (active_vendors, pending_vendors) =
        vendor_kpis(vendors.iter().map(|v| (v.is_active, v.is_verified)));
    let (pending_commissions_da, _collected_da) =
        commission_totals(commission_rows.iter().map(|c| (c.amount_da, c.is_paid != 0)));
    let (pro_subscribers, _pro_revenue) = subscription_stats(subscriptions.iter(), &now);

    let vendor_values: Vec<Value> = vendors.iter().map(VendorRow::to_json).collect();

    Ok(json!({
        "total_revenue_da": orders.delivered_revenue_da,
        "total_orders": orders.total_orders,
        "active_vendors": active_vendors,
        "pending_vendors": pending_vendors,
        "pending_commissions_da": pending_commissions_da,
        "pro_subscribers": pro_subscribers,
        "vendors": vendor_values,
    }))
}

// ---------------------------------------------------------------------------------------------
// 2. GET /api/admin/vendors & PATCH /api/admin/vendors/:id
// ---------------------------------------------------------------------------------------------

pub async fn list_vendors(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_vendors_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_vendors_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let filter = VendorFilter::parse(query_param(req, "status").as_deref())?;
    let db = get_db(&ctx.env)?;
    let sql = format!("SELECT {VENDOR_COLUMNS} FROM restaurants ORDER BY created_at DESC");
    let rows = db.prepare(sql).bind(&[])?.all().await?.results::<VendorRow>()?;

    let mut counts = [0i64; 4];
    for row in &rows {
        match vendor_status(row.is_active, row.is_verified) {
            "active" => counts[1] += 1,
            "pending" => counts[2] += 1,
            _ => counts[3] += 1,
        }
        counts[0] += 1;
    }

    let vendors: Vec<Value> = rows
        .iter()
        .filter(|v| filter.matches(v.is_active, v.is_verified))
        .map(VendorRow::to_json)
        .collect();

    Ok(json!({
        "status": filter.as_str(),
        "total": vendors.len(),
        "counts": {
            "all": counts[0],
            "active": counts[1],
            "pending": counts[2],
            "suspended": counts[3],
        },
        "vendors": vendors,
    }))
}

#[derive(Debug, Deserialize)]
struct UpdateVendorRequest {
    #[serde(default)]
    is_active: Option<bool>,
    #[serde(default)]
    is_verified: Option<bool>,
    #[serde(default)]
    commission_rate: Option<f64>,
    /// Convenience alias: "active" | "pending" | "suspended"; explicit flags win.
    #[serde(default)]
    status: Option<String>,
}

pub async fn update_vendor(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(update_vendor_inner(&mut req, &ctx).await, &ctx.data, 200)
}

async fn update_vendor_inner(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing restaurant id"))?;
    let payload: UpdateVendorRequest = req
        .json()
        .await
        .map_err(|e| ApiError::bad_request("INVALID_JSON", e.to_string()))?;

    let mut is_active = payload.is_active;
    let mut is_verified = payload.is_verified;
    if let Some(status) = payload.status.as_deref() {
        match status.trim() {
            "active" => {
                if is_active.is_none() {
                    is_active = Some(true);
                }
                if is_verified.is_none() {
                    is_verified = Some(true);
                }
            }
            "pending" => {
                if is_active.is_none() {
                    is_active = Some(true);
                }
                if is_verified.is_none() {
                    is_verified = Some(false);
                }
            }
            "suspended" => {
                if is_active.is_none() {
                    is_active = Some(false);
                }
            }
            other => {
                return Err(ApiError::bad_request(
                    "INVALID_STATUS",
                    format!("Unsupported vendor status: {other}"),
                ));
            }
        }
    }

    if let Some(rate) = payload.commission_rate {
        if !rate.is_finite() || rate < 0.0 || rate > 100.0 {
            return Err(ApiError::bad_request(
                "INVALID_COMMISSION_RATE",
                "commission_rate must be a number between 0 and 100",
            ));
        }
    }

    if is_active.is_none() && is_verified.is_none() && payload.commission_rate.is_none() {
        return Err(ApiError::bad_request(
            "NO_FIELDS",
            "Provide at least one of status, is_active, is_verified, commission_rate",
        ));
    }

    let db = get_db(&ctx.env)?;
    if load_vendor(&db, &id).await?.is_none() {
        return Err(ApiError::not_found("Restaurant not found"));
    }

    let now = now_iso();
    // PRO restaurants keep a 0.0 commission rate unless the caller explicitly overrides it.
    let sql = "UPDATE restaurants SET \
               is_active = COALESCE(?1, is_active), \
               is_verified = COALESCE(?2, is_verified), \
               commission_rate = CASE \
                   WHEN ?3 IS NOT NULL THEN ?3 \
                   WHEN subscription_tier = 'pro' THEN 0.0 \
                   ELSE commission_rate \
               END, \
               updated_at = ?4 \
               WHERE id = ?5";
    db.prepare(sql)
        .bind(&[
            opt_bool_i64(is_active),
            opt_bool_i64(is_verified),
            opt_f64(payload.commission_rate),
            js_str(&now),
            js_str(&id),
        ])?
        .run()
        .await?;

    let updated = load_vendor(&db, &id)
        .await?
        .ok_or_else(|| ApiError::internal("Restaurant disappeared after update"))?;
    Ok(json!({ "vendor": updated.to_json() }))
}

// ---------------------------------------------------------------------------------------------
// 3. GET /api/admin/commissions & POST /api/admin/commissions/:id/collect
// ---------------------------------------------------------------------------------------------

pub async fn list_commissions(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_commissions_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_commissions_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let filter = CommissionFilter::parse(query_param(req, "filter").as_deref())?;
    let db = get_db(&ctx.env)?;
    let sql = format!("{COMMISSION_SELECT} ORDER BY c.created_at DESC");
    let rows = db.prepare(sql).bind(&[])?.all().await?.results::<CommissionRow>()?;

    let (total_pending_da, total_collected_da) =
        commission_totals(rows.iter().map(|c| (c.amount_da, c.is_paid != 0)));

    let commissions: Vec<Value> = rows
        .iter()
        .filter(|c| filter.matches(c.is_paid_bool(), c.amount_da, &c.subscription_tier))
        .map(CommissionRow::to_json)
        .collect();

    Ok(json!({
        "filter": filter.as_str(),
        "total_pending_da": total_pending_da,
        "total_collected_da": total_collected_da,
        "commissions": commissions,
    }))
}

pub async fn collect_commission(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(collect_commission_inner(&ctx).await, &ctx.data, 200)
}

async fn collect_commission_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing commission id"))?;
    let db = get_db(&ctx.env)?;
    let row = load_commission(&db, &id)
        .await?
        .ok_or_else(|| ApiError::not_found("Commission not found"))?;

    if row.is_paid_bool() {
        return Err(ApiError::conflict(
            "ALREADY_PAID",
            "Commission is already marked as paid",
            None,
        ));
    }
    if row.amount_da <= 0 {
        return Err(ApiError::conflict(
            "NO_COMMISSION_DUE",
            "Commission has no amount due to collect",
            None,
        ));
    }

    let now = now_iso();
    db.prepare("UPDATE commissions SET is_paid = 1, paid_at = ?1 WHERE id = ?2 AND is_paid = 0")
        .bind(&[js_str(&now), js_str(&id)])?
        .run()
        .await?;

    let updated = load_commission(&db, &id)
        .await?
        .ok_or_else(|| ApiError::internal("Commission disappeared after update"))?;
    Ok(json!({ "commission": updated.to_json() }))
}

// ---------------------------------------------------------------------------------------------
// 4. GET /api/admin/subscriptions & POST /api/admin/subscriptions
// ---------------------------------------------------------------------------------------------

pub async fn list_subscriptions(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_subscriptions_inner(&ctx).await, &ctx.data, 200)
}

async fn list_subscriptions_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let db = get_db(&ctx.env)?;
    let now = now_iso();

    // Lazy expiry: mark rows past their end date before aggregating.
    db.prepare("UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND ends_at < ?1")
        .bind(&[js_str(&now)])?
        .run()
        .await?;

    let sql = format!("{SUBSCRIPTION_SELECT} ORDER BY s.created_at DESC");
    let rows = db.prepare(sql).bind(&[])?.all().await?.results::<SubscriptionRow>()?;
    let (active_pro_count, total_pro_revenue_da) = subscription_stats(rows.iter(), &now);
    let subscriptions: Vec<Value> = rows.iter().map(|r| r.to_json(&now)).collect();

    Ok(json!({
        "active_pro_count": active_pro_count,
        "total_pro_revenue_da": total_pro_revenue_da,
        "subscriptions": subscriptions,
    }))
}

#[derive(Debug, Deserialize)]
struct CreateSubscriptionRequest {
    restaurant_id: String,
    tier: String,
    #[serde(default)]
    months: Option<i64>,
    #[serde(default)]
    price_da: Option<i64>,
}

pub async fn create_subscription(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(
        create_subscription_inner(&mut req, &ctx).await,
        &ctx.data,
        201,
    )
}

async fn create_subscription_inner(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Value> {
    let payload: CreateSubscriptionRequest = req
        .json()
        .await
        .map_err(|e| ApiError::bad_request("INVALID_JSON", e.to_string()))?;

    let tier = payload.tier.trim().to_lowercase();
    if tier != "pro" && tier != "free" {
        return Err(ApiError::bad_request(
            "INVALID_TIER",
            "tier must be 'pro' or 'free'",
        ));
    }
    let months = payload.months.unwrap_or(1);
    if !(1..=60).contains(&months) {
        return Err(ApiError::bad_request(
            "INVALID_MONTHS",
            "months must be between 1 and 60",
        ));
    }
    if let Some(price) = payload.price_da {
        if price < 0 {
            return Err(ApiError::bad_request(
                "INVALID_PRICE",
                "price_da must be >= 0",
            ));
        }
    }

    let db = get_db(&ctx.env)?;
    let restaurant = db
        .prepare("SELECT id, name FROM restaurants WHERE id = ?1")
        .bind(&[js_str(&payload.restaurant_id)])?
        .first::<RestaurantIdRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let settings = load_settings(&db).await?;

    let price_da = payload.price_da.unwrap_or(if tier == "pro" {
        settings.pro_plan_price_da
    } else {
        0
    });
    let now = now_iso();
    let starts_at = now.clone();
    let ends_at = iso_from_millis(worker::Date::now().as_millis() + months_to_millis(months));
    let id = uuid::Uuid::new_v4().to_string();

    let insert = db
        .prepare(
            "INSERT INTO subscriptions (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
             VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?6, ?7)",
        )
        .bind(&[
            js_str(&id),
            js_str(&restaurant.id),
            js_str(&tier),
            js_i64(price_da),
            js_str(&starts_at),
            js_str(&ends_at),
            js_str(&now),
        ])?;
    // PRO => 0.0 commission; otherwise reset to the platform default rate.
    let update_restaurant = db
        .prepare(
            "UPDATE restaurants SET \
             subscription_tier = ?1, \
             commission_rate = CASE WHEN ?1 = 'pro' THEN 0.0 ELSE ?2 END, \
             updated_at = ?3 \
             WHERE id = ?4",
        )
        .bind(&[
            js_str(&tier),
            js_f64(settings.default_commission_rate),
            js_str(&now),
            js_str(&restaurant.id),
        ])?;

    db.batch(vec![insert, update_restaurant]).await?;

    let row = SubscriptionRow {
        id,
        restaurant_id: restaurant.id,
        restaurant_name: Some(restaurant.name),
        tier,
        price_da,
        status: "active".to_string(),
        starts_at,
        ends_at,
        created_at: now.clone(),
    };
    Ok(json!({ "subscription": row.to_json(&now) }))
}

// ---------------------------------------------------------------------------------------------
// 5. GET /api/admin/referrals & POST /api/admin/referrals/:id/approve
// ---------------------------------------------------------------------------------------------

pub async fn list_referrals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_referrals_inner(&ctx).await, &ctx.data, 200)
}

async fn list_referrals_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let db = get_db(&ctx.env)?;
    let sql = format!("{REFERRAL_SELECT} ORDER BY r.created_at DESC");
    let rows = db.prepare(sql).bind(&[])?.all().await?.results::<ReferralRow>()?;

    let (total_referrals, pending_count, claimed_count) =
        referral_counts(rows.iter().map(|r| r.status.as_str()));

    let mut referrals = Vec::with_capacity(rows.len());
    for row in &rows {
        referrals.push(row.to_json()?);
    }

    Ok(json!({
        "total_referrals": total_referrals,
        "pending_count": pending_count,
        "claimed_count": claimed_count,
        "referrals": referrals,
    }))
}

pub async fn approve_referral(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(approve_referral_inner(&ctx).await, &ctx.data, 200)
}

async fn approve_referral_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing referral id"))?;
    let db = get_db(&ctx.env)?;
    let sql = format!("{REFERRAL_SELECT} WHERE r.id = ?1");
    let row = db
        .prepare(sql)
        .bind(&[js_str(&id)])?
        .first::<ReferralRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Referral not found"))?;

    if row.status != "pending" {
        return Err(ApiError::conflict(
            "REFERRAL_NOT_PENDING",
            format!(
                "Referral status is '{}'; only pending referrals can be approved",
                row.status
            ),
            None,
        ));
    }

    let now = now_iso();
    let settings = load_settings(&db).await?;
    let mut statements: Vec<D1PreparedStatement> = Vec::new();
    let mut loyalty_points_added = 0i64;
    let mut pro_ends_at: Option<String> = None;

    match row.reward_type.as_str() {
        "credit_500_da" => {
            let points = settings.customer_referral_reward_da.max(0);
            loyalty_points_added = points;
            statements.push(
                db.prepare("UPDATE users SET loyalty_points = loyalty_points + ?1, updated_at = ?2 WHERE id = ?3")
                    .bind(&[js_i64(points), js_str(&now), js_str(&row.referrer_id)])?,
            );
        }
        "commission_free_month" => {
            let months = settings.vendor_referral_free_months.max(0);
            if months == 0 {
                return Err(ApiError::bad_request(
                    "VENDOR_REWARD_DISABLED",
                    "vendor_referral_free_months is 0; nothing to grant",
                ));
            }

            let restaurant = db
                .prepare("SELECT id, name FROM restaurants WHERE owner_id = ?1 ORDER BY created_at ASC LIMIT 1")
                .bind(&[js_str(&row.referrer_id)])?
                .first::<RestaurantIdRow>(None)
                .await?
                .ok_or_else(|| {
                    ApiError::bad_request(
                        "REFERRER_HAS_NO_RESTAURANT",
                        "Vendor referral referrer has no restaurant for the commission-free period",
                    )
                })?;

            let existing = db
                .prepare(
                    "SELECT id, ends_at FROM subscriptions \
                     WHERE restaurant_id = ?1 AND tier = 'pro' AND status = 'active' \
                     ORDER BY ends_at DESC LIMIT 1",
                )
                .bind(&[js_str(&restaurant.id)])?
                .first::<ActiveSubscriptionRow>(None)
                .await?;

            let now_ms = worker::Date::now().as_millis();
            let base_ms = match &existing {
                Some(sub) if sub.ends_at.as_str() > now.as_str() => {
                    millis_from_iso(&sub.ends_at).unwrap_or(now_ms)
                }
                _ => now_ms,
            };
            let new_end = iso_from_millis(base_ms + months_to_millis(months));
            pro_ends_at = Some(new_end.clone());

            if let Some(sub) = existing {
                statements.push(
                    db.prepare("UPDATE subscriptions SET ends_at = ?1 WHERE id = ?2")
                        .bind(&[js_str(&new_end), js_str(&sub.id)])?,
                );
            } else {
                let sub_id = uuid::Uuid::new_v4().to_string();
                statements.push(
                    db.prepare(
                        "INSERT INTO subscriptions (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
                         VALUES (?1, ?2, 'pro', 0, 'active', ?3, ?4, ?5)",
                    )
                    .bind(&[
                        js_str(&sub_id),
                        js_str(&restaurant.id),
                        js_str(&now),
                        js_str(&new_end),
                        js_str(&now),
                    ])?,
                );
            }
            statements.push(
                db.prepare("UPDATE restaurants SET subscription_tier = 'pro', commission_rate = 0.0, updated_at = ?1 WHERE id = ?2")
                    .bind(&[js_str(&now), js_str(&restaurant.id)])?,
            );
        }
        other => {
            return Err(ApiError::bad_request(
                "INVALID_REWARD_TYPE",
                format!("Unsupported reward_type: {other}"),
            ));
        }
    }

    statements.push(
        db.prepare(
            "UPDATE referrals SET status = 'claimed', reward_claimed_at = ?1 WHERE id = ?2 AND status = 'pending'",
        )
        .bind(&[js_str(&now), js_str(&id)])?,
    );

    db.batch(statements).await?;

    let updated = db
        .prepare(format!("{REFERRAL_SELECT} WHERE r.id = ?1"))
        .bind(&[js_str(&id)])?
        .first::<ReferralRow>(None)
        .await?
        .ok_or_else(|| ApiError::internal("Referral disappeared after approval"))?;

    Ok(json!({
        "referral": updated.to_json()?,
        "applied": {
            "reward_type": &row.reward_type,
            "loyalty_points_added": loyalty_points_added,
            "pro_ends_at": pro_ends_at,
        },
    }))
}

// ---------------------------------------------------------------------------------------------
// 6. GET|PATCH /api/admin/settings
// ---------------------------------------------------------------------------------------------

pub async fn get_settings(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(get_settings_inner(&ctx).await, &ctx.data, 200)
}

async fn get_settings_inner(ctx: &RouteContext<Cors>) -> ApiResult<PlatformSettings> {
    let db = get_db(&ctx.env)?;
    load_settings(&db).await
}

#[derive(Debug, Deserialize)]
struct UpdateSettingsRequest {
    #[serde(default)]
    default_commission_rate: Option<f64>,
    #[serde(default)]
    pro_plan_price_da: Option<i64>,
    #[serde(default)]
    customer_referral_reward_da: Option<i64>,
    #[serde(default)]
    vendor_referral_free_months: Option<i64>,
    #[serde(default)]
    maintenance_mode: Option<bool>,
    #[serde(default)]
    support_phone: Option<String>,
}

pub async fn update_settings(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(update_settings_inner(&mut req, &ctx).await, &ctx.data, 200)
}

async fn update_settings_inner(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<PlatformSettings> {
    let payload: UpdateSettingsRequest = req
        .json()
        .await
        .map_err(|e| ApiError::bad_request("INVALID_JSON", e.to_string()))?;

    let no_fields = payload.default_commission_rate.is_none()
        && payload.pro_plan_price_da.is_none()
        && payload.customer_referral_reward_da.is_none()
        && payload.vendor_referral_free_months.is_none()
        && payload.maintenance_mode.is_none()
        && payload.support_phone.is_none();
    if no_fields {
        return Err(ApiError::bad_request(
            "NO_FIELDS",
            "Provide at least one platform settings field to update",
        ));
    }

    if let Some(rate) = payload.default_commission_rate {
        if !rate.is_finite() || rate < 0.0 || rate > 100.0 {
            return Err(ApiError::bad_request(
                "INVALID_COMMISSION_RATE",
                "default_commission_rate must be a number between 0 and 100",
            ));
        }
    }
    if let Some(price) = payload.pro_plan_price_da {
        if price < 0 {
            return Err(ApiError::bad_request(
                "INVALID_PRO_PRICE",
                "pro_plan_price_da must be >= 0",
            ));
        }
    }
    if let Some(reward) = payload.customer_referral_reward_da {
        if reward < 0 {
            return Err(ApiError::bad_request(
                "INVALID_REFERRAL_REWARD",
                "customer_referral_reward_da must be >= 0",
            ));
        }
    }
    if let Some(months) = payload.vendor_referral_free_months {
        if !(0..=24).contains(&months) {
            return Err(ApiError::bad_request(
                "INVALID_FREE_MONTHS",
                "vendor_referral_free_months must be between 0 and 24",
            ));
        }
    }
    let support_phone = payload
        .support_phone
        .as_deref()
        .map(|s| s.trim().to_string());
    if let Some(phone) = &support_phone {
        if phone.is_empty() {
            return Err(ApiError::bad_request(
                "INVALID_SUPPORT_PHONE",
                "support_phone cannot be empty",
            ));
        }
    }

    let db = get_db(&ctx.env)?;
    let now = now_iso();
    db.prepare(
        "UPDATE platform_settings SET \
         default_commission_rate = COALESCE(?1, default_commission_rate), \
         pro_plan_price_da = COALESCE(?2, pro_plan_price_da), \
         customer_referral_reward_da = COALESCE(?3, customer_referral_reward_da), \
         vendor_referral_free_months = COALESCE(?4, vendor_referral_free_months), \
         maintenance_mode = COALESCE(?5, maintenance_mode), \
         support_phone = COALESCE(?6, support_phone), \
         updated_at = ?7 \
         WHERE id = 'default'",
    )
    .bind(&[
        opt_f64(payload.default_commission_rate),
        opt_i64(payload.pro_plan_price_da),
        opt_i64(payload.customer_referral_reward_da),
        opt_i64(payload.vendor_referral_free_months),
        opt_bool_i64(payload.maintenance_mode),
        opt_str(support_phone.as_deref()),
        js_str(&now),
    ])?
    .run()
    .await?;

    load_settings(&db).await
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn sub_row(id: &str, tier: &str, status: &str, ends_at: &str, price_da: i64) -> SubscriptionRow {
        SubscriptionRow {
            id: id.to_string(),
            restaurant_id: "rest-1".to_string(),
            restaurant_name: Some("Test Restaurant".to_string()),
            tier: tier.to_string(),
            price_da,
            status: status.to_string(),
            starts_at: "2026-01-01T00:00:00.000Z".to_string(),
            ends_at: ends_at.to_string(),
            created_at: "2026-01-01T00:00:00.000Z".to_string(),
        }
    }

    #[test]
    fn commission_filters_are_consistent() {
        // 'all' includes PRO (0-amount) rows and pending/paid rows.
        assert!(CommissionFilter::All.matches(false, 0, "pro"));
        assert!(CommissionFilter::All.matches(false, 3375, "free"));
        assert!(CommissionFilter::All.matches(true, 9900, "free"));

        // 'pending' requires unpaid AND positive amount: PRO rows never leak in.
        assert!(!CommissionFilter::Pending.matches(false, 0, "pro"));
        assert!(!CommissionFilter::Pending.matches(false, 0, "free"));
        assert!(CommissionFilter::Pending.matches(false, 3375, "free"));
        assert!(!CommissionFilter::Pending.matches(true, 9900, "free"));

        // 'paid' matches only collected rows.
        assert!(CommissionFilter::Paid.matches(true, 9900, "free"));
        assert!(!CommissionFilter::Paid.matches(false, 3375, "free"));
        assert!(!CommissionFilter::Paid.matches(false, 0, "pro"));

        // 'pro' matches the joined restaurant tier regardless of the payment flag.
        assert!(CommissionFilter::Pro.matches(false, 0, "pro"));
        assert!(CommissionFilter::Pro.matches(true, 0, "pro"));
        assert!(!CommissionFilter::Pro.matches(false, 0, "free"));

        let rows = [
            (false, 3375, "free"),
            (false, 0, "pro"),
            (false, 2170, "free"),
            (true, 9900, "free"),
        ];
        let all_count = rows
            .iter()
            .filter(|(paid, amount, tier)| CommissionFilter::All.matches(*paid, *amount, tier))
            .count();
        assert_eq!(all_count, rows.len());
        let pro_count = rows
            .iter()
            .filter(|(paid, amount, tier)| CommissionFilter::Pro.matches(*paid, *amount, tier))
            .count();
        assert_eq!(pro_count, 1);
        assert_eq!(CommissionFilter::parse(Some("all")).unwrap(), CommissionFilter::All);
        assert_eq!(CommissionFilter::parse(None).unwrap(), CommissionFilter::All);
        assert!(CommissionFilter::parse(Some("bogus")).is_err());
    }

    #[test]
    fn commission_totals_match_pending_and_collected_definitions() {
        let rows = vec![(3375i64, false), (0i64, false), (2170i64, false), (9900i64, true)];
        let (pending, collected) = commission_totals(rows);
        assert_eq!(pending, 5545);
        assert_eq!(collected, 9900);
    }

    #[test]
    fn vendor_kpis_and_filters_partition_rows() {
        let rows = vec![(1i64, 1i64), (1, 0), (0, 1), (0, 0)];
        let (active, pending) = vendor_kpis(rows.iter().copied());
        assert_eq!(active, 2); // is_active = 1
        assert_eq!(pending, 2); // is_verified = 0

        // Every row matches exactly one finite status filter and 'all' matches everything.
        for (is_active, is_verified) in rows {
            let matches: Vec<bool> = [
                VendorFilter::Active,
                VendorFilter::Pending,
                VendorFilter::Suspended,
            ]
            .iter()
            .map(|f| f.matches(is_active, is_verified))
            .collect();
            assert_eq!(matches.iter().filter(|m| **m).count(), 1);
            assert!(VendorFilter::All.matches(is_active, is_verified));
        }
        assert!(VendorFilter::parse(Some("bogus")).is_err());
        assert_eq!(VendorFilter::parse(None).unwrap(), VendorFilter::All);
    }

    #[test]
    fn expired_subscriptions_are_not_counted_active() {
        let now = "2026-02-15T00:00:00.000Z";
        let rows = vec![
            sub_row("1", "pro", "active", "2026-02-20T00:00:00.000Z", 5000),
            sub_row("2", "pro", "active", "2026-02-01T00:00:00.000Z", 5000), // stale active, past end
            sub_row("3", "free", "active", "2026-03-01T00:00:00.000Z", 0),
            sub_row("4", "pro", "cancelled", "2026-03-01T00:00:00.000Z", 5000),
        ];
        assert_eq!(
            effective_subscription_status("active", "2026-02-01T00:00:00.000Z", now),
            "expired"
        );
        assert_eq!(
            effective_subscription_status("active", "2026-02-20T00:00:00.000Z", now),
            "active"
        );
        assert_eq!(
            effective_subscription_status("cancelled", "2026-02-01T00:00:00.000Z", now),
            "cancelled"
        );

        let (active_pro_count, total_pro_revenue_da) = subscription_stats(rows.iter(), now);
        assert_eq!(active_pro_count, 1);
        // Non-cancelled PRO rows: row 1 + row 2 (expired PRO still realized revenue).
        assert_eq!(total_pro_revenue_da, 10000);
        assert_eq!(months_to_millis(1), 30 * MILLIS_PER_DAY);
        assert_eq!(months_to_millis(0), 0);
    }

    #[test]
    fn referral_counts_track_statuses() {
        let rows = ["pending", "claimed", "claimed", "approved"];
        let (total, pending, claimed) = referral_counts(rows.iter().copied());
        assert_eq!(total, 4);
        assert_eq!(pending, 1);
        assert_eq!(claimed, 2);
    }
}
