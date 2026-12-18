use crate::auth::{require_auth, require_ws_auth, AuthClaims};
use crate::db::{broadcast_order_event, get_db, now_iso};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{
    DeliveryLocation, Order, OrderEvent, OrderItem, OrderStatus, UserRole,
};
use crate::routes::public::{
    MenuItemRow, RestaurantRow, MENU_ITEM_COLUMNS, RESTAURANT_COLUMNS,
};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use wasm_bindgen::JsValue;
use worker::{
    Cors, D1Database, Headers, Method, Request, RequestInit, Result, Response, RouteContext,
};

const ORDER_SELECT_COLUMNS: &str = concat!(
    "o.id, o.order_number, o.customer_id, u.name AS customer_name, u.phone AS customer_phone, ",
    "o.restaurant_id, r.name AS restaurant_name, r.phone AS restaurant_phone, ",
    "r.image_url AS restaurant_image, r.owner_id AS restaurant_owner_id, ",
    "o.status, o.items_json, o.subtotal_da, o.delivery_fee_da, o.discount_da, o.total_da, ",
    "o.is_delivery, o.delivery_location_json, o.delivery_notes, o.cancellation_reason, ",
    "o.created_at, o.updated_at"
);

const COUNTER_INCREMENT_SQL: &str = concat!(
    "INSERT INTO counters (name, value) VALUES ('orders', 1000) ",
    "ON CONFLICT(name) DO UPDATE SET value = counters.value + 1 RETURNING value"
);

const STOCK_DECREMENT_SQL: &str = concat!(
    "UPDATE menu_items SET stock_quantity = stock_quantity - ?2, ",
    "available = CASE WHEN stock_quantity - ?2 <= 0 THEN 0 ELSE 1 END, ",
    "updated_at = ?3 WHERE id = ?1 AND available = 1 AND stock_quantity >= ?2"
);

const ORDER_INSERT_SQL: &str = concat!(
    "INSERT INTO orders (id, order_number, customer_id, restaurant_id, status, items_json, ",
    "subtotal_da, delivery_fee_da, discount_da, total_da, is_delivery, delivery_location_json, ",
    "delivery_notes, created_at, updated_at) VALUES (?1, (SELECT value FROM counters WHERE name = 'orders'), ",
    "?2, ?3, 'pending', ?4, ?5, ?6, 0, ?7, ?8, ?9, ?10, ?11, ?12)"
);

const USER_ORDER_COUNT_SQL: &str =
    "UPDATE users SET order_count = order_count + 1, updated_at = ?1 WHERE id = ?2";

const ORDER_CANCEL_SQL: &str = concat!(
    "UPDATE orders SET status = 'cancelled', cancellation_reason = ?1, updated_at = ?2 ",
    "WHERE id = ?3 AND status = ?4"
);

const STOCK_RESTORE_SQL: &str = concat!(
    "UPDATE menu_items SET stock_quantity = stock_quantity + ?1, ",
    "available = CASE WHEN stock_quantity + ?1 > 0 THEN 1 ELSE 0 END, updated_at = ?2 ",
    "WHERE id = ?3 AND EXISTS (SELECT 1 FROM orders WHERE id = ?4 AND status = 'cancelled' ",
    "AND updated_at = ?2)"
);

