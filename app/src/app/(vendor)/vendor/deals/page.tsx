'use client'

import { useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Flame,
    Loader2,
    RefreshCw,
    Store,
    Timer,
    X,
} from 'lucide-react'
import {
    ApiError,
    createVendorDeal,
    fetchVendorDeals,
    fetchVendorMenu,
    fetchVendorOverview,
    fetchVendorRestaurants,
} from '@/lib/api/client'
import type {
    CreateFlashDealPayload,
    VendorDealLimits,
} from '@/lib/api/client'
import {
    formatCountdown,
    getDealScope,
    getDealStatus,
    secondsUntil,
} from '@/lib/flashDeals'
import type { FlashDealStatus } from '@/lib/flashDeals'
import { formatArabicDateTime, formatDa, getVendorStatus } from '@/lib/format'
import type { FlashDeal, MenuItem, Restaurant } from '@/lib/types'
import { VendorModerationBanner } from '@/components/VendorSupport'
import { FlashDealForm } from '@/components/FlashDealForm'
import type { FlashDealDraftSummary } from '@/components/FlashDealForm'

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'

const DEFAULT_LIMITS: VendorDealLimits = {
    max_concurrent: 2,
    max_weekly: 5,
    min_duration_hours: 1,
    max_duration_hours: 72,
}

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

interface PendingDealDraft {
    payload: CreateFlashDealPayload
    summary: FlashDealDraftSummary
    endsAtIso: string
}

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        switch (error.code) {
            case 'RESTAURANT_SUSPENDED':
                return 'المنشأة موقوفة من قبل الإدارة ولا يمكن إطلاق عروض سريعة حتى إعادة تفعيلها.'
            case 'MAX_ACTIVE_DEALS_REACHED':
            case 'WEEKLY_DEAL_LIMIT_REACHED':
                return error.message || fallback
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

function VendorDealCard({ deal, nowMs }: { deal: FlashDeal; nowMs: number }) {
    const status = getDealStatus(deal, nowMs)
    const statusMeta = DEAL_STATUS_META[status]
    const title = deal.title_ar || deal.title
    const scopeIsItems = getDealScope(deal) === 'items'
    const items = deal.items ?? []

    const cappedAll = !scopeIsItems && typeof deal.max_quantity === 'number'
    const cappedItemsAggregate = scopeIsItems && typeof deal.remaining_quantity === 'number'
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

    return (
        <article className="card p-4 sm:p-5 space-y-4 min-w-0">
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
                    <h3 className="text-base font-bold font-drama text-[var(--text-primary)] break-words">
                        {title}
                    </h3>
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

            {!scopeIsItems && (
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    يُطبّق خصم {Math.round(deal.discount_percent)}% على كل منتجات المطعم المتاحة.
                </p>
            )}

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
                                    <span className="font-bold text-[var(--primary)]" dir="ltr">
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
        </article>
    )
}

function VendorDealsList({ deals }: { deals: FlashDeal[] }) {
    const [nowMs, setNowMs] = useState(() => Date.now())

    useEffect(() => {
        const intervalId = window.setInterval(() => setNowMs(Date.now()), 1000)
        return () => window.clearInterval(intervalId)
    }, [])

    const activeDeals: FlashDeal[] = []
    const scheduledDeals: FlashDeal[] = []
    const endedDeals: FlashDeal[] = []
    for (const deal of deals) {
        const status = getDealStatus(deal, nowMs)
        if (status === 'active') activeDeals.push(deal)
        else if (status === 'scheduled') scheduledDeals.push(deal)
        else endedDeals.push(deal)
    }

    return (
        <div className="space-y-6">
            {activeDeals.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-sm font-bold text-[var(--success-text)]">
                        النشطة ({activeDeals.length})
                    </h3>
                    {activeDeals.map((deal) => (
                        <VendorDealCard key={deal.id} deal={deal} nowMs={nowMs} />
                    ))}
                </div>
            )}
            {scheduledDeals.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-sm font-bold text-[var(--warning-text)]">
                        المجدولة ({scheduledDeals.length})
                    </h3>
                    {scheduledDeals.map((deal) => (
                        <VendorDealCard key={deal.id} deal={deal} nowMs={nowMs} />
                    ))}
                </div>
            )}
            {endedDeals.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-sm font-bold text-[var(--text-secondary)]">
                        المنتهية ({endedDeals.length})
                    </h3>
                    {endedDeals.map((deal) => (
                        <VendorDealCard key={deal.id} deal={deal} nowMs={nowMs} />
                    ))}
                </div>
            )}
        </div>
    )
}

