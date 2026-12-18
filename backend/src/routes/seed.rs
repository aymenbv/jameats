use crate::auth::{constant_time_eq, read_env_text, require_role};
use crate::db::{
    get_db, iso_plus_secs, js_f64, js_i64, js_opt_i64, js_opt_str, js_str, now_iso, query_param,
};
use crate::error::{json_ok, ApiError, ApiResult};
use crate::models::UserRole;
use serde::{Deserialize, Serialize};
use worker::{Cors, D1Database, D1PreparedStatement, Env, Request, Response, RouteContext};

#[derive(Debug, Deserialize)]
struct CountRow {
    count: i64,
}

#[derive(Debug, Serialize)]
struct SeedStats {
    users: usize,
    restaurants: usize,
    menu_items: usize,
    flash_deals: usize,
    orders: usize,
    commissions: usize,
    subscriptions: usize,
    referrals: usize,
}

#[derive(Debug, Serialize)]
struct SeedResponse {
    success: bool,
    message: &'static str,
    stats: SeedStats,
}

struct SeedUser {
    id: &'static str,
    phone: &'static str,
    name: &'static str,
    role: &'static str,
    referral_code: &'static str,
}

struct SeedRestaurant {
    id: &'static str,
    owner_id: &'static str,
    name: &'static str,
    username: &'static str,
    description: &'static str,
    cuisine: &'static str,
    image_url: &'static str,
    phone: &'static str,
    address: &'static str,
    wilaya: &'static str,
    latitude: f64,
    longitude: f64,
    working_hours: &'static str,
    delivery_radius_km: f64,
    delivery_price_da: i64,
    free_delivery_min_da: Option<i64>,
    commission_rate: f64,
    subscription_tier: &'static str,
    rating: f64,
    review_count: i64,
    pickup_time: i64,
    price_level: i64,
}

struct SeedMenuItem {
    id: &'static str,
    restaurant_id: &'static str,
    name: &'static str,
    description: &'static str,
    category: &'static str,
    price_da: i64,
    discount_price_da: Option<i64>,
    stock_quantity: i64,
    preparation_time_min: i64,
}

struct SeedFlashDeal {
    id: &'static str,
    restaurant_id: &'static str,
    title: &'static str,
    description: &'static str,
    discount_percent: i64,
    image_url: &'static str,
    ends_in_secs: i64,
}

struct SeedOrder {
    id: &'static str,
    order_number: i64,
    customer_id: &'static str,
    restaurant_id: &'static str,
    status: &'static str,
    items_json: &'static str,
    subtotal_da: i64,
    delivery_fee_da: i64,
    total_da: i64,
    delivery_location_json: &'static str,
    delivery_notes: &'static str,
}

struct SeedSubscription {
    id: &'static str,
    restaurant_id: &'static str,
    starts_at: String,
    ends_at: String,
}

struct SeedReferral {
    id: &'static str,
    referrer_id: &'static str,
    referred_id: &'static str,
    reward_label: &'static str,
    status: &'static str,
}

const SEED_USERS: &[SeedUser] = &[
    SeedUser {
        id: "admin-1",
        phone: "+213555100001",
        name: "مدير JamEats",
        role: "admin",
        referral_code: "JEADMIN",
    },
    SeedUser {
        id: "owner-1",
        phone: "+213555100002",
        name: "أحمد الشامي",
        role: "vendor",
        referral_code: "JEV0001",
    },
    SeedUser {
        id: "owner-2",
        phone: "+213555100003",
        name: "ياسين برغري",
        role: "vendor",
        referral_code: "JEV0002",
    },
    SeedUser {
        id: "owner-3",
        phone: "+213555100004",
        name: "كريم نابولي",
        role: "vendor",
        referral_code: "JEV0003",
    },
    SeedUser {
        id: "owner-4",
        phone: "+213555100005",
        name: "سفيان سوشي",
        role: "vendor",
        referral_code: "JEV0004",
    },
    SeedUser {
        id: "owner-5",
        phone: "+213555100006",
        name: "نبيل بن وحلا",
        role: "vendor",
        referral_code: "JEV0005",
    },
    SeedUser {
        id: "customer-demo",
        phone: "+213555100007",
        name: "أمينة بن علي",
        role: "customer",
        referral_code: "JEC0001",
    },
];

