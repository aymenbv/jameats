use crate::auth::{self, AuthClaims};
use crate::db;
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{
    DeliveryLocation, DeliveryZone, MenuItem, Order, OrderEvent, OrderItem, OrderStatus,
    PayoutRequest, Restaurant, Subscription, UserRole,
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;
use worker::wasm_bindgen::JsValue;
use worker::{
    Cors, D1Database, D1PreparedStatement, Env, Headers, Method, Request, RequestInit, Response,
    Result, RouteContext,
};

const ORDER_SELECT: &str = "SELECT o.*, u.name AS customer_name, u.phone AS customer_phone \
     FROM orders o LEFT JOIN users u ON u.id = o.customer_id";

fn finish(result: ApiResult<Response>, cors: &Cors) -> Result<Response> {
    match result {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(cors),
    }
}

fn query_param(req: &Request, key: &str) -> Option<String> {
    let url = req.url().ok()?;
    for (k, v) in url.query_pairs() {
        if k.as_ref() == key {
            return Some(v.into_owned());
        }
    }
    None
}

fn vendor_claims(req: &Request, env: &Env) -> ApiResult<AuthClaims> {
    auth::require_role(req, env, &[UserRole::Vendor, UserRole::Admin])
}

async fn parse_json_body<T: serde::de::DeserializeOwned>(req: &mut Request) -> ApiResult<T> {
    let text = req
        .text()
        .await
        .map_err(|e| ApiError::bad_request("INVALID_JSON", e.to_string()))?;
    if text.trim().is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_JSON",
            "Request body is required",
        ));
    }
    serde_json::from_str::<T>(&text).map_err(ApiError::from)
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

