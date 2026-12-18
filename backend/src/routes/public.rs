use crate::db::{get_db, normalize_arabic, now_iso};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{DeliveryZone, FlashDeal, MenuItem, Restaurant};
use serde::{Deserialize, Serialize};
use serde_json::json;
use wasm_bindgen::JsValue;
use worker::{Cors, Request, Result, Response, RouteContext};

pub(crate) const RESTAURANT_COLUMNS: &str = concat!(
    "r.id, r.owner_id, r.name, r.name_ar, r.username, r.description, r.cuisine, ",
    "r.image_url, r.cover_url, r.phone, r.address, r.wilaya, r.latitude, r.longitude, ",
    "r.working_hours, r.is_active, r.is_verified, r.delivery_enabled, r.delivery_radius_km, ",
    "r.delivery_price_da, r.free_delivery_min_da, r.delivery_zones, r.panic_mode, ",
    "r.panic_until, r.commission_rate, r.subscription_tier, r.rating, r.review_count, ",
    "r.pickup_time, r.price_level, r.created_at, r.updated_at"
);

pub(crate) const MENU_ITEM_COLUMNS: &str = concat!(
    "mi.id, mi.restaurant_id, mi.name, mi.name_ar, mi.description, mi.description_ar, ",
    "mi.price_da, mi.discount_price_da, mi.image_url, mi.category, mi.available, ",
    "mi.stock_quantity, mi.preparation_time_min, mi.created_at, mi.updated_at"
);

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

    fn into_product_parts(self) -> (MenuItem, Option<String>, Option<String>) {
        let restaurant_name = self.restaurant_name.clone();
        let restaurant_name_ar = self.restaurant_name_ar.clone();
        (self.into_menu_item(), restaurant_name, restaurant_name_ar)
    }
}

#[derive(Debug, Deserialize)]
struct FlashDealRow {
    id: String,
    restaurant_id: String,
    restaurant_name: Option<String>,
    title: String,
    title_ar: Option<String>,
    description: Option<String>,
    discount_percent: i64,
    image_url: Option<String>,
    starts_at: Option<String>,
    ends_at: String,
    is_active: i64,
}

impl FlashDealRow {
    fn into_flash_deal(self) -> FlashDeal {
        FlashDeal {
            id: self.id,
            restaurant_id: self.restaurant_id,
            restaurant_name: self.restaurant_name,
            title: self.title,
            title_ar: self.title_ar,
            description: self.description,
            discount_percent: self.discount_percent,
            image_url: self.image_url,
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            is_active: self.is_active != 0,
        }
    }
}

#[derive(Debug, Deserialize)]
struct HealthRow {
    ok: i64,
}

#[derive(Debug, Serialize)]
struct ProductResult {
    #[serde(flatten)]
    item: MenuItem,
    #[serde(skip_serializing_if = "Option::is_none")]
    restaurant_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    restaurant_name_ar: Option<String>,
}

fn query_param(req: &Request, key: &str) -> Option<String> {
    let url = req.url().ok()?;
    url.query_pairs()
        .find(|(name, _)| name.as_ref() == key)
        .map(|(_, value)| value.into_owned())
}

fn match_score(normalized_query: &str, fields: &[Option<&str>]) -> i32 {
    let query = normalized_query.trim();
    if query.is_empty() {
        return 0;
    }

    let normalized_fields: Vec<String> = fields
        .iter()
        .flatten()
        .map(|field| normalize_arabic(field))
        .filter(|field| !field.is_empty())
        .collect();
    if normalized_fields.is_empty() {
        return 0;
    }

    let tokens: Vec<&str> = query.split_whitespace().collect();
    let mut best = 0;
    for field in &normalized_fields {
        let score = if field == query {
            100
        } else if field.starts_with(query) {
            80
        } else if field.contains(query) {
            60
        } else if tokens.len() > 1 && tokens.iter().all(|token| field.contains(token)) {
            40
        } else {
            0
        };
        if score > best {
            best = score;
        }
    }
    if best > 0 {
        return best;
    }

    let combined = normalized_fields.join(" ");
    if tokens.len() > 1 && tokens.iter().all(|token| combined.contains(token)) {
        return 25;
    }
    0
}

