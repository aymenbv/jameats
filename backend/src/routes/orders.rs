use crate::auth::{require_auth, require_ws_auth, AuthClaims};
use crate::db::{
    broadcast_order_event, effective_unit_price, forward_order_hub_ws, get_db, is_restaurant_orderable,
    normalize_arabic, now_iso,
};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::flash_deals::{
    compute_order_flash_discounts, load_active_deals_for_restaurant, DealQuotaTarget,
    FlashDealReservation,
};
use crate::models::{
    DeliveryLocation, DeliveryZone, Order, OrderEvent, OrderItem, OrderStatus, Restaurant, UserRole,
};
use crate::routes::helpers::{
    finish, MenuItemRow, OrderRow, RestaurantRow, MENU_ITEM_COLUMNS, RESTAURANT_COLUMNS,
};
use serde::Deserialize;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use wasm_bindgen::JsValue;
use worker::{Cors, D1Database, Request, Result, Response, RouteContext};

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
    "?2, ?3, 'pending', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)"
);

const DEAL_ITEM_RESERVE_SQL: &str = concat!(
    "UPDATE flash_deal_items SET sold_quantity = sold_quantity + ?1 ",
    "WHERE deal_id = ?2 AND menu_item_id = ?3 ",
    "AND (max_quantity IS NULL OR sold_quantity + ?1 <= max_quantity)"
);

const DEAL_ALL_RESERVE_SQL: &str = concat!(
    "UPDATE flash_deals SET sold_quantity = sold_quantity + ?1 ",
    "WHERE id = ?2 AND is_active = 1 AND ends_at > ?3 ",
    "AND (max_quantity IS NULL OR sold_quantity + ?1 <= max_quantity)"
);

const DEAL_ITEM_COMPENSATE_SQL: &str = concat!(
    "UPDATE flash_deal_items SET sold_quantity = MAX(0, sold_quantity - ?1) ",
    "WHERE deal_id = ?2 AND menu_item_id = ?3"
);

const DEAL_ALL_COMPENSATE_SQL: &str = concat!(
    "UPDATE flash_deals SET sold_quantity = MAX(0, sold_quantity - ?1) ",
    "WHERE id = ?2"
);

const DEAL_AUTO_CLOSE_IF_EXHAUSTED_SQL: &str = concat!(
    "UPDATE flash_deals SET is_active = 0 WHERE id = ?1 AND is_active = 1 AND (",
    "(scope = 'all' AND max_quantity IS NOT NULL AND sold_quantity >= max_quantity) ",
    "OR (scope = 'items' AND NOT EXISTS (",
    "SELECT 1 FROM flash_deal_items fdi WHERE fdi.deal_id = flash_deals.id ",
    "AND (fdi.max_quantity IS NULL OR fdi.sold_quantity < fdi.max_quantity)",
    ")))"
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

const STOCK_COMPENSATE_SQL: &str = concat!(
    "UPDATE menu_items SET stock_quantity = stock_quantity + ?1, ",
    "available = CASE WHEN stock_quantity + ?1 > 0 THEN 1 ELSE 0 END, updated_at = ?2 ",
    "WHERE id = ?3"
);

const EARTH_RADIUS_KM: f64 = 6371.0;
const MAX_DELIVERY_NOTES_CHARS: usize = 300;
const MAX_ITEM_NOTES_CHARS: usize = 200;
const MAX_ORDER_ITEMS: usize = 50;
const MAX_ITEM_QUANTITY: i64 = 99;
const MAX_ORDER_BODY_BYTES: usize = 64 * 1024;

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
    #[serde(default)]
    expected_discount_da: Option<i64>,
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
struct MaintenanceModeRow {
    maintenance_mode: i64,
}

#[derive(Debug, Deserialize)]
struct UserPhoneRow {
    phone: Option<String>,
}

fn has_verified_phone(phone: Option<&str>) -> bool {
    phone.map(|p| !p.trim().is_empty()).unwrap_or(false)
}

#[derive(Debug, Deserialize)]
struct OrderAccessRow {
    customer_id: String,
    restaurant_id: String,
    restaurant_owner_id: Option<String>,
}

#[derive(Debug, Clone, Copy)]
struct PricedLine {
    price_da: i64,
    discount_price_da: Option<i64>,
    quantity: i64,
}

fn calculate_subtotal(lines: &[PricedLine]) -> ApiResult<i64> {
    let mut total: i64 = 0;
    for line in lines {
        let unit = effective_unit_price(line.price_da, line.discount_price_da);
        let line_total = unit.checked_mul(line.quantity).ok_or_else(|| {
            ApiError::bad_request("ORDER_TOTAL_OVERFLOW", "إجمالي الطلب يتجاوز الحد المسموح")
        })?;
        total = total.checked_add(line_total).ok_or_else(|| {
            ApiError::bad_request("ORDER_TOTAL_OVERFLOW", "إجمالي الطلب يتجاوز الحد المسموح")
        })?;
    }
    Ok(total)
}

fn validate_order_items_limits(items: &[CreateOrderItem]) -> ApiResult<()> {
    if items.is_empty() {
        return Err(ApiError::bad_request(
            "EMPTY_ORDER",
            "Order must contain at least one item",
        ));
    }
    if items.len() > MAX_ORDER_ITEMS {
        return Err(ApiError::bad_request(
            "TOO_MANY_ITEMS",
            format!("لا يمكن أن يتجاوز الطلب {MAX_ORDER_ITEMS} سطراً"),
        ));
    }
    let mut totals_by_item: HashMap<&str, i64> = HashMap::with_capacity(items.len());
    for entry in items {
        if entry.menu_item_id.trim().is_empty() {
            return Err(ApiError::bad_request(
                "INVALID_ITEM",
                "menu_item_id is required",
            ));
        }
        if !(1..=MAX_ITEM_QUANTITY).contains(&entry.quantity) {
            return Err(ApiError::bad_request(
                "INVALID_QUANTITY",
                format!("الكمية لكل صنف يجب أن تكون بين 1 و{MAX_ITEM_QUANTITY}"),
            ));
        }
        if let Some(notes) = entry.notes.as_deref() {
            if notes.trim().chars().count() > MAX_ITEM_NOTES_CHARS {
                return Err(ApiError::bad_request(
                    "INVALID_ITEM_NOTES",
                    format!("ملاحظات الصنف يجب ألا تتجاوز {MAX_ITEM_NOTES_CHARS} حرف"),
                ));
            }
        }
        let acc = totals_by_item
            .entry(entry.menu_item_id.as_str())
            .or_insert(0);
        let next = acc.checked_add(entry.quantity).ok_or_else(|| {
            ApiError::bad_request(
                "INVALID_QUANTITY",
                format!("الكمية الإجمالية لكل صنف يجب ألا تتجاوز {MAX_ITEM_QUANTITY}"),
            )
        })?;
        if next > MAX_ITEM_QUANTITY {
            return Err(ApiError::bad_request(
                "INVALID_QUANTITY",
                format!("الكمية الإجمالية لكل صنف يجب ألا تتجاوز {MAX_ITEM_QUANTITY}"),
            ));
        }
        *acc = next;
    }
    Ok(())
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
        if min_da > 0 && subtotal_da >= min_da {
            return 0;
        }
    }
    delivery_price_da.max(0)
}

