'use client'

import { useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    Clock,
    Flame,
    ListTodo,
    Loader2,
    PackageCheck,
    PhoneCall,
    Printer,
    RefreshCw,
    UtensilsCrossed,
    XCircle,
} from 'lucide-react'
import {
    fetchVendorKitchenOrders,
    fetchVendorOverview,
    subscribeOrderEvents,
    updateVendorOrderStatus,
    updateVendorPanicMode,
} from '@/lib/api/client'
import type { Order, OrderStatus } from '@/lib/types'

type ActiveStatus = 'pending' | 'accepted' | 'cooking' | 'ready'

interface StatusFlow {
    label: string
    next: OrderStatus
    nextLabel: string
    badgeClass: string
    buttonClass: string
}

const STATUS_FLOW: Record<ActiveStatus, StatusFlow> = {
    pending: {
        label: 'طلب جديد',
        next: 'accepted',
        nextLabel: 'قبول الطلب',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
        buttonClass: 'bg-[var(--primary)] text-white hover:opacity-90',
    },
    accepted: {
        label: 'تم القبول',
        next: 'cooking',
        nextLabel: 'بدء التحضير',
        badgeClass: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
        buttonClass: 'bg-[var(--primary)] text-white hover:opacity-90',
    },
    cooking: {
        label: 'قيد الطهي',
        next: 'ready',
        nextLabel: 'تأكيد الجاهزية',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
        buttonClass: 'bg-[var(--primary)] text-white hover:opacity-90',
    },
    ready: {
        label: 'جاهز للتسليم',
        next: 'delivered',
        nextLabel: 'تسليم الطلب',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
        buttonClass: 'bg-[var(--text-primary)] text-[var(--background)] hover:opacity-90',
    },
}

function getStatusFlow(status: OrderStatus): StatusFlow | null {
    if (status === 'pending' || status === 'accepted' || status === 'cooking' || status === 'ready') {
        return STATUS_FLOW[status]
    }
    return null
}

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

function timeSince(iso: string): string {
    const timestamp = new Date(iso).getTime()
    if (!Number.isFinite(timestamp)) return ''
    const diffMinutes = Math.floor((Date.now() - timestamp) / 60000)
    if (diffMinutes < 1) return 'الآن'
    if (diffMinutes < 60) return `${diffMinutes} دقيقة`
    const hours = Math.floor(diffMinutes / 60)
    if (hours < 24) return `${hours} ساعة`
    return `${Math.floor(hours / 24)} يوم`
}

