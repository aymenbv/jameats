use crate::db::{
    effective_unit_price, iso_from_millis, js_i64, js_opt_i64, js_opt_str, js_str,
    millis_from_iso, now_iso, MILLIS_PER_DAY,
};
use crate::error::{ApiError, ApiResult};
use crate::models::{FlashDeal, FlashDealItem, MenuItem, Restaurant};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;
use wasm_bindgen::JsValue;
use worker::D1Database;

pub const MILLIS_PER_HOUR: u64 = 3_600_000;
pub const MIN_DEAL_DURATION_HOURS: i64 = 1;
pub const MAX_DEAL_DURATION_HOURS: i64 = 72;
pub const MAX_SCHEDULE_LEAD_HOURS: i64 = 48;
pub const MIN_ALL_DISCOUNT_PERCENT: i64 = 5;
pub const MAX_ALL_DISCOUNT_PERCENT: i64 = 70;
pub const MIN_ITEM_DISCOUNT_PERCENT: i64 = 5;
pub const MAX_ITEM_DISCOUNT_PERCENT: i64 = 80;
pub const MAX_CONCURRENT_DEALS_PER_RESTAURANT: i64 = 2;
pub const MAX_WEEKLY_DEALS_PER_RESTAURANT: i64 = 5;
pub const MAX_DEAL_TITLE_CHARS: usize = 100;
pub const MAX_DEAL_DESCRIPTION_CHARS: usize = 300;

#[derive(Debug, Deserialize)]
pub struct FlashDealRow {
    pub id: String,
    pub restaurant_id: String,
    #[serde(default)]
    pub restaurant_name: Option<String>,
    pub title: String,
    pub title_ar: Option<String>,
    pub description: Option<String>,
    pub discount_percent: i64,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub max_quantity: Option<i64>,
    #[serde(default)]
    pub sold_quantity: Option<i64>,
    pub image_url: Option<String>,
    pub starts_at: Option<String>,
    pub ends_at: String,
    pub is_active: i64,
    #[serde(default)]
    pub created_at: Option<String>,
    // Optional ranking metadata populated by public listing queries
    #[serde(default)]
    pub subscription_tier: Option<String>,
    #[serde(default)]
    pub restaurant_rating: Option<f64>,
    #[serde(default)]
    pub restaurant_image: Option<String>,
    #[serde(default)]
    pub available_menu_count: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct FlashDealItemRow {
    pub deal_id: String,
    pub menu_item_id: String,
    pub deal_price_da: i64,
    pub max_quantity: Option<i64>,
    pub sold_quantity: i64,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub name_ar: Option<String>,
    #[serde(default)]
    pub image_url: Option<String>,
    #[serde(default)]
    pub original_price_da: Option<i64>,
    #[serde(default)]
    pub available: Option<i64>,
    #[serde(default)]
    pub stock_quantity: Option<i64>,
}

impl FlashDealItemRow {
    pub fn into_model(self) -> FlashDealItem {
        let remaining_quantity = self
            .max_quantity
            .map(|max| (max - self.sold_quantity).max(0));
        FlashDealItem {
            menu_item_id: self.menu_item_id,
            name: self.name,
            name_ar: self.name_ar,
            image_url: self.image_url,
            original_price_da: self.original_price_da,
            deal_price_da: self.deal_price_da,
            max_quantity: self.max_quantity,
            sold_quantity: self.sold_quantity,
            remaining_quantity,
        }
    }

    pub fn is_orderable_in_deal(&self) -> bool {
        let item_ok = self.available.unwrap_or(1) != 0 && self.stock_quantity.unwrap_or(1) > 0;
        let quota_ok = self
            .max_quantity
            .map(|max| self.sold_quantity < max)
            .unwrap_or(true);
        item_ok && quota_ok
    }
}

impl FlashDealRow {
    pub fn into_model(self, items: Vec<FlashDealItem>) -> FlashDeal {
        let scope = self
            .scope
            .as_deref()
            .filter(|s| *s == "all" || *s == "items")
            .unwrap_or("all")
            .to_string();
        let sold_quantity = self.sold_quantity.unwrap_or(0).max(0);
        let remaining_quantity = if scope == "all" {
            self.max_quantity.map(|max| (max - sold_quantity).max(0))
        } else {
            let any_unlimited = items.iter().any(|it| it.max_quantity.is_none());
            if any_unlimited || items.is_empty() {
                None
            } else {
                Some(
                    items
                        .iter()
                        .filter_map(|it| it.remaining_quantity)
                        .sum::<i64>(),
                )
            }
        };
        let image_url = self
            .image_url
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                items
                    .iter()
                    .find_map(|it| it.image_url.clone().filter(|s| !s.trim().is_empty()))
            })
            .or_else(|| self.restaurant_image.filter(|s| !s.trim().is_empty()));

