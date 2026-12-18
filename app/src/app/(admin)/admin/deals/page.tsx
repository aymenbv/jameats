'use client'

import { useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Flame,
    Loader2,
    PauseCircle,
    Play,
    Plus,
    RefreshCw,
    Timer,
    Trash2,
    X,
} from 'lucide-react'
import {
    ApiError,
    createAdminDeal,
    deleteAdminDeal,
    fetchAdminDeals,
    fetchAdminVendors,
    fetchVendorMenu,
    updateAdminDeal,
} from '@/lib/api/client'
import type { AdminDealsResponse, CreateFlashDealPayload } from '@/lib/api/client'
import {
    formatCountdown,
    getDealScope,
    getDealStatus,
    isDealExhausted,
    secondsUntil,
} from '@/lib/flashDeals'
import type { FlashDealStatus } from '@/lib/flashDeals'
import { formatArabicDateTime, formatDa } from '@/lib/format'
import type { FlashDeal, MenuItem, Restaurant } from '@/lib/types'
import { FlashDealForm } from '@/components/FlashDealForm'

type DealFilterKey = 'all' | 'active' | 'scheduled' | 'ended'

const FILTERS: { key: DealFilterKey; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'active', label: 'نشطة' },
    { key: 'scheduled', label: 'مجدولة' },
    { key: 'ended', label: 'منتهية' },
]