const SEED_RESTAURANTS: &[SeedRestaurant] = &[
    SeedRestaurant {
        id: "rest-shami-1",
        owner_id: "owner-1",
        name: "الركن الشامي للشاورما",
        username: "alrukn-alshami",
        description: "أفضل شاورما سورية على الأصول",
        cuisine: "شاورما سورية",
        image_url: "https://images.unsplash.com/photo-1529144415895-6aaf8be872fb?w=800&q=80",
        phone: "+213555200001",
        address: "شارع ديدوش مراد، الجزائر العاصمة",
        wilaya: "الجزائر",
        latitude: 36.7538,
        longitude: 3.0588,
        working_hours: "10:00 - 23:00",
        delivery_radius_km: 10.0,
        delivery_price_da: 200,
        free_delivery_min_da: Some(2500),
        commission_rate: 5.0,
        subscription_tier: "free",
        rating: 4.8,
        review_count: 320,
        pickup_time: 15,
        price_level: 2,
    },
    SeedRestaurant {
        id: "rest-burger-2",
        owner_id: "owner-2",
        name: "برجر كينج",
        username: "burger-king-1",
        description: "طعم البرجر الأصلي المشوي على اللهب",
        cuisine: "وجبات سريعة برجر",
        image_url: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80",
        phone: "+213555200002",
        address: "حي حسيبة بن بوعلي، الجزائر العاصمة",
        wilaya: "الجزائر",
        latitude: 36.7371,
        longitude: 3.0403,
        working_hours: "11:00 - 00:00",
        delivery_radius_km: 12.0,
        delivery_price_da: 250,
        free_delivery_min_da: Some(3000),
        commission_rate: 5.0,
        subscription_tier: "free",
        rating: 4.5,
        review_count: 550,
        pickup_time: 20,
        price_level: 3,
    },
    SeedRestaurant {
        id: "rest-pizza-3",
        owner_id: "owner-3",
        name: "بيتزا نابولي",
        username: "napoli-pizza",
        description: "البيتزا الإيطالية الأصيلة من الفرن مباشرة",
        cuisine: "بيتزا إيطالية",
        image_url: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&q=80",
        phone: "+213555200003",
        address: "حي القبة، الجزائر العاصمة",
        wilaya: "الجزائر",
        latitude: 36.7689,
        longitude: 3.0492,
        working_hours: "11:00 - 23:30",
        delivery_radius_km: 10.0,
        delivery_price_da: 250,
        free_delivery_min_da: Some(3500),
        commission_rate: 0.0,
        subscription_tier: "pro",
        rating: 4.7,
        review_count: 410,
        pickup_time: 30,
        price_level: 3,
    },
    SeedRestaurant {
        id: "rest-sushi-4",
        owner_id: "owner-4",
        name: "سوشي لاونج",
        username: "sushi-lounge",
        description: "المطبخ الآسيوي الراقي والماكي الطازج",
        cuisine: "مطبخ ياباني آسيوي",
        image_url: "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=800&q=80",
        phone: "+213555200004",
        address: "حي الأبيار، الجزائر العاصمة",
        wilaya: "الجزائر",
        latitude: 36.7626,
        longitude: 3.0369,
        working_hours: "12:00 - 23:00",
        delivery_radius_km: 15.0,
        delivery_price_da: 300,
        free_delivery_min_da: Some(5000),
        commission_rate: 0.0,
        subscription_tier: "pro",
        rating: 4.9,
        review_count: 210,
        pickup_time: 40,
        price_level: 4,
    },
    SeedRestaurant {
        id: "rest-coffee-5",
        owner_id: "owner-5",
        name: "كافيه بن وحلا",
        username: "coffee-desserts",
        description: "قهوة مختصة مقطرة وألذ أنواع الكيك",
        cuisine: "قهوة وحلويات",
        image_url: "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&q=80",
        phone: "+213555200005",
        address: "حي الحيدرة، الجزائر العاصمة",
        wilaya: "الجزائر",
        latitude: 36.7712,
        longitude: 3.0301,
        working_hours: "08:00 - 22:00",
        delivery_radius_km: 8.0,
        delivery_price_da: 200,
        free_delivery_min_da: Some(2000),
        commission_rate: 5.0,
        subscription_tier: "free",
        rating: 4.6,
        review_count: 670,
        pickup_time: 10,
        price_level: 2,
    },
];