        FlashDeal {
            id: self.id,
            restaurant_id: self.restaurant_id,
            restaurant_name: self.restaurant_name,
            title: self.title,
            title_ar: self.title_ar,
            description: self.description,
            discount_percent: self.discount_percent,
            scope,
            max_quantity: self.max_quantity,
            sold_quantity,
            remaining_quantity,
            items,
            image_url,
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            is_active: self.is_active != 0,
            created_at: self.created_at,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct CreateFlashDealItemInput {
    pub menu_item_id: String,
    pub deal_price_da: i64,
    #[serde(default)]
    pub max_quantity: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateFlashDealInput {
    pub title: String,
    #[serde(default)]
    pub title_ar: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub discount_percent: Option<i64>,
    #[serde(default)]
    pub max_quantity: Option<i64>,
    #[serde(default)]
    pub items: Vec<CreateFlashDealItemInput>,
    #[serde(default)]
    pub image_url: Option<String>,
    /// Duration in hours (1..=72). Used when `ends_at` is omitted.
    #[serde(default)]
    pub duration_hours: Option<i64>,
    #[serde(default)]
    pub starts_at: Option<String>,
    #[serde(default)]
    pub ends_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedDealItem {
    pub menu_item_id: String,
    pub deal_price_da: i64,
    pub max_quantity: Option<i64>,
    pub discount_percent: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedDealPlan {
    pub title: String,
    pub title_ar: Option<String>,
    pub description: Option<String>,
    pub scope: String,
    pub discount_percent: i64,
    pub max_quantity: Option<i64>,
    pub items: Vec<ValidatedDealItem>,
    pub image_url: Option<String>,
}

pub fn validate_deal_plan(
    input: &CreateFlashDealInput,
    menu_by_id: &HashMap<String, MenuItem>,
) -> ApiResult<ValidatedDealPlan> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > MAX_DEAL_TITLE_CHARS {
        return Err(ApiError::bad_request(
            "INVALID_DEAL_TITLE",
            format!("عنوان العرض مطلوب ولا يتجاوز {MAX_DEAL_TITLE_CHARS} حرف"),
        ));
    }
    let title_ar = input
        .title_ar
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    if let Some(ref ar) = title_ar {
        if ar.chars().count() > MAX_DEAL_TITLE_CHARS {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_TITLE",
                format!("العنوان بالعربية لا يتجاوز {MAX_DEAL_TITLE_CHARS} حرف"),
            ));
        }
    }
    let description = input
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    if let Some(ref desc) = description {
        if desc.chars().count() > MAX_DEAL_DESCRIPTION_CHARS {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_DESCRIPTION",
                format!("وصف العرض لا يتجاوز {MAX_DEAL_DESCRIPTION_CHARS} حرف"),
            ));
        }
    }

    let scope = match input.scope.as_deref().map(str::trim) {
        None | Some("") => {
            if input.items.is_empty() {
                "all".to_string()
            } else {
                "items".to_string()
            }
        }
        Some("all") => "all".to_string(),
        Some("items") => "items".to_string(),
        Some(_) => {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_SCOPE",
                "نطاق العرض يجب أن يكون 'all' (كل المنتجات) أو 'items' (منتجات محددة)",
            ));
        }
    };

    let image_url = input
        .image_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    if let Some(ref url) = image_url {
        if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with('/')) {
            return Err(ApiError::bad_request(
                "INVALID_IMAGE_URL",
                "رابط صورة العرض غير صالح",
            ));
        }
    }

    if scope == "all" {
        let discount_percent = input.discount_percent.ok_or_else(|| {
            ApiError::bad_request(
                "INVALID_DISCOUNT_PERCENT",
                "نسبة الخصم مطلوبة للعروض الشاملة لكل المنتجات",
            )
        })?;
        if !(MIN_ALL_DISCOUNT_PERCENT..=MAX_ALL_DISCOUNT_PERCENT).contains(&discount_percent) {
            return Err(ApiError::bad_request(
                "INVALID_DISCOUNT_PERCENT",
                format!(
                    "نسبة الخصم يجب أن تكون بين {MIN_ALL_DISCOUNT_PERCENT}% و{MAX_ALL_DISCOUNT_PERCENT}%"
                ),
            ));
        }
        if let Some(max_qty) = input.max_quantity {
            if max_qty <= 0 {
                return Err(ApiError::bad_request(
                    "INVALID_MAX_QUANTITY",
                    "كمية العرض يجب أن تكون أكبر من صفر أو تُترك فارغة",
                ));
            }
        }
        if !menu_by_id
            .values()
            .any(|item| item.available && item.stock_quantity > 0)
        {
            return Err(ApiError::bad_request(
                "NO_AVAILABLE_MENU_ITEMS",
                "يجب أن يحتوي المطعم على منتج واحد متاح على الأقل لإطلاق عرض سريع",
            ));
        }

        return Ok(ValidatedDealPlan {
            title,
            title_ar,
            description,
            scope,
            discount_percent,
            max_quantity: input.max_quantity,
            items: Vec::new(),
            image_url,
        });
    }

    // scope == "items"
    if input.items.is_empty() {
        return Err(ApiError::bad_request(
            "DEAL_ITEMS_REQUIRED",
            "اختر منتجاً واحداً على الأقل لإدراجه في العرض السريع",
        ));
    }

    let mut seen = HashSet::with_capacity(input.items.len());
    let mut validated_items = Vec::with_capacity(input.items.len());
    let mut max_discount_pct = 0i64;

    for entry in &input.items {
        let menu_item_id = entry.menu_item_id.trim();
        if menu_item_id.is_empty() || !seen.insert(menu_item_id.to_string()) {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_ITEM",
                "يوجد منتج مكرر أو غير صالح في قائمة العرض",
            ));
        }
        let item = menu_by_id.get(menu_item_id).ok_or_else(|| {
            ApiError::bad_request(
                "INVALID_DEAL_ITEM",
                "أحد المنتجات المختارة غير موجود ضمن قائمة هذا المطعم",
            )
        })?;
        if !item.available || item.stock_quantity <= 0 {
            return Err(ApiError::bad_request(
                "DEAL_ITEM_UNAVAILABLE",
                format!(
                    "المنتج '{}' غير متوفر حالياً ولا يمكن إضافته إلى العرض",
                    item.name_ar.as_deref().unwrap_or(&item.name)
                ),
            ));
        }
        if entry.deal_price_da <= 0 || entry.deal_price_da >= item.price_da {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_PRICE",
                format!(
                    "السعر المخفّض للمنتج '{}' يجب أن يكون أكبر من 0 وأقل من السعر الأصلي ({} دج)",
                    item.name_ar.as_deref().unwrap_or(&item.name),
                    item.price_da
                ),
            ));
        }
        let pct = (((item.price_da - entry.deal_price_da) as f64 / item.price_da as f64) * 100.0)
            .round() as i64;
        if !(MIN_ITEM_DISCOUNT_PERCENT..=MAX_ITEM_DISCOUNT_PERCENT).contains(&pct) {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_PRICE",
                format!(
                    "نسبة التخفيض على '{}' ({pct}%) يجب أن تكون بين {MIN_ITEM_DISCOUNT_PERCENT}% و{MAX_ITEM_DISCOUNT_PERCENT}%",
                    item.name_ar.as_deref().unwrap_or(&item.name)
                ),
            ));
        }
        if let Some(max_qty) = entry.max_quantity {
            if max_qty <= 0 {
                return Err(ApiError::bad_request(
                    "INVALID_MAX_QUANTITY",
                    "كمية العرض المخصصة للمنتج يجب أن تكون أكبر من صفر أو تُترك فارغة",
                ));
            }
        }
        if pct > max_discount_pct {
            max_discount_pct = pct;
        }
        validated_items.push(ValidatedDealItem {
            menu_item_id: menu_item_id.to_string(),
            deal_price_da: entry.deal_price_da,
            max_quantity: entry.max_quantity,
            discount_percent: pct,
        });
    }

    Ok(ValidatedDealPlan {
        title,
        title_ar,
        description,
        scope,
        discount_percent: max_discount_pct.clamp(1, 100),
        max_quantity: None,
        items: validated_items,
        image_url,
    })
}