#[derive(Debug, Clone, PartialEq)]
enum DeliveryCheckError {
    Disabled,
    InvalidAddress,
    InvalidCoordinates,
    OutOfZone,
    OutOfRange {
        distance_km: f64,
        radius_km: f64,
    },
    BelowZoneMinimum {
        zone_name: String,
        min_order_da: i64,
        subtotal_da: i64,
    },
}

impl DeliveryCheckError {
    fn into_api_error(self) -> ApiError {
        match self {
            Self::Disabled => ApiError::bad_request(
                "DELIVERY_UNAVAILABLE",
                "خدمة التوصيل غير مفعلة لهذا المطعم حالياً",
            ),
            Self::InvalidAddress => {
                ApiError::bad_request("INVALID_ADDRESS", "عنوان التوصيل مطلوب")
            }
            Self::InvalidCoordinates => ApiError::bad_request(
                "INVALID_COORDINATES",
                "إحداثيات الموقع الجغرافي غير صالحة",
            ),
            Self::OutOfZone => {
                let mut err = ApiError::bad_request(
                    "DELIVERY_UNAVAILABLE",
                    "عنوان التوصيل خارج مناطق التوصيل المتاحة للمطعم",
                );
                err.details = Some(json!({ "reason": "out_of_zone" }));
                err
            }
            Self::OutOfRange {
                distance_km,
                radius_km,
            } => {
                let mut err = ApiError::bad_request(
                    "DELIVERY_UNAVAILABLE",
                    "عنوان التوصيل خارج نطاق التوصيل للمطعم",
                );
                err.details = Some(json!({
                    "reason": "out_of_range",
                    "distance_km": distance_km,
                    "radius_km": radius_km,
                }));
                err
            }
            Self::BelowZoneMinimum {
                zone_name,
                min_order_da,
                subtotal_da,
            } => {
                let mut err = ApiError::bad_request(
                    "MIN_ORDER_NOT_MET",
                    format!(
                        "الحد الأدنى للطلب في منطقة '{}' هو {} دج",
                        zone_name, min_order_da
                    ),
                );
                err.details = Some(json!({
                    "zone_name": zone_name,
                    "min_order_da": min_order_da,
                    "subtotal_da": subtotal_da,
                }));
                err
            }
        }
    }
}

