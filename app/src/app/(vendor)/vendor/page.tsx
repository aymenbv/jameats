'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    Banknote,
    Bell,
    BookOpen,
    ChefHat,
    Clock,
    Home,
    Landmark,
    Loader2,
    Plus,
    ReceiptText,
    RefreshCw,
    Settings,
    Star,
    Store,
    Truck,
    X,
} from 'lucide-react'
import {
    ApiError,
    createVendorRestaurant,
    fetchVendorOverview,
    fetchVendorRestaurants,
    updateVendorPanicMode,
    updateVendorSettings,
} from '@/lib/api/client'
import {
    formatDa,
    formatRelativeTime,
    getVendorStatus,
    ORDER_STATUS_META,
    VENDOR_STATUS_META,
} from '@/lib/format'
import type { Order, Restaurant } from '@/lib/types'
import { VendorModerationBanner } from '@/components/VendorSupport'

interface VendorOverviewStats {
    today_orders: number
    today_revenue_da: number
    active_orders: number
    rating: number
    pending_commission_da: number
}

interface VendorOverviewResponse {
    restaurant: Restaurant
    stats: VendorOverviewStats
    recent_orders: Order[]
}

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'
const RESTAURANT_REFRESH_EVENT = 'jameats:vendor-restaurants-refresh'

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        if (error.code === 'RESTAURANT_SUSPENDED') {
            return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تعديلها حالياً.'
        }
        return error.message || fallback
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

