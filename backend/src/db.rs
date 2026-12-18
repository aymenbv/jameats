use crate::error::{ApiError, ApiResult};
use crate::models::OrderEvent;
use wasm_bindgen::JsValue;
use worker::{D1Database, Env, Headers, Method, Request, RequestInit, Response, Url};

/// Builds a JS string value for binding to a D1 prepared statement.
pub fn js_str(value: &str) -> JsValue {
    JsValue::from_str(value)
}

/// Builds a nullable JS string value (`NULL` when absent).
pub fn js_opt_str(value: Option<&str>) -> JsValue {
    match value {
        Some(v) => JsValue::from_str(v),
        None => JsValue::NULL,
    }
}

/// Builds a JS numeric value from a signed 64-bit integer.
pub fn js_i64(value: i64) -> JsValue {
    JsValue::from_f64(value as f64)
}

/// Builds a nullable JS numeric value (`NULL` when absent).
pub fn js_opt_i64(value: Option<i64>) -> JsValue {
    match value {
        Some(v) => JsValue::from_f64(v as f64),
        None => JsValue::NULL,
    }
}

/// Builds a JS numeric value from a floating point number.
pub fn js_f64(value: f64) -> JsValue {
    JsValue::from_f64(value)
}

/// Builds a nullable JS numeric value (`NULL` when absent).
pub fn js_opt_f64(value: Option<f64>) -> JsValue {
    match value {
        Some(v) => JsValue::from_f64(v),
        None => JsValue::NULL,
    }
}

/// Builds a nullable SQLite boolean value (`1`/`0` or `NULL` when absent).
pub fn js_opt_bool_i64(value: Option<bool>) -> JsValue {
    match value {
        Some(b) => js_i64(bool_to_i64(b)),
        None => JsValue::NULL,
    }
}

/// Converts a Rust boolean into SQLite's INTEGER boolean representation.
pub fn bool_to_i64(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}

/// Returns the first query parameter matching `key` from a parsed `Url`.
pub fn url_query_param(url: &Url, key: &str) -> Option<String> {
    url.query_pairs()
        .find(|(k, _)| k.as_ref() == key)
        .map(|(_, v)| v.into_owned())
}

/// Returns the first query parameter matching `key` from a `Request`.
pub fn query_param(req: &Request, key: &str) -> Option<String> {
    let url = req.url().ok()?;
    url_query_param(&url, key)
}