const DEAL_STATUS_META: Record<FlashDealStatus, { label: string; badgeClass: string }> = {
    active: {
        label: 'نشط',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
    scheduled: {
        label: 'مجدول',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    ended: {
        label: 'منتهي',
        badgeClass: 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]',
    },
}

function getAdminDealError(error: unknown, fallback: string): string {
    if (error instanceof ApiError) return error.message || fallback
    if (error instanceof Error && error.message) return error.message
    return fallback
}

function AdminDealsList({
    deals,
    busyById,
    onToggleActive,
    onDelete,
}: {
    deals: FlashDeal[]
    busyById: Record<string, 'toggle' | 'delete'>
    onToggleActive: (deal: FlashDeal, nextActive: boolean) => void
    onDelete: (deal: FlashDeal) => void
}) {
    const [nowMs, setNowMs] = useState(() => Date.now())

    useEffect(() => {
        const intervalId = window.setInterval(() => setNowMs(Date.now()), 1000)
        return () => window.clearInterval(intervalId)
    }, [])

    return (
        <>
            {deals.map((deal) => {
                const status = getDealStatus(deal, nowMs)
                const statusMeta = DEAL_STATUS_META[status]
                const scopeIsItems = getDealScope(deal) === 'items'
                const items = deal.items ?? []
                const busyType = busyById[deal.id]
                const busy = Boolean(busyType)
                const title = deal.title_ar || deal.title
                const restaurantName = deal.restaurant_name || deal.restaurant_id

                const cappedAll = !scopeIsItems && typeof deal.max_quantity === 'number'
                const cappedItemsAggregate =
                    scopeIsItems && typeof deal.remaining_quantity === 'number'
                const totalMax = cappedAll
                    ? deal.max_quantity ?? 0
                    : cappedItemsAggregate
                      ? items.reduce((sum, item) => sum + (item.max_quantity ?? 0), 0)
                      : null
                const totalSold = cappedAll
                    ? deal.sold_quantity ?? 0
                    : cappedItemsAggregate
                      ? items.reduce((sum, item) => sum + item.sold_quantity, 0)
                      : null
                const progressPercent =
                    totalMax !== null && totalMax > 0 && totalSold !== null
                        ? Math.min(100, Math.max(0, Math.round((totalSold / totalMax) * 100)))
                        : null
                const secondsLeft = secondsUntil(deal.ends_at, nowMs)
                const startSecondsLeft = deal.starts_at ? secondsUntil(deal.starts_at, nowMs) : 0
                const endsAtMs = Date.parse(deal.ends_at)
                const canStop = deal.is_active && status !== 'ended'
                const canReactivate =
                    !deal.is_active &&
                    Number.isFinite(endsAtMs) &&
                    endsAtMs > nowMs &&
                    !isDealExhausted(deal)

                return (
                    <article key={deal.id} className="card p-4 sm:p-5 space-y-4 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.badgeClass}`}
                                    >
                                        {statusMeta.label}
                                    </span>
                                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)]">
                                        {scopeIsItems ? 'منتجات مخصصة' : 'كل المنتجات'}
                                    </span>
                                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-[var(--warning-text)]">
                                        خصم {Math.round(deal.discount_percent)}%
                                    </span>
                                </div>
                                <h2 className="text-base sm:text-lg font-bold font-drama break-words">
                                    {title}
                                </h2>
                                <p className="text-xs font-bold text-[var(--text-secondary)] mt-1 break-words">
                                    {restaurantName}
                                </p>
                                {deal.description && (
                                    <p className="text-xs text-[var(--text-secondary)] mt-1 break-words leading-relaxed">
                                        {deal.description}
                                    </p>
                                )}
                            </div>
                            <div className="text-end shrink-0 space-y-1">
                                {status === 'active' && (
                                    <p className="text-[11px] font-bold text-[var(--warning-text)] flex items-center justify-end gap-1.5">
                                        <Timer size={12} aria-hidden="true" />
                                        <span>ينتهي بعد</span>
                                        <span className="tabular-nums font-mono" dir="ltr">
                                            {formatCountdown(secondsLeft)}
                                        </span>
                                    </p>
                                )}
                                {status === 'scheduled' && (
                                    <p className="text-[11px] font-bold text-[var(--text-secondary)] flex items-center justify-end gap-1.5">
                                        <Clock size={12} aria-hidden="true" />
                                        <span>يبدأ بعد</span>
                                        <span className="tabular-nums font-mono" dir="ltr">
                                            {formatCountdown(startSecondsLeft)}
                                        </span>
                                    </p>
                                )}
                                <p className="text-[10px] text-[var(--text-muted)]">
                                    ينتهي: {formatArabicDateTime(deal.ends_at)}
                                </p>
                                {deal.starts_at && status !== 'active' && (
                                    <p className="text-[10px] text-[var(--text-muted)]">
                                        يبدأ: {formatArabicDateTime(deal.starts_at)}
                                    </p>
                                )}
                            </div>
                        </div>

                        {totalMax !== null && totalSold !== null && totalMax > 0 && (
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--text-secondary)]">
                                    <span>
                                        تم بيع {totalSold} من {totalMax}
                                    </span>
                                    <span>متبقي {Math.max(0, totalMax - totalSold)}</span>
                                </div>
                                <div className="h-2 rounded-full bg-[var(--background)] border border-[var(--border)] overflow-hidden">
                                    <div
                                        className="h-full bg-[var(--warning-strong)] transition-all"
                                        style={{ width: `${progressPercent ?? 0}%` }}
                                    />
                                </div>
                            </div>
                        )}

                        {scopeIsItems && items.length > 0 && (
                            <ul className="space-y-2">
                                {items.map((item) => {
                                    const itemName = item.name_ar || item.name || 'منتج'
                                    const itemRemaining =
                                        typeof item.max_quantity === 'number'
                                            ? Math.max(0, item.max_quantity - item.sold_quantity)
                                            : null
                                    return (
                                        <li
                                            key={item.menu_item_id}
                                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--background)] border border-[var(--border)] px-3 py-2 text-xs"
                                        >
                                            <span className="font-bold text-[var(--text-primary)] break-words">
                                                {itemName}
                                            </span>
                                            <span className="flex flex-wrap items-center gap-2">
                                                {typeof item.original_price_da === 'number' &&
                                                    item.original_price_da > item.deal_price_da && (
                                                        <span
                                                            className="text-[var(--text-muted)] line-through"
                                                            dir="ltr"
                                                        >
                                                            {formatDa(item.original_price_da)}
                                                        </span>
                                                    )}
                                                <span
                                                    className="font-bold text-[var(--primary)]"
                                                    dir="ltr"
                                                >
                                                    {formatDa(item.deal_price_da)}
                                                </span>
                                                {typeof item.max_quantity === 'number' && (
                                                    <span
                                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                            itemRemaining === 0
                                                                ? 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                                                                : 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/30'
                                                        }`}
                                                    >
                                                        {itemRemaining === 0
                                                            ? 'نفدت الكمية'
                                                            : `متبقي ${itemRemaining}`}
                                                    </span>
                                                )}
                                            </span>
                                        </li>
                                    )
                                })}
                            </ul>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-light)] pt-3">
                            {(canStop || canReactivate) && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => onToggleActive(deal, canReactivate)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-50 ${
                                        canStop
                                            ? 'bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-[var(--warning-text)]'
                                            : 'bg-[var(--primary)] text-[var(--on-primary)]'
                                    }`}
                                >
                                    {busyType === 'toggle' ? (
                                        <Loader2
                                            size={14}
                                            className="animate-spin"
                                            aria-hidden="true"
                                        />
                                    ) : canStop ? (
                                        <PauseCircle size={14} aria-hidden="true" />
                                    ) : (
                                        <Play size={14} aria-hidden="true" />
                                    )}
                                    {canStop ? 'إيقاف فوري' : 'إعادة تفعيل'}
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => onDelete(deal)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/25 text-[var(--error-text)] text-xs font-bold disabled:opacity-50"
                            >
                                {busyType === 'delete' ? (
                                    <Loader2
                                        size={14}
                                        className="animate-spin"
                                        aria-hidden="true"
                                    />
                                ) : (
                                    <Trash2 size={14} aria-hidden="true" />
                                )}
                                حذف
                            </button>
                        </div>
                    </article>
                )
            })}
        </>
    )
}

export default function AdminDealsPage() {
    const [filter, setFilter] = useState<DealFilterKey>('all')
    const [data, setData] = useState<{
        filter: DealFilterKey
        response: AdminDealsResponse
    } | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busyById, setBusyById] = useState<Record<string, 'toggle' | 'delete'>>({})

    const [deleteTarget, setDeleteTarget] = useState<FlashDeal | null>(null)
    const [deleteError, setDeleteError] = useState<string | null>(null)
    const [deleting, setDeleting] = useState(false)

    const [activeRestaurants, setActiveRestaurants] = useState<Restaurant[]>([])
    const [restaurantsLoading, setRestaurantsLoading] = useState(true)
    const [restaurantsError, setRestaurantsError] = useState<string | null>(null)
    const [createRestaurantId, setCreateRestaurantId] = useState('')
    const [createMenuItems, setCreateMenuItems] = useState<MenuItem[]>([])
    const [createMenuLoading, setCreateMenuLoading] = useState(false)
    const [createMenuError, setCreateMenuError] = useState<string | null>(null)
    const [createError, setCreateError] = useState<string | null>(null)
    const [createSubmitting, setCreateSubmitting] = useState(false)
    const [createFormKey, setCreateFormKey] = useState(0)

    const deleteDialogRef = useRef<HTMLDialogElement>(null)
    const createDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const res = await fetchAdminDeals(filter)
                if (cancelled) return
                setData({ filter, response: res })
            } catch (err) {
                if (!cancelled) {
                    setError(getAdminDealError(err, 'تعذر تحميل العروض السريعة'))
                }
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [filter, reloadKey])

    useEffect(() => {
        let cancelled = false
        setRestaurantsLoading(true)
        setRestaurantsError(null)
        fetchAdminVendors('active')
            .then((res) => {
                if (cancelled) return
                setActiveRestaurants(res.vendors)
            })
            .catch((err) => {
                if (!cancelled) {
                    setRestaurantsError(
                        getAdminDealError(err, 'تعذر تحميل قائمة المطاعم النشطة')
                    )
                }
            })
            .finally(() => {
                if (!cancelled) setRestaurantsLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    useEffect(() => {
        if (!createRestaurantId) {
            setCreateMenuItems([])
            setCreateMenuError(null)
            setCreateMenuLoading(false)
            return
        }
        let cancelled = false
        setCreateMenuItems([])
        setCreateMenuError(null)
        setCreateMenuLoading(true)
        fetchVendorMenu(createRestaurantId)
            .then((res) => {
                if (cancelled) return
                setCreateMenuItems(res.items)
            })
            .catch((err) => {
                if (!cancelled) {
                    setCreateMenuError(
                        getAdminDealError(err, 'تعذر تحميل قائمة المطعم المحدد')
                    )
                }
            })
            .finally(() => {
                if (!cancelled) setCreateMenuLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [createRestaurantId])

    const response = data && data.filter === filter ? data.response : null

    const changeFilter = (next: DealFilterKey) => {
        if (next === filter) return
        setFilter(next)
        setActionError(null)
        setNotice(null)
    }

    const handleToggleActive = async (deal: FlashDeal, nextActive: boolean) => {
        if (busyById[deal.id]) return
        setBusyById((prev) => ({ ...prev, [deal.id]: 'toggle' }))
        setActionError(null)
        setNotice(null)
        try {
            await updateAdminDeal(deal.id, { is_active: nextActive })
            setNotice(
                nextActive
                    ? 'تمت إعادة تفعيل العرض السريع'
                    : 'تم إيقاف العرض السريع فوراً'
            )
            setReloadKey((key) => key + 1)
        } catch (err) {
            setActionError(getAdminDealError(err, 'تعذر تحديث حالة العرض السريع'))
        } finally {
            setBusyById((prev) => {
                const next = { ...prev }
                delete next[deal.id]
                return next
            })
        }
    }

    const openDeleteDialog = (deal: FlashDeal) => {
        setDeleteTarget(deal)
        setDeleteError(null)
        deleteDialogRef.current?.showModal()
    }

    const closeDeleteDialog = () => {
        deleteDialogRef.current?.close()
        setDeleteTarget(null)
        setDeleteError(null)
    }

    const handleConfirmDelete = async () => {
        if (!deleteTarget || deleting) return
        const target = deleteTarget
        setDeleting(true)
        setDeleteError(null)
        setActionError(null)
        setNotice(null)
        setBusyById((prev) => ({ ...prev, [target.id]: 'delete' }))
        try {
            await deleteAdminDeal(target.id)
            closeDeleteDialog()
            setNotice('تم حذف العرض السريع نهائياً')
            setReloadKey((key) => key + 1)
        } catch (err) {
            setDeleteError(getAdminDealError(err, 'تعذر حذف العرض السريع'))
        } finally {
            setDeleting(false)
            setBusyById((prev) => {
                const next = { ...prev }
                delete next[target.id]
                return next
            })
        }
    }

    const openCreateDialog = () => {
        setCreateRestaurantId('')
        setCreateMenuItems([])
        setCreateMenuError(null)
        setCreateError(null)
        setCreateFormKey((key) => key + 1)
        createDialogRef.current?.showModal()
    }

    const closeCreateDialog = () => {
        createDialogRef.current?.close()
        setCreateRestaurantId('')
        setCreateMenuItems([])
        setCreateMenuError(null)
        setCreateError(null)
        setCreateSubmitting(false)
    }

    const handleAdminCreate = async (payload: CreateFlashDealPayload) => {
        if (!createRestaurantId || createSubmitting) return
        setCreateSubmitting(true)
        setCreateError(null)
        setActionError(null)
        setNotice(null)
        try {
            await createAdminDeal({ restaurant_id: createRestaurantId, ...payload })
            closeCreateDialog()
            setNotice('تم إنشاء العرض السريع بنجاح')
            setReloadKey((key) => key + 1)
        } catch (err) {
            setCreateError(getAdminDealError(err, 'تعذر إنشاء العرض السريع'))
        } finally {
            setCreateSubmitting(false)
        }
    }

    const deals = response?.deals ?? []

    return (
        <div className="space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة العروض السريعة</h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        مراقبة جميع العروض السريعة على المنصة مع التحكم الطارئ في حالتها
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setReloadKey((key) => key + 1)}
                        disabled={loading}
                        className="btn-secondary px-4 py-2 text-xs font-bold disabled:opacity-50"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
                        تحديث
                    </button>
                    <button
                        type="button"
                        onClick={openCreateDialog}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold"
                    >
                        <Plus size={15} />
                        إنشاء عرض سريع
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="card p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-1.5">
                        <Flame size={16} className="text-[var(--primary)]" aria-hidden="true" />
                        <p className="text-[11px] font-bold text-[var(--text-secondary)]">
                            إجمالي العروض
                        </p>
                    </div>
                    <p className="text-2xl font-bold text-[var(--text-primary)]" dir="ltr">
                        {response ? response.total_deals.toLocaleString('ar-DZ') : '—'}
                    </p>
                </div>
                <div className="card p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-1.5">
                        <CheckCircle2
                            size={16}
                            className="text-[var(--success-text)]"
                            aria-hidden="true"
                        />
                        <p className="text-[11px] font-bold text-[var(--text-secondary)]">نشطة</p>
                    </div>
                    <p className="text-2xl font-bold text-[var(--success-text)]" dir="ltr">
                        {response ? response.active_count.toLocaleString('ar-DZ') : '—'}
                    </p>
                </div>
                <div className="card p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-1.5">
                        <Clock size={16} className="text-[var(--warning-text)]" aria-hidden="true" />
                        <p className="text-[11px] font-bold text-[var(--text-secondary)]">مجدولة</p>
                    </div>
                    <p className="text-2xl font-bold text-[var(--warning-text)]" dir="ltr">
                        {response ? response.scheduled_count.toLocaleString('ar-DZ') : '—'}
                    </p>
                </div>
                <div className="card p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-1.5">
                        <Timer size={16} className="text-[var(--text-secondary)]" aria-hidden="true" />
                        <p className="text-[11px] font-bold text-[var(--text-secondary)]">منتهية</p>
                    </div>
                    <p className="text-2xl font-bold text-[var(--text-secondary)]" dir="ltr">
                        {response ? response.ended_count.toLocaleString('ar-DZ') : '—'}
                    </p>
                </div>
            </div>

            <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="تصفية العروض السريعة حسب الحالة"
            >
                {FILTERS.map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        aria-pressed={filter === item.key}
                        onClick={() => changeFilter(item.key)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                            filter === item.key
                                ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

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
                        className="ms-auto text-xs font-bold underline underline-offset-4"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            {notice && (
                <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success-text)]"
                >
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{notice}</span>
                    <button
                        type="button"
                        onClick={() => setNotice(null)}
                        className="ms-auto text-xs font-bold underline underline-offset-4"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            {error && !response && (
                <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                    <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                    <p className="font-bold text-[var(--text-primary)]">{error}</p>
                    <button
                        type="button"
                        onClick={() => setReloadKey((key) => key + 1)}
                        className="btn-primary px-5 py-2.5 text-xs font-bold"
                    >
                        <RefreshCw size={15} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {error && response && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <button
                        type="button"
                        onClick={() => setReloadKey((key) => key + 1)}
                        className="ms-auto inline-flex items-center gap-1.5 text-xs font-bold underline underline-offset-4"
                    >
                        <RefreshCw size={13} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {!response && !error && (
                <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]"
                >
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل العروض السريعة...</p>
                </div>
            )}

            {response && (
                <div className="space-y-4" aria-busy={loading}>
                    {deals.length === 0 ? (
                        <div className="card p-8 sm:p-10 text-center space-y-4">
                            <p className="text-sm text-[var(--text-secondary)]">
                                لا توجد عروض سريعة مطابقة للفلتر المحدد.
                            </p>
                            {filter !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => changeFilter('all')}
                                    className="btn-secondary px-5 py-2.5 text-xs font-bold"
                                >
                                    عرض كل العروض
                                </button>
                            )}
                        </div>
                    ) : (
                        <AdminDealsList
                            deals={deals}
                            busyById={busyById}
                            onToggleActive={(deal, nextActive) =>
                                void handleToggleActive(deal, nextActive)
                            }
                            onDelete={openDeleteDialog}
                        />
                    )}
                </div>
            )}

            <dialog
                ref={createDialogRef}
                aria-labelledby="admin-create-deal-title"
                onCancel={(event) => {
                    if (createSubmitting) event.preventDefault()
                }}
                onClose={() => {
                    setCreateRestaurantId('')
                    setCreateMenuItems([])
                    setCreateMenuError(null)
                    setCreateError(null)
                    setCreateSubmitting(false)
                }}
                className="w-[min(94vw,44rem)] max-h-[90vh] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <div className="flex items-center justify-between gap-3 mb-4">
                    <h2 id="admin-create-deal-title" className="text-lg font-bold font-drama">
                        إنشاء عرض سريع جديد
                    </h2>
                    <button
                        type="button"
                        onClick={closeCreateDialog}
                        disabled={createSubmitting}
                        aria-label="إغلاق"
                        className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        <X size={17} />
                    </button>
                </div>

                <div className="space-y-4">
                    <div>
                        <label
                            htmlFor="admin-deal-restaurant"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                            المطعم النشط <span aria-hidden="true">*</span>
                        </label>
                        {restaurantsLoading ? (
                            <p className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                                <Loader2
                                    size={13}
                                    className="animate-spin text-[var(--primary)]"
                                    aria-hidden="true"
                                />
                                جارٍ تحميل المطاعم النشطة...
                            </p>
                        ) : restaurantsError ? (
                            <div
                                role="alert"
                                className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-semibold text-[var(--error-text)]"
                            >
                                <span>{restaurantsError}</span>
                                <button
                                    type="button"
                                    onClick={() => setReloadKey((key) => key + 1)}
                                    className="underline"
                                >
                                    إعادة المحاولة
                                </button>
                            </div>
                        ) : activeRestaurants.length === 0 ? (
                            <p className="text-xs font-bold text-[var(--warning-text)]">
                                لا توجد مطاعم نشطة ومعتمدة حالياً لإنشاء عرض سريع لها.
                            </p>
                        ) : (
                            <select
                                id="admin-deal-restaurant"
                                value={createRestaurantId}
                                onChange={(event) => {
                                    setCreateRestaurantId(event.target.value)
                                    setCreateError(null)
                                }}
                                disabled={createSubmitting}
                                className="w-full"
                            >
                                <option value="">اختر المطعم...</option>
                                {activeRestaurants.map((restaurantOption) => (
                                    <option
                                        key={restaurantOption.id}
                                        value={restaurantOption.id}
                                    >
                                        {restaurantOption.name_ar
                                            ? `${restaurantOption.name_ar} — ${restaurantOption.name}`
                                            : restaurantOption.name}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {createError && (
                        <div
                            role="alert"
                            className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                        >
                            {createError}
                        </div>
                    )}

                    {!createRestaurantId ? (
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            اختر مطعماً نشطاً لعرض نموذج إعداد العرض السريع الخاص به.
                        </p>
                    ) : createMenuLoading ? (
                        <div className="flex items-center justify-center gap-2 py-10 text-[var(--text-secondary)]">
                            <Loader2
                                size={18}
                                className="animate-spin text-[var(--primary)]"
                                aria-hidden="true"
                            />
                            <span className="text-sm font-semibold">
                                جارٍ تحميل قائمة المطعم...
                            </span>
                        </div>
                    ) : createMenuError ? (
                        <div
                            role="alert"
                            className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                        >
                            {createMenuError}
                        </div>
                    ) : (
                        <FlashDealForm
                            key={`${createRestaurantId}-${createFormKey}`}
                            menuItems={createMenuItems}
                            submitLabel="إطلاق العرض السريع"
                            submitting={createSubmitting}
                            disabled={createSubmitting}
                            onSubmit={(payload) => void handleAdminCreate(payload)}
                        />
                    )}
                </div>
            </dialog>

            <dialog
                ref={deleteDialogRef}
                aria-labelledby="delete-deal-title"
                onCancel={(event) => {
                    if (deleting) event.preventDefault()
                }}
                onClose={() => {
                    setDeleteTarget(null)
                    setDeleteError(null)
                }}
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="delete-deal-title" className="text-lg font-bold font-drama mb-2">
                    حذف العرض السريع؟
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
                    سيتم حذف العرض{' '}
                    {deleteTarget
                        ? `«${deleteTarget.title_ar || deleteTarget.title}»`
                        : ''}{' '}
                    نهائياً مع بياناته. لا يمكن التراجع عن هذا الإجراء.
                </p>
                {deleteError && (
                    <div
                        role="alert"
                        className="mb-4 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                    >
                        {deleteError}
                    </div>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                    <button
                        type="button"
                        autoFocus
                        onClick={closeDeleteDialog}
                        disabled={deleting}
                        className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        إلغاء
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleConfirmDelete()}
                        disabled={deleting}
                        className="px-4 py-2.5 rounded-xl bg-[var(--error-text)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                    </button>
                </div>
            </dialog>
        </div>
    )
}