const SEED_MENU_ITEMS: &[SeedMenuItem] = &[
    SeedMenuItem { id: "item-1", restaurant_id: "rest-shami-1", name: "شاورما دجاج بخبز الصاج", description: "شاورما دجاج مع ثومية وبطاطس", category: "شاورما", price_da: 450, discount_price_da: Some(225), stock_quantity: 50, preparation_time_min: 10 },
    SeedMenuItem { id: "item-2", restaurant_id: "rest-shami-1", name: "صحن شاورما عربي", description: "شاورما مقطعة مع صوص الثوم والبطاطس والمخلل", category: "شاورما", price_da: 700, discount_price_da: Some(350), stock_quantity: 30, preparation_time_min: 15 },
    SeedMenuItem { id: "item-3", restaurant_id: "rest-shami-1", name: "شاورما لحم دبل", description: "شاورما لحم مع طحينة وبصل وبقدونس", category: "شاورما", price_da: 600, discount_price_da: Some(300), stock_quantity: 25, preparation_time_min: 12 },
    SeedMenuItem { id: "item-4", restaurant_id: "rest-burger-2", name: "برجر لحم دبل", description: "قطعتين لحم بقر مشوي مع جبنة شيدر وصوص خاص", category: "برجر", price_da: 850, discount_price_da: None, stock_quantity: 40, preparation_time_min: 15 },
    SeedMenuItem { id: "item-5", restaurant_id: "rest-burger-2", name: "تشيكن كرسبي برجر", description: "صدر دجاج مقرمش مع خس ومايونيز", category: "برجر", price_da: 750, discount_price_da: None, stock_quantity: 35, preparation_time_min: 12 },
    SeedMenuItem { id: "item-6", restaurant_id: "rest-burger-2", name: "بطاطس مقلية بالجبنة", description: "بطاطس كريسبي غارقة بجبنة الشيدر الذائبة والبيكون المفروم", category: "إضافات", price_da: 400, discount_price_da: None, stock_quantity: 60, preparation_time_min: 8 },
    SeedMenuItem { id: "item-7", restaurant_id: "rest-pizza-3", name: "بيتزا بيبروني", description: "بيتزا بصلصة الطماطم وجبنة الموزاريلا مع شرائح البيبروني", category: "بيتزا", price_da: 1200, discount_price_da: None, stock_quantity: 20, preparation_time_min: 25 },
    SeedMenuItem { id: "item-8", restaurant_id: "rest-pizza-3", name: "بيتزا مارغريتا", description: "البيتزا الكلاسيكية بصلصة الطماطم، موزاريلا وريحان طازج", category: "بيتزا", price_da: 900, discount_price_da: None, stock_quantity: 25, preparation_time_min: 20 },
    SeedMenuItem { id: "item-9", restaurant_id: "rest-pizza-3", name: "مكرونة فيتوتشيني", description: "مكرونة بصلصة الكريمة البيضاء الفطر والدجاج", category: "باستا", price_da: 1100, discount_price_da: None, stock_quantity: 15, preparation_time_min: 20 },
    SeedMenuItem { id: "item-10", restaurant_id: "rest-sushi-4", name: "دراجون رول", description: "لفائف الجمبري المقرمش والأفوكادو مع صوص الترياكي (8 قطع)", category: "سوشي", price_da: 2500, discount_price_da: Some(2000), stock_quantity: 12, preparation_time_min: 30 },
    SeedMenuItem { id: "item-11", restaurant_id: "rest-sushi-4", name: "سوشي سلمون", description: "نيجيري سلمون طازج (4 قطع)", category: "سوشي", price_da: 1800, discount_price_da: Some(1440), stock_quantity: 15, preparation_time_min: 20 },
    SeedMenuItem { id: "item-12", restaurant_id: "rest-sushi-4", name: "نودلز بالخضار", description: "نودلز مقلية على الطريقة الصينية مع الخضار المشكلة وصوص الصويا", category: "نودلز", price_da: 950, discount_price_da: Some(760), stock_quantity: 20, preparation_time_min: 15 },
    SeedMenuItem { id: "item-13", restaurant_id: "rest-coffee-5", name: "كيكة العسل الروسية", description: "طبقات من البسكويت الهش والكريمة الغنية بنكهة العسل", category: "حلويات", price_da: 600, discount_price_da: None, stock_quantity: 10, preparation_time_min: 5 },
    SeedMenuItem { id: "item-14", restaurant_id: "rest-coffee-5", name: "قهوة مختصة (V60)", description: "قهوة بيور مقطرة لمحبي القهوة السوداء من محصول إثيوبي", category: "مشروبات ساخنة", price_da: 450, discount_price_da: None, stock_quantity: 100, preparation_time_min: 5 },
    SeedMenuItem { id: "item-15", restaurant_id: "rest-coffee-5", name: "كابتشينو كراميل", description: "إسبريسو مع الحليب المبخر ورغوة غنية وصوص الكراميل", category: "مشروبات ساخنة", price_da: 500, discount_price_da: None, stock_quantity: 100, preparation_time_min: 5 },
];

