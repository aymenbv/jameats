use crate::db::{
    bool_to_i64, get_db, iso_from_millis, js_f64, js_i64, js_opt_bool_i64 as opt_bool_i64,
    js_opt_f64 as opt_f64, js_opt_i64 as opt_i64, js_opt_str as opt_str, js_str,
    millis_from_iso, months_to_millis, now_iso, query_param,
};
#[cfg(test)]
use crate::db::MILLIS_PER_DAY;
use crate::error::{json_ok, ApiError, ApiResult};
use crate::flash_deals::{
    create_flash_deal, load_deal_items_map, CreateFlashDealInput, FlashDealRow,
};
use crate::models::{FlashDeal, MenuItem, PlatformSettings, UserRole};
use crate::routes::helpers::{
    generate_username_from_name, parse_json, require_admin, respond, sanitize_optional_text,
    validate_email_basic, validate_explicit_username, validate_restaurant_name, MenuItemRow,
    RestaurantRow,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use worker::{Cors, D1Database, D1PreparedStatement, Request, Response, Result, RouteContext};

// ---------------------------------------------------------------------------------------------
// Shared SQL fragments
// ---------------------------------------------------------------------------------------------

const VENDOR_COLUMNS: &str = "id, owner_id, name, name_ar, username, description, cuisine, image_url, phone, address, wilaya, is_active, is_verified, is_open, delivery_enabled, delivery_radius_km, delivery_price_da, panic_mode, panic_until, commission_rate, subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at";

const COMMISSION_SELECT: &str = "SELECT c.id, c.restaurant_id, r.name AS restaurant_name, COALESCE(c.subscription_tier, r.subscription_tier) AS subscription_tier, c.order_id, o.order_number, c.order_total_da, c.commission_rate, c.amount_da, c.is_paid, c.paid_at, c.created_at FROM commissions c JOIN restaurants r ON r.id = c.restaurant_id LEFT JOIN orders o ON o.id = c.order_id";

const SUBSCRIPTION_SELECT: &str = "SELECT s.id, s.restaurant_id, r.name AS restaurant_name, s.tier, s.price_da, s.status, s.starts_at, s.ends_at, s.created_at FROM subscriptions s LEFT JOIN restaurants r ON r.id = s.restaurant_id";

const REFERRAL_SELECT: &str = "SELECT r.id, r.referrer_id, u1.name AS referrer_name, u1.phone AS referrer_phone, r.referrer_role, r.referred_id, u2.name AS referred_name, u2.phone AS referred_phone, r.reward_type, r.reward_label, r.status, r.reward_claimed_at, r.created_at FROM referrals r LEFT JOIN users u1 ON u1.id = r.referrer_id LEFT JOIN users u2 ON u2.id = r.referred_id";

const SETTINGS_SELECT: &str = "SELECT default_commission_rate, pro_plan_price_da, customer_referral_reward_da, vendor_referral_free_months, maintenance_mode, support_phone, updated_at FROM platform_settings WHERE id = 'default'";

const DEFAULT_LIST_LIMIT: i64 = 200;
const MAX_LIST_LIMIT: i64 = 200;

// ---------------------------------------------------------------------------------------------
// D1 row types
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
struct OrderTotalsRow {
    delivered_revenue_da: i64,
    total_orders: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct CommissionTotalsRow {
    total_pending_da: i64,
    total_collected_da: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct SubscriptionStatsRow {
    active_pro_count: i64,
    total_pro_revenue_da: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct VendorFlagRow {
    is_active: i64,
    is_verified: i64,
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
    is_open: i64,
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
            "is_open": self.is_open != 0,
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
        let role = UserRole::parse(&self.referrer_role).ok_or_else(|| {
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

#[derive(Debug, Clone, Deserialize)]
struct PayoutRow {
    id: String,
    restaurant_id: String,
    restaurant_name: Option<String>,
    amount_da: i64,
    status: String,
    notes: Option<String>,
    created_at: String,
    processed_at: Option<String>,
}

impl PayoutRow {
    fn to_json(&self) -> Value {
        json!({
            "id": &self.id,
            "restaurant_id": &self.restaurant_id,
            "restaurant_name": &self.restaurant_name,
            "amount_da": self.amount_da,
            "status": &self.status,
            "notes": &self.notes,
            "created_at": &self.created_at,
            "processed_at": &self.processed_at,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
struct PayoutSummaryRow {
    pending_count: i64,
    total_pending_da: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct ReferralStatusRow {
    status: String,
}

// ---------------------------------------------------------------------------------------------
// Pure aggregation / filter helpers (unit-tested)
// ---------------------------------------------------------------------------------------------

fn parse_pagination_params(
    limit_raw: Option<&str>,
    offset_raw: Option<&str>,
    default_limit: i64,
    max_limit: i64,
) -> ApiResult<(i64, i64)> {
    let limit = match limit_raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => raw.parse::<i64>().map_err(|_| {
            ApiError::bad_request("INVALID_LIMIT", "limit must be a positive integer")
        })?,
        None => default_limit,
    };
    if limit <= 0 {
        return Err(ApiError::bad_request(
            "INVALID_LIMIT",
            "limit must be greater than 0",
        ));
    }
    let limit = limit.min(max_limit);
    let offset = match offset_raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => raw.parse::<i64>().map_err(|_| {
            ApiError::bad_request("INVALID_OFFSET", "offset must be a non-negative integer")
        })?,
        None => 0,
    };
    if offset < 0 {
        return Err(ApiError::bad_request(
            "INVALID_OFFSET",
            "offset must be >= 0",
        ));
    }
    Ok((limit, offset))
}

fn parse_payout_status_filter(raw: Option<&str>) -> ApiResult<Option<&'static str>> {
    match raw.map(str::trim).unwrap_or("") {
        "" | "all" => Ok(None),
        "pending" => Ok(Some("pending")),
        "approved" => Ok(Some("approved")),
        "paid" => Ok(Some("paid")),
        "rejected" => Ok(Some("rejected")),
        other => Err(ApiError::bad_request(
            "INVALID_STATUS_FILTER",
            format!("Unsupported payout status filter: {other}"),
        )),
    }
}

fn is_valid_payout_transition(from: &str, to: &str) -> bool {
    matches!(
        (from, to),
        ("pending", "approved" | "paid" | "rejected") | ("approved", "paid" | "rejected")
    )
}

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

    fn sql_condition(&self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Active => Some("is_verified != 0 AND is_active != 0"),
            Self::Pending => Some("is_verified = 0"),
            Self::Suspended => Some("is_verified != 0 AND is_active = 0"),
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

    /// `all` includes PRO (0-amount) rows; `pending` requires an unpaid, non-zero
    /// amount; `paid` matches collected rows; `pro` matches the commission's tier
    /// snapshot (falling back to the restaurant's current tier).
    fn sql_condition(&self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Pending => Some("c.is_paid = 0 AND c.amount_da > 0"),
            Self::Paid => Some("c.is_paid = 1"),
            Self::Pro => Some("COALESCE(c.subscription_tier, r.subscription_tier) = 'pro'"),
        }
    }
}

fn vendor_kpis<I>(rows: I) -> (i64, i64)
where
    I: IntoIterator<Item = (i64, i64)>,
{
    let mut active_vendors = 0i64;
    let mut pending_vendors = 0i64;
    for (is_active, is_verified) in rows {
        match vendor_status(is_active, is_verified) {
            "active" => active_vendors += 1,
            "pending" => pending_vendors += 1,
            _ => {}
        }
    }
    (active_vendors, pending_vendors)
}

fn effective_subscription_status(stored_status: &str, ends_at: &str, now_iso: &str) -> String {
    if stored_status == "active" && ends_at <= now_iso {
        "expired".to_string()
    } else {
        stored_status.to_string()
    }
}

fn referral_counts<'a, I>(statuses: I) -> (i64, i64, i64, i64)
where
    I: IntoIterator<Item = &'a str>,
{
    let mut total_referrals = 0i64;
    let mut pending_count = 0i64;
    let mut approved_count = 0i64;
    let mut claimed_count = 0i64;
    for status in statuses {
        total_referrals += 1;
        match status {
            "pending" => pending_count += 1,
            "approved" => approved_count += 1,
            "claimed" => claimed_count += 1,
            _ => {}
        }
    }
    (total_referrals, pending_count, approved_count, claimed_count)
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

/// Lazily expires stale active subscriptions and downgrades PRO restaurants
/// without a remaining active PRO subscription back to the free tier.
async fn expire_stale_subscriptions(db: &D1Database, now: &str) -> ApiResult<()> {
    let statements = vec![
        db.prepare(
            "UPDATE subscriptions SET status = 'expired' \
             WHERE status = 'active' AND ends_at <= ?1",
        )
        .bind(&[js_str(now)])?,
        db.prepare(
            "UPDATE restaurants SET \
               subscription_tier = 'free', \
               commission_rate = COALESCE((SELECT default_commission_rate FROM platform_settings WHERE id = 'default'), 5.0), \
               updated_at = ?1 \
             WHERE subscription_tier = 'pro' \
               AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.restaurant_id = restaurants.id AND s.tier = 'pro' AND s.status = 'active')",
        )
        .bind(&[js_str(now)])?,
    ];
    db.batch(statements).await?;
    Ok(())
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
    expire_stale_subscriptions(&db, &now).await?;

    // One D1 batch = one consistent snapshot of orders, vendors, commissions and subscriptions.
    let order_sql = "SELECT COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_da ELSE 0 END), 0) AS delivered_revenue_da, COUNT(*) AS total_orders FROM orders";
    let vendor_flags_sql = "SELECT is_active, is_verified FROM restaurants";
    let vendor_sql = format!(
        "SELECT {VENDOR_COLUMNS} FROM restaurants ORDER BY created_at DESC LIMIT {DEFAULT_LIST_LIMIT}"
    );
    let commission_sql = "SELECT \
        COALESCE(SUM(CASE WHEN is_paid = 0 AND amount_da > 0 THEN amount_da ELSE 0 END), 0) AS total_pending_da, \
        COALESCE(SUM(CASE WHEN is_paid = 1 THEN amount_da ELSE 0 END), 0) AS total_collected_da \
        FROM commissions";
    let subscription_sql = "SELECT \
        COALESCE(SUM(CASE WHEN tier = 'pro' AND status = 'active' AND ends_at > ?1 THEN 1 ELSE 0 END), 0) AS active_pro_count, \
        COALESCE(SUM(CASE WHEN tier = 'pro' AND status != 'cancelled' THEN price_da ELSE 0 END), 0) AS total_pro_revenue_da \
        FROM subscriptions";

    let statements = vec![
        db.prepare(order_sql).bind(&[])?,
        db.prepare(vendor_flags_sql).bind(&[])?,
        db.prepare(vendor_sql).bind(&[])?,
        db.prepare(commission_sql).bind(&[])?,
        db.prepare(subscription_sql).bind(&[js_str(&now)])?,
    ];
    let results = db.batch(statements).await?;
    let mut iter = results.into_iter();

    let orders_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing orders aggregate result"))?;
    let vendor_flags_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing vendor flags result"))?;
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
    let vendor_flags = vendor_flags_res.results::<VendorFlagRow>()?;
    let vendors = vendors_res.results::<VendorRow>()?;
    let commissions = commissions_res
        .results::<CommissionTotalsRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty commissions aggregate result"))?;
    let subscriptions = subscriptions_res
        .results::<SubscriptionStatsRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty subscriptions aggregate result"))?;

    let (active_vendors, pending_vendors) =
        vendor_kpis(vendor_flags.iter().map(|v| (v.is_active, v.is_verified)));
    let vendor_values: Vec<Value> = vendors.iter().map(VendorRow::to_json).collect();

    Ok(json!({
        "total_revenue_da": orders.delivered_revenue_da,
        "total_gmv_da": orders.delivered_revenue_da,
        "total_orders": orders.total_orders,
        "active_vendors": active_vendors,
        "pending_vendors": pending_vendors,
        "pending_commissions_da": commissions.total_pending_da,
        "collected_commissions_da": commissions.total_collected_da,
        "pro_subscribers": subscriptions.active_pro_count,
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
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;

    let flags_stmt = db
        .prepare("SELECT is_active, is_verified FROM restaurants")
        .bind(&[])?;
    let mut sql = format!("SELECT {VENDOR_COLUMNS} FROM restaurants");
    if let Some(condition) = filter.sql_condition() {
        sql.push_str(" WHERE ");
        sql.push_str(condition);
    }
    sql.push_str(" ORDER BY created_at DESC LIMIT ?1 OFFSET ?2");
    let list_stmt = db
        .prepare(sql)
        .bind(&[js_i64(limit), js_i64(offset)])?;

    let results = db.batch(vec![flags_stmt, list_stmt]).await?;
    let mut iter = results.into_iter();
    let flags_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing vendor flags result"))?;
    let rows_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing vendors result"))?;

    let flags = flags_res.results::<VendorFlagRow>()?;
    let rows = rows_res.results::<VendorRow>()?;

    let total = flags.len() as i64;
    let (active_count, pending_count) =
        vendor_kpis(flags.iter().map(|f| (f.is_active, f.is_verified)));
    let suspended_count = total - active_count - pending_count;
    let filtered_total = flags
        .iter()
        .filter(|f| filter.matches(f.is_active, f.is_verified))
        .count() as i64;
    let vendors: Vec<Value> = rows.iter().map(VendorRow::to_json).collect();

    Ok(json!({
        "status": filter.as_str(),
        "total": filtered_total,
        "counts": {
            "all": total,
            "active": active_count,
            "pending": pending_count,
            "suspended": suspended_count,
        },
        "vendors": vendors,
    }))
}

#[derive(Debug, Deserialize)]
struct AdminOwnerRow {
    id: String,
    name: String,
    phone: Option<String>,
    email: Option<String>,
    role: String,
}

#[derive(Debug, Deserialize)]
struct CreateVendorRequest {
    name: String,
    #[serde(default)]
    name_ar: Option<String>,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    cuisine: Option<String>,
    #[serde(default)]
    phone: Option<String>,
    #[serde(default)]
    address: Option<String>,
    #[serde(default)]
    wilaya: Option<String>,
    #[serde(default)]
    working_hours: Option<String>,
    #[serde(default)]
    owner_id: Option<String>,
    #[serde(default)]
    owner_email: Option<String>,
    #[serde(default)]
    owner_phone: Option<String>,
    #[serde(default)]
    owner_name: Option<String>,
    #[serde(default)]
    commission_rate: Option<f64>,
    #[serde(default)]
    is_verified: Option<bool>,
    #[serde(default)]
    delivery_enabled: Option<bool>,
    #[serde(default)]
    pickup_time: Option<i64>,
}

pub async fn create_vendor(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(create_vendor_inner(&mut req, &ctx).await, &ctx.data, 201)
}

async fn resolve_or_create_owner(
    db: &D1Database,
    payload: &CreateVendorRequest,
    fallback_name: &str,
    now: &str,
) -> ApiResult<(AdminOwnerRow, bool)> {
    if let Some(owner_id) = payload
        .owner_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let existing = db
            .prepare("SELECT id, name, phone, email, role FROM users WHERE id = ?1 LIMIT 1")
            .bind(&[js_str(owner_id)])?
            .first::<AdminOwnerRow>(None)
            .await?
            .ok_or_else(|| {
                ApiError::not_found("المستخدم المحدد كمالك للمطعم غير موجود")
            })?;
        let mut owner = existing;
        if owner.role == "customer" {
            db.prepare("UPDATE users SET role = 'vendor', updated_at = ?1 WHERE id = ?2")
                .bind(&[js_str(now), js_str(&owner.id)])?
                .run()
                .await?;
            owner.role = "vendor".to_string();
        }
        return Ok((owner, false));
    }

    let owner_email = match payload
        .owner_email
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(validate_email_basic(raw)?),
        None => None,
    };
    let owner_phone = match payload
        .owner_phone
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(crate::auth::normalize_dz_phone(raw).ok_or_else(|| {
            ApiError::bad_request(
                "INVALID_OWNER_PHONE",
                "رقم هاتف صاحب المطعم غير صالح (مثال: 0555123456 أو +213555123456)",
            )
        })?),
        None => None,
    };

    if owner_email.is_none() && owner_phone.is_none() {
        return Err(ApiError::bad_request(
            "OWNER_REQUIRED",
            "يرجى تحديد البريد الإلكتروني أو رقم الهاتف لصاحب المطعم",
        ));
    }

    let by_email = match &owner_email {
        Some(email) => {
            db.prepare(
                "SELECT id, name, phone, email, role FROM users WHERE LOWER(email) = LOWER(?1) LIMIT 1",
            )
            .bind(&[js_str(email)])?
            .first::<AdminOwnerRow>(None)
            .await?
        }
        None => None,
    };
    let by_phone = match &owner_phone {
        Some(phone) => {
            db.prepare("SELECT id, name, phone, email, role FROM users WHERE phone = ?1 LIMIT 1")
                .bind(&[js_str(phone)])?
                .first::<AdminOwnerRow>(None)
                .await?
        }
        None => None,
    };

    if let (Some(e_user), Some(p_user)) = (&by_email, &by_phone) {
        if e_user.id != p_user.id {
            return Err(ApiError::conflict(
                "OWNER_CONFLICT",
                "البريد الإلكتروني ورقم الهاتف مرتبطان بحسابين مختلفين",
                None,
            ));
        }
    }

    if let Some(mut existing) = by_email.or(by_phone) {
        if existing.role == "customer" {
            db.prepare("UPDATE users SET role = 'vendor', updated_at = ?1 WHERE id = ?2")
                .bind(&[js_str(now), js_str(&existing.id)])?
                .run()
                .await?;
            existing.role = "vendor".to_string();
        }
        return Ok((existing, false));
    }

    let owner_name = sanitize_optional_text(
        payload.owner_name.as_deref(),
        80,
        "INVALID_OWNER_NAME",
        "اسم صاحب المطعم",
    )?
    .unwrap_or_else(|| fallback_name.chars().take(80).collect());

    let user_id = uuid::Uuid::new_v4().to_string();
    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let referral_code = format!("JE{}", suffix[..6].to_uppercase());

    db.prepare(
        "INSERT INTO users \
           (id, phone, email, google_sub, name, role, avatar_url, preferences, referral_code, created_at, updated_at) \
         VALUES (?1, ?2, ?3, NULL, ?4, 'vendor', NULL, '{}', ?5, ?6, ?7)",
    )
    .bind(&[
        js_str(&user_id),
        opt_str(owner_phone.as_deref()),
        opt_str(owner_email.as_deref()),
        js_str(&owner_name),
        js_str(&referral_code),
        js_str(now),
        js_str(now),
    ])?
    .run()
    .await?;

    Ok((
        AdminOwnerRow {
            id: user_id,
            name: owner_name,
            phone: owner_phone,
            email: owner_email,
            role: "vendor".to_string(),
        },
        true,
    ))
}

async fn create_vendor_inner(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let payload: CreateVendorRequest = parse_json(req).await?;

    let name = validate_restaurant_name(&payload.name)?;
    let name_ar = sanitize_optional_text(
        payload.name_ar.as_deref(),
        120,
        "INVALID_NAME_AR",
        "الاسم بالعربية",
    )?;
    let description = sanitize_optional_text(
        payload.description.as_deref(),
        500,
        "INVALID_DESCRIPTION",
        "الوصف",
    )?;
    let cuisine = sanitize_optional_text(
        payload.cuisine.as_deref(),
        80,
        "INVALID_CUISINE",
        "نوع المطبخ",
    )?;
    let phone = sanitize_optional_text(
        payload.phone.as_deref(),
        30,
        "INVALID_PHONE",
        "هاتف المطعم",
    )?;
    let address = sanitize_optional_text(
        payload.address.as_deref(),
        240,
        "INVALID_ADDRESS",
        "العنوان",
    )?;
    let wilaya = sanitize_optional_text(
        payload.wilaya.as_deref(),
        80,
        "INVALID_WILAYA",
        "الولاية",
    )?;
    let working_hours = sanitize_optional_text(
        payload.working_hours.as_deref(),
        120,
        "INVALID_WORKING_HOURS",
        "ساعات العمل",
    )?;
    let pickup_time = payload.pickup_time.unwrap_or(15);
    if !(1..=240).contains(&pickup_time) {
        return Err(ApiError::bad_request(
            "INVALID_PICKUP_TIME",
            "وقت التحضير المتوقع يجب أن يكون بين 1 و 240 دقيقة",
        ));
    }
    if let Some(rate) = payload.commission_rate {
        if !rate.is_finite() || rate < 0.0 || rate > 100.0 {
            return Err(ApiError::bad_request(
                "INVALID_COMMISSION_RATE",
                "commission_rate must be a number between 0 and 100",
            ));
        }
    }

    let db = get_db(&ctx.env)?;
    let settings = load_settings(&db).await?;
    let commission_rate = payload
        .commission_rate
        .unwrap_or(settings.default_commission_rate);
    let now = now_iso();

    let username = match payload
        .username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => {
            let valid = validate_explicit_username(raw)?;
            let exists = db
                .prepare("SELECT id FROM restaurants WHERE username = ?1 LIMIT 1")
                .bind(&[js_str(&valid)])?
                .first::<String>(Some("id"))
                .await?;
            if exists.is_some() {
                return Err(ApiError::conflict(
                    "USERNAME_TAKEN",
                    "اسم المستخدم هذا مستخدم بالفعل من طرف مطعم آخر",
                    None,
                ));
            }
            valid
        }
        None => {
            let suffix = &uuid::Uuid::new_v4().simple().to_string()[..6];
            generate_username_from_name(&name, suffix)
        }
    };

    let (owner, owner_created) = resolve_or_create_owner(&db, &payload, &name, &now).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let is_verified = bool_to_i64(payload.is_verified.unwrap_or(true));
    let delivery_enabled = bool_to_i64(payload.delivery_enabled.unwrap_or(false));

    db.prepare(
        "INSERT INTO restaurants \
           (id, owner_id, name, name_ar, username, description, cuisine, image_url, cover_url, \
            phone, address, wilaya, latitude, longitude, working_hours, \
            is_active, is_verified, is_open, delivery_enabled, delivery_radius_km, delivery_price_da, \
            free_delivery_min_da, delivery_zones, panic_mode, panic_until, commission_rate, \
            subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL, \
                 ?8, ?9, ?10, NULL, NULL, ?11, \
                 1, ?12, 1, ?13, 5.0, 200, \
                 NULL, '[]', 0, NULL, ?14, \
                 'free', 0.0, 0, ?15, 2, ?16, ?17)",
    )
    .bind(&[
        js_str(&id),
        js_str(&owner.id),
        js_str(&name),
        opt_str(name_ar.as_deref()),
        js_str(&username),
        opt_str(description.as_deref()),
        opt_str(cuisine.as_deref()),
        opt_str(phone.as_deref()),
        opt_str(address.as_deref()),
        opt_str(wilaya.as_deref()),
        opt_str(working_hours.as_deref()),
        js_i64(is_verified),
        js_i64(delivery_enabled),
        js_f64(commission_rate),
        js_i64(pickup_time),
        js_str(&now),
        js_str(&now),
    ])?
    .run()
    .await?;

    let created = load_vendor(&db, &id)
        .await?
        .ok_or_else(|| ApiError::internal("Restaurant disappeared after creation"))?;

    Ok(json!({
        "vendor": created.to_json(),
        "owner": {
            "id": owner.id,
            "name": owner.name,
            "phone": owner.phone,
            "email": owner.email,
            "role": owner.role,
            "created": owner_created,
        }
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
    /// Convenience alias: "active" | "pending" | "suspended"; `active` always verifies and activates.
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
    let payload: UpdateVendorRequest = parse_json(req).await?;

    let mut is_active = payload.is_active;
    let mut is_verified = payload.is_verified;
    if let Some(status) = payload.status.as_deref() {
        match status.trim() {
            "active" => {
                is_active = Some(true);
                is_verified = Some(true);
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
    // Never rewrite commission_rate implicitly: PRO keeps its current rate (custom or 0.0)
    // unless the caller explicitly sends commission_rate.
    let sql = "UPDATE restaurants SET \
               is_active = COALESCE(?1, is_active), \
               is_verified = COALESCE(?2, is_verified), \
               commission_rate = COALESCE(?3, commission_rate), \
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
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;

    let totals_stmt = db
        .prepare(
            "SELECT \
             COALESCE(SUM(CASE WHEN is_paid = 0 AND amount_da > 0 THEN amount_da ELSE 0 END), 0) AS total_pending_da, \
             COALESCE(SUM(CASE WHEN is_paid = 1 THEN amount_da ELSE 0 END), 0) AS total_collected_da \
             FROM commissions",
        )
        .bind(&[])?;
    let mut sql = COMMISSION_SELECT.to_string();
    if let Some(condition) = filter.sql_condition() {
        sql.push_str(" WHERE ");
        sql.push_str(condition);
    }
    sql.push_str(" ORDER BY c.created_at DESC LIMIT ?1 OFFSET ?2");
    let list_stmt = db
        .prepare(sql)
        .bind(&[js_i64(limit), js_i64(offset)])?;

    let results = db.batch(vec![totals_stmt, list_stmt]).await?;
    let mut iter = results.into_iter();
    let totals_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing commission totals result"))?;
    let list_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing commissions result"))?;

    let totals = totals_res
        .results::<CommissionTotalsRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty commission totals result"))?;
    let rows = list_res.results::<CommissionRow>()?;
    let commissions: Vec<Value> = rows.iter().map(CommissionRow::to_json).collect();

    Ok(json!({
        "filter": filter.as_str(),
        "total_pending_da": totals.total_pending_da,
        "total_collected_da": totals.total_collected_da,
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
    let update_result = db
        .prepare("UPDATE commissions SET is_paid = 1, paid_at = ?1 WHERE id = ?2 AND is_paid = 0")
        .bind(&[js_str(&now), js_str(&id)])?
        .run()
        .await?;
    let changes = update_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read commission update metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::conflict(
            "ALREADY_PAID",
            "Commission is already marked as paid",
            None,
        ));
    }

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
    respond(list_subscriptions_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_subscriptions_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;
    let now = now_iso();

    expire_stale_subscriptions(&db, &now).await?;

    let stats_stmt = db
        .prepare(
            "SELECT \
             COALESCE(SUM(CASE WHEN tier = 'pro' AND status = 'active' AND ends_at > ?1 THEN 1 ELSE 0 END), 0) AS active_pro_count, \
             COALESCE(SUM(CASE WHEN tier = 'pro' AND status != 'cancelled' THEN price_da ELSE 0 END), 0) AS total_pro_revenue_da \
             FROM subscriptions",
        )
        .bind(&[js_str(&now)])?;
    let list_sql =
        format!("{SUBSCRIPTION_SELECT} ORDER BY s.created_at DESC LIMIT ?1 OFFSET ?2");
    let list_stmt = db
        .prepare(list_sql)
        .bind(&[js_i64(limit), js_i64(offset)])?;

    let results = db.batch(vec![stats_stmt, list_stmt]).await?;
    let mut iter = results.into_iter();
    let stats_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing subscription stats result"))?;
    let list_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing subscriptions result"))?;

    let stats = stats_res
        .results::<SubscriptionStatsRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty subscription stats result"))?;
    let rows = list_res.results::<SubscriptionRow>()?;
    let subscriptions: Vec<Value> = rows.iter().map(|r| r.to_json(&now)).collect();

    Ok(json!({
        "active_pro_count": stats.active_pro_count,
        "total_pro_revenue_da": stats.total_pro_revenue_da,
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
    let payload: CreateSubscriptionRequest = parse_json(req).await?;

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
    let now_ms = worker::Date::now().as_millis();

    expire_stale_subscriptions(&db, &now).await?;

    let active_sql = format!(
        "{SUBSCRIPTION_SELECT} WHERE s.restaurant_id = ?1 AND s.status = 'active' ORDER BY s.ends_at DESC LIMIT 1"
    );
    let active = db
        .prepare(active_sql)
        .bind(&[js_str(&restaurant.id)])?
        .first::<SubscriptionRow>(None)
        .await?;

    let mut statements: Vec<D1PreparedStatement> = Vec::new();
    let row: SubscriptionRow;

    if tier == "pro" {
        if let Some(current) = active.as_ref().filter(|sub| sub.tier == "pro") {
            // Extend an active PRO subscription from max(now, current.ends_at).
            let base_ms = if current.ends_at.as_str() > now.as_str() {
                millis_from_iso(&current.ends_at).unwrap_or(now_ms).max(now_ms)
            } else {
                now_ms
            };
            let new_ends_at = iso_from_millis(base_ms + months_to_millis(months));
            statements.push(
                db.prepare("UPDATE subscriptions SET ends_at = ?1, price_da = ?2 WHERE id = ?3")
                    .bind(&[
                        js_str(&new_ends_at),
                        js_i64(price_da),
                        js_str(&current.id),
                    ])?,
            );
            row = SubscriptionRow {
                id: current.id.clone(),
                restaurant_id: restaurant.id.clone(),
                restaurant_name: Some(restaurant.name.clone()),
                tier: "pro".to_string(),
                price_da,
                status: "active".to_string(),
                starts_at: current.starts_at.clone(),
                ends_at: new_ends_at,
                created_at: current.created_at.clone(),
            };
        } else {
            // Respect idx_subscriptions_one_active: expire any active row before inserting.
            if let Some(current) = &active {
                statements.push(
                    db.prepare("UPDATE subscriptions SET status = 'expired' WHERE id = ?1")
                        .bind(&[js_str(&current.id)])?,
                );
            }
            let id = uuid::Uuid::new_v4().to_string();
            let ends_at = iso_from_millis(now_ms + months_to_millis(months));
            statements.push(
                db.prepare(
                    "INSERT INTO subscriptions (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
                     VALUES (?1, ?2, 'pro', ?3, 'active', ?4, ?5, ?6)",
                )
                .bind(&[
                    js_str(&id),
                    js_str(&restaurant.id),
                    js_i64(price_da),
                    js_str(&now),
                    js_str(&ends_at),
                    js_str(&now),
                ])?,
            );
            row = SubscriptionRow {
                id,
                restaurant_id: restaurant.id.clone(),
                restaurant_name: Some(restaurant.name.clone()),
                tier: "pro".to_string(),
                price_da,
                status: "active".to_string(),
                starts_at: now.clone(),
                ends_at,
                created_at: now.clone(),
            };
        }
        // Transition free -> pro resets commission to 0.0; an existing PRO override is preserved.
        statements.push(
            db.prepare(
                "UPDATE restaurants SET \
                 subscription_tier = 'pro', \
                 commission_rate = CASE WHEN subscription_tier = 'pro' THEN commission_rate ELSE 0.0 END, \
                 updated_at = ?1 \
                 WHERE id = ?2",
            )
            .bind(&[js_str(&now), js_str(&restaurant.id)])?,
        );
    } else {
        // Explicit downgrade to free: clear any active subscription row first.
        statements.push(
            db.prepare(
                "UPDATE subscriptions SET status = 'expired' \
                 WHERE restaurant_id = ?1 AND status = 'active'",
            )
            .bind(&[js_str(&restaurant.id)])?,
        );
        let id = uuid::Uuid::new_v4().to_string();
        let ends_at = iso_from_millis(now_ms + months_to_millis(months));
        statements.push(
            db.prepare(
                "INSERT INTO subscriptions (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
                 VALUES (?1, ?2, 'free', ?3, 'active', ?4, ?5, ?6)",
            )
            .bind(&[
                js_str(&id),
                js_str(&restaurant.id),
                js_i64(price_da),
                js_str(&now),
                js_str(&ends_at),
                js_str(&now),
            ])?,
        );
        statements.push(
            db.prepare(
                "UPDATE restaurants SET \
                 subscription_tier = 'free', \
                 commission_rate = ?1, \
                 updated_at = ?2 \
                 WHERE id = ?3",
            )
            .bind(&[
                js_f64(settings.default_commission_rate),
                js_str(&now),
                js_str(&restaurant.id),
            ])?,
        );
        row = SubscriptionRow {
            id,
            restaurant_id: restaurant.id.clone(),
            restaurant_name: Some(restaurant.name.clone()),
            tier: "free".to_string(),
            price_da,
            status: "active".to_string(),
            starts_at: now.clone(),
            ends_at,
            created_at: now.clone(),
        };
    }

    db.batch(statements).await?;
    Ok(json!({ "subscription": row.to_json(&now) }))
}

// ---------------------------------------------------------------------------------------------
// 5. GET /api/admin/referrals & POST /api/admin/referrals/:id/approve
// ---------------------------------------------------------------------------------------------

pub async fn list_referrals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_referrals_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_referrals_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;

    let status_stmt = db.prepare("SELECT status FROM referrals").bind(&[])?;
    let sql = format!("{REFERRAL_SELECT} ORDER BY r.created_at DESC LIMIT ?1 OFFSET ?2");
    let list_stmt = db
        .prepare(sql)
        .bind(&[js_i64(limit), js_i64(offset)])?;

    let results = db.batch(vec![status_stmt, list_stmt]).await?;
    let mut iter = results.into_iter();
    let status_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing referral statuses result"))?;
    let list_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing referrals result"))?;

    let status_rows = status_res.results::<ReferralStatusRow>()?;
    let rows = list_res.results::<ReferralRow>()?;

    let (total_referrals, pending_count, approved_count, claimed_count) =
        referral_counts(status_rows.iter().map(|r| r.status.as_str()));

    let mut referrals = Vec::with_capacity(rows.len());
    for row in &rows {
        referrals.push(row.to_json()?);
    }

    Ok(json!({
        "total_referrals": total_referrals,
        "pending_count": pending_count,
        "approved_count": approved_count,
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
            "REFERRAL_ALREADY_PROCESSED",
            format!(
                "Referral status is '{}'; only pending referrals can be approved",
                row.status
            ),
            None,
        ));
    }

    let now = now_iso();
    let settings = load_settings(&db).await?;
    let mut side_effects: Vec<D1PreparedStatement> = Vec::new();
    let mut loyalty_points_added = 0i64;
    let mut pro_ends_at: Option<String> = None;

    // Validate prerequisites and prepare reward statements before claiming the referral.
    match row.reward_type.as_str() {
        "credit_500_da" => {
            let points = settings.customer_referral_reward_da.max(0);
            loyalty_points_added = points;
            side_effects.push(
                db.prepare("UPDATE users SET loyalty_points = loyalty_points + ?1, updated_at = ?2 WHERE id = ?3")
                    .bind(&[js_i64(points), js_str(&now), js_str(&row.referrer_id)])?,
            );
        }
        "commission_free_month" => {
            let months = settings.vendor_referral_free_months;
            if months < 1 {
                return Err(ApiError::bad_request(
                    "VENDOR_REWARD_DISABLED",
                    "vendor_referral_free_months must be at least 1 to approve vendor referrals",
                ));
            }

            expire_stale_subscriptions(&db, &now).await?;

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
                    millis_from_iso(&sub.ends_at).unwrap_or(now_ms).max(now_ms)
                }
                _ => now_ms,
            };
            let new_end = iso_from_millis(base_ms + months_to_millis(months));
            pro_ends_at = Some(new_end.clone());

            if let Some(sub) = existing {
                side_effects.push(
                    db.prepare("UPDATE subscriptions SET ends_at = ?1 WHERE id = ?2")
                        .bind(&[js_str(&new_end), js_str(&sub.id)])?,
                );
            } else {
                // Respect idx_subscriptions_one_active before inserting the new PRO row.
                side_effects.push(
                    db.prepare(
                        "UPDATE subscriptions SET status = 'expired' \
                         WHERE restaurant_id = ?1 AND status = 'active'",
                    )
                    .bind(&[js_str(&restaurant.id)])?,
                );
                let sub_id = uuid::Uuid::new_v4().to_string();
                side_effects.push(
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
            side_effects.push(
                db.prepare(
                    "UPDATE restaurants SET \
                     subscription_tier = 'pro', \
                     commission_rate = CASE WHEN subscription_tier = 'pro' THEN commission_rate ELSE 0.0 END, \
                     updated_at = ?1 \
                     WHERE id = ?2",
                )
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

    // Atomically claim the referral first so concurrent approvals cannot both grant rewards.
    let claim_result = db
        .prepare(
            "UPDATE referrals SET status = 'claimed', reward_claimed_at = ?1 WHERE id = ?2 AND status = 'pending'",
        )
        .bind(&[js_str(&now), js_str(&id)])?
        .run()
        .await?;
    let changes = claim_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read referral claim metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::conflict(
            "REFERRAL_ALREADY_PROCESSED",
            "Referral has already been processed",
            None,
        ));
    }

    db.batch(side_effects).await?;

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
// 6. GET /api/admin/payouts & PATCH /api/admin/payouts/:id
// ---------------------------------------------------------------------------------------------

pub async fn list_payouts(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_payouts_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_payouts_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let status_filter = parse_payout_status_filter(query_param(req, "status").as_deref())?;
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;

    let summary_stmt = db
        .prepare(
            "SELECT COUNT(*) AS pending_count, COALESCE(SUM(amount_da), 0) AS total_pending_da \
             FROM payout_requests WHERE status = 'pending'",
        )
        .bind(&[])?;
    let list_stmt = db
        .prepare(
            "SELECT p.id, p.restaurant_id, r.name AS restaurant_name, p.amount_da, p.status, \
                    p.notes, p.created_at, p.processed_at \
             FROM payout_requests p LEFT JOIN restaurants r ON r.id = p.restaurant_id \
             WHERE (?1 IS NULL OR p.status = ?1) \
             ORDER BY p.created_at DESC LIMIT ?2 OFFSET ?3",
        )
        .bind(&[
            opt_str(status_filter.map(|value| value as &str)),
            js_i64(limit),
            js_i64(offset),
        ])?;

    let results = db.batch(vec![summary_stmt, list_stmt]).await?;
    let mut iter = results.into_iter();
    let summary_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing payout summary result"))?;
    let list_res = iter
        .next()
        .ok_or_else(|| ApiError::internal("Missing payouts result"))?;

    let summary = summary_res
        .results::<PayoutSummaryRow>()?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::internal("Empty payout summary result"))?;
    let rows = list_res.results::<PayoutRow>()?;
    let payouts: Vec<Value> = rows.iter().map(PayoutRow::to_json).collect();

    Ok(json!({
        "payouts": payouts,
        "pending_count": summary.pending_count,
        "total_pending_da": summary.total_pending_da,
    }))
}

#[derive(Debug, Deserialize)]
struct UpdatePayoutRequest {
    status: String,
    #[serde(default)]
    notes: Option<String>,
}

pub async fn update_payout(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(update_payout_inner(&mut req, &ctx).await, &ctx.data, 200)
}

async fn update_payout_inner(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing payout id"))?;
    let payload: UpdatePayoutRequest = parse_json(req).await?;
    let new_status = payload.status.trim().to_lowercase();
    if !matches!(new_status.as_str(), "approved" | "paid" | "rejected") {
        return Err(ApiError::bad_request(
            "INVALID_STATUS",
            "status must be one of approved, paid, rejected",
        ));
    }

    let db = get_db(&ctx.env)?;
    let select_sql = "SELECT p.id, p.restaurant_id, r.name AS restaurant_name, p.amount_da, p.status, \
                      p.notes, p.created_at, p.processed_at \
                      FROM payout_requests p LEFT JOIN restaurants r ON r.id = p.restaurant_id \
                      WHERE p.id = ?1";
    let current = db
        .prepare(select_sql)
        .bind(&[js_str(&id)])?
        .first::<PayoutRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Payout request not found"))?;

    if !is_valid_payout_transition(&current.status, &new_status) {
        return Err(ApiError::conflict(
            "INVALID_TRANSITION",
            format!(
                "Cannot transition payout from '{}' to '{}'",
                current.status, new_status
            ),
            None,
        ));
    }

    let notes = payload
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|notes| !notes.is_empty())
        .map(str::to_string);
    let now = now_iso();
    let update_result = db
        .prepare(
            "UPDATE payout_requests \
             SET status = ?1, notes = COALESCE(?2, notes), processed_at = ?3 \
             WHERE id = ?4 AND status = ?5",
        )
        .bind(&[
            js_str(&new_status),
            opt_str(notes.as_deref()),
            js_str(&now),
            js_str(&id),
            js_str(&current.status),
        ])?
        .run()
        .await?;
    let changes = update_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read payout update metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::conflict(
            "PAYOUT_ALREADY_PROCESSED",
            "Payout status changed before this update; reload and retry",
            None,
        ));
    }

    let updated = db
        .prepare(select_sql)
        .bind(&[js_str(&id)])?
        .first::<PayoutRow>(None)
        .await?
        .ok_or_else(|| ApiError::internal("Payout request disappeared after update"))?;
    Ok(json!({ "payout": updated.to_json() }))
}

// ---------------------------------------------------------------------------------------------
// 7. GET|PATCH /api/admin/settings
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
    let payload: UpdateSettingsRequest = parse_json(req).await?;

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
    let support_phone = match payload.support_phone.as_deref() {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Err(ApiError::bad_request(
                    "INVALID_SUPPORT_PHONE",
                    "support_phone cannot be empty",
                ));
            }
            let normalized = crate::auth::normalize_dz_phone(trimmed).ok_or_else(|| {
                ApiError::bad_request(
                    "INVALID_SUPPORT_PHONE",
                    "support_phone must be a valid Algerian phone number (e.g. +213555123456)",
                )
            })?;
            Some(normalized)
        }
        None => None,
    };

    let db = get_db(&ctx.env)?;
    let now = now_iso();
    let mut statements = vec![db
        .prepare(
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
        ])?];
    if let Some(rate) = payload.default_commission_rate {
        // Propagate the new default commission rate to free-tier restaurants atomically.
        statements.push(
            db.prepare(
                "UPDATE restaurants SET commission_rate = ?1, updated_at = ?2 \
                 WHERE subscription_tier = 'free'",
            )
            .bind(&[js_f64(rate), js_str(&now)])?,
        );
    }
    db.batch(statements).await?;

    load_settings(&db).await
}

// ---------------------------------------------------------------------------------------------
// 8. Flash Deals (Admin emergency controls + creation)
// ---------------------------------------------------------------------------------------------

const ADMIN_DEAL_SELECT: &str = concat!(
    "SELECT f.id, f.restaurant_id, r.name AS restaurant_name, f.title, f.title_ar, ",
    "f.description, f.discount_percent, f.scope, f.max_quantity, f.sold_quantity, ",
    "f.image_url, f.starts_at, f.ends_at, f.is_active, f.created_at, ",
    "r.image_url AS restaurant_image ",
    "FROM flash_deals f JOIN restaurants r ON r.id = f.restaurant_id "
);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DealFilter {
    All,
    Active,
    Scheduled,
    Ended,
}

impl DealFilter {
    fn parse(raw: Option<&str>) -> ApiResult<Self> {
        match raw.unwrap_or("all").trim() {
            "" | "all" => Ok(Self::All),
            "active" => Ok(Self::Active),
            "scheduled" => Ok(Self::Scheduled),
            "ended" => Ok(Self::Ended),
            other => Err(ApiError::bad_request(
                "INVALID_STATUS_FILTER",
                format!("Unsupported flash deal status filter: {other}"),
            )),
        }
    }

    fn matches(&self, status: &str) -> bool {
        match self {
            Self::All => true,
            Self::Active => status == "active",
            Self::Scheduled => status == "scheduled",
            Self::Ended => status == "ended",
        }
    }
}

fn deal_is_exhausted(deal: &FlashDeal) -> bool {
    if deal.scope == "all" {
        return deal
            .max_quantity
            .map(|max| deal.sold_quantity >= max)
            .unwrap_or(false);
    }
    deal.items.is_empty()
        || deal.items.iter().all(|item| {
            item.max_quantity
                .map(|max| item.sold_quantity >= max)
                .unwrap_or(false)
        })
}

fn classify_deal_status(deal: &FlashDeal, now: &str) -> &'static str {
    if !deal.is_active || deal.ends_at.as_str() <= now || deal_is_exhausted(deal) {
        return "ended";
    }
    if deal
        .starts_at
        .as_deref()
        .map(|starts_at| starts_at > now)
        .unwrap_or(false)
    {
        return "scheduled";
    }
    "active"
}

fn deal_with_status_json(deal: &FlashDeal, status: &str) -> ApiResult<Value> {
    let mut value = serde_json::to_value(deal)?;
    if let Value::Object(map) = &mut value {
        map.insert("status".to_string(), Value::String(status.to_string()));
    }
    Ok(value)
}

async fn load_admin_deal_by_id(db: &D1Database, id: &str) -> ApiResult<Option<FlashDeal>> {
    let sql = format!("{ADMIN_DEAL_SELECT}WHERE f.id = ?1 LIMIT 1");
    let row = db
        .prepare(sql.as_str())
        .bind(&[js_str(id)])?
        .first::<FlashDealRow>(None)
        .await?;
    let Some(row) = row else {
        return Ok(None);
    };
    let mut items_map = load_deal_items_map(db, std::slice::from_ref(&row.id)).await?;
    let items = items_map
        .remove(&row.id)
        .unwrap_or_default()
        .into_iter()
        .map(|item| item.into_model())
        .collect();
    Ok(Some(row.into_model(items)))
}

pub async fn list_deals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(list_deals_inner(&req, &ctx).await, &ctx.data, 200)
}

async fn list_deals_inner(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let filter = DealFilter::parse(query_param(req, "status").as_deref())?;
    let (limit, offset) = parse_pagination_params(
        query_param(req, "limit").as_deref(),
        query_param(req, "offset").as_deref(),
        DEFAULT_LIST_LIMIT,
        MAX_LIST_LIMIT,
    )?;
    let db = get_db(&ctx.env)?;
    let now = now_iso();

    let sql = format!("{ADMIN_DEAL_SELECT}ORDER BY f.created_at DESC");
    let rows: Vec<FlashDealRow> = db
        .prepare(sql.as_str())
        .bind(&[])?
        .all()
        .await?
        .results()?;
    let ids: Vec<String> = rows.iter().map(|row| row.id.clone()).collect();
    let mut items_map = load_deal_items_map(&db, &ids).await?;

    let mut active_count = 0i64;
    let mut scheduled_count = 0i64;
    let mut ended_count = 0i64;
    let mut filtered: Vec<Value> = Vec::new();

    for row in rows {
        let items = items_map
            .remove(&row.id)
            .unwrap_or_default()
            .into_iter()
            .map(|item| item.into_model())
            .collect();
        let deal = row.into_model(items);
        let status = classify_deal_status(&deal, &now);
        match status {
            "active" => active_count += 1,
            "scheduled" => scheduled_count += 1,
            _ => ended_count += 1,
        }
        if filter.matches(status) {
            filtered.push(deal_with_status_json(&deal, status)?);
        }
    }

    let total_deals = active_count + scheduled_count + ended_count;
    let start = offset as usize;
    let page = if start >= filtered.len() {
        Vec::new()
    } else {
        let end = start.saturating_add(limit as usize).min(filtered.len());
        filtered[start..end].to_vec()
    };

    Ok(json!({
        "total_deals": total_deals,
        "active_count": active_count,
        "scheduled_count": scheduled_count,
        "ended_count": ended_count,
        "deals": page,
    }))
}

#[derive(Debug, Deserialize)]
struct AdminCreateDealRequest {
    restaurant_id: String,
    #[serde(flatten)]
    deal: CreateFlashDealInput,
}

pub async fn create_deal(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(create_deal_inner(&mut req, &ctx).await, &ctx.data, 201)
}

async fn create_deal_inner(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let payload: AdminCreateDealRequest = parse_json(req).await?;
    let restaurant_id = payload.restaurant_id.trim().to_string();
    if restaurant_id.is_empty() {
        return Err(ApiError::bad_request(
            "MISSING_RESTAURANT_ID",
            "restaurant_id is required",
        ));
    }
    let db = get_db(&ctx.env)?;
    let restaurant_row = db
        .prepare("SELECT * FROM restaurants WHERE id = ?1 LIMIT 1")
        .bind(&[js_str(&restaurant_id)])?
        .first::<RestaurantRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let restaurant = restaurant_row.into_restaurant();

    let menu_rows = db
        .prepare("SELECT * FROM menu_items WHERE restaurant_id = ?1")
        .bind(&[js_str(&restaurant.id)])?
        .all()
        .await?
        .results::<MenuItemRow>()?;
    let menu_by_id: HashMap<String, MenuItem> = menu_rows
        .into_iter()
        .map(MenuItemRow::into_menu_item)
        .map(|item| (item.id.clone(), item))
        .collect();

    let deal = create_flash_deal(&db, &restaurant, &menu_by_id, payload.deal, false).await?;
    Ok(json!({ "deal": deal }))
}

#[derive(Debug, Deserialize)]
struct UpdateDealRequest {
    is_active: bool,
}

pub async fn update_deal(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(update_deal_inner(&mut req, &ctx).await, &ctx.data, 200)
}

fn ensure_deal_can_reactivate(deal: &FlashDeal, now: &str) -> ApiResult<()> {
    if deal.ends_at.as_str() <= now {
        return Err(ApiError::conflict(
            "DEAL_CANNOT_REACTIVATE",
            "لا يمكن إعادة تفعيل عرض سريع انتهت مدته بالفعل.",
            None,
        ));
    }
    if deal_is_exhausted(deal) {
        return Err(ApiError::conflict(
            "DEAL_CANNOT_REACTIVATE",
            "لا يمكن إعادة تفعيل عرض سريع نفدت كميته المخصصة.",
            None,
        ));
    }
    Ok(())
}

async fn update_deal_inner(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing deal id"))?;
    let payload: UpdateDealRequest = parse_json(req).await?;
    let db = get_db(&ctx.env)?;
    let existing = load_admin_deal_by_id(&db, &id)
        .await?
        .ok_or_else(|| ApiError::not_found("Flash deal not found"))?;
    let now = now_iso();
    if payload.is_active {
        ensure_deal_can_reactivate(&existing, &now)?;
    }

    let result = db
        .prepare("UPDATE flash_deals SET is_active = ?1 WHERE id = ?2")
        .bind(&[
            js_i64(if payload.is_active { 1 } else { 0 }),
            js_str(&id),
        ])?
        .run()
        .await?;
    let changes = result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read deal update metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::not_found("Flash deal not found"));
    }

    let deal = load_admin_deal_by_id(&db, &id)
        .await?
        .ok_or_else(|| ApiError::internal("Flash deal disappeared after update"))?;
    let status = classify_deal_status(&deal, &now);
    Ok(json!({ "deal": deal_with_status_json(&deal, status)? }))
}

pub async fn delete_deal(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    if let Err(err) = require_admin(&req, &ctx) {
        return err.into_response(&ctx.data);
    }
    respond(delete_deal_inner(&ctx).await, &ctx.data, 200)
}

async fn delete_deal_inner(ctx: &RouteContext<Cors>) -> ApiResult<Value> {
    let id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ID", "Missing deal id"))?;
    let db = get_db(&ctx.env)?;
    let result = db
        .prepare("DELETE FROM flash_deals WHERE id = ?1")
        .bind(&[js_str(&id)])?
        .run()
        .await?;
    let changes = result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read deal delete metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::not_found("Flash deal not found"));
    }
    Ok(json!({ "deleted": true }))
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commission_filters_are_consistent() {
        assert_eq!(
            CommissionFilter::parse(Some("all")).unwrap(),
            CommissionFilter::All
        );
        assert_eq!(CommissionFilter::parse(None).unwrap(), CommissionFilter::All);
        assert!(CommissionFilter::parse(Some("bogus")).is_err());

        assert_eq!(CommissionFilter::All.as_str(), "all");
        assert!(CommissionFilter::All.sql_condition().is_none());
        let pending = CommissionFilter::Pending.sql_condition().unwrap();
        assert!(pending.contains("c.is_paid = 0") && pending.contains("c.amount_da > 0"));
        assert!(CommissionFilter::Paid
            .sql_condition()
            .unwrap()
            .contains("c.is_paid = 1"));
        assert!(CommissionFilter::Pro
            .sql_condition()
            .unwrap()
            .contains("COALESCE(c.subscription_tier, r.subscription_tier)"));
    }

    #[test]
    fn vendor_kpis_and_filters_partition_rows() {
        let rows = vec![(1i64, 1i64), (1, 0), (0, 1), (0, 0)];
        let (active, pending) = vendor_kpis(rows.iter().copied());
        assert_eq!(active, 1); // active = verified && active
        assert_eq!(pending, 2); // pending = unverified
        let suspended = rows
            .iter()
            .filter(|(is_active, is_verified)| vendor_status(*is_active, *is_verified) == "suspended")
            .count();
        assert_eq!(suspended, 1);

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
        assert_eq!(
            VendorFilter::Active.sql_condition(),
            Some("is_verified != 0 AND is_active != 0")
        );
    }

    #[test]
    fn expired_subscriptions_are_not_counted_active() {
        let now = "2026-02-15T00:00:00.000Z";
        assert_eq!(
            effective_subscription_status("active", "2026-02-15T00:00:00.000Z", now),
            "expired"
        );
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
        assert_eq!(months_to_millis(1), 30 * MILLIS_PER_DAY);
        assert_eq!(months_to_millis(0), 0);
    }

    #[test]
    fn referral_counts_track_statuses() {
        let rows = ["pending", "claimed", "claimed", "approved"];
        let (total, pending, approved, claimed) = referral_counts(rows.iter().copied());
        assert_eq!(total, 4);
        assert_eq!(pending, 1);
        assert_eq!(approved, 1);
        assert_eq!(claimed, 2);
    }

    #[test]
    fn pagination_bounds_are_enforced() {
        assert_eq!(
            parse_pagination_params(None, None, 200, 200).unwrap(),
            (200, 0)
        );
        assert_eq!(
            parse_pagination_params(Some("50"), Some("10"), 200, 200).unwrap(),
            (50, 10)
        );
        assert_eq!(
            parse_pagination_params(Some("999"), None, 200, 200).unwrap(),
            (200, 0)
        );
        assert!(parse_pagination_params(Some("0"), None, 200, 200).is_err());
        assert!(parse_pagination_params(Some("abc"), None, 200, 200).is_err());
        assert!(parse_pagination_params(None, Some("-1"), 200, 200).is_err());
        assert!(parse_pagination_params(None, Some("x"), 200, 200).is_err());
    }

    #[test]
    fn payout_status_filters_and_transitions() {
        assert_eq!(parse_payout_status_filter(None).unwrap(), None);
        assert_eq!(parse_payout_status_filter(Some("all")).unwrap(), None);
        assert_eq!(
            parse_payout_status_filter(Some("pending")).unwrap(),
            Some("pending")
        );
        assert!(parse_payout_status_filter(Some("bogus")).is_err());

        assert!(is_valid_payout_transition("pending", "approved"));
        assert!(is_valid_payout_transition("pending", "paid"));
        assert!(is_valid_payout_transition("pending", "rejected"));
        assert!(is_valid_payout_transition("approved", "paid"));
        assert!(is_valid_payout_transition("approved", "rejected"));
        assert!(!is_valid_payout_transition("paid", "approved"));
        assert!(!is_valid_payout_transition("rejected", "approved"));
        assert!(!is_valid_payout_transition("pending", "pending"));
    }

    #[test]
    fn deal_reactivation_rejects_expired_and_exhausted_deals() {
        let now = "2026-12-18T12:00:00.000Z";
        let base = FlashDeal {
            id: "deal-1".to_string(),
            restaurant_id: "rest-1".to_string(),
            restaurant_name: None,
            title: "عرض".to_string(),
            title_ar: None,
            description: None,
            discount_percent: 25,
            scope: "all".to_string(),
            max_quantity: Some(10),
            sold_quantity: 4,
            remaining_quantity: Some(6),
            items: Vec::new(),
            image_url: None,
            starts_at: Some("2026-12-18T10:00:00.000Z".to_string()),
            ends_at: "2026-12-18T18:00:00.000Z".to_string(),
            is_active: false,
            created_at: None,
        };
        assert!(ensure_deal_can_reactivate(&base, now).is_ok());

        let expired = FlashDeal {
            ends_at: "2026-12-18T12:00:00.000Z".to_string(),
            ..base.clone()
        };
        let err = ensure_deal_can_reactivate(&expired, now).unwrap_err();
        assert_eq!(err.status, 409);
        assert_eq!(err.code, "DEAL_CANNOT_REACTIVATE");

        let exhausted = FlashDeal {
            sold_quantity: 10,
            remaining_quantity: Some(0),
            ..base
        };
        let err = ensure_deal_can_reactivate(&exhausted, now).unwrap_err();
        assert_eq!(err.status, 409);
        assert_eq!(err.code, "DEAL_CANNOT_REACTIVATE");
    }
}
