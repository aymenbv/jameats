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
    subscribeOrderEvents,
} from '@/lib/api/client'
import { useCartStore, useOrderTrackingStore, useUserStore } from '@/lib/stores'
import type { MenuItem, Order, OrderStatus, Restaurant } from '@/lib/types'

const statusConfig: Record<OrderStatus, { label: string; color: string; icon: LucideIcon }> = {
    pending: { label: 'في الانتظار', color: '#6b7280', icon: Clock },
    accepted: { label: 'مقبول', color: '#3b82f6', icon: CheckCircle2 },
    cooking: { label: 'يتم التحضير', color: '#f59e0b', icon: ChefHat },
    ready: { label: 'جاهز للاستلام', color: '#22c55e', icon: CheckSquare },
    delivered: { label: 'تم التسليم', color: '#22c55e', icon: CheckCircle2 },
    cancelled: { label: 'ملغي', color: '#ef4444', icon: XCircle },
}

const TRACKING_STEPS: { status: OrderStatus; label: string }[] = [
    { status: 'pending', label: 'في الانتظار' },
    { status: 'accepted', label: 'مقبول' },
    { status: 'cooking', label: 'تحضير' },
    { status: 'ready', label: 'جاهز' },
    { status: 'delivered', label: 'تسليم' },
]

function formatDate(dateString: string) {
    const date = new Date(dateString)
    const now = new Date()
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))

    if (diffDays === 0) return 'اليوم'
    if (diffDays === 1) return 'أمس'
    if (diffDays < 7) return `منذ ${diffDays} أيام`
    return date.toLocaleDateString('ar-DZ', { day: 'numeric', month: 'short' })
}

