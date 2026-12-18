'use client'

import { useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Flame,
    ListTodo,
    Loader2,
    PackageCheck,
    PhoneCall,
    Printer,
    RefreshCw,
    Store,
    UtensilsCrossed,
    XCircle,
} from 'lucide-react'
import {
    ApiError,
    fetchVendorKitchenOrders,
    fetchVendorOverview,
    fetchVendorRestaurants,
    subscribeOrderEvents,
    updateVendorOrderStatus,
    updateVendorPanicMode,
} from '@/lib/api/client'
import {
    formatDa,
    formatRelativeTime as timeSince,
    getVendorStatus,
    ORDER_STATUS_META,
    VENDOR_STATUS_META,
} from '@/lib/format'
import type { Order, OrderStatus, Restaurant } from '@/lib/types'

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
        badgeClass: ORDER_STATUS_META.pending.badgeClass,
        buttonClass: 'bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90',
    },
    accepted: {
        label: 'تم القبول',
        next: 'cooking',
        nextLabel: 'بدء التحضير',
        badgeClass: ORDER_STATUS_META.accepted.badgeClass,
        buttonClass: 'bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90',
    },
    cooking: {
        label: 'قيد الطهي',
        next: 'ready',
        nextLabel: 'تأكيد الجاهزية',
        badgeClass: ORDER_STATUS_META.cooking.badgeClass,
        buttonClass: 'bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90',
    },
    ready: {
        label: 'جاهز للتسليم',
        next: 'delivered',
        nextLabel: 'تسليم الطلب',
        badgeClass: ORDER_STATUS_META.ready.badgeClass,
        buttonClass: 'bg-[var(--text-primary)] text-[var(--background)] hover:opacity-90',
    },
}

function getStatusFlow(status: OrderStatus): StatusFlow | null {
    if (status === 'pending' || status === 'accepted' || status === 'cooking' || status === 'ready') {
        return STATUS_FLOW[status]
    }
    return null
}

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'

const PANIC_DURATION_OPTIONS = [
    { value: '30', label: '30 دقيقة' },
    { value: '60', label: '60 دقيقة' },
    { value: '120', label: 'ساعتان' },
    { value: '', label: 'بدون مدة محددة' },
] as const

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        switch (error.code) {
            case 'RESTAURANT_SUSPENDED':
                return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تعديلها حالياً.'
            case 'INVALID_TRANSITION':
                return 'تغيرت حالة الطلب من طرف آخر. تم تحديث قائمة الطلبات.'
            default:
                return error.message || fallback
        }
    }
    if (error instanceof Error && error.message) return error.message
    return fallback
}

function readInitialRestaurantId(): string | null {
    if (typeof window === 'undefined') return null
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('restaurant_id')?.trim()
        if (fromUrl) return fromUrl
        return window.localStorage.getItem(RESTAURANT_STORAGE_KEY)?.trim() || null
    } catch {
        return null
    }
}

