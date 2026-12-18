use crate::db::now_unix_secs;
use crate::error::{ApiError, ApiResult};
use crate::models::UserRole;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use worker::{Env, Request};

type HmacSha256 = Hmac<Sha256>;

/// Default JWT lifetime: 7 days.
pub const TOKEN_TTL_SECS: i64 = 60 * 60 * 24 * 7;
/// Default WebSocket ticket lifetime: 60 seconds.
pub const WS_TICKET_TTL_SECS: i64 = 60;
/// Default OAuth state lifetime: 10 minutes.
pub const OAUTH_STATE_TTL_SECS: i64 = 60 * 10;

const JWT_TYP: &str = "JWT";
const WS_TICKET_TYP: &str = "WS_TICKET";
const DEV_JWT_SECRET: &str = "jameats-dev-secret-change-in-prod";

#[derive(Debug, Clone)]
pub struct AuthClaims {
    pub user_id: String,
    pub phone: String,
    pub role: UserRole,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthStateClaims {
    pub role: UserRole,
    pub next: String,
    pub nonce: String,
    pub exp: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct JwtHeader {
    alg: String,
    typ: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct JwtClaims {
    sub: String,
    phone: String,
    role: UserRole,
    iat: i64,
    exp: i64,
}

/// Reads a non-empty environment secret first, falling back to a plain var.
///
/// Using `secret` before `var` allows local `.dev.vars` overrides to take effect
/// during `wrangler dev` while keeping production defaults in `wrangler.toml`.
pub fn read_env_text(env: &Env, key: &str) -> Option<String> {
    if let Ok(secret) = env.secret(key) {
        let s = secret.to_string();
        if !s.trim().is_empty() {
            return Some(s.trim().to_string());
        }
    }
    if let Ok(var) = env.var(key) {
        let s = var.to_string();
        if !s.trim().is_empty() {
            return Some(s.trim().to_string());
        }
    }
    None
}

/// Resolves the JWT signing secret from the environment.
///
/// A development-only fallback is permitted only when `ENVIRONMENT == "development"`.
/// In every other environment a missing/empty `JWT_SECRET` is a hard configuration error.
pub fn jwt_secret(env: &Env) -> ApiResult<String> {
    if let Some(value) = read_env_text(env, "JWT_SECRET") {
        return Ok(value);
    }

    let environment = read_env_text(env, "ENVIRONMENT").unwrap_or_default();
    if environment == "development" {
        return Ok(DEV_JWT_SECRET.to_string());
    }

    Err(ApiError::internal(
        "JWT_SECRET is not configured for this environment",
    ))
}

pub fn issue_token(user_id: &str, phone: &str, role: &UserRole, env: &Env) -> ApiResult<String> {
    let secret = jwt_secret(env)?;
    issue_token_with_secret(
        user_id,
        phone,
        role,
        &secret,
        now_unix_secs(),
        TOKEN_TTL_SECS,
    )
}

pub fn verify_token(token: &str, env: &Env) -> ApiResult<AuthClaims> {
    let secret = jwt_secret(env)?;
    verify_token_with_secret(token, &secret, now_unix_secs())
}

pub fn issue_ws_ticket(user_id: &str, phone: &str, role: &UserRole, env: &Env) -> ApiResult<String> {
    let secret = jwt_secret(env)?;
    issue_ws_ticket_with_secret(
        user_id,
        phone,
        role,
        &secret,
        now_unix_secs(),
        WS_TICKET_TTL_SECS,
    )
}

pub fn verify_ws_ticket(ticket: &str, env: &Env) -> ApiResult<AuthClaims> {
    let secret = jwt_secret(env)?;
    verify_ws_ticket_with_secret(ticket, &secret, now_unix_secs())
}

pub fn sign_oauth_state(role: &UserRole, next: &str, env: &Env) -> ApiResult<(String, String)> {
    let secret = jwt_secret(env)?;
    let mut nonce_bytes = [0u8; 16];
    getrandom::getrandom(&mut nonce_bytes)
        .map_err(|e| ApiError::internal(format!("OAuth nonce generation failed: {e}")))?;
    let nonce = hex::encode(nonce_bytes);
    let state = sign_oauth_state_with_secret(
        role,
        next,
        &nonce,
        &secret,
        now_unix_secs(),
        OAUTH_STATE_TTL_SECS,
    )?;
    Ok((state, nonce))
}

pub fn verify_oauth_state(state: &str, env: &Env) -> ApiResult<OAuthStateClaims> {
    let secret = jwt_secret(env)?;
    verify_oauth_state_with_secret(state, &secret, now_unix_secs())
}

fn sign_oauth_state_with_secret(
    role: &UserRole,
    next: &str,
    nonce: &str,
    secret: &str,
    now: i64,
    ttl_secs: i64,
) -> ApiResult<String> {
    let claims = OAuthStateClaims {
        role: role.clone(),
        next: next.to_string(),
        nonce: nonce.to_string(),
        exp: now + ttl_secs,
    };
    let payload_b64 = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&claims)
            .map_err(|e| ApiError::internal(format!("OAuth state serialization failed: {e}")))?,
    );
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| ApiError::internal("Invalid OAuth signing secret"))?;
    mac.update(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    Ok(format!("{payload_b64}.{sig_b64}"))
}

fn verify_oauth_state_with_secret(
    state: &str,
    secret: &str,
    now: i64,
) -> ApiResult<OAuthStateClaims> {
    let mut parts = state.split('.');
    let (Some(payload_b64), Some(sig_b64), None) = (parts.next(), parts.next(), parts.next())
    else {
        return Err(ApiError::bad_request("INVALID_OAUTH_STATE", "Invalid OAuth state"));
    };
    let sig = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| ApiError::bad_request("INVALID_OAUTH_STATE", "Invalid OAuth state encoding"))?;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| ApiError::internal("Invalid OAuth signing secret"))?;
    mac.update(payload_b64.as_bytes());
    mac.verify_slice(&sig)
        .map_err(|_| ApiError::bad_request("INVALID_OAUTH_STATE", "Invalid OAuth state signature"))?;
    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| ApiError::bad_request("INVALID_OAUTH_STATE", "Invalid OAuth state payload"))?;
    let claims: OAuthStateClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|_| ApiError::bad_request("INVALID_OAUTH_STATE", "Malformed OAuth state"))?;
    if claims.exp <= now {
        return Err(ApiError::bad_request("OAUTH_STATE_EXPIRED", "OAuth session expired"));
    }
    Ok(claims)
}

