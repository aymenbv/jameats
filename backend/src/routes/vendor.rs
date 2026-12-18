use crate::auth::{self, AuthClaims};
use crate::db::{self, forward_order_hub_ws, iso_from_millis_f64 as iso_from_millis, js_i64, query_param};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::flash_deals::{self, CreateFlashDealInput};
use crate::models::{
    DeliveryZone, MenuItem, OrderEvent, OrderStatus, PayoutRequest, Restaurant, UserRole,
};
use crate::routes::helpers::{
    finish, generate_username_from_name, parse_json as parse_json_body, sanitize_optional_text,
    validate_explicit_username, validate_restaurant_name, MenuItemRow, OrderRow, RestaurantRow,
};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use serde_json::json;
use uuid::Uuid;
use worker::wasm_bindgen::JsValue;
use worker::{Cors, D1Database, D1PreparedStatement, Env, Request, Response, Result, RouteContext};

const ORDER_SELECT: &str = "SELECT o.*, u.name AS customer_name, u.phone AS customer_phone \
     FROM orders o LEFT JOIN users u ON u.id = o.customer_id";

fn vendor_claims(req: &Request, env: &Env) -> ApiResult<AuthClaims> {
    auth::require_role(req, env, &[UserRole::Vendor, UserRole::Admin])
}

fn deserialize_double_option<'de, D, T>(
    deserializer: D,
) -> std::result::Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

fn validate_non_empty(value: &str, code: &'static str, field: &str) -> ApiResult<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        Err(ApiError::bad_request(code, format!("{field} is required")))
    } else {
        Ok(trimmed.to_string())
    }
}

fn validate_non_negative(value: i64, code: &'static str, field: &str) -> ApiResult<()> {
    if value < 0 {
        Err(ApiError::bad_request(
            code,
            format!("{field} must be non-negative"),
        ))
    } else {
        Ok(())
    }
}

fn ensure_restaurant_active(restaurant: &Restaurant) -> ApiResult<()> {
    if restaurant.is_active {
        Ok(())
    } else {
        Err(ApiError {
            status: 403,
            code: "RESTAURANT_SUSPENDED",
            message: "Restaurant is suspended and cannot be modified".to_string(),
            details: None,
        })
    }
}

fn normalize_effective_panic(mut restaurant: Restaurant, now_iso: &str) -> Restaurant {
    restaurant.panic_mode = db::is_panic_active(
        restaurant.panic_mode,
        restaurant.panic_until.as_deref(),
        now_iso,
    );
    restaurant
}

fn validate_discount_price(price_da: i64, discount_price_da: Option<i64>) -> ApiResult<Option<i64>> {
    if let Some(discount) = discount_price_da {
        if discount <= 0 || discount >= price_da {
            return Err(ApiError::bad_request(
                "INVALID_DISCOUNT",
                format!(
                    "discount_price_da must be greater than 0 and less than price_da ({price_da})"
                ),
            ));
        }
    }
    Ok(discount_price_da)
}

fn validate_delivery_zones(zones: Vec<DeliveryZone>) -> ApiResult<Vec<DeliveryZone>> {
    let mut seen_ids = HashSet::new();
    let mut normalized = Vec::with_capacity(zones.len());
    for (index, mut zone) in zones.into_iter().enumerate() {
        let name = zone.name.trim().to_string();
        if name.is_empty() {
            return Err(ApiError::bad_request(
                "INVALID_DELIVERY_ZONE",
                format!("delivery_zones[{index}].name is required"),
            ));
        }
        let id = zone.id.trim().to_string();
        if id.is_empty() {
            return Err(ApiError::bad_request(
                "INVALID_DELIVERY_ZONE",
                format!("delivery_zones[{index}].id is required"),
            ));
        }
        if !seen_ids.insert(id.clone()) {
            return Err(ApiError::bad_request(
                "INVALID_DELIVERY_ZONE",
                format!("Duplicate delivery zone id: {id}"),
            ));
        }
        if zone.fee_da < 0 {
            return Err(ApiError::bad_request(
                "INVALID_DELIVERY_ZONE",
                format!("delivery_zones[{index}].fee_da must be non-negative"),
            ));
        }
        if let Some(min_order_da) = zone.min_order_da {
            if min_order_da < 0 {
                return Err(ApiError::bad_request(
                    "INVALID_DELIVERY_ZONE",
                    format!("delivery_zones[{index}].min_order_da must be non-negative"),
                ));
            }
        }
        zone.id = id;
        zone.name = name;
        normalized.push(zone);
    }
    Ok(normalized)
}

#[derive(Debug, Clone, PartialEq)]
struct EffectivePlan {
    tier: &'static str,
    commission_rate: f64,
    stale_pro: bool,
}

fn resolve_effective_plan(
    stored_tier: Option<&str>,
    stored_rate: f64,
    active_pro_ends_at: Option<&str>,
    default_rate: f64,
) -> EffectivePlan {
    if active_pro_ends_at.is_some() {
        return EffectivePlan {
            tier: "pro",
            commission_rate: 0.0,
            stale_pro: false,
        };
    }
    if stored_tier == Some("pro") {
        return EffectivePlan {
            tier: "free",
            commission_rate: default_rate,
            stale_pro: true,
        };
    }
    let commission_rate = if stored_rate.is_finite() && stored_rate >= 0.0 {
        stored_rate
    } else {
        default_rate
    };
    EffectivePlan {
        tier: "free",
        commission_rate,
        stale_pro: false,
    }
}

fn calculate_vendor_commission(
    total_da: i64,
    base_rate: f64,
    subscription_tier: &str,
) -> (f64, i64) {
    if subscription_tier == "pro" {
        (0.0, 0)
    } else {
        let amount = (total_da as f64 * base_rate / 100.0).round() as i64;
        (base_rate, amount)
    }
}

fn validate_status_transition(current: &OrderStatus, next: &OrderStatus) -> ApiResult<()> {
    if current.can_transition_to(next) {
        Ok(())
    } else {
        Err(ApiError::conflict(
            "INVALID_TRANSITION",
            format!(
                "Cannot transition order from {} to {}",
                current.as_str(),
                next.as_str()
            ),
            Some(json!({
                "current_status": current.as_str(),
                "requested_status": next.as_str(),
            })),
        ))
    }
}

// ============================================================
// Row models
// ============================================================

#[derive(Debug, Deserialize)]
struct PayoutRow {
    id: String,
    restaurant_id: String,
    amount_da: i64,
    status: String,
    notes: Option<String>,
    created_at: String,
    processed_at: Option<String>,
}

impl PayoutRow {
    fn into_model(self) -> PayoutRequest {
        PayoutRequest {
            id: self.id,
            restaurant_id: self.restaurant_id,
            amount_da: self.amount_da,
            status: self.status,
            notes: self.notes,
            created_at: self.created_at,
            processed_at: self.processed_at,
        }
    }
}

// ============================================================
// DB helpers
// ============================================================

async fn load_restaurant_by_id(db: &D1Database, id: &str) -> ApiResult<Option<Restaurant>> {
    let row = worker::query!(db, "SELECT * FROM restaurants WHERE id = ? LIMIT 1", id)?
        .first::<RestaurantRow>(None)
        .await?;
    Ok(row.map(RestaurantRow::into_restaurant))
}

