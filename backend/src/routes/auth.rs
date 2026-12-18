use crate::auth::{
    constant_time_eq, generate_otp, hash_otp, hmac_otp_hash, issue_token, issue_ws_ticket,
    jwt_secret, normalize_dz_phone, read_env_text, require_auth, sign_oauth_state,
    verify_oauth_state, WS_TICKET_TTL_SECS,
};
use crate::db::{get_db, js_i64, js_opt_str, js_str, now_iso, now_unix_secs, query_param as query_value};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::{User, UserRole};
use crate::routes::helpers::parse_json;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;
use worker::{Cors, D1Database, Env, Fetch, Headers, Method, Request, RequestInit, Response, RouteContext};

const OTP_TTL_SECS: i64 = 300;
const OTP_MAX_ATTEMPTS: i64 = 5;
const OTP_COOLDOWN_SECS: i64 = 30;
const MAX_NAME_CHARS: usize = 80;

const USER_COLUMNS: &str = "id, phone, email, google_sub, name, role, avatar_url, loyalty_points, order_count, preferences, referral_code, referred_by, created_at, updated_at";

#[derive(Debug, Deserialize)]
struct SendOtpInput {
    phone: String,
    #[serde(default)]
    role: Option<String>,
}

#[derive(Debug, Deserialize)]
struct VerifyOtpInput {
    phone: String,
    code: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    role: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UpdateMeInput {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    phone: Option<String>,
    #[serde(default)]
    preferences: Option<serde_json::Value>,
}

#[derive(Debug, Serialize)]
struct AuthProvidersResponse {
    phone_otp: bool,
    dev_otp_enabled: bool,
    google: bool,
}

#[derive(Debug, Serialize)]
struct SendOtpResponse {
    sent: bool,
    expires_in_sec: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    dev_otp: Option<String>,
}

#[derive(Debug, Serialize)]
struct VerifyOtpResponse {
    token: String,
    user: User,
}

#[derive(Debug, Serialize)]
struct UserEnvelope {
    user: User,
}

#[derive(Debug, Serialize)]
struct WsTicketResponse {
    ticket: String,
    expires_in_sec: i64,
}

#[derive(Debug, Deserialize)]
struct OtpRow {
    code_hash: String,
    role: String,
    attempts: i64,
    expires_at: i64,
}

#[derive(Debug, Deserialize)]
struct OtpRateRow {
    expires_at: i64,
}

#[derive(Debug, Deserialize)]
struct UserRow {
    id: String,
    phone: Option<String>,
    email: Option<String>,
    google_sub: Option<String>,
    name: String,
    role: String,
    avatar_url: Option<String>,
    loyalty_points: Option<i64>,
    order_count: Option<i64>,
    preferences: Option<String>,
    referral_code: Option<String>,
    referred_by: Option<String>,
    created_at: String,
    updated_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleTokenResponse {
    access_token: String,
}

#[derive(Debug, Deserialize)]
struct GoogleErrorBody {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleUserInfo {
    sub: String,
    email: Option<String>,
    email_verified: Option<bool>,
    name: Option<String>,
    picture: Option<String>,
}

fn parse_requested_role(role: Option<&str>) -> ApiResult<UserRole> {
    match role.map(str::trim).filter(|s| !s.is_empty()) {
        None | Some("customer") => Ok(UserRole::Customer),
        Some("vendor") => Ok(UserRole::Vendor),
        Some("admin") => Err(ApiError::bad_request(
            "INVALID_ROLE",
            "لا يمكن التسجيل بدور المدير",
        )),
        Some(_) => Err(ApiError::bad_request(
            "INVALID_ROLE",
            "الدور يجب أن يكون customer أو vendor",
        )),
    }
}

fn allow_dev_otp(env: &Env) -> bool {
    read_env_text(env, "ENVIRONMENT").as_deref() == Some("development")
        && read_env_text(env, "ALLOW_DEV_OTP").as_deref() == Some("true")
}

fn is_admin_email(env: &Env, email: &str) -> bool {
    let normalized = email.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return false;
    }
    read_env_text(env, "ADMIN_EMAILS")
        .map(|raw| {
            raw.split(',')
                .map(|entry| entry.trim().to_ascii_lowercase())
                .any(|entry| !entry.is_empty() && entry == normalized)
        })
        .unwrap_or(false)
}

async fn send_sms_otp(env: &Env, phone: &str, code: &str) -> ApiResult<()> {
    let Some(webhook_url) = read_env_text(env, "SMS_WEBHOOK_URL") else {
        return Err(ApiError::service_unavailable(
            "OTP_PROVIDER_UNCONFIGURED",
            "خدمة رسائل التحقق غير مفعّلة حالياً؛ يرجى تسجيل الدخول عبر Google.",
        ));
    };

    let payload = json!({
        "phone": phone,
        "code": code,
        "message": format!("رمز التحقق الخاص بك في JamEats هو {code}. صالح لمدة 5 دقائق."),
    });
    let headers = Headers::new();
    headers.set("Content-Type", "application/json")?;
    headers.set("Accept", "application/json")?;
    headers.set("User-Agent", "JamEats-Worker/1.0")?;
    if let Some(token) = read_env_text(env, "SMS_WEBHOOK_TOKEN") {
        headers.set("Authorization", &format!("Bearer {token}"))?;
    }
    let mut init = RequestInit::new();
    init.with_method(Method::Post);
    init.with_headers(headers);
    init.with_body(Some(worker::wasm_bindgen::JsValue::from_str(
        &payload.to_string(),
    )));

    let request = Request::new_with_init(webhook_url.as_str(), &init).map_err(|e| {
        worker::console_error!("[otp] invalid SMS_WEBHOOK_URL: {}", e);
        ApiError::service_unavailable(
            "OTP_DELIVERY_FAILED",
            "تعذر إرسال رمز التحقق حالياً؛ يرجى المحاولة مجدداً.",
        )
    })?;
    let mut response = Fetch::Request(request).send().await.map_err(|e| {
        worker::console_error!("[otp] SMS webhook request failed: {}", e);
        ApiError::service_unavailable(
            "OTP_DELIVERY_FAILED",
            "تعذر إرسال رمز التحقق حالياً؛ يرجى المحاولة مجدداً.",
        )
    })?;
    let status = response.status_code();
    if status >= 400 {
        let detail = response.text().await.unwrap_or_default();
        worker::console_error!(
            "[otp] SMS webhook failed status={} body={}",
            status,
            detail.chars().take(500).collect::<String>()
        );
        return Err(ApiError::service_unavailable(
            "OTP_DELIVERY_FAILED",
            "تعذر إرسال رمز التحقق حالياً؛ يرجى المحاولة مجدداً.",
        ));
    }
    Ok(())
}

fn row_to_user(row: UserRow) -> ApiResult<User> {
    let role = UserRole::from_str(&row.role)
        .ok_or_else(|| ApiError::internal("Invalid user role stored in database"))?;
    let preferences = row
        .preferences
        .as_deref()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
        .unwrap_or_else(|| json!({}));

    Ok(User {
        id: row.id,
        phone: row.phone,
        email: row.email,
        google_sub: row.google_sub,
        name: row.name,
        role,
        avatar_url: row.avatar_url,
        loyalty_points: Some(row.loyalty_points.unwrap_or(0)),
        order_count: Some(row.order_count.unwrap_or(0)),
        preferences: Some(preferences),
        referral_code: row.referral_code,
        referred_by: row.referred_by,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

async fn load_user_by_phone(db: &D1Database, phone: &str) -> ApiResult<Option<UserRow>> {
    let sql = format!("SELECT {USER_COLUMNS} FROM users WHERE phone = ? LIMIT 1");
    db.prepare(sql)
        .bind(&[js_str(phone)])?
        .first::<UserRow>(None)
        .await
        .map_err(Into::into)
}

async fn load_user_by_google_sub(db: &D1Database, sub: &str) -> ApiResult<Option<UserRow>> {
    let sql = format!("SELECT {USER_COLUMNS} FROM users WHERE google_sub = ? LIMIT 1");
    db.prepare(sql)
        .bind(&[js_str(sub)])?
        .first::<UserRow>(None)
        .await
        .map_err(Into::into)
}

async fn load_user_by_email(db: &D1Database, email: &str) -> ApiResult<Option<UserRow>> {
    let sql = format!("SELECT {USER_COLUMNS} FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1");
    db.prepare(sql)
        .bind(&[js_str(email)])?
        .first::<UserRow>(None)
        .await
        .map_err(Into::into)
}

async fn load_user_by_id(db: &D1Database, id: &str) -> ApiResult<Option<UserRow>> {
    let sql = format!("SELECT {USER_COLUMNS} FROM users WHERE id = ? LIMIT 1");
    db.prepare(sql)
        .bind(&[js_str(id)])?
        .first::<UserRow>(None)
        .await
        .map_err(Into::into)
}

async fn send_otp_impl(req: &mut Request, env: &Env) -> ApiResult<SendOtpResponse> {
    let input: SendOtpInput = parse_json(req).await?;
    let phone = normalize_dz_phone(&input.phone)
        .ok_or_else(|| ApiError::bad_request("INVALID_PHONE", "رقم الهاتف غير صالح"))?;
    let role = parse_requested_role(input.role.as_deref())?;

    let sms_webhook_configured = read_env_text(env, "SMS_WEBHOOK_URL").is_some();
    let dev_otp_enabled = allow_dev_otp(env);
    if !sms_webhook_configured && !dev_otp_enabled {
        return Err(ApiError::service_unavailable(
            "OTP_PROVIDER_UNCONFIGURED",
            "خدمة رسائل التحقق غير مفعّلة حالياً؛ يرجى تسجيل الدخول عبر Google.",
        ));
    }

    let db = get_db(env)?;
    let now = now_unix_secs();
    let expires_at = now + OTP_TTL_SECS;

    // Rate limit: allow one code per phone per cooldown window.
    if let Some(existing) = db
        .prepare("SELECT expires_at FROM otp_codes WHERE phone = ?")
        .bind(&[js_str(&phone)])?
        .first::<OtpRateRow>(None)
        .await?
    {
        let cooldown_until = existing.expires_at - OTP_TTL_SECS + OTP_COOLDOWN_SECS;
        if now < cooldown_until {
            return Err(ApiError::conflict(
                "OTP_RATE_LIMITED",
                "يرجى الانتظار قبل طلب رمز تحقق جديد",
                Some(json!({ "retry_after_sec": cooldown_until - now })),
            ));
        }
    }

    let code = generate_otp()?;
    let secret = jwt_secret(env)?;
    let code_hash = hmac_otp_hash(&code, &secret)?;
    let created_at = now_iso();

    db.prepare(
        "INSERT INTO otp_codes (phone, code_hash, role, attempts, expires_at, created_at) \
         VALUES (?, ?, ?, 0, ?, ?) \
         ON CONFLICT(phone) DO UPDATE SET \
           code_hash = excluded.code_hash, \
           role = excluded.role, \
           attempts = 0, \
           expires_at = excluded.expires_at, \
           created_at = excluded.created_at",
    )
    .bind(&[
        js_str(&phone),
        js_str(&code_hash),
        js_str(role.as_str()),
        js_i64(expires_at),
        js_str(&created_at),
    ])?
    .run()
    .await?;

    if sms_webhook_configured {
        if let Err(err) = send_sms_otp(env, &phone, &code).await {
            // Roll back so a failed delivery does not impose the resend cooldown.
            if let Ok(stmt) = db
                .prepare("DELETE FROM otp_codes WHERE phone = ? AND code_hash = ?")
                .bind(&[js_str(&phone), js_str(&code_hash)])
            {
                let _ = stmt.run().await;
            }
            return Err(err);
        }
    }

    let dev_otp = if dev_otp_enabled { Some(code) } else { None };

    Ok(SendOtpResponse {
        sent: true,
        expires_in_sec: OTP_TTL_SECS,
        dev_otp,
    })
}

async fn verify_otp_impl(req: &mut Request, env: &Env) -> ApiResult<VerifyOtpResponse> {
    let input: VerifyOtpInput = parse_json(req).await?;
    let phone = normalize_dz_phone(&input.phone)
        .ok_or_else(|| ApiError::bad_request("INVALID_PHONE", "رقم الهاتف غير صالح"))?;
    let code = input.code.trim();
    if code.is_empty() {
        return Err(ApiError::bad_request("INVALID_OTP", "رمز التحقق مطلوب"));
    }

    let db = get_db(env)?;
    let now = now_unix_secs();

    let otp = db
        .prepare("SELECT code_hash, role, attempts, expires_at FROM otp_codes WHERE phone = ?")
        .bind(&[js_str(&phone)])?
        .first::<OtpRow>(None)
        .await?
        .ok_or_else(|| {
            ApiError::bad_request("OTP_NOT_FOUND", "لم يتم إرسال رمز تحقق لهذا الرقم")
        })?;

    if otp.attempts >= OTP_MAX_ATTEMPTS {
        return Err(ApiError::conflict(
            "OTP_MAX_ATTEMPTS",
            "تم تجاوز الحد الأقصى لمحاولات التحقق، يرجى طلب رمز جديد",
            None,
        ));
    }

    if otp.expires_at <= now {
        db.prepare("DELETE FROM otp_codes WHERE phone = ?")
            .bind(&[js_str(&phone)])?
            .run()
            .await?;
        return Err(ApiError::bad_request(
            "OTP_EXPIRED",
            "انتهت صلاحية رمز التحقق، يرجى طلب رمز جديد",
        ));
    }

    // Atomically reserve one attempt before checking the code hash.
    let attempt_result = db
        .prepare("UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ?1 AND attempts < ?2")
        .bind(&[js_str(&phone), js_i64(OTP_MAX_ATTEMPTS)])?
        .run()
        .await?;
    let changes = attempt_result
        .meta()
        .map_err(|e| ApiError::internal(format!("Failed to read OTP attempt metadata: {e}")))?
        .and_then(|meta| meta.changes);
    if changes != Some(1) {
        return Err(ApiError::conflict(
            "OTP_MAX_ATTEMPTS",
            "تم تجاوز الحد الأقصى لمحاولات التحقق، يرجى طلب رمز جديد",
            None,
        ));
    }

    let secret = jwt_secret(env)?;
    let expected_hash = hmac_otp_hash(code, &secret)?;
    let legacy_hash = hash_otp(code);
    let hash_matches = constant_time_eq(expected_hash.as_bytes(), otp.code_hash.as_bytes())
        || constant_time_eq(legacy_hash.as_bytes(), otp.code_hash.as_bytes());
    if !hash_matches {
        let attempts = otp.attempts + 1;
        if attempts >= OTP_MAX_ATTEMPTS {
            return Err(ApiError::conflict(
                "OTP_MAX_ATTEMPTS",
                "تم تجاوز الحد الأقصى لمحاولات التحقق، يرجى طلب رمز جديد",
                None,
            ));
        }
        return Err(ApiError::bad_request(
            "INVALID_OTP",
            format!(
                "رمز التحقق غير صحيح. المحاولات المتبقية: {}",
                (OTP_MAX_ATTEMPTS - attempts).max(0)
            ),
        ));
    }

    // Returning users keep their stored role. Only brand-new users select a signup role,
    // which is restricted to customer/vendor (never admin).
    let user = match load_user_by_phone(&db, &phone).await? {
        Some(existing) => row_to_user(existing)?,
        None => {
            let signup_role = match input.role.as_deref() {
                Some(raw) => parse_requested_role(Some(raw))?,
                None => parse_requested_role(Some(otp.role.as_str()))?,
            };
            let display_name = match input
                .name
                .as_deref()
                .map(str::trim)
                .filter(|n| !n.is_empty())
            {
                Some(name) => {
                    if name.chars().count() > MAX_NAME_CHARS {
                        return Err(ApiError::bad_request(
                            "INVALID_NAME",
                            "الاسم يتجاوز الحد الأقصى المسموح",
                        ));
                    }
                    name.to_string()
                }
                None => "مستخدم JamEats".to_string(),
            };

            let user_id = Uuid::new_v4().to_string();
            let suffix = Uuid::new_v4().simple().to_string();
            let referral_code = format!("JE{}", suffix[..6].to_uppercase());
            let timestamp = now_iso();

            db.prepare(
                "INSERT INTO users \
                   (id, phone, name, role, preferences, referral_code, created_at, updated_at) \
                 VALUES (?, ?, ?, ?, '{}', ?, ?, ?) \
                 ON CONFLICT(phone) DO NOTHING",
            )
            .bind(&[
                js_str(&user_id),
                js_str(&phone),
                js_str(&display_name),
                js_str(signup_role.as_str()),
                js_str(&referral_code),
                js_str(&timestamp),
                js_str(&timestamp),
            ])?
            .run()
            .await?;

            let stored = load_user_by_phone(&db, &phone)
                .await?
                .ok_or_else(|| ApiError::internal("Failed to load user after signup"))?;
            row_to_user(stored)?
        }
    };

    // OTP is single-use: consume it only after the user record is safely persisted.
    db.prepare("DELETE FROM otp_codes WHERE phone = ?")
        .bind(&[js_str(&phone)])?
        .run()
        .await?;

    let token = issue_token(
        &user.id,
        user.phone.as_deref().unwrap_or(""),
        &user.role,
        env,
    )?;
    Ok(VerifyOtpResponse { token, user })
}

async fn get_me_impl(req: &Request, env: &Env) -> ApiResult<UserEnvelope> {
    let claims = require_auth(req, env)?;
    let db = get_db(env)?;
    let row = load_user_by_id(&db, &claims.user_id)
        .await?
        .ok_or_else(|| ApiError::unauthorized("User account no longer exists"))?;
    Ok(UserEnvelope {
        user: row_to_user(row)?,
    })
}

async fn update_me_impl(req: &mut Request, env: &Env) -> ApiResult<UserEnvelope> {
    let claims = require_auth(req, env)?;
    let input: UpdateMeInput = parse_json(req).await?;
    let db = get_db(env)?;
    let mut row = load_user_by_id(&db, &claims.user_id)
        .await?
        .ok_or_else(|| ApiError::unauthorized("User account no longer exists"))?;

    let mut changed = false;

    if let Some(name) = input.name {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.chars().count() > MAX_NAME_CHARS {
            return Err(ApiError::bad_request("INVALID_NAME", "الاسم غير صالح"));
        }
        row.name = trimmed.to_string();
        changed = true;
    }

    if let Some(raw_phone) = input.phone {
        let trimmed = raw_phone.trim();
        if !trimmed.is_empty() {
            let normalized = normalize_dz_phone(trimmed)
                .ok_or_else(|| ApiError::bad_request("INVALID_PHONE", "رقم الهاتف غير صالح"))?;
            if row.phone.as_deref() != Some(normalized.as_str()) {
                return Err(ApiError::bad_request(
                    "PHONE_OTP_REQUIRED",
                    "تغيير رقم الهاتف يتطلب التحقق منه عبر رمز OTP",
                ));
            }
        }
    }

    if let Some(preferences) = input.preferences {
        if !preferences.is_object() {
            return Err(ApiError::bad_request(
                "INVALID_PREFERENCES",
                "preferences must be a JSON object",
            ));
        }
        row.preferences = Some(
            serde_json::to_string(&preferences)
                .map_err(|e| ApiError::internal(format!("Failed to serialize preferences: {e}")))?,
        );
        changed = true;
    }

    if changed {
        let updated_at = now_iso();
        row.updated_at = Some(updated_at.clone());
        db.prepare(
            "UPDATE users SET name = ?, phone = ?, preferences = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&[
            js_str(&row.name),
            js_opt_str(row.phone.as_deref()),
            js_str(row.preferences.as_deref().unwrap_or("{}")),
            js_str(&updated_at),
            js_str(&claims.user_id),
        ])?
        .run()
        .await?;
    }

    Ok(UserEnvelope {
        user: row_to_user(row)?,
    })
}

pub async fn send_otp(mut req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match send_otp_impl(&mut req, &ctx.env).await {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

pub async fn verify_otp(mut req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match verify_otp_impl(&mut req, &ctx.env).await {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

pub async fn get_me(req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match get_me_impl(&req, &ctx.env).await {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

pub async fn update_me(mut req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match update_me_impl(&mut req, &ctx.env).await {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

pub async fn ws_ticket(req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    let result: ApiResult<WsTicketResponse> = (|| {
        let claims = require_auth(&req, &ctx.env)?;
        let ticket = issue_ws_ticket(&claims.user_id, &claims.phone, &claims.role, &ctx.env)?;
        Ok(WsTicketResponse {
            ticket,
            expires_in_sec: WS_TICKET_TTL_SECS,
        })
    })();
    match result {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}

fn google_oauth_config(env: &Env) -> Option<(String, String)> {
    let client_id = read_env_text(env, "GOOGLE_CLIENT_ID")?;
    let client_secret = read_env_text(env, "GOOGLE_CLIENT_SECRET")?;
    Some((client_id, client_secret))
}

fn sanitize_next_path(raw: Option<&str>) -> String {
    let Some(path) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    if !path.starts_with('/') || path.starts_with("//") || path.contains("//") {
        return String::new();
    }
    if path
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
    {
        return String::new();
    }
    let lower = path.to_ascii_lowercase();
    if lower.contains("%2f") || lower.contains("%5c") || lower.contains("%00") {
        return String::new();
    }
    let path_only = lower.split(['?', '#']).next().unwrap_or("");
    if path_only
        .split('/')
        .any(|segment| segment == ".." || segment == ".")
    {
        return String::new();
    }
    path.to_string()
}

fn origin_from_request(req: &Request) -> ApiResult<String> {
    let url = req
        .url()
        .map_err(|e| ApiError::internal(format!("Invalid request URL: {e}")))?;
    let scheme = url.scheme();
    let host = url
        .host_str()
        .ok_or_else(|| ApiError::internal("Missing host in request URL"))?;
    match url.port() {
        Some(port) => Ok(format!("{scheme}://{host}:{port}")),
        None => Ok(format!("{scheme}://{host}")),
    }
}

fn resolve_google_redirect_uri(req: &Request, env: &Env) -> ApiResult<String> {
    if let Some(explicit) = read_env_text(env, "GOOGLE_REDIRECT_URI") {
        return Ok(explicit);
    }
    Ok(format!("{}/api/auth/google/callback", origin_from_request(req)?))
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

fn redirect_response(location: &str, cors: &Cors) -> worker::Result<Response> {
    let headers = Headers::new();
    headers.set("Location", location)?;
    headers.set("Cache-Control", "no-store")?;
    Response::empty()?
        .with_status(302)
        .with_headers(headers)
        .with_cors(cors)
}

pub async fn providers(_req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    let dev_otp_enabled = allow_dev_otp(&ctx.env);
    let sms_configured = read_env_text(&ctx.env, "SMS_WEBHOOK_URL").is_some();
    let body = AuthProvidersResponse {
        phone_otp: dev_otp_enabled || sms_configured,
        dev_otp_enabled,
        google: google_oauth_config(&ctx.env).is_some(),
    };
    json_ok(&body, 200, &ctx.data)
}

pub async fn google_start(req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    let Some((client_id, _)) = google_oauth_config(&ctx.env) else {
        return redirect_response("/login?google_error=not_configured", &ctx.data);
    };

    let role = match parse_requested_role(query_value(&req, "role").as_deref()) {
        Ok(r) => r,
        Err(_) => return redirect_response("/login?google_error=invalid_role", &ctx.data),
    };
    let next = sanitize_next_path(query_value(&req, "next").as_deref());

    let redirect_uri = match resolve_google_redirect_uri(&req, &ctx.env) {
        Ok(u) => u,
        Err(_) => return redirect_response("/login?google_error=oauth_config_error", &ctx.data),
    };

    let state = match sign_oauth_state(&role, &next, &ctx.env) {
        Ok(s) => s,
        Err(_) => return redirect_response("/login?google_error=state_sign_failed", &ctx.data),
    };

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&prompt=select_account&state={}",
        percent_encode(&client_id),
        percent_encode(&redirect_uri),
        percent_encode("openid email profile"),
        percent_encode(&state),
    );
    redirect_response(&auth_url, &ctx.data)
}

async fn exchange_google_code(
    code: &str,
    client_id: &str,
    client_secret: &str,
    redirect_uri: &str,
) -> ApiResult<GoogleUserInfo> {
    let form = format!(
        "code={}&client_id={}&client_secret={}&redirect_uri={}&grant_type=authorization_code",
        percent_encode(code),
        percent_encode(client_id),
        percent_encode(client_secret),
        percent_encode(redirect_uri),
    );
    let headers = Headers::new();
    headers.set("Content-Type", "application/x-www-form-urlencoded")?;
    headers.set("Accept", "application/json")?;
    headers.set("User-Agent", "JamEats-Worker/1.0")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post);
    init.with_headers(headers);
    init.with_body(Some(worker::wasm_bindgen::JsValue::from_str(&form)));

    let token_req = Request::new_with_init("https://oauth2.googleapis.com/token", &init)?;
    let mut token_resp = Fetch::Request(token_req).send().await?;
    let token_status = token_resp.status_code();
    let token_text = token_resp.text().await.unwrap_or_default();
    if token_status >= 400 {
        let parsed_err = serde_json::from_str::<GoogleErrorBody>(&token_text).ok();
        let err_name = parsed_err
            .as_ref()
            .and_then(|e| e.error.as_deref())
            .unwrap_or("");
        let err_desc = parsed_err
            .as_ref()
            .and_then(|e| e.error_description.as_deref())
            .unwrap_or("");
        worker::console_error!(
            "[google_oauth] token exchange HTTP {} error={} desc={}",
            token_status,
            err_name,
            err_desc
        );
        let code_str = match err_name {
            "invalid_client" => "google_invalid_client",
            "redirect_uri_mismatch" => "google_redirect_mismatch",
            "invalid_grant" => "google_invalid_grant",
            _ => "google_token_rejected",
        };
        return Err(ApiError::unauthorized_code(
            code_str,
            format!("Google token exchange failed ({token_status} {err_name})"),
        ));
    }
    let token_body: GoogleTokenResponse = serde_json::from_str(&token_text).map_err(|e| {
        worker::console_error!("[google_oauth] token JSON parse error: {}", e);
        ApiError::unauthorized_code("google_token_parse_error", "Invalid Google token response")
    })?;

    let user_headers = Headers::new();
    user_headers.set("Authorization", &format!("Bearer {}", token_body.access_token))?;
    user_headers.set("Accept", "application/json")?;
    user_headers.set("User-Agent", "JamEats-Worker/1.0")?;
    let mut user_init = RequestInit::new();
    user_init.with_method(Method::Get);
    user_init.with_headers(user_headers);
    let user_req =
        Request::new_with_init("https://openidconnect.googleapis.com/v1/userinfo", &user_init)?;
    let mut user_resp = Fetch::Request(user_req).send().await?;
    let user_status = user_resp.status_code();
    let user_text = user_resp.text().await.unwrap_or_default();
    if user_status >= 400 {
        worker::console_error!("[google_oauth] userinfo HTTP {}", user_status);
        return Err(ApiError::unauthorized_code(
            "google_userinfo_failed",
            format!("Failed to fetch Google user profile ({user_status})"),
        ));
    }
    let info: GoogleUserInfo = serde_json::from_str(&user_text).map_err(|e| {
        worker::console_error!("[google_oauth] userinfo JSON parse error: {}", e);
        ApiError::unauthorized_code(
            "google_userinfo_parse_error",
            "Invalid Google userinfo response",
        )
    })?;
    Ok(info)
}

async fn google_callback_impl(req: &Request, env: &Env) -> ApiResult<(String, String)> {
    if let Some(err) = query_value(req, "error") {
        worker::console_error!("[google_oauth] provider returned error={}", err);
        let mapped = match err.as_str() {
            "access_denied" => "access_denied",
            _ => "google_oauth_denied",
        };
        return Err(ApiError::unauthorized_code(
            mapped,
            format!("google_oauth_{err}"),
        ));
    }
    let code = query_value(req, "code")
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| ApiError::bad_request("MISSING_CODE", "Missing authorization code"))?;
    let state_raw = query_value(req, "state")
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| ApiError::bad_request("MISSING_STATE", "Missing OAuth state"))?;

    let state = verify_oauth_state(&state_raw, env)?;
    let (client_id, client_secret) = google_oauth_config(env)
        .ok_or_else(|| ApiError::internal("Google OAuth is not configured"))?;
    let redirect_uri = resolve_google_redirect_uri(req, env)?;

    let info = exchange_google_code(&code, &client_id, &client_secret, &redirect_uri).await?;
    if info.sub.trim().is_empty() {
        return Err(ApiError::unauthorized("Missing Google subject"));
    }
    let email = info
        .email
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            ApiError::unauthorized_code("google_no_email", "Google account has no email")
        })?
        .to_lowercase();
    if info.email_verified != Some(true) {
        return Err(ApiError::unauthorized_code(
            "google_email_unverified",
            "Google email is not verified",
        ));
    }

    let is_admin = is_admin_email(env, &email);
    let db = get_db(env)?;
    let now = now_iso();
    let display_name = info
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(MAX_NAME_CHARS).collect::<String>())
        .unwrap_or_else(|| {
            email
                .split('@')
                .next()
                .unwrap_or("مستخدم JamEats")
                .to_string()
        });
    let avatar = info
        .picture
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let existing = match load_user_by_google_sub(&db, &info.sub).await? {
        Some(u) => Some(u),
        None => load_user_by_email(&db, &email).await?,
    };

    let user = match existing {
        Some(found) => {
            db.prepare(
                "UPDATE users SET google_sub = ?, email = ?, avatar_url = COALESCE(?, avatar_url), \
                 role = CASE WHEN ? = 1 AND role <> 'admin' THEN 'admin' ELSE role END, \
                 updated_at = ? WHERE id = ?",
            )
            .bind(&[
                js_str(&info.sub),
                js_str(&email),
                js_opt_str(avatar.as_deref()),
                js_i64(if is_admin { 1 } else { 0 }),
                js_str(&now),
                js_str(&found.id),
            ])?
            .run()
            .await?;
            let refreshed = load_user_by_id(&db, &found.id)
                .await?
                .ok_or_else(|| ApiError::internal("Failed to reload Google user"))?;
            row_to_user(refreshed)?
        }
        None => {
            let user_id = Uuid::new_v4().to_string();
            let suffix = Uuid::new_v4().simple().to_string();
            let referral_code = format!("JE{}", suffix[..6].to_uppercase());
            let assigned_role = if is_admin {
                UserRole::Admin.as_str()
            } else {
                state.role.as_str()
            };
            db.prepare(
                "INSERT INTO users \
                   (id, phone, email, google_sub, name, role, avatar_url, preferences, referral_code, created_at, updated_at) \
                 VALUES (?, NULL, ?, ?, ?, ?, ?, '{}', ?, ?, ?)",
            )
            .bind(&[
                js_str(&user_id),
                js_str(&email),
                js_str(&info.sub),
                js_str(&display_name),
                js_str(assigned_role),
                js_opt_str(avatar.as_deref()),
                js_str(&referral_code),
                js_str(&now),
                js_str(&now),
            ])?
            .run()
            .await?;
            let created = load_user_by_id(&db, &user_id)
                .await?
                .ok_or_else(|| ApiError::internal("Failed to load created Google user"))?;
            row_to_user(created)?
        }
    };

    let token = issue_token(
        &user.id,
        user.phone.as_deref().unwrap_or(""),
        &user.role,
        env,
    )?;
    Ok((token, state.next))
}

pub async fn google_callback(req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match google_callback_impl(&req, &ctx.env).await {
        Ok((token, next)) => {
            let mut hash = format!("google_token={}", percent_encode(&token));
            if !next.is_empty() {
                hash.push_str("&next=");
                hash.push_str(&percent_encode(&next));
            }
            redirect_response(&format!("/login#{hash}"), &ctx.data)
        }
        Err(err) => {
            worker::console_error!(
                "[google_oauth] callback failed code={} status={} msg={}",
                err.code,
                err.status,
                err.message
            );
            let code = percent_encode(err.code);
            redirect_response(&format!("/login?google_error={code}"), &ctx.data)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::sanitize_next_path;

    #[test]
    fn sanitize_next_path_accepts_clean_relative_paths() {
        assert_eq!(sanitize_next_path(Some("/")), "/");
        assert_eq!(
            sanitize_next_path(Some("/vendor/orders?tab=active")),
            "/vendor/orders?tab=active"
        );
        assert_eq!(sanitize_next_path(Some("  /profile  ")), "/profile");
        assert_eq!(sanitize_next_path(None), "");
        assert_eq!(sanitize_next_path(Some("")), "");
        assert_eq!(sanitize_next_path(Some("   ")), "");
    }

    #[test]
    fn sanitize_next_path_rejects_unsafe_targets() {
        for bad in [
            "https://evil.example",
            "javascript:alert(1)",
            "//evil.example",
            "/\\evil.example",
            "/foo\\bar",
            "/%2f%2fevil.example",
            "/%2fevil.example",
            "/%5cevil.example",
            "/foo%00bar",
            "/foo%2Fbar",
            "/foo%5Cbar",
            "/foo\nbar",
            "/foo\rbar",
            "/foo\tbar",
            "/foo bar",
            "/ok//double",
            "/../etc/passwd",
            "/a/../b",
            "relative/path",
        ] {
            assert_eq!(
                sanitize_next_path(Some(bad)),
                "",
                "expected rejection for {bad:?}"
            );
        }
    }
}
