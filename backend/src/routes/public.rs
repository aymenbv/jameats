use crate::db::{
    get_db, is_panic_active, millis_from_iso, normalize_arabic, now_iso, query_param,
};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::flash_deals::{
    deal_has_orderable_capacity, load_active_deals_for_restaurant, load_deal_items_map,
    rank_and_interleave_deals, score_flash_deal, FlashDealItemRow, FlashDealRow, ScoredDealMeta,
};
use crate::models::{MenuItem, PublicSettings, Restaurant};
use crate::routes::helpers::{
    finish, MenuItemRow, RestaurantRow, MENU_ITEM_COLUMNS, RESTAURANT_COLUMNS,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use wasm_bindgen::JsValue;
use worker::{Cors, Request, Result, Response, RouteContext};

#[derive(Debug, Deserialize)]
struct HealthRow {
    ok: i64,
}

#[derive(Debug, Deserialize)]
struct PublicSettingsRow {
    maintenance_mode: i64,
    support_phone: String,
}

const DEFAULT_SEARCH_LIMIT: usize = 20;
const MAX_SEARCH_LIMIT: usize = 100;

fn bounded_pagination(limit: Option<&str>, offset: Option<&str>) -> (usize, usize) {
    let limit = limit
        .and_then(|raw| raw.trim().parse::<usize>().ok())
        .map(|value| value.clamp(1, MAX_SEARCH_LIMIT))
        .unwrap_or(DEFAULT_SEARCH_LIMIT);
    let offset = offset
        .and_then(|raw| raw.trim().parse::<usize>().ok())
        .unwrap_or(0);
    (limit, offset)
}

fn normalize_panic_mode(mut restaurant: Restaurant, now: &str) -> Restaurant {
    let active = is_panic_active(
        restaurant.panic_mode,
        restaurant.panic_until.as_deref(),
        now,
    );
    restaurant.panic_mode = active;
    restaurant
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
    finish(health_inner(&ctx).await, &ctx.data)
}

async fn public_settings_inner(ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let row = db
        .prepare(
            "SELECT maintenance_mode, support_phone FROM platform_settings WHERE id = 'default'",
        )
        .first::<PublicSettingsRow>(None)
        .await?
        .ok_or_else(|| ApiError::internal("Platform settings row 'default' not found"))?;
    let settings = PublicSettings {
        maintenance_mode: row.maintenance_mode != 0,
        support_phone: row.support_phone,
    };
    Ok(json_ok(&settings, 200, &ctx.data)?)
}

pub async fn public_settings(_req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(public_settings_inner(&ctx).await, &ctx.data)
}

async fn list_restaurants_inner(req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let category = query_param(&req, "category")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let now = now_iso();

    let mut sql = format!(
        "SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.is_active = 1 AND r.is_verified = 1"
    );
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
        .map(|row| normalize_panic_mode(row.into_restaurant(), &now))
        .collect();

    Ok(json_ok(&json!({ "restaurants": restaurants }), 200, &ctx.data)?)
}

pub async fn list_restaurants(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(list_restaurants_inner(req, &ctx).await, &ctx.data)
}

async fn get_restaurant_inner(_req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let id = ctx.param("id").cloned().unwrap_or_default();
    let now = now_iso();

    let restaurant_sql = format!(
        "SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.id = ?1 AND r.is_active = 1 AND r.is_verified = 1"
    );
    let restaurant_row = db
        .prepare(restaurant_sql)
        .bind(&[JsValue::from_str(&id)])?
        .first::<RestaurantRow>(None)
        .await?
        .ok_or_else(|| ApiError::not_found("Restaurant not found"))?;
    let restaurant = normalize_panic_mode(restaurant_row.into_restaurant(), &now);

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
    let active_deals = load_active_deals_for_restaurant(&db, &id, &now).await?;

    Ok(json_ok(
        &json!({
            "restaurant": restaurant,
            "menu_items": menu_items,
            "active_deals": active_deals,
        }),
        200,
        &ctx.data,
    )?)
}

pub async fn get_restaurant(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(get_restaurant_inner(req, &ctx).await, &ctx.data)
}

async fn list_flash_deals_inner(_req: Request, ctx: &RouteContext<Cors>) -> ApiResult<Response> {
    let db = get_db(&ctx.env)?;
    let now = now_iso();
    let now_ms = worker::Date::now().as_millis();
    let sql = concat!(
        "SELECT f.id, f.restaurant_id, r.name AS restaurant_name, f.title, f.title_ar, ",
        "f.description, f.discount_percent, f.scope, f.max_quantity, f.sold_quantity, ",
        "f.image_url, f.starts_at, f.ends_at, f.is_active, f.created_at, ",
        "r.subscription_tier, r.rating AS restaurant_rating, r.image_url AS restaurant_image, ",
        "(SELECT COUNT(*) FROM menu_items mi WHERE mi.restaurant_id = r.id AND mi.available = 1 AND mi.stock_quantity > 0) AS available_menu_count ",
        "FROM flash_deals f JOIN restaurants r ON r.id = f.restaurant_id ",
        "WHERE f.is_active = 1 AND f.ends_at > ?1 ",
        "AND (f.starts_at IS NULL OR f.starts_at <= ?1) ",
        "AND r.is_active = 1 AND r.is_verified = 1 AND r.is_open = 1 ",
        "AND NOT (r.panic_mode = 1 AND (r.panic_until IS NULL OR r.panic_until > ?1)) ",
        "ORDER BY f.ends_at ASC"
    );
    let result = db
        .prepare(sql)
        .bind(&[JsValue::from_str(&now)])?
        .all()
        .await?;
    let rows: Vec<FlashDealRow> = result.results()?;
    if rows.is_empty() {
        return Ok(json_ok(&json!({ "deals": [] }), 200, &ctx.data)?);
    }

    let deal_ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut items_map = load_deal_items_map(&db, &deal_ids).await?;

    let mut scored: Vec<ScoredDealMeta> = Vec::with_capacity(rows.len());
    for row in rows {
        let item_rows = items_map.remove(&row.id).unwrap_or_default();
        if !deal_has_orderable_capacity(&row, &item_rows) {
            continue;
        }
        let is_pro = row.subscription_tier.as_deref() == Some("pro");
        let rating = row.restaurant_rating.unwrap_or(0.0);
        let ends_at_ms = millis_from_iso(&row.ends_at).unwrap_or(now_ms);
        let remaining_ms = ends_at_ms.saturating_sub(now_ms);

        // Compute aggregate max_quantity for scarcity boost when every item in the deal is capped
        let items: Vec<_> = item_rows
            .into_iter()
            .filter(FlashDealItemRow::is_orderable_in_deal)
            .map(FlashDealItemRow::into_model)
            .collect();
        let deal = row.into_model(items);
        let aggregate_max = if deal.scope == "all" {
            deal.max_quantity
        } else if !deal.items.is_empty() && deal.items.iter().all(|it| it.max_quantity.is_some()) {
            Some(deal.items.iter().filter_map(|it| it.max_quantity).sum())
        } else {
            None
        };

        let score = score_flash_deal(
            deal.discount_percent,
            remaining_ms,
            is_pro,
            rating,
            aggregate_max,
            deal.remaining_quantity,
        );
        scored.push(ScoredDealMeta {
            deal,
            score,
            ends_at_ms,
        });
    }

    let deals = rank_and_interleave_deals(scored);
    Ok(json_ok(&json!({ "deals": deals }), 200, &ctx.data)?)
}

pub async fn list_flash_deals(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(list_flash_deals_inner(req, &ctx).await, &ctx.data)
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
    let now = now_iso();
    let limit_raw = query_param(&req, "limit");
    let offset_raw = query_param(&req, "offset");
    let (limit, offset) = bounded_pagination(limit_raw.as_deref(), offset_raw.as_deref());

    let mut scored_restaurants: Vec<(i32, Restaurant)> = Vec::new();
    if include_restaurants {
        let restaurant_sql = format!(
            "SELECT {RESTAURANT_COLUMNS} FROM restaurants r WHERE r.is_active = 1 AND r.is_verified = 1"
        );
        let restaurant_result = db.prepare(restaurant_sql).all().await?;
        let restaurant_rows: Vec<RestaurantRow> = restaurant_result.results()?;
        for row in restaurant_rows {
            let restaurant = normalize_panic_mode(row.into_restaurant(), &now);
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
            "SELECT {}, r.name AS restaurant_name, r.name_ar AS restaurant_name_ar FROM menu_items mi JOIN restaurants r ON r.id = mi.restaurant_id WHERE mi.available = 1 AND mi.stock_quantity > 0 AND r.is_active = 1 AND r.is_verified = 1",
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
        .skip(offset)
        .take(limit)
        .map(|(_, restaurant)| restaurant)
        .collect();
    let products: Vec<ProductResult> = scored_products
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|(_, product)| product)
        .collect();

    Ok(json_ok(
        &json!({ "restaurants": restaurants, "products": products }),
        200,
        &ctx.data,
    )?)
}

pub async fn search(req: Request, ctx: RouteContext<Cors>) -> Result<Response> {
    finish(search_inner(req, &ctx).await, &ctx.data)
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

    #[test]
    fn search_pagination_is_bounded_and_parses_safely() {
        assert_eq!(bounded_pagination(None, None), (DEFAULT_SEARCH_LIMIT, 0));
        assert_eq!(
            bounded_pagination(Some("500"), Some("10")),
            (MAX_SEARCH_LIMIT, 10)
        );
        assert_eq!(bounded_pagination(Some("0"), Some("-5")), (1, 0));
        assert_eq!(
            bounded_pagination(Some("abc"), Some("xyz")),
            (DEFAULT_SEARCH_LIMIT, 0)
        );
        assert_eq!(bounded_pagination(Some(" 25 "), Some(" 3 ")), (25, 3));
    }
}