async fn resolve_vendor_restaurant(
    req: &Request,
    db: &D1Database,
    claims: &AuthClaims,
) -> ApiResult<Restaurant> {
    if let Some(restaurant_id) = query_param(req, "restaurant_id") {
        let restaurant_id = restaurant_id.trim();
        if !restaurant_id.is_empty() {
            let restaurant = load_restaurant_by_id(db, restaurant_id)
                .await?
                .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
            if claims.role == UserRole::Admin || restaurant.owner_id == claims.user_id {
                return Ok(restaurant);
            }
            return Err(ApiError::forbidden(
                "You do not have access to this restaurant",
            ));
        }
    }

    let row = worker::query!(
        db,
        "SELECT * FROM restaurants WHERE owner_id = ? LIMIT 1",
        &claims.user_id
    )?
    .first::<RestaurantRow>(None)
    .await?;

    match row {
        Some(row) => Ok(row.into_restaurant()),
        None => {
            if claims.role == UserRole::Admin {
                Err(ApiError::not_found(
                    "No restaurant specified; pass ?restaurant_id= as admin",
                ))
            } else {
                Err(ApiError::not_found("No restaurant found for this vendor"))
            }
        }
    }
}

async fn fetch_menu_item(
    db: &D1Database,
    item_id: &str,
    restaurant_id: &str,
) -> ApiResult<Option<MenuItem>> {
    let row = worker::query!(
        db,
        "SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ? LIMIT 1",
        item_id,
        restaurant_id
    )?
    .first::<MenuItemRow>(None)
    .await?;
    Ok(row.map(MenuItemRow::into_menu_item))
}

async fn fetch_order_row(db: &D1Database, order_id: &str) -> ApiResult<Option<OrderRow>> {
    let sql = format!("{ORDER_SELECT} WHERE o.id = ? LIMIT 1");
    let row = worker::query!(db, sql, order_id)?
        .first::<OrderRow>(None)
        .await?;
    Ok(row)
}

async fn run_dynamic_update(
    db: &D1Database,
    table: &str,
    id: &str,
    sets: Vec<String>,
    mut binds: Vec<JsValue>,
) -> ApiResult<()> {
    if sets.is_empty() {
        return Ok(());
    }
    let sql = format!("UPDATE {table} SET {} WHERE id = ?", sets.join(", "));
    binds.push(JsValue::from_str(id));
    db.prepare(sql).bind(&binds)?.run().await?;
    Ok(())
}

fn push_nullable_string(
    sets: &mut Vec<String>,
    binds: &mut Vec<JsValue>,
    column: &str,
    value: Option<Option<String>>,
) {
    if let Some(value) = value {
        sets.push(format!("{column} = ?"));
        binds.push(match value {
            Some(s) => JsValue::from_str(&s),
            None => JsValue::NULL,
        });
    }
}

async fn load_default_commission_rate(db: &D1Database) -> ApiResult<f64> {
    let rate = worker::query!(
        db,
        "SELECT default_commission_rate FROM platform_settings WHERE id = 'default'"
    )
    .first::<f64>(Some("default_commission_rate"))
    .await?
    .unwrap_or(5.0);
    Ok(rate)
}

async fn load_pro_plan_price(db: &D1Database) -> ApiResult<i64> {
    let price_da = worker::query!(
        db,
        "SELECT pro_plan_price_da FROM platform_settings WHERE id = 'default'"
    )
    .first::<i64>(Some("pro_plan_price_da"))
    .await?
    .unwrap_or(5000);
    Ok(price_da)
}

async fn resolve_effective_plan_db(
    db: &D1Database,
    restaurant: &Restaurant,
    now: &str,
) -> ApiResult<EffectivePlan> {
    let active_ends_at: Option<String> = worker::query!(
        db,
        "SELECT ends_at FROM subscriptions WHERE restaurant_id = ? AND tier = 'pro' AND status = 'active' AND ends_at > ? ORDER BY ends_at DESC LIMIT 1",
        &restaurant.id,
        now
    )?
    .first::<String>(Some("ends_at"))
    .await?;

    let default_rate = load_default_commission_rate(db).await?;
    let plan = resolve_effective_plan(
        restaurant.subscription_tier.as_deref(),
        restaurant.commission_rate,
        active_ends_at.as_deref(),
        default_rate,
    );

    if plan.tier == "pro" {
        if restaurant.subscription_tier.as_deref() != Some("pro")
            || (restaurant.commission_rate - 0.0).abs() > f64::EPSILON
        {
            worker::query!(
                db,
                "UPDATE restaurants SET subscription_tier = 'pro', commission_rate = 0.0, updated_at = ? WHERE id = ?",
                now,
                &restaurant.id
            )?
            .run()
            .await?;
        }
    } else if plan.stale_pro {
        let statements = vec![
            worker::query!(
                db,
                "UPDATE subscriptions SET status = 'expired' WHERE restaurant_id = ? AND tier = 'pro' AND status = 'active' AND ends_at <= ?",
                &restaurant.id,
                now
            )?,
            worker::query!(
                db,
                "UPDATE restaurants SET subscription_tier = 'free', commission_rate = ?, updated_at = ? WHERE id = ? AND subscription_tier = 'pro'",
                plan.commission_rate,
                now,
                &restaurant.id
            )?,
        ];
        db.batch(statements).await?;
    }

    Ok(plan)
}

async fn fetch_available_balance_da(db: &D1Database, restaurant_id: &str) -> ApiResult<i64> {
    let balance: i64 = worker::query!(
        db,
        "SELECT \
            COALESCE((SELECT SUM(total_da) FROM orders WHERE restaurant_id = ? AND status = 'delivered'), 0) \
            - COALESCE((SELECT SUM(amount_da) FROM commissions WHERE restaurant_id = ?), 0) \
            - COALESCE((SELECT SUM(amount_da) FROM payout_requests WHERE restaurant_id = ? AND status IN ('pending', 'approved', 'paid')), 0) \
            AS balance_da",
        restaurant_id,
        restaurant_id,
        restaurant_id
    )?
    .first::<i64>(Some("balance_da"))
    .await?
    .unwrap_or(0);
    Ok(balance)
}

// ============================================================
// Vendor Restaurants
// ============================================================

