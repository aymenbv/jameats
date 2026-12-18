'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import {
    Clock,
    CheckCircle2,
    ChefHat,
    CheckSquare,
    XCircle,
    RotateCcw,
    Loader2,
    UtensilsCrossed,
    ChevronDown,
    ChevronUp,
    MapPin,
    Phone,
    RefreshCw,
    LogIn,
    type LucideIcon,
} from 'lucide-react'
import {
    ApiError,
    cancelOrderApi,
    fetchMyOrders,
    fetchRestaurantDetail,
    setStoredToken,
    subscribeOrderEvents,
} from '@/lib/api/client'
import { formatDa, formatRelativeDate as formatDate, ORDER_STATUS_META } from '@/lib/format'
import { useCartStore, useOrderTrackingStore, useUserStore } from '@/lib/stores'
import type { MenuItem, Order, OrderStatus, Restaurant } from '@/lib/types'

const ORDER_STATUS_ICONS: Record<OrderStatus, LucideIcon> = {
    pending: Clock,
    accepted: CheckCircle2,
    cooking: ChefHat,
    ready: CheckSquare,
    delivered: CheckCircle2,
    cancelled: XCircle,
}

const TRACKING_STEPS: OrderStatus[] = ['pending', 'accepted', 'cooking', 'ready', 'delivered']

interface ActionError {
    orderId: string | null
    message: string
}