fn are_valid_coordinates(lat: f64, lng: f64) -> bool {
    lat.is_finite()
        && lng.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
}

fn has_real_coordinates(lat: f64, lng: f64) -> bool {
    are_valid_coordinates(lat, lng) && (lat != 0.0 || lng != 0.0)
}

fn sanitize_delivery_notes(raw: Option<&str>) -> ApiResult<Option<String>> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if trimmed.chars().count() > MAX_DELIVERY_NOTES_CHARS {
        return Err(ApiError::bad_request(
            "INVALID_DELIVERY_NOTES",
            format!("ملاحظات الطلب يجب ألا تتجاوز {MAX_DELIVERY_NOTES_CHARS} حرف"),
        ));
    }
    Ok(Some(trimmed.to_string()))
}

fn haversine_distance_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let phi1 = lat1.to_radians();
    let phi2 = lat2.to_radians();
    let delta_phi = (lat2 - lat1).to_radians();
    let delta_lambda = (lng2 - lng1).to_radians();
    let a = (delta_phi / 2.0).sin().powi(2)
        + phi1.cos() * phi2.cos() * (delta_lambda / 2.0).sin().powi(2);
    let a = a.clamp(0.0, 1.0);
    2.0 * EARTH_RADIUS_KM * a.sqrt().asin()
}

fn select_delivery_zone<'a>(zones: &'a [DeliveryZone], address: &str) -> Option<&'a DeliveryZone> {
    let normalized_address = normalize_arabic(address.trim());
    if normalized_address.is_empty() {
        return None;
    }
    let mut best: Option<(&DeliveryZone, usize)> = None;
    for zone in zones.iter().filter(|zone| zone.active) {
        let normalized_name = normalize_arabic(zone.name.trim());
        if normalized_name.is_empty() {
            continue;
        }
        let matches = normalized_address.contains(normalized_name.as_str())
            || normalized_name == normalized_address;
        if matches {
            let name_len = normalized_name.chars().count();
            if best
                .map(|(_, best_len)| name_len > best_len)
                .unwrap_or(true)
            {
                best = Some((zone, name_len));
            }
        }
    }
    best.map(|(zone, _)| zone)
}

fn resolve_delivery(
    restaurant: &Restaurant,
    location: Option<&DeliveryLocation>,
    subtotal_da: i64,
) -> std::result::Result<(DeliveryLocation, i64), DeliveryCheckError> {
    if !restaurant.delivery_enabled {
        return Err(DeliveryCheckError::Disabled);
    }
    let location = location.ok_or(DeliveryCheckError::InvalidAddress)?;
    let address = location.address.trim();
    if address.is_empty() {
        return Err(DeliveryCheckError::InvalidAddress);
    }
    if !are_valid_coordinates(location.lat, location.lng) {
        return Err(DeliveryCheckError::InvalidCoordinates);
    }
    let mut normalized_location = location.clone();
    normalized_location.address = address.to_string();

    let zones: &[DeliveryZone] = restaurant.delivery_zones.as_deref().unwrap_or(&[]);
    let has_active_zones = zones.iter().any(|zone| zone.active);
    let base_fee_da = if has_active_zones {
        let zone = select_delivery_zone(zones, address).ok_or(DeliveryCheckError::OutOfZone)?;
        if let Some(min_order_da) = zone.min_order_da {
            if min_order_da > 0 && subtotal_da < min_order_da {
                return Err(DeliveryCheckError::BelowZoneMinimum {
                    zone_name: zone.name.clone(),
                    min_order_da,
                    subtotal_da,
                });
            }
        }
        zone.fee_da
    } else {
        restaurant.delivery_price_da
    };

    if let (Some(r_lat), Some(r_lng)) = (restaurant.latitude, restaurant.longitude) {
        if has_real_coordinates(r_lat, r_lng)
            && has_real_coordinates(normalized_location.lat, normalized_location.lng)
        {
            let distance_km = haversine_distance_km(
                r_lat,
                r_lng,
                normalized_location.lat,
                normalized_location.lng,
            );
            if distance_km > restaurant.delivery_radius_km {
                return Err(DeliveryCheckError::OutOfRange {
                    distance_km,
                    radius_km: restaurant.delivery_radius_km,
                });
            }
        }
    }

    let fee_da = calculate_delivery_fee(
        true,
        restaurant.delivery_enabled,
        base_fee_da,
        restaurant.free_delivery_min_da,
        subtotal_da,
    );
    Ok((normalized_location, fee_da))
}

