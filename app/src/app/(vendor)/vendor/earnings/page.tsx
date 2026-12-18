'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Crown,
    Landmark,
    Loader2,
    Percent,
    RefreshCw,
    Store,
    Wallet,
} from 'lucide-react'
import {
    ApiError,
    fetchVendorEarnings,
    fetchVendorOverview,
    fetchVendorRestaurants,
    requestVendorPayout,
    subscribeVendorPro,
} from '@/lib/api/client'
import {
    formatArabicDate as formatDate,
    formatDa,
    getVendorStatus,
    PAYOUT_STATUS_META,
    VENDOR_STATUS_META,
} from '@/lib/format'
import type { PayoutRequest, Restaurant, SubscriptionTier } from '@/lib/types'

type EarningsPeriod = 'week' | 'month' | 'year'

interface EarningsTransaction {
    id: string
    order_number: number
    amount_da: number
    commission_da: number
    created_at: string
}

interface VendorEarningsResponse {
    period: string
    gross_revenue_da: number
    commission_due_da: number
    net_balance_da: number
    available_balance_da?: number
    subscription_tier: SubscriptionTier
    commission_rate: number
    pro_plan_price_da?: number
    transactions: EarningsTransaction[]
    transactions_truncated?: boolean
    payouts: PayoutRequest[]
}