export default function OrdersPage() {
    const router = useRouter()
    const isAuthenticated = useUserStore((state) => state.isAuthenticated)
    const addItem = useCartStore((state) => state.addItem)

    const [activeTab, setActiveTab] = useState<'active' | 'history'>('active')
    const [orders, setOrders] = useState<Order[]>([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [cancellingId, setCancellingId] = useState<string | null>(null)
    const [reorderingId, setReorderingId] = useState<string | null>(null)
    const [expandedId, setExpandedId] = useState<string | null>(null)
    const containerRef = useRef<HTMLDivElement>(null)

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
                setError('انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.')
            } else {
                setError(err instanceof ApiError ? err.message : 'تعذر تحميل الطلبات')
            }
        } finally {
            setIsLoading(false)
        }
    }, [isAuthenticated])

    useEffect(() => {
        setIsLoading(true)
        void loadOrders()
    }, [loadOrders])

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
        const ctx = gsap.context(() => {
            gsap.fromTo('.order-card',
                { opacity: 0, scale: 0.95, y: 20 },
                { opacity: 1, scale: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [activeTab, orders.length])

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
        } catch (err) {
            setActionError(err instanceof ApiError ? err.message : 'تعذر إلغاء الطلب')
        } finally {
            setCancellingId(null)
        }
    }

    const handleReorder = async (order: Order) => {
        if (reorderingId) return
        setReorderingId(order.id)
        setActionError(null)
        try {
            let restaurant: Restaurant | null = null
            let menuById = new Map<string, MenuItem>()
            try {
                const detail = await fetchRestaurantDetail(order.restaurant_id)
                restaurant = detail.restaurant
                menuById = new Map((detail.menu_items ?? []).map((item) => [item.id, item]))
            } catch {
                restaurant = null
            }

            const cart = useCartStore.getState()
            if (cart.restaurant && cart.restaurant.id !== order.restaurant_id) {
                cart.clearCart()
            }
            if (!cart.restaurant) {
                cart.setRestaurant(
                    restaurant ?? {
                        id: order.restaurant_id,
                        owner_id: '',
                        name: order.restaurant_name || 'المطعم',
                        username: '',
                        image_url: order.restaurant_image,
                        is_active: true,
                        is_verified: true,
                        delivery_enabled: false,
                        delivery_radius_km: 5,
                        delivery_price_da: 0,
                        panic_mode: false,
                        commission_rate: 5,
                        created_at: order.created_at,
                    }
                )
            }

            for (const item of order.items) {
                const menuItem: MenuItem = menuById.get(item.menu_item_id) ?? {
                    id: item.menu_item_id,
                    restaurant_id: order.restaurant_id,
                    name: item.name,
                    price_da: item.price_da,
                    category: '',
                    available: true,
                    stock_quantity: 9999,
                    preparation_time_min: 15,
                }
                addItem(menuItem, item.quantity, item.notes)
            }
            router.push('/cart')
        } catch (err) {
            setActionError(err instanceof ApiError ? err.message : 'تعذر إعادة الطلب')
        } finally {
            setReorderingId(null)
        }
    }

    if (!isAuthenticated) {
        return (
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
                <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                    <LogIn size={40} className="text-[var(--text-muted)]" strokeWidth={1.5} />
                </div>
                <h1 className="text-3xl font-bold font-drama italic tracking-tight text-[var(--text-primary)] mb-2">سجل الطلبات</h1>
                <p className="text-sm text-[var(--text-secondary)] mb-8 max-w-xs">
                    يرجى تسجيل الدخول لعرض طلباتك ومتابعتها لحظياً.
                </p>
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
            </div>

            {actionError && (
                <div className="mx-6 mt-4 card p-4 border border-red-500/30 bg-red-500/5 flex items-start justify-between gap-3">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">{actionError}</p>
                    <button onClick={() => setActionError(null)} aria-label="إغلاق التنبيه">
                        <XCircle size={16} className="text-[var(--text-muted)]" />
                    </button>
                </div>
            )}

            {error && (
                <div className="mx-6 mt-4 card p-4 border border-red-500/30 bg-red-500/5 flex items-center justify-between gap-3">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">{error}</p>
                    <button
                        onClick={() => void loadOrders()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)]"
                    >
                        <RefreshCw size={12} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {/* Loading State */}
            {isLoading ? (
                <div className="px-6 py-20 flex flex-col items-center justify-center">
                    <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                    <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل الطلبات...</p>
                </div>
            ) : (
                /* Orders List */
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
                            const status = statusConfig[order.status] ?? statusConfig.pending
                            const StatusIcon = status.icon
                            const restaurantName = order.restaurant_name || 'المطعم'
                            const isActive = order.status !== 'delivered' && order.status !== 'cancelled'
                            const currentStep = TRACKING_STEPS.findIndex((step) => step.status === order.status)
                            const isExpanded = expandedId === order.id
                            const canCancel = order.status === 'pending' || order.status === 'accepted'
                            const canReorder = order.status === 'delivered' || order.status === 'cancelled'

                            return (
                                <div key={order.id} className="order-card card p-5 border border-[var(--border)] transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)] relative overflow-hidden group">
                                    {/* Subtle background glow based on status */}
                                    {order.status === 'cooking' && (
                                        <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--warning)] opacity-[0.03] blur-2xl rounded-full" />
                                    )}

                                    {/* Header */}
                                    <div className="flex items-center justify-between mb-4 relative z-10">
                                        <div className="flex items-center gap-4">
                                            <div className="relative w-12 h-12 rounded-[1rem] overflow-hidden shadow-sm group-hover:scale-105 transition-transform duration-500 bg-[var(--background)] flex items-center justify-center">
                                                {order.restaurant_image ? (
                                                    <Image src={order.restaurant_image} alt={restaurantName} fill className="object-cover" />
                                                ) : (
                                                    <UtensilsCrossed size={20} className="text-[var(--text-muted)]" />
                                                )}
                                            </div>
                                            <div>
                                                <h3 className="font-bold text-base font-drama text-[var(--text-primary)] truncate max-w-[120px]">{restaurantName}</h3>
                                                <p className="text-[11px] text-[var(--text-muted)] font-bold uppercase mt-0.5">طلب #{order.order_number}</p>
                                            </div>
                                        </div>
                                        <div
                                            className="px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 shadow-sm border"
                                            style={{ backgroundColor: `${status.color}15`, color: status.color, borderColor: `${status.color}30` }}
                                        >
                                            <StatusIcon size={12} strokeWidth={3} />
                                            {status.label}
                                        </div>
                                    </div>

                                    {/* Items */}
                                    <div className="text-xs font-medium text-[var(--text-secondary)] mb-4 relative z-10 leading-relaxed bg-[var(--background)] p-3 rounded-[1rem] border border-[var(--border)]">
                                        {order.items.map((item, idx) => (
                                            <span key={`${item.menu_item_id}-${idx}`} className="inline-block">
                                                <strong className="text-[var(--text-primary)]">{item.quantity}×</strong> {item.name}
                                                {idx < order.items.length - 1 && <span className="text-[var(--border)] mx-1">|</span>}
                                            </span>
                                        ))}
                                    </div>

                                    {/* Active Tracking Timeline */}
                                    {isActive && currentStep >= 0 && (
                                        <div className="flex items-start gap-1 mb-4 relative z-10">
                                            {TRACKING_STEPS.map((step, idx) => {
                                                const reached = idx <= currentStep
                                                const current = idx === currentStep
                                                return (
                                                    <div key={step.status} className="flex-1 flex flex-col items-center gap-1">
                                                        <div className={`h-1.5 w-full rounded-full ${reached ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`} />
                                                        <span className={`text-[11px] font-bold ${current ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}>
                                                            {step.label}
                                                        </span>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}

                                    {order.status === 'cancelled' && order.cancellation_reason && (
                                        <p className="text-[11px] font-medium text-red-500 mb-4 relative z-10">
                                            سبب الإلغاء: {order.cancellation_reason}
                                        </p>
                                    )}

                                    {/* Footer */}
                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border)] relative z-10">
                                        <div className="flex items-center gap-3">
                                            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase bg-[var(--background)] px-2 py-1 rounded-md border border-[var(--border)]">{formatDate(order.created_at)}</span>
                                            <span className="font-bold text-base text-[var(--primary)] font-drama" dir="ltr">{order.total_da.toLocaleString()} دج</span>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {canCancel && (
                                                <button
                                                    onClick={() => void handleCancel(order.id)}
                                                    disabled={cancellingId === order.id}
                                                    className="flex items-center gap-1.5 px-3 py-2 bg-red-500/10 text-red-600 rounded-full text-[11px] font-bold border border-red-500/20 transition-all hover:bg-red-500/15 disabled:opacity-50"
                                                >
                                                    {cancellingId === order.id ? <Loader2 size={13} className="animate-spin" /> : <XCircle size={13} />}
                                                    إلغاء الطلب
                                                </button>
                                            )}

                                            {canReorder && (
                                                <button
                                                    onClick={() => void handleReorder(order)}
                                                    disabled={reorderingId === order.id}
                                                    className="flex items-center gap-1.5 px-4 py-2 bg-[var(--primary)] text-white rounded-full text-[11px] font-bold uppercase transition-all hover:bg-[var(--primary-dark)] shadow-[var(--shadow-sm)] hover:scale-105 active:scale-95 disabled:opacity-60"
                                                >
                                                    {reorderingId === order.id ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                                                    إعادة الطلب
                                                </button>
                                            )}

                                            <button
                                                onClick={() => setExpandedId(isExpanded ? null : order.id)}
                                                className="flex items-center gap-1 px-3 py-2 rounded-full text-[11px] font-bold bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                                                aria-expanded={isExpanded}
                                            >
                                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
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
                                                    <MapPin size={14} className="text-[var(--primary)] shrink-0 mt-0.5" />
                                                    <span>{order.delivery_location.address}</span>
                                                </div>
                                            )}
                                            {order.delivery_notes && (
                                                <p className="text-[var(--text-muted)]">ملاحظات: {order.delivery_notes}</p>
                                            )}
                                            {order.restaurant_phone && (
                                                <a
                                                    href={`tel:${order.restaurant_phone}`}
                                                    className="flex items-center gap-2 text-[var(--primary)] font-bold"
                                                    dir="ltr"
                                                >
                                                    <Phone size={14} />
                                                    {order.restaurant_phone}
                                                </a>
                                            )}

                                            <div className="bg-[var(--background)] rounded-[1rem] border border-[var(--border)] p-3 space-y-2">
                                                {order.items.map((item, idx) => (
                                                    <div key={`detail-${item.menu_item_id}-${idx}`} className="flex justify-between gap-3 text-[var(--text-secondary)]">
                                                        <span>
                                                            <strong className="text-[var(--text-primary)]">{item.quantity}×</strong> {item.name}
                                                            {item.notes && <span className="block text-[11px] text-[var(--text-muted)] mt-0.5">{item.notes}</span>}
                                                        </span>
                                                        <span dir="ltr" className="shrink-0">{(item.price_da * item.quantity).toLocaleString()} دج</span>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="space-y-1.5 text-[var(--text-secondary)]">
                                                <div className="flex justify-between">
                                                    <span>المجموع الفرعي</span>
                                                    <span dir="ltr">{order.subtotal_da.toLocaleString()} دج</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span>رسوم التوصيل</span>
                                                    <span dir="ltr">{order.delivery_fee_da === 0 ? 'مجاني' : `${order.delivery_fee_da.toLocaleString()} دج`}</span>
                                                </div>
                                                {order.discount_da > 0 && (
                                                    <div className="flex justify-between text-emerald-600">
                                                        <span>الخصم</span>
                                                        <span dir="ltr">-{order.discount_da.toLocaleString()} دج</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between font-bold text-[var(--text-primary)] pt-1.5 border-t border-[var(--border)]">
                                                    <span>الإجمالي</span>
                                                    <span dir="ltr">{order.total_da.toLocaleString()} دج</span>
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
