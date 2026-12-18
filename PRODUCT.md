# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: Algerian diners (customers) using JamEats to find local restaurants and order food for pickup or delivery, then track the order live.

Secondary: restaurant owners and kitchen staff running day-to-day operations (kitchen queue, menu/stock, delivery zones, earnings), and platform admins overseeing vendors, commissions, subscriptions, referrals, and platform settings.

## Product Purpose

JamEats is an Arabic-first food-ordering PWA for Algeria. It lets diners discover local restaurants, browse menus, place pickup or delivery orders in DZD, and follow order status in real time. Restaurants use an integrated vendor portal to manage orders, menus, stock, delivery settings, and earnings; admins use an admin portal to manage vendors, commissions, subscriptions, referrals, and platform settings.

The brand promise is speed and convenience: “ماتزيدش تضيع وقتك” (“don’t waste your time”) and “اطلب واستلم” (“order and pick up”). Success means diners complete orders with minimal friction and see accurate status, while vendors and admins share the same authoritative order, stock, and commission state.

## Positioning

An Algeria-first, Arabic RTL food-ordering PWA that combines pickup and delivery ordering with real-time kitchen/order tracking and built-in restaurant and admin operations (menu/stock, delivery zones, commissions, Pro subscriptions, payouts).

## Operating Context

- Market: Algeria, with seed data and addresses centered on Algiers; currency is Algerian dinar (DZD / دج); phone numbers use the +213 country code.
- Language and direction: Arabic RTL interface; product copy uses Algerian Arabic/dialect voice.
- Surfaces: mobile-first installable PWA with customer routes (home, search, restaurant, cart, orders, profile, login), vendor portal (`/vendor/*`), and admin portal (`/admin/*`).
- Order workflow: customer order is `pending`, then vendor transitions through `accepted` → `cooking` → `ready` → `delivered`, with `cancelled` allowed from active states. Customers can cancel while `pending` or `accepted`.
- Pickup and delivery: restaurants may enable delivery; checkout chooses pickup (استلام ذاتي) or delivery (توصيل) when available, with delivery fee, optional free-delivery threshold, radius, and delivery zones. Stock is decremented atomically at order creation.
- Real-time sync: customer order tracking and vendor kitchen updates use order events from a Durable Object (`OrderHub`) via WebSocket and polling fallback.
- Vendor operations: kitchen queue, panic mode, menu CRUD (availability, stock, price/discount, prep time), delivery settings, earnings by week/month/year, payout requests, and Pro subscription activation (0% commission).
- Admin operations: overview KPIs, vendor approval/suspension/commission editing, commission collection, subscription listing/creation, referral approval, and platform settings.
- Auth: phone OTP (+213 normalization, rate-limited, 6-digit code) and Google OAuth; JWT sessions with `customer`, `vendor`, and `admin` roles. New sign-ups can choose customer or vendor, never admin.

## Capabilities and Constraints

- Customer capabilities: home catalog and flash deals, category filtering, Arabic-normalized search over restaurants and menu items, restaurant detail and menu, single-restaurant cart persisted locally, pickup/delivery checkout with delivery address and notes, order creation with server-side price/stock validation, active/history order lists, live status tracking, cancel/reorder actions, profile editing, order count and loyalty points display, favorites, dark/light theme toggle, PWA manifest/service worker/offline page.
- Vendor capabilities and constraints: role-guarded `/api/vendor/*` routes; kitchen orders and status transitions; panic mode; menu CRUD; delivery enablement, fee, radius, free-delivery threshold, and zones; restaurant settings and deletion; earnings summaries; payout requests checked against available balance; Pro subscription at configured `pro_plan_price_da` (default 5,000 DZD) sets commission to 0%.
- Admin capabilities and constraints: role-guarded `/api/admin/*` routes; platform overview; vendor verification/activation/suspension and commission-rate overrides; commission collection; subscription management; referral approval; platform settings (default commission 5%, Pro plan price 5,000 DZD, customer referral reward 500 DZD, vendor referral free month, maintenance mode, support phone); seed endpoint protected by admin auth/secret.
- Technical constraints: Next.js 16 / React 19 static-export PWA (`app/out`) served by a Rust Cloudflare Worker; Cloudflare D1 SQLite for data and a Durable Object (`OrderHub`) for real-time order events; `/api/*` routes handled by the Worker before static assets.
- Terminology: `pending`, `accepted`, `cooking`, `ready`, `delivered`, `cancelled`; `customer`, `vendor`, `admin`; `free` / `pro` subscription tiers; `flash deals`; `panic mode`; DZD / دج.
- Open/undecided operational facts: production config sets `ALLOW_DEV_OTP=false` and repo does not contain Google OAuth credentials or an SMS provider integration, so production OTP delivery needs an external SMS gateway or Google OAuth configuration; `ALLOWED_ORIGINS` is `*` in `backend/wrangler.toml` and must be narrowed for production. No in-app online payment capture is implemented; checkout ends at order confirmation.

## Brand Commitments

- Name: JamEats (Arabic product references and PWA manifest use “JamEats” and “اطلب واستلم”).
- Voice: Algerian Arabic / dialect, direct and time-saving — e.g., “ماتزيدش تضيع وقتك” and “منصة طلب الطعام الجزائرية”.
- Identity constraints: Arabic RTL, Algeria/Algiers context, DZD pricing, +213 phone format.
- Existing app assets: PWA icons under `app/public/icons/`, manifest at `app/public/manifest.json`, existing visual explorations under `di/stitch/`.

## Evidence on Hand

- Seeded catalog in `backend/src/routes/seed.rs`: 5 Algiers restaurants, 15 menu items, 2 flash deals, 2 orders, and demo users covering admin, vendor, and customer roles.
- Database schema and migrations in `backend/migrations/` (`0001_init.sql`, `0002_google_auth.sql`).
- Existing visual explorations in `di/stitch/` (multiple named concepts, including Arabic home/menu/order screens).
- Implementation and verification notes in `odd/tasks/rust-cloudflare-backend.md` (Rust/Cloudflare migration, D1/Durable Objects, auth, and flow wiring).
- No real customer testimonials, press, case studies, or production analytics data are present in the repository; do not fabricate them.

## Product Principles

- Minimize friction for diners: fast discovery, clear ordering choices, and truthful order status (“ماتزيدش تضيع وقتك”).
- Keep order, stock, kitchen, and commission state authoritative and synchronized across customer, vendor, and admin surfaces.
- Be Arabic-first and Algeria-specific: RTL, DZD, +213 phones, and local restaurant context.
- Respect role boundaries and operational controls across customer, vendor, and admin flows.
- Extend the existing product and data contracts instead of contradicting them; preserve existing evidence and open decisions rather than inventing facts.