pub fn validate_deal_window_ms(
    now_ms: u64,
    starts_at_ms: Option<u64>,
    ends_at_ms: Option<u64>,
    duration_hours: Option<i64>,
) -> ApiResult<(u64, u64)> {
    let start_ms = match starts_at_ms {
        Some(s) => {
            if s + 60_000 < now_ms {
                return Err(ApiError::bad_request(
                    "INVALID_DEAL_WINDOW",
                    "وقت بداية العرض لا يمكن أن يكون في الماضي",
                ));
            }
            if s > now_ms + (MAX_SCHEDULE_LEAD_HOURS as u64) * MILLIS_PER_HOUR {
                return Err(ApiError::bad_request(
                    "INVALID_DEAL_WINDOW",
                    format!(
                        "لا يمكن جدولة بداية العرض لأكثر من {MAX_SCHEDULE_LEAD_HOURS} ساعة مسبقاً"
                    ),
                ));
            }
            s
        }
        None => now_ms,
    };

    let end_ms = if let Some(hours) = duration_hours {
        if !(MIN_DEAL_DURATION_HOURS..=MAX_DEAL_DURATION_HOURS).contains(&hours) {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_DURATION",
                format!(
                    "مدة العرض السريع يجب أن تكون بين {MIN_DEAL_DURATION_HOURS} ساعة و{MAX_DEAL_DURATION_HOURS} ساعة (3 أيام)"
                ),
            ));
        }
        start_ms + (hours as u64) * MILLIS_PER_HOUR
    } else if let Some(e) = ends_at_ms {
        if e <= start_ms {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_WINDOW",
                "وقت انتهاء العرض يجب أن يكون بعد وقت البداية",
            ));
        }
        let duration_ms = e - start_ms;
        let min_ms = (MIN_DEAL_DURATION_HOURS as u64) * MILLIS_PER_HOUR;
        let max_ms = (MAX_DEAL_DURATION_HOURS as u64) * MILLIS_PER_HOUR;
        if duration_ms < min_ms || duration_ms > max_ms {
            return Err(ApiError::bad_request(
                "INVALID_DEAL_DURATION",
                format!(
                    "مدة العرض السريع يجب أن تكون بين {MIN_DEAL_DURATION_HOURS} ساعة و{MAX_DEAL_DURATION_HOURS} ساعة (3 أيام)"
                ),
            ));
        }
        e
    } else {
        return Err(ApiError::bad_request(
            "INVALID_DEAL_DURATION",
            "يرجى تحديد مدة العرض (بالساعات أو وقت الانتهاء)",
        ));
    };

    Ok((start_ms, end_ms))
}

pub async fn load_deal_items_map(
    db: &D1Database,
    deal_ids: &[String],
) -> ApiResult<HashMap<String, Vec<FlashDealItemRow>>> {
    let mut map: HashMap<String, Vec<FlashDealItemRow>> = HashMap::new();
    if deal_ids.is_empty() {
        return Ok(map);
    }
    let placeholders = vec!["?"; deal_ids.len()].join(", ");
    let sql = format!(
        "SELECT fdi.deal_id, fdi.menu_item_id, fdi.deal_price_da, fdi.max_quantity, fdi.sold_quantity, \
         mi.name, mi.name_ar, mi.image_url, mi.price_da AS original_price_da, mi.available, mi.stock_quantity \
         FROM flash_deal_items fdi \
         JOIN menu_items mi ON mi.id = fdi.menu_item_id \
         WHERE fdi.deal_id IN ({placeholders}) \
         ORDER BY fdi.deal_price_da ASC"
    );
    let binds: Vec<JsValue> = deal_ids.iter().map(|id| js_str(id)).collect();
    let rows: Vec<FlashDealItemRow> = db.prepare(sql).bind(&binds)?.all().await?.results()?;
    for row in rows {
        map.entry(row.deal_id.clone()).or_default().push(row);
    }
    Ok(map)
}