export default function OrdersPage() {
    const router = useRouter()
    const isAuthenticated = useUserStore((state) => state.isAuthenticated)
    const trackedActiveOrder = useOrderTrackingStore((state) => state.activeOrder)

    const [hydrated, setHydrated] = useState(false)
    const [activeTab, setActiveTab] = useState<'active' | 'history'>('active')
    const [orders, setOrders] = useState<Order[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<ActionError | null>(null)
    const [cancellingId, setCancellingId] = useState<string | null>(null)
    const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)
    const [reorderingId, setReorderingId] = useState<string | null>(null)
    const [expandedId, setExpandedId] = useState<string | null>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const appliedOrderParamRef = useRef(false)

    useEffect(() => {
        let active = true
        const maybeFinish = () => {
            if (!active) return
            if (useUserStore.persist.hasHydrated() && useCartStore.persist.hasHydrated()) {
                setHydrated(true)
            }
        }

        maybeFinish()
        const unsubUser = useUserStore.persist.onFinishHydration(maybeFinish)
        const unsubCart = useCartStore.persist.onFinishHydration(maybeFinish)

        if (!useUserStore.persist.hasHydrated()) void useUserStore.persist.rehydrate()
        if (!useCartStore.persist.hasHydrated()) void useCartStore.persist.rehydrate()
        maybeFinish()

        const fallback = window.setTimeout(() => {
            if (active) setHydrated(true)
        }, 300)

        return () => {
            active = false
            window.clearTimeout(fallback)
            unsubUser()
            unsubCart()
        }
    }, [])

    const loadOrders = useCallback(async () => {
        if (!isAuthenticated) {
            setOrders([])
            setIsLoading(false)
            return
        }
        try {
            const res = await fetchMyOrders()
            setOrders(res.orders ?? [])
            setError(null)
        } catch (err) {
            if (err instanceof ApiError && (err.code === 'UNAUTHORIZED' || err.status === 401)) {
                setStoredToken(null)
                useUserStore.getState().setUser(null)
                setError('انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.')
            } else {
                setError(err instanceof ApiError ? err.message : 'تعذر تحميل الطلبات')
            }
        } finally {
            setIsLoading(false)
        }
    }, [isAuthenticated])

    useEffect(() => {
        if (!hydrated) return
        if (!isAuthenticated) {
            setOrders([])
            setIsLoading(false)
            return
        }
        setIsLoading(true)
        void loadOrders()
    }, [hydrated, isAuthenticated, loadOrders])

    const activeOrders = orders.filter(
        (order) => order.status !== 'delivered' && order.status !== 'cancelled'
    )
    const historyOrders = orders.filter(
        (order) => order.status === 'delivered' || order.status === 'cancelled'
    )
    const displayOrders = activeTab === 'active' ? activeOrders : historyOrders
    const activeOrderIds = activeOrders.map((order) => order.id).join('|')

    // Real-time updates for active orders + polling fallback while WS is down
    useEffect(() => {
        if (!isAuthenticated || !activeOrderIds) return
        const ids = activeOrderIds.split('|').filter(Boolean)
        const unsubscribers = ids.map((id) =>
            subscribeOrderEvents(
                { kind: 'order', id },
                (event) => {
                    const updated = event.order
                    if (!updated || updated.id !== id) return
                    setOrders((prev) =>
                        prev.map((existing) => (existing.id === updated.id ? updated : existing))
                    )
                    const tracking = useOrderTrackingStore.getState()
                    if (tracking.activeOrder?.order.id === updated.id) {
                        tracking.setActiveOrder(updated)
                    }
                    if (updated.status === 'delivered' || updated.status === 'cancelled') {
                        void loadOrders()
                    }
                },
                () => {
                    void loadOrders()
                }
            )
        )
        return () => {
            unsubscribers.forEach((unsubscribe) => unsubscribe())
        }
    }, [activeOrderIds, isAuthenticated, loadOrders])

    useEffect(() => {
        if (!hydrated || !isAuthenticated || !containerRef.current) return
        const ctx = gsap.context(() => {
            gsap.fromTo('.order-card',
                { opacity: 0, scale: 0.95, y: 20 },
                { opacity: 1, scale: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [activeTab, orders.length, hydrated, isAuthenticated])

    // Expand and focus the order passed from checkout (`/orders?order=<id>`)
    useEffect(() => {
        if (appliedOrderParamRef.current || orders.length === 0 || typeof window === 'undefined') return
        const requestedId = new URLSearchParams(window.location.search).get('order')
        appliedOrderParamRef.current = true
        if (!requestedId) return
        const match = orders.find((order) => order.id === requestedId)
        if (!match) return
        setExpandedId(match.id)
        setActiveTab(match.status === 'delivered' || match.status === 'cancelled' ? 'history' : 'active')
    }, [orders])

    const handleCancel = async (orderId: string) => {
        if (cancellingId) return
        setCancellingId(orderId)
        setActionError(null)
        try {
            const res = await cancelOrderApi(orderId, 'إلغاء من قبل العميل')
            const updated = res.order
            setOrders((prev) =>
                prev.map((existing) => (existing.id === updated.id ? updated : existing))
            )
            const tracking = useOrderTrackingStore.getState()
            if (tracking.activeOrder?.order.id === updated.id) {
                tracking.setActiveOrder(updated)
            }
            setConfirmCancelId(null)
        } catch (err) {
            if (err instanceof ApiError && (err.code === 'UNAUTHORIZED' || err.status === 401)) {
                setStoredToken(null)
                useUserStore.getState().setUser(null)
            }
            setActionError({
                orderId,
                message: err instanceof ApiError ? err.message : 'تعذر إلغاء الطلب',
            })
        } finally {
            setCancellingId(null)
        }
    }

    const handleReorder = async (order: Order) => {
        if (reorderingId) return
        setReorderingId(order.id)
        setActionError(null)
        try {
            const detail = await fetchRestaurantDetail(order.restaurant_id)
            const restaurant: Restaurant = detail.restaurant
            const menuById = new Map((detail.menu_items ?? []).map((item) => [item.id, item]))

            if (
                !restaurant.is_active ||
                !restaurant.is_verified ||
                restaurant.is_open === false ||
                restaurant.panic_mode
            ) {
                setActionError({
                    orderId: order.id,
                    message: 'المطعم غير متاح حالياً ولا يمكن إعادة الطلب منه.',
                })
                return
            }

            const itemsToAdd: { menuItem: MenuItem; quantity: number; notes?: string }[] = []
            for (const item of order.items) {
                const menuItem = menuById.get(item.menu_item_id)
                if (!menuItem) {
                    setActionError({
                        orderId: order.id,
                        message: `الصنف "${item.name_ar || item.name}" لم يعد متوفراً في القائمة.`,
                    })
                    return
                }
                if (!menuItem.available || menuItem.stock_quantity <= 0) {
                    setActionError({
                        orderId: order.id,
                        message: `الصنف "${menuItem.name_ar || menuItem.name}" غير متاح حالياً.`,
                    })
                    return
                }
                const quantity = Math.min(item.quantity, menuItem.stock_quantity)
                if (quantity <= 0) {
                    setActionError({
                        orderId: order.id,
                        message: `الكمية المتوفرة من "${menuItem.name_ar || menuItem.name}" غير كافية.`,
                    })
                    return
                }
                itemsToAdd.push({ menuItem, quantity, notes: item.notes })
            }

            const cart = useCartStore.getState()
            const activeCartRestaurantId =
                cart.items[0]?.menu_item?.restaurant_id ?? cart.restaurant?.id ?? null
            if (cart.items.length > 0 && activeCartRestaurantId !== order.restaurant_id) {
                cart.clearCart()
            }
            cart.setRestaurant(restaurant)
            for (const entry of itemsToAdd) {
                cart.addItem(entry.menuItem, entry.quantity, entry.notes, restaurant)
            }
            router.push('/cart')
        } catch (err) {
            if (err instanceof ApiError && (err.code === 'UNAUTHORIZED' || err.status === 401)) {
                setStoredToken(null)
                useUserStore.getState().setUser(null)
            }
            setActionError({
                orderId: order.id,
                message: err instanceof ApiError ? err.message : 'تعذر إعادة الطلب',
            })
        } finally {
            setReorderingId(null)
        }
    }

    if (!hydrated) {
        return (
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
                <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل الطلبات...</p>
            </div>
        )
    }

    if (!isAuthenticated) {
        return (
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
                <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                    <LogIn size={40} className="text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h1 className="text-3xl font-bold font-drama italic tracking-tight text-[var(--text-primary)] mb-2">سجل الطلبات</h1>
                <p className="text-sm text-[var(--text-secondary)] mb-8 max-w-xs">
                    يرجى تسجيل الدخول لعرض طلباتك ومتابعتها لحظياً.
                </p>
                {error && (
                    <p role="alert" className="text-xs font-bold text-[var(--error-text)] mb-4 max-w-xs">
                        {error}
                    </p>
                )}
                <Link
                    href="/login?next=/orders"
                    className="btn-primary text-sm uppercase w-full max-w-xs shadow-[var(--shadow-md)]"
                >
                    تسجيل الدخول
                </Link>
            </div>
        )
    }

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)] max-w-7xl mx-auto">
            {/* Header Cinematic */}
            <div className="sticky top-0 z-30 glass pt-8 px-6 pb-4 border-b border-[var(--border-light)] transform-gpu">
                <h1 className="text-3xl font-bold font-drama italic tracking-tight mb-4 text-[var(--text-primary)]">سجل الطلبات</h1>

                {/* Tabs */}
                <div className="flex bg-[var(--surface)] border border-[var(--border)] p-1.5 rounded-[1.2rem] shadow-sm">
                    <button
                        onClick={() => setActiveTab('active')}
                        className={`flex-1 py-2.5 rounded-[0.8rem] text-xs font-bold uppercase transition-all duration-300 ${activeTab === 'active'
                            ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                    >
                        الطلبات النشطة ({activeOrders.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('history')}
                        className={`flex-1 py-2.5 rounded-[0.8rem] text-xs font-bold uppercase transition-all duration-300 ${activeTab === 'history'
                            ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                    >
                        السجل ({historyOrders.length})
                    </button>
                </div>

                {actionError && (
                    <div
                        role="alert"
                        className="mt-3 card p-3 border border-[var(--error)]/30 bg-[var(--error-soft)] flex items-start justify-between gap-3"
                    >
                        <p className="text-xs font-medium text-[var(--text-primary)] break-words">{actionError.message}</p>
                        <button
                            onClick={() => setActionError(null)}
                            aria-label="إغلاق التنبيه"
                            className="shrink-0"
                        >
                            <XCircle size={16} className="text-[var(--error-text)]" aria-hidden="true" />
                        </button>
                    </div>
                )}
            </div>

            {!isLoading && error && orders.length > 0 && (
                <div
                    role="alert"
                    className="mx-6 mt-4 card p-4 border border-[var(--error)]/30 bg-[var(--error-soft)] flex items-center justify-between gap-3"
                >
                    <p className="text-xs font-medium text-[var(--text-primary)]">{error}</p>
                    <button
                        onClick={() => { setIsLoading(true); void loadOrders() }}
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)]"
                    >
                        <RefreshCw size={12} aria-hidden="true" />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {/* Loading / Error / Orders List */}
            {isLoading ? (
                <div className="px-6 py-20 flex flex-col items-center justify-center">
                    <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                    <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل الطلبات...</p>
                </div>
            ) : error && orders.length === 0 ? (
                <div
                    data-testid="orders-error"
                    role="alert"
                    className="mx-6 mt-8 card p-6 border border-[var(--error)]/30 bg-[var(--error-soft)] text-center"
                >
                    <div className="w-16 h-16 mx-auto mb-4 rounded-[1.5rem] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center">
                        <RefreshCw size={24} className="text-[var(--error-text)]" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-bold text-[var(--text-primary)] mb-1">تعذّر تحميل الطلبات</p>
                    <p className="text-xs font-medium text-[var(--text-secondary)] mb-5">{error}</p>
                    <button
                        onClick={() => { setIsLoading(true); void loadOrders() }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold hover:bg-[var(--primary-dark)] transition-colors"
                    >
                        <RefreshCw size={14} aria-hidden="true" />
                        إعادة المحاولة
                    </button>
                </div>
            ) : (
                <div className={`px-6 mt-6 ${displayOrders.length > 0 ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6' : ''}`}>
                    {displayOrders.length === 0 ? (
                        <div className="text-center py-20 flex flex-col items-center">
                            <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                                {activeTab === 'active' ? <Clock size={48} className="text-[var(--text-muted)]" strokeWidth={1} /> : <RotateCcw size={48} className="text-[var(--text-muted)]" strokeWidth={1} />}
                            </div>
                            <p className="text-[var(--text-primary)] font-drama text-2xl mb-1">
                                {activeTab === 'active' ? 'لا توجد طلبات قيد التحضير' : 'سجل الطلبات فارغ'}
                            </p>
                            <p className="text-xs uppercase text-[var(--text-muted)] font-medium mt-1">
                                اكتشف المذاق الأصيل وابدأ طلبك الآن.
                            </p>
                            <Link href="/" className="mt-6 btn-primary px-6 py-3 text-xs uppercase">
                                تصفح المطاعم
                            </Link>
                        </div>
                    ) : (
                        displayOrders.map((order) => {
                            const status = ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.pending
                            const StatusIcon = ORDER_STATUS_ICONS[order.status] ?? Clock
                            const restaurantName = order.restaurant_name || 'المطعم'
                            const isActive = order.status !== 'delivered' && order.status !== 'cancelled'
                            const currentStep = TRACKING_STEPS.findIndex((step) => step === order.status)
                            const isExpanded = expandedId === order.id
                            const canCancel = order.status === 'pending' || order.status === 'accepted'
                            const canReorder = order.status === 'delivered' || order.status === 'cancelled'
                            const estimatedMinutes =
                                trackedActiveOrder && trackedActiveOrder.order.id === order.id
                                    ? trackedActiveOrder.estimatedMinutes
                                    : 0
                            const etaLabel = estimatedMinutes > 0 ? `${estimatedMinutes} دقيقة` : 'قيد التقدير'

                            return (
                                <div key={order.id} className="order-card card p-5 border border-[var(--border)] transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)] relative overflow-hidden group">
                                    {/* Subtle background glow based on status */}
                                    {order.status === 'cooking' && (
                                        <div className="absolute top-0 end-0 w-32 h-32 bg-[var(--warning)] opacity-[0.03] blur-2xl rounded-full" aria-hidden="true" />
                                    )}

                                    {/* Header */}
                                    <div className="flex items-center justify-between gap-2 mb-4 relative z-10">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="relative w-12 h-12 rounded-[1rem] overflow-hidden shadow-sm group-hover:scale-105 transition-transform duration-500 bg-[var(--background)] flex items-center justify-center shrink-0">
                                                {order.restaurant_image ? (
                                                    <Image src={order.restaurant_image} alt={restaurantName} fill className="object-cover" />
                                                ) : (
                                                    <UtensilsCrossed size={20} className="text-[var(--text-muted)]" aria-hidden="true" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <h3 className="font-bold text-base font-drama text-[var(--text-primary)] truncate">{restaurantName}</h3>
                                                <p className="text-[11px] text-[var(--text-muted)] font-bold uppercase mt-0.5">طلب #{order.order_number}</p>
                                            </div>
                                        </div>
                                        <div
                                            className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 shadow-sm border ${status.badgeClass}`}
                                        >
                                            <StatusIcon size={12} strokeWidth={3} aria-hidden="true" />
                                            {status.label}
                                        </div>
                                    </div>

                                    {/* Items Summary */}
                                    <div className="text-xs font-medium text-[var(--text-secondary)] mb-3 relative z-10 leading-relaxed bg-[var(--background)] p-3 rounded-[1rem] border border-[var(--border)]">
                                        {order.items.map((item, idx) => (
                                            <span key={`${item.menu_item_id}-${idx}`} className="inline-block">
                                                <strong className="text-[var(--text-primary)]">{item.quantity}×</strong> {item.name_ar || item.name}
                                                {idx < order.items.length - 1 && <span className="text-[var(--text-muted)] mx-1">|</span>}
                                            </span>
                                        ))}
                                    </div>

                                    {/* ETA */}
                                    {isActive && (
                                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-secondary)] mb-4 relative z-10">
                                            <Clock size={13} className="text-[var(--primary)] shrink-0" aria-hidden="true" />
                                            <span>الوقت المتوقع: {etaLabel}</span>
                                        </div>
                                    )}

                                    {/* Active Tracking Timeline */}
                                    {isActive && currentStep >= 0 && (
                                        <div className="flex items-start gap-1 mb-4 relative z-10">
                                            {TRACKING_STEPS.map((step, idx) => {
                                                const reached = idx <= currentStep
                                                const current = idx === currentStep
                                                const stepLabel = ORDER_STATUS_META[step]?.label ?? step
                                                return (
                                                    <div key={step} className="flex-1 flex flex-col items-center gap-1">
                                                        <div className={`h-1.5 w-full rounded-full ${reached ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`} />
                                                        <span className={`text-[11px] font-bold text-center ${current ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}>
                                                            {stepLabel}
                                                        </span>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}

                                    {order.status === 'cancelled' && order.cancellation_reason && (
                                        <p className="text-[11px] font-medium text-[var(--error-text)] mb-4 relative z-10 break-words">
                                            سبب الإلغاء: {order.cancellation_reason}
                                        </p>
                                    )}

                                    {/* Footer */}
                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)] relative z-10">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase bg-[var(--background)] px-2 py-1 rounded-md border border-[var(--border)]">{formatDate(order.created_at)}</span>
                                            <span className="font-bold text-base text-[var(--primary)] font-drama" dir="ltr">{formatDa(order.total_da)}</span>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {confirmCancelId === order.id && canCancel ? (
                                                <>
                                                    <span className="text-[11px] font-bold text-[var(--text-primary)]">تأكيد الإلغاء؟</span>
                                                    <button
                                                        onClick={() => void handleCancel(order.id)}
                                                        disabled={cancellingId === order.id}
                                                        className="flex items-center gap-1.5 px-3 py-2 bg-[var(--error-text)] text-[var(--background)] rounded-full text-[11px] font-bold border border-[var(--error-text)] transition-all hover:bg-[var(--error-soft)] hover:text-[var(--error-text)] disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:border-[var(--border)] disabled:cursor-not-allowed"
                                                    >
                                                        {cancellingId === order.id ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <XCircle size={13} aria-hidden="true" />}
                                                        تأكيد الإلغاء
                                                    </button>
                                                    <button
                                                        onClick={() => setConfirmCancelId(null)}
                                                        disabled={cancellingId === order.id}
                                                        className="px-3 py-2 rounded-full text-[11px] font-bold bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                                    >
                                                        تراجع
                                                    </button>
                                                </>
                                            ) : canCancel ? (
                                                <button
                                                    onClick={() => { setActionError(null); setConfirmCancelId(order.id) }}
                                                    className="flex items-center gap-1.5 px-3 py-2 bg-[var(--error-soft)] text-[var(--error-text)] rounded-full text-[11px] font-bold border border-[var(--error)]/30 transition-all hover:border-[var(--error)]"
                                                >
                                                    <XCircle size={13} aria-hidden="true" />
                                                    إلغاء الطلب
                                                </button>
                                            ) : null}

                                            {canReorder && (
                                                <button
                                                    onClick={() => void handleReorder(order)}
                                                    disabled={reorderingId === order.id}
                                                    className="flex items-center gap-1.5 px-4 py-2 bg-[var(--primary)] text-[var(--on-primary)] rounded-full text-[11px] font-bold uppercase transition-all hover:bg-[var(--primary-dark)] shadow-[var(--shadow-sm)] hover:scale-105 active:scale-95 disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed disabled:hover:scale-100"
                                                >
                                                    {reorderingId === order.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
                                                    إعادة الطلب
                                                </button>
                                            )}

                                            <button
                                                onClick={() => setExpandedId(isExpanded ? null : order.id)}
                                                className="flex items-center gap-1 px-3 py-2 rounded-full text-[11px] font-bold bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                                                aria-expanded={isExpanded}
                                            >
                                                {isExpanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
                                                التفاصيل
                                            </button>
                                        </div>
                                    </div>

                                    {/* Details / Tracking View */}
                                    {isExpanded && (
                                        <div className="mt-4 pt-4 border-t border-[var(--border)] space-y-3 text-xs relative z-10">
                                            <div className="flex items-center justify-between text-[var(--text-secondary)]">
                                                <span>نوع الطلب</span>
                                                <span className="font-bold text-[var(--text-primary)]">
                                                    {order.is_delivery ? 'توصيل' : 'استلام ذاتي'}
                                                </span>
                                            </div>
                                            {order.delivery_location?.address && (
                                                <div className="flex items-start gap-2 text-[var(--text-secondary)]">
                                                    <MapPin size={14} className="text-[var(--primary)] shrink-0 mt-0.5" aria-hidden="true" />
                                                    <span className="break-words">{order.delivery_location.address}</span>
                                                </div>
                                            )}
                                            {order.delivery_notes && (
                                                <p className="text-[var(--text-muted)] break-words">ملاحظات: {order.delivery_notes}</p>
                                            )}
                                            {order.restaurant_phone && (
                                                <a
                                                    href={`tel:${order.restaurant_phone}`}
                                                    className="flex items-center gap-2 text-[var(--primary)] font-bold"
                                                    dir="ltr"
                                                >
                                                    <Phone size={14} aria-hidden="true" />
                                                    {order.restaurant_phone}
                                                </a>
                                            )}

                                            <div className="bg-[var(--background)] rounded-[1rem] border border-[var(--border)] p-3 space-y-3">
                                                {order.items.map((item, idx) => (
                                                    <div key={`detail-${item.menu_item_id}-${idx}`} className="flex items-start justify-between gap-3 text-[var(--text-secondary)]">
                                                        <div className="min-w-0">
                                                            <p className="text-[var(--text-primary)] font-bold break-words">
                                                                <span className="text-[var(--primary)]">{item.quantity}×</span> {item.name_ar || item.name}
                                                            </p>
                                                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                                {formatDa(item.price_da)} للوحدة
                                                            </p>
                                                            {item.notes && (
                                                                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 break-words">ملاحظة: {item.notes}</p>
                                                            )}
                                                        </div>
                                                        <span dir="ltr" className="shrink-0 font-bold">{formatDa(item.price_da * item.quantity)}</span>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="space-y-1.5 text-[var(--text-secondary)]">
                                                <div className="flex justify-between gap-3">
                                                    <span>المجموع الفرعي</span>
                                                    <span dir="ltr">{formatDa(order.subtotal_da)}</span>
                                                </div>
                                                {order.is_delivery && (
                                                    <div className="flex justify-between gap-3">
                                                        <span>رسوم التوصيل</span>
                                                        <span dir="ltr">{order.delivery_fee_da === 0 ? 'مجاني' : formatDa(order.delivery_fee_da)}</span>
                                                    </div>
                                                )}
                                                {order.discount_da > 0 && (
                                                    <div className="flex justify-between gap-3 text-[var(--success-text)]">
                                                        <span>الخصم</span>
                                                        <span dir="ltr">-{formatDa(order.discount_da)}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between gap-3 font-bold text-[var(--text-primary)] pt-1.5 border-t border-[var(--border)]">
                                                    <span>الإجمالي</span>
                                                    <span dir="ltr">{formatDa(order.total_da)}</span>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        })
                    )}
                </div>
            )}
        </div>
    )
}