function useVendorRestaurantSelection() {
    const [restaurantId, setRestaurantId] = useState<string | null>(null)
    const [ready, setReady] = useState(false)
    const [selectionError, setSelectionError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null

        const clearFallback = () => {
            if (fallbackTimer) {
                clearTimeout(fallbackTimer)
                fallbackTimer = null
            }
        }

        const applySelection = (nextId: string | null, error: string | null) => {
            if (cancelled) return
            setRestaurantId(nextId)
            setSelectionError(error)
            setReady(true)
        }

        const initial = readInitialRestaurantId()
        if (initial) {
            applySelection(initial, null)
        } else {
            fallbackTimer = setTimeout(() => {
                fetchVendorRestaurants()
                    .then(({ restaurants }) => {
                        if (cancelled) return
                        const urlId = new URLSearchParams(window.location.search)
                            .get('restaurant_id')
                            ?.trim() || ''
                        let storedId = ''
                        try {
                            storedId = window.localStorage.getItem(RESTAURANT_STORAGE_KEY)?.trim() || ''
                        } catch {
                            storedId = ''
                        }
                        const validId = [urlId, storedId].find(
                            (candidate) =>
                                candidate !== '' &&
                                restaurants.some((restaurant) => restaurant.id === candidate)
                        )
                        const chosen = validId || restaurants[0]?.id || null
                        if (chosen) {
                            try {
                                window.localStorage.setItem(RESTAURANT_STORAGE_KEY, chosen)
                            } catch {
                                // Ignore storage errors.
                            }
                        }
                        applySelection(chosen, null)
                    })
                    .catch((err) => {
                        applySelection(null, getErrorMessage(err, 'تعذر تحميل قائمة المنشآت'))
                    })
            }, 500)
        }

        const handleChange = (event: Event) => {
            clearFallback()
            const detail = (event as CustomEvent<RestaurantSelectionDetail>).detail
            const nextId =
                typeof detail?.restaurantId === 'string' && detail.restaurantId.trim()
                    ? detail.restaurantId.trim()
                    : null
            applySelection(nextId, detail?.error ?? null)
        }

        window.addEventListener(RESTAURANT_CHANGE_EVENT, handleChange)
        return () => {
            cancelled = true
            clearFallback()
            window.removeEventListener(RESTAURANT_CHANGE_EVENT, handleChange)
        }
    }, [])

    return { restaurantId, ready, selectionError }
}

function isEffectivePanicActive(
    panicMode: boolean,
    panicUntil: string | null | undefined,
    nowMs: number
): boolean {
    if (!panicMode) return false
    if (!panicUntil) return true
    const untilMs = new Date(panicUntil).getTime()
    if (!Number.isFinite(untilMs)) return true
    return untilMs > nowMs
}

function formatClockTime(iso: string): string {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return date.toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' })
}

