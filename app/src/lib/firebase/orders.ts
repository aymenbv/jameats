/**
 * ============================================================
 *  JamEats — Order Pipeline (أنبوب الطلب)
 * ============================================================
 *  هذا الملف هو العمود الفقري لمنع البيع المزدوج.
 *  كل عملية إنشاء طلب تمر عبر Firestore Transaction
 *  لضمان الخصم الذري للمخزون.
 * ============================================================
 */

import {
    collection,
    doc,
    runTransaction,
    onSnapshot,
    query,
    where,
    orderBy,
    serverTimestamp,
    type Unsubscribe,
    getDoc,
    getDocs,
    Timestamp,
} from 'firebase/firestore'
import { db } from './config'
import type { Order, OrderItem, OrderStatus } from '../types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** بيانات العنصر في السلة كما تأتي من CartStore */
export interface CartItemInput {
    menu_item_id: string
    name: string
    quantity: number
    price_da: number
    notes?: string
}

/** بيانات إنشاء الطلب */
export interface CreateOrderInput {
    customer_id: string          // معرّف الطالب (مؤقتاً نستخدم ID عشوائي حتى يتم ربط Auth)
    restaurant_id: string        // معرّف المطعم
    items: CartItemInput[]       // عناصر السلة
    is_delivery: boolean         // استلام أم توصيل
    delivery_location?: {
        lat: number
        lng: number
        address: string
    }
}

/** نتيجة إنشاء الطلب */
export interface CreateOrderResult {
    success: true
    order_id: string
    order_number: number
}

/** أخطاء محددة يمكن للواجهة التعامل معها */
export class InsufficientStockError extends Error {
    public item_name: string
    public available: number
    public requested: number

    constructor(item_name: string, available: number, requested: number) {
        super(`الكمية المطلوبة من "${item_name}" غير متوفرة. المتوفر: ${available}, المطلوب: ${requested}`)
        this.name = 'InsufficientStockError'
        this.item_name = item_name
        this.available = available
        this.requested = requested
    }
}

export class ItemUnavailableError extends Error {
    public item_name: string

    constructor(item_name: string) {
        super(`المنتج "${item_name}" غير متاح حالياً`)
        this.name = 'ItemUnavailableError'
        this.item_name = item_name
    }
}

// ---------------------------------------------------------------------------
// Counter — توليد order_number تسلسلي
// ---------------------------------------------------------------------------

/**
 * يستخدم وثيقة `counters/orders` في Firestore لتوليد رقم طلب
 * تسلسلي فريد عبر Transaction.
 */
async function getNextOrderNumber(
    transaction: Parameters<Parameters<typeof runTransaction>[1]>[0]
): Promise<number> {
    const counterRef = doc(db, 'counters', 'orders')
    const counterSnap = await transaction.get(counterRef)

    let nextNumber: number

    if (!counterSnap.exists()) {
        // أول طلب في النظام — ابدأ من 1001
        nextNumber = 1001
        transaction.set(counterRef, { current: nextNumber })
    } else {
        const current = counterSnap.data().current as number
        nextNumber = current + 1
        transaction.update(counterRef, { current: nextNumber })
    }

    return nextNumber
}

// ---------------------------------------------------------------------------
// createOrder — الدالة الأساسية (Atomic Transaction)
// ---------------------------------------------------------------------------

/**
 * إنشاء طلب جديد مع خصم ذري للمخزون.
 * 
 * ضمانات هذه الدالة:
 * 1. لا يمكن بيع منتج نفد مخزونه (Double Booking Prevention)
 * 2. خصم المخزون والطلب يحدثان في نفس اللحظة (Atomic)
 * 3. إذا فشل أي جزء، يُلغى كل شيء (Rollback)
 * 4. رقم الطلب فريد وتسلسلي
 */
