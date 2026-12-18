use worker::*;

pub mod auth;
pub mod db;
pub mod durable;
pub mod error;
pub mod flash_deals;
pub mod models;
pub mod routes;

/// Resolves CORS origins fail-closed: outside development, an unset/empty
/// `ALLOWED_ORIGINS` yields no allowed origins instead of a wildcard.
fn parse_allowed_origins(allowed: Option<&str>, environment: &str) -> Vec<String> {
    let raw = match allowed.map(str::trim).filter(|s| !s.is_empty()) {
        Some(value) => value,
        None if environment.trim() == "development" => return vec!["*".to_string()],
        None => return Vec::new(),
    };

    if raw == "*" {
        vec!["*".to_string()]
    } else {
        raw.split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }
}

fn build_cors(env: &Env) -> Cors {
    let allowed = auth::read_env_text(env, "ALLOWED_ORIGINS");
    let environment = auth::read_env_text(env, "ENVIRONMENT").unwrap_or_default();
    let origins = parse_allowed_origins(allowed.as_deref(), &environment);

    Cors::default()
        .with_origins(origins)
        .with_methods(vec![
            Method::Get,
            Method::Post,
            Method::Put,
            Method::Patch,
            Method::Delete,
            Method::Options,
        ])
        .with_allowed_headers(vec!["Content-Type", "Authorization"])
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let cors = build_cors(&env);

    if req.method() == Method::Options {
        return Response::empty()?.with_status(204).with_cors(&cors);
    }

    let router = Router::with_data(cors.clone())
        .get_async("/api/health", routes::public::health)
        .get_async("/api/public/settings", routes::public::public_settings)
        // Auth
        .get_async("/api/auth/providers", routes::auth::providers)
        .get_async("/api/auth/google/start", routes::auth::google_start)
        .get_async("/api/auth/google/callback", routes::auth::google_callback)
        .post_async("/api/auth/otp/send", routes::auth::send_otp)
        .post_async("/api/auth/otp/verify", routes::auth::verify_otp)
        .get_async("/api/auth/me", routes::auth::get_me)
        .patch_async("/api/auth/me", routes::auth::update_me)
        .get_async("/api/auth/referrals", routes::auth::get_my_referrals)
        .post_async("/api/auth/referral/apply", routes::auth::apply_referral)
        .post_async("/api/auth/phone/whatsapp/start", routes::auth::whatsapp_phone_start)
        .get_async("/api/auth/phone/whatsapp/status", routes::auth::whatsapp_phone_status)
        .post_async("/api/auth/ws-ticket", routes::auth::ws_ticket)
        // Webhooks (Meta WhatsApp Cloud API)
        .get_async("/api/webhooks/whatsapp", routes::auth::whatsapp_webhook_verify)
        .post_async("/api/webhooks/whatsapp", routes::auth::whatsapp_webhook_receive)
        // Public Catalog & Search
        .get_async("/api/restaurants", routes::public::list_restaurants)
        .get_async("/api/restaurants/:id", routes::public::get_restaurant)
        .get_async("/api/flash-deals", routes::public::list_flash_deals)
        .get_async("/api/search", routes::public::search)
        // Customer Orders & Order Real-Time WebSocket
        .post_async("/api/orders", routes::orders::create_order)
        .get_async("/api/orders", routes::orders::list_my_orders)
        .get_async("/api/orders/:id", routes::orders::get_order)
        .post_async("/api/orders/:id/cancel", routes::orders::cancel_order)
        .get_async("/api/orders/:id/ws", routes::orders::order_ws)
        // Vendor Portal & Kitchen Real-Time WebSocket
        .get_async("/api/vendor/overview", routes::vendor::overview)
        .get_async("/api/vendor/restaurants", routes::vendor::list_vendor_restaurants)
        .post_async("/api/vendor/restaurants", routes::vendor::create_restaurant)
        .get_async("/api/vendor/kitchen/orders", routes::vendor::kitchen_orders)
        .get_async("/api/vendor/kitchen/ws", routes::vendor::kitchen_ws)
        .patch_async("/api/vendor/orders/:id/status", routes::vendor::update_order_status)
        .patch_async("/api/vendor/panic", routes::vendor::update_panic_mode)
        .get_async("/api/vendor/menu", routes::vendor::list_menu)
        .post_async("/api/vendor/menu", routes::vendor::create_menu_item)
        .patch_async("/api/vendor/menu/:id", routes::vendor::update_menu_item)
        .delete_async("/api/vendor/menu/:id", routes::vendor::delete_menu_item)
        .get_async("/api/vendor/deals", routes::vendor::list_deals)
        .post_async("/api/vendor/deals", routes::vendor::create_deal)
        .patch_async("/api/vendor/delivery", routes::vendor::update_delivery)
        .patch_async("/api/vendor/settings", routes::vendor::update_settings)
        .delete_async("/api/vendor/settings", routes::vendor::delete_restaurant)
        .get_async("/api/vendor/earnings", routes::vendor::earnings)
        .post_async("/api/vendor/payouts", routes::vendor::request_payout)
        .post_async("/api/vendor/subscribe", routes::vendor::subscribe_pro)
        // Admin Portal
        .get_async("/api/admin/overview", routes::admin::overview)
        .get_async("/api/admin/vendors", routes::admin::list_vendors)
        .post_async("/api/admin/vendors", routes::admin::create_vendor)
        .patch_async("/api/admin/vendors/:id", routes::admin::update_vendor)
        .get_async("/api/admin/commissions", routes::admin::list_commissions)
        .post_async("/api/admin/commissions/:id/collect", routes::admin::collect_commission)
        .get_async("/api/admin/subscriptions", routes::admin::list_subscriptions)
        .post_async("/api/admin/subscriptions", routes::admin::create_subscription)
        .get_async("/api/admin/referrals", routes::admin::list_referrals)
        .post_async("/api/admin/referrals/:id/approve", routes::admin::approve_referral)
        .get_async("/api/admin/settings", routes::admin::get_settings)
        .patch_async("/api/admin/settings", routes::admin::update_settings)
        .get_async("/api/admin/payouts", routes::admin::list_payouts)
        .patch_async("/api/admin/payouts/:id", routes::admin::update_payout)
        .get_async("/api/admin/deals", routes::admin::list_deals)
        .post_async("/api/admin/deals", routes::admin::create_deal)
        .patch_async("/api/admin/deals/:id", routes::admin::update_deal)
        .delete_async("/api/admin/deals/:id", routes::admin::delete_deal)
        // Protected Seed Endpoint
        .post_async("/api/admin/seed", routes::seed::seed_database);

    router.run(req, env).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cors_origins_fail_closed_outside_development() {
        assert!(parse_allowed_origins(None, "production").is_empty());
        assert!(parse_allowed_origins(Some(""), "production").is_empty());
        assert!(parse_allowed_origins(Some("   "), "production").is_empty());
        assert_eq!(
            parse_allowed_origins(None, "development"),
            vec!["*".to_string()]
        );
        assert_eq!(
            parse_allowed_origins(Some("https://a.example, https://b.example"), "production"),
            vec!["https://a.example".to_string(), "https://b.example".to_string()]
        );
        assert_eq!(
            parse_allowed_origins(Some("*"), "development"),
            vec!["*".to_string()]
        );
    }
}