pub fn deal_has_orderable_capacity(row: &FlashDealRow, items: &[FlashDealItemRow]) -> bool {
    let scope = row.scope.as_deref().unwrap_or("all");
    if scope == "items" {
        return items.iter().any(FlashDealItemRow::is_orderable_in_deal);
    }
    let quota_ok = row
        .max_quantity
        .map(|max| row.sold_quantity.unwrap_or(0) < max)
        .unwrap_or(true);
    let menu_ok = row.available_menu_count.unwrap_or(1) > 0;
    quota_ok && menu_ok
}

pub async fn load_active_deals_for_restaurant(
    db: &D1Database,
    restaurant_id: &str,
    now: &str,
) -> ApiResult<Vec<FlashDeal>> {
    let sql = concat!(
        "SELECT f.id, f.restaurant_id, r.name AS restaurant_name, f.title, f.title_ar, ",
        "f.description, f.discount_percent, f.scope, f.max_quantity, f.sold_quantity, ",
        "f.image_url, f.starts_at, f.ends_at, f.is_active, f.created_at, ",
        "r.image_url AS restaurant_image ",
        "FROM flash_deals f JOIN restaurants r ON r.id = f.restaurant_id ",
        "WHERE f.restaurant_id = ?1 AND f.is_active = 1 AND f.ends_at > ?2 ",
        "AND (f.starts_at IS NULL OR f.starts_at <= ?2) ",
        "ORDER BY f.ends_at ASC"
    );
    let rows: Vec<FlashDealRow> = db
        .prepare(sql)
        .bind(&[js_str(restaurant_id), js_str(now)])?
        .all()
        .await?
        .results()?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut items_map = load_deal_items_map(db, &ids).await?;

    let mut active = Vec::with_capacity(rows.len());
    for row in rows {
        let item_rows = items_map.remove(&row.id).unwrap_or_default();
        if !deal_has_orderable_capacity(&row, &item_rows) {
            continue;
        }
        let items: Vec<FlashDealItem> = item_rows
            .into_iter()
            .filter(FlashDealItemRow::is_orderable_in_deal)
            .map(FlashDealItemRow::into_model)
            .collect();
        active.push(row.into_model(items));
    }
    Ok(active)
}

pub async fn load_all_deals_for_restaurant(
    db: &D1Database,
    restaurant_id: &str,
) -> ApiResult<Vec<FlashDeal>> {
    let sql = concat!(
        "SELECT f.id, f.restaurant_id, r.name AS restaurant_name, f.title, f.title_ar, ",
        "f.description, f.discount_percent, f.scope, f.max_quantity, f.sold_quantity, ",
        "f.image_url, f.starts_at, f.ends_at, f.is_active, f.created_at, ",
        "r.image_url AS restaurant_image ",
        "FROM flash_deals f JOIN restaurants r ON r.id = f.restaurant_id ",
        "WHERE f.restaurant_id = ?1 ",
        "ORDER BY f.created_at DESC LIMIT 50"
    );
    let rows: Vec<FlashDealRow> = db
        .prepare(sql)
        .bind(&[js_str(restaurant_id)])?
        .all()
        .await?
        .results()?;
    let ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut items_map = load_deal_items_map(db, &ids).await?;

    Ok(rows
        .into_iter()
        .map(|row| {
            let item_rows = items_map.remove(&row.id).unwrap_or_default();
            let items = item_rows
                .into_iter()
                .map(FlashDealItemRow::into_model)
                .collect();
            row.into_model(items)
        })
        .collect())
}