pub async fn list_vendor_restaurants(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_list_vendor_restaurants(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_list_vendor_restaurants(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;

    let rows = if claims.role == UserRole::Admin {
        worker::query!(&db, "SELECT * FROM restaurants ORDER BY created_at DESC")
            .all()
            .await?
            .results::<RestaurantRow>()?
    } else {
        worker::query!(
            &db,
            "SELECT * FROM restaurants WHERE owner_id = ? ORDER BY created_at DESC",
            &claims.user_id
        )?
        .all()
        .await?
        .results::<RestaurantRow>()?
    };

    let now = db::now_iso();
    let restaurants = rows
        .into_iter()
        .map(RestaurantRow::into_restaurant)
        .map(|restaurant| normalize_effective_panic(restaurant, &now))
        .collect::<Vec<_>>();

    Ok(json_ok(&json!({ "restaurants": restaurants }), 200, &ctx.data)?)
}

const MAX_VENDOR_RESTAURANTS: i64 = 5;

#[derive(Debug, Deserialize)]
struct CreateVendorRestaurantPayload {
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
    delivery_enabled: Option<bool>,
    #[serde(default)]
    pickup_time: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct VendorQuotaRow {
    total_active: i64,
    pending_count: i64,
}

pub async fn create_restaurant(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_create_restaurant(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_create_restaurant(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let payload: CreateVendorRestaurantPayload = parse_json_body(req).await?;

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
        "رقم الهاتف",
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

    if claims.role != UserRole::Admin {
        let quota = worker::query!(
            &db,
            "SELECT \
               COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS total_active, \
               COALESCE(SUM(CASE WHEN is_active = 1 AND is_verified = 0 THEN 1 ELSE 0 END), 0) AS pending_count \
             FROM restaurants WHERE owner_id = ?",
            &claims.user_id
        )?
        .first::<VendorQuotaRow>(None)
        .await?
        .unwrap_or(VendorQuotaRow {
            total_active: 0,
            pending_count: 0,
        });

        if quota.pending_count >= 1 {
            return Err(ApiError::conflict(
                "PENDING_RESTAURANT_EXISTS",
                "لديك منشأة بانتظار الاعتماد بالفعل؛ يرجى انتظار مراجعة الإدارة قبل إضافة منشأة أخرى.",
                None,
            ));
        }
        if quota.total_active >= MAX_VENDOR_RESTAURANTS {
            return Err(ApiError::conflict(
                "MAX_RESTAURANTS_REACHED",
                format!(
                    "بلغت الحد الأقصى لعدد المنشآت المسموح به لهذا الحساب ({MAX_VENDOR_RESTAURANTS} منشآت)."
                ),
                None,
            ));
        }
    }

    let username = match payload.username.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => {
            let valid = validate_explicit_username(raw)?;
            let exists = worker::query!(
                &db,
                "SELECT id FROM restaurants WHERE username = ? LIMIT 1",
                &valid
            )?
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
            let suffix = &Uuid::new_v4().simple().to_string()[..6];
            generate_username_from_name(&name, suffix)
        }
    };

    let default_commission_rate = load_default_commission_rate(&db).await?;
    let id = Uuid::new_v4().to_string();
    let now = db::now_iso();
    let delivery_enabled = db::bool_to_i64(payload.delivery_enabled.unwrap_or(false));

    db.prepare(
        "INSERT INTO restaurants \
           (id, owner_id, name, name_ar, username, description, cuisine, image_url, cover_url, \
            phone, address, wilaya, latitude, longitude, working_hours, \
            is_active, is_verified, is_open, delivery_enabled, delivery_radius_km, delivery_price_da, \
            free_delivery_min_da, delivery_zones, panic_mode, panic_until, commission_rate, \
            subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL, \
                 ?8, ?9, ?10, NULL, NULL, ?11, \
                 1, 0, 1, ?12, 5.0, 200, \
                 NULL, '[]', 0, NULL, ?13, \
                 'free', 0.0, 0, ?14, 2, ?15, ?16)",
    )
    .bind(&[
        db::js_str(&id),
        db::js_str(&claims.user_id),
        db::js_str(&name),
        db::js_opt_str(name_ar.as_deref()),
        db::js_str(&username),
        db::js_opt_str(description.as_deref()),
        db::js_opt_str(cuisine.as_deref()),
        db::js_opt_str(phone.as_deref()),
        db::js_opt_str(address.as_deref()),
        db::js_opt_str(wilaya.as_deref()),
        db::js_opt_str(working_hours.as_deref()),
        js_i64(delivery_enabled),
        db::js_f64(default_commission_rate),
        js_i64(pickup_time),
        db::js_str(&now),
        db::js_str(&now),
    ])?
    .run()
    .await?;

    let restaurant = load_restaurant_by_id(&db, &id)
        .await?
        .ok_or_else(|| ApiError::internal("Restaurant not found after creation"))?;
    let restaurant = normalize_effective_panic(restaurant, &now);

    Ok(json_ok(&json!({ "restaurant": restaurant }), 201, &ctx.data)?)
}

// ============================================================
// Overview / Kitchen
// ============================================================

pub async fn overview(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_overview(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_overview(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    let now = db::now_iso();
    let restaurant = normalize_effective_panic(restaurant, &now);
    let (day_start, day_end) = db::today_algiers_utc_window();

    #[derive(Debug, Deserialize)]
    struct OverviewStatsRow {
        today_orders: i64,
        today_revenue_da: i64,
        active_orders: i64,
    }

    let stats = worker::query!(
        &db,
        "SELECT \
            COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? AND status != 'cancelled' THEN 1 ELSE 0 END), 0) AS today_orders, \
            COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? AND status != 'cancelled' THEN total_da ELSE 0 END), 0) AS today_revenue_da, \
            COALESCE(SUM(CASE WHEN status IN ('pending', 'accepted', 'cooking', 'ready') THEN 1 ELSE 0 END), 0) AS active_orders \
         FROM orders WHERE restaurant_id = ?",
        &day_start,
        &day_end,
        &day_start,
        &day_end,
        &restaurant.id
    )?
    .first::<OverviewStatsRow>(None)
    .await?
    .unwrap_or(OverviewStatsRow {
        today_orders: 0,
        today_revenue_da: 0,
        active_orders: 0,
    });

    let pending_commission_da: i64 = worker::query!(
        &db,
        "SELECT COALESCE(SUM(amount_da), 0) AS total FROM commissions WHERE restaurant_id = ? AND COALESCE(is_paid, 0) = 0",
        &restaurant.id
    )?
    .first::<i64>(Some("total"))
    .await?
    .unwrap_or(0);

    let recent_sql = format!(
        "{ORDER_SELECT} WHERE o.restaurant_id = ? ORDER BY o.created_at DESC LIMIT 10"
    );
    let recent_rows = worker::query!(&db, recent_sql, &restaurant.id)?
        .all()
        .await?
        .results::<OrderRow>()?;
    let recent_orders = recent_rows
        .into_iter()
        .map(|row| row.into_order_with_restaurant(Some(&restaurant)))
        .collect::<ApiResult<Vec<_>>>()?;

    let rating = restaurant.rating.unwrap_or(0.0);
    let body = json!({
        "restaurant": restaurant,
        "stats": {
            "today_orders": stats.today_orders,
            "today_revenue_da": stats.today_revenue_da,
            "active_orders": stats.active_orders,
            "rating": rating,
            "pending_commission_da": pending_commission_da,
        },
        "recent_orders": recent_orders,
    });
    Ok(json_ok(&body, 200, &ctx.data)?)
}

pub async fn kitchen_orders(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_kitchen_orders(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_kitchen_orders(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;

    let sql = format!(
        "{ORDER_SELECT} WHERE o.restaurant_id = ? AND o.status IN ('pending', 'accepted', 'cooking', 'ready') ORDER BY o.created_at ASC"
    );
    let rows = worker::query!(&db, sql, &restaurant.id)?
        .all()
        .await?
        .results::<OrderRow>()?;
    let orders = rows
        .into_iter()
        .map(|row| row.into_order_with_restaurant(Some(&restaurant)))
        .collect::<ApiResult<Vec<_>>>()?;

    let now = db::now_iso();
    let panic_active = db::is_panic_active(
        restaurant.panic_mode,
        restaurant.panic_until.as_deref(),
        &now,
    );
    let panic_until = restaurant.panic_until.clone();
    let body = json!({
        "orders": orders,
        "panic_mode": panic_active,
        "panic_until": panic_until,
    });
    Ok(json_ok(&body, 200, &ctx.data)?)
}

pub async fn kitchen_ws(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_kitchen_ws(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_kitchen_ws(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = auth::require_ws_role(req, &ctx.env, &[UserRole::Vendor, UserRole::Admin])?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    forward_order_hub_ws(req, &ctx.env, &restaurant.id, "kitchen", None).await
}

// ============================================================
// Order status / Panic mode
// ============================================================

#[derive(Debug, Deserialize)]
struct UpdateOrderStatusPayload {
    status: String,
    #[serde(default)]
    reason: Option<String>,
}

pub async fn update_order_status(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_update_order_status(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_update_order_status(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;

    let order_id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ORDER_ID", "Order id is required"))?;
    let payload: UpdateOrderStatusPayload = parse_json_body(req).await?;

    let row = fetch_order_row(&db, &order_id)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;
    if row.restaurant_id != restaurant.id {
        return Err(ApiError::forbidden(
            "Order does not belong to your restaurant",
        ));
    }
    let current_order = row.into_order_with_restaurant(Some(&restaurant))?;

    let next = OrderStatus::from_str(payload.status.trim()).ok_or_else(|| {
        ApiError::bad_request(
            "INVALID_STATUS",
            format!("Unknown order status: {}", payload.status),
        )
    })?;
    validate_status_transition(&current_order.status, &next)?;

    let now = db::now_iso();
    let cancellation_reason = if next == OrderStatus::Cancelled {
        payload
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|reason| !reason.is_empty())
            .map(str::to_string)
    } else {
        None
    };

    // Transition atomically from the status we validated against.
    let update_result = worker::query!(
        &db,
        "UPDATE orders SET status = ?, cancellation_reason = COALESCE(?, cancellation_reason), updated_at = ? WHERE id = ? AND restaurant_id = ? AND status = ?",
        next.as_str(),
        &cancellation_reason,
        &now,
        &current_order.id,
        &restaurant.id,
        current_order.status.as_str()
    )?
    .run()
    .await?;
    let changes = update_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read order update metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::conflict(
            "INVALID_TRANSITION",
            format!(
                "Order status changed concurrently from {}",
                current_order.status.as_str()
            ),
            Some(json!({
                "current_status": current_order.status.as_str(),
                "requested_status": next.as_str(),
            })),
        ));
    }

    let mut follow_up: Vec<D1PreparedStatement> = Vec::new();

    if next == OrderStatus::Cancelled {
        for item in &current_order.items {
            if item.quantity <= 0 {
                continue;
            }
            follow_up.push(worker::query!(
                &db,
                "UPDATE menu_items SET available = CASE WHEN stock_quantity = 0 THEN 1 ELSE available END, stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ? AND restaurant_id = ?",
                item.quantity,
                &now,
                &item.menu_item_id,
                &restaurant.id
            )?);
        }
    }

    if next == OrderStatus::Delivered {
        let plan = resolve_effective_plan_db(&db, &restaurant, &now).await?;
        let (effective_rate, amount) = calculate_vendor_commission(
            current_order.total_da,
            plan.commission_rate,
            plan.tier,
        );
        let commission_id = Uuid::new_v4().to_string();
        follow_up.push(worker::query!(
            &db,
            "INSERT OR IGNORE INTO commissions (id, restaurant_id, order_id, order_total_da, commission_rate, amount_da, subscription_tier, is_paid, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)",
            &commission_id,
            &restaurant.id,
            &current_order.id,
            current_order.total_da,
            effective_rate,
            amount,
            plan.tier,
            &now
        )?);
    }

    if !follow_up.is_empty() {
        db.batch(follow_up).await?;
    }

    let updated_row = fetch_order_row(&db, &current_order.id)
        .await?
        .ok_or_else(|| ApiError::internal("Order not found after update"))?;
    let updated_order = updated_row.into_order_with_restaurant(Some(&restaurant))?;

    let event = OrderEvent {
        event_type: "order_updated".to_string(),
        restaurant_id: restaurant.id.clone(),
        order: Some(updated_order.clone()),
        panic_mode: None,
        timestamp: db::now_iso(),
    };
    db::broadcast_order_event(&ctx.env, &event).await;

    Ok(json_ok(&json!({ "order": updated_order }), 200, &ctx.data)?)
}

#[derive(Debug, Deserialize)]
struct PanicModePayload {
    panic_mode: bool,
    #[serde(default)]
    duration_minutes: Option<i64>,
}

pub async fn update_panic_mode(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_update_panic_mode(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_update_panic_mode(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: PanicModePayload = parse_json_body(req).await?;

    let now_ms = worker::Date::now().as_millis() as f64;
    let now = db::now_iso();
    let panic_until = if payload.panic_mode {
        payload
            .duration_minutes
            .filter(|minutes| *minutes > 0)
            .map(|minutes| iso_from_millis(now_ms + (minutes as f64) * 60_000.0))
    } else {
        None
    };

    worker::query!(
        &db,
        "UPDATE restaurants SET panic_mode = ?, panic_until = ?, updated_at = ? WHERE id = ?",
        if payload.panic_mode { 1i64 } else { 0i64 },
        &panic_until,
        &now,
        &restaurant.id
    )?
    .run()
    .await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let updated = normalize_effective_panic(updated, &now);

    let event = OrderEvent {
        event_type: "panic_mode_updated".to_string(),
        restaurant_id: restaurant.id.clone(),
        order: None,
        panic_mode: Some(updated.panic_mode),
        timestamp: db::now_iso(),
    };
    db::broadcast_order_event(&ctx.env, &event).await;

    Ok(json_ok(&json!({ "restaurant": updated }), 200, &ctx.data)?)
}

// ============================================================
// Menu CRUD
// ============================================================

pub async fn list_menu(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_list_menu(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_list_menu(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;

    let rows = worker::query!(
        &db,
        "SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY category ASC, name ASC",
        &restaurant.id
    )?
    .all()
    .await?
    .results::<MenuItemRow>()?;
    let items = rows
        .into_iter()
        .map(MenuItemRow::into_menu_item)
        .collect::<Vec<_>>();

    Ok(json_ok(&json!({ "items": items }), 200, &ctx.data)?)
}

fn default_true() -> bool {
    true
}

fn default_preparation_time() -> i64 {
    15
}

#[derive(Debug, Deserialize)]
struct CreateMenuItemPayload {
    name: String,
    #[serde(default)]
    name_ar: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    description_ar: Option<String>,
    price_da: i64,
    #[serde(default)]
    discount_price_da: Option<i64>,
    #[serde(default)]
    image_url: Option<String>,
    category: String,
    #[serde(default = "default_true")]
    available: bool,
    #[serde(default)]
    stock_quantity: i64,
    #[serde(default = "default_preparation_time")]
    preparation_time_min: i64,
}

pub async fn create_menu_item(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_create_menu_item(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_create_menu_item(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: CreateMenuItemPayload = parse_json_body(req).await?;

    let name = validate_non_empty(&payload.name, "INVALID_NAME", "name")?;
    let category = validate_non_empty(&payload.category, "INVALID_CATEGORY", "category")?;
    validate_non_negative(payload.price_da, "INVALID_PRICE", "price_da")?;
    let discount_price_da =
        validate_discount_price(payload.price_da, payload.discount_price_da)?;
    validate_non_negative(payload.stock_quantity, "INVALID_STOCK", "stock_quantity")?;
    validate_non_negative(
        payload.preparation_time_min,
        "INVALID_PREPARATION_TIME",
        "preparation_time_min",
    )?;

    let id = Uuid::new_v4().to_string();
    let now = db::now_iso();

    worker::query!(
        &db,
        "INSERT INTO menu_items (id, restaurant_id, name, name_ar, description, description_ar, price_da, discount_price_da, image_url, category, available, stock_quantity, preparation_time_min, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &id,
        &restaurant.id,
        &name,
        &payload.name_ar,
        &payload.description,
        &payload.description_ar,
        payload.price_da,
        &discount_price_da,
        &payload.image_url,
        &category,
        if payload.available { 1i64 } else { 0i64 },
        payload.stock_quantity,
        payload.preparation_time_min,
        &now,
        &now
    )?
    .run()
    .await?;

    let item = fetch_menu_item(&db, &id, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::internal("Menu item not found after insert"))?;

    Ok(json_ok(&json!({ "item": item }), 201, &ctx.data)?)
}

#[derive(Debug, Deserialize)]
struct UpdateMenuItemPayload {
    #[serde(default)]
    name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    name_ar: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    description_ar: Option<Option<String>>,
    #[serde(default)]
    price_da: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    discount_price_da: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    image_url: Option<Option<String>>,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    available: Option<bool>,
    #[serde(default)]
    stock_quantity: Option<i64>,
    #[serde(default)]
    preparation_time_min: Option<i64>,
}

pub async fn update_menu_item(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_update_menu_item(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_update_menu_item(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;

    let item_id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ITEM_ID", "Menu item id is required"))?;
    let existing = fetch_menu_item(&db, &item_id, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Menu item not found"))?;

    let payload: UpdateMenuItemPayload = parse_json_body(req).await?;
    if let Some(price_da) = payload.price_da {
        validate_non_negative(price_da, "INVALID_PRICE", "price_da")?;
    }
    if payload.price_da.is_some() || payload.discount_price_da.is_some() {
        let effective_price_da = payload.price_da.unwrap_or(existing.price_da);
        let effective_discount_price_da = match payload.discount_price_da {
            Some(value) => value,
            None => existing.discount_price_da,
        };
        validate_discount_price(effective_price_da, effective_discount_price_da)?;
    }
    let mut sets: Vec<String> = Vec::new();
    let mut binds: Vec<JsValue> = Vec::new();

    if let Some(name) = payload.name.as_deref() {
        let name = validate_non_empty(name, "INVALID_NAME", "name")?;
        sets.push("name = ?".to_string());
        binds.push(JsValue::from_str(&name));
    }
    push_nullable_string(&mut sets, &mut binds, "name_ar", payload.name_ar);
    push_nullable_string(&mut sets, &mut binds, "description", payload.description);
    push_nullable_string(
        &mut sets,
        &mut binds,
        "description_ar",
        payload.description_ar,
    );
    if let Some(price_da) = payload.price_da {
        sets.push("price_da = ?".to_string());
        binds.push(js_i64(price_da));
    }
    if let Some(discount) = payload.discount_price_da {
        sets.push("discount_price_da = ?".to_string());
        binds.push(match discount {
            Some(value) => js_i64(value),
            None => JsValue::NULL,
        });
    }
    push_nullable_string(&mut sets, &mut binds, "image_url", payload.image_url);
    if let Some(category) = payload.category.as_deref() {
        let category = validate_non_empty(category, "INVALID_CATEGORY", "category")?;
        sets.push("category = ?".to_string());
        binds.push(JsValue::from_str(&category));
    }
    if let Some(available) = payload.available {
        sets.push("available = ?".to_string());
        binds.push(JsValue::from_f64(if available { 1.0 } else { 0.0 }));
    }
    if let Some(stock_quantity) = payload.stock_quantity {
        validate_non_negative(stock_quantity, "INVALID_STOCK", "stock_quantity")?;
        sets.push("stock_quantity = ?".to_string());
        binds.push(js_i64(stock_quantity));
    }
    if let Some(prep) = payload.preparation_time_min {
        validate_non_negative(prep, "INVALID_PREPARATION_TIME", "preparation_time_min")?;
        sets.push("preparation_time_min = ?".to_string());
        binds.push(js_i64(prep));
    }

    if sets.is_empty() {
        return Ok(json_ok(&json!({ "item": existing }), 200, &ctx.data)?);
    }

    let now = db::now_iso();
    sets.push("updated_at = ?".to_string());
    binds.push(JsValue::from_str(&now));
    run_dynamic_update(&db, "menu_items", &item_id, sets, binds).await?;

    let item = fetch_menu_item(&db, &item_id, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::internal("Menu item not found after update"))?;
    Ok(json_ok(&json!({ "item": item }), 200, &ctx.data)?)
}

pub async fn delete_menu_item(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_delete_menu_item(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_delete_menu_item(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;

    let item_id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ITEM_ID", "Menu item id is required"))?;
    if fetch_menu_item(&db, &item_id, &restaurant.id)
        .await?
        .is_none()
    {
        return Err(ApiError::not_found("Menu item not found"));
    }

    worker::query!(
        &db,
        "DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?",
        &item_id,
        &restaurant.id
    )?
    .run()
    .await?;

    Ok(json_ok(&json!({ "deleted": true }), 200, &ctx.data)?)
}

// ============================================================
// Flash Deals (Vendor: create/list only — cannot stop, edit, or delete)
// ============================================================

pub async fn list_deals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_list_deals(req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_list_deals(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = vendor_claims(&req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(&req, &db, &claims).await?;
    let deals = flash_deals::load_all_deals_for_restaurant(&db, &restaurant.id).await?;

    Ok(json_ok(
        &json!({
            "deals": deals,
            "limits": {
                "max_concurrent": flash_deals::MAX_CONCURRENT_DEALS_PER_RESTAURANT,
                "max_weekly": flash_deals::MAX_WEEKLY_DEALS_PER_RESTAURANT,
                "min_duration_hours": flash_deals::MIN_DEAL_DURATION_HOURS,
                "max_duration_hours": flash_deals::MAX_DEAL_DURATION_HOURS,
            },
        }),
        200,
        &ctx.data,
    )?)
}

pub async fn create_deal(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_create_deal(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_create_deal(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: CreateFlashDealInput = parse_json_body(req).await?;

    let rows = worker::query!(
        &db,
        "SELECT * FROM menu_items WHERE restaurant_id = ?",
        &restaurant.id
    )?
    .all()
    .await?
    .results::<MenuItemRow>()?;
    let menu_by_id: HashMap<String, MenuItem> = rows
        .into_iter()
        .map(MenuItemRow::into_menu_item)
        .map(|item| (item.id.clone(), item))
        .collect();

    let deal = flash_deals::create_flash_deal(&db, &restaurant, &menu_by_id, payload, true).await?;
    Ok(json_ok(&json!({ "deal": deal }), 201, &ctx.data)?)
}

// ============================================================
// Delivery / Settings
// ============================================================

#[derive(Debug, Deserialize)]
struct UpdateDeliveryPayload {
    #[serde(default)]
    delivery_enabled: Option<bool>,
    #[serde(default)]
    delivery_radius_km: Option<f64>,
    #[serde(default)]
    delivery_price_da: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    free_delivery_min_da: Option<Option<i64>>,
    #[serde(default)]
    delivery_zones: Option<Vec<DeliveryZone>>,
}

pub async fn update_delivery(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_update_delivery(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_update_delivery(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: UpdateDeliveryPayload = parse_json_body(req).await?;

    let mut sets: Vec<String> = Vec::new();
    let mut binds: Vec<JsValue> = Vec::new();

    if let Some(enabled) = payload.delivery_enabled {
        sets.push("delivery_enabled = ?".to_string());
        binds.push(JsValue::from_f64(if enabled { 1.0 } else { 0.0 }));
    }
    if let Some(radius) = payload.delivery_radius_km {
        if !radius.is_finite() || radius < 0.0 {
            return Err(ApiError::bad_request(
                "INVALID_RADIUS",
                "delivery_radius_km must be a non-negative number",
            ));
        }
        sets.push("delivery_radius_km = ?".to_string());
        binds.push(JsValue::from_f64(radius));
    }
    if let Some(price) = payload.delivery_price_da {
        validate_non_negative(price, "INVALID_PRICE", "delivery_price_da")?;
        sets.push("delivery_price_da = ?".to_string());
        binds.push(js_i64(price));
    }
    if let Some(free_min) = payload.free_delivery_min_da {
        sets.push("free_delivery_min_da = ?".to_string());
        binds.push(match free_min {
            Some(value) => {
                validate_non_negative(value, "INVALID_PRICE", "free_delivery_min_da")?;
                if value == 0 {
                    JsValue::NULL
                } else {
                    js_i64(value)
                }
            }
            None => JsValue::NULL,
        });
    }
    if let Some(zones) = payload.delivery_zones {
        let zones = validate_delivery_zones(zones)?;
        let zones_json = serde_json::to_string(&zones)?;
        sets.push("delivery_zones = ?".to_string());
        binds.push(JsValue::from_str(&zones_json));
    }

    if sets.is_empty() {
        let restaurant = normalize_effective_panic(restaurant, &db::now_iso());
        return Ok(json_ok(&json!({ "restaurant": restaurant }), 200, &ctx.data)?);
    }

    let now = db::now_iso();
    sets.push("updated_at = ?".to_string());
    binds.push(JsValue::from_str(&now));
    run_dynamic_update(&db, "restaurants", &restaurant.id, sets, binds).await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let updated = normalize_effective_panic(updated, &now);
    Ok(json_ok(&json!({ "restaurant": updated }), 200, &ctx.data)?)
}

#[derive(Debug, Deserialize)]
struct UpdateSettingsPayload {
    #[serde(default)]
    name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    name_ar: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    phone: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    address: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    wilaya: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    working_hours: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    latitude: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    longitude: Option<Option<f64>>,
    #[serde(default)]
    is_open: Option<bool>,
}

fn validate_restaurant_coordinates(
    latitude: Option<Option<f64>>,
    longitude: Option<Option<f64>>,
) -> ApiResult<Option<Option<(f64, f64)>>> {
    match (latitude, longitude) {
        (None, None) => Ok(None),
        (Some(None), Some(None)) => Ok(Some(None)),
        (Some(Some(lat)), Some(Some(lng))) => {
            if !lat.is_finite()
                || !lng.is_finite()
                || !(-90.0..=90.0).contains(&lat)
                || !(-180.0..=180.0).contains(&lng)
                || (lat == 0.0 && lng == 0.0)
            {
                return Err(ApiError::bad_request(
                    "INVALID_COORDINATES",
                    "إحداثيات موقع المطعم غير صالحة",
                ));
            }
            Ok(Some(Some((lat, lng))))
        }
        _ => Err(ApiError::bad_request(
            "INVALID_COORDINATES",
            "يرجى إدخال خط العرض وخط الطول معاً أو تركهما فارغين",
        )),
    }
}

pub async fn update_settings(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_update_settings(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_update_settings(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: UpdateSettingsPayload = parse_json_body(req).await?;

    let mut sets: Vec<String> = Vec::new();
    let mut binds: Vec<JsValue> = Vec::new();

    if let Some(name) = payload.name.as_deref() {
        let name = validate_non_empty(name, "INVALID_NAME", "name")?;
        sets.push("name = ?".to_string());
        binds.push(JsValue::from_str(&name));
    }
    push_nullable_string(&mut sets, &mut binds, "name_ar", payload.name_ar);
    push_nullable_string(&mut sets, &mut binds, "description", payload.description);
    push_nullable_string(&mut sets, &mut binds, "phone", payload.phone);
    push_nullable_string(&mut sets, &mut binds, "address", payload.address);
    push_nullable_string(&mut sets, &mut binds, "wilaya", payload.wilaya);
    push_nullable_string(&mut sets, &mut binds, "working_hours", payload.working_hours);
    if let Some(coords) = validate_restaurant_coordinates(payload.latitude, payload.longitude)? {
        sets.push("latitude = ?".to_string());
        sets.push("longitude = ?".to_string());
        match coords {
            Some((lat, lng)) => {
                binds.push(JsValue::from_f64(lat));
                binds.push(JsValue::from_f64(lng));
            }
            None => {
                binds.push(JsValue::NULL);
                binds.push(JsValue::NULL);
            }
        }
    }
    if let Some(is_open) = payload.is_open {
        sets.push("is_open = ?".to_string());
        binds.push(JsValue::from_f64(if is_open { 1.0 } else { 0.0 }));
    }

    if sets.is_empty() {
        let restaurant = normalize_effective_panic(restaurant, &db::now_iso());
        return Ok(json_ok(&json!({ "restaurant": restaurant }), 200, &ctx.data)?);
    }

    let now = db::now_iso();
    sets.push("updated_at = ?".to_string());
    binds.push(JsValue::from_str(&now));
    run_dynamic_update(&db, "restaurants", &restaurant.id, sets, binds).await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let updated = normalize_effective_panic(updated, &now);
    Ok(json_ok(&json!({ "restaurant": updated }), 200, &ctx.data)?)
}

pub async fn delete_restaurant(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_delete_restaurant(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_delete_restaurant(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let now = db::now_iso();

    let order_count: i64 = worker::query!(
        &db,
        "SELECT COUNT(*) AS count FROM orders WHERE restaurant_id = ?",
        &restaurant.id
    )?
    .first::<i64>(Some("count"))
    .await?
    .unwrap_or(0);

    if order_count > 0 {
        worker::query!(
            &db,
            "UPDATE restaurants SET is_active = 0, is_open = 0, updated_at = ? WHERE id = ?",
            &now,
            &restaurant.id
        )?
        .run()
        .await?;
        let updated = load_restaurant_by_id(&db, &restaurant.id)
            .await?
            .ok_or_else(|| ApiError::internal("Restaurant not found after soft delete"))?;
        let updated = normalize_effective_panic(updated, &now);
        return Ok(json_ok(
            &json!({ "deleted": true, "soft_deleted": true, "restaurant": updated }),
            200,
            &ctx.data,
        )?);
    }

    let statements = vec![
        worker::query!(
            &db,
            "DELETE FROM menu_items WHERE restaurant_id = ?",
            &restaurant.id
        )?,
        worker::query!(
            &db,
            "DELETE FROM flash_deals WHERE restaurant_id = ?",
            &restaurant.id
        )?,
        worker::query!(
            &db,
            "DELETE FROM commissions WHERE restaurant_id = ?",
            &restaurant.id
        )?,
        worker::query!(
            &db,
            "DELETE FROM subscriptions WHERE restaurant_id = ?",
            &restaurant.id
        )?,
        worker::query!(
            &db,
            "DELETE FROM payout_requests WHERE restaurant_id = ?",
            &restaurant.id
        )?,
        worker::query!(
            &db,
            "DELETE FROM restaurants WHERE id = ?",
            &restaurant.id
        )?,
    ];
    db.batch(statements).await?;

    Ok(json_ok(
        &json!({ "deleted": true, "soft_deleted": false }),
        200,
        &ctx.data,
    )?)
}

// ============================================================
// Earnings / Payouts / Subscription
// ============================================================

#[derive(Debug, Deserialize)]
struct EarningsTotalsRow {
    gross_revenue_da: i64,
    commission_due_da: i64,
}

#[derive(Debug, Deserialize, serde::Serialize)]
struct EarningsTransactionRow {
    id: String,
    order_number: i64,
    amount_da: i64,
    commission_da: i64,
    created_at: String,
}

pub async fn earnings(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_earnings(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_earnings(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;

    let period = query_param(req, "period").unwrap_or_else(|| "month".to_string());
    let days = match period.as_str() {
        "week" => 7,
        "month" => 30,
        "year" => 365,
        _ => {
            return Err(ApiError::bad_request(
                "INVALID_PERIOD",
                "period must be week, month, or year",
            ))
        }
    };

    let now = db::now_iso();
    let plan = resolve_effective_plan_db(&db, &restaurant, &now).await?;

    let now_ms = worker::Date::now().as_millis() as f64;
    let cutoff = iso_from_millis(now_ms - (days as f64) * 86_400_000.0);

    let totals = worker::query!(
        &db,
        "SELECT \
            COALESCE(SUM(o.total_da), 0) AS gross_revenue_da, \
            COALESCE(SUM(CASE WHEN COALESCE(c.is_paid, 0) = 0 THEN COALESCE(c.amount_da, 0) ELSE 0 END), 0) AS commission_due_da \
         FROM orders o LEFT JOIN commissions c ON c.order_id = o.id \
         WHERE o.restaurant_id = ? AND o.status = 'delivered' AND o.created_at >= ?",
        &restaurant.id,
        &cutoff
    )?
    .first::<EarningsTotalsRow>(None)
    .await?
    .unwrap_or(EarningsTotalsRow {
        gross_revenue_da: 0,
        commission_due_da: 0,
    });

    let mut transactions = worker::query!(
        &db,
        "SELECT o.id AS id, o.order_number AS order_number, o.total_da AS amount_da, \
            COALESCE(c.amount_da, 0) AS commission_da, o.created_at AS created_at \
         FROM orders o LEFT JOIN commissions c ON c.order_id = o.id \
         WHERE o.restaurant_id = ? AND o.status = 'delivered' AND o.created_at >= ? \
         ORDER BY o.created_at DESC LIMIT 101",
        &restaurant.id,
        &cutoff
    )?
    .all()
    .await?
    .results::<EarningsTransactionRow>()?;
    let transactions_truncated = transactions.len() > 100;
    if transactions_truncated {
        transactions.truncate(100);
    }

    let payout_rows = worker::query!(
        &db,
        "SELECT * FROM payout_requests WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT 50",
        &restaurant.id
    )?
    .all()
    .await?
    .results::<PayoutRow>()?;
    let payouts = payout_rows
        .into_iter()
        .map(PayoutRow::into_model)
        .collect::<Vec<_>>();

    let available_balance_da = fetch_available_balance_da(&db, &restaurant.id).await?;
    let pro_plan_price_da = load_pro_plan_price(&db).await?;
    let net_balance_da = totals.gross_revenue_da - totals.commission_due_da;

    let body = json!({
        "period": period,
        "gross_revenue_da": totals.gross_revenue_da,
        "commission_due_da": totals.commission_due_da,
        "net_balance_da": net_balance_da,
        "available_balance_da": available_balance_da,
        "subscription_tier": plan.tier,
        "commission_rate": plan.commission_rate,
        "pro_plan_price_da": pro_plan_price_da,
        "transactions": transactions,
        "transactions_truncated": transactions_truncated,
        "payouts": payouts,
    });
    Ok(json_ok(&body, 200, &ctx.data)?)
}

#[derive(Debug, Deserialize)]
struct PayoutPayload {
    amount_da: i64,
    #[serde(default)]
    notes: Option<String>,
}

pub async fn request_payout(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_request_payout(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_request_payout(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;
    ensure_restaurant_active(&restaurant)?;
    let payload: PayoutPayload = parse_json_body(req).await?;

    if payload.amount_da <= 0 {
        return Err(ApiError::bad_request(
            "INVALID_AMOUNT",
            "amount_da must be greater than zero",
        ));
    }

    let notes = payload
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|notes| !notes.is_empty())
        .map(str::to_string);
    let id = Uuid::new_v4().to_string();
    let now = db::now_iso();

    let insert_result = worker::query!(
        &db,
        "INSERT INTO payout_requests (id, restaurant_id, amount_da, status, notes, created_at, processed_at) \
         SELECT ?, ?, ?, 'pending', ?, ?, NULL \
         WHERE ( \
             COALESCE((SELECT SUM(total_da) FROM orders WHERE restaurant_id = ? AND status = 'delivered'), 0) \
             - COALESCE((SELECT SUM(amount_da) FROM commissions WHERE restaurant_id = ?), 0) \
             - COALESCE((SELECT SUM(amount_da) FROM payout_requests WHERE restaurant_id = ? AND status IN ('pending', 'approved', 'paid')), 0) \
         ) >= ?",
        &id,
        &restaurant.id,
        payload.amount_da,
        &notes,
        &now,
        &restaurant.id,
        &restaurant.id,
        &restaurant.id,
        payload.amount_da
    )?
    .run()
    .await?;
    let changes = insert_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read payout insert metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        let available_balance = fetch_available_balance_da(&db, &restaurant.id)
            .await
            .unwrap_or(0);
        return Err(ApiError::bad_request(
            "INSUFFICIENT_BALANCE",
            format!(
                "Requested amount {} exceeds available balance {}",
                payload.amount_da,
                available_balance.max(0)
            ),
        ));
    }

    let row = worker::query!(
        &db,
        "SELECT * FROM payout_requests WHERE id = ? LIMIT 1",
        &id
    )?
    .first::<PayoutRow>(None)
    .await?
    .ok_or_else(|| ApiError::internal("Payout request not found after insert"))?;

    Ok(json_ok(
        &json!({ "payout": row.into_model() }),
        201,
        &ctx.data,
    )?)
}

pub async fn subscribe_pro(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_subscribe_pro(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_subscribe_pro(
    req: &mut Request,
    ctx: &RouteContext<Cors>,
) -> ApiResult<Response> {
    let _claims = vendor_claims(req, &ctx.env)?;
    Err(ApiError {
        status: 403,
        code: "PRO_MANUAL_ACTIVATION_REQUIRED",
        message: "تفعيل أو تمديد باقة JamEats Pro يتم عبر الإدارة بعد التواصل وتسوية الاشتراك."
            .to_string(),
        details: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commission_free_plan_applies_rate_with_rounding() {
        let (rate, amount) = calculate_vendor_commission(1550, 5.0, "free");
        assert_eq!(rate, 5.0);
        assert_eq!(amount, 78);
        assert_eq!(calculate_vendor_commission(900, 5.0, "free").1, 45);
        assert_eq!(calculate_vendor_commission(10, 5.0, "free").1, 1);
    }

    #[test]
    fn commission_pro_plan_is_zero() {
        let (rate, amount) = calculate_vendor_commission(1550, 5.0, "pro");
        assert_eq!(rate, 0.0);
        assert_eq!(amount, 0);
    }

    #[test]
    fn vendor_status_transitions_valid_and_invalid() {
        assert!(validate_status_transition(&OrderStatus::Pending, &OrderStatus::Accepted).is_ok());
        assert!(validate_status_transition(&OrderStatus::Pending, &OrderStatus::Cancelled).is_ok());
        assert!(validate_status_transition(&OrderStatus::Accepted, &OrderStatus::Cooking).is_ok());
        assert!(validate_status_transition(&OrderStatus::Cooking, &OrderStatus::Ready).is_ok());
        assert!(validate_status_transition(&OrderStatus::Ready, &OrderStatus::Delivered).is_ok());
        assert!(validate_status_transition(&OrderStatus::Ready, &OrderStatus::Cancelled).is_ok());

        for (current, next) in [
            (OrderStatus::Pending, OrderStatus::Cooking),
            (OrderStatus::Pending, OrderStatus::Delivered),
            (OrderStatus::Accepted, OrderStatus::Ready),
            (OrderStatus::Delivered, OrderStatus::Cancelled),
            (OrderStatus::Delivered, OrderStatus::Accepted),
            (OrderStatus::Cancelled, OrderStatus::Accepted),
            (OrderStatus::Ready, OrderStatus::Ready),
        ] {
            let err = validate_status_transition(&current, &next).unwrap_err();
            assert_eq!(err.status, 409);
            assert_eq!(err.code, "INVALID_TRANSITION");
        }
    }

    #[test]
    fn discount_price_validation_rejects_invalid_values() {
        assert_eq!(validate_discount_price(1000, None).unwrap(), None);
        assert_eq!(validate_discount_price(1000, Some(750)).unwrap(), Some(750));

        for bad in [Some(0), Some(-1), Some(1000), Some(1200)] {
            let err = validate_discount_price(1000, bad).unwrap_err();
            assert_eq!(err.status, 400);
            assert_eq!(err.code, "INVALID_DISCOUNT");
        }
    }

    #[test]
    fn delivery_zone_validation_enforces_name_id_and_amounts() {
        let zones = validate_delivery_zones(vec![
            DeliveryZone {
                id: " zone-1 ".to_string(),
                name: "  باب الزوار  ".to_string(),
                fee_da: 200,
                min_order_da: Some(1000),
                active: true,
            },
            DeliveryZone {
                id: "zone-2".to_string(),
                name: "الحراش".to_string(),
                fee_da: 0,
                min_order_da: None,
                active: false,
            },
        ])
        .unwrap();
        assert_eq!(zones.len(), 2);
        assert_eq!(zones[0].id, "zone-1");
        assert_eq!(zones[0].name, "باب الزوار");

        let invalid_cases = [
            vec![DeliveryZone {
                id: "empty-name".to_string(),
                name: "   ".to_string(),
                fee_da: 0,
                min_order_da: None,
                active: true,
            }],
            vec![DeliveryZone {
                id: "   ".to_string(),
                name: "A".to_string(),
                fee_da: 0,
                min_order_da: None,
                active: true,
            }],
            vec![
                DeliveryZone {
                    id: "dup".to_string(),
                    name: "A".to_string(),
                    fee_da: 0,
                    min_order_da: None,
                    active: true,
                },
                DeliveryZone {
                    id: " dup ".to_string(),
                    name: "B".to_string(),
                    fee_da: 100,
                    min_order_da: None,
                    active: true,
                },
            ],
            vec![DeliveryZone {
                id: "negative-fee".to_string(),
                name: "A".to_string(),
                fee_da: -1,
                min_order_da: None,
                active: true,
            }],
            vec![DeliveryZone {
                id: "negative-min".to_string(),
                name: "A".to_string(),
                fee_da: 100,
                min_order_da: Some(-5),
                active: true,
            }],
        ];

        for case in invalid_cases {
            let err = validate_delivery_zones(case).unwrap_err();
            assert_eq!(err.status, 400);
            assert_eq!(err.code, "INVALID_DELIVERY_ZONE");
        }
    }

    #[test]
    fn effective_plan_requires_active_pro_subscription_and_downgrades_expired() {
        let active = resolve_effective_plan(
            Some("free"),
            5.0,
            Some("2027-01-01T00:00:00.000Z"),
            5.0,
        );
        assert_eq!(active.tier, "pro");
        assert_eq!(active.commission_rate, 0.0);
        assert!(!active.stale_pro);

        let expired = resolve_effective_plan(Some("pro"), 0.0, None, 7.5);
        assert_eq!(expired.tier, "free");
        assert_eq!(expired.commission_rate, 7.5);
        assert!(expired.stale_pro);

        let free = resolve_effective_plan(Some("free"), 4.0, None, 7.5);
        assert_eq!(free.tier, "free");
        assert_eq!(free.commission_rate, 4.0);
        assert!(!free.stale_pro);
    }

    #[test]
    fn restaurant_coordinate_validation_handles_valid_clear_and_invalid() {
        assert_eq!(validate_restaurant_coordinates(None, None).unwrap(), None);
        assert_eq!(
            validate_restaurant_coordinates(Some(None), Some(None)).unwrap(),
            Some(None)
        );
        assert_eq!(
            validate_restaurant_coordinates(Some(Some(32.4909)), Some(Some(3.6735))).unwrap(),
            Some(Some((32.4909, 3.6735)))
        );

        let invalid_cases = [
            (Some(Some(32.49)), None),
            (None, Some(Some(3.67))),
            (Some(Some(32.49)), Some(None)),
            (Some(Some(0.0)), Some(Some(0.0))),
            (Some(Some(91.0)), Some(Some(3.67))),
            (Some(Some(32.49)), Some(Some(181.0))),
            (Some(Some(f64::NAN)), Some(Some(3.67))),
        ];
        for (lat, lng) in invalid_cases {
            let err = validate_restaurant_coordinates(lat, lng).unwrap_err();
            assert_eq!(err.status, 400);
            assert_eq!(err.code, "INVALID_COORDINATES");
        }
    }
}