const SEED_FLASH_DEALS: &[SeedFlashDeal] = &[
    SeedFlashDeal {
        id: "deal-1",
        restaurant_id: "rest-shami-1",
        title: "خصم 50% على الشاورما",
        description: "عرض محدود على شاورما الدجاج بخبز الصاج",
        discount_percent: 50,
        image_url: "https://images.unsplash.com/photo-1529144415895-6aaf8be872fb?w=800&q=80",
        ends_in_secs: 6 * 3600,
    },
    SeedFlashDeal {
        id: "deal-2",
        restaurant_id: "rest-sushi-4",
        title: "خصم 20% على السوشي",
        description: "تشكيلة سوشي طازجة بخصم خاص ليوم واحد",
        discount_percent: 20,
        image_url: "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=800&q=80",
        ends_in_secs: 24 * 3600,
    },
];

const SEED_ORDERS: &[SeedOrder] = &[
    SeedOrder {
        id: "order-1",
        order_number: 1001,
        customer_id: "customer-demo",
        restaurant_id: "rest-shami-1",
        status: "delivered",
        items_json: r#"[{"menu_item_id":"item-1","name":"شاورما دجاج بخبز الصاج","quantity":2,"price_da":450},{"menu_item_id":"item-2","name":"صحن شاورما عربي","quantity":1,"price_da":700}]"#,
        subtotal_da: 1600,
        delivery_fee_da: 200,
        total_da: 1800,
        delivery_location_json: r#"{"lat":36.7538,"lng":3.0588,"address":"حي باب الزوار، الجزائر العاصمة"}"#,
        delivery_notes: "يرجى الاتصال عند الوصول",
    },
    SeedOrder {
        id: "order-2",
        order_number: 1002,
        customer_id: "customer-demo",
        restaurant_id: "rest-pizza-3",
        status: "pending",
        items_json: r#"[{"menu_item_id":"item-7","name":"بيتزا بيبروني","quantity":1,"price_da":1200},{"menu_item_id":"item-8","name":"بيتزا مارغريتا","quantity":1,"price_da":900}]"#,
        subtotal_da: 2100,
        delivery_fee_da: 250,
        total_da: 2350,
        delivery_location_json: r#"{"lat":36.7538,"lng":3.0588,"address":"حي باب الزوار، الجزائر العاصمة"}"#,
        delivery_notes: "بدون بصل",
    },
];

async fn is_seed_authorized(req: &Request, env: &Env, db: &D1Database) -> ApiResult<bool> {
    if require_role(req, env, &[UserRole::Admin]).is_ok() {
        return Ok(true);
    }

    if let Some(expected) = read_env_text(env, "SEED_SECRET") {
        if let Ok(Some(provided)) = req.headers().get("x-seed-secret") {
            if constant_time_eq(provided.trim().as_bytes(), expected.as_bytes()) {
                return Ok(true);
            }
        }
    }

    let environment = read_env_text(env, "ENVIRONMENT").unwrap_or_default();
    if environment == "development" {
        let row = db
            .prepare("SELECT COUNT(*) AS count FROM restaurants")
            .first::<CountRow>(None)
            .await?;
        if row.map(|r| r.count).unwrap_or(0) == 0 {
            return Ok(true);
        }
    }

    Ok(false)
}