pub async fn create_flash_deal(
    db: &D1Database,
    restaurant: &Restaurant,
    menu_by_id: &HashMap<String, MenuItem>,
    input: CreateFlashDealInput,
    enforce_vendor_limits: bool,
) -> ApiResult<FlashDeal> {
    if enforce_vendor_limits && !restaurant.is_verified {
        return Err(ApiError::forbidden(
            "يجب اعتماد المطعم من قبل الإدارة قبل إطلاق عروض سريعة",
        ));
    }

    let plan = validate_deal_plan(&input, menu_by_id)?;
    let now_ms = worker::Date::now().as_millis();
    let now = now_iso();

    let starts_at_ms = match input.starts_at.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(millis_from_iso(raw).ok_or_else(|| {
            ApiError::bad_request("INVALID_DEAL_WINDOW", "تنسيق وقت البداية غير صالح")
        })?),
        None => None,
    };
    let ends_at_ms = match input.ends_at.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(millis_from_iso(raw).ok_or_else(|| {
            ApiError::bad_request("INVALID_DEAL_WINDOW", "تنسيق وقت الانتهاء غير صالح")
        })?),
        None => None,
    };

    let (resolved_start_ms, resolved_end_ms) =
        validate_deal_window_ms(now_ms, starts_at_ms, ends_at_ms, input.duration_hours)?;
    let starts_at_iso = iso_from_millis(resolved_start_ms);
    let ends_at_iso = iso_from_millis(resolved_end_ms);

    if enforce_vendor_limits {
        // Count live or upcoming deals that have not sold out.
        let active_count: i64 = db
            .prepare(
                "SELECT COUNT(*) AS cnt FROM flash_deals \
                 WHERE restaurant_id = ?1 AND is_active = 1 AND ends_at > ?2 \
                 AND (scope <> 'all' OR max_quantity IS NULL OR sold_quantity < max_quantity)",
            )
            .bind(&[js_str(&restaurant.id), js_str(&now)])?
            .first::<i64>(Some("cnt"))
            .await?
            .unwrap_or(0);
        if active_count >= MAX_CONCURRENT_DEALS_PER_RESTAURANT {
            return Err(ApiError::conflict(
                "MAX_ACTIVE_DEALS_REACHED",
                format!(
                    "الحد الأقصى هو {MAX_CONCURRENT_DEALS_PER_RESTAURANT} عروض سريعة نشطة في نفس الوقت لكل مطعم"
                ),
                None,
            ));
        }

        let seven_days_ago = iso_from_millis(now_ms.saturating_sub(7 * MILLIS_PER_DAY));
        let weekly_count: i64 = db
            .prepare(
                "SELECT COUNT(*) AS cnt FROM flash_deals \
                 WHERE restaurant_id = ?1 AND created_at >= ?2",
            )
            .bind(&[js_str(&restaurant.id), js_str(&seven_days_ago)])?
            .first::<i64>(Some("cnt"))
            .await?
            .unwrap_or(0);
        if weekly_count >= MAX_WEEKLY_DEALS_PER_RESTAURANT {
            return Err(ApiError::conflict(
                "WEEKLY_DEAL_LIMIT_REACHED",
                format!(
                    "يمكن إطلاق {MAX_WEEKLY_DEALS_PER_RESTAURANT} عروض سريعة كحد أقصى خلال 7 أيام"
                ),
                None,
            ));
        }
    }

    let deal_id = Uuid::new_v4().to_string();
    let mut statements = Vec::with_capacity(1 + plan.items.len());
    statements.push(
        db.prepare(
            "INSERT INTO flash_deals \
             (id, restaurant_id, title, title_ar, description, discount_percent, scope, max_quantity, sold_quantity, image_url, starts_at, ends_at, is_active, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9, ?10, ?11, 1, ?12)",
        )
        .bind(&[
            js_str(&deal_id),
            js_str(&restaurant.id),
            js_str(&plan.title),
            js_opt_str(plan.title_ar.as_deref()),
            js_opt_str(plan.description.as_deref()),
            js_i64(plan.discount_percent),
            js_str(&plan.scope),
            js_opt_i64(plan.max_quantity),
            js_opt_str(plan.image_url.as_deref()),
            js_str(&starts_at_iso),
            js_str(&ends_at_iso),
            js_str(&now),
        ])?,
    );

    for item in &plan.items {
        statements.push(
            db.prepare(
                "INSERT INTO flash_deal_items (deal_id, menu_item_id, deal_price_da, max_quantity, sold_quantity) \
                 VALUES (?1, ?2, ?3, ?4, 0)",
            )
            .bind(&[
                js_str(&deal_id),
                js_str(&item.menu_item_id),
                js_i64(item.deal_price_da),
                js_opt_i64(item.max_quantity),
            ])?,
        );
    }

    db.batch(statements).await?;

    let created_items: Vec<FlashDealItem> = plan
        .items
        .into_iter()
        .map(|it| {
            let menu_item = menu_by_id.get(&it.menu_item_id);
            FlashDealItem {
                menu_item_id: it.menu_item_id,
                name: menu_item.map(|m| m.name.clone()),
                name_ar: menu_item.and_then(|m| m.name_ar.clone()),
                image_url: menu_item.and_then(|m| m.image_url.clone()),
                original_price_da: menu_item.map(|m| m.price_da),
                deal_price_da: it.deal_price_da,
                max_quantity: it.max_quantity,
                sold_quantity: 0,
                remaining_quantity: it.max_quantity,
            }
        })
        .collect();

    let resolved_image = plan
        .image_url
        .or_else(|| {
            created_items
                .iter()
                .find_map(|it| it.image_url.clone().filter(|s| !s.trim().is_empty()))
        })
        .or_else(|| restaurant.image_url.clone());

    let remaining_quantity = if plan.scope == "all" {
        plan.max_quantity
    } else if created_items.iter().any(|it| it.max_quantity.is_none()) {
        None
    } else {
        Some(
            created_items
                .iter()
                .filter_map(|it| it.remaining_quantity)
                .sum(),
        )
    };

    Ok(FlashDeal {
        id: deal_id,
        restaurant_id: restaurant.id.clone(),
        restaurant_name: Some(restaurant.name.clone()),
        title: plan.title,
        title_ar: plan.title_ar,
        description: plan.description,
        discount_percent: plan.discount_percent,
        scope: plan.scope,
        max_quantity: plan.max_quantity,
        sold_quantity: 0,
        remaining_quantity,
        items: created_items,
        image_url: resolved_image,
        starts_at: Some(starts_at_iso),
        ends_at: ends_at_iso,
        is_active: true,
        created_at: Some(now),
    })
}

// ============================================================
// Ranking & Anti-Monopoly Diversity Algorithm
// ============================================================