async fn health_inner(ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let probe = db.prepare("SELECT 1 AS ok").first::<HealthRow>(None).await?;
    match probe {
        Some(row) if row.ok == 1 => {}
        _ => return Err(ApiError::internal("D1 health check failed")),
    }
    Ok(json_ok(
        &json!({
            "ok": true,
            "db": "connected",
            "service": "jameats-backend"
        }),
        200,
        &ctx.data,
    )?)
}

pub async fn health(_req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match health_inner(&ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn list_restaurants_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let active_only = query_param(&req, "active_only")
        .map(|value| !matches!(value.trim().to_ascii_lowercase().as_str(), "false" | "0"))
        .unwrap_or(true);
    let category = query_param(&req, "category")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    let mut sql = format!("SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE 1 = 1");
    if active_only {
        sql.push_str(" AND r.is_active = 1");
    }
    if category.is_some() {
        sql.push_str(
            " AND (lower(coalesce(r.cuisine, '')) LIKE '%' || lower(?1) || '%' OR EXISTS (SELECT 1 FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.available = 1 AND lower(coalesce(mi.category, '')) LIKE '%' || lower(?1) || '%'))",
        );
    }
    sql.push_str(" ORDER BY r.created_at DESC");

    let statement = db.prepare(sql.as_str());
    let statement = match &category {
        Some(value) => statement.bind(&[JsValue::from_str(value)])?,
        None => statement,
    };
    let result = statement.all().await?;
    let rows: Vec<RestaurantRow> = result.results()?;
    let restaurants: Vec<Restaurant> = rows
        .into_iter()
        .map(RestaurantRow::into_restaurant)
        .collect();

    Ok(json_ok(&json!({ "restaurants": restaurants }), 200, &ctx.data)?)
}

pub async fn list_restaurants(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match list_restaurants_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn get_restaurant_inner(_req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let id = ctx.param("id").cloned().unwrap_or_default();

    let restaurant_sql =
        format!("SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.id = ?1");
    let restaurant_row = db
        .prepare(restaurant_sql)
        .bind(&[JsValue::from_str(&id)])?
        .first::<RestaurantRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let restaurant = restaurant_row.into_restaurant();

    let menu_sql = format!(
        "SELECT {MENU_ITEM_COLUMNS} FROM menu_items mi WHERE mi.restaurant_id = ?1 ORDER BY mi.category, mi.name"
    );
    let menu_result = db
        .prepare(menu_sql)
        .bind(&[JsValue::from_str(&id)])?
        .all()
        .await?;
    let menu_rows: Vec<MenuItemRow> = menu_result.results()?;
    let menu_items: Vec<MenuItem> = menu_rows
        .into_iter()
        .map(MenuItemRow::into_menu_item)
        .collect();

    Ok(json_ok(
        &json!({ "restaurant": restaurant, "menu_items": menu_items }),
        200,
        &ctx.data,
    )?)
}

pub async fn get_restaurant(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match get_restaurant_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn list_flash_deals_inner(_req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let now = now_iso();
    let sql = concat!(
        "SELECT f.id, f.restaurant_id, r.name AS restaurant_name, f.title, f.title_ar, ",
        "f.description, f.discount_percent, f.image_url, f.starts_at, f.ends_at, f.is_active ",
        "FROM flash_deals f JOIN restaurants r ON r.id = f.restaurant_id ",
        "WHERE f.is_active = 1 AND f.ends_at > ?1 ORDER BY f.ends_at ASC"
    );
    let result = db
        .prepare(sql)
        .bind(&[JsValue::from_str(&now)])?
        .all()
        .await?;
    let rows: Vec<FlashDealRow> = result.results()?;
    let deals: Vec<FlashDeal> = rows
        .into_iter()
        .map(FlashDealRow::into_flash_deal)
        .collect();

    Ok(json_ok(&json!({ "deals": deals }), 200, &ctx.data)?)
}

pub async fn list_flash_deals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match list_flash_deals_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

async fn search_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let q = query_param(&req, "q").unwrap_or_default();
    let filter = query_param(&req, "filter")
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_else(|| "all".to_string());
    let normalized_query = normalize_arabic(&q);

    if normalized_query.is_empty() {
        return Ok(json_ok(
            &json!({ "restaurants": [], "products": [] }),
            200,
            &ctx.data,
        )?);
    }

    let include_restaurants = filter != "products";
    let include_products = filter != "restaurants";

    let mut scored_restaurants: Vec<(i32, Restaurant)> = Vec::new();
    if include_restaurants {
        let restaurant_sql =
            format!("SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.is_active = 1");
        let restaurant_result = db.prepare(restaurant_sql).all().await?;
        let restaurant_rows: Vec<RestaurantRow> = restaurant_result.results()?;
        for row in restaurant_rows {
            let restaurant = row.into_restaurant();
            let score = match_score(
                &normalized_query,
                &[
                    Some(restaurant.name.as_str()),
                    restaurant.name_ar.as_deref(),
                    restaurant.description.as_deref(),
                    restaurant.cuisine.as_deref(),
                    restaurant.wilaya.as_deref(),
                    restaurant.address.as_deref(),
                ],
            );
            if score > 0 {
                scored_restaurants.push((score, restaurant));
            }
        }
        scored_restaurants.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.cmp(&b.1.name)));
    }

    let mut scored_products: Vec<(i32, ProductResult)> = Vec::new();
    if include_products {
        let product_sql = format!(
            "SELECT {}, r.name AS restaurant_name, r.name_ar AS restaurant_name_ar FROM menu_items mi JOIN restaurants r ON r.id = mi.restaurant_id WHERE mi.available = 1",
            MENU_ITEM_COLUMNS
        );
        let product_result = db.prepare(product_sql).all().await?;
        let product_rows: Vec<MenuItemRow> = product_result.results()?;
        for row in product_rows {
            let (item, restaurant_name, restaurant_name_ar) = row.into_product_parts();
            let score = match_score(
                &normalized_query,
                &[
                    Some(item.name.as_str()),
                    item.name_ar.as_deref(),
                    item.description.as_deref(),
                    item.description_ar.as_deref(),
                    Some(item.category.as_str()),
                ],
            );
            if score > 0 {
                scored_products.push((
                    score,
                    ProductResult {
                        item,
                        restaurant_name,
                        restaurant_name_ar,
                    },
                ));
            }
        }
        scored_products.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| a.1.item.name.cmp(&b.1.item.name))
        });
    }

    let restaurants: Vec<Restaurant> = scored_restaurants
        .into_iter()
        .map(|(_, restaurant)| restaurant)
        .collect();
    let products: Vec<ProductResult> = scored_products
        .into_iter()
        .map(|(_, product)| product)
        .collect();

    Ok(json_ok(
        &json!({ "restaurants": restaurants, "products": products }),
        200,
        &ctx.data,
    )?)
}

pub async fn search(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    match search_inner(req, &ctx).await {
        Ok(response) => Ok(response),
        Err(err) => err.into_response(&ctx.data),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arabic_search_normalizes_hamza_taa_and_diacritics() {
        assert!(match_score(&normalize_arabic("شاوِرما"), &[Some("شاورما دجاج")]) > 0);
        assert!(match_score(&normalize_arabic("اهلا"), &[Some("أهلاً وسهلاً")]) > 0);
        assert!(match_score(&normalize_arabic("حلوي"), &[Some("حلوى")]) > 0);
        assert!(match_score(&normalize_arabic("PIZZA"), &[Some("Pizza Hut")]) > 0);
        assert_eq!(
            match_score(
                &normalize_arabic("بيتزا"),
                &[Some("شاورما دجاج"), Some("Pizza Hut")]
            ),
            0
        );
    }

    #[test]
    fn search_matches_multi_word_across_fields() {
        let fields = [Some("Pizza"), Some("Algiers")];
        assert!(match_score(&normalize_arabic("pizza algiers"), &fields) > 0);
        assert_eq!(match_score("", &fields), 0);
    }
}