fn issue_token_with_secret(
    user_id: &str,
    phone: &str,
    role: &UserRole,
    secret: &str,
    now: i64,
    ttl_secs: i64,
) -> ApiResult<String> {
    issue_signed_token_with_secret(user_id, phone, role, JWT_TYP, secret, now, ttl_secs)
}

fn issue_ws_ticket_with_secret(
    user_id: &str,
    phone: &str,
    role: &UserRole,
    secret: &str,
    now: i64,
    ttl_secs: i64,
) -> ApiResult<String> {
    issue_signed_token_with_secret(user_id, phone, role, WS_TICKET_TYP, secret, now, ttl_secs)
}

fn issue_signed_token_with_secret(
    user_id: &str,
    phone: &str,
    role: &UserRole,
    typ: &str,
    secret: &str,
    now: i64,
    ttl_secs: i64,
) -> ApiResult<String> {
    if user_id.is_empty() {
        return Err(ApiError::internal("Cannot issue token for an empty user id"));
    }

    let header = JwtHeader {
        alg: "HS256".to_string(),
        typ: typ.to_string(),
    };
    let claims = JwtClaims {
        sub: user_id.to_string(),
        phone: phone.to_string(),
        role: role.clone(),
        iat: now,
        exp: now + ttl_secs,
    };

    let header_b64 = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&header)
            .map_err(|e| ApiError::internal(format!("JWT header serialization failed: {e}")))?,
    );
    let payload_b64 = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&claims)
            .map_err(|e| ApiError::internal(format!("JWT claims serialization failed: {e}")))?,
    );
    let signing_input = format!("{header_b64}.{payload_b64}");

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| ApiError::internal("Invalid JWT signing secret"))?;
    mac.update(signing_input.as_bytes());
    let signature = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());

    Ok(format!("{signing_input}.{signature}"))
}

fn verify_token_with_secret(token: &str, secret: &str, now: i64) -> ApiResult<AuthClaims> {
    verify_signed_token_with_secret(token, JWT_TYP, secret, now)
}

fn verify_ws_ticket_with_secret(
    ticket: &str,
    secret: &str,
    now: i64,
) -> ApiResult<AuthClaims> {
    verify_signed_token_with_secret(ticket, WS_TICKET_TYP, secret, now)
}