#[derive(Debug, Clone)]
pub struct ScoredDealMeta {
    pub deal: FlashDeal,
    pub score: f64,
    pub ends_at_ms: u64,
}

/// Computes a deterministic 0..100 score for ranking active flash deals on the home carousel:
/// - Discount strength (0..40 pts, capped at 50% so inflated fake discounts don't win)
/// - Smart time urgency (0..25 pts: peaks between 30m and 6h, decays for long deals, penalizes <30m loops)
/// - Scarcity boost (0..10 pts when a limited-quantity drop has <= 30% remaining)
/// - PRO + Rating quality (0..25 pts: +15 for JamEats Pro + up to 10 from restaurant rating)
pub fn score_flash_deal(
    discount_percent: i64,
    remaining_ms: u64,
    is_pro: bool,
    rating: f64,
    max_quantity: Option<i64>,
    remaining_quantity: Option<i64>,
) -> f64 {
    let clamped_discount = discount_percent.clamp(0, 50) as f64;
    let discount_score = (clamped_discount / 50.0) * 40.0;

    let remaining_hours = remaining_ms as f64 / MILLIS_PER_HOUR as f64;
    let urgency_score = if remaining_hours <= 0.0 {
        0.0
    } else if remaining_hours < 0.5 {
        // Penalize rapid 30-min re-creation spam while keeping genuinely ending deals visible
        12.0
    } else if remaining_hours <= 6.0 {
        25.0
    } else if remaining_hours <= 24.0 {
        25.0 - ((remaining_hours - 6.0) / 18.0) * 10.0
    } else if remaining_hours <= 72.0 {
        15.0 - ((remaining_hours - 24.0) / 48.0) * 9.0
    } else {
        6.0
    };

    let scarcity_score = match (max_quantity, remaining_quantity) {
        (Some(max), Some(rem)) if max > 0 && rem > 0 => {
            let ratio = rem as f64 / max as f64;
            if ratio <= 0.30 {
                ((0.30 - ratio) / 0.30).clamp(0.0, 1.0) * 10.0
            } else {
                0.0
            }
        }
        _ => 0.0,
    };

    let pro_score = if is_pro { 15.0 } else { 0.0 };
    let rating_score = (rating.clamp(0.0, 5.0) / 5.0) * 10.0;

    discount_score + urgency_score + scarcity_score + pro_score + rating_score
}

/// Orders scored deals so top slots showcase diverse restaurants first (round-robin waves),
/// preventing a single restaurant with 2 deals from monopolizing consecutive top slots.
pub fn rank_and_interleave_deals(mut scored: Vec<ScoredDealMeta>) -> Vec<FlashDeal> {
    scored.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.ends_at_ms.cmp(&b.ends_at_ms))
            .then_with(|| a.deal.id.cmp(&b.deal.id))
    });

    let mut per_restaurant_order: Vec<String> = Vec::new();
    let mut buckets: HashMap<String, Vec<FlashDeal>> = HashMap::new();
    for entry in scored {
        let rid = entry.deal.restaurant_id.clone();
        if !buckets.contains_key(&rid) {
            per_restaurant_order.push(rid.clone());
        }
        buckets.entry(rid).or_default().push(entry.deal);
    }

    let mut result = Vec::new();
    let mut wave = 0usize;
    loop {
        let mut pushed_any = false;
        for rid in &per_restaurant_order {
            if let Some(list) = buckets.get(rid) {
                if let Some(deal) = list.get(wave) {
                    result.push(deal.clone());
                    pushed_any = true;
                }
            }
        }
        if !pushed_any {
            break;
        }
        wave += 1;
    }
    result
}