export default function VendorDealsPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [deals, setDeals] = useState<FlashDeal[]>([])
    const [limits, setLimits] = useState<VendorDealLimits>(DEFAULT_LIMITS)
    const [menuItems, setMenuItems] = useState<MenuItem[]>([])
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [pendingDraft, setPendingDraft] = useState<PendingDealDraft | null>(null)
    const [confirmError, setConfirmError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const [formResetKey, setFormResetKey] = useState(0)

    const confirmDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (!selectionReady) return
        setDeals([])
        setRestaurant(null)
        setMenuItems([])
        setError(null)
        setActionError(null)
        setNotice(null)
        setPendingDraft(null)
        setConfirmError(null)
        setSubmitting(false)
        setLimits(DEFAULT_LIMITS)
        if (confirmDialogRef.current?.open) confirmDialogRef.current.close()
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        Promise.all([
            fetchVendorDeals(restaurantId),
            fetchVendorMenu(restaurantId),
            fetchVendorOverview(restaurantId),
        ])
            .then(([dealsResponse, menuResponse, overview]) => {
                if (cancelled) return
                setDeals(dealsResponse.deals)
                setLimits(dealsResponse.limits ?? DEFAULT_LIMITS)
                setMenuItems(menuResponse.items)
                setRestaurant(overview.restaurant)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل العروض السريعة'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, reloadKey])

    const reload = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل العروض السريعة...</p>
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
                <p role="status" className="text-sm font-semibold">جارٍ تحميل العروض السريعة...</p>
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
    const creationBlockedReason =
        vendorStatus === 'suspended' || !restaurant.is_active
            ? 'المنشأة موقوفة من قبل الإدارة. لا يمكن إطلاق عروض سريعة حتى إعادة تفعيلها.'
            : vendorStatus === 'pending' || !restaurant.is_verified
              ? 'المنشأة بانتظار الاعتماد من الإدارة. لا يمكن إطلاق عروض سريعة قبل اعتمادها.'
              : null

    const closeConfirmDialog = () => {
        confirmDialogRef.current?.close()
        setPendingDraft(null)
        setConfirmError(null)
    }

    const handleValidated = (payload: CreateFlashDealPayload, summary: FlashDealDraftSummary) => {
        setActionError(null)
        setNotice(null)
        setConfirmError(null)
        const baseStartMs = summary.startsAtIso
            ? new Date(summary.startsAtIso).getTime()
            : Date.now()
        const endsAtIso = new Date(baseStartMs + summary.durationHours * 3_600_000).toISOString()
        setPendingDraft({ payload, summary, endsAtIso })
        confirmDialogRef.current?.showModal()
    }

    const handleConfirmLaunch = async () => {
        if (!pendingDraft || !restaurantId || submitting) return
        const payload = pendingDraft.payload
        setSubmitting(true)
        setConfirmError(null)
        setActionError(null)
        try {
            await createVendorDeal(payload, restaurantId)
            closeConfirmDialog()
            setNotice('تم إطلاق العرض السريع بنجاح')
            setFormResetKey((key) => key + 1)
            setReloadKey((key) => key + 1)
        } catch (err) {
            setConfirmError(getErrorMessage(err, 'تعذر إطلاق العرض السريع'))
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">العروض السريعة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={reload}
                    disabled={loading}
                    aria-label="تحديث العروض السريعة"
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                >
                    <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                </button>
            </header>

            <VendorModerationBanner
                restaurant={restaurant}
                suspendedMessage="تم إيقاف المنشأة من قبل الإدارة. لا يمكن إطلاق عروض سريعة حتى إعادة تفعيلها."
            />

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

            <div className="card p-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 text-[var(--warning-text)]">
                    <Flame size={14} aria-hidden="true" />
                    حدود العروض السريعة
                </span>
                <span>حتى {limits.max_concurrent} عروض نشطة في نفس الوقت</span>
                <span>·</span>
                <span>{limits.max_weekly} عروض كحد أقصى خلال 7 أيام</span>
                <span>·</span>
                <span>
                    المدة بين {limits.min_duration_hours} و{limits.max_duration_hours} ساعة
                </span>
            </div>

            {creationBlockedReason ? (
                <div
                    role="status"
                    className="card p-5 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start gap-3"
                >
                    <AlertTriangle
                        size={19}
                        className="text-[var(--warning-text)] shrink-0 mt-0.5"
                        aria-hidden="true"
                    />
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                            لا يمكن إنشاء عرض سريع حالياً
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                            {creationBlockedReason}
                        </p>
                    </div>
                </div>
            ) : (
                <section className="card p-5 space-y-5">
                    <div>
                        <h2 className="text-lg font-bold font-drama">إنشاء عرض سريع مخصص</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                            اختر منتجات محددة بأسعار مخفّضة أو خصماً شاملاً لكل القائمة، وحدّد المدة.
                            راجع التفاصيل في نافذة التأكيد قبل الإطلاق.
                        </p>
                    </div>
                    <FlashDealForm
                        key={formResetKey}
                        menuItems={menuItems}
                        limits={limits}
                        submitLabel="مراجعة وإطلاق العرض"
                        disabled={submitting}
                        submitting={submitting}
                        onSubmit={handleValidated}
                    />
                </section>
            )}

            <section className="space-y-4" aria-label="قائمة العروض السريعة">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold font-drama">عروضك السريعة</h2>
                    <span className="text-[11px] font-bold text-[var(--text-muted)]">
                        {deals.length} عرض
                    </span>
                </div>

                {loading && deals.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 py-16 text-[var(--text-secondary)]">
                        <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                        <p role="status" className="text-sm font-semibold">
                            جارٍ تحميل العروض السريعة...
                        </p>
                    </div>
                ) : deals.length === 0 ? (
                    <div className="border-2 border-dashed border-[var(--border)] rounded-[var(--radius-lg)] p-10 flex flex-col items-center justify-center text-center">
                        <div className="w-16 h-16 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-4 text-[var(--text-muted)]">
                            <Flame size={28} />
                        </div>
                        <p className="text-lg font-drama font-bold">لا توجد عروض سريعة بعد</p>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                            أنشئ أول عرض سريع لجذب المزيد من الطلبات.
                        </p>
                    </div>
                ) : (
                    <VendorDealsList deals={deals} />
                )}
            </section>

            <dialog
                ref={confirmDialogRef}
                aria-labelledby="confirm-deal-title"
                onCancel={(event) => {
                    if (submitting) event.preventDefault()
                }}
                onClose={() => {
                    setPendingDraft(null)
                    setConfirmError(null)
                }}
                className="w-[min(94vw,42rem)] max-h-[90vh] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <div className="flex items-center justify-between gap-3 mb-4">
                    <h2 id="confirm-deal-title" className="text-lg font-bold font-drama">
                        تأكيد إطلاق العرض السريع
                    </h2>
                    <button
                        type="button"
                        onClick={closeConfirmDialog}
                        disabled={submitting}
                        aria-label="إغلاق"
                        className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        <X size={17} />
                    </button>
                </div>

                {pendingDraft && (
                    <div className="space-y-4">
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">عنوان العرض</dt>
                                <dd className="mt-1 font-bold text-[var(--text-primary)] break-words">
                                    {pendingDraft.summary.titleAr || pendingDraft.summary.title}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">النطاق</dt>
                                <dd className="mt-1 font-bold text-[var(--text-primary)]">
                                    {pendingDraft.summary.scope === 'items'
                                        ? 'منتجات مخصصة'
                                        : 'كل منتجات المطعم'}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">المدة</dt>
                                <dd className="mt-1 font-bold text-[var(--text-primary)]">
                                    {pendingDraft.summary.durationHours} ساعة
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">
                                    وقت البدء
                                </dt>
                                <dd className="mt-1 font-bold text-[var(--text-primary)]">
                                    {pendingDraft.summary.startsAtIso
                                        ? formatArabicDateTime(pendingDraft.summary.startsAtIso)
                                        : 'فوراً'}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">
                                    وقت الانتهاء
                                </dt>
                                <dd className="mt-1 font-bold text-[var(--text-primary)]">
                                    {formatArabicDateTime(pendingDraft.endsAtIso)}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className="font-bold text-[var(--text-muted)]">
                                    نسبة الخصم
                                </dt>
                                <dd className="mt-1 font-bold text-[var(--warning-text)]">
                                    {pendingDraft.summary.discountPercent}%
                                </dd>
                            </div>
                        </dl>

                        {pendingDraft.summary.scope === 'items' ? (
                            <div className="space-y-2">
                                <p className="text-xs font-bold text-[var(--text-secondary)]">
                                    المنتجات المختارة ({pendingDraft.summary.items.length})
                                </p>
                                <ul className="space-y-2">
                                    {pendingDraft.summary.items.map((item) => (
                                        <li
                                            key={item.menu_item_id}
                                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--background)] border border-[var(--border)] px-3 py-2 text-xs"
                                        >
                                            <span className="font-bold text-[var(--text-primary)] break-words">
                                                {item.name}
                                            </span>
                                            <span className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className="text-[var(--text-muted)] line-through"
                                                    dir="ltr"
                                                >
                                                    {formatDa(item.originalPriceDa)}
                                                </span>
                                                <span
                                                    className="font-bold text-[var(--primary)]"
                                                    dir="ltr"
                                                >
                                                    {formatDa(item.dealPriceDa)}
                                                </span>
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--success)]/10 text-[var(--success-text)] border border-[var(--success)]/20">
                                                    -{item.discountPercent}%
                                                </span>
                                                <span className="text-[10px] font-bold text-[var(--text-secondary)]">
                                                    {item.maxQuantity !== null
                                                        ? `الكمية: ${item.maxQuantity}`
                                                        : 'كمية غير محدودة'}
                                                </span>
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : (
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                إجمالي الكمية المخفّضة:{' '}
                                {pendingDraft.summary.maxQuantity !== null
                                    ? pendingDraft.summary.maxQuantity
                                    : 'غير محدودة'}
                            </p>
                        )}

                        <div
                            role="alert"
                            className="flex items-start gap-3 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3 text-xs font-semibold text-[var(--warning-text)]"
                        >
                            <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                            <p className="leading-relaxed">
                                بعد إطلاق العرض لا يمكنك إيقافه أو تعديله — ينتهي تلقائياً عند انتهاء
                                الوقت أو نفاد الكمية المحددة.
                            </p>
                        </div>

                        {confirmError && (
                            <div
                                role="alert"
                                className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                            >
                                {confirmError}
                            </div>
                        )}

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                            <button
                                type="button"
                                autoFocus
                                onClick={closeConfirmDialog}
                                disabled={submitting}
                                className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                            >
                                إلغاء
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleConfirmLaunch()}
                                disabled={submitting}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                            >
                                {submitting ? (
                                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                                ) : (
                                    <Flame size={14} aria-hidden="true" />
                                )}
                                {submitting ? 'جارٍ الإطلاق...' : 'إطلاق العرض الآن'}
                            </button>
                        </div>
                    </div>
                )}
            </dialog>
        </div>
    )
}