function formatCountdown(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }
    return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function ModerationBanner({ restaurant }: { restaurant: Restaurant }) {
    const status = getVendorStatus(restaurant)
    if (status === 'active') return null
    const meta = VENDOR_STATUS_META[status]
    return (
        <div
            role="status"
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold ${meta.badgeClass}`}
        >
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
                <p className="font-bold">{meta.label}</p>
                <p className="mt-1 text-xs leading-relaxed">
                    {status === 'pending'
                        ? 'منشأتك قيد المراجعة من قبل الإدارة. قد تتطلب بعض العمليات الاعتماد أولاً.'
                        : 'تم إيقاف المنشأة من قبل الإدارة. لا يمكن تعديل البيانات أو استقبال الطلبات حتى إعادة تفعيلها.'}
                </p>
            </div>
        </div>
    )
}

function NoRestaurantState({ error }: { error?: string | null }) {
    return (
        <div className="card mx-auto flex max-w-lg flex-col items-center gap-3 p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                <Store size={26} />
            </div>
            <h1 className="text-xl font-bold font-drama">
                {error ? 'تعذر تحميل المنشآت' : 'لا توجد منشأة مرتبطة بحسابك'}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {error
                    ? error
                    : 'لم نعثر على أي منشأة مسجلة لهذا الحساب. تواصل مع الإدارة لإضافة منشأتك أو تحقق من رابط المنشأة.'}
            </p>
            {error && (
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-[var(--on-primary)]"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            )}
        </div>
    )
}

export default function KitchenPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [orders, setOrders] = useState<Order[]>([])
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [panicMode, setPanicMode] = useState(false)
    const [panicUntil, setPanicUntil] = useState<string | null>(null)
    const [panicDuration, setPanicDuration] = useState('60')
    const [panicBusy, setPanicBusy] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busyOrderId, setBusyOrderId] = useState<string | null>(null)
    const [refreshRequest, setRefreshRequest] = useState({ token: 0, silent: false })
    const [nowMs, setNowMs] = useState(0)
    const [cancelTarget, setCancelTarget] = useState<Order | null>(null)
    const [cancelReason, setCancelReason] = useState('')

    const lastRestaurantIdRef = useRef<string | null>(null)
    const requestSeqRef = useRef(0)
    const cancelDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (!selectionReady) return
        setOrders([])
        setRestaurant(null)
        setPanicMode(false)
        setPanicUntil(null)
        setError(null)
        setActionError(null)
        setNotice(null)
        setBusyOrderId(null)
        setCancelTarget(null)
        setCancelReason('')
        if (cancelDialogRef.current?.open) {
            cancelDialogRef.current.close()
        }
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        const silent = refreshRequest.silent && lastRestaurantIdRef.current === restaurantId
        lastRestaurantIdRef.current = restaurantId
        const seq = requestSeqRef.current + 1
        requestSeqRef.current = seq
        let cancelled = false

        if (!silent) setLoading(true)

        Promise.all([
            fetchVendorKitchenOrders(restaurantId),
            fetchVendorOverview(restaurantId),
        ])
            .then(([kitchen, overview]) => {
                if (cancelled || seq !== requestSeqRef.current) return
                setOrders(kitchen.orders)
                setPanicMode(kitchen.panic_mode)
                setPanicUntil(kitchen.panic_until ?? null)
                setRestaurant(overview.restaurant)
                setError(null)
            })
            .catch((err) => {
                if (cancelled || seq !== requestSeqRef.current) return
                setError(getErrorMessage(err, 'تعذر تحميل طلبات المطبخ'))
            })
            .finally(() => {
                if (!cancelled && seq === requestSeqRef.current && !silent) {
                    setLoading(false)
                }
            })

        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, refreshRequest])

    useEffect(() => {
        if (!restaurantId) return
        return subscribeOrderEvents(
            { kind: 'kitchen', restaurantId },
            (event) => {
                if (event.restaurant_id && event.restaurant_id !== restaurantId) return
                if (event.type === 'panic_mode_updated' && typeof event.panic_mode === 'boolean') {
                    setPanicMode(event.panic_mode)
                    if (!event.panic_mode) setPanicUntil(null)
                }
                if (event.order) {
                    const incoming = event.order
                    setOrders((current) => {
                        const isActive =
                            incoming.status === 'pending' ||
                            incoming.status === 'accepted' ||
                            incoming.status === 'cooking' ||
                            incoming.status === 'ready'
                        if (!isActive) {
                            return current.filter((item) => item.id !== incoming.id)
                        }
                        const exists = current.some((item) => item.id === incoming.id)
                        return exists
                            ? current.map((item) => (item.id === incoming.id ? incoming : item))
                            : [...current, incoming]
                    })
                }
                setRefreshRequest((prev) => ({ token: prev.token + 1, silent: true }))
            },
            () => {
                setRefreshRequest((prev) => ({ token: prev.token + 1, silent: true }))
            }
        )
    }, [restaurantId])

    const currentNow = Math.max(nowMs, Date.now())
    const panicActive = isEffectivePanicActive(panicMode, panicUntil, currentNow)

    useEffect(() => {
        if (!panicActive || !panicUntil) return
        const untilMs = new Date(panicUntil).getTime()
        if (!Number.isFinite(untilMs)) return
        setNowMs(Date.now())
        const timer = setInterval(() => setNowMs(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [panicActive, panicUntil])

    const reload = () => {
        setLoading(true)
        setError(null)
        setRefreshRequest((prev) => ({ token: prev.token + 1, silent: false }))
    }

    const silentRefresh = () => {
        setRefreshRequest((prev) => ({ token: prev.token + 1, silent: true }))
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل طلبات المطبخ...</p>
            </div>
        )
    }

    if (!restaurantId) {
        return <NoRestaurantState error={selectionError} />
    }

    if (loading && !restaurant) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل طلبات المطبخ...</p>
            </div>
        )
    }

    if (error && !restaurant) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={reload}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!restaurant) return null

    const vendorStatus = getVendorStatus(restaurant)
    const isSuspended = vendorStatus === 'suspended' || !restaurant.is_active
    const panicUntilMs = panicUntil ? new Date(panicUntil).getTime() : null
    const hasCountdown = panicUntilMs !== null && Number.isFinite(panicUntilMs)
    const panicRemainingMs = hasCountdown && panicUntilMs !== null ? Math.max(panicUntilMs - currentNow, 0) : null

    const handlePanicToggle = async () => {
        if (panicBusy) return
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل وضع الطوارئ.')
            return
        }
        const next = !panicActive
        const durationLabel =
            PANIC_DURATION_OPTIONS.find((option) => option.value === panicDuration)?.label ?? ''
        const durationMinutes =
            next && panicDuration !== '' ? Number(panicDuration) : undefined

        setPanicBusy(true)
        setActionError(null)
        setNotice(null)
        try {
            const { restaurant: updated } = await updateVendorPanicMode(
                next,
                durationMinutes,
                restaurantId
            )
            setRestaurant(updated)
            setPanicMode(updated.panic_mode)
            setPanicUntil(updated.panic_until ?? null)
            setNotice(
                next
                    ? `تم تفعيل وضع الطوارئ${durationMinutes ? ` لمدة ${durationLabel}` : ' بدون مدة محددة'}.`
                    : 'تم إيقاف وضع الطوارئ.'
            )
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تحديث حالة الطوارئ'))
        } finally {
            setPanicBusy(false)
        }
    }

    const handleStatusUpdate = async (order: Order, nextStatus: OrderStatus, reason?: string) => {
        if (busyOrderId) return
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تحديث حالات الطلبات.')
            return
        }
        setBusyOrderId(order.id)
        setActionError(null)
        setNotice(null)
        try {
            const { order: updated } = await updateVendorOrderStatus(
                order.id,
                nextStatus,
                reason,
                restaurantId
            )
            if (nextStatus === 'delivered' || nextStatus === 'cancelled') {
                setOrders((current) => current.filter((item) => item.id !== updated.id))
            } else {
                setOrders((current) =>
                    current.map((item) => (item.id === updated.id ? updated : item))
                )
            }
            silentRefresh()
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تحديث حالة الطلب'))
            if (
                err instanceof ApiError &&
                (err.code === 'INVALID_TRANSITION' || err.code === 'RESTAURANT_SUSPENDED')
            ) {
                silentRefresh()
            }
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
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">لوحة المطبخ المركزية</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={reload}
                        disabled={loading}
                        aria-label="تحديث الطلبات"
                        className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50 transition-colors"
                    >
                        <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <select
                        aria-label="مدة وضع الطوارئ"
                        value={panicDuration}
                        onChange={(event) => setPanicDuration(event.target.value)}
                        disabled={panicBusy || isSuspended || panicActive}
                        className="w-auto max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-50"
                    >
                        {PANIC_DURATION_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                    <button
                        type="button"
                        onClick={() => void handlePanicToggle()}
                        disabled={panicBusy || isSuspended}
                        aria-pressed={panicActive}
                        className={`flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all border disabled:opacity-50 ${
                            panicActive
                                ? 'bg-[var(--error-text)] text-[var(--on-primary)] border-[var(--error-text)]'
                                : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20 hover:bg-[var(--error)]/20'
                        }`}
                    >
                        <AlertTriangle size={16} />
                        {panicBusy
                            ? 'جارٍ التحديث...'
                            : panicActive
                                ? 'إيقاف الطوارئ'
                                : 'تفعيل الطوارئ'}
                    </button>
                </div>
            </header>

            <ModerationBanner restaurant={restaurant} />

            {panicActive && (
                <div
                    role="status"
                    className="flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-[var(--error-text)] px-4 py-3 text-center text-xs font-bold text-[var(--on-primary)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span>وضع الطوارئ نشط — استقبال الطلبات متوقف مؤقتاً</span>
                    {hasCountdown && panicRemainingMs !== null && panicUntil ? (
                        <span className="inline-flex flex-wrap items-center justify-center gap-1">
                            <span dir="ltr">({formatCountdown(panicRemainingMs)})</span>
                            <span>ينتهي في {formatClockTime(panicUntil)}</span>
                        </span>
                    ) : (
                        <span>بدون مدة محددة</span>
                    )}
                    <AlertTriangle size={16} className="shrink-0" />
                </div>
            )}

            {notice && (
                <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success-text)]"
                >
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{notice}</span>
                </div>
            )}

            {actionError && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="ms-auto text-xs underline"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <button type="button" onClick={reload} className="ms-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <section aria-label="ملخص طلبات المطبخ" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="card p-4 flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center">
                        <ListTodo size={17} />
                    </div>
                    <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">وارد جديد</span>
                        <span className="block text-2xl font-drama font-bold">{counts.pending}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-xl bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] flex items-center justify-center">
                        <Clock size={17} />
                    </div>
                    <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">تم القبول</span>
                        <span className="block text-2xl font-drama font-bold">{counts.accepted}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-xl bg-[var(--warning)]/10 text-[var(--warning-text)] flex items-center justify-center">
                        <Flame size={17} />
                    </div>
                    <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">قيد الطهي</span>
                        <span className="block text-2xl font-drama font-bold">{counts.cooking}</span>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-xl bg-[var(--success)]/10 text-[var(--success-text)] flex items-center justify-center">
                        <PackageCheck size={17} />
                    </div>
                    <div className="min-w-0">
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
                                className="card p-5 flex flex-col justify-between border border-[var(--border)] min-w-0"
                            >
                                <div className="min-w-0">
                                    <div className="flex items-start justify-between gap-3 mb-4">
                                        <div className="flex flex-col gap-2 min-w-0">
                                            <span className="text-xl font-drama font-bold">#{order.order_number}</span>
                                            {flow && (
                                                <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest border w-fit uppercase ${flow.badgeClass}`}>
                                                    {flow.label}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex shrink-0 flex-col items-end gap-1">
                                            <span className="text-[10px] font-bold text-[var(--text-muted)] bg-[var(--background)] px-2 py-1 rounded-md border border-[var(--border)]">
                                                {timeSince(order.created_at)}
                                            </span>
                                            {order.is_delivery && (
                                                <span className="px-2 py-1 bg-[var(--primary-soft)] border border-[var(--primary)]/20 text-[var(--primary)] rounded-md text-[10px] font-bold uppercase">
                                                    توصيل
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[var(--border)] text-sm">
                                        <div className="min-w-0">
                                            <p className="font-bold break-words">{order.customer_name || 'عميل'}</p>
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
                                                <div className="flex-1 min-w-0">
                                                    <span className="font-bold text-sm break-words">{item.name_ar || item.name}</span>
                                                    {item.notes && (
                                                        <p className="text-[11px] font-bold text-[var(--warning-text)] mt-1.5 bg-[var(--warning)]/10 px-2 py-1.5 rounded-lg border border-[var(--warning)]/20 break-words">
                                                            توضيح: {item.notes}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {order.is_delivery && order.delivery_location?.address && (
                                        <p className="text-xs text-[var(--text-secondary)] mb-2 break-words">
                                            عنوان التوصيل: {order.delivery_location.address}
                                        </p>
                                    )}
                                    {order.delivery_notes && (
                                        <p className="text-xs text-[var(--warning-text)] mb-2 break-words">
                                            ملاحظات التوصيل: {order.delivery_notes}
                                        </p>
                                    )}
                                </div>

                                <div className="mt-4 space-y-2">
                                    {flow && (
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                onClick={() => void handleStatusUpdate(order, flow.next)}
                                                disabled={busy || isSuspended}
                                                className={`flex-1 min-w-fit py-3 px-3 rounded-xl text-xs font-bold uppercase tracking-wider transition-all disabled:opacity-50 ${flow.buttonClass}`}
                                            >
                                                {busy ? 'جارٍ التحديث...' : flow.nextLabel}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => openCancelDialog(order)}
                                                disabled={busy || isSuspended}
                                                className="px-3 py-3 rounded-xl border border-[var(--error)]/30 text-[var(--error-text)] text-xs font-bold hover:bg-[var(--error)]/10 disabled:opacity-50"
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
                    <div className="flex flex-wrap justify-end gap-2 mt-5">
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
                            disabled={busyOrderId === cancelTarget?.id}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--error-text)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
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