/// Returns true when the request includes `Upgrade: websocket`.
pub fn is_websocket_upgrade(req: &Request) -> bool {
    req.headers()
        .get("Upgrade")
        .ok()
        .flatten()
        .map(|value| value.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

pub const MILLIS_PER_DAY: u64 = 86_400_000;

/// Converts a 30-day billing month count to milliseconds.
pub fn months_to_millis(months: i64) -> u64 {
    if months <= 0 {
        0
    } else {
        (months as u64) * 30 * MILLIS_PER_DAY
    }
}

/// Formats a millisecond Unix timestamp (as `f64`) as an ISO-8601 UTC string.
pub fn iso_from_millis_f64(millis: f64) -> String {
    let date = worker::js_sys::Date::new(&JsValue::from_f64(millis));
    date.to_iso_string()
        .as_string()
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

/// Formats a millisecond Unix timestamp (as `u64`) as an ISO-8601 UTC string.
pub fn iso_from_millis(ms: u64) -> String {
    iso_from_millis_f64(ms as f64)
}

/// Formats a base millisecond timestamp plus `secs` seconds as an ISO-8601 UTC string.
pub fn iso_plus_secs(base_millis: f64, secs: i64) -> String {
    iso_from_millis_f64(base_millis + (secs as f64) * 1000.0)
}

/// Parses an ISO-8601 string into positive milliseconds since Unix epoch.
pub fn millis_from_iso(iso: &str) -> Option<u64> {
    let date = worker::js_sys::Date::new(&JsValue::from_str(iso));
    let millis = date.get_time();
    if millis.is_finite() && millis > 0.0 {
        Some(millis as u64)
    } else {
        None
    }
}

pub fn get_db(env: &Env) -> ApiResult<D1Database> {
    env.d1("DB")
        .map_err(|e| ApiError::internal(format!("D1 binding error: {e}")))
}

pub fn now_iso() -> String {
    iso_from_millis_f64(worker::Date::now().as_millis() as f64)
}

pub fn now_unix_secs() -> i64 {
    (worker::Date::now().as_millis() / 1000) as i64
}

/// Returns the effective unit price after applying a discount only when it is a
/// strictly positive value below the base price.
pub fn effective_unit_price(price_da: i64, discount_price_da: Option<i64>) -> i64 {
    match discount_price_da {
        Some(discount) if discount > 0 && discount < price_da => discount,
        _ => price_da,
    }
}

/// Returns whether panic mode is currently suppressing orders for a restaurant.
pub fn is_panic_active(panic_mode: bool, panic_until: Option<&str>, now_iso_str: &str) -> bool {
    panic_mode && panic_until.map(|until| until > now_iso_str).unwrap_or(true)
}

/// Returns whether a restaurant can accept new orders right now.
pub fn is_restaurant_orderable(
    is_active: bool,
    is_verified: bool,
    is_open: bool,
    panic_mode: bool,
    panic_until: Option<&str>,
    now_iso_str: &str,
) -> bool {
    is_active && is_verified && is_open && !is_panic_active(panic_mode, panic_until, now_iso_str)
}

const MILLIS_PER_DAY_I64: i64 = 86_400_000;
/// Africa/Algiers stays on UTC+1 year-round (no daylight saving time).
const ALGIERS_UTC_OFFSET_MILLIS: i64 = 3_600_000;

fn civil_from_days(days_since_epoch: i64) -> (i64, i64, i64) {
    let z = days_since_epoch + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    (year + if month <= 2 { 1 } else { 0 }, month, day)
}

fn format_utc_millis_iso(millis: i64) -> String {
    let days = millis.div_euclid(MILLIS_PER_DAY_I64);
    let millis_of_day = millis.rem_euclid(MILLIS_PER_DAY_I64);
    let (year, month, day) = civil_from_days(days);
    let hours = millis_of_day / 3_600_000;
    let minutes = (millis_of_day % 3_600_000) / 60_000;
    let seconds = (millis_of_day % 60_000) / 1_000;
    let ms = millis_of_day % 1_000;
    format!("{year:04}-{month:02}-{day:02}T{hours:02}:{minutes:02}:{seconds:02}.{ms:03}Z")
}

/// Pure helper returning the UTC ISO bounds of the `Africa/Algiers` (UTC+1)
/// calendar day containing `now_millis`.
pub fn algiers_day_utc_window(now_millis: u64) -> (String, String) {
    let local_millis = now_millis as i64 + ALGIERS_UTC_OFFSET_MILLIS;
    let local_day_start = local_millis.div_euclid(MILLIS_PER_DAY_I64) * MILLIS_PER_DAY_I64;
    let utc_start = local_day_start - ALGIERS_UTC_OFFSET_MILLIS;
    let utc_end = utc_start + MILLIS_PER_DAY_I64;
    (
        format_utc_millis_iso(utc_start),
        format_utc_millis_iso(utc_end),
    )
}

/// Returns the `[start, end)` UTC ISO window for today's `Africa/Algiers` calendar day.
pub fn today_algiers_utc_window() -> (String, String) {
    algiers_day_utc_window(worker::Date::now().as_millis())
}

/// Normalizes Arabic text for accent/hamza/taa-marbuta insensitive search.
pub fn normalize_arabic(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\u{0610}'..='\u{061A}'
            | '\u{064B}'..='\u{065F}'
            | '\u{0670}'
            | '\u{06D6}'..='\u{06DC}'
            | '\u{06DF}'..='\u{06E4}'
            | '\u{06E7}'
            | '\u{06E8}'
            | '\u{06EA}'..='\u{06ED}' => {}
            'أ' | 'إ' | 'آ' | 'ٱ' => out.push('ا'),
            'ة' => out.push('ه'),
            'ى' => out.push('ي'),
            _ => {
                for lower in ch.to_lowercase() {
                    out.push(lower);
                }
            }
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Pushes a real-time OrderEvent to the restaurant's Durable Object `OrderHub`.
pub async fn broadcast_order_event(env: &Env, event: &OrderEvent) {
    let Ok(ns) = env.durable_object("ORDER_HUB") else {
        return;
    };
    let Ok(stub) = ns.get_by_name(&event.restaurant_id) else {
        return;
    };
    let Ok(body) = serde_json::to_string(event) else {
        return;
    };
    let mut init = RequestInit::new();
    init.with_method(Method::Post);
    init.with_body(Some(worker::wasm_bindgen::JsValue::from_str(&body)));
    if let Ok(req) = Request::new_with_init("https://order-hub/broadcast", &init) {
        let _ = stub.fetch_with_request(req).await;
    }
}

/// Validates a WebSocket upgrade request and forwards it to the `OrderHub` Durable Object.
pub async fn forward_order_hub_ws(
    req: &Request,
    env: &Env,
    restaurant_id: &str,
    channel: &str,
    order_id: Option<&str>,
) -> ApiResult<Response> {
    if !is_websocket_upgrade(req) {
        return Err(ApiError::bad_request(
            "UPGRADE_REQUIRED",
            "Expected Upgrade: websocket header",
        ));
    }

    let namespace = env
        .durable_object("ORDER_HUB")
        .map_err(|e| ApiError::internal(format!("ORDER_HUB binding error: {e}")))?;
    let stub = namespace
        .get_by_name(restaurant_id)
        .map_err(|e| ApiError::internal(format!("OrderHub stub error: {e}")))?;

    let mut url = Url::parse("https://order-hub/ws")
        .map_err(|e| ApiError::internal(format!("OrderHub URL error: {e}")))?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("channel", channel);
        if let Some(id) = order_id {
            pairs.append_pair("order_id", id);
        }
    }

    let headers = Headers::new();
    for (name, value) in req.headers() {
        if name.eq_ignore_ascii_case("host") || name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        let _ = headers.set(&name, &value);
    }
    headers.set("Upgrade", "websocket")?;
    headers.set("Connection", "Upgrade")?;

    let mut init = RequestInit::new();
    init.with_method(Method::Get);
    init.with_headers(headers);
    let forward = Request::new_with_init(url.as_str(), &init)?;
    let response = stub.fetch_with_request(forward).await?;
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn db_helpers_months_and_bool_conversion() {
        assert_eq!(months_to_millis(-2), 0);
        assert_eq!(months_to_millis(0), 0);
        assert_eq!(months_to_millis(2), 2 * 30 * MILLIS_PER_DAY);
        assert_eq!(bool_to_i64(true), 1);
        assert_eq!(bool_to_i64(false), 0);
    }

    #[test]
    fn effective_unit_price_applies_only_strictly_positive_smaller_discounts() {
        assert_eq!(effective_unit_price(800, None), 800);
        assert_eq!(effective_unit_price(800, Some(650)), 650);
        assert_eq!(effective_unit_price(800, Some(0)), 800);
        assert_eq!(effective_unit_price(800, Some(-50)), 800);
        assert_eq!(effective_unit_price(800, Some(800)), 800);
        assert_eq!(effective_unit_price(800, Some(900)), 800);
        assert_eq!(effective_unit_price(0, Some(0)), 0);
    }

    #[test]
    fn panic_mode_activation_honors_expiry_boundary() {
        let now = "2026-12-18T12:00:00.000Z";
        assert!(!is_panic_active(false, None, now));
        assert!(!is_panic_active(
            false,
            Some("2026-12-19T00:00:00.000Z"),
            now
        ));
        assert!(is_panic_active(true, None, now));
        assert!(is_panic_active(
            true,
            Some("2026-12-19T00:00:00.000Z"),
            now
        ));
        assert!(!is_panic_active(true, Some(now), now));
        assert!(!is_panic_active(
            true,
            Some("2026-12-17T00:00:00.000Z"),
            now
        ));
    }

    #[test]
    fn restaurant_orderable_requires_flags_open_and_no_active_panic() {
        let now = "2026-12-18T12:00:00.000Z";
        let future = Some("2026-12-18T13:00:00.000Z");
        let past = Some("2026-12-18T11:00:00.000Z");
        assert!(is_restaurant_orderable(true, true, true, false, None, now));
        assert!(is_restaurant_orderable(true, true, true, true, past, now));
        assert!(!is_restaurant_orderable(true, true, true, true, None, now));
        assert!(!is_restaurant_orderable(
            true, true, true, true, future, now
        ));
        assert!(!is_restaurant_orderable(false, true, true, false, None, now));
        assert!(!is_restaurant_orderable(true, false, true, false, None, now));
        assert!(!is_restaurant_orderable(true, true, false, false, None, now));
    }

    #[test]
    fn algiers_day_window_uses_utc_plus_one_calendar_day() {
        // 2026-12-18T10:30:00.000Z is 11:30 in Africa/Algiers (UTC+1).
        let (start, end) = algiers_day_utc_window(1_797_589_800_000);
        assert_eq!(start, "2026-12-17T23:00:00.000Z");
        assert_eq!(end, "2026-12-18T23:00:00.000Z");

        // 22:59:59.999Z is still 23:59:59.999 on Dec 18 in Algiers.
        let (start, end) = algiers_day_utc_window(1_797_634_799_999);
        assert_eq!(start, "2026-12-17T23:00:00.000Z");
        assert_eq!(end, "2026-12-18T23:00:00.000Z");

        // 23:00:00.000Z crosses midnight into Dec 19 in Algiers (UTC+1).
        let (start, end) = algiers_day_utc_window(1_797_634_800_000);
        assert_eq!(start, "2026-12-18T23:00:00.000Z");
        assert_eq!(end, "2026-12-19T23:00:00.000Z");

        // Year boundary.
        let (start, end) = algiers_day_utc_window(1_798_759_800_000);
        assert_eq!(start, "2026-12-31T23:00:00.000Z");
        assert_eq!(end, "2027-01-01T23:00:00.000Z");

        // Leap-day boundary.
        let (start, end) = algiers_day_utc_window(1_709_163_000_000);
        assert_eq!(start, "2024-02-28T23:00:00.000Z");
        assert_eq!(end, "2024-02-29T23:00:00.000Z");
    }
}