// ============================================================
// Order Flash Deal Pricing & Quota Reservation
// ============================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DealQuotaTarget {
    Item {
        deal_id: String,
        menu_item_id: String,
    },
    AllDeal {
        deal_id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlashDealReservation {
    pub target: DealQuotaTarget,
    pub deal_id: String,
    pub quantity: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlashDiscountSummary {
    pub total_discount_da: i64,
    pub reservations: Vec<FlashDealReservation>,
}

/// Computes flash deal discounts for an order without double-discounting.
///
/// For each item, compares the regular effective price (`effective_unit_price`) against every
/// applicable active flash deal (`deal_price_da` for item deals, or rounded `%` off `price_da`
/// for all-menu deals) and picks the single lowest unit price, respecting remaining deal quotas.
pub fn compute_order_flash_discounts(
    requested_totals: &HashMap<String, i64>,
    item_order: &[String],
    menu_items: &HashMap<String, MenuItem>,
    active_deals: &[FlashDeal],
) -> FlashDiscountSummary {
    if active_deals.is_empty() || item_order.is_empty() {
        return FlashDiscountSummary {
            total_discount_da: 0,
            reservations: Vec::new(),
        };
    }

    // Track remaining quota per deal ('all') and per (deal_id, menu_item_id) ('items') during this order.
    let mut all_remaining: HashMap<String, Option<i64>> = HashMap::new();
    let mut item_remaining: HashMap<(String, String), Option<i64>> = HashMap::new();

    for deal in active_deals {
        if deal.scope == "all" {
            all_remaining.insert(
                deal.id.clone(),
                deal.max_quantity
                    .map(|max| (max - deal.sold_quantity).max(0)),
            );
        } else {
            for item in &deal.items {
                item_remaining.insert(
                    (deal.id.clone(), item.menu_item_id.clone()),
                    item.max_quantity
                        .map(|max| (max - item.sold_quantity).max(0)),
                );
            }
        }
    }

    let mut total_discount_da = 0i64;
    let mut item_reservations: HashMap<(String, String), i64> = HashMap::new();
    let mut all_reservations: HashMap<String, i64> = HashMap::new();

    for menu_item_id in item_order {
        let Some(menu_item) = menu_items.get(menu_item_id) else {
            continue;
        };
        let mut units_left = requested_totals.get(menu_item_id).copied().unwrap_or(0);
        if units_left <= 0 {
            continue;
        }
        let regular_unit = effective_unit_price(menu_item.price_da, menu_item.discount_price_da);

        // Collect all candidate deals for this menu item sorted by lowest flash unit price.
        // Tuple: (flash_unit_price, deal_id, is_item_scope)
        let mut candidates: Vec<(i64, &str, bool)> = Vec::new();
        for deal in active_deals {
            if deal.scope == "items" {
                if let Some(deal_item) = deal
                    .items
                    .iter()
                    .find(|it| it.menu_item_id == *menu_item_id)
                {
                    if deal_item.deal_price_da < regular_unit {
                        candidates.push((deal_item.deal_price_da, deal.id.as_str(), true));
                    }
                }
            } else {
                let flash_price = ((menu_item.price_da as f64)
                    * (100.0 - deal.discount_percent as f64)
                    / 100.0)
                    .round()
                    .max(1.0) as i64;
                if flash_price < regular_unit {
                    candidates.push((flash_price, deal.id.as_str(), false));
                }
            }
        }
        candidates.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(b.1)));

        for (flash_price, deal_id, is_item_scope) in candidates {
            if units_left <= 0 {
                break;
            }
            let unit_savings = regular_unit - flash_price;
            if unit_savings <= 0 {
                continue;
            }

            if is_item_scope {
                let key = (deal_id.to_string(), menu_item_id.clone());
                let available_quota = item_remaining.get(&key).copied().flatten();
                let take = match available_quota {
                    Some(rem) => units_left.min(rem),
                    None => units_left,
                };
                if take <= 0 {
                    continue;
                }
                if let Some(rem) = available_quota {
                    item_remaining.insert(key.clone(), Some(rem - take));
                }
                total_discount_da += unit_savings * take;
                *item_reservations.entry(key).or_insert(0) += take;
                units_left -= take;
            } else {
                let available_quota = all_remaining.get(deal_id).copied().flatten();
                let take = match available_quota {
                    Some(rem) => units_left.min(rem),
                    None => units_left,
                };
                if take <= 0 {
                    continue;
                }
                if let Some(rem) = available_quota {
                    all_remaining.insert(deal_id.to_string(), Some(rem - take));
                }
                total_discount_da += unit_savings * take;
                *all_reservations.entry(deal_id.to_string()).or_insert(0) += take;
                units_left -= take;
            }
        }
    }

    let mut reservations = Vec::with_capacity(item_reservations.len() + all_reservations.len());
    for ((deal_id, menu_item_id), quantity) in item_reservations {
        reservations.push(FlashDealReservation {
            target: DealQuotaTarget::Item {
                deal_id: deal_id.clone(),
                menu_item_id,
            },
            deal_id,
            quantity,
        });
    }
    for (deal_id, quantity) in all_reservations {
        reservations.push(FlashDealReservation {
            target: DealQuotaTarget::AllDeal {
                deal_id: deal_id.clone(),
            },
            deal_id,
            quantity,
        });
    }

    FlashDiscountSummary {
        total_discount_da,
        reservations,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_menu_item(id: &str, price_da: i64, discount_price_da: Option<i64>) -> MenuItem {
        MenuItem {
            id: id.to_string(),
            restaurant_id: "rest-1".to_string(),
            name: format!("Item {id}"),
            name_ar: None,
            description: None,
            description_ar: None,
            price_da,
            discount_price_da,
            image_url: None,
            category: "Main".to_string(),
            available: true,
            stock_quantity: 20,
            preparation_time_min: 10,
            created_at: None,
            updated_at: None,
        }
    }

    fn sample_deal(id: &str, restaurant_id: &str, scope: &str, discount_percent: i64) -> FlashDeal {
        FlashDeal {
            id: id.to_string(),
            restaurant_id: restaurant_id.to_string(),
            restaurant_name: Some(format!("Rest {restaurant_id}")),
            title: format!("Deal {id}"),
            title_ar: None,
            description: None,
            discount_percent,
            scope: scope.to_string(),
            max_quantity: None,
            sold_quantity: 0,
            remaining_quantity: None,
            items: Vec::new(),
            image_url: None,
            starts_at: None,
            ends_at: "2026-12-20T00:00:00.000Z".to_string(),
            is_active: true,
            created_at: None,
        }
    }

    #[test]
    fn score_flash_deal_rewards_peak_urgency_scarcity_and_pro_while_capping_discount() {
        // 50% and 70% get identical discount score (capped at 50%)
        let s50 = score_flash_deal(50, 3 * MILLIS_PER_HOUR, false, 4.0, None, None);
        let s70 = score_flash_deal(70, 3 * MILLIS_PER_HOUR, false, 4.0, None, None);
        assert!((s50 - s70).abs() < 1e-6);

        // Peak urgency (3h) beats <30m spam loop and >24h long deal
        let peak = score_flash_deal(30, 3 * MILLIS_PER_HOUR, false, 4.0, None, None);
        let tiny = score_flash_deal(30, MILLIS_PER_HOUR / 4, false, 4.0, None, None);
        let long = score_flash_deal(30, 48 * MILLIS_PER_HOUR, false, 4.0, None, None);
        assert!(peak > tiny);
        assert!(peak > long);

        // PRO and low remaining stock both boost ranking
        let pro = score_flash_deal(30, 3 * MILLIS_PER_HOUR, true, 4.0, None, None);
        assert!(pro > peak);

        let scarce = score_flash_deal(30, 3 * MILLIS_PER_HOUR, false, 4.0, Some(20), Some(2));
        assert!(scarce > peak);
    }

    #[test]
    fn rank_and_interleave_prevents_restaurant_monopoly() {
        let scored = vec![
            ScoredDealMeta {
                deal: sample_deal("d1", "r1", "all", 40),
                score: 95.0,
                ends_at_ms: 1000,
            },
            ScoredDealMeta {
                deal: sample_deal("d2", "r1", "all", 35),
                score: 90.0,
                ends_at_ms: 2000,
            },
            ScoredDealMeta {
                deal: sample_deal("d3", "r2", "all", 30),
                score: 80.0,
                ends_at_ms: 1500,
            },
        ];
        let ranked = rank_and_interleave_deals(scored);
        let ids: Vec<&str> = ranked.iter().map(|d| d.id.as_str()).collect();
        // Wave 1: r1's best (d1), then r2's best (d3); Wave 2: r1's second (d2)
        assert_eq!(ids, vec!["d1", "d3", "d2"]);
    }

    #[test]
    fn compute_order_flash_discounts_avoids_double_discount_and_respects_quota() {
        let mut menu = HashMap::new();
        // Base 1000 DA, already discounted to 800 DA on the menu
        menu.insert("m1".to_string(), sample_menu_item("m1", 1000, Some(800)));
        // Base 500 DA, no regular discount
        menu.insert("m2".to_string(), sample_menu_item("m2", 500, None));

        // Item deal: m1 at 700 DA (max 2 remaining), m2 at 400 DA (unlimited)
        let mut deal = sample_deal("deal-1", "rest-1", "items", 30);
        deal.items = vec![
            FlashDealItem {
                menu_item_id: "m1".to_string(),
                name: None,
                name_ar: None,
                image_url: None,
                original_price_da: Some(1000),
                deal_price_da: 700,
                max_quantity: Some(10),
                sold_quantity: 8, // 2 remaining
                remaining_quantity: Some(2),
            },
            FlashDealItem {
                menu_item_id: "m2".to_string(),
                name: None,
                name_ar: None,
                image_url: None,
                original_price_da: Some(500),
                deal_price_da: 400,
                max_quantity: None,
                sold_quantity: 5,
                remaining_quantity: None,
            },
        ];

        let mut req = HashMap::new();
        req.insert("m1".to_string(), 3); // 2 get deal price (800 -> 700 = 100 savings each), 1 stays regular 800
        req.insert("m2".to_string(), 2); // both get 500 -> 400 = 100 savings each
        let order = vec!["m1".to_string(), "m2".to_string()];

        let summary = compute_order_flash_discounts(&req, &order, &menu, &[deal]);
        // Savings: m1 => 2 * (800 - 700) = 200; m2 => 2 * (500 - 400) = 200; total = 400
        assert_eq!(summary.total_discount_da, 400);
        assert_eq!(summary.reservations.len(), 2);
    }

    #[test]
    fn validate_deal_plan_enforces_custom_item_prices_and_bounds() {
        let mut menu = HashMap::new();
        menu.insert("m1".to_string(), sample_menu_item("m1", 1000, None));

        let valid = CreateFlashDealInput {
            title: "عرض المساء".to_string(),
            title_ar: None,
            description: None,
            scope: Some("items".to_string()),
            discount_percent: None,
            max_quantity: None,
            items: vec![CreateFlashDealItemInput {
                menu_item_id: "m1".to_string(),
                deal_price_da: 750,
                max_quantity: Some(15),
            }],
            image_url: None,
            duration_hours: Some(6),
            starts_at: None,
            ends_at: None,
        };
        let plan = validate_deal_plan(&valid, &menu).unwrap();
        assert_eq!(plan.scope, "items");
        assert_eq!(plan.discount_percent, 25);
        assert_eq!(plan.items.len(), 1);
        assert_eq!(plan.items[0].max_quantity, Some(15));

        // Reject tiny 2% fake discount
        let too_small = CreateFlashDealInput {
            items: vec![CreateFlashDealItemInput {
                menu_item_id: "m1".to_string(),
                deal_price_da: 980,
                max_quantity: None,
            }],
            ..valid
        };
        assert_eq!(
            validate_deal_plan(&too_small, &menu).unwrap_err().code,
            "INVALID_DEAL_PRICE"
        );
    }

    #[test]
    fn validate_deal_window_enforces_1h_to_72h_bounds() {
        let now = 1_800_000_000_000u64;
        assert!(validate_deal_window_ms(now, None, None, Some(1)).is_ok());
        assert!(validate_deal_window_ms(now, None, None, Some(72)).is_ok());
        assert_eq!(
            validate_deal_window_ms(now, None, None, Some(0))
                .unwrap_err()
                .code,
            "INVALID_DEAL_DURATION"
        );
        assert_eq!(
            validate_deal_window_ms(now, None, None, Some(73))
                .unwrap_err()
                .code,
            "INVALID_DEAL_DURATION"
        );
    }
}
