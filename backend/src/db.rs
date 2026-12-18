use crate::error::{ApiError, ApiResult};
use crate::models::OrderEvent;
use wasm_bindgen::JsValue;
use worker::{D1Database, Env, Method, Request, RequestInit};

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

/// Converts a Rust boolean into SQLite's INTEGER boolean representation.
pub fn bool_to_i64(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}

pub fn get_db(env: &Env) -> ApiResult<D1Database> {
    env.d1("DB")
        .map_err(|e| ApiError::internal(format!("D1 binding error: {e}")))
}

pub fn now_iso() -> String {
    let millis = worker::Date::now().as_millis() as f64;
    let date = worker::js_sys::Date::new(&worker::wasm_bindgen::JsValue::from_f64(millis));
    date.to_iso_string()
        .as_string()
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

pub fn now_unix_secs() -> i64 {
    (worker::Date::now().as_millis() / 1000) as i64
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