fn verify_signed_token_with_secret(
    token: &str,
    expected_typ: &str,
    secret: &str,
    now: i64,
) -> ApiResult<AuthClaims> {
    let mut parts = token.split('.');
    let (Some(header_part), Some(payload_part), Some(signature_part), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(ApiError::unauthorized("Malformed authentication token"));
    };

    let header_bytes = URL_SAFE_NO_PAD
        .decode(header_part)
        .map_err(|_| ApiError::unauthorized("Invalid token header encoding"))?;
    let header: JwtHeader = serde_json::from_slice(&header_bytes)
        .map_err(|_| ApiError::unauthorized("Invalid token header"))?;
    if header.alg != "HS256" || header.typ != expected_typ {
        return Err(ApiError::unauthorized("Unsupported token algorithm or type"));
    }

    let signature = URL_SAFE_NO_PAD
        .decode(signature_part)
        .map_err(|_| ApiError::unauthorized("Invalid token signature encoding"))?;

    let signing_input = format!("{header_part}.{payload_part}");
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| ApiError::internal("Invalid JWT signing secret"))?;
    mac.update(signing_input.as_bytes());
    mac.verify_slice(&signature)
        .map_err(|_| ApiError::unauthorized("Invalid token signature"))?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_part)
        .map_err(|_| ApiError::unauthorized("Invalid token payload encoding"))?;
    let claims: JwtClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|_| ApiError::unauthorized("Invalid token payload"))?;

    if claims.sub.is_empty() {
        return Err(ApiError::unauthorized("Invalid token subject"));
    }
    if claims.exp <= now {
        return Err(ApiError::unauthorized("Token has expired"));
    }

    Ok(AuthClaims {
        user_id: claims.sub,
        phone: claims.phone,
        role: claims.role,
    })
}

/// Generates a 6-digit numeric OTP using the platform CSPRNG.
pub fn generate_otp() -> ApiResult<String> {
    let mut bytes = [0u8; 4];
    getrandom::getrandom(&mut bytes)
        .map_err(|e| ApiError::internal(format!("OTP random generation failed: {e}")))?;
    let value = u32::from_le_bytes(bytes) % 1_000_000;
    Ok(format!("{value:06}"))
}

const WHATSAPP_CODE_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// Generates an unambiguous 8-character CSPRNG verification code prefixed with `JE-`
/// (40 bits of entropy) for reverse WhatsApp Cloud API phone verification.
pub fn generate_whatsapp_verify_code() -> ApiResult<String> {
    let mut bytes = [0u8; 8];
    getrandom::getrandom(&mut bytes)
        .map_err(|e| ApiError::internal(format!("WhatsApp code generation failed: {e}")))?;
    let mut code = String::with_capacity(11);
    code.push_str("JE-");
    for byte in bytes {
        code.push(WHATSAPP_CODE_ALPHABET[(byte & 0x1F) as usize] as char);
    }
    Ok(code)
}

/// Verifies Meta's `X-Hub-Signature-256` webhook header (`sha256=<hex>`)
/// using HMAC-SHA256 in constant time.
pub fn verify_meta_webhook_signature(
    raw_body: &[u8],
    signature_header: &str,
    app_secret: &str,
) -> bool {
    let secret = app_secret.trim();
    if secret.is_empty() {
        return false;
    }
    let Some(hex_sig) = signature_header
        .trim()
        .strip_prefix("sha256=")
        .or_else(|| signature_header.trim().strip_prefix("SHA256="))
    else {
        return false;
    };
    let Ok(provided_bytes) = hex::decode(hex_sig.trim()) else {
        return false;
    };
    let Ok(mut mac) = HmacSha256::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(raw_body);
    mac.verify_slice(&provided_bytes).is_ok()
}

/// Hashes an OTP with SHA-256 and returns lowercase hex.
pub fn hash_otp(code: &str) -> String {
    let digest = Sha256::digest(code.trim().as_bytes());
    hex::encode(digest)
}

