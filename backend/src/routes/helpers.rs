use crate::auth;
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{
    DeliveryLocation, DeliveryZone, MenuItem, Order, OrderItem, OrderStatus, Restaurant, UserRole,
};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use worker::{Cors, Request, Response, Result, RouteContext};

pub(crate) const RESTAURANT_COLUMNS: &str = concat!(
    "r.id, r.owner_id, r.name, r.name_ar, r.username, r.description, r.cuisine, ",
    "r.image_url, r.cover_url, r.phone, r.address, r.wilaya, r.latitude, r.longitude, ",
    "r.working_hours, r.is_active, r.is_verified, r.is_open, r.delivery_enabled, r.delivery_radius_km, ",
    "r.delivery_price_da, r.free_delivery_min_da, r.delivery_zones, r.panic_mode, ",
    "r.panic_until, r.commission_rate, r.subscription_tier, r.rating, r.review_count, ",
    "r.pickup_time, r.price_level, r.created_at, r.updated_at"
);

pub(crate) const MENU_ITEM_COLUMNS: &str = concat!(
    "mi.id, mi.restaurant_id, mi.name, mi.name_ar, mi.description, mi.description_ar, ",
    "mi.price_da, mi.discount_price_da, mi.image_url, mi.category, mi.available, ",
    "mi.stock_quantity, mi.preparation_time_min, mi.created_at, mi.updated_at"
);

/// Serializes an `ApiResult<T>` payload into a CORS-wrapped JSON response.
pub(crate) fn respond<T: Serialize>(result: ApiResult<T>, cors: &Cors, status: u16) -> Result<Response> {
    match result {
        Ok(data) => json_ok(&data, status, cors),
        Err(err) => err.into_response(cors),
    }
}

/// Converts a route `ApiResult<Response>` into a `worker::Result<Response>`, formatting API errors with CORS.
pub(crate) fn finish(result: ApiResult<Response>, cors: &Cors) -> Result<Response> {
    match result {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(cors),
    }
}

/// Parses a non-empty JSON request body or returns a `400 INVALID_JSON` error.
pub(crate) async fn parse_json<T: DeserializeOwned>(req: &mut Request) -> ApiResult<T> {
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

/// Ensures the caller holds the `Admin` role.
pub(crate) fn require_admin(req: &Request, ctx: &RouteContext<Cors>) -> ApiResult<()> {
    auth::require_role(req, &ctx.env, &[UserRole::Admin]).map(|_| ())
}

fn default_true_i64() -> i64 {
    1
}

#[derive(Debug, Deserialize)]
pub(crate) struct RestaurantRow {
    pub id: String,
    pub owner_id: String,
    pub name: String,
    pub name_ar: Option<String>,
    pub username: String,
    pub description: Option<String>,
    pub cuisine: Option<String>,
    pub image_url: Option<String>,
    pub cover_url: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub wilaya: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub working_hours: Option<String>,
    pub is_active: i64,
    pub is_verified: i64,
    #[serde(default = "default_true_i64")]
    pub is_open: i64,
    pub delivery_enabled: i64,
    pub delivery_radius_km: f64,
    pub delivery_price_da: i64,
    pub free_delivery_min_da: Option<i64>,
    pub delivery_zones: Option<String>,
    pub panic_mode: i64,
    pub panic_until: Option<String>,
    pub commission_rate: f64,
    pub subscription_tier: Option<String>,
    pub rating: Option<f64>,
    pub review_count: Option<i64>,
    pub pickup_time: Option<i64>,
    pub price_level: Option<i64>,
    pub created_at: String,
    pub updated_at: Option<String>,
}

impl RestaurantRow {
    pub(crate) fn into_restaurant(self) -> Restaurant {
        let delivery_zones = self.delivery_zones.as_deref().and_then(|raw| {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                serde_json::from_str::<Vec<DeliveryZone>>(trimmed).ok()
            }
        });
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
            is_open: self.is_open != 0,
            delivery_enabled: self.delivery_enabled != 0,
            delivery_radius_km: self.delivery_radius_km,
            delivery_price_da: self.delivery_price_da,
            free_delivery_min_da: self.free_delivery_min_da,
            delivery_zones,
            panic_mode: self.panic_mode != 0,
            panic_until: self.panic_until,
            commission_rate: self.commission_rate,
            subscription_tier: self.subscription_tier,
            rating: self.rating,
            review_count: self.review_count,
            pickup_time: self.pickup_time,
            price_level: self.price_level,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct MenuItemRow {
    pub id: String,
    pub restaurant_id: String,
    pub name: String,
    pub name_ar: Option<String>,
    pub description: Option<String>,
    pub description_ar: Option<String>,
    pub price_da: i64,
    pub discount_price_da: Option<i64>,
    pub image_url: Option<String>,
    pub category: String,
    pub available: i64,
    pub stock_quantity: i64,
    pub preparation_time_min: i64,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    #[serde(default)]
    pub restaurant_name: Option<String>,
    #[serde(default)]
    pub restaurant_name_ar: Option<String>,
}

impl MenuItemRow {
    pub(crate) fn into_menu_item(self) -> MenuItem {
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
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }

    pub(crate) fn into_product_parts(self) -> (MenuItem, Option<String>, Option<String>) {
        let restaurant_name = self.restaurant_name.clone();
        let restaurant_name_ar = self.restaurant_name_ar.clone();
        (self.into_menu_item(), restaurant_name, restaurant_name_ar)
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct OrderRow {
    pub id: String,
    pub order_number: i64,
    pub customer_id: String,
    pub customer_name: Option<String>,
    pub customer_phone: Option<String>,
    pub restaurant_id: String,
    #[serde(default)]
    pub restaurant_name: Option<String>,
    #[serde(default)]
    pub restaurant_phone: Option<String>,
    #[serde(default)]
    pub restaurant_image: Option<String>,
    #[serde(default)]
    pub restaurant_owner_id: Option<String>,
    pub status: String,
    pub items_json: String,
    pub subtotal_da: i64,
    pub delivery_fee_da: i64,
    pub discount_da: i64,
    pub total_da: i64,
    pub is_delivery: i64,
    pub delivery_location_json: Option<String>,
    pub delivery_notes: Option<String>,
    pub cancellation_reason: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl OrderRow {
    pub(crate) fn into_order(self) -> ApiResult<Order> {
        self.into_order_with_restaurant(None)
    }

    pub(crate) fn into_order_with_restaurant(
        self,
        restaurant: Option<&Restaurant>,
    ) -> ApiResult<Order> {
        let status = OrderStatus::from_str(&self.status)
            .ok_or_else(|| ApiError::internal(format!("Unknown order status '{}'", self.status)))?;
        let items: Vec<OrderItem> = serde_json::from_str(&self.items_json)
            .map_err(|e| ApiError::internal(format!("Invalid items_json for order {}: {e}", self.id)))?;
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
            None => (
                self.restaurant_name,
                self.restaurant_phone,
                self.restaurant_image,
            ),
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