function CreateVendorRestaurantForm({
    onCreated,
    onCancel,
    submitLabel = 'تسجيل المطعم',
}: {
    onCreated: (restaurant: Restaurant) => void
    onCancel?: () => void
    submitLabel?: string
}) {
    const [name, setName] = useState('')
    const [nameAr, setNameAr] = useState('')
    const [cuisine, setCuisine] = useState('')
    const [phone, setPhone] = useState('')
    const [wilaya, setWilaya] = useState('')
    const [address, setAddress] = useState('')
    const [workingHours, setWorkingHours] = useState('10:00 - 23:00')
    const [pickupTime, setPickupTime] = useState('15')
    const [description, setDescription] = useState('')
    const [deliveryEnabled, setDeliveryEnabled] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setFormError(null)

        const trimmedName = name.trim()
        if (!trimmedName) {
            setFormError('اسم المطعم مطلوب')
            return
        }

        const parsedPickup = Number(pickupTime.trim() || '15')
        if (!Number.isInteger(parsedPickup) || parsedPickup < 1 || parsedPickup > 240) {
            setFormError('وقت التحضير يجب أن يكون رقماً صحيحاً بين 1 و 240 دقيقة')
            return
        }

        setSubmitting(true)
        try {
            const { restaurant } = await createVendorRestaurant({
                name: trimmedName,
                name_ar: nameAr.trim() || undefined,
                cuisine: cuisine.trim() || undefined,
                phone: phone.trim() || undefined,
                wilaya: wilaya.trim() || undefined,
                address: address.trim() || undefined,
                working_hours: workingHours.trim() || undefined,
                description: description.trim() || undefined,
                delivery_enabled: deliveryEnabled,
                pickup_time: parsedPickup,
            })
            window.dispatchEvent(
                new CustomEvent(RESTAURANT_REFRESH_EVENT, {
                    detail: { selectId: restaurant.id },
                })
            )
            onCreated(restaurant)
        } catch (err) {
            setFormError(getErrorMessage(err, 'تعذر تسجيل المطعم، يرجى المحاولة مجدداً.'))
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-4 text-start">
            {formError && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span className="min-w-0 break-words">{formError}</span>
                </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label htmlFor="vendor-create-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        اسم المطعم *
                    </label>
                    <input
                        id="vendor-create-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="مثال: مطعم البركة"
                        maxLength={120}
                        required
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-name-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        الاسم بالعربية (اختياري)
                    </label>
                    <input
                        id="vendor-create-name-ar"
                        type="text"
                        value={nameAr}
                        onChange={(e) => setNameAr(e.target.value)}
                        placeholder="يُترك فارغاً إذا كان الاسم أعلاه بالعربية"
                        maxLength={120}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-cuisine" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        نوع المطبخ
                    </label>
                    <input
                        id="vendor-create-cuisine"
                        type="text"
                        value={cuisine}
                        onChange={(e) => setCuisine(e.target.value)}
                        placeholder="شاورما، بيتزا، برغر، مشاوي..."
                        maxLength={80}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-phone" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        رقم هاتف المطعم
                    </label>
                    <input
                        id="vendor-create-phone"
                        type="tel"
                        dir="ltr"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0555 12 34 56"
                        maxLength={30}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm text-start"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-wilaya" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        الولاية
                    </label>
                    <input
                        id="vendor-create-wilaya"
                        type="text"
                        value={wilaya}
                        onChange={(e) => setWilaya(e.target.value)}
                        placeholder="مثال: الجزائر، غرداية، وهران"
                        maxLength={80}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-hours" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        ساعات العمل
                    </label>
                    <input
                        id="vendor-create-hours"
                        type="text"
                        value={workingHours}
                        onChange={(e) => setWorkingHours(e.target.value)}
                        placeholder="10:00 - 23:00"
                        maxLength={120}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                    <label htmlFor="vendor-create-address" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        العنوان
                    </label>
                    <input
                        id="vendor-create-address"
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="الحي والشارع ونقطة دلالة واضحة"
                        maxLength={240}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
                <div>
                    <label htmlFor="vendor-create-pickup" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                        وقت التحضير (دقيقة)
                    </label>
                    <input
                        id="vendor-create-pickup"
                        type="number"
                        min={1}
                        max={240}
                        value={pickupTime}
                        onChange={(e) => setPickupTime(e.target.value)}
                        disabled={submitting}
                        className="w-full !py-2.5 !px-3.5 text-sm"
                    />
                </div>
            </div>

            <div>
                <label htmlFor="vendor-create-desc" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                    وصف مختصر (اختياري)
                </label>
                <textarea
                    id="vendor-create-desc"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="عرّف الزبائن بأبرز أطباقك..."
                    maxLength={500}
                    disabled={submitting}
                    className="w-full !py-2.5 !px-3.5 text-sm resize-none"
                />
            </div>

            <label className="flex items-center gap-2.5 text-xs font-bold text-[var(--text-primary)] cursor-pointer select-none">
                <input
                    type="checkbox"
                    checked={deliveryEnabled}
                    onChange={(e) => setDeliveryEnabled(e.target.checked)}
                    disabled={submitting}
                    className="h-4 w-4 rounded accent-[var(--primary)]"
                />
                تفعيل خدمة التوصيل (يمكن تعديل الرسوم والمناطق لاحقاً من صفحة التوصيل)
            </label>

            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                سيتم إنشاء المطعم بحالة «بانتظار الاعتماد» لتتمكن من تجهيز قائمتك فوراً، وسيظهر للزبائن فور موافقة الإدارة.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {onCancel && (
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={submitting}
                        className="btn-secondary px-5 py-2.5 text-xs font-bold disabled:opacity-50"
                    >
                        إلغاء
                    </button>
                )}
                <button
                    type="submit"
                    disabled={submitting}
                    className="btn-primary px-6 py-2.5 text-xs font-bold disabled:opacity-50"
                >
                    {submitting ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                    {submitting ? 'جارٍ التسجيل...' : submitLabel}
                </button>
            </div>
        </form>
    )
}

function NoRestaurantState({ error }: { error?: string | null }) {
    if (error) {
        return (
            <div className="card mx-auto flex max-w-lg flex-col items-center gap-3 p-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--error)]/10 text-[var(--error-text)]">
                    <AlertTriangle size={26} />
                </div>
                <h1 className="text-xl font-bold font-drama">تعذر تحميل المنشآت</h1>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{error}</p>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-[var(--on-primary)]"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    return (
        <div className="card mx-auto max-w-2xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
                    <Store size={24} />
                </div>
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold font-drama">سجّل مطعمك في JamEats</h1>
                    <p className="mt-1 text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
                        لا توجد منشأة مرتبطة بحسابك بعد. أدخل بيانات مطعمك أدناه لإنشائه والبدء في إعداد القائمة.
                    </p>
                </div>
            </div>

            <CreateVendorRestaurantForm onCreated={() => {}} />
        </div>
    )
}

export default function VendorDashboard() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [overview, setOverview] = useState<VendorOverviewResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [statusBusy, setStatusBusy] = useState<'open' | 'panic' | null>(null)
    const [nowMs, setNowMs] = useState(0)
    const [createModalOpen, setCreateModalOpen] = useState(false)

    useEffect(() => {
        if (!createModalOpen) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setCreateModalOpen(false)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [createModalOpen])

    useEffect(() => {
        if (!selectionReady) return
        setOverview(null)
        setError(null)
        setActionError(null)
        setStatusBusy(null)
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        fetchVendorOverview(restaurantId)
            .then((res) => {
                if (cancelled) return
                setOverview(res)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل بيانات المنشأة'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, reloadKey])

    const panicModeRaw = overview?.restaurant.panic_mode ?? false
    const panicUntil = overview?.restaurant.panic_until ?? null

    useEffect(() => {
        if (!panicModeRaw || !panicUntil) return
        const untilMs = new Date(panicUntil).getTime()
        if (!Number.isFinite(untilMs)) return
        const remaining = untilMs - Date.now()
        if (remaining <= 0) return
        const timer = setTimeout(() => setNowMs(Date.now()), remaining + 100)
        return () => clearTimeout(timer)
    }, [panicModeRaw, panicUntil])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل لوحة المنشأة...</p>
            </div>
        )
    }

    if (!restaurantId) {
        return <NoRestaurantState error={selectionError} />
    }

    if (loading && !overview) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل لوحة المنشأة...</p>
            </div>
        )
    }

    if (error && !overview) {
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

    if (!overview) return null

    const { restaurant, stats, recent_orders: recentOrders } = overview
    const vendorStatus = getVendorStatus(restaurant)
    const statusMeta = VENDOR_STATUS_META[vendorStatus]
    const isSuspended = vendorStatus === 'suspended' || !restaurant.is_active
    const isOpen = restaurant.is_open !== false
    const panicActive = isEffectivePanicActive(
        restaurant.panic_mode,
        restaurant.panic_until,
        Math.max(nowMs, Date.now())
    )

    const withRestaurantQuery = (href: string) =>
        `${href}?restaurant_id=${encodeURIComponent(restaurantId)}`

    const handleToggleOpen = async () => {
        if (statusBusy) return
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل حالة الاستقبال.')
            return
        }
        setStatusBusy('open')
        setActionError(null)
        try {
            const { restaurant: updated } = await updateVendorSettings(
                { is_open: !isOpen },
                restaurantId
            )
            setOverview((current) =>
                current ? { ...current, restaurant: updated } : current
            )
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تحديث حالة استقبال الطلبات'))
        } finally {
            setStatusBusy(null)
        }
    }

    const handleTogglePanic = async () => {
        if (statusBusy) return
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل وضع الطوارئ.')
            return
        }
        setStatusBusy('panic')
        setActionError(null)
        try {
            const { restaurant: updated } = await updateVendorPanicMode(
                !panicActive,
                undefined,
                restaurantId
            )
            setOverview((current) =>
                current ? { ...current, restaurant: updated } : current
            )
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تحديث وضع الطوارئ'))
        } finally {
            setStatusBusy(null)
        }
    }

    const actions = [
        {
            href: withRestaurantQuery('/vendor/kitchen'),
            label: 'لوحة المطبخ',
            icon: ChefHat,
            badge: stats.active_orders,
            accent: true,
        },
        { href: withRestaurantQuery('/vendor/menu'), label: 'إدارة القائمة', icon: BookOpen, badge: 0, accent: false },
        { href: withRestaurantQuery('/vendor/delivery'), label: 'أسطول التوصيل', icon: Truck, badge: 0, accent: false },
        { href: withRestaurantQuery('/vendor/earnings'), label: 'الأرباح والعمولات', icon: Landmark, badge: 0, accent: false },
        { href: withRestaurantQuery('/vendor/settings'), label: 'إعدادات المنشأة', icon: Settings, badge: 0, accent: false },
        { href: '/', label: 'واجهة المتجر', icon: Home, badge: 0, accent: false },
    ]

    return (
        <div className="space-y-8">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${statusMeta.badgeClass}`}
                        >
                            {statusMeta.label}
                        </span>
                        <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                isOpen
                                    ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                    : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                            }`}
                        >
                            {isOpen ? 'مفتوح' : 'مغلق'}
                        </span>
                        {panicActive && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20">
                                وضع الطوارئ
                            </span>
                        )}
                    </div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama tracking-tight break-words">
                        مرحباً، {restaurant.name}
                    </h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        مركز إدارة المنشأة
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    {vendorStatus === 'active' && (
                        <button
                            type="button"
                            onClick={() => setCreateModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors"
                        >
                            <Plus size={15} />
                            إضافة فرع
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={retry}
                        disabled={loading}
                        aria-label="تحديث البيانات"
                        className="p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors disabled:opacity-50"
                    >
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <Link
                        href={withRestaurantQuery('/vendor/kitchen')}
                        aria-label={`طلبات المطبخ النشطة: ${stats.active_orders}`}
                        className="relative p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
                    >
                        <Bell size={18} />
                        {stats.active_orders > 0 && (
                            <span className="absolute -top-1 -end-1 min-w-5 h-5 px-1 rounded-full bg-[var(--error-text)] text-[var(--on-primary)] text-[10px] font-bold flex items-center justify-center">
                                {stats.active_orders}
                            </span>
                        )}
                    </Link>
                    <div className="w-11 h-11 rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)] border border-[var(--border)] flex items-center justify-center">
                        <ChefHat size={20} />
                    </div>
                </div>
            </header>

            <VendorModerationBanner restaurant={restaurant} />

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

            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                isOpen
                                    ? 'bg-[var(--success)]/10 text-[var(--success-text)]'
                                    : 'bg-[var(--error)]/10 text-[var(--error-text)]'
                            }`}
                        >
                            <Store size={19} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="font-bold">استقبال الطلبات</h2>
                            <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                {isOpen
                                    ? 'المنشأة مفتوحة وتستقبل الطلبات حالياً'
                                    : 'المنشأة مغلقة ولا تستقبل طلبات جديدة'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleToggleOpen()}
                        disabled={isSuspended || statusBusy !== null}
                        aria-pressed={isOpen}
                        className={`px-4 py-2 rounded-full text-xs font-bold border disabled:opacity-50 ${
                            isOpen
                                ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                        }`}
                    >
                        {statusBusy === 'open' ? 'جارٍ التحديث...' : isOpen ? 'مفتوح' : 'مغلق'}
                    </button>
                </div>

                <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                panicActive
                                    ? 'bg-[var(--error)]/10 text-[var(--error-text)]'
                                    : 'bg-[var(--warning)]/10 text-[var(--warning-text)]'
                            }`}
                        >
                            <AlertTriangle size={19} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="font-bold">وضع الطوارئ</h2>
                            <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                {panicActive
                                    ? restaurant.panic_until
                                        ? `نشط حتى ${formatClockTime(restaurant.panic_until)} — استقبال الطلبات متوقف`
                                        : 'نشط بدون مدة محددة — استقبال الطلبات متوقف'
                                    : 'غير نشط — استقبال الطلبات طبيعي'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleTogglePanic()}
                        disabled={isSuspended || statusBusy !== null}
                        aria-pressed={panicActive}
                        className={`px-4 py-2 rounded-full text-xs font-bold border disabled:opacity-50 ${
                            panicActive
                                ? 'bg-[var(--error-text)] text-[var(--on-primary)] border-[var(--error-text)]'
                                : 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20'
                        }`}
                    >
                        {statusBusy === 'panic'
                            ? 'جارٍ التحديث...'
                            : panicActive
                                ? 'إيقاف الطوارئ'
                                : 'تفعيل الطوارئ'}
                    </button>
                </div>
            </section>

            <section aria-label="مؤشرات الأداء" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="card p-5 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <ReceiptText size={17} className="text-[var(--primary)] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">طلبات اليوم</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold">{stats.today_orders.toLocaleString()}</p>
                </div>

                <div className="card p-5 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Banknote size={17} className="text-[var(--primary)] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">إيرادات اليوم</span>
                    </div>
                    <p className="text-xl sm:text-2xl lg:text-3xl font-drama font-bold text-[var(--primary)] break-words" dir="ltr">
                        {formatDa(stats.today_revenue_da)}
                    </p>
                </div>

                <div className="card p-5 relative overflow-hidden min-w-0">
                    <div className="flex items-center gap-2 mb-3 relative z-10">
                        <Clock size={17} className="text-[var(--warning-text)] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">الطلبات النشطة</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--warning-text)] relative z-10">
                        {stats.active_orders.toLocaleString()}
                    </p>
                </div>

                <div className="card p-5 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Landmark size={17} className="text-[var(--warning-text)] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">عمولات مستحقة</span>
                    </div>
                    <p className="text-xl sm:text-2xl lg:text-3xl font-drama font-bold text-[var(--warning-text)] break-words" dir="ltr">
                        {formatDa(stats.pending_commission_da)}
                    </p>
                </div>

                <div className="card p-5 min-w-0">
                    <div className="flex items-center gap-2 mb-3">
                        <Star size={17} className="text-[var(--warning-text)] fill-[var(--warning-text)] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">التقييم العام</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold" dir="ltr">{stats.rating.toFixed(1)}</p>
                </div>
            </section>

            <section className="card p-6">
                <h2 className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)] mb-5">
                    أدوات التحكم الشاملة
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {actions.map((item) => {
                        const Icon = item.icon
                        return (
                            <Link key={item.href} href={item.href} className="group block h-full min-w-0">
                                <div
                                    className={`h-full p-5 rounded-[var(--radius-md)] relative flex flex-col items-center justify-center text-center transition-all duration-300 hover:scale-[1.02] active:scale-95 ${
                                        item.accent
                                            ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                                            : 'bg-[var(--background)] border border-[var(--border)] text-[var(--text-primary)]'
                                    }`}
                                >
                                    <Icon size={26} strokeWidth={1.6} className="mb-3" />
                                    <p className="text-xs font-bold tracking-wide break-words">{item.label}</p>
                                    {item.badge > 0 && (
                                        <span className="absolute -top-2 -end-2 bg-[var(--error-text)] text-[var(--on-primary)] text-[10px] font-bold min-w-6 h-6 px-1 rounded-full flex items-center justify-center border-2 border-[var(--surface)]">
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                            </Link>
                        )
                    })}
                </div>
            </section>

            <section className="card p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <h2 className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)]">أحدث الطلبات</h2>
                    <Link href={withRestaurantQuery('/vendor/kitchen')} className="text-xs font-bold text-[var(--primary)]">
                        عرض المطبخ
                    </Link>
                </div>

                {recentOrders.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">لا توجد طلبات بعد.</p>
                ) : (
                    <div className="space-y-3">
                        {recentOrders.map((order) => (
                            <Link
                                key={order.id}
                                href={withRestaurantQuery('/vendor/kitchen')}
                                className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/40 transition-colors"
                            >
                                <div className="flex flex-wrap items-center gap-3 min-w-0">
                                    <span className="text-base font-bold font-drama">#{order.order_number}</span>
                                    <span className="text-sm text-[var(--text-secondary)] break-words">
                                        {order.customer_name || 'عميل'}
                                    </span>
                                    <span
                                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${ORDER_STATUS_META[order.status].badgeClass}`}
                                    >
                                        {ORDER_STATUS_META[order.status].vendorLabel}
                                    </span>
                                    <span className="text-xs text-[var(--text-secondary)]">
                                        {formatRelativeTime(order.created_at)}
                                    </span>
                                </div>
                                <div className="flex items-center gap-3 text-sm">
                                    <span className="text-[var(--text-secondary)]">
                                        {order.items.reduce((total, item) => total + item.quantity, 0)} صنف
                                    </span>
                                    <span className="font-bold" dir="ltr">{formatDa(order.total_da)}</span>
                                </div>
                            </Link>
                        ))}
                    </div>
                )}
            </section>

            {createModalOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => setCreateModalOpen(false)}
                >
                    <div
                        className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="إضافة منشأة جديدة"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="text-xl font-bold font-drama">إضافة فرع / منشأة جديدة</h2>
                                <p className="text-xs text-[var(--text-secondary)] mt-1">
                                    أدخل بيانات المنشأة الجديدة لإرسالها للاعتماد من قبل الإدارة.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setCreateModalOpen(false)}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] shrink-0"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <CreateVendorRestaurantForm
                            submitLabel="إضافة المنشأة"
                            onCancel={() => setCreateModalOpen(false)}
                            onCreated={() => setCreateModalOpen(false)}
                        />
                    </div>
                </div>
            )}
        </div>
    )
}
