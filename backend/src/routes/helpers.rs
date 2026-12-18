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

pub(crate) const MAX_RESTAURANT_NAME_CHARS: usize = 120;
pub(crate) const MAX_USERNAME_CHARS: usize = 60;
pub(crate) const MIN_USERNAME_CHARS: usize = 3;

pub(crate) fn validate_restaurant_name(raw: &str) -> ApiResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_NAME",
            "اسم المطعم مطلوب",
        ));
    }
    if trimmed.chars().count() > MAX_RESTAURANT_NAME_CHARS {
        return Err(ApiError::bad_request(
            "INVALID_NAME",
            "اسم المطعم يتجاوز الحد الأقصى المسموح",
        ));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn sanitize_optional_text(
    raw: Option<&str>,
    max_chars: usize,
    code: &'static str,
    label: &str,
) -> ApiResult<Option<String>> {
    let Some(value) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if value.chars().count() > max_chars {
        return Err(ApiError::bad_request(
            code,
            format!("{label} يتجاوز الحد الأقصى المسموح ({max_chars} حرفاً)"),
        ));
    }
    Ok(Some(value.to_string()))
}

pub(crate) fn validate_explicit_username(raw: &str) -> ApiResult<String> {
    let trimmed = raw.trim().trim_start_matches('@').to_ascii_lowercase();
    if trimmed.len() < MIN_USERNAME_CHARS || trimmed.len() > MAX_USERNAME_CHARS {
        return Err(ApiError::bad_request(
            "INVALID_USERNAME",
            "اسم المستخدم يجب أن يكون بين 3 و 60 حرفاً (أحرف إنجليزية وأرقام وشرطة -)",
        ));
    }
    if trimmed.starts_with('-') || trimmed.ends_with('-') || trimmed.contains("--") {
        return Err(ApiError::bad_request(
            "INVALID_USERNAME",
            "اسم المستخدم لا يمكن أن يبدأ أو ينتهي بشرطة أو يحتوي على شرطتين متتاليتين",
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    {
        return Err(ApiError::bad_request(
            "INVALID_USERNAME",
            "اسم المستخدم يجب أن يحتوي على أحرف إنجليزية صغيرة وأرقام وشرطة (-) فقط",
        ));
    }
    Ok(trimmed)
}

pub(crate) fn generate_username_from_name(name: &str, suffix: &str) -> String {
    let mut slug = String::new();
    let mut prev_hyphen = false;
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_hyphen = false;
        } else if !slug.is_empty() && !prev_hyphen {
            slug.push('-');
            prev_hyphen = true;
        }
    }
    let slug = slug.trim_matches('-');
    let clean_suffix: String = suffix
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .take(8)
        .collect();
    let base = if slug.is_empty() { "rest" } else { slug };
    let max_base_len = MAX_USERNAME_CHARS.saturating_sub(clean_suffix.len() + 1);
    let truncated_base = base
        .chars()
        .take(max_base_len)
        .collect::<String>()
        .trim_end_matches('-')
        .to_string();
    let prefix = if truncated_base.is_empty() {
        "rest".to_string()
    } else {
        truncated_base
    };
    if clean_suffix.is_empty() {
        prefix
    } else {
        format!("{prefix}-{clean_suffix}")
    }
}

pub(crate) fn validate_email_basic(raw: &str) -> ApiResult<String> {
    let normalized = raw.trim().to_ascii_lowercase();
    let mut parts = normalized.split('@');
    let (Some(local), Some(domain), None) = (parts.next(), parts.next(), parts.next()) else {
        return Err(ApiError::bad_request(
            "INVALID_EMAIL",
            "البريد الإلكتروني غير صالح",
        ));
    };
    if local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || normalized.chars().any(char::is_whitespace)
        || normalized.len() > 254
    {
        return Err(ApiError::bad_request(
            "INVALID_EMAIL",
            "البريد الإلكتروني غير صالح",
        ));
    }
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_username_validation_accepts_and_rejects_correctly() {
        assert_eq!(validate_explicit_username("Napoli-Pizza").unwrap(), "napoli-pizza");
        assert_eq!(validate_explicit_username("@shami-1").unwrap(), "shami-1");
        assert!(validate_explicit_username("ab").is_err());
        assert!(validate_explicit_username("-abc").is_err());
        assert!(validate_explicit_username("abc-").is_err());
        assert!(validate_explicit_username("a--b").is_err());
        assert!(validate_explicit_username("مطعم").is_err());
        assert!(validate_explicit_username("a b c").is_err());
    }

    #[test]
    fn generate_username_handles_arabic_and_latin_names() {
        assert_eq!(generate_username_from_name("الركن الشامي", "a1b2c3"), "rest-a1b2c3");
        assert_eq!(
            generate_username_from_name("Burger King Alger!", "9f8e7d"),
            "burger-king-alger-9f8e7d"
        );
    }

    #[test]
    fn basic_email_validation_works() {
        assert_eq!(
            validate_email_basic("  Owner@Example.COM ").unwrap(),
            "owner@example.com"
        );
        assert!(validate_email_basic("not-an-email").is_err());
        assert!(validate_email_basic("@example.com").is_err());
        assert!(validate_email_basic("a@localhost").is_err());
        assert!(validate_email_basic("a b@example.com").is_err());
    }
}