fn iso_from_millis(millis: f64) -> String {
    let date = worker::js_sys::Date::new(&JsValue::from_f64(millis));
    date.to_iso_string()
        .as_string()
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

fn js_i64(value: i64) -> JsValue {
    JsValue::from_f64(value as f64)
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
struct RestaurantRow {
    id: String,
    owner_id: String,
    name: String,
    name_ar: Option<String>,
    username: String,
    description: Option<String>,
    cuisine: Option<String>,
    image_url: Option<String>,
    cover_url: Option<String>,
    phone: Option<String>,
    address: Option<String>,
    wilaya: Option<String>,
    latitude: Option<f64>,
    longitude: Option<f64>,
    working_hours: Option<String>,
    is_active: i64,
    is_verified: i64,
    delivery_enabled: i64,
    delivery_radius_km: f64,
    delivery_price_da: i64,
    free_delivery_min_da: Option<i64>,
    delivery_zones: String,
    panic_mode: i64,
    panic_until: Option<String>,
    commission_rate: f64,
    subscription_tier: String,
    rating: f64,
    review_count: i64,
    pickup_time: i64,
    price_level: i64,
    created_at: String,
    updated_at: String,
}

impl RestaurantRow {
    fn into_model(self) -> Restaurant {
        let delivery_zones =
            serde_json::from_str::<Vec<DeliveryZone>>(&self.delivery_zones).unwrap_or_default();
        Restaurant {
            id: self.id,
            owner_id: self.owner_id,
            name: self.name,
            name_ar: self.name_ar,
            username: self.username,
            description: self.description,
            cuisine: self.cuisine,
            image_url: self.image_url,
            cover_url: self.cover_url,
            phone: self.phone,
            address: self.address,
            wilaya: self.wilaya,
            latitude: self.latitude,
            longitude: self.longitude,
            working_hours: self.working_hours,
            is_active: self.is_active != 0,
            is_verified: self.is_verified != 0,
            delivery_enabled: self.delivery_enabled != 0,
            delivery_radius_km: self.delivery_radius_km,
            delivery_price_da: self.delivery_price_da,
            free_delivery_min_da: self.free_delivery_min_da,
            delivery_zones: Some(delivery_zones),
            panic_mode: self.panic_mode != 0,
            panic_until: self.panic_until,
            commission_rate: self.commission_rate,
            subscription_tier: Some(self.subscription_tier),
            rating: Some(self.rating),
            review_count: Some(self.review_count),
            pickup_time: Some(self.pickup_time),
            price_level: Some(self.price_level),
            created_at: self.created_at,
            updated_at: Some(self.updated_at),
        }
    }
}

#[derive(Debug, Deserialize)]
struct MenuItemRow {
    id: String,
    restaurant_id: String,
    name: String,
    name_ar: Option<String>,
    description: Option<String>,
    description_ar: Option<String>,
    price_da: i64,
    discount_price_da: Option<i64>,
    image_url: Option<String>,
    category: String,
    available: i64,
    stock_quantity: i64,
    preparation_time_min: i64,
    created_at: String,
    updated_at: String,
}

impl MenuItemRow {
    fn into_model(self) -> MenuItem {
        MenuItem {
            id: self.id,
            restaurant_id: self.restaurant_id,
            name: self.name,
            name_ar: self.name_ar,
            description: self.description,
            description_ar: self.description_ar,
            price_da: self.price_da,
            discount_price_da: self.discount_price_da,
            image_url: self.image_url,
            category: self.category,
            available: self.available != 0,
            stock_quantity: self.stock_quantity,
            preparation_time_min: self.preparation_time_min,
            created_at: Some(self.created_at),
            updated_at: Some(self.updated_at),
        }
    }
}

#[derive(Debug, Deserialize)]
struct OrderRow {
    id: String,
    order_number: i64,
    customer_id: String,
    customer_name: Option<String>,
    customer_phone: Option<String>,
    restaurant_id: String,
    status: String,
    items_json: String,
    subtotal_da: i64,
    delivery_fee_da: i64,
    discount_da: i64,
    total_da: i64,
    is_delivery: i64,
    delivery_location_json: Option<String>,
    delivery_notes: Option<String>,
    cancellation_reason: Option<String>,
    created_at: String,
    updated_at: String,
}

impl OrderRow {
    fn into_model(self, restaurant: Option<&Restaurant>) -> ApiResult<Order> {
        let status = OrderStatus::from_str(&self.status).ok_or_else(|| {
            ApiError::internal(format!("Invalid order status in database: {}", self.status))
        })?;
        let items: Vec<OrderItem> = serde_json::from_str(&self.items_json).map_err(|e| {
            ApiError::internal(format!("Invalid items_json for order {}: {e}", self.id))
        })?;
        let delivery_location = match self.delivery_location_json.as_deref() {
            Some(raw) if !raw.trim().is_empty() && raw.trim() != "null" => Some(
                serde_json::from_str::<DeliveryLocation>(raw).map_err(|e| {
                    ApiError::internal(format!(
                        "Invalid delivery_location_json for order {}: {e}",
                        self.id
                    ))
                })?,
            ),
            _ => None,
        };
        let (restaurant_name, restaurant_phone, restaurant_image) = match restaurant {
            Some(r) => (Some(r.name.clone()), r.phone.clone(), r.image_url.clone()),
            None => (None, None, None),
        };
        Ok(Order {
            id: self.id,
            order_number: self.order_number,
            customer_id: self.customer_id,
            customer_name: self.customer_name,
            customer_phone: self.customer_phone,
            restaurant_id: self.restaurant_id,
            restaurant_name,
            restaurant_phone,
            restaurant_image,
            status,
            items,
            subtotal_da: self.subtotal_da,
            delivery_fee_da: self.delivery_fee_da,
            discount_da: self.discount_da,
            total_da: self.total_da,
            delivery_location,
            delivery_notes: self.delivery_notes,
            is_delivery: self.is_delivery != 0,
            cancellation_reason: self.cancellation_reason,
            created_at: self.created_at,
            updated_at: self.updated_at,
        })
    }
}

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
    Ok(row.map(RestaurantRow::into_model))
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
        Some(row) => Ok(row.into_model()),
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
    Ok(row.map(MenuItemRow::into_model))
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
    let today = &now[..10.min(now.len())];

    #[derive(Debug, Deserialize)]
    struct OverviewStatsRow {
        today_orders: i64,
        today_revenue_da: i64,
        active_orders: i64,
    }

    let stats = worker::query!(
        &db,
        "SELECT \
            COALESCE(SUM(CASE WHEN substr(created_at, 1, 10) = ? AND status != 'cancelled' THEN 1 ELSE 0 END), 0) AS today_orders, \
            COALESCE(SUM(CASE WHEN substr(created_at, 1, 10) = ? AND status != 'cancelled' THEN total_da ELSE 0 END), 0) AS today_revenue_da, \
            COALESCE(SUM(CASE WHEN status IN ('pending', 'accepted', 'cooking', 'ready') THEN 1 ELSE 0 END), 0) AS active_orders \
         FROM orders WHERE restaurant_id = ?",
        today,
        today,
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
        "SELECT COALESCE(SUM(amount_da), 0) AS total FROM commissions WHERE restaurant_id = ? AND is_paid = 0",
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
        .map(|row| row.into_model(Some(&restaurant)))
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
        .map(|row| row.into_model(Some(&restaurant)))
        .collect::<ApiResult<Vec<_>>>()?;

    let body = json!({
        "orders": orders,
        "panic_mode": restaurant.panic_mode,
    });
    Ok(json_ok(&body, 200, &ctx.data)?)
}

fn is_websocket_upgrade(req: &Request) -> bool {
    req.headers()
        .get("Upgrade")
        .ok()
        .flatten()
        .map(|value| value.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

pub async fn kitchen_ws(mut req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    let result = handle_kitchen_ws(&mut req, &ctx).await;
    finish(result, &ctx.data)
}

async fn handle_kitchen_ws(req: &mut Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = auth::require_ws_role(req, &ctx.env, &[UserRole::Vendor, UserRole::Admin])?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;

    if !is_websocket_upgrade(req) {
        return Err(ApiError::bad_request(
            "UPGRADE_REQUIRED",
            "Expected Upgrade: websocket header",
        ));
    }

    let namespace = ctx
        .env
        .durable_object("ORDER_HUB")
        .map_err(|e| ApiError::internal(format!("ORDER_HUB binding error: {e}")))?;
    let stub = namespace
        .get_by_name(&restaurant.id)
        .map_err(|e| ApiError::internal(format!("OrderHub stub error: {e}")))?;

    let headers = Headers::new();
    for (name, value) in req.headers() {
        if name.eq_ignore_ascii_case("host") || name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        headers.set(&name, &value)?;
    }
    headers.set("Upgrade", "websocket")?;
    headers.set("Connection", "Upgrade")?;

    let mut init = RequestInit::new();
    init.with_method(Method::Get);
    init.with_headers(headers);
    let forward = Request::new_with_init("https://order-hub/ws?channel=kitchen", &init)?;

    let response = stub.fetch_with_request(forward).await?;
    Ok(response)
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
    let current_order = row.into_model(Some(&restaurant))?;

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

    let mut statements: Vec<D1PreparedStatement> = Vec::new();
    statements.push(worker::query!(
        &db,
        "UPDATE orders SET status = ?, cancellation_reason = COALESCE(?, cancellation_reason), updated_at = ? WHERE id = ? AND restaurant_id = ?",
        next.as_str(),
        &cancellation_reason,
        &now,
        &current_order.id,
        &restaurant.id
    )?);

    if next == OrderStatus::Cancelled {
        for item in &current_order.items {
            if item.quantity <= 0 {
                continue;
            }
            statements.push(worker::query!(
                &db,
                "UPDATE menu_items SET stock_quantity = stock_quantity + ?, available = CASE WHEN stock_quantity + ? > 0 THEN 1 ELSE 0 END, updated_at = ? WHERE id = ? AND restaurant_id = ?",
                item.quantity,
                item.quantity,
                &now,
                &item.menu_item_id,
                &restaurant.id
            )?);
        }
    }

    if next == OrderStatus::Delivered {
        let tier = restaurant.subscription_tier.as_deref().unwrap_or("free");
        let (effective_rate, amount) = calculate_vendor_commission(
            current_order.total_da,
            restaurant.commission_rate,
            tier,
        );
        let commission_id = Uuid::new_v4().to_string();
        statements.push(worker::query!(
            &db,
            "INSERT OR IGNORE INTO commissions (id, restaurant_id, order_id, order_total_da, commission_rate, amount_da, is_paid, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)",
            &commission_id,
            &restaurant.id,
            &current_order.id,
            current_order.total_da,
            effective_rate,
            amount,
            &now
        )?);
    }

    db.batch(statements).await?;

    let updated_row = fetch_order_row(&db, &current_order.id)
        .await?
        .ok_or_else(|| ApiError::internal("Order not found after update"))?;
    let updated_order = updated_row.into_model(Some(&restaurant))?;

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
        .map(MenuItemRow::into_model)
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
    let payload: CreateMenuItemPayload = parse_json_body(req).await?;

    let name = validate_non_empty(&payload.name, "INVALID_NAME", "name")?;
    let category = validate_non_empty(&payload.category, "INVALID_CATEGORY", "category")?;
    validate_non_negative(payload.price_da, "INVALID_PRICE", "price_da")?;
    if let Some(discount) = payload.discount_price_da {
        validate_non_negative(discount, "INVALID_PRICE", "discount_price_da")?;
    }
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
        &payload.discount_price_da,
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

    let item_id = ctx
        .param("id")
        .cloned()
        .ok_or_else(|| ApiError::bad_request("MISSING_ITEM_ID", "Menu item id is required"))?;
    let existing = fetch_menu_item(&db, &item_id, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Menu item not found"))?;

    let payload: UpdateMenuItemPayload = parse_json_body(req).await?;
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
        validate_non_negative(price_da, "INVALID_PRICE", "price_da")?;
        sets.push("price_da = ?".to_string());
        binds.push(js_i64(price_da));
    }
    if let Some(discount) = payload.discount_price_da {
        sets.push("discount_price_da = ?".to_string());
        binds.push(match discount {
            Some(value) => {
                validate_non_negative(value, "INVALID_PRICE", "discount_price_da")?;
                js_i64(value)
            }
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
                js_i64(value)
            }
            None => JsValue::NULL,
        });
    }
    if let Some(zones) = payload.delivery_zones {
        let zones_json = serde_json::to_string(&zones)?;
        sets.push("delivery_zones = ?".to_string());
        binds.push(JsValue::from_str(&zones_json));
    }

    if sets.is_empty() {
        return Ok(json_ok(&json!({ "restaurant": restaurant }), 200, &ctx.data)?);
    }

    let now = db::now_iso();
    sets.push("updated_at = ?".to_string());
    binds.push(JsValue::from_str(&now));
    run_dynamic_update(&db, "restaurants", &restaurant.id, sets, binds).await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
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
    #[serde(default)]
    is_active: Option<bool>,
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
    if let Some(is_active) = payload.is_active {
        sets.push("is_active = ?".to_string());
        binds.push(JsValue::from_f64(if is_active { 1.0 } else { 0.0 }));
    }

    if sets.is_empty() {
        return Ok(json_ok(&json!({ "restaurant": restaurant }), 200, &ctx.data)?);
    }

    let now = db::now_iso();
    sets.push("updated_at = ?".to_string());
    binds.push(JsValue::from_str(&now));
    run_dynamic_update(&db, "restaurants", &restaurant.id, sets, binds).await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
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
            "UPDATE restaurants SET is_active = 0, updated_at = ? WHERE id = ?",
            &now,
            &restaurant.id
        )?
        .run()
        .await?;
        return Ok(json_ok(
            &json!({ "deleted": true, "soft_deleted": true }),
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

    let now_ms = worker::Date::now().as_millis() as f64;
    let cutoff = iso_from_millis(now_ms - (days as f64) * 86_400_000.0);

    let totals = worker::query!(
        &db,
        "SELECT \
            COALESCE(SUM(o.total_da), 0) AS gross_revenue_da, \
            COALESCE(SUM(COALESCE(c.amount_da, 0)), 0) AS commission_due_da \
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

    let transactions = worker::query!(
        &db,
        "SELECT o.id AS id, o.order_number AS order_number, o.total_da AS amount_da, \
            COALESCE(c.amount_da, 0) AS commission_da, o.created_at AS created_at \
         FROM orders o LEFT JOIN commissions c ON c.order_id = o.id \
         WHERE o.restaurant_id = ? AND o.status = 'delivered' AND o.created_at >= ? \
         ORDER BY o.created_at DESC LIMIT 100",
        &restaurant.id,
        &cutoff
    )?
    .all()
    .await?
    .results::<EarningsTransactionRow>()?;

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

    let subscription_tier = restaurant
        .subscription_tier
        .clone()
        .unwrap_or_else(|| "free".to_string());
    let net_balance_da = totals.gross_revenue_da - totals.commission_due_da;

    let body = json!({
        "period": period,
        "gross_revenue_da": totals.gross_revenue_da,
        "commission_due_da": totals.commission_due_da,
        "net_balance_da": net_balance_da,
        "subscription_tier": subscription_tier,
        "commission_rate": restaurant.commission_rate,
        "transactions": transactions,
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
    let payload: PayoutPayload = parse_json_body(req).await?;

    if payload.amount_da <= 0 {
        return Err(ApiError::bad_request(
            "INVALID_AMOUNT",
            "amount_da must be greater than zero",
        ));
    }

    let available_balance: i64 = worker::query!(
        &db,
        "SELECT \
            COALESCE((SELECT SUM(total_da) FROM orders WHERE restaurant_id = ? AND status = 'delivered'), 0) \
            - COALESCE((SELECT SUM(amount_da) FROM commissions WHERE restaurant_id = ?), 0) \
            - COALESCE((SELECT SUM(amount_da) FROM payout_requests WHERE restaurant_id = ? AND status IN ('pending', 'approved', 'paid')), 0) \
            AS balance_da",
        &restaurant.id,
        &restaurant.id,
        &restaurant.id
    )?
    .first::<i64>(Some("balance_da"))
    .await?
    .unwrap_or(0);

    if payload.amount_da > available_balance {
        return Err(ApiError::bad_request(
            "INSUFFICIENT_BALANCE",
            format!(
                "Requested amount {} exceeds available balance {}",
                payload.amount_da,
                available_balance.max(0)
            ),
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

    worker::query!(
        &db,
        "INSERT INTO payout_requests (id, restaurant_id, amount_da, status, notes, created_at, processed_at) VALUES (?, ?, ?, 'pending', ?, ?, NULL)",
        &id,
        &restaurant.id,
        payload.amount_da,
        &notes,
        &now
    )?
    .run()
    .await?;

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
    let claims = vendor_claims(req, &ctx.env)?;
    let db = db::get_db(&ctx.env)?;
    let restaurant = resolve_vendor_restaurant(req, &db, &claims).await?;

    let price_da: i64 = worker::query!(
        &db,
        "SELECT pro_plan_price_da FROM platform_settings WHERE id = 'default'"
    )
    .first::<i64>(Some("pro_plan_price_da"))
    .await?
    .unwrap_or(5000);

    let now_ms = worker::Date::now().as_millis() as f64;
    let now = db::now_iso();
    let starts_at = iso_from_millis(now_ms);
    let ends_at = iso_from_millis(now_ms + 30.0 * 86_400_000.0);
    let subscription_id = Uuid::new_v4().to_string();

    let statements = vec![
        worker::query!(
            &db,
            "INSERT INTO subscriptions (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) VALUES (?, ?, 'pro', ?, 'active', ?, ?, ?)",
            &subscription_id,
            &restaurant.id,
            price_da,
            &starts_at,
            &ends_at,
            &now
        )?,
        worker::query!(
            &db,
            "UPDATE restaurants SET subscription_tier = 'pro', commission_rate = 0.0, updated_at = ? WHERE id = ?",
            &now,
            &restaurant.id
        )?,
    ];
    db.batch(statements).await?;

    let updated = load_restaurant_by_id(&db, &restaurant.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;

    let subscription = Subscription {
        id: subscription_id,
        restaurant_id: restaurant.id.clone(),
        restaurant_name: Some(updated.name.clone()),
        tier: "pro".to_string(),
        price_da,
        status: "active".to_string(),
        starts_at,
        ends_at,
        created_at: now,
    };

    Ok(json_ok(
        &json!({ "subscription": subscription, "restaurant": updated }),
        201,
        &ctx.data,
    )?)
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
}