const PERIOD_OPTIONS = [
    { value: 'week', label: 'أسبوع' },
    { value: 'month', label: 'شهر' },
    { value: 'year', label: 'سنة' },
] as const

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        switch (error.code) {
            case 'RESTAURANT_SUSPENDED':
                return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تنفيذ عمليات مالية حالياً.'
            case 'INSUFFICIENT_BALANCE':
                return 'المبلغ المطلوب يتجاوز الرصيد المتاح للسحب.'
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

export default function EarningsPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [period, setPeriod] = useState<EarningsPeriod>('month')
    const [data, setData] = useState<VendorEarningsResponse | null>(null)
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    const [payoutAmount, setPayoutAmount] = useState('')
    const [payoutNotes, setPayoutNotes] = useState('')
    const [payoutBusy, setPayoutBusy] = useState(false)
    const [subscribeBusy, setSubscribeBusy] = useState(false)

    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    useEffect(() => {
        if (!selectionReady) return
        setData(null)
        setRestaurant(null)
        setError(null)
        setActionError(null)
        setNotice(null)
        setPayoutAmount('')
        setPayoutNotes('')
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        Promise.all([
            fetchVendorEarnings(period, restaurantId),
            fetchVendorOverview(restaurantId),
        ])
            .then(([earnings, overview]) => {
                if (cancelled) return
                setData(earnings)
                setRestaurant(overview.restaurant)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل الأرباح'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, period, reloadKey])

    const selectPeriod = (next: EarningsPeriod) => {
        if (next === period) return
        setLoading(true)
        setError(null)
        setData(null)
        setActionError(null)
        setNotice(null)
        setPeriod(next)
    }

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل الأرباح...</p>
            </div>
        )
    }

    if (!restaurantId) {
        return <NoRestaurantState error={selectionError} />
    }

    if (loading && !data) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل الأرباح...</p>
            </div>
        )
    }

    if (error && !data) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!data || !restaurant) return null

    const vendorStatus = getVendorStatus(restaurant)
    const isSuspended = vendorStatus === 'suspended' || !restaurant.is_active
    const isPro = data.subscription_tier === 'pro'
    const availableBalanceDa =
        typeof data.available_balance_da === 'number'
            ? data.available_balance_da
            : data.net_balance_da
    const withdrawableBalanceDa = Math.max(availableBalanceDa, 0)
    const proPlanPriceDa =
        typeof data.pro_plan_price_da === 'number' ? data.pro_plan_price_da : null
    const proPlanPriceLabel = proPlanPriceDa !== null ? formatDa(proPlanPriceDa) : '—'

    const handleRequestPayout = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن طلب سحب الأرباح.')
            return
        }
        if (withdrawableBalanceDa <= 0) {
            setActionError('لا يوجد رصيد متاح للسحب حالياً.')
            return
        }
        const rawAmount = payoutAmount.trim()
        const amount = Number(rawAmount)
        if (rawAmount === '' || !Number.isInteger(amount) || amount <= 0) {
            setActionError('أدخل مبلغاً صحيحاً أكبر من صفر')
            return
        }
        if (amount > withdrawableBalanceDa) {
            setActionError(
                `المبلغ المطلوب يتجاوز الرصيد المتاح للسحب (${formatDa(withdrawableBalanceDa)})`
            )
            return
        }

        setPayoutBusy(true)
        try {
            await requestVendorPayout(amount, payoutNotes.trim() || undefined, restaurantId)
            setPayoutAmount('')
            setPayoutNotes('')
            setNotice('تم إرسال طلب السحب بنجاح وسيتم مراجعته من الإدارة')
            setReloadKey((key) => key + 1)
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر إرسال طلب السحب'))
        } finally {
            setPayoutBusy(false)
        }
    }

    const handleSubscribePro = async () => {
        setActionError(null)
        setNotice(null)
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تفعيل الاشتراك.')
            return
        }
        setSubscribeBusy(true)
        try {
            const { subscription, restaurant: updated } = await subscribeVendorPro(restaurantId)
            setRestaurant(updated)
            setData((current) =>
                current
                    ? {
                          ...current,
                          subscription_tier: updated.subscription_tier ?? 'pro',
                          commission_rate: updated.commission_rate,
                      }
                    : current
            )
            setNotice(
                `تم ${isPro ? 'تمديد' : 'تفعيل'} JamEats Pro بنجاح حتى ${formatDate(subscription.ends_at)}`
            )
            setReloadKey((key) => key + 1)
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تفعيل الاشتراك'))
        } finally {
            setSubscribeBusy(false)
        }
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">الأرباح والعمولات</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={retry}
                    disabled={loading}
                    aria-label="تحديث الأرباح"
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                >
                    <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                </button>
            </header>

            <ModerationBanner restaurant={restaurant} />

            <div
                role="group"
                aria-label="الفترة الزمنية"
                className="flex flex-wrap bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full w-fit max-w-full"
            >
                {PERIOD_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => selectPeriod(option.value)}
                        aria-pressed={period === option.value}
                        className={`px-5 py-2 rounded-full text-xs font-bold transition-colors ${
                            period === option.value
                                ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        {option.label}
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
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <button type="button" onClick={retry} className="ms-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="card p-6 bg-gradient-to-br from-[var(--primary)] to-[var(--primary-dark)] text-[var(--on-primary)] border-none min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Wallet size={18} className="shrink-0" />
                        <span className="text-xs font-bold">إجمالي الإيرادات</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold break-words" dir="ltr">
                        {formatDa(data.gross_revenue_da)}
                    </p>
                </div>

                <div className="card p-6 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Percent size={18} className="text-[var(--warning-text)] shrink-0" />
                        <span className="text-xs font-bold text-[var(--text-secondary)]">العمولة المستحقة</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--warning-text)] break-words" dir="ltr">
                        {formatDa(data.commission_due_da)}
                    </p>
                </div>

                <div className="card p-6 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Landmark size={18} className="text-[var(--success-text)] shrink-0" />
                        <span className="text-xs font-bold text-[var(--text-secondary)]">صافي رصيد الفترة</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--success-text)] break-words" dir="ltr">
                        {formatDa(data.net_balance_da)}
                    </p>
                </div>

                <div className="card p-6 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Wallet size={18} className="text-[var(--primary)] shrink-0" />
                        <span className="text-xs font-bold text-[var(--text-secondary)]">الرصيد المتاح للسحب</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--primary)] break-words" dir="ltr">
                        {formatDa(availableBalanceDa)}
                    </p>
                </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="card p-5 min-w-0">
                    <h2 className="font-bold mb-3">تفاصيل الخطة</h2>
                    <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-[var(--text-secondary)]">الاشتراك الحالي</span>
                        <span
                            className={`px-3 py-1 rounded-full text-xs font-bold border ${
                                isPro
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary)] border-[var(--primary)]/20'
                                    : 'bg-[var(--background)] text-[var(--text-secondary)] border-[var(--border)]'
                            }`}
                        >
                            {isPro ? 'JamEats Pro' : 'مجاني'}
                        </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm mt-3">
                        <span className="text-[var(--text-secondary)]">نسبة العمولة</span>
                        <span className="font-bold" dir="ltr">{data.commission_rate}%</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm mt-3">
                        <span className="text-[var(--text-secondary)]">سعر خطة Pro الشهرية</span>
                        <span className="font-bold" dir="ltr">{proPlanPriceDa !== null ? proPlanPriceLabel : '—'}</span>
                    </div>
                </div>

                {isPro ? (
                    <div className="card p-5 border border-[var(--primary)]/30 bg-[var(--primary-soft)] min-w-0">
                        <div className="flex items-center gap-2 mb-2 text-[var(--primary)]">
                            <Crown size={19} />
                            <h2 className="font-bold">JamEats Pro مفعّل</h2>
                        </div>
                        <p className="text-sm text-[var(--text-secondary)] mb-4">
                            أنت مشترك في خطة Pro بعمولة 0% على الطلبات.
                        </p>
                        <button
                            type="button"
                            onClick={() => void handleSubscribePro()}
                            disabled={subscribeBusy || isSuspended}
                            className="bg-[var(--primary)] text-[var(--on-primary)] px-5 py-2.5 rounded-full font-bold text-xs disabled:opacity-50"
                        >
                            {subscribeBusy
                                ? 'جارٍ تمديد الاشتراك...'
                                : `تمديد الاشتراك — ${proPlanPriceLabel}/شهر`}
                        </button>
                    </div>
                ) : (
                    <div className="card p-5 bg-gradient-to-r from-[var(--primary)] to-[var(--primary-dark)] text-[var(--on-primary)] border-none min-w-0">
                        <div className="flex items-center gap-2 mb-2">
                            <Crown size={19} />
                            <h2 className="font-bold">JamEats Pro</h2>
                        </div>
                        <p className="text-sm mb-4">اشترك الآن واحصل على عمولة 0% على جميع الطلبات.</p>
                        <button
                            type="button"
                            onClick={() => void handleSubscribePro()}
                            disabled={subscribeBusy || isSuspended}
                            className="bg-[var(--surface)] text-[var(--text-primary)] px-5 py-2.5 rounded-full font-bold text-xs disabled:opacity-50"
                        >
                            {subscribeBusy
                                ? 'جارٍ تفعيل الاشتراك...'
                                : proPlanPriceDa !== null
                                    ? `اشترك بـ ${proPlanPriceLabel}/شهر`
                                    : 'اشترك في JamEats Pro'}
                        </button>
                    </div>
                )}
            </section>

            <section className="card p-5 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                    <div className="min-w-0">
                        <h2 className="font-bold">طلب سحب الأرباح</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                            الرصيد المتاح للسحب: {formatDa(withdrawableBalanceDa)}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setPayoutAmount(String(withdrawableBalanceDa))}
                        disabled={withdrawableBalanceDa <= 0 || payoutBusy || isSuspended}
                        className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        استخدام الرصيد المتاح
                    </button>
                </div>

                <form
                    onSubmit={(event) => void handleRequestPayout(event)}
                    noValidate
                    className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
                >
                    <div className="min-w-0">
                        <label htmlFor="payout-amount" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            المبلغ (دج) <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="payout-amount"
                            name="amount_da"
                            type="number"
                            min={1}
                            max={withdrawableBalanceDa > 0 ? withdrawableBalanceDa : undefined}
                            step={1}
                            required
                            disabled={payoutBusy || isSuspended || withdrawableBalanceDa <= 0}
                            value={payoutAmount}
                            onChange={(event) => setPayoutAmount(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <div className="min-w-0">
                        <label htmlFor="payout-notes" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            ملاحظات
                        </label>
                        <input
                            id="payout-notes"
                            name="notes"
                            type="text"
                            disabled={payoutBusy || isSuspended || withdrawableBalanceDa <= 0}
                            value={payoutNotes}
                            onChange={(event) => setPayoutNotes(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={payoutBusy || isSuspended || withdrawableBalanceDa <= 0}
                        className="px-5 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        {payoutBusy ? 'جارٍ الإرسال...' : 'طلب سحب'}
                    </button>
                </form>
                {withdrawableBalanceDa <= 0 && (
                    <p className="mt-3 text-xs font-semibold text-[var(--text-secondary)]">
                        لا يوجد رصيد متاح للسحب حالياً.
                    </p>
                )}
            </section>

            <section className="card p-5 min-w-0">
                <h2 className="font-bold mb-4">سجل المعاملات</h2>
                {data.transactions_truncated && (
                    <div
                        role="status"
                        className="mb-4 flex items-start gap-2 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3 text-xs font-semibold text-[var(--warning-text)]"
                    >
                        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                        <span>
                            تم عرض أحدث 100 معاملة فقط. اختر فترة أقصر لمراجعة معاملات أكثر تفصيلاً.
                        </span>
                    </div>
                )}
                {data.transactions.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                        لا توجد معاملات مسلّمة في هذه الفترة.
                    </p>
                ) : (
                    <div className="w-full overflow-x-auto">
                        <table className="w-full min-w-[34rem] text-sm border-collapse">
                            <thead>
                                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-secondary)]">
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">الطلب</th>
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">التاريخ</th>
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">المبلغ</th>
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">العمولة</th>
                                    <th scope="col" className="py-2 text-start font-bold">الصافي</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.transactions.map((transaction) => {
                                    const netAmount = transaction.amount_da - transaction.commission_da
                                    return (
                                        <tr
                                            key={transaction.id}
                                            className="border-b border-[var(--border)] last:border-b-0"
                                        >
                                            <td className="py-3 pe-3 font-bold whitespace-nowrap">
                                                #{transaction.order_number}
                                            </td>
                                            <td className="py-3 pe-3 text-[var(--text-secondary)] whitespace-nowrap">
                                                {formatDate(transaction.created_at)}
                                            </td>
                                            <td className="py-3 pe-3 font-bold whitespace-nowrap" dir="ltr">
                                                {formatDa(transaction.amount_da)}
                                            </td>
                                            <td className="py-3 pe-3 text-[var(--error-text)] whitespace-nowrap" dir="ltr">
                                                -{formatDa(transaction.commission_da)}
                                            </td>
                                            <td className="py-3 font-bold text-[var(--success-text)] whitespace-nowrap" dir="ltr">
                                                {formatDa(netAmount)}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section className="card p-5 min-w-0">
                <h2 className="font-bold mb-4">طلبات السحب</h2>
                {data.payouts.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                        لا توجد طلبات سحب مسجلة.
                    </p>
                ) : (
                    <div className="w-full overflow-x-auto">
                        <table className="w-full min-w-[32rem] text-sm border-collapse">
                            <thead>
                                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-secondary)]">
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">المبلغ</th>
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">التاريخ</th>
                                    <th scope="col" className="py-2 pe-3 text-start font-bold">الحالة</th>
                                    <th scope="col" className="py-2 text-start font-bold">ملاحظات</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.payouts.map((payout) => (
                                    <tr
                                        key={payout.id}
                                        className="border-b border-[var(--border)] last:border-b-0"
                                    >
                                        <td className="py-3 pe-3 font-bold whitespace-nowrap" dir="ltr">
                                            {formatDa(payout.amount_da)}
                                        </td>
                                        <td className="py-3 pe-3 text-[var(--text-secondary)] whitespace-nowrap">
                                            {formatDate(payout.created_at)}
                                        </td>
                                        <td className="py-3 pe-3 whitespace-nowrap">
                                            <span
                                                className={`px-3 py-1 rounded-full text-[11px] font-bold border ${PAYOUT_STATUS_META[payout.status].badgeClass}`}
                                            >
                                                {PAYOUT_STATUS_META[payout.status].label}
                                            </span>
                                        </td>
                                        <td className="py-3 text-xs text-[var(--text-secondary)] break-words max-w-[16rem]">
                                            {payout.notes || '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    )
}