async fn restore_reserved_stock(db: &D1Database, reserved: &[(String, i64)], now: &str) {
    if reserved.is_empty() {
        return;
    }
    let mut statements = Vec::with_capacity(reserved.len());
    for (item_id, quantity) in reserved {
        match db.prepare(STOCK_COMPENSATE_SQL).bind(&[
            JsValue::from_f64(*quantity as f64),
            JsValue::from_str(now),
            JsValue::from_str(item_id),
        ]) {
            Ok(statement) => statements.push(statement),
            Err(err) => {
                worker::console_error!(
                    "[orders] failed to prepare stock compensation for {}: {}",
                    item_id,
                    err
                );
                return;
            }
        }
    }
    if let Err(err) = db.batch(statements).await {
        worker::console_error!("[orders] failed to compensate reserved stock: {}", err);
    }
}

async fn restore_reserved_deals(db: &D1Database, reserved: &[FlashDealReservation]) {
    if reserved.is_empty() {
        return;
    }
    let mut statements = Vec::with_capacity(reserved.len());
    for entry in reserved {
        let prepared = match &entry.target {
            DealQuotaTarget::Item {
                deal_id,
                menu_item_id,
            } => db.prepare(DEAL_ITEM_COMPENSATE_SQL).bind(&[
                JsValue::from_f64(entry.quantity as f64),
                JsValue::from_str(deal_id),
                JsValue::from_str(menu_item_id),
            ]),
            DealQuotaTarget::AllDeal { deal_id } => db.prepare(DEAL_ALL_COMPENSATE_SQL).bind(&[
                JsValue::from_f64(entry.quantity as f64),
                JsValue::from_str(deal_id),
            ]),
        };
        match prepared {
            Ok(stmt) => statements.push(stmt),
            Err(err) => {
                worker::console_error!("[orders] failed to prepare deal compensation: {}", err);
                return;
            }
        }
    }
    if let Err(err) = db.batch(statements).await {
        worker::console_error!("[orders] failed to compensate reserved flash deals: {}", err);
    }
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
    let body_text = req.text().await?;
    if body_text.len() > MAX_ORDER_BODY_BYTES {
        return Err(ApiError::payload_too_large(
            "PAYLOAD_TOO_LARGE",
            "حجم الطلب يتجاوز الحد الأقصى المسموح به",
        ));
    }
    let payload: CreateOrderRequest = serde_json::from_str(&body_text)?;

    if payload.restaurant_id.trim().is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_RESTAURANT",
            "restaurant_id is required",
        ));
    }
    validate_order_items_limits(&payload.items)?;

    let db = get_db(&ctx.env)?;
    let now = now_iso();

    let maintenance_row = db
        .prepare("SELECT maintenance_mode FROM platform_settings WHERE id = 'default'")
        .first::<MaintenanceModeRow>(None)
        .await?;
    if maintenance_row
        .map(|row| row.maintenance_mode != 0)
        .unwrap_or(false)
    {
        return Err(ApiError::service_unavailable(
            "MAINTENANCE_MODE",
            "المنصة في وضع الصيانة حالياً، يرجى المحاولة لاحقاً",
        ));
    }

    let user_phone_row = db
        .prepare("SELECT phone FROM users WHERE id = ?1")
        .bind(&[JsValue::from_str(&claims.user_id)])?
        .first::<UserPhoneRow>(None)
        .await?
        .ok_or_else(|| ApiError::unauthorized("User account no longer exists"))?;
    if !has_verified_phone(user_phone_row.phone.as_deref()) {
        return Err(ApiError::bad_request(
            "PHONE_REQUIRED",
            "يجب توثيق رقم هاتفك عبر واتساب قبل تأكيد الطلب.",
        ));
    }

    let restaurant_sql =
        format!("SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.id = ?1");
    let restaurant_row = db
        .prepare(restaurant_sql)
        .bind(&[JsValue::from_str(&payload.restaurant_id)])?
        .first::<RestaurantRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let restaurant = restaurant_row.into_restaurant();

    if !is_restaurant_orderable(
        restaurant.is_active,
        restaurant.is_verified,
        restaurant.is_open,
        restaurant.panic_mode,
        restaurant.panic_until.as_deref(),
        &now,
    ) {
        if !restaurant.is_active {
            return Err(ApiError::conflict(
                "RESTAURANT_UNAVAILABLE",
                "المطعم موقوف حالياً ولا يمكن استقبال الطلبات",
                None,
            ));
        }
        if !restaurant.is_verified {
            return Err(ApiError::conflict(
                "RESTAURANT_UNAVAILABLE",
                "المطعم قيد المراجعة ولم يتم التحقق منه بعد",
                None,
            ));
        }
        if !restaurant.is_open {
            return Err(ApiError::conflict(
                "RESTAURANT_CLOSED",
                "المطعم مغلق حالياً، يرجى المحاولة لاحقاً",
                None,
            ));
        }
        return Err(ApiError::conflict(
            "RESTAURANT_PANIC_MODE",
            "المطعم في وضع الإيقاف المؤقت حالياً، يرجى المحاولة لاحقاً",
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
        let acc = requested_totals
            .entry(entry.menu_item_id.clone())
            .or_insert(0);
        *acc = acc.checked_add(entry.quantity).ok_or_else(|| {
            ApiError::bad_request(
                "INVALID_QUANTITY",
                format!("الكمية الإجمالية لكل صنف يجب ألا تتجاوز {MAX_ITEM_QUANTITY}"),
            )
        })?;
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
            name_ar: item.name_ar.clone(),
            quantity: entry.quantity,
            price_da: effective_unit_price(item.price_da, item.discount_price_da),
            notes: entry
                .notes
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
        });
    }

    let subtotal_da = calculate_subtotal(&priced_lines)?;
    let active_deals = load_active_deals_for_restaurant(&db, &restaurant.id, &now).await?;
    let flash_summary =
        compute_order_flash_discounts(&requested_totals, &item_order, &menu_items, &active_deals);
    let discount_da = flash_summary.total_discount_da.min(subtotal_da).max(0);
    if let Some(expected_discount) = payload.expected_discount_da {
        if expected_discount > 0 && discount_da < expected_discount {
            return Err(ApiError::conflict(
                "FLASH_DEAL_EXPIRED",
                "انتهى العرض السريع أو نفدت الكمية المخفّضة أثناء مراجعة طلبك. تم تحديث السعر الحالي.",
                Some(json!({
                    "expected_discount_da": expected_discount,
                    "actual_discount_da": discount_da,
                })),
            ));
        }
    }
    let net_subtotal_da = (subtotal_da - discount_da).max(0);

    let delivery_notes = sanitize_delivery_notes(payload.delivery_notes.as_deref())?;
    let delivery_location_input = payload.delivery_location;
    let (delivery_location, delivery_fee_da) = if payload.is_delivery {
        let (location, fee_da) =
            resolve_delivery(&restaurant, delivery_location_input.as_ref(), net_subtotal_da)
                .map_err(DeliveryCheckError::into_api_error)?;
        (Some(location), fee_da)
    } else {
        (None, 0)
    };
    let total_da = net_subtotal_da.checked_add(delivery_fee_da).ok_or_else(|| {
        ApiError::bad_request("ORDER_TOTAL_OVERFLOW", "إجمالي الطلب يتجاوز الحد المسموح")
    })?;

    let items_json = serde_json::to_string(&order_items)?;
    let delivery_location_json = match &delivery_location {
        Some(location) => Some(serde_json::to_string(location)?),
        None => None,
    };

    let order_id = uuid::Uuid::new_v4().to_string();

    let mut decrement_statements = Vec::with_capacity(item_order.len());
    for item_id in &item_order {
        let quantity = requested_totals[item_id];
        decrement_statements.push(db.prepare(STOCK_DECREMENT_SQL).bind(&[
            JsValue::from_str(item_id),
            JsValue::from_f64(quantity as f64),
            JsValue::from_str(&now),
        ])?);
    }
    let decrement_results = db.batch(decrement_statements).await?;
    let mut reserved: Vec<(String, i64)> = Vec::with_capacity(item_order.len());
    let mut failed_item_index: Option<usize> = None;
    for (index, item_id) in item_order.iter().enumerate() {
        let changes = decrement_results
            .get(index)
            .and_then(|result| result.meta().ok().flatten())
            .and_then(|meta| meta.changes);
        if changes == Some(1) {
            reserved.push((item_id.clone(), requested_totals[item_id]));
        } else if failed_item_index.is_none() {
            failed_item_index = Some(index);
        }
    }
    if let Some(index) = failed_item_index {
        restore_reserved_stock(&db, &reserved, &now).await;
        let failed_item_id = item_order
            .get(index)
            .ok_or_else(|| ApiError::internal("Failed stock decrement index mismatch"))?;
        let item = menu_items
            .get(failed_item_id)
            .ok_or_else(|| ApiError::internal("Validated menu item missing"))?;
        let requested = requested_totals
            .get(failed_item_id)
            .copied()
            .unwrap_or_default();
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

    let mut reserved_deals: Vec<FlashDealReservation> =
        Vec::with_capacity(flash_summary.reservations.len());
    if !flash_summary.reservations.is_empty() {
        let mut deal_statements = Vec::with_capacity(flash_summary.reservations.len());
        for entry in &flash_summary.reservations {
            match &entry.target {
                DealQuotaTarget::Item {
                    deal_id,
                    menu_item_id,
                } => {
                    deal_statements.push(db.prepare(DEAL_ITEM_RESERVE_SQL).bind(&[
                        JsValue::from_f64(entry.quantity as f64),
                        JsValue::from_str(deal_id),
                        JsValue::from_str(menu_item_id),
                    ])?);
                }
                DealQuotaTarget::AllDeal { deal_id } => {
                    deal_statements.push(db.prepare(DEAL_ALL_RESERVE_SQL).bind(&[
                        JsValue::from_f64(entry.quantity as f64),
                        JsValue::from_str(deal_id),
                        JsValue::from_str(&now),
                    ])?);
                }
            }
        }
        let deal_results = match db.batch(deal_statements).await {
            Ok(results) => results,
            Err(err) => {
                restore_reserved_stock(&db, &reserved, &now).await;
                return Err(ApiError::from(err));
            }
        };
        let mut deal_failed = false;
        for (index, entry) in flash_summary.reservations.iter().enumerate() {
            let changes = deal_results
                .get(index)
                .and_then(|result| result.meta().ok().flatten())
                .and_then(|meta| meta.changes);
            if changes == Some(1) {
                reserved_deals.push(entry.clone());
            } else {
                deal_failed = true;
            }
        }
        if deal_failed {
            restore_reserved_deals(&db, &reserved_deals).await;
            restore_reserved_stock(&db, &reserved, &now).await;
            return Err(ApiError::conflict(
                "FLASH_DEAL_EXHAUSTED",
                "نفدت الكمية المخصصة لهذا العرض السريع للتو. أعد المحاولة للسعر المحدّث.",
                None,
            ));
        }
    }

    let mut statements = Vec::new();
    statements.push(db.prepare(COUNTER_INCREMENT_SQL));
    statements.push(db.prepare(ORDER_INSERT_SQL).bind(&[
        JsValue::from_str(&order_id),
        JsValue::from_str(&claims.user_id),
        JsValue::from_str(&restaurant.id),
        JsValue::from_str(&items_json),
        JsValue::from_f64(subtotal_da as f64),
        JsValue::from_f64(delivery_fee_da as f64),
        JsValue::from_f64(discount_da as f64),
        JsValue::from_f64(total_da as f64),
        JsValue::from_f64(if payload.is_delivery { 1.0 } else { 0.0 }),
        match &delivery_location_json {
            Some(raw) => JsValue::from_str(raw),
            None => JsValue::NULL,
        },
        match &delivery_notes {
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

    let mut touched_deal_ids: HashSet<&str> = HashSet::new();
    for entry in &reserved_deals {
        if touched_deal_ids.insert(entry.deal_id.as_str()) {
            statements.push(
                db.prepare(DEAL_AUTO_CLOSE_IF_EXHAUSTED_SQL)
                    .bind(&[JsValue::from_str(&entry.deal_id)])?,
            );
        }
    }

    let results = match db.batch(statements).await {
        Ok(results) => results,
        Err(err) => {
            restore_reserved_deals(&db, &reserved_deals).await;
            restore_reserved_stock(&db, &reserved, &now).await;
            return Err(ApiError::from(err));
        }
    };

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

    let customer_phone = user_phone_row
        .phone
        .filter(|phone| !phone.trim().is_empty())
        .or_else(|| (!claims.phone.is_empty()).then(|| claims.phone.clone()));

    let order = Order {
        id: order_id,
        order_number,
        customer_id: claims.user_id.clone(),
        customer_name: None,
        customer_phone,
        restaurant_id: restaurant.id.clone(),
        restaurant_name: Some(restaurant.name.clone()),
        restaurant_phone: restaurant.phone.clone(),
        restaurant_image: restaurant.image_url.clone(),
        status: OrderStatus::Pending,
        items: order_items,
        subtotal_da,
        delivery_fee_da,
        discount_da,
        total_da,
        delivery_location,
        delivery_notes,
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
    finish(create_order_inner(req, &ctx).await, &ctx.data)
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
    finish(list_my_orders_inner(req, &ctx).await, &ctx.data)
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
    finish(get_order_inner(req, &ctx).await, &ctx.data)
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
    finish(cancel_order_inner(req, &ctx).await, &ctx.data)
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

    forward_order_hub_ws(&req, &ctx.env, &access.restaurant_id, "order", Some(&order_id)).await
}

pub async fn order_ws(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(order_ws_inner(req, &ctx).await, &ctx.data)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_zone(
        id: &str,
        name: &str,
        fee_da: i64,
        min_order_da: Option<i64>,
        active: bool,
    ) -> DeliveryZone {
        DeliveryZone {
            id: id.to_string(),
            name: name.to_string(),
            fee_da,
            min_order_da,
            active,
        }
    }

    fn test_restaurant() -> Restaurant {
        Restaurant {
            id: "r1".to_string(),
            owner_id: "u1".to_string(),
            name: "Test Restaurant".to_string(),
            name_ar: None,
            username: "test".to_string(),
            description: None,
            cuisine: None,
            image_url: None,
            cover_url: None,
            phone: None,
            address: None,
            wilaya: None,
            latitude: Some(36.7538),
            longitude: Some(3.0588),
            working_hours: None,
            is_active: true,
            is_open: true,
            is_verified: true,
            delivery_enabled: true,
            delivery_radius_km: 5.0,
            delivery_price_da: 200,
            free_delivery_min_da: None,
            delivery_zones: None,
            panic_mode: false,
            panic_until: None,
            commission_rate: 5.0,
            subscription_tier: None,
            rating: None,
            review_count: None,
            pickup_time: None,
            price_level: None,
            created_at: "2026-01-01T00:00:00.000Z".to_string(),
            updated_at: None,
        }
    }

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
        assert_eq!(calculate_subtotal(&lines).unwrap(), 1350);
        assert_eq!(calculate_subtotal(&[]).unwrap(), 0);
    }

    #[test]
    fn effective_price_ignores_discounts_not_strictly_below_base_price() {
        assert_eq!(effective_unit_price(800, None), 800);
        assert_eq!(effective_unit_price(800, Some(650)), 650);
        assert_eq!(effective_unit_price(800, Some(0)), 800);
        assert_eq!(effective_unit_price(800, Some(-50)), 800);
        assert_eq!(effective_unit_price(800, Some(800)), 800);
        assert_eq!(effective_unit_price(800, Some(900)), 800);
        let lines = [PricedLine {
            price_da: 500,
            discount_price_da: Some(600),
            quantity: 2,
        }];
        assert_eq!(calculate_subtotal(&lines).unwrap(), 1000);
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
        assert_eq!(
            calculate_delivery_fee(true, true, 300, Some(0), 1000),
            300
        );
        assert_eq!(
            calculate_delivery_fee(true, true, 300, Some(-10), 1000),
            300
        );
        assert_eq!(calculate_delivery_fee(true, true, -50, None, 100), 0);
    }

    #[test]
    fn haversine_distance_matches_known_reference() {
        assert_eq!(
            haversine_distance_km(36.7538, 3.0588, 36.7538, 3.0588),
            0.0
        );
        let one_degree_lat = haversine_distance_km(0.0, 0.0, 1.0, 0.0);
        assert!((one_degree_lat - 111.19492664455873).abs() < 0.01);
        let a = haversine_distance_km(36.7538, 3.0588, 35.6971, -0.6308);
        let b = haversine_distance_km(35.6971, -0.6308, 36.7538, 3.0588);
        assert!((a - b).abs() < 1e-9);
    }

    #[test]
    fn delivery_zone_selection_prefers_longest_active_match() {
        let zones = vec![
            test_zone("z1", "Hydra", 200, None, true),
            test_zone("z2", "Hydra Algiers", 300, None, true),
            test_zone("z3", "Hydra", 50, None, false),
        ];
        let selected = select_delivery_zone(&zones, "Rue 10, Hydra Algiers").unwrap();
        assert_eq!(selected.id, "z2");
        assert!(select_delivery_zone(&zones, "Oran").is_none());

        let arabic_zones = vec![test_zone("z4", "حيدرة", 150, None, true)];
        let selected = select_delivery_zone(&arabic_zones, "شارع 5، حَيْدَرَة").unwrap();
        assert_eq!(selected.id, "z4");
    }

    #[test]
    fn delivery_validation_enforces_enabled_address_zones_radius_and_fees() {
        let mut restaurant = test_restaurant();
        let location = DeliveryLocation {
            lat: 36.7538,
            lng: 3.0588,
            address: "  Cité 5, Hydra  ".to_string(),
        };

        restaurant.delivery_enabled = false;
        assert_eq!(
            resolve_delivery(&restaurant, Some(&location), 1000).unwrap_err(),
            DeliveryCheckError::Disabled
        );

        restaurant = test_restaurant();
        assert_eq!(
            resolve_delivery(&restaurant, None, 1000).unwrap_err(),
            DeliveryCheckError::InvalidAddress
        );
        let blank = DeliveryLocation {
            address: "   ".to_string(),
            ..location.clone()
        };
        assert_eq!(
            resolve_delivery(&restaurant, Some(&blank), 1000).unwrap_err(),
            DeliveryCheckError::InvalidAddress
        );

        restaurant.free_delivery_min_da = Some(0);
        let (resolved_location, fee) =
            resolve_delivery(&restaurant, Some(&location), 1000).unwrap();
        assert_eq!(resolved_location.address, "Cité 5, Hydra");
        assert_eq!(fee, 200);
        restaurant.free_delivery_min_da = Some(1000);
        let (_, fee) = resolve_delivery(&restaurant, Some(&location), 1000).unwrap();
        assert_eq!(fee, 0);

        restaurant.free_delivery_min_da = None;
        restaurant.delivery_zones = Some(vec![
            test_zone("z1", "Hydra", 350, Some(1200), true),
            test_zone("z2", "Bab Ezzouar", 500, None, true),
            test_zone("z3", "Oran", 100, None, false),
        ]);
        assert_eq!(
            resolve_delivery(&restaurant, Some(&location), 800).unwrap_err(),
            DeliveryCheckError::BelowZoneMinimum {
                zone_name: "Hydra".to_string(),
                min_order_da: 1200,
                subtotal_da: 800,
            }
        );
        let (_, fee) = resolve_delivery(&restaurant, Some(&location), 1500).unwrap();
        assert_eq!(fee, 350);
        let out_of_zone = DeliveryLocation {
            address: "Rue 1, Alger Centre".to_string(),
            ..location.clone()
        };
        assert_eq!(
            resolve_delivery(&restaurant, Some(&out_of_zone), 1500).unwrap_err(),
            DeliveryCheckError::OutOfZone
        );

        let far = DeliveryLocation {
            lat: 36.9,
            lng: 3.2,
            address: "Cité 5, Hydra".to_string(),
        };
        assert!(matches!(
            resolve_delivery(&restaurant, Some(&far), 1500),
            Err(DeliveryCheckError::OutOfRange { .. })
        ));
        let zero_coords = DeliveryLocation {
            lat: 0.0,
            lng: 0.0,
            address: "Cité 5, Hydra".to_string(),
        };
        assert!(resolve_delivery(&restaurant, Some(&zero_coords), 1500).is_ok());

        for invalid in [
            DeliveryLocation {
                lat: 91.0,
                lng: 3.0,
                address: "Cité 5, Hydra".to_string(),
            },
            DeliveryLocation {
                lat: 36.7,
                lng: -181.0,
                address: "Cité 5, Hydra".to_string(),
            },
            DeliveryLocation {
                lat: f64::NAN,
                lng: 3.0,
                address: "Cité 5, Hydra".to_string(),
            },
        ] {
            assert_eq!(
                resolve_delivery(&restaurant, Some(&invalid), 1500).unwrap_err(),
                DeliveryCheckError::InvalidCoordinates
            );
        }
    }

    #[test]
    fn delivery_notes_sanitization_trims_and_enforces_limit() {
        assert_eq!(sanitize_delivery_notes(None).unwrap(), None);
        assert_eq!(sanitize_delivery_notes(Some("   \n\t  ")).unwrap(), None);
        assert_eq!(
            sanitize_delivery_notes(Some("  بدون بصل  ")).unwrap().as_deref(),
            Some("بدون بصل")
        );
        let at_limit = "أ".repeat(MAX_DELIVERY_NOTES_CHARS);
        assert_eq!(
            sanitize_delivery_notes(Some(&at_limit)).unwrap().as_deref(),
            Some(at_limit.as_str())
        );
        let over_limit = "أ".repeat(MAX_DELIVERY_NOTES_CHARS + 1);
        let err = sanitize_delivery_notes(Some(&over_limit)).unwrap_err();
        assert_eq!(err.status, 400);
        assert_eq!(err.code, "INVALID_DELIVERY_NOTES");
    }

    #[test]
    fn order_items_limits_and_overflow_are_enforced() {
        assert_eq!(
            validate_order_items_limits(&[]).unwrap_err().code,
            "EMPTY_ORDER"
        );

        let too_many: Vec<CreateOrderItem> = (0..=MAX_ORDER_ITEMS)
            .map(|i| CreateOrderItem {
                menu_item_id: format!("item-{i}"),
                quantity: 1,
                notes: None,
            })
            .collect();
        assert_eq!(
            validate_order_items_limits(&too_many).unwrap_err().code,
            "TOO_MANY_ITEMS"
        );

        let bad_qty = [CreateOrderItem {
            menu_item_id: "item-1".to_string(),
            quantity: MAX_ITEM_QUANTITY + 1,
            notes: None,
        }];
        assert_eq!(
            validate_order_items_limits(&bad_qty).unwrap_err().code,
            "INVALID_QUANTITY"
        );

        // Duplicate lines for the same item cannot exceed MAX_ITEM_QUANTITY in aggregate
        let dup_over = [
            CreateOrderItem {
                menu_item_id: "item-1".to_string(),
                quantity: 60,
                notes: None,
            },
            CreateOrderItem {
                menu_item_id: "item-1".to_string(),
                quantity: 40,
                notes: None,
            },
        ];
        assert_eq!(
            validate_order_items_limits(&dup_over).unwrap_err().code,
            "INVALID_QUANTITY"
        );

        // Overflow protection in calculate_subtotal
        let overflow_lines = [
            PricedLine {
                price_da: i64::MAX / 2,
                discount_price_da: None,
                quantity: 3,
            },
        ];
        assert_eq!(
            calculate_subtotal(&overflow_lines).unwrap_err().code,
            "ORDER_TOTAL_OVERFLOW"
        );
    }
}
