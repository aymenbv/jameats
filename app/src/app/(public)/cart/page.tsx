'use client'

import { useCartStore, useOrderTrackingStore } from '@/lib/stores'
import { createOrder, subscribeToOrder, InsufficientStockError, ItemUnavailableError } from '@/lib/firebase/orders'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import { ArrowRight, ShoppingBag, Plus, Minus, ReceiptText, Loader2, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'

// ---------------------------------------------------------------------------
// Order Status Types
// ---------------------------------------------------------------------------
type CheckoutState = 'idle' | 'confirming' | 'processing' | 'success' | 'error'

interface CheckoutError {
    type: 'stock' | 'unavailable' | 'generic'
    message: string
    item_name?: string
    available?: number
}

export default function CartPage() {
    const { items, updateQuantity, getTotal, clearCart } = useCartStore()
    const { setActiveOrder } = useOrderTrackingStore()
    const router = useRouter()
    const total = getTotal()
    const containerRef = useRef<HTMLDivElement>(null)

    // Checkout state
    const [checkoutState, setCheckoutState] = useState<CheckoutState>('idle')
    const [checkoutError, setCheckoutError] = useState<CheckoutError | null>(null)
    const [createdOrderNumber, setCreatedOrderNumber] = useState<number | null>(null)

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.1, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [items.length])

    // ------------------------------------------------------------------
    // handleCheckout — ربط زر التأكيد بـ createOrder()
    // ------------------------------------------------------------------
    const handleCheckout = async () => {
        if (items.length === 0) return

        // مرحلة التأكيد — عرض نافذة التأكيد أولاً
        if (checkoutState === 'idle') {
            setCheckoutState('confirming')
            setCheckoutError(null)
            return
        }

        // إلغاء التأكيد
        if (checkoutState === 'confirming') {
            // المستخدم أكد — ننتقل للمعالجة
        }

        setCheckoutState('processing')
        setCheckoutError(null)

        try {
            // استخراج restaurant_id من أول عنصر في السلة
            const restaurantId = items[0]?.menu_item?.restaurant_id
            if (!restaurantId) {
                throw new Error('لم يتم تحديد المطعم. يرجى إعادة إضافة العناصر.')
            }

            // إنشاء الطلب عبر Transaction الذرية
            const result = await createOrder({
                customer_id: 'guest-' + Date.now(), // مؤقت حتى يتم ربط Auth
                restaurant_id: restaurantId,
                items: items.map(item => ({
                    menu_item_id: item.menu_item_id,
                    name: item.name,
                    quantity: item.quantity,
                    price_da: item.price_da,
                    notes: item.notes,
                })),
                is_delivery: false, // الاستلام الذاتي هو الوضع الافتراضي
            })

            setCreatedOrderNumber(result.order_number)
            setCheckoutState('success')

            // الاستماع اللحظي للطلب الجديد وتحديث SmartCartBubble
            const unsubscribe = subscribeToOrder(result.order_id, (order) => {
                setActiveOrder(order)
                // إذا تم التسليم، نوقف الاستماع
                if (order.status === 'delivered') {
                    unsubscribe()
                }
            })

            // تفريغ السلة بعد النجاح
            clearCart()

            // الانتقال للصفحة الرئيسية بعد 3 ثوانٍ
            setTimeout(() => {
                router.push('/')
            }, 3000)

        } catch (error: any) {
            console.error('[Checkout] Error:', error)

            if (error instanceof InsufficientStockError) {
                setCheckoutError({
                    type: 'stock',
                    message: error.message,
                    item_name: error.item_name,
                    available: error.available,
                })
            } else if (error instanceof ItemUnavailableError) {
                setCheckoutError({
                    type: 'unavailable',
                    message: error.message,
                    item_name: error.item_name,
                })
            } else {
                setCheckoutError({
                    type: 'generic',
                    message: error.message || 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
                })
            }

            setCheckoutState('error')
        }
    }

    const handleCancelCheckout = () => {
        setCheckoutState('idle')
        setCheckoutError(null)
    }

    // ------------------------------------------------------------------
    // Empty Cart State
    // ------------------------------------------------------------------
    if (items.length === 0 && checkoutState !== 'success') {
        return (
            <div ref={containerRef} className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <div className="animate-item w-32 h-32 bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] flex items-center justify-center mb-6 shadow-[var(--shadow-sm)]">
                    <ShoppingBag size={48} className="text-[var(--text-muted)]" strokeWidth={1} />
                </div>
                <h2 className="animate-item text-3xl font-bold font-drama italic tracking-tight mb-2">سلتك فارغة</h2>
                <p className="animate-item text-[var(--text-muted)] text-sm font-medium tracking-wide mb-10">المذاق الرفيع في انتظارك، تصفح قوائمنا النخبوية.</p>
                <Link href="/" className="animate-item btn-primary text-sm uppercase tracking-widest w-full max-w-xs shadow-[var(--shadow-md)]">
                    اكتشف المطاعم
                </Link>
            </div>
        )
    }

    // ------------------------------------------------------------------
    // Success State — بعد إنشاء الطلب بنجاح
    // ------------------------------------------------------------------
    if (checkoutState === 'success') {
        return (
            <div ref={containerRef} className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <div className="animate-item w-32 h-32 bg-emerald-500/10 border-2 border-emerald-500/30 rounded-[2rem] flex items-center justify-center mb-6 shadow-[var(--shadow-sm)]">
                    <CheckCircle2 size={48} className="text-emerald-500" strokeWidth={1.5} />
                </div>
                <h2 className="animate-item text-3xl font-bold font-drama italic tracking-tight mb-2 text-emerald-600 dark:text-emerald-400">
                    تم تأكيد طلبك!
                </h2>
                <p className="animate-item text-[var(--text-muted)] text-sm font-medium tracking-wide mb-3">
                    رقم الطلب
                </p>
                <div className="animate-item bg-[var(--surface)] border border-[var(--border)] rounded-[1.5rem] px-8 py-4 mb-8 shadow-[var(--shadow-sm)]">
                    <span className="text-4xl font-bold font-drama text-[var(--primary)]" dir="ltr">
                        #{createdOrderNumber}
                    </span>
                </div>
                <p className="animate-item text-[var(--text-muted)] text-xs font-medium tracking-wide mb-10">
                    يمكنك متابعة حالة طلبك من الفقاعة الذكية. سيتم تحويلك تلقائياً...
                </p>
                <Link href="/" className="animate-item btn-primary text-sm uppercase tracking-widest w-full max-w-xs shadow-[var(--shadow-md)]">
                    العودة للرئيسية
                </Link>
            </div>
        )
    }

    // ------------------------------------------------------------------
    // Main Cart View
    // ------------------------------------------------------------------
    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)]">
            {/* Header (Cinematic) */}
            <div className="sticky top-0 z-30 glass px-6 py-5 border-b border-[var(--border-light)] transform-gpu animate-item">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/" className="p-2.5 rounded-full bg-[var(--background)] border border-[var(--border)] transition-colors hover:bg-[var(--surface)] shadow-sm">
                            <ArrowRight size={20} className="text-[var(--text-primary)]" />
                        </Link>
                        <div>
                            <h1 className="text-xl font-bold font-drama tracking-tight">قائمة مشترياتك</h1>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">{items.length} أصناف</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Error Banner */}
            {checkoutState === 'error' && checkoutError && (
                <div className="mx-6 mt-4 animate-item">
                    <div className={`card p-4 border-2 flex gap-4 items-start ${
                        checkoutError.type === 'stock'
                            ? 'border-amber-500/30 bg-amber-500/5'
                            : 'border-red-500/30 bg-red-500/5'
                    }`}>
                        <div className={`p-2 rounded-xl shrink-0 ${
                            checkoutError.type === 'stock'
                                ? 'bg-amber-500/10 text-amber-600'
                                : 'bg-red-500/10 text-red-600'
                        }`}>
                            {checkoutError.type === 'stock' ? (
                                <AlertTriangle size={20} />
                            ) : (
                                <XCircle size={20} />
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <h4 className="font-bold text-sm mb-1">
                                {checkoutError.type === 'stock'
                                    ? 'الكمية غير كافية'
                                    : checkoutError.type === 'unavailable'
                                        ? 'منتج غير متاح'
                                        : 'خطأ في الطلب'
                                }
                            </h4>
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                {checkoutError.message}
                            </p>
                            {checkoutError.type === 'stock' && checkoutError.available !== undefined && (
                                <p className="text-xs font-bold text-amber-600 dark:text-amber-400 mt-2">
                                    💡 يرجى تقليل الكمية إلى {checkoutError.available} أو أقل
                                </p>
                            )}
                        </div>
                        <button
                            onClick={() => { setCheckoutError(null); setCheckoutState('idle') }}
                            className="p-1.5 rounded-full hover:bg-[var(--background)] transition-colors shrink-0"
                        >
                            <XCircle size={16} className="text-[var(--text-muted)]" />
                        </button>
                    </div>
                </div>
            )}

            {/* Cart Items */}
            <div className="px-6 py-6 space-y-4">
                {items.map((item) => (
                    <div key={item.menu_item_id} className="animate-item card p-4 flex gap-4 items-center group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)]">
                        {item.menu_item?.image_url && (
                            <div className="relative w-20 h-20 rounded-[1.2rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm group-hover:shadow-md transition-shadow">
                                <Image src={item.menu_item.image_url} alt={item.name} fill className="object-cover group-hover:scale-110 transition-transform duration-500" />
                            </div>
                        )}

                        <div className="flex-1 min-w-0 py-1">
                            <h3 className="font-bold text-base tracking-tight truncate group-hover:text-[var(--primary)] transition-colors">{item.name}</h3>
                            <p className="text-[var(--text-muted)] font-medium text-xs mt-1 mb-2">{item.price_da} دج للقطعة</p>
                            <p className="text-[var(--text-primary)] font-bold text-sm tracking-wide">{(item.price_da * item.quantity).toLocaleString()} دج</p>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex flex-col items-center justify-between h-20 bg-[var(--background)] rounded-full p-1.5 border border-[var(--border)]">
                            <button
                                onClick={() => updateQuantity(item.menu_item_id, item.quantity + 1)}
                                disabled={checkoutState === 'processing'}
                                className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--primary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm disabled:opacity-50"
                            >
                                <Plus size={14} strokeWidth={3} />
                            </button>
                            <span className="font-bold text-sm text-[var(--text-primary)]">{item.quantity}</span>
                            <button
                                onClick={() => updateQuantity(item.menu_item_id, item.quantity - 1)}
                                disabled={checkoutState === 'processing'}
                                className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--text-secondary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm disabled:opacity-50"
                            >
                                <Minus size={14} strokeWidth={3} />
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            {/* Summary */}
            <div className="px-6 py-4 animate-item">
                <div className="card p-6 bg-[var(--surface)] border-[var(--border)] relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--primary-soft)] rounded-full blur-3xl -z-10" />

                    <div className="flex items-center gap-2 mb-6 pb-4 border-b border-[var(--border)]">
                        <ReceiptText size={20} className="text-[var(--primary)]" />
                        <span className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-widest">تفاصيل الفاتورة الدقيقة</span>
                    </div>

                    <div className="space-y-4 mb-6 relative z-10">
                        <div className="flex justify-between text-sm font-medium text-[var(--text-secondary)]">
                            <span>القيمة الإجمالية للأصناف</span>
                            <span className="tracking-wide">{total.toLocaleString()} دج</span>
                        </div>
                        <div className="flex justify-between text-sm font-medium text-[var(--text-secondary)]">
                            <span>نوع الطلب</span>
                            <span className="tracking-wide text-[var(--primary)] font-bold">استلام ذاتي 🏃</span>
                        </div>
                    </div>

                    <div className="p-4 bg-[var(--background)] rounded-[1rem] border border-[var(--border)] flex justify-between items-center relative z-10 transition-colors hover:border-[var(--primary-light)]">
                        <span className="font-bold text-sm tracking-wide">الإجمالي المستحق</span>
                        <span className="text-2xl font-bold font-drama italic text-[var(--primary)] text-left" dir="ltr">{total.toLocaleString()} DZD</span>
                    </div>
                </div>
            </div>

            {/* Checkout Buttons */}
            <div className="px-6 py-4 animate-item space-y-3">
                {checkoutState === 'confirming' ? (
                    <>
                        {/* Confirmation dialog inline */}
                        <div className="card p-5 border-2 border-[var(--primary)]/30 bg-[var(--primary-soft)]">
                            <p className="text-sm font-bold text-center mb-4">هل تريد تأكيد الطلب؟</p>
                            <p className="text-xs text-[var(--text-muted)] text-center mb-5">
                                سيتم خصم الكمية من المخزون فوراً. لا يمكن التراجع بعد التأكيد.
                            </p>
                            <div className="flex gap-3">
                                <button
                                    onClick={handleCheckout}
                                    className="flex-1 btn-primary py-3.5 text-sm uppercase tracking-widest shadow-[var(--shadow-lg)]"
                                >
                                    ✅ نعم، أكّد الطلب
                                </button>
                                <button
                                    onClick={handleCancelCheckout}
                                    className="flex-1 btn-secondary py-3.5 text-sm uppercase tracking-widest"
                                >
                                    إلغاء
                                </button>
                            </div>
                        </div>
                    </>
                ) : (
                    <button
                        onClick={handleCheckout}
                        disabled={checkoutState === 'processing'}
                        className="w-full btn-primary py-4 text-sm uppercase tracking-widest shadow-[var(--shadow-lg)] disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                    >
                        {checkoutState === 'processing' ? (
                            <>
                                <Loader2 size={20} className="animate-spin" />
                                <span>جاري تأكيد الطلب...</span>
                            </>
                        ) : checkoutState === 'error' ? (
                            <span>إعادة المحاولة</span>
                        ) : (
                            <span>تأكيد الطلب</span>
                        )}
                    </button>
                )}
            </div>
        </div>
    )
}