export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const { customer_id, restaurant_id, items, is_delivery, delivery_location } = input

    // التحقق الأولي
    if (!items || items.length === 0) {
        throw new Error('السلة فارغة — لا يمكن إنشاء طلب.')
    }

    if (!restaurant_id) {
        throw new Error('لم يتم تحديد المطعم.')
    }

    // ---- Firestore Transaction ----
    const result = await runTransaction(db, async (transaction) => {

        // ──────────────────────────────────────────────
        // Phase 1: قراءة كل المنتجات المطلوبة + التحقق
        // ──────────────────────────────────────────────
        const itemRefs = items.map(item =>
            doc(db, 'menu_items', item.menu_item_id)
        )

        const itemSnapshots = await Promise.all(
            itemRefs.map(ref => transaction.get(ref))
        )

        // التحقق من كل منتج
        for (let i = 0; i < items.length; i++) {
            const snap = itemSnapshots[i]
            const cartItem = items[i]

            if (!snap.exists()) {
                throw new Error(`المنتج "${cartItem.name}" غير موجود في قاعدة البيانات.`)
            }

            const data = snap.data()

            // التحقق من حالة التوفر
            if (!data.available) {
                throw new ItemUnavailableError(cartItem.name)
            }

            // التحقق من المخزون الكافي
            const currentStock = data.stock_quantity as number
            if (currentStock < cartItem.quantity) {
                throw new InsufficientStockError(
                    cartItem.name,
                    currentStock,
                    cartItem.quantity
                )
            }
        }

        // ──────────────────────────────────────────────
        // Phase 2: توليد رقم الطلب
        // ──────────────────────────────────────────────
        const orderNumber = await getNextOrderNumber(transaction)

        // ──────────────────────────────────────────────
        // Phase 3: خصم المخزون ذرياً لكل منتج
        // ──────────────────────────────────────────────
        for (let i = 0; i < items.length; i++) {
            const snap = itemSnapshots[i]
            const cartItem = items[i]
            const currentStock = snap.data()!.stock_quantity as number
            const newStock = currentStock - cartItem.quantity

            transaction.update(itemRefs[i], {
                stock_quantity: newStock,
                // إذا نفد المخزون بالكامل، نُعطّل المنتج تلقائياً
                ...(newStock === 0 ? { available: false } : {}),
            })
        }

        // ──────────────────────────────────────────────
        // Phase 4: حساب المجموع وإنشاء وثيقة الطلب
        // ──────────────────────────────────────────────
        const total_da = items.reduce(
            (sum, item) => sum + item.price_da * item.quantity,
            0
        )

        const orderItems: OrderItem[] = items.map(item => ({
            menu_item_id: item.menu_item_id,
            name: item.name,
            quantity: item.quantity,
            price_da: item.price_da,
            notes: item.notes,
        }))

        const now = new Date().toISOString()
        const orderRef = doc(collection(db, 'orders'))

        const orderData = {
            order_number: orderNumber,
            customer_id,
            restaurant_id,
            status: 'pending' as OrderStatus,
            items: orderItems,
            total_da,
            is_delivery,
            ...(delivery_location ? { delivery_location } : {}),
            created_at: now,
            updated_at: now,
        }

        transaction.set(orderRef, orderData)

        return {
            order_id: orderRef.id,
            order_number: orderNumber,
        }
    })

    console.log(`[OrderPipeline] ✅ Order #${result.order_number} created (ID: ${result.order_id})`)

    return {
        success: true,
        order_id: result.order_id,
        order_number: result.order_number,
    }
}

// ---------------------------------------------------------------------------
// updateOrderStatus — تحديث حالة الطلب (للمطبخ)
// ---------------------------------------------------------------------------

/** الانتقالات المسموحة بين حالات الطلب */
const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
    pending: ['accepted'],
    accepted: ['cooking'],
    cooking: ['ready'],
    ready: ['delivered'],
    delivered: [],
}

/**
 * تحديث حالة الطلب مع التحقق من صحة الانتقال.
 * تُستخدم من لوحة المطبخ.
 */
export async function updateOrderStatus(
    orderId: string,
    newStatus: OrderStatus
): Promise<void> {
    await runTransaction(db, async (transaction) => {
        const orderRef = doc(db, 'orders', orderId)
        const orderSnap = await transaction.get(orderRef)

        if (!orderSnap.exists()) {
            throw new Error('الطلب غير موجود.')
        }

        const currentStatus = orderSnap.data().status as OrderStatus
        const allowedNext = VALID_TRANSITIONS[currentStatus]

        if (!allowedNext.includes(newStatus)) {
            throw new Error(
                `لا يمكن الانتقال من "${currentStatus}" إلى "${newStatus}". ` +
                `الانتقالات المسموحة: ${allowedNext.join(', ') || 'لا يوجد'}`
            )
        }

        transaction.update(orderRef, {
            status: newStatus,
            updated_at: new Date().toISOString(),
        })
    })

    console.log(`[OrderPipeline] 📋 Order ${orderId} → ${newStatus}`)
}

// ---------------------------------------------------------------------------
// subscribeToOrder — الاستماع اللحظي لطلب واحد
// ---------------------------------------------------------------------------

/**
 * الاستماع اللحظي لتغييرات طلب واحد.
 * يُستخدم في SmartCartBubble لتتبع حالة الطلب.
 * 
 * @returns دالة Unsubscribe لإيقاف الاستماع
 */
export function subscribeToOrder(
    orderId: string,
    onUpdate: (order: Order) => void,
    onError?: (error: Error) => void
): Unsubscribe {
    const orderRef = doc(db, 'orders', orderId)

    return onSnapshot(
        orderRef,
        (snap) => {
            if (snap.exists()) {
                onUpdate({ id: snap.id, ...snap.data() } as Order)
            }
        },
        (error) => {
            console.error('[OrderPipeline] Snapshot error:', error)
            onError?.(error)
        }
    )
}

// ---------------------------------------------------------------------------
// subscribeToKitchenOrders — الاستماع اللحظي لطلبات المطبخ
// ---------------------------------------------------------------------------

/**
 * الاستماع اللحظي لجميع الطلبات النشطة لمطعم معين.
 * يُستخدم في لوحة المطبخ (/vendor/kitchen).
 * 
 * @returns دالة Unsubscribe لإيقاف الاستماع
 */
export function subscribeToKitchenOrders(
    restaurantId: string,
    onUpdate: (orders: Order[]) => void,
    onError?: (error: Error) => void
): Unsubscribe {
    const ordersQuery = query(
        collection(db, 'orders'),
        where('restaurant_id', '==', restaurantId),
        where('status', 'in', ['pending', 'accepted', 'cooking', 'ready']),
        orderBy('created_at', 'asc')
    )

    return onSnapshot(
        ordersQuery,
        (snapshot) => {
            const orders = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data(),
            })) as Order[]
            onUpdate(orders)
        },
        (error) => {
            console.error('[OrderPipeline] Kitchen snapshot error:', error)
            onError?.(error)
        }
    )
}
