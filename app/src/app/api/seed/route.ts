import { NextResponse } from 'next/server'
import { collection, doc, setDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'

export async function GET() {
    try {
        // ---------------------------------------------------------
        // 1. بيانات المطاعم (Restaurants)
        // ---------------------------------------------------------
        const restaurants = [
            {
                id: 'rest-shami-1',
                name: 'الركن الشامي للشاورما',
                name_ar: 'الركن الشامي للشاورما',
                username: 'alrukn-alshami',
                owner_id: 'owner-1',
                description: 'أفضل شاورما سورية على الأصول',
                cuisine: 'شاورما سورية',
                image_url: 'https://images.unsplash.com/photo-1529144415895-6aaf8be872fb?w=800&q=80',
                rating: 4.8,
                review_count: 320,
                price_level: 2,
                pickup_time: 15,
                is_active: true,
                is_verified: true,
                created_at: new Date().toISOString()
            },
            {
                id: 'rest-burger-2',
                name: 'برجر كينج',
                name_ar: 'برجر كينج',
                username: 'burger-king-1',
                owner_id: 'owner-2',
                description: 'طعم البرجر الأصلي المشوي على اللهب',
                cuisine: 'وجبات سريعة برجر',
                image_url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80',
                rating: 4.5,
                review_count: 550,
                price_level: 3,
                pickup_time: 20,
                is_active: true,
                is_verified: true,
                created_at: new Date().toISOString()
            },
            {
                id: 'rest-pizza-3',
                name: 'بيتزا نابولي',
                name_ar: 'بيتزا نابولي',
                username: 'napoli-pizza',
                owner_id: 'owner-3',
                description: 'البيتزا الإيطالية الأصيلة من الفرن مباشرة',
                cuisine: 'بيتزا إيطالية',
                image_url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&q=80',
                rating: 4.7,
                review_count: 410,
                price_level: 3,
                pickup_time: 30,
                is_active: true,
                is_verified: true,
                created_at: new Date().toISOString()
            },
            {
                id: 'rest-sushi-4',
                name: 'سوشي لاونج',
                name_ar: 'سوشي لاونج',
                username: 'sushi-lounge',
                owner_id: 'owner-4',
                description: 'المطبخ الآسيوي الراقي والماكي الطازج',
                cuisine: 'مطبخ ياباني آسيوي',
                image_url: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=800&q=80',
                rating: 4.9,
                review_count: 210,
                price_level: 4,
                pickup_time: 40,
                is_active: true,
                is_verified: true,
                created_at: new Date().toISOString()
            },
            {
                id: 'rest-coffee-5',
                name: 'كافيه بن وحلا',
                name_ar: 'كافيه بن وحلا',
                username: 'coffee-desserts',
                owner_id: 'owner-5',
                description: 'قهوة مختصة مقطرة وألذ أنواع الكيك',
                cuisine: 'قهوة وحلويات',
                image_url: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&q=80',
                rating: 4.6,
                review_count: 670,
                price_level: 2,
                pickup_time: 10,
                is_active: true,
                is_verified: true,
                created_at: new Date().toISOString()
            }
        ];

        // ---------------------------------------------------------
        // 2. بيانات الوجبات (Menu Items)
        // ---------------------------------------------------------
        const menuItems = [
            // مطعم الشامي
            { id: 'item-1', restaurant_id: 'rest-shami-1', name: 'شاورما دجاج بخبز الصاج', name_ar: 'شاورما دجاج بخبز الصاج', category: 'شاورما', description: 'شاورما دجاج مع ثومية وبطاطس', price_da: 450, available: true, stock_quantity: 50, preparation_time_min: 10 },
            { id: 'item-2', restaurant_id: 'rest-shami-1', name: 'صحن شاورما عربي', name_ar: 'صحن شاورما عربي', category: 'شاورما', description: 'شاورما مقطعة مع صوص الثوم والبطاطس والمخلل', price_da: 700, available: true, stock_quantity: 30, preparation_time_min: 15 },
            { id: 'item-3', restaurant_id: 'rest-shami-1', name: 'شاورما لحم دبل', name_ar: 'شاورما لحم دبل', category: 'شاورما', description: 'شاورما لحم مع طحينة وبصل وبقدونس', price_da: 600, available: true, stock_quantity: 25, preparation_time_min: 12 },

            // برجر كينج
            { id: 'item-4', restaurant_id: 'rest-burger-2', name: 'برجر لحم دبل', name_ar: 'برجر لحم دبل', category: 'برجر', description: 'قطعتين لحم بقر مشوي مع جبنة شيدر وصوص خاص', price_da: 850, available: true, stock_quantity: 40, preparation_time_min: 15 },
            { id: 'item-5', restaurant_id: 'rest-burger-2', name: 'تشيكن كرسبي برجر', name_ar: 'تشيكن كرسبي برجر', category: 'برجر', description: 'صدر دجاج مقرمش مع خس ومايونيز', price_da: 750, available: true, stock_quantity: 35, preparation_time_min: 12 },
            { id: 'item-6', restaurant_id: 'rest-burger-2', name: 'بطاطس مقلية بالجبنة', name_ar: 'بطاطس مقلية بالجبنة', category: 'إضافات', description: 'بطاطس كريسبي غارقة بجبنة الشيدر الذائبة والبيكون المفروم', price_da: 400, available: true, stock_quantity: 60, preparation_time_min: 8 },

            // بيتزا نابولي
            { id: 'item-7', restaurant_id: 'rest-pizza-3', name: 'بيتزا بيبروني', name_ar: 'بيتزا بيبروني', category: 'بيتزا', description: 'بيتزا بصلصة الطماطم وجبنة الموزاريلا مع شرائح البيبروني', price_da: 1200, available: true, stock_quantity: 20, preparation_time_min: 25 },
            { id: 'item-8', restaurant_id: 'rest-pizza-3', name: 'بيتزا مارغريتا', name_ar: 'بيتزا مارغريتا', category: 'بيتزا', description: 'البيتزا الكلاسيكية بصلصة الطماطم، موزاريلا وريحان طازج', price_da: 900, available: true, stock_quantity: 25, preparation_time_min: 20 },
            { id: 'item-9', restaurant_id: 'rest-pizza-3', name: 'مكرونة فيتوتشيني', name_ar: 'مكرونة فيتوتشيني', category: 'باستا', description: 'مكرونة بصلصة الكريمة البيضاء الفطر والدجاج', price_da: 1100, available: true, stock_quantity: 15, preparation_time_min: 20 },

            // سوشي لاونج
            { id: 'item-10', restaurant_id: 'rest-sushi-4', name: 'دراجون رول', name_ar: 'دراجون رول', category: 'سوشي', description: 'لفائف الجمبري المقرمش والأفوكادو مع صوص الترياكي (8 قطع)', price_da: 2500, available: true, stock_quantity: 12, preparation_time_min: 30 },
            { id: 'item-11', restaurant_id: 'rest-sushi-4', name: 'سوشي سلمون', name_ar: 'سوشي سلمون', category: 'سوشي', description: 'نيجيري سلمون طازج (4 قطع)', price_da: 1800, available: true, stock_quantity: 15, preparation_time_min: 20 },
            { id: 'item-12', restaurant_id: 'rest-sushi-4', name: 'نودلز بالخضار', name_ar: 'نودلز بالخضار', category: 'نودلز', description: 'نودلز مقلية على الطريقة الصينية مع الخضار المشكلة وصوص الصويا', price_da: 950, available: true, stock_quantity: 20, preparation_time_min: 15 },

            // كافيه بن وحلا
            { id: 'item-13', restaurant_id: 'rest-coffee-5', name: 'كيكة العسل الروسية', name_ar: 'كيكة العسل الروسية', category: 'حلويات', description: 'طبقات من البسكويت الهش والكريمة الغنية بنكهة العسل', price_da: 600, available: true, stock_quantity: 10, preparation_time_min: 5 },
            { id: 'item-14', restaurant_id: 'rest-coffee-5', name: 'قهوة مختصة (V60)', name_ar: 'قهوة مختصة (V60)', category: 'مشروبات ساخنة', description: 'قهوة بيور مقطرة لمحبي القهوة السوداء من محصول إثيوبي', price_da: 450, available: true, stock_quantity: 100, preparation_time_min: 5 },
            { id: 'item-15', restaurant_id: 'rest-coffee-5', name: 'كابتشينو كراميل', name_ar: 'كابتشينو كراميل', category: 'مشروبات ساخنة', description: 'إسبريسو مع الحليب المبخر ورغوة غنية وصوص الكراميل', price_da: 500, available: true, stock_quantity: 100, preparation_time_min: 5 }
        ];

        // ---------------------------------------------------------
        // 3. رفع البيانات إلى Firebase
        // ---------------------------------------------------------
        console.log(`[Seed] Starting seed process for ${restaurants.length} restaurants and ${menuItems.length} menu items...`);

        // دفع بيانات المطاعم مع تحديد معرّف الوثيقة يدوياً
        for (const r of restaurants) {
            const docRef = doc(collection(db, 'restaurants'), r.id);
            await setDoc(docRef, r);
        }

        // دفع بيانات الوجبات مع تحديد معرّف الوثيقة يدوياً
        for (const m of menuItems) {
            const docRef = doc(collection(db, 'menu_items'), m.id);
            await setDoc(docRef, m);
        }

        console.log(`[Seed] Successfully seeded Firestore!`);

        return NextResponse.json({
            success: true,
            message: 'تم إضافة البيانات التجريبية بنجاح إلى Firebase Firestore!',
            stats: {
                restaurantsAdded: restaurants.length,
                menuItemsAdded: menuItems.length
            }
        });

    } catch (error: any) {
        console.error('[Seed] Error seeding Firestore:', error);
        return NextResponse.json({
            success: false,
            message: 'حدث خطأ أثناء إضافة البيانات.',
            error: error.message
        }, { status: 500 });
    }
}
