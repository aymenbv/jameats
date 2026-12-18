'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import { ArrowRight, ShoppingBag, Plus, Minus, ReceiptText, Loader2, AlertTriangle, CheckCircle2, XCircle, MapPin, LocateFixed, StickyNote, X } from 'lucide-react'
import { ApiError, createOrderApi, fetchMe, fetchRestaurantDetail, setStoredToken } from '@/lib/api/client'
import { computeFlashDiscount } from '@/lib/flashDeals'
import { effectiveUnitPrice, formatDa } from '@/lib/format'
import { useCartStore, useOrderTrackingStore, useUserStore } from '@/lib/stores'
import type { FlashDeal, MenuItem, Order } from '@/lib/types'
import { WhatsAppPhoneVerify } from '@/components/WhatsAppPhoneVerify'

// ---------------------------------------------------------------------------
// Checkout Types
// ---------------------------------------------------------------------------
type CheckoutState = 'idle' | 'confirming' | 'processing' | 'success' | 'error'

interface CheckoutError {
    type: 'stock' | 'unavailable' | 'restaurant' | 'auth' | 'phone' | 'delivery' | 'maintenance' | 'flash' | 'generic'
    message: string
    item_name?: string
    available?: number
}

const ERROR_TITLES: Record<CheckoutError['type'], string> = {
    stock: 'الكمية غير كافية',
    unavailable: 'منتج غير متاح',
    restaurant: 'المطعم غير متاح حالياً',
    auth: 'يجب تسجيل الدخول',
    phone: 'مطلوب توثيق رقم الهاتف',
    delivery: 'تعذر إتمام التوصيل',
    maintenance: 'المنصة في وضع الصيانة',
    flash: 'انتهى العرض السريع',
    generic: 'خطأ في الطلب',
}