/// Hashes an OTP with HMAC-SHA256 keyed by a server-side pepper (`JWT_SECRET`).
///
/// Returns lowercase hex. Prefer this over the legacy unkeyed `hash_otp` for stored codes.
pub fn hmac_otp_hash(code: &str, pepper: &str) -> ApiResult<String> {
    let mut mac = HmacSha256::new_from_slice(pepper.as_bytes())
        .map_err(|_| ApiError::internal("Invalid OTP hashing secret"))?;
    mac.update(code.trim().as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

/// Descriptive alias for `hmac_otp_hash`.
pub fn hash_otp_with_pepper(code: &str, pepper: &str) -> ApiResult<String> {
    hmac_otp_hash(code, pepper)
}

/// Normalizes an Algerian phone number to E.164 (`+213XXXXXXXXX`).
///
/// Accepts `0XXXXXXXXX`, `XXXXXXXXX`, `213XXXXXXXXX`, `+213XXXXXXXXX`, and
/// `00213XXXXXXXXX` (spaces, dashes, dots and parentheses are ignored).
pub fn normalize_dz_phone(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' ' | '(' | ')' | '.'))
    {
        return None;
    }
    if trimmed.chars().filter(|&c| c == '+').count() > 1 {
        return None;
    }
    if let Some(pos) = trimmed.find('+') {
        if pos != 0 {
            return None;
        }
    }

    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();

    let national: &str = if digits.starts_with("00213") && digits.len() == 14 {
        &digits[5..]
    } else if digits.len() == 12 && digits.starts_with("213") {
        &digits[3..]
    } else if digits.len() == 10 && digits.starts_with('0') {
        &digits[1..]
    } else if digits.len() == 9 && !digits.starts_with('0') {
        digits.as_str()
    } else {
        return None;
    };

    if national.len() != 9
        || !matches!(
            national.as_bytes().first().copied(),
            Some(b'5' | b'6' | b'7')
        )
    {
        return None;
    }

    Some(format!("+213{national}"))
}