export default function KitchenPage() {
    const [orders, setOrders] = useState<Order[]>([])
    const [restaurantId, setRestaurantId] = useState<string | null>(null)
    const [restaurantName, setRestaurantName] = useState('')
    const [panicMode, setPanicMode] = useState(false)
    const [panicBusy, setPanicBusy] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [busyOrderId, setBusyOrderId] = useState<string | null>(null)
    const [refreshTick, setRefreshTick] = useState(0)
    const [cancelTarget, setCancelTarget] = useState<Order | null>(null)
    const [cancelReason, setCancelReason] = useState('')
    const cancelDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        let cancelled = false
        Promise.all([fetchVendorKitchenOrders(), fetchVendorOverview()])
            .then(([kitchen, overview]) => {
                if (cancelled) return
                setRestaurantId(overview.restaurant.id)
                setRestaurantName(overview.restaurant.name)
                setOrders(kitchen.orders)
                setPanicMode(kitchen.panic_mode)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل طلبات المطبخ')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [refreshTick])

    useEffect(() => {
        if (!restaurantId) return
        return subscribeOrderEvents(
            { kind: 'kitchen', restaurantId },
            (event) => {
                if (event.type === 'panic_mode_updated' && typeof event.panic_mode === 'boolean') {
                    setPanicMode(event.panic_mode)
                }
                setRefreshTick((tick) => tick + 1)
            },
            () => {
                setRefreshTick((tick) => tick + 1)
            }
        )
    }, [restaurantId])

    const reload = () => {
        setLoading(true)
        setError(null)
        setRefreshTick((tick) => tick + 1)
    }

    const handlePanicToggle = async () => {
        const next = !panicMode
        setPanicBusy(true)
        setActionError(null)
        try {
            const { restaurant } = await updateVendorPanicMode(next)
            setPanicMode(restaurant.panic_mode)
            setRefreshTick((tick) => tick + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تحديث حالة الطوارئ')
        } finally {
            setPanicBusy(false)
        }
    }

    const handleStatusUpdate = async (order: Order, nextStatus: OrderStatus, reason?: string) => {
        setBusyOrderId(order.id)
        setActionError(null)
        try {
            const { order: updated } = await updateVendorOrderStatus(order.id, nextStatus, reason)
            if (nextStatus === 'delivered' || nextStatus === 'cancelled') {
                setOrders((current) => current.filter((item) => item.id !== updated.id))
            } else {
                setOrders((current) => current.map((item) => (item.id === updated.id ? updated : item)))
            }
            setRefreshTick((tick) => tick + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تحديث حالة الطلب')
        } finally {
            setBusyOrderId(null)
        }
    }

    const openCancelDialog = (order: Order) => {
        setCancelTarget(order)
        setCancelReason('')
        setActionError(null)
        cancelDialogRef.current?.showModal()
    }

    const closeCancelDialog = () => {
        cancelDialogRef.current?.close()
        setCancelTarget(null)
        setCancelReason('')
    }

    const confirmCancel = () => {
        if (!cancelTarget) return
        const target = cancelTarget
        const reason = cancelReason.trim() || undefined
        closeCancelDialog()
        void handleStatusUpdate(target, 'cancelled', reason)
    }

    const counts = {
        pending: orders.filter((order) => order.status === 'pending').length,
        accepted: orders.filter((order) => order.status === 'accepted').length,
        cooking: orders.filter((order) => order.status === 'cooking').length,
        ready: orders.filter((order) => order.status === 'ready').length,
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">لوحة المطبخ المركزية</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        {restaurantName || 'مركز التحكم بالطلبات'}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={reload}
                        disabled={loading}
                        aria-label="تحديث الطلبات"
                        className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50 transition-colors"
                    >
                        <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        onClick={() => void handlePanicToggle()}
                        disabled={panicBusy}
                        aria-pressed={panicMode}
                        className={`flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all border disabled:opacity-50 ${
                            panicMode
                                ? 'bg-[var(--error)] text-white border-[var(--error)]'
                                : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20 hover:bg-[var(--error)]/20'
                        }`}
                    >
                        <AlertTriangle size={16} />
                        {panicBusy ? 'جارٍ التحديث...' : panicMode ? 'إيقاف الطوارئ' : 'حالة الطوارئ'}
                    </button>
                </div>
            </header>

            {panicMode && (
                <div role="status" className="bg-[var(--error)] text-white text-center py-3 px-4 text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 rounded-2xl">
                    <AlertTriangle size={16} />
                    وضع الطوارئ نشط — استقبال الطلبات متوقف مؤقتاً
                    <AlertTriangle size={16} />
                </div>
            )}

            {actionError && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {actionError}
                    <button type="button" onClick={() => setActionError(null)} className="mr-auto text-xs underline">
                        إغلاق
                    </button>
                </div>
            )}

            {error && (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {error}
                    <button type="button" onClick={reload} className="mr-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <section aria-label="ملخص طلبات المطبخ" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                        <ListTodo size={17} />
                    </div>
                    <div>
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">وارد جديد</span>
                        <span className="block text-2xl font-drama font-bold">{counts.pending}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center">
                        <Clock size={17} />
                    </div>
                    <div>
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">تم القبول</span>
                        <span className="block text-2xl font-drama font-bold">{counts.accepted}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--warning)]/10 text-[var(--warning)] flex items-center justify-center">
                        <Flame size={17} />
                    </div>
                    <div>
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">قيد الطهي</span>
                        <span className="block text-2xl font-drama font-bold">{counts.cooking}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--success)]/10 text-[var(--success)] flex items-center justify-center">
                        <PackageCheck size={17} />
                    </div>
                    <div>
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">جاهز للتسليم</span>
                        <span className="block text-2xl font-drama font-bold">{counts.ready}</span>
                    </div>
                </div>
            </section>

            {loading && orders.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]">
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p role="status" className="text-sm font-semibold">جارٍ تحميل طلبات المطبخ...</p>
                </div>
            ) : orders.length === 0 ? (
                <div className="border-2 border-dashed border-[var(--border)] rounded-[var(--radius-lg)] p-12 flex flex-col items-center justify-center text-center">
                    <div className="w-16 h-16 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-4 text-[var(--text-muted)]">
                        <UtensilsCrossed size={28} />
                    </div>
                    <p className="text-lg font-drama font-bold">لا توجد طلبات جارية</p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mt-2">
                        المطبخ في وضع الاستعداد الكامل
                    </p>
                </div>
            ) : (
                <section aria-label="طلبات المطبخ" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {orders.map((order) => {
                        const flow = getStatusFlow(order.status)
                        const busy = busyOrderId === order.id
                        return (
                            <article
                                key={order.id}
                                className="card p-5 flex flex-col justify-between border border-[var(--border)]"
                            >
                                <div>
                                    <div className="flex items-start justify-between gap-3 mb-4">
                                        <div className="flex flex-col gap-2">
                                            <span className="text-xl font-drama font-bold">#{order.order_number}</span>
                                            {flow && (
                                                <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest border w-fit uppercase ${flow.badgeClass}`}>
                                                    {flow.label}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-col items-end gap-1">
                                            <span className="text-[10px] font-bold text-[var(--text-muted)] bg-[var(--background)] px-2 py-1 rounded-md border border-[var(--border)]">
                                                {timeSince(order.created_at)}
                                            </span>
                                            {order.is_delivery && (
                                                <span className="px-2 py-1 bg-purple-500/10 border border-purple-500/20 text-purple-600 rounded-md text-[10px] font-bold uppercase">
                                                    توصيل
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-[var(--border)] text-sm">
                                        <div>
                                            <p className="font-bold">{order.customer_name || 'عميل'}</p>
                                            {order.customer_phone && (
                                                <p className="text-xs text-[var(--text-secondary)]" dir="ltr">{order.customer_phone}</p>
                                            )}
                                        </div>
                                        <span className="font-bold" dir="ltr">{formatDa(order.total_da)}</span>
                                    </div>

                                    <div className="space-y-2.5 mb-4">
                                        {order.items.map((item, index) => (
                                            <div
                                                key={`${order.id}-${item.menu_item_id}-${index}`}
                                                className="flex gap-3 bg-[var(--background)] p-3 rounded-2xl border border-[var(--border)]"
                                            >
                                                <span className="bg-[var(--text-primary)] text-[var(--background)] text-xs font-bold w-7 h-7 rounded-lg flex items-center justify-center shrink-0">
                                                    {item.quantity}×
                                                </span>
                                                <div className="flex-1">
                                                    <span className="font-bold text-sm">{item.name}</span>
                                                    {item.notes && (
                                                        <p className="text-[11px] font-bold text-[var(--warning)] mt-1.5 bg-[var(--warning)]/10 px-2 py-1.5 rounded-lg border border-[var(--warning)]/20">
                                                            توضيح: {item.notes}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {order.is_delivery && order.delivery_location?.address && (
                                        <p className="text-xs text-[var(--text-secondary)] mb-2">
                                            عنوان التوصيل: {order.delivery_location.address}
                                        </p>
                                    )}
                                    {order.delivery_notes && (
                                        <p className="text-xs text-[var(--warning)] mb-2">
                                            ملاحظات التوصيل: {order.delivery_notes}
                                        </p>
                                    )}
                                </div>

                                <div className="mt-4 space-y-2">
                                    {flow && (
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                onClick={() => void handleStatusUpdate(order, flow.next)}
                                                disabled={busy}
                                                className={`flex-1 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all disabled:opacity-50 ${flow.buttonClass}`}
                                            >
                                                {busy ? 'جارٍ التحديث...' : flow.nextLabel}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => openCancelDialog(order)}
                                                disabled={busy}
                                                className="px-3 py-3 rounded-xl border border-[var(--error)]/30 text-[var(--error)] text-xs font-bold hover:bg-[var(--error)]/10 disabled:opacity-50"
                                            >
                                                إلغاء
                                            </button>
                                        </div>
                                    )}
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (order.customer_phone) {
                                                    window.location.href = `tel:${order.customer_phone}`
                                                }
                                            }}
                                            disabled={!order.customer_phone || busy}
                                            aria-label={order.customer_phone ? `اتصال بالعميل ${order.customer_phone}` : 'لا يوجد رقم هاتف'}
                                            title={order.customer_phone ? `اتصال بـ ${order.customer_phone}` : 'لا يوجد رقم هاتف'}
                                            className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-40"
                                        >
                                            <PhoneCall size={16} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => window.print()}
                                            aria-label={`طباعة الطلب #${order.order_number}`}
                                            className="p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)]"
                                        >
                                            <Printer size={16} />
                                        </button>
                                    </div>
                                </div>
                            </article>
                        )
                    })}
                </section>
            )}

            <dialog
                ref={cancelDialogRef}
                aria-labelledby="cancel-dialog-title"
                onClose={() => {
                    setCancelTarget(null)
                    setCancelReason('')
                }}
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="cancel-dialog-title" className="text-lg font-bold font-drama mb-2">
                    إلغاء الطلب {cancelTarget ? `#${cancelTarget.order_number}` : ''}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-4 leading-relaxed">
                    سيتم إلغاء الطلب وإعادة الكميات إلى مخزون القائمة. لا يمكن التراجع عن الإلغاء.
                </p>
                <form
                    onSubmit={(event) => {
                        event.preventDefault()
                        confirmCancel()
                    }}
                >
                    <label htmlFor="cancel-reason" className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                        سبب الإلغاء (اختياري)
                    </label>
                    <textarea
                        id="cancel-reason"
                        name="reason"
                        rows={3}
                        value={cancelReason}
                        onChange={(event) => setCancelReason(event.target.value)}
                        className="w-full"
                        placeholder="مثال: نفاد أحد المكونات"
                    />
                    <div className="flex justify-end gap-2 mt-5">
                        <button
                            type="button"
                            autoFocus
                            onClick={closeCancelDialog}
                            className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            رجوع
                        </button>
                        <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--error)] text-white text-xs font-bold"
                        >
                            <XCircle size={15} />
                            تأكيد الإلغاء
                        </button>
                    </div>
                </form>
            </dialog>
        </div>
    )
}