export default function CartPage() {
    const items = useCartStore((state) => state.items)
    const restaurant = useCartStore((state) => state.restaurant)
    const updateQuantity = useCartStore((state) => state.updateQuantity)
    const clearCart = useCartStore((state) => state.clearCart)
    const isAuthenticated = useUserStore((state) => state.isAuthenticated)
    const user = useUserStore((state) => state.user)
    const setUser = useUserStore((state) => state.setUser)
    const setActiveOrder = useOrderTrackingStore((state) => state.setActiveOrder)
    const hasVerifiedPhone = Boolean(user?.phone?.trim())
    const router = useRouter()

    const containerRef = useRef<HTMLDivElement>(null)

    // Hydration
    const [hydrated, setHydrated] = useState(false)

    // Checkout state
    const [checkoutState, setCheckoutState] = useState<CheckoutState>('idle')
    const [checkoutError, setCheckoutError] = useState<CheckoutError | null>(null)
    const [createdOrder, setCreatedOrder] = useState<Order | null>(null)
    const [isDelivery, setIsDelivery] = useState(false)
    const [deliveryAddress, setDeliveryAddress] = useState('')
    const [deliveryNotes, setDeliveryNotes] = useState('')
    const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null)
    const [gpsLoading, setGpsLoading] = useState(false)
    const [gpsError, setGpsError] = useState<string | null>(null)
    const [selectedZoneId, setSelectedZoneId] = useState('')
    const [freshMenuItems, setFreshMenuItems] = useState<MenuItem[]>([])
    const [activeDeals, setActiveDeals] = useState<FlashDeal[]>([])
    const [dealsRefreshKey, setDealsRefreshKey] = useState(0)

    const cartRestaurantId = restaurant?.id ?? items[0]?.menu_item?.restaurant_id ?? null
    const hasCartItems = items.length > 0

    useEffect(() => {
        let active = true
        const maybeFinish = () => {
            if (!active) return
            if (useCartStore.persist.hasHydrated() && useUserStore.persist.hasHydrated()) {
                setHydrated(true)
            }
        }

        maybeFinish()
        const unsubCart = useCartStore.persist.onFinishHydration(maybeFinish)
        const unsubUser = useUserStore.persist.onFinishHydration(maybeFinish)

        if (!useCartStore.persist.hasHydrated()) void useCartStore.persist.rehydrate()
        if (!useUserStore.persist.hasHydrated()) void useUserStore.persist.rehydrate()
        maybeFinish()

        const fallback = window.setTimeout(() => {
            if (active) setHydrated(true)
        }, 300)

        return () => {
            active = false
            window.clearTimeout(fallback)
            unsubCart()
            unsubUser()
        }
    }, [])

    useEffect(() => {
        if (!hydrated || !cartRestaurantId || !hasCartItems) {
            setFreshMenuItems([])
            setActiveDeals([])
            return
        }
        let cancelled = false
        void fetchRestaurantDetail(cartRestaurantId)
            .then((res) => {
                if (cancelled) return
                setFreshMenuItems(res.menu_items ?? [])
                setActiveDeals(res.active_deals ?? [])
            })
            .catch(() => {
                // Keep the last known quote; checkout revalidates against live backend prices.
            })
        return () => {
            cancelled = true
        }
    }, [hydrated, cartRestaurantId, hasCartItems, dealsRefreshKey])

    useEffect(() => {
        if (!hydrated || !isAuthenticated || hasVerifiedPhone) return
        let cancelled = false
        void fetchMe()
            .then((res) => {
                if (!cancelled) setUser(res.user)
            })
            .catch(() => {
                // Keep current session state; checkout handles auth errors explicitly.
            })
        return () => {
            cancelled = true
        }
    }, [hydrated, isAuthenticated, hasVerifiedPhone, setUser])

    const activeZones = useMemo(
        () => (restaurant?.delivery_zones ?? []).filter((zone) => zone.active),
        [restaurant]
    )
    const hasActiveZones = activeZones.length > 0
    const deliveryAvailable = Boolean(restaurant?.delivery_enabled)

    useEffect(() => {
        if (!deliveryAvailable) {
            setIsDelivery(false)
            setSelectedZoneId('')
        }
    }, [deliveryAvailable])

    useEffect(() => {
        if (!hasActiveZones) {
            setSelectedZoneId('')
            return
        }
        setSelectedZoneId((current) =>
            activeZones.some((zone) => zone.id === current) ? current : activeZones[0]?.id ?? ''
        )
    }, [activeZones, hasActiveZones])

    const deliverySelected = isDelivery && deliveryAvailable
    const selectedZone =
        deliverySelected && hasActiveZones
            ? activeZones.find((zone) => zone.id === selectedZoneId) ?? activeZones[0]
            : null

    const effectiveMenuById = useMemo(() => {
        const map = new Map<string, MenuItem>()
        for (const cartItem of items) {
            if (cartItem.menu_item) map.set(cartItem.menu_item_id, cartItem.menu_item)
        }
        for (const menuItem of freshMenuItems) map.set(menuItem.id, menuItem)
        return map
    }, [items, freshMenuItems])

    const flashDiscountDa = useMemo(() => {
        const requestedTotals = new Map<string, number>()
        const itemOrder: string[] = []
        for (const item of items) {
            if (!requestedTotals.has(item.menu_item_id)) itemOrder.push(item.menu_item_id)
            requestedTotals.set(
                item.menu_item_id,
                (requestedTotals.get(item.menu_item_id) ?? 0) + item.quantity
            )
        }
        return computeFlashDiscount(requestedTotals, itemOrder, effectiveMenuById, activeDeals)
    }, [items, effectiveMenuById, activeDeals])

    const subtotal = items.reduce((sum, item) => {
        const liveItem = effectiveMenuById.get(item.menu_item_id)
        const unitPrice = liveItem
            ? effectiveUnitPrice(liveItem.price_da, liveItem.discount_price_da)
            : item.price_da
        return sum + unitPrice * item.quantity
    }, 0)
    const netSubtotal = Math.max(0, subtotal - flashDiscountDa)

    const baseDeliveryFee = deliverySelected
        ? hasActiveZones
            ? Math.max(0, selectedZone?.fee_da ?? 0)
            : Math.max(0, restaurant?.delivery_price_da ?? 0)
        : 0
    const freeDeliveryRaw = restaurant?.free_delivery_min_da
    const freeDeliveryMinDa =
        typeof freeDeliveryRaw === 'number' && freeDeliveryRaw > 0 ? freeDeliveryRaw : 0
    const qualifiesFreeDelivery =
        deliverySelected && freeDeliveryMinDa > 0 && netSubtotal >= freeDeliveryMinDa
    const deliveryFee = deliverySelected ? (qualifiesFreeDelivery ? 0 : baseDeliveryFee) : 0
    const grandTotal = netSubtotal + deliveryFee
    const selectedZoneMinOrderRaw = selectedZone?.min_order_da
    const minOrderDa =
        deliverySelected &&
        hasActiveZones &&
        typeof selectedZoneMinOrderRaw === 'number' &&
        selectedZoneMinOrderRaw > 0
            ? selectedZoneMinOrderRaw
            : 0
    const belowMinOrder = minOrderDa > 0 && netSubtotal < minOrderDa
    const trimmedAddress = deliveryAddress.trim()

    useEffect(() => {
        if (!hydrated) return
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.1, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [items.length, hydrated])

    const resetTransientError = () => {
        if (checkoutState === 'error') {
            setCheckoutState('idle')
            setCheckoutError(null)
        }
    }

    const handleDetectLocation = () => {
        if (gpsLoading || checkoutState === 'processing') return
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
            setGpsError('المتصفح لا يدعم تحديد الموقع الجغرافي.')
            return
        }
        setGpsLoading(true)
        setGpsError(null)
        resetTransientError()
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const lat = Number(position.coords.latitude.toFixed(6))
                const lng = Number(position.coords.longitude.toFixed(6))
                if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
                    setGpsCoords({ lat, lng })
                    setGpsError(null)
                } else {
                    setGpsError('تعذر الحصول على إحداثيات صالحة لموقعك.')
                }
                setGpsLoading(false)
            },
            (err) => {
                if (err.code === err.PERMISSION_DENIED) {
                    setGpsError('تم رفض إذن الموقع. يمكنك متابعة الطلب بكتابة العنوان فقط.')
                } else if (err.code === err.TIMEOUT) {
                    setGpsError('انتهت مهلة تحديد الموقع. حاول مجدداً أو اكتفِ بكتابة العنوان.')
                } else {
                    setGpsError('تعذر تحديد موقعك حالياً. يمكنك المتابعة بكتابة العنوان.')
                }
                setGpsLoading(false)
            },
            { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
        )
    }

    const validateCheckout = (): CheckoutError | null => {
        if (items.length === 0) {
            return { type: 'generic', message: 'سلتك فارغة.' }
        }
        const restaurantId = restaurant?.id ?? items[0]?.menu_item?.restaurant_id
        if (!restaurantId) {
            return { type: 'generic', message: 'لم يتم تحديد المطعم. يرجى إعادة إضافة العناصر.' }
        }
        if (isAuthenticated && !hasVerifiedPhone) {
            return {
                type: 'phone',
                message: 'يجب توثيق رقم هاتفك عبر واتساب قبل تأكيد الطلب.',
            }
        }
        if (deliverySelected) {
            if (!restaurant?.delivery_enabled) {
                return { type: 'delivery', message: 'خدمة التوصيل غير مفعلة لهذا المطعم حالياً.' }
            }
            if (hasActiveZones && !selectedZone) {
                return { type: 'delivery', message: 'يرجى اختيار منطقة التوصيل.' }
            }
            if (!trimmedAddress) {
                return { type: 'delivery', message: 'يرجى إدخال عنوان التوصيل قبل تأكيد الطلب.' }
            }
            if (belowMinOrder && selectedZone && minOrderDa > 0) {
                return {
                    type: 'delivery',
                    message: `الحد الأدنى للطلب في منطقة '${selectedZone.name}' هو ${formatDa(minOrderDa)}`,
                }
            }
        }
        return null
    }

    // ------------------------------------------------------------------
    // handleCheckout — create order via Rust API
    // ------------------------------------------------------------------
    const handleCheckout = async () => {
        if (items.length === 0 || checkoutState === 'processing') return

        if (!isAuthenticated) {
            router.push('/login?next=/cart')
            return
        }

        if (checkoutState === 'idle') {
            const validationError = validateCheckout()
            if (validationError) {
                setCheckoutError(validationError)
                setCheckoutState('error')
                return
            }
            setCheckoutState('confirming')
            setCheckoutError(null)
            return
        }

        if (checkoutState === 'confirming' || checkoutState === 'error') {
            const validationError = validateCheckout()
            if (validationError) {
                setCheckoutError(validationError)
                setCheckoutState('error')
                return
            }
        }

        setCheckoutState('processing')
        setCheckoutError(null)

        try {
            const restaurantId = restaurant?.id ?? items[0]?.menu_item?.restaurant_id
            if (!restaurantId) {
                throw new Error('لم يتم تحديد المطعم. يرجى إعادة إضافة العناصر.')
            }

            const addressPayload = deliverySelected
                ? hasActiveZones && selectedZone
                    ? `${selectedZone.name} - ${trimmedAddress}`
                    : trimmedAddress
                : ''
            const trimmedNotes = deliveryNotes.trim()

            const res = await createOrderApi({
                restaurant_id: restaurantId,
                items: items.map((item) => ({
                    menu_item_id: item.menu_item_id,
                    quantity: item.quantity,
                    ...(item.notes ? { notes: item.notes } : {}),
                })),
                is_delivery: deliverySelected,
                ...(deliverySelected
                    ? {
                        delivery_location: {
                            lat: gpsCoords?.lat ?? 0,
                            lng: gpsCoords?.lng ?? 0,
                            address: addressPayload,
                        },
                    }
                    : {}),
                ...(trimmedNotes ? { delivery_notes: trimmedNotes } : {}),
                expected_discount_da: flashDiscountDa,
            })

            const order = res.order
            setCreatedOrder(order)
            setActiveOrder(order)
            clearCart()
            setCheckoutState('success')
            router.push(`/orders?order=${order.id}`)
        } catch (error) {
            console.error('[Checkout] Error:', error)

            if (error instanceof ApiError) {
                const details = error.details ?? {}
                let type: CheckoutError['type'] = 'generic'
                if (error.code === 'INSUFFICIENT_STOCK') {
                    type = 'stock'
                } else if (error.code === 'ITEM_UNAVAILABLE') {
                    type = 'unavailable'
                } else if (
                    error.code === 'RESTAURANT_UNAVAILABLE' ||
                    error.code === 'RESTAURANT_CLOSED' ||
                    error.code === 'RESTAURANT_PANIC_MODE'
                ) {
                    type = 'restaurant'
                } else if (error.code === 'MAINTENANCE_MODE' || error.status === 503) {
                    type = 'maintenance'
                } else if (
                    error.code === 'DELIVERY_UNAVAILABLE' ||
                    error.code === 'INVALID_ADDRESS' ||
                    error.code === 'INVALID_COORDINATES' ||
                    error.code === 'MIN_ORDER_NOT_MET'
                ) {
                    type = 'delivery'
                } else if (error.code === 'PHONE_REQUIRED') {
                    type = 'phone'
                } else if (error.code === 'FLASH_DEAL_EXPIRED' || error.code === 'FLASH_DEAL_EXHAUSTED') {
                    type = 'flash'
                    setDealsRefreshKey((key) => key + 1)
                } else if (error.code === 'UNAUTHORIZED' || error.status === 401) {
                    type = 'auth'
                }

                if (type === 'auth') {
                    setStoredToken(null)
                    useUserStore.getState().setUser(null)
                }

                const flashMessage =
                    error.code === 'FLASH_DEAL_EXPIRED'
                        ? 'انتهى العرض السريع أو تغيّرت شروطه أثناء مراجعة طلبك. حدّثنا الأسعار، راجع الإجمالي ثم أعد المحاولة.'
                        : error.code === 'FLASH_DEAL_EXHAUSTED'
                          ? 'نفدت الكمية المخصصة لهذا العرض السريع. حدّثنا الأسعار، راجع الإجمالي ثم أعد المحاولة.'
                          : null

                setCheckoutError({
                    type,
                    message:
                        flashMessage ||
                        error.message ||
                        'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
                    item_name: type === 'stock' && typeof details.item_name === 'string' ? details.item_name : undefined,
                    available: type === 'stock' && typeof details.available === 'number' ? details.available : undefined,
                })
            } else {
                setCheckoutError({
                    type: 'generic',
                    message: error instanceof Error ? error.message : 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
                })
            }

            setCheckoutState('error')
        }
    }

    const handleCancelCheckout = () => {
        setCheckoutState('idle')
        setCheckoutError(null)
    }

    const errorTitle = checkoutError ? ERROR_TITLES[checkoutError.type] : ERROR_TITLES.generic

    // ------------------------------------------------------------------
    // Hydration State
    // ------------------------------------------------------------------
    if (!hydrated) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل السلة...</p>
            </div>
        )
    }

    // ------------------------------------------------------------------
    // Empty Cart State
    // ------------------------------------------------------------------
    if (items.length === 0 && checkoutState !== 'success') {
        return (
            <div ref={containerRef} className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <div className="animate-item w-32 h-32 bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] flex items-center justify-center mb-6 shadow-[var(--shadow-sm)]">
                    <ShoppingBag size={48} className="text-[var(--text-muted)]" strokeWidth={1} aria-hidden="true" />
                </div>
                <h2 className="animate-item text-3xl font-bold font-drama italic tracking-tight mb-2 text-[var(--text-primary)]">سلتك فارغة</h2>
                <p className="animate-item text-[var(--text-secondary)] text-sm font-medium mb-10">المذاق الرفيع في انتظارك، تصفح قوائمنا النخبوية.</p>
                <Link href="/" className="animate-item btn-primary text-sm uppercase w-full max-w-xs shadow-[var(--shadow-md)]">
                    اكتشف المطاعم
                </Link>
            </div>
        )
    }

    // ------------------------------------------------------------------
    // Success State — بعد إنشاء الطلب بنجاح
    // ------------------------------------------------------------------
    if (checkoutState === 'success') {
        const orderTrackHref = createdOrder ? `/orders?order=${createdOrder.id}` : '/orders'
        return (
            <div ref={containerRef} className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <div className="animate-item w-32 h-32 bg-[var(--success)]/10 border-2 border-[var(--success)]/30 rounded-[2rem] flex items-center justify-center mb-6 shadow-[var(--shadow-sm)]">
                    <CheckCircle2 size={48} className="text-[var(--success-text)]" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h2 className="animate-item text-3xl font-bold font-drama italic tracking-tight mb-2 text-[var(--success-text)]">
                    تم تأكيد طلبك!
                </h2>
                <p className="animate-item text-[var(--text-secondary)] text-sm font-medium mb-3">
                    رقم الطلب
                </p>
                <div className="animate-item bg-[var(--surface)] border border-[var(--border)] rounded-[1.5rem] px-8 py-4 mb-8 shadow-[var(--shadow-sm)]">
                    <span className="text-4xl font-bold font-drama text-[var(--primary)]" dir="ltr">
                        #{createdOrder?.order_number ?? '—'}
                    </span>
                </div>
                <p className="animate-item text-[var(--text-secondary)] text-xs font-medium mb-10">
                    يمكنك متابعة حالة طلبك لحظياً من صفحة الطلبات.
                </p>
                <div className="animate-item w-full max-w-xs space-y-3">
                    <Link href={orderTrackHref} className="btn-primary block text-sm uppercase shadow-[var(--shadow-md)]">
                        تتبع الطلب
                    </Link>
                    <Link href="/" className="btn-secondary block text-sm uppercase">
                        العودة للرئيسية
                    </Link>
                </div>
            </div>
        )
    }

    // ------------------------------------------------------------------
    // Main Cart View
    // ------------------------------------------------------------------
    const isProcessing = checkoutState === 'processing'
    const restaurantHeaderName = restaurant?.name_ar || restaurant?.name || ''
    const isWarningCheckoutError =
        checkoutError?.type === 'stock' || checkoutError?.type === 'flash'

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)]">
            {/* Header (Cinematic) */}
            <div className="sticky top-0 z-30 glass px-6 py-5 border-b border-[var(--border-light)] transform-gpu animate-item">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-4 min-w-0">
                        <Link
                            href="/"
                            aria-label="العودة للرئيسية"
                            className="shrink-0 p-2.5 rounded-full bg-[var(--background)] border border-[var(--border)] transition-colors hover:bg-[var(--surface)] shadow-sm"
                        >
                            <ArrowRight size={20} className="text-[var(--text-primary)]" aria-hidden="true" />
                        </Link>
                        <div className="min-w-0">
                            <h1 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)] truncate">قائمة مشترياتك</h1>
                            <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase truncate">
                                {restaurantHeaderName ? `${restaurantHeaderName} • ` : ''}{items.length} أصناف
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Login CTA */}
            {!isAuthenticated && (
                <div className="mx-6 mt-4 animate-item">
                    <div className="card p-4 border-2 border-[var(--primary)]/30 bg-[var(--primary-soft)] flex flex-col gap-3">
                        <p className="text-sm font-bold text-[var(--text-primary)]">سجّل الدخول لإكمال طلبك</p>
                        <p className="text-xs text-[var(--text-secondary)]">تحتاج إلى حساب لتأكيد الطلب ومتابعة حالته لحظياً.</p>
                        <Link
                            href="/login?next=/cart"
                            className="btn-primary py-3 text-center text-xs uppercase"
                        >
                            تسجيل الدخول والمتابعة
                        </Link>
                    </div>
                </div>
            )}

            {/* Error Banner */}
            {checkoutState === 'error' && checkoutError && (
                <div className="mx-6 mt-4 animate-item">
                    <div
                        role="alert"
                        className={`card p-4 border-2 flex gap-3 items-start ${isWarningCheckoutError
                            ? 'border-[var(--warning)]/30 bg-[var(--warning)]/10'
                            : 'border-[var(--error)]/30 bg-[var(--error-soft)]'
                            }`}
                    >
                        <div className={`p-2 rounded-xl shrink-0 ${isWarningCheckoutError
                            ? 'bg-[var(--warning)]/10 text-[var(--warning-text)]'
                            : 'bg-[var(--error-soft)] text-[var(--error-text)]'
                            }`}>
                            {isWarningCheckoutError ? (
                                <AlertTriangle size={20} aria-hidden="true" />
                            ) : (
                                <XCircle size={20} aria-hidden="true" />
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <h2 className="font-bold text-sm mb-1 text-[var(--text-primary)]">{errorTitle}</h2>
                            <p className="text-xs text-[var(--text-primary)] leading-relaxed break-words">
                                {checkoutError.message}
                            </p>
                            {checkoutError.item_name && (
                                <p className="text-xs font-bold text-[var(--text-primary)] mt-1">
                                    الصنف: {checkoutError.item_name}
                                </p>
                            )}
                            {checkoutError.type === 'stock' && checkoutError.available !== undefined && (
                                <p className="text-xs font-bold text-[var(--warning-text)] mt-2">
                                    💡 يرجى تقليل الكمية إلى {checkoutError.available} أو أقل
                                </p>
                            )}
                            {checkoutError.type === 'auth' && (
                                <Link href="/login?next=/cart" className="inline-block mt-3 text-xs font-bold text-[var(--primary)] underline">
                                    الانتقال إلى تسجيل الدخول
                                </Link>
                            )}
                        </div>
                        <button
                            onClick={() => { setCheckoutError(null); setCheckoutState('idle') }}
                            className="p-1.5 rounded-full hover:bg-[var(--background)] transition-colors shrink-0"
                            aria-label="إغلاق التنبيه"
                        >
                            <XCircle size={16} className="text-[var(--text-secondary)]" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            )}

            {/* Cart Items */}
            <h2 className="sr-only">الأصناف</h2>
            <div className="px-6 py-6 space-y-4">
                {items.map((item) => {
                    const liveItem = effectiveMenuById.get(item.menu_item_id) ?? item.menu_item
                    const unitPrice = liveItem
                        ? effectiveUnitPrice(liveItem.price_da, liveItem.discount_price_da)
                        : item.price_da
                    const hasDiscount =
                        liveItem &&
                        typeof liveItem.discount_price_da === 'number' &&
                        liveItem.discount_price_da > 0 &&
                        liveItem.discount_price_da < liveItem.price_da
                    const stockLimit =
                        liveItem && typeof liveItem.stock_quantity === 'number'
                            ? liveItem.stock_quantity
                            : null
                    const atStockLimit = stockLimit !== null && item.quantity >= stockLimit
                    const displayName = liveItem?.name_ar || item.name

                    return (
                        <div key={item.menu_item_id} className="animate-item card p-4 flex gap-3 sm:gap-4 items-center group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)]">
                            {liveItem?.image_url && (
                                <div className="relative w-20 h-20 rounded-[1.2rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm group-hover:shadow-md transition-shadow">
                                    <Image src={liveItem.image_url} alt={displayName} fill className="object-cover group-hover:scale-110 transition-transform duration-500" />
                                </div>
                            )}

                            <div className="flex-1 min-w-0 py-1">
                                <h3 className="font-bold text-base tracking-tight truncate text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors">{displayName}</h3>
                                <div className="flex items-baseline gap-2 mt-1 mb-2">
                                    <p className="text-[var(--text-muted)] font-medium text-xs">{formatDa(unitPrice)} للقطعة</p>
                                    {hasDiscount && liveItem && (
                                        <span className="text-[11px] text-[var(--text-muted)] line-through" dir="ltr">{formatDa(liveItem.price_da)}</span>
                                    )}
                                </div>
                                <p className="text-[var(--text-primary)] font-bold text-sm" dir="ltr">{formatDa(unitPrice * item.quantity)}</p>
                            </div>

                            {/* Quantity Controls */}
                            <div className="flex flex-col items-center justify-between h-20 bg-[var(--background)] rounded-full p-1.5 border border-[var(--border)] shrink-0">
                                <button
                                    onClick={() => updateQuantity(item.menu_item_id, item.quantity + 1)}
                                    disabled={isProcessing || atStockLimit}
                                    aria-label={`زيادة كمية ${displayName}`}
                                    className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--primary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                >
                                    <Plus size={14} strokeWidth={3} aria-hidden="true" />
                                </button>
                                <span className="font-bold text-sm text-[var(--text-primary)]">{item.quantity}</span>
                                <button
                                    onClick={() => updateQuantity(item.menu_item_id, item.quantity - 1)}
                                    disabled={isProcessing}
                                    aria-label={`تقليل كمية ${displayName}`}
                                    className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--text-secondary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                >
                                    <Minus size={14} strokeWidth={3} aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                    )
                })}
            </div>

            {/* Summary */}
            <div className="px-6 py-4 animate-item">
                <div className="card p-6 bg-[var(--surface)] border-[var(--border)] relative overflow-hidden">
                    <div className="absolute top-0 end-0 w-32 h-32 bg-[var(--primary-soft)] rounded-full blur-3xl -z-10" aria-hidden="true" />

                    <div className="flex items-center gap-2 mb-6 pb-4 border-b border-[var(--border)]">
                        <ReceiptText size={20} className="text-[var(--primary)]" aria-hidden="true" />
                        <span className="text-xs font-bold text-[var(--text-primary)] uppercase">تفاصيل الفاتورة الدقيقة</span>
                    </div>

                    <div className="space-y-4 mb-6 relative z-10">
                        <div className="flex justify-between gap-3 text-sm font-medium text-[var(--text-secondary)]">
                            <span>القيمة الإجمالية للأصناف</span>
                            <span dir="ltr">{formatDa(subtotal)}</span>
                        </div>

                        {flashDiscountDa > 0 && (
                            <div className="flex justify-between gap-3 text-sm font-bold text-[var(--success-text)]">
                                <span>خصم العرض السريع</span>
                                <span dir="ltr">-{formatDa(flashDiscountDa)}</span>
                            </div>
                        )}

                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-2 bg-[var(--background)] border border-[var(--border)] p-1.5 rounded-[1rem]">
                                <button
                                    type="button"
                                    onClick={() => { setIsDelivery(false); resetTransientError() }}
                                    disabled={isProcessing}
                                    className={`py-2.5 rounded-[0.8rem] text-xs font-bold transition-all disabled:cursor-not-allowed ${!deliverySelected
                                        ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:text-[var(--text-muted)]'
                                        }`}
                                >
                                    استلام ذاتي
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!deliveryAvailable) return
                                        setIsDelivery(true)
                                        resetTransientError()
                                    }}
                                    disabled={isProcessing || !deliveryAvailable}
                                    className={`py-2.5 rounded-[0.8rem] text-xs font-bold transition-all disabled:cursor-not-allowed ${deliverySelected
                                        ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:text-[var(--text-muted)]'
                                        }`}
                                >
                                    توصيل
                                </button>
                            </div>

                            {!deliveryAvailable && (
                                <p className="text-[11px] font-medium text-[var(--text-secondary)] leading-relaxed">
                                    خدمة التوصيل غير مفعلة لهذا المطعم حالياً؛ الطلب متاح للاستلام الذاتي فقط.
                                </p>
                            )}

                            {deliverySelected && (
                                <div className="space-y-3">
                                    {hasActiveZones && (
                                        <div className="space-y-2">
                                            <span className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                                                <MapPin size={13} className="text-[var(--primary)]" aria-hidden="true" />
                                                منطقة التوصيل
                                            </span>
                                            <div className="grid grid-cols-1 gap-2">
                                                {activeZones.map((zone) => {
                                                    const selected = selectedZone?.id === zone.id
                                                    return (
                                                        <button
                                                            key={zone.id}
                                                            type="button"
                                                            aria-pressed={selected}
                                                            disabled={isProcessing}
                                                            onClick={() => { setSelectedZoneId(zone.id); resetTransientError() }}
                                                            className={`w-full text-start rounded-[1rem] border p-3 transition-colors disabled:cursor-not-allowed ${selected
                                                                ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                                                                : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--primary)]'
                                                                }`}
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-xs font-bold text-[var(--text-primary)] break-words">{zone.name}</span>
                                                                <span className="text-[11px] font-bold text-[var(--success-text)] shrink-0">
                                                                    {zone.fee_da === 0 ? 'توصيل مجاني' : formatDa(zone.fee_da)}
                                                                </span>
                                                            </div>
                                                            {typeof zone.min_order_da === 'number' && zone.min_order_da > 0 && (
                                                                <p className="text-[11px] font-medium text-[var(--text-muted)] mt-1">
                                                                    الحد الأدنى للطلب: {formatDa(zone.min_order_da)}
                                                                </p>
                                                            )}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                            {belowMinOrder && selectedZone && (
                                                <p role="alert" className="text-[11px] font-bold text-[var(--warning-text)] leading-relaxed">
                                                    الحد الأدنى للطلب في منطقة &quot;{selectedZone.name}&quot; هو {formatDa(minOrderDa)} — أضف {formatDa(minOrderDa - netSubtotal)} لإكمال الطلب.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <div className="space-y-2">
                                        <label htmlFor="delivery-address" className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                                            <MapPin size={13} className="text-[var(--primary)]" aria-hidden="true" />
                                            عنوان التوصيل
                                        </label>
                                        <textarea
                                            id="delivery-address"
                                            value={deliveryAddress}
                                            onChange={(e) => { setDeliveryAddress(e.target.value); resetTransientError() }}
                                            disabled={isProcessing}
                                            rows={2}
                                            placeholder="اكتب العنوان الكامل (الحي، الشارع، رقم المنزل...)"
                                            className="w-full bg-[var(--background)] border border-[var(--border)] rounded-[1rem] px-4 py-3 text-xs font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all resize-none"
                                        />
                                    </div>

                                    <div className="space-y-2 rounded-[1rem] border border-[var(--border)] bg-[var(--background)] p-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={handleDetectLocation}
                                                disabled={isProcessing || gpsLoading}
                                                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] disabled:opacity-50 transition-colors"
                                            >
                                                {gpsLoading ? (
                                                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                                                ) : (
                                                    <LocateFixed size={13} aria-hidden="true" />
                                                )}
                                                {gpsLoading
                                                    ? 'جاري تحديد موقعك...'
                                                    : gpsCoords
                                                        ? 'تحديث موقعي (GPS)'
                                                        : 'تحديد موقعي الحالي (GPS اختياري)'}
                                            </button>
                                            {gpsCoords && (
                                                <button
                                                    type="button"
                                                    onClick={() => { setGpsCoords(null); setGpsError(null); resetTransientError() }}
                                                    disabled={isProcessing}
                                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--error-text)] disabled:opacity-50"
                                                >
                                                    <X size={13} aria-hidden="true" />
                                                    إزالة الإحداثيات
                                                </button>
                                            )}
                                        </div>
                                        {gpsCoords ? (
                                            <p className="text-[11px] font-bold text-[var(--success-text)] flex items-center gap-1.5">
                                                <CheckCircle2 size={13} className="shrink-0" aria-hidden="true" />
                                                <span>
                                                    تم إرفاق موقعك بدقة للموصّل (<span dir="ltr">{gpsCoords.lat}, {gpsCoords.lng}</span>)
                                                </span>
                                            </p>
                                        ) : (
                                            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                                                إرفاق موقعك عبر GPS اختياري ويساعد الموصّل على الوصول إليك بسرعة عبر خرائط Google.
                                            </p>
                                        )}
                                        {gpsError && (
                                            <p role="alert" className="text-[11px] font-bold text-[var(--warning-text)] leading-relaxed">
                                                {gpsError}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="space-y-2 pt-1">
                                <div className="flex items-center justify-between gap-2">
                                    <label htmlFor="delivery-notes" className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                                        <StickyNote size={13} className="text-[var(--primary)]" aria-hidden="true" />
                                        {deliverySelected ? 'ملاحظات الطلب والتوصيل (اختياري)' : 'ملاحظات للمطعم (اختياري)'}
                                    </label>
                                    <span className="text-[10px] font-bold text-[var(--text-muted)] tabular-nums" dir="ltr">
                                        {deliveryNotes.length}/300
                                    </span>
                                </div>
                                <textarea
                                    id="delivery-notes"
                                    value={deliveryNotes}
                                    onChange={(e) => { setDeliveryNotes(e.target.value); resetTransientError() }}
                                    disabled={isProcessing}
                                    maxLength={300}
                                    rows={2}
                                    placeholder={
                                        deliverySelected
                                            ? 'مثال: اتصل عند الوصول، الطابق الثاني، بدون بصل...'
                                            : 'مثال: بدون صلصة حارة، سأصل بعد 15 دقيقة...'
                                    }
                                    className="w-full bg-[var(--background)] border border-[var(--border)] rounded-[1rem] px-4 py-3 text-xs font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all resize-none"
                                />
                            </div>
                        </div>

                        <div className="flex justify-between gap-3 text-sm font-medium text-[var(--text-secondary)]">
                            <span>نوع الطلب</span>
                            <span className="text-[var(--primary)] font-bold">
                                {deliverySelected ? 'توصيل 🛵' : 'استلام ذاتي 🏃'}
                            </span>
                        </div>

                        {deliverySelected && (
                            <div className="flex justify-between gap-3 text-sm font-medium text-[var(--text-secondary)]">
                                <span>رسوم التوصيل</span>
                                <span>
                                    {deliveryFee === 0 ? 'مجاني' : formatDa(deliveryFee)}
                                </span>
                            </div>
                        )}

                        {deliverySelected && freeDeliveryMinDa > 0 && !qualifiesFreeDelivery && (
                            <p className="text-[11px] font-medium text-[var(--text-muted)] leading-relaxed">
                                التوصيل مجاني للطلبات من {formatDa(freeDeliveryMinDa)} — أضف {formatDa(freeDeliveryMinDa - netSubtotal)}.
                            </p>
                        )}
                    </div>

                    <div className="p-4 bg-[var(--background)] rounded-[1rem] border border-[var(--border)] flex justify-between items-center gap-3 relative z-10 transition-colors hover:border-[var(--primary-light)]">
                        <span className="font-bold text-sm text-[var(--text-primary)]">الإجمالي المستحق</span>
                        <span className="text-2xl font-bold font-drama italic text-[var(--primary)] text-end shrink-0" dir="ltr">{formatDa(grandTotal)}</span>
                    </div>
                </div>
            </div>

            {/* Checkout Buttons */}
            <div className="px-6 py-4 animate-item space-y-3">
                {!isAuthenticated ? (
                    <Link
                        href="/login?next=/cart"
                        className="w-full btn-primary py-4 text-sm uppercase shadow-[var(--shadow-lg)] text-center block"
                    >
                        تسجيل الدخول لإتمام الطلب
                    </Link>
                ) : !hasVerifiedPhone ? (
                    <div className="space-y-3">
                        <WhatsAppPhoneVerify
                            currentPhone={user?.phone}
                            variant="cart"
                            onVerified={() => {
                                if (checkoutError?.type === 'phone') {
                                    setCheckoutError(null)
                                    setCheckoutState('idle')
                                }
                            }}
                        />
                        <button
                            type="button"
                            disabled
                            className="w-full btn-primary py-4 text-sm uppercase disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                        >
                            وثّق رقم هاتفك أولاً لإتمام الطلب
                        </button>
                    </div>
                ) : checkoutState === 'confirming' ? (
                    <div className="card p-5 border-2 border-[var(--primary)]/30 bg-[var(--primary-soft)]">
                        <p className="text-sm font-bold text-center text-[var(--text-primary)] mb-4">هل تريد تأكيد الطلب؟</p>
                        <p className="text-xs text-[var(--text-secondary)] text-center mb-5">
                            سيتم خصم الكمية من المخزون فوراً. لا يمكن التراجع بعد التأكيد.
                        </p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => void handleCheckout()}
                                className="flex-1 btn-primary py-3.5 text-sm uppercase shadow-[var(--shadow-lg)]"
                            >
                                ✅ نعم، أكّد الطلب
                            </button>
                            <button
                                onClick={handleCancelCheckout}
                                className="flex-1 btn-secondary py-3.5 text-sm uppercase"
                            >
                                إلغاء
                            </button>
                        </div>
                    </div>
                ) : (
                    <button
                        onClick={() => void handleCheckout()}
                        disabled={isProcessing}
                        className="w-full btn-primary py-4 text-sm uppercase shadow-[var(--shadow-lg)] disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed flex items-center justify-center gap-3"
                    >
                        {isProcessing ? (
                            <>
                                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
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