/// Constant-time byte comparison for secrets and hashes.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn extract_bearer_token(req: &Request) -> Option<String> {
    if let Ok(Some(auth)) = req.headers().get("Authorization") {
        if let Some(token) = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer ")) {
            let trimmed = token.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

pub fn extract_ws_ticket(req: &Request) -> Option<String> {
    if let Ok(url) = req.url() {
        for (k, v) in url.query_pairs() {
            if k == "ticket" && !v.is_empty() {
                return Some(v.into_owned());
            }
        }
    }
    None
}

pub fn require_auth(req: &Request, env: &Env) -> ApiResult<AuthClaims> {
    let token = extract_bearer_token(req)
        .ok_or_else(|| ApiError::unauthorized("Missing authentication token"))?;
    verify_token(&token, env)
}

pub fn require_ws_auth(req: &Request, env: &Env) -> ApiResult<AuthClaims> {
    if let Some(token) = extract_bearer_token(req) {
        return verify_token(&token, env);
    }
    let ticket = extract_ws_ticket(req)
        .ok_or_else(|| ApiError::unauthorized("Missing WebSocket ticket"))?;
    verify_ws_ticket(&ticket, env)
}

pub fn require_role(req: &Request, env: &Env, allowed: &[UserRole]) -> ApiResult<AuthClaims> {
    let claims = require_auth(req, env)?;
    if !allowed.contains(&claims.role) {
        return Err(ApiError::forbidden("Insufficient permissions for this resource"));
    }
    Ok(claims)
}

pub fn require_ws_role(req: &Request, env: &Env, allowed: &[UserRole]) -> ApiResult<AuthClaims> {
    let claims = require_ws_auth(req, env)?;
    if !allowed.contains(&claims.role) {
        return Err(ApiError::forbidden("Insufficient permissions for this resource"));
    }
    Ok(claims)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_SECRET: &str = "test-secret-key";

    #[test]
    fn jwt_sign_and_verify_round_trip() {
        let issued_at = 1_700_000_000_i64;
        let token = issue_token_with_secret(
            "user-123",
            "+213555123456",
            &UserRole::Vendor,
            TEST_SECRET,
            issued_at,
            3600,
        )
        .expect("token should be issued");

        let claims = verify_token_with_secret(&token, TEST_SECRET, issued_at + 60)
            .expect("token should verify");
        assert_eq!(claims.user_id, "user-123");
        assert_eq!(claims.phone, "+213555123456");
        assert_eq!(claims.role, UserRole::Vendor);
        assert_eq!(token.split('.').count(), 3);
    }

    #[test]
    fn jwt_rejects_tampered_payload_and_signature() {
        let issued_at = 1_700_000_000_i64;
        let token = issue_token_with_secret(
            "user-123",
            "+213555123456",
            &UserRole::Customer,
            TEST_SECRET,
            issued_at,
            3600,
        )
        .expect("token should be issued");

        let parts: Vec<&str> = token.split('.').collect();
        let mut payload: serde_json::Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
        payload["role"] = serde_json::json!("admin");
        let forged_payload = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload).unwrap());
        let forged = format!("{}.{}.{}", parts[0], forged_payload, parts[2]);
        let err = verify_token_with_secret(&forged, TEST_SECRET, issued_at + 60)
            .expect_err("tampered payload must be rejected");
        assert_eq!(err.status, 401);

        let bad_sig = format!("{}.{}.{}", parts[0], parts[1], "AAAA");
        let err = verify_token_with_secret(&bad_sig, TEST_SECRET, issued_at + 60)
            .expect_err("tampered signature must be rejected");
        assert_eq!(err.status, 401);

        let err = verify_token_with_secret(&token, "wrong-secret", issued_at + 60)
            .expect_err("wrong secret must be rejected");
        assert_eq!(err.status, 401);
    }

    #[test]
    fn jwt_rejects_expired_token() {
        let issued_at = 1_700_000_000_i64;
        let token = issue_token_with_secret(
            "user-123",
            "+213555123456",
            &UserRole::Customer,
            TEST_SECRET,
            issued_at,
            60,
        )
        .expect("token should be issued");

        let claims = verify_token_with_secret(&token, TEST_SECRET, issued_at + 59)
            .expect("token is valid before exp");
        assert_eq!(claims.user_id, "user-123");

        let err = verify_token_with_secret(&token, TEST_SECRET, issued_at + 60)
            .expect_err("token at exp boundary must be rejected");
        assert_eq!(err.status, 401);

        let err = verify_token_with_secret(&token, TEST_SECRET, issued_at + 61)
            .expect_err("expired token must be rejected");
        assert_eq!(err.status, 401);
    }

    #[test]
    fn otp_hash_is_sha256_hex() {
        // Canonical SHA-256 test vector for "abc".
        assert_eq!(
            hash_otp("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(hash_otp(" 123456 "), hash_otp("123456"));
        assert_ne!(hash_otp("123456"), hash_otp("654321"));
        assert_eq!(hash_otp("123456").len(), 64);
    }

    #[test]
    fn generated_otp_is_six_digits() {
        let code = generate_otp().expect("OTP generation should succeed");
        assert_eq!(code.len(), 6);
        assert!(code.chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn hmac_otp_hash_is_keyed_and_stable() {
        let first = hmac_otp_hash("123456", TEST_SECRET).expect("hash should succeed");
        let trimmed = hmac_otp_hash(" 123456 ", TEST_SECRET).expect("hash should succeed");
        assert_eq!(first, trimmed);
        assert_eq!(first.len(), 64);
        assert!(first.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(first, first.to_lowercase());
        assert_ne!(first, hash_otp("123456"));
        assert_ne!(
            first,
            hmac_otp_hash("123456", "other-secret").expect("hash should succeed")
        );
        assert_ne!(
            first,
            hmac_otp_hash("654321", TEST_SECRET).expect("hash should succeed")
        );
        assert_eq!(
            first,
            hash_otp_with_pepper("123456", TEST_SECRET).expect("hash should succeed")
        );
    }

    #[test]
    fn phone_normalization_handles_algerian_formats() {
        assert_eq!(
            normalize_dz_phone("0555123456").as_deref(),
            Some("+213555123456")
        );
        assert_eq!(
            normalize_dz_phone("555123456").as_deref(),
            Some("+213555123456")
        );
        assert_eq!(
            normalize_dz_phone("213555123456").as_deref(),
            Some("+213555123456")
        );
        assert_eq!(
            normalize_dz_phone("+213 555 123 456").as_deref(),
            Some("+213555123456")
        );
        assert_eq!(
            normalize_dz_phone("00213555123456").as_deref(),
            Some("+213555123456")
        );
        assert_eq!(normalize_dz_phone("12345"), None);
        assert_eq!(normalize_dz_phone("abc515123456"), None);
        assert_eq!(normalize_dz_phone(""), None);
    }

    #[test]
    fn phone_normalization_enforces_algerian_mobile_prefixes() {
        assert_eq!(
            normalize_dz_phone("0651234567").as_deref(),
            Some("+213651234567")
        );
        assert_eq!(
            normalize_dz_phone("+213 770 123 456").as_deref(),
            Some("+213770123456")
        );
        assert_eq!(
            normalize_dz_phone("213651234567").as_deref(),
            Some("+213651234567")
        );
        assert_eq!(normalize_dz_phone("0455123456"), None);
        assert_eq!(normalize_dz_phone("0855123456"), None);
        assert_eq!(normalize_dz_phone("+213 455 123 456"), None);
    }

    #[test]
    fn constant_time_eq_works() {
        assert!(constant_time_eq(b"secret", b"secret"));
        assert!(!constant_time_eq(b"secret", b"secrex"));
        assert!(!constant_time_eq(b"short", b"longer"));
    }

    #[test]
    fn oauth_state_round_trip_and_guards() {
        let now = 1_700_000_000_i64;
        let state = sign_oauth_state_with_secret(
            &UserRole::Vendor,
            "/vendor",
            "nonce-1",
            TEST_SECRET,
            now,
            600,
        )
        .expect("state should sign");

        let parsed = verify_oauth_state_with_secret(&state, TEST_SECRET, now + 100)
            .expect("state should verify");
        assert_eq!(parsed.role, UserRole::Vendor);
        assert_eq!(parsed.next, "/vendor");

        let err = verify_oauth_state_with_secret(&state, "wrong-secret", now + 100)
            .expect_err("wrong secret must fail");
        assert_eq!(err.status, 400);

        let err = verify_oauth_state_with_secret(&state, TEST_SECRET, now + 600)
            .expect_err("expired state must fail");
        assert_eq!(err.status, 400);
    }

    #[test]
    fn ws_ticket_round_trip_and_type_isolation() {
        let now = 1_700_000_000_i64;
        let ticket = issue_ws_ticket_with_secret(
            "user-ws-1",
            "+213555123456",
            &UserRole::Vendor,
            TEST_SECRET,
            now,
            WS_TICKET_TTL_SECS,
        )
        .expect("ws ticket should be issued");

        let claims = verify_ws_ticket_with_secret(&ticket, TEST_SECRET, now + 59)
            .expect("ws ticket must verify before expiry");
        assert_eq!(claims.user_id, "user-ws-1");
        assert_eq!(claims.role, UserRole::Vendor);

        // Short-lived WS tickets must be rejected by regular Bearer JWT verification.
        let rest_err = verify_token_with_secret(&ticket, TEST_SECRET, now + 10)
            .expect_err("ws ticket must not work as REST JWT");
        assert_eq!(rest_err.status, 401);

        // Long-lived session JWTs must be rejected by WS ticket verification.
        let jwt = issue_token_with_secret(
            "user-ws-1",
            "+213555123456",
            &UserRole::Vendor,
            TEST_SECRET,
            now,
            TOKEN_TTL_SECS,
        )
        .expect("jwt should issue");
        let ws_err = verify_ws_ticket_with_secret(&jwt, TEST_SECRET, now + 10)
            .expect_err("session JWT must not work as query ws ticket");
        assert_eq!(ws_err.status, 401);

        // Expired ticket boundary
        let exp_err = verify_ws_ticket_with_secret(&ticket, TEST_SECRET, now + WS_TICKET_TTL_SECS)
            .expect_err("expired ws ticket must fail");
        assert_eq!(exp_err.status, 401);
    }

    #[test]
    fn whatsapp_verify_code_format_and_alphabet() {
        let code = generate_whatsapp_verify_code().expect("code should generate");
        assert_eq!(code.len(), 11);
        assert!(code.starts_with("JE-"));
        assert!(code[3..]
            .bytes()
            .all(|b| WHATSAPP_CODE_ALPHABET.contains(&b)));
    }

    #[test]
    fn meta_webhook_signature_verification() {
        let body = br#"{"object":"whatsapp_business_account","entry":[]}"#;
        let secret = "meta-app-secret-123";
        let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).unwrap();
        mac.update(body);
        let valid_sig = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));

        assert!(verify_meta_webhook_signature(body, &valid_sig, secret));
        assert!(verify_meta_webhook_signature(
            body,
            &valid_sig.replacen("sha256=", "SHA256=", 1),
            secret
        ));
        assert!(!verify_meta_webhook_signature(body, &valid_sig, "wrong-secret"));
        assert!(!verify_meta_webhook_signature(b"tampered", &valid_sig, secret));
        assert!(!verify_meta_webhook_signature(body, "invalid-prefix", secret));
        assert!(!verify_meta_webhook_signature(body, "sha256=nothex", secret));
        assert!(!verify_meta_webhook_signature(body, &valid_sig, ""));
    }
}