#[derive(Debug, Deserialize)]
struct CreateOrderRequest {
    restaurant_id: String,
    items: Vec<CreateOrderItem>,
    #[serde(default)]
    is_delivery: bool,
    #[serde(default)]
    delivery_location: Option<DeliveryLocation>,
    #[serde(default)]
    delivery_notes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CreateOrderItem {
    menu_item_id: String,
    quantity: i64,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct CancelOrderRequest {
    #[serde(default)]
    reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CounterRow {
    value: i64,
}

#[derive(Debug, Deserialize)]
struct OrderAccessRow {
    customer_id: String,
    restaurant_id: String,
    restaurant_owner_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OrderRow {
    id: String,
    order_number: i64,
    customer_id: String,
    customer_name: Option<String>,
    customer_phone: Option<String>,
    restaurant_id: String,
    restaurant_name: Option<String>,
    restaurant_phone: Option<String>,
    restaurant_image: Option<String>,
    restaurant_owner_id: Option<String>,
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
    fn into_order(self) -> ApiResult<Order> {
        let status = OrderStatus::from_str(&self.status)
            .ok_or_else(|| ApiError::internal(format!("Unknown order status '{}'", self.status)))?;
        let items: Vec<OrderItem> = serde_json::from_str(&self.items_json)
            .map_err(|e| ApiError::internal(format!("Invalid items_json: {e}")))?;
        let delivery_location = match self.delivery_location_json.as_deref() {
            Some(raw) if !raw.trim().is_empty() => Some(
                serde_json::from_str::<DeliveryLocation>(raw).map_err(|e| {
                    ApiError::internal(format!("Invalid delivery_location_json: {e}"))
                })?,
            ),
            _ => None,
        };
        Ok(Order {
            id: self.id,
            order_number: self.order_number,
            customer_id: self.customer_id,
            customer_name: self.customer_name,
            customer_phone: self.customer_phone,
            restaurant_id: self.restaurant_id,
            restaurant_name: self.restaurant_name,
            restaurant_phone: self.restaurant_phone,
            restaurant_image: self.restaurant_image,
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

#[derive(Debug, Clone, Copy)]
struct PricedLine {
    price_da: i64,
    discount_price_da: Option<i64>,
    quantity: i64,
}

fn effective_unit_price(price_da: i64, discount_price_da: Option<i64>) -> i64 {
    match discount_price_da {
        Some(discount) if discount > 0 => discount,
        _ => price_da,
    }
}

fn calculate_subtotal(lines: &[PricedLine]) -> i64 {
    lines
        .iter()
        .map(|line| {
            effective_unit_price(line.price_da, line.discount_price_da) * line.quantity
        })
        .sum()
}

fn calculate_delivery_fee(
    is_delivery: bool,
    delivery_enabled: bool,
    delivery_price_da: i64,
    free_delivery_min_da: Option<i64>,
    subtotal_da: i64,
) -> i64 {
    if !is_delivery || !delivery_enabled {
        return 0;
    }
    if let Some(min_da) = free_delivery_min_da {
        if subtotal_da >= min_da {
            return 0;
        }
    }
    delivery_price_da.max(0)
}

async fn fetch_order_row(db: &D1Database, id: &str) -> ApiResult<OrderRow> {
    let sql = format!(
        "SELECT {ORDER_SELECT_COLUMNS} FROM orders o LEFT JOIN restaurants r ON r.id = o.restaurant_id LEFT JOIN users u ON u.id = o.customer_id WHERE o.id = ?1"
    );
    let row = db
        .prepare(sql)
        .bind(&[JsValue::from_str(id)])?
        .first::<OrderRow>(None)
        .await?;
    row.ok_or_else(|| ApiError::not_found("Order not found"))
}

fn order_access_allowed(row: &OrderRow, claims: &AuthClaims) -> bool {
    row.customer_id == claims.user_id
        || row.restaurant_owner_id.as_deref() == Some(claims.user_id.as_str())
        || claims.role == UserRole::Admin
}

async fn create_order_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = require_auth(&req, &ctx.env)?;
    let mut req = req;
    let payload: CreateOrderRequest = req.json().await?;

    if payload.restaurant_id.trim().is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_RESTAURANT",
            "restaurant_id is required",
        ));
    }
    if payload.items.is_empty() {
        return Err(ApiError::bad_request(
            "EMPTY_ORDER",
            "Order must contain at least one item",
        ));
    }
    for entry in &payload.items {
        if entry.quantity <= 0 {
            return Err(ApiError::bad_request(
                "INVALID_QUANTITY",
                "Item quantity must be greater than zero",
            ));
        }
    }

    let db = get_db(&ctx.env)?;

    let restaurant_sql =
        format!("SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.id = ?1");
    let restaurant_row = db
        .prepare(restaurant_sql)
        .bind(&[JsValue::from_str(&payload.restaurant_id)])?
        .first::<RestaurantRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let restaurant = restaurant_row.into_restaurant();

    if !restaurant.is_active || restaurant.panic_mode {
        return Err(ApiError::conflict(
            "RESTAURANT_UNAVAILABLE",
            "Restaurant is currently unavailable",
            None,
        ));
    }

    let menu_sql = format!(
        "SELECT {MENU_ITEM_COLUMNS} FROM menu_items mi WHERE mi.restaurant_id = ?1"
    );
    let menu_result = db
        .prepare(menu_sql)
        .bind(&[JsValue::from_str(&restaurant.id)])?
        .all()
        .await?;
    let menu_rows: Vec<MenuItemRow> = menu_result.results()?;
    let menu_items: HashMap<String, crate::models::MenuItem> = menu_rows
        .into_iter()
        .map(|row| {
            let item = row.into_menu_item();
            (item.id.clone(), item)
        })
        .collect();

    let mut requested_totals: HashMap<String, i64> = HashMap::new();
    let mut item_order: Vec<String> = Vec::new();
    for entry in &payload.items {
        let item = menu_items.get(&entry.menu_item_id).ok_or_else(|| {
            ApiError::not_found(format!("Menu item not found: {}", entry.menu_item_id))
        })?;
        if !item.available {
            return Err(ApiError::conflict(
                "ITEM_UNAVAILABLE",
                format!("Item '{}' is currently unavailable", item.name),
                None,
            ));
        }
        if !requested_totals.contains_key(&entry.menu_item_id) {
            item_order.push(entry.menu_item_id.clone());
        }
        *requested_totals
            .entry(entry.menu_item_id.clone())
            .or_insert(0) += entry.quantity;
    }

    for item_id in &item_order {
        let item = menu_items
            .get(item_id)
            .ok_or_else(|| ApiError::internal("Validated menu item missing"))?;
        let requested = requested_totals[item_id];
        if item.stock_quantity < requested {
            return Err(ApiError::conflict(
                "INSUFFICIENT_STOCK",
                format!(
                    "Insufficient stock for '{}' (available: {}, requested: {})",
                    item.name, item.stock_quantity, requested
                ),
                Some(json!({
                    "item_name": item.name,
                    "available": item.stock_quantity,
                    "requested": requested,
                })),
            ));
        }
    }

    let mut order_items: Vec<OrderItem> = Vec::with_capacity(payload.items.len());
    let mut priced_lines: Vec<PricedLine> = Vec::with_capacity(payload.items.len());
    for entry in &payload.items {
        let item = menu_items.get(&entry.menu_item_id).ok_or_else(|| {
            ApiError::not_found(format!("Menu item not found: {}", entry.menu_item_id))
        })?;
        priced_lines.push(PricedLine {
            price_da: item.price_da,
            discount_price_da: item.discount_price_da,
            quantity: entry.quantity,
        });
        order_items.push(OrderItem {
            menu_item_id: entry.menu_item_id.clone(),
            name: item.name.clone(),
            quantity: entry.quantity,
            price_da: effective_unit_price(item.price_da, item.discount_price_da),
            notes: entry.notes.clone(),
        });
    }

    let subtotal_da = calculate_subtotal(&priced_lines);
    let delivery_fee_da = calculate_delivery_fee(
        payload.is_delivery,
        restaurant.delivery_enabled,
        restaurant.delivery_price_da,
        restaurant.free_delivery_min_da,
        subtotal_da,
    );
    let total_da = subtotal_da + delivery_fee_da;

    let items_json = serde_json::to_string(&order_items)?;
    let delivery_location_json = match &payload.delivery_location {
        Some(location) => Some(serde_json::to_string(location)?),
        None => None,
    };

    let order_id = uuid::Uuid::new_v4().to_string();
    let now = now_iso();

    let mut statements = Vec::new();
    statements.push(db.prepare(COUNTER_INCREMENT_SQL));
    for item_id in &item_order {
        let quantity = requested_totals[item_id];
        statements.push(db.prepare(STOCK_DECREMENT_SQL).bind(&[
            JsValue::from_str(item_id),
            JsValue::from_f64(quantity as f64),
            JsValue::from_str(&now),
        ])?);
    }
    statements.push(db.prepare(ORDER_INSERT_SQL).bind(&[
        JsValue::from_str(&order_id),
        JsValue::from_str(&claims.user_id),
        JsValue::from_str(&restaurant.id),
        JsValue::from_str(&items_json),
        JsValue::from_f64(subtotal_da as f64),
        JsValue::from_f64(delivery_fee_da as f64),
        JsValue::from_f64(total_da as f64),
        JsValue::from_f64(if payload.is_delivery { 1.0 } else { 0.0 }),
        match &delivery_location_json {
            Some(raw) => JsValue::from_str(raw),
            None => JsValue::NULL,
        },
        match &payload.delivery_notes {
            Some(notes) => JsValue::from_str(notes),
            None => JsValue::NULL,
        },
        JsValue::from_str(&now),
        JsValue::from_str(&now),
    ])?);
    statements.push(db.prepare(USER_ORDER_COUNT_SQL).bind(&[
        JsValue::from_str(&now),
        JsValue::from_str(&claims.user_id),
    ])?);

    let results = db.batch(statements).await?;

    let mut order_number: Option<i64> = None;
    if let Some(first_result) = results.first() {
        if let Ok(rows) = first_result.results::<CounterRow>() {
            order_number = rows.first().map(|row| row.value);
        }
    }
    let order_number = match order_number {
        Some(value) => value,
        None => db
            .prepare("SELECT order_number AS value FROM orders WHERE id = ?1")
            .bind(&[JsValue::from_str(&order_id)])?
            .first::<CounterRow>(None)
            .await?
            .map(|row| row.value)
            .ok_or_else(|| ApiError::internal("Failed to read created order number"))?,
    };

    let order = Order {
        id: order_id,
        order_number,
        customer_id: claims.user_id.clone(),
        customer_name: None,
        customer_phone: (!claims.phone.is_empty()).then(|| claims.phone.clone()),
        restaurant_id: restaurant.id.clone(),
        restaurant_name: Some(restaurant.name.clone()),
        restaurant_phone: restaurant.phone.clone(),
        restaurant_image: restaurant.image_url.clone(),
        status: OrderStatus::Pending,
        items: order_items,
        subtotal_da,
        delivery_fee_da,
        discount_da: 0,
        total_da,
        delivery_location: payload.delivery_location,
        delivery_notes: payload.delivery_notes,
        is_delivery: payload.is_delivery,
        cancellation_reason: None,
        created_at: now.clone(),
        updated_at: now.clone(),
    };

    let event = OrderEvent {
        event_type: "order_created".to_string(),
        restaurant_id: order.restaurant_id.clone(),
        order: Some(order.clone()),
        panic_mode: None,
        timestamp: now,
    };
    broadcast_order_event(&ctx.env, &event).await;

    Ok(json_ok(&json!({ "order": order }), 201, &ctx.data)?)
}

pub async fn create_order(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match create_order_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn list_my_orders_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = require_auth(&req, &ctx.env)?;
    let db = get_db(&ctx.env)?;
    let sql = format!(
        "SELECT {ORDER_SELECT_COLUMNS} FROM orders o LEFT JOIN restaurants r ON r.id = o.restaurant_id LEFT JOIN users u ON u.id = o.customer_id WHERE o.customer_id = ?1 ORDER BY o.created_at DESC"
    );
    let result = db
        .prepare(sql)
        .bind(&[JsValue::from_str(&claims.user_id)])?
        .all()
        .await?;
    let rows: Vec<OrderRow> = result.results()?;
    let orders = rows
        .into_iter()
        .map(OrderRow::into_order)
        .collect::<ApiResult<Vec<Order>>>()?;

    Ok(json_ok(&json!({ "orders": orders }), 200, &ctx.data)?)
}

pub async fn list_my_orders(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match list_my_orders_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn get_order_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = require_auth(&req, &ctx.env)?;
    let order_id = ctx.param("id").cloned().unwrap_or_default();
    let db = get_db(&ctx.env)?;
    let row = fetch_order_row(&db, &order_id).await?;
    if !order_access_allowed(&row, &claims) {
        return Err(ApiError::forbidden(
            "You do not have access to this order",
        ));
    }
    let order = row.into_order()?;
    Ok(json_ok(&json!({ "order": order }), 200, &ctx.data)?)
}

pub async fn get_order(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match get_order_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn cancel_order_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let mut req = req;
    let claims = require_auth(&req, &ctx.env)?;
    let order_id = ctx.param("id").cloned().unwrap_or_default();

    let body_text = req.text().await.unwrap_or_default();
    let payload: CancelOrderRequest = if body_text.trim().is_empty() {
        CancelOrderRequest::default()
    } else {
        serde_json::from_str(&body_text)?
    };

    let db = get_db(&ctx.env)?;
    let row = fetch_order_row(&db, &order_id).await?;
    let is_owner = row.restaurant_owner_id.as_deref() == Some(claims.user_id.as_str());
    let is_admin = claims.role == UserRole::Admin;
    if row.customer_id != claims.user_id && !is_owner && !is_admin {
        return Err(ApiError::forbidden(
            "You do not have access to this order",
        ));
    }

    let mut order = row.into_order()?;
    let current_status = order.status.clone();
    if !current_status.can_transition_to(&OrderStatus::Cancelled) {
        return Err(ApiError::conflict(
            "CANNOT_CANCEL",
            format!(
                "Cannot cancel an order with status '{}'",
                current_status.as_str()
            ),
            None,
        ));
    }
    let privileged = is_owner || is_admin;
    if !privileged && !matches!(&current_status, OrderStatus::Pending | OrderStatus::Accepted) {
        return Err(ApiError::conflict(
            "CANNOT_CANCEL",
            "Customers can only cancel pending or accepted orders",
            None,
        ));
    }

    let now = now_iso();
    let mut statements = Vec::new();
    statements.push(db.prepare(ORDER_CANCEL_SQL).bind(&[
        match &payload.reason {
            Some(reason) => JsValue::from_str(reason),
            None => JsValue::NULL,
        },
        JsValue::from_str(&now),
        JsValue::from_str(&order.id),
        JsValue::from_str(current_status.as_str()),
    ])?);
    for item in &order.items {
        statements.push(db.prepare(STOCK_RESTORE_SQL).bind(&[
            JsValue::from_f64(item.quantity as f64),
            JsValue::from_str(&now),
            JsValue::from_str(&item.menu_item_id),
            JsValue::from_str(&order.id),
        ])?);
    }
    let results = db.batch(statements).await?;
    if let Some(changes) = results
        .first()
        .and_then(|result| result.meta().ok().flatten())
        .and_then(|meta| meta.changes)
    {
        if changes == 0 {
            return Err(ApiError::conflict(
                "CANNOT_CANCEL",
                "Order status changed before cancellation",
                None,
            ));
        }
    }

    order.status = OrderStatus::Cancelled;
    order.cancellation_reason = payload.reason;
    order.updated_at = now.clone();

    let event = OrderEvent {
        event_type: "order_updated".to_string(),
        restaurant_id: order.restaurant_id.clone(),
        order: Some(order.clone()),
        panic_mode: None,
        timestamp: now,
    };
    broadcast_order_event(&ctx.env, &event).await;

    Ok(json_ok(&json!({ "order": order }), 200, &ctx.data)?)
}

pub async fn cancel_order(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match cancel_order_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn order_ws_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let claims = require_ws_auth(&req, &ctx.env)?;
    let order_id = ctx.param("id").cloned().unwrap_or_default();
    let db = get_db(&ctx.env)?;

    let access = db
        .prepare(
            "SELECT o.customer_id, o.restaurant_id, r.owner_id AS restaurant_owner_id FROM orders o LEFT JOIN restaurants r ON r.id = o.restaurant_id WHERE o.id = ?1",
        )
        .bind(&[JsValue::from_str(&order_id)])?
        .first::<OrderAccessRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;

    let allowed = access.customer_id == claims.user_id
        || access.restaurant_owner_id.as_deref() == Some(claims.user_id.as_str())
        || claims.role == UserRole::Admin;
    if !allowed {
        return Err(ApiError::forbidden(
            "You do not have access to this order",
        ));
    }

    let namespace = ctx
        .env
        .durable_object("ORDER_HUB")
        .map_err(|e| ApiError::internal(format!("ORDER_HUB binding error: {e}")))?;
    let stub = namespace
        .get_by_name(&access.restaurant_id)
        .map_err(|e| ApiError::internal(format!("OrderHub stub error: {e}")))?;

    let mut url = req.url()?;
    url.set_query(None);
    url.query_pairs_mut()
        .append_pair("channel", "order")
        .append_pair("order_id", &order_id);

    let headers = Headers::new();
    for name in [
        "sec-websocket-key",
        "sec-websocket-version",
        "sec-websocket-protocol",
        "sec-websocket-extensions",
    ] {
        if let Ok(Some(value)) = req.headers().get(name) {
            let _ = headers.set(name, &value);
        }
    }
    headers.set("upgrade", "websocket")?;

    let mut init = RequestInit::new();
    init.with_method(Method::Get);
    init.with_headers(headers);
    let forward_req = Request::new_with_init(url.as_str(), &init)?;
    let response = stub.fetch_with_request(forward_req).await?;

    Ok(response)
}

pub async fn order_ws(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match order_ws_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subtotal_uses_db_prices_and_discounts() {
        let lines = [
            PricedLine {
                price_da: 300,
                discount_price_da: None,
                quantity: 2,
            },
            PricedLine {
                price_da: 900,
                discount_price_da: Some(750),
                quantity: 1,
            },
        ];
        assert_eq!(calculate_subtotal(&lines), 1350);
        assert_eq!(calculate_subtotal(&[]), 0);
    }

    #[test]
    fn delivery_fee_respects_flags_and_free_threshold() {
        assert_eq!(calculate_delivery_fee(false, true, 300, None, 1000), 0);
        assert_eq!(calculate_delivery_fee(true, false, 300, None, 1000), 0);
        assert_eq!(calculate_delivery_fee(true, true, 300, None, 1000), 300);
        assert_eq!(
            calculate_delivery_fee(true, true, 300, Some(2000), 1500),
            300
        );
        assert_eq!(
            calculate_delivery_fee(true, true, 300, Some(1500), 1500),
            0
        );
        assert_eq!(calculate_delivery_fee(true, true, -50, None, 100), 0);
    }
}