async fn seed_database_impl(req: &Request, env: &Env) -> ApiResult<SeedResponse> {
    let db = get_db(env)?;
    if !is_seed_authorized(req, env, &db).await? {
        return Err(ApiError::forbidden(
            "Seed requires an admin token, a valid x-seed-secret header, or an empty database in development",
        ));
    }

    let environment = read_env_text(env, "ENVIRONMENT").unwrap_or_default();
    let force = matches!(
        query_param(req, "force").as_deref().map(str::trim),
        Some("1") | Some("true") | Some("yes")
    ) || (environment == "development"
        && matches!(
            read_env_text(env, "SEED_FORCE").as_deref().map(str::trim),
            Some("1") | Some("true") | Some("yes")
        ));
    let admin_email = read_env_text(env, "ADMIN_EMAILS").and_then(|raw| {
        raw.split(',')
            .map(str::trim)
            .find(|value| !value.is_empty())
            .map(str::to_string)
    });

    let now = now_iso();
    let now_ms = worker::Date::now().as_millis() as f64;
    let mut statements: Vec<D1PreparedStatement> = Vec::new();

    // Users: safe INSERT OR IGNORE by default so re-seeding never clobbers existing rows.
    let users_sql = if force {
        "INSERT INTO users \
           (id, phone, email, name, role, avatar_url, loyalty_points, order_count, preferences, referral_code, referred_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, NULL, 0, 0, '{}', ?, NULL, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           phone = excluded.phone, \
           email = COALESCE(excluded.email, users.email), \
           name = excluded.name, \
           role = excluded.role, \
           referral_code = excluded.referral_code, \
           updated_at = excluded.updated_at"
    } else {
        "INSERT OR IGNORE INTO users \
           (id, phone, email, name, role, avatar_url, loyalty_points, order_count, preferences, referral_code, referred_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, NULL, 0, 0, '{}', ?, NULL, ?, ?)"
    };
    for user in SEED_USERS {
        let email = if user.id == "admin-1" {
            admin_email.as_deref()
        } else {
            None
        };
        statements.push(
            db.prepare(users_sql)
                .bind(&[
                    js_str(user.id),
                    js_str(user.phone),
                    js_opt_str(email),
                    js_str(user.name),
                    js_str(user.role),
                    js_str(user.referral_code),
                    js_str(&now),
                    js_str(&now),
                ])?,
        );
    }
    if !force {
        if let Some(email) = admin_email.as_deref() {
            statements.push(
                db.prepare(
                    "UPDATE OR IGNORE users SET email = ?1, updated_at = ?2 \
                     WHERE id = 'admin-1' AND (email IS NULL OR email = '')",
                )
                .bind(&[js_str(email), js_str(&now)])?,
            );
        }
    }

    // Restaurants: INSERT OR IGNORE by default preserves admin moderation (is_active/is_verified).
    let restaurants_sql = if force {
        "INSERT INTO restaurants \
           (id, owner_id, name, name_ar, username, description, cuisine, image_url, cover_url, \
            phone, address, wilaya, latitude, longitude, working_hours, \
            is_active, is_verified, delivery_enabled, delivery_radius_km, delivery_price_da, \
            free_delivery_min_da, delivery_zones, panic_mode, panic_until, commission_rate, \
            subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, \
                 ?, ?, ?, ?, ?, ?, \
                 1, 1, 1, ?, ?, \
                 ?, '[]', 0, NULL, ?, \
                 ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           owner_id = excluded.owner_id, \
           name = excluded.name, \
           name_ar = excluded.name_ar, \
           username = excluded.username, \
           description = excluded.description, \
           cuisine = excluded.cuisine, \
           image_url = excluded.image_url, \
           phone = excluded.phone, \
           address = excluded.address, \
           wilaya = excluded.wilaya, \
           latitude = excluded.latitude, \
           longitude = excluded.longitude, \
           working_hours = excluded.working_hours, \
           is_active = excluded.is_active, \
           is_verified = excluded.is_verified, \
           delivery_enabled = excluded.delivery_enabled, \
           delivery_radius_km = excluded.delivery_radius_km, \
           delivery_price_da = excluded.delivery_price_da, \
           free_delivery_min_da = excluded.free_delivery_min_da, \
           delivery_zones = excluded.delivery_zones, \
           panic_mode = excluded.panic_mode, \
           panic_until = excluded.panic_until, \
           commission_rate = excluded.commission_rate, \
           subscription_tier = excluded.subscription_tier, \
           rating = excluded.rating, \
           review_count = excluded.review_count, \
           pickup_time = excluded.pickup_time, \
           price_level = excluded.price_level, \
           updated_at = excluded.updated_at"
    } else {
        "INSERT OR IGNORE INTO restaurants \
           (id, owner_id, name, name_ar, username, description, cuisine, image_url, cover_url, \
            phone, address, wilaya, latitude, longitude, working_hours, \
            is_active, is_verified, delivery_enabled, delivery_radius_km, delivery_price_da, \
            free_delivery_min_da, delivery_zones, panic_mode, panic_until, commission_rate, \
            subscription_tier, rating, review_count, pickup_time, price_level, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, \
                 ?, ?, ?, ?, ?, ?, \
                 1, 1, 1, ?, ?, \
                 ?, '[]', 0, NULL, ?, \
                 ?, ?, ?, ?, ?, ?, ?)"
    };
    for r in SEED_RESTAURANTS {
        statements.push(
            db.prepare(restaurants_sql)
                .bind(&[
                    js_str(r.id),
                    js_str(r.owner_id),
                    js_str(r.name),
                    js_str(r.name),
                    js_str(r.username),
                    js_str(r.description),
                    js_str(r.cuisine),
                    js_str(r.image_url),
                    js_str(r.phone),
                    js_str(r.address),
                    js_str(r.wilaya),
                    js_f64(r.latitude),
                    js_f64(r.longitude),
                    js_str(r.working_hours),
                    js_f64(r.delivery_radius_km),
                    js_i64(r.delivery_price_da),
                    js_opt_i64(r.free_delivery_min_da),
                    js_f64(r.commission_rate),
                    js_str(r.subscription_tier),
                    js_f64(r.rating),
                    js_i64(r.review_count),
                    js_i64(r.pickup_time),
                    js_i64(r.price_level),
                    js_str(&now),
                    js_str(&now),
                ])?,
        );
    }

    let menu_items_sql = if force {
        "INSERT INTO menu_items \
           (id, restaurant_id, name, name_ar, description, description_ar, price_da, discount_price_da, image_url, category, available, stock_quantity, preparation_time_min, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, 1, ?, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           restaurant_id = excluded.restaurant_id, \
           name = excluded.name, \
           name_ar = excluded.name_ar, \
           description = excluded.description, \
           price_da = excluded.price_da, \
           discount_price_da = excluded.discount_price_da, \
           category = excluded.category, \
           available = excluded.available, \
           stock_quantity = excluded.stock_quantity, \
           preparation_time_min = excluded.preparation_time_min, \
           updated_at = excluded.updated_at"
    } else {
        "INSERT OR IGNORE INTO menu_items \
           (id, restaurant_id, name, name_ar, description, description_ar, price_da, discount_price_da, image_url, category, available, stock_quantity, preparation_time_min, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, 1, ?, ?, ?, ?)"
    };
    for item in SEED_MENU_ITEMS {
        statements.push(
            db.prepare(menu_items_sql)
                .bind(&[
                    js_str(item.id),
                    js_str(item.restaurant_id),
                    js_str(item.name),
                    js_str(item.name),
                    js_str(item.description),
                    js_i64(item.price_da),
                    js_opt_i64(item.discount_price_da),
                    js_str(item.category),
                    js_i64(item.stock_quantity),
                    js_i64(item.preparation_time_min),
                    js_str(&now),
                    js_str(&now),
                ])?,
        );
    }
    if !force {
        // Fill missing seeded flash-deal discounts on existing DBs without overwriting edits.
        for item in SEED_MENU_ITEMS {
            if let Some(discount) = item.discount_price_da {
                statements.push(
                    db.prepare(
                        "UPDATE menu_items SET discount_price_da = ?1, updated_at = ?2 \
                         WHERE id = ?3 AND discount_price_da IS NULL",
                    )
                    .bind(&[js_i64(discount), js_str(&now), js_str(item.id)])?,
                );
            }
        }
    }

    let flash_deals_sql = if force {
        "INSERT INTO flash_deals \
           (id, restaurant_id, title, title_ar, description, discount_percent, image_url, starts_at, ends_at, is_active, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           restaurant_id = excluded.restaurant_id, \
           title = excluded.title, \
           title_ar = excluded.title_ar, \
           description = excluded.description, \
           discount_percent = excluded.discount_percent, \
           image_url = excluded.image_url, \
           starts_at = excluded.starts_at, \
           ends_at = excluded.ends_at, \
           is_active = excluded.is_active"
    } else {
        "INSERT OR IGNORE INTO flash_deals \
           (id, restaurant_id, title, title_ar, description, discount_percent, image_url, starts_at, ends_at, is_active, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)"
    };
    for deal in SEED_FLASH_DEALS {
        let ends_at = iso_plus_secs(now_ms, deal.ends_in_secs);
        statements.push(
            db.prepare(flash_deals_sql)
                .bind(&[
                    js_str(deal.id),
                    js_str(deal.restaurant_id),
                    js_str(deal.title),
                    js_str(deal.title),
                    js_str(deal.description),
                    js_i64(deal.discount_percent),
                    js_str(deal.image_url),
                    js_str(&now),
                    js_str(&ends_at),
                    js_str(&now),
                ])?,
        );
    }

    // Orders: INSERT OR IGNORE by default preserves status/moderation changes on existing orders.
    let orders_sql = if force {
        "INSERT INTO orders \
           (id, order_number, customer_id, restaurant_id, status, items_json, subtotal_da, delivery_fee_da, discount_da, total_da, is_delivery, delivery_location_json, delivery_notes, cancellation_reason, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?, NULL, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           order_number = excluded.order_number, \
           customer_id = excluded.customer_id, \
           restaurant_id = excluded.restaurant_id, \
           status = excluded.status, \
           items_json = excluded.items_json, \
           subtotal_da = excluded.subtotal_da, \
           delivery_fee_da = excluded.delivery_fee_da, \
           discount_da = excluded.discount_da, \
           total_da = excluded.total_da, \
           is_delivery = excluded.is_delivery, \
           delivery_location_json = excluded.delivery_location_json, \
           delivery_notes = excluded.delivery_notes, \
           cancellation_reason = excluded.cancellation_reason, \
           created_at = excluded.created_at, \
           updated_at = excluded.updated_at"
    } else {
        "INSERT OR IGNORE INTO orders \
           (id, order_number, customer_id, restaurant_id, status, items_json, subtotal_da, delivery_fee_da, discount_da, total_da, is_delivery, delivery_location_json, delivery_notes, cancellation_reason, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?, NULL, ?, ?)"
    };
    for order in SEED_ORDERS {
        statements.push(
            db.prepare(orders_sql)
                .bind(&[
                    js_str(order.id),
                    js_i64(order.order_number),
                    js_str(order.customer_id),
                    js_str(order.restaurant_id),
                    js_str(order.status),
                    js_str(order.items_json),
                    js_i64(order.subtotal_da),
                    js_i64(order.delivery_fee_da),
                    js_i64(order.total_da),
                    js_str(order.delivery_location_json),
                    js_str(order.delivery_notes),
                    js_str(&now),
                    js_str(&now),
                ])?,
        );
    }

    // Commission for the delivered sample order (5% of 1800 DZD = 90 DZD).
    let commission_sql = if force {
        "INSERT INTO commissions \
           (id, restaurant_id, order_id, order_total_da, commission_rate, amount_da, is_paid, paid_at, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           restaurant_id = excluded.restaurant_id, \
           order_id = excluded.order_id, \
           order_total_da = excluded.order_total_da, \
           commission_rate = excluded.commission_rate, \
           amount_da = excluded.amount_da, \
           is_paid = excluded.is_paid, \
           paid_at = excluded.paid_at, \
           created_at = excluded.created_at"
    } else {
        "INSERT OR IGNORE INTO commissions \
           (id, restaurant_id, order_id, order_total_da, commission_rate, amount_da, is_paid, paid_at, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)"
    };
    statements.push(
        db.prepare(commission_sql)
            .bind(&[
                js_str("comm-1"),
                js_str("rest-shami-1"),
                js_str("order-1"),
                js_i64(1800),
                js_f64(5.0),
                js_i64(90),
                js_str(&now),
            ])?,
    );

    let sub_ends_at = iso_plus_secs(now_ms, 30 * 24 * 3600);
    let subscriptions = [
        SeedSubscription {
            id: "sub-1",
            restaurant_id: "rest-pizza-3",
            starts_at: now.clone(),
            ends_at: sub_ends_at.clone(),
        },
        SeedSubscription {
            id: "sub-2",
            restaurant_id: "rest-sushi-4",
            starts_at: now.clone(),
            ends_at: sub_ends_at.clone(),
        },
    ];
    for sub in &subscriptions {
        if force {
            // Respect idx_subscriptions_one_active before activating the seeded PRO row.
            statements.push(
                db.prepare(
                    "UPDATE subscriptions SET status = 'expired' \
                     WHERE restaurant_id = ?1 AND status = 'active' AND id != ?2",
                )
                .bind(&[js_str(sub.restaurant_id), js_str(sub.id)])?,
            );
            statements.push(
                db.prepare(
                    "INSERT INTO subscriptions \
                       (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
                     VALUES (?, ?, 'pro', 5000, 'active', ?, ?, ?) \
                     ON CONFLICT(id) DO UPDATE SET \
                       restaurant_id = excluded.restaurant_id, \
                       tier = excluded.tier, \
                       price_da = excluded.price_da, \
                       status = excluded.status, \
                       starts_at = excluded.starts_at, \
                       ends_at = excluded.ends_at, \
                       created_at = excluded.created_at",
                )
                .bind(&[
                    js_str(sub.id),
                    js_str(sub.restaurant_id),
                    js_str(&sub.starts_at),
                    js_str(&sub.ends_at),
                    js_str(&now),
                ])?,
            );
        } else {
            statements.push(
                db.prepare(
                    "INSERT OR IGNORE INTO subscriptions \
                       (id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at) \
                     VALUES (?, ?, 'pro', 5000, 'active', ?, ?, ?)",
                )
                .bind(&[
                    js_str(sub.id),
                    js_str(sub.restaurant_id),
                    js_str(&sub.starts_at),
                    js_str(&sub.ends_at),
                    js_str(&now),
                ])?,
            );
        }
    }

    let referrals = [
        SeedReferral {
            id: "ref-1",
            referrer_id: "owner-1",
            referred_id: "owner-5",
            reward_label: "شهر عمولة مجانية",
            status: "pending",
        },
        SeedReferral {
            id: "ref-2",
            referrer_id: "owner-2",
            referred_id: "owner-4",
            reward_label: "شهر عمولة مجانية",
            status: "pending",
        },
    ];
    let referral_sql = if force {
        "INSERT INTO referrals \
           (id, referrer_id, referrer_role, referred_id, reward_type, reward_label, status, reward_claimed_at, created_at) \
         VALUES (?, ?, 'vendor', ?, 'commission_free_month', ?, ?, NULL, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           referrer_id = excluded.referrer_id, \
           referrer_role = excluded.referrer_role, \
           referred_id = excluded.referred_id, \
           reward_type = excluded.reward_type, \
           reward_label = excluded.reward_label, \
           status = excluded.status, \
           reward_claimed_at = excluded.reward_claimed_at, \
           created_at = excluded.created_at"
    } else {
        "INSERT OR IGNORE INTO referrals \
           (id, referrer_id, referrer_role, referred_id, reward_type, reward_label, status, reward_claimed_at, created_at) \
         VALUES (?, ?, 'vendor', ?, 'commission_free_month', ?, ?, NULL, ?)"
    };
    for referral in &referrals {
        statements.push(
            db.prepare(referral_sql)
                .bind(&[
                    js_str(referral.id),
                    js_str(referral.referrer_id),
                    js_str(referral.referred_id),
                    js_str(referral.reward_label),
                    js_str(referral.status),
                    js_str(&now),
                ])?,
        );
    }

    // Keep the order counter ahead of the seeded orders without ever lowering it.
    statements.push(
        db.prepare(
            "INSERT INTO counters (name, value) VALUES ('orders', 1002) \
             ON CONFLICT(name) DO UPDATE SET \
               value = CASE WHEN value < excluded.value THEN excluded.value ELSE value END",
        ),
    );

    db.batch(statements).await?;

    Ok(SeedResponse {
        success: true,
        message: "تم إضافة البيانات التجريبية بنجاح إلى Cloudflare D1",
        stats: SeedStats {
            users: SEED_USERS.len(),
            restaurants: SEED_RESTAURANTS.len(),
            menu_items: SEED_MENU_ITEMS.len(),
            flash_deals: SEED_FLASH_DEALS.len(),
            orders: SEED_ORDERS.len(),
            commissions: 1,
            subscriptions: 2,
            referrals: 2,
        },
    })
}

pub async fn seed_database(req: Request, ctx: RouteContext<Cors>) -> worker::Result<Response> {
    match seed_database_impl(&req, &ctx.env).await {
        Ok(body) => json_ok(&body, 200, &ctx.data),
        Err(err) => err.into_response(&ctx.data),
    }
}
