'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    MapPin,
    Plus,
    RefreshCw,
    Store,
    Trash2,
    Truck,
} from 'lucide-react'
import {
    ApiError,
    fetchVendorOverview,
    fetchVendorRestaurants,
    updateVendorDelivery,
} from '@/lib/api/client'
import { formatDa, getVendorStatus, VENDOR_STATUS_META } from '@/lib/format'
import type { DeliveryZone, Restaurant } from '@/lib/types'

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
                return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل إعداداتها حالياً.'
            case 'INVALID_DELIVERY_ZONE':
                return 'بيانات إحدى مناطق التوصيل غير صالحة. تحقق من الاسم والرسوم والحد الأدنى للطلب.'
            case 'INVALID_RADIUS':
                return 'نطاق التوصيل يجب أن يكون رقماً غير سالب.'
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

export default function DeliverySettingsPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [deliveryEnabled, setDeliveryEnabled] = useState(false)
    const [radius, setRadius] = useState(5)
    const [price, setPrice] = useState(200)
    const [freeMin, setFreeMin] = useState('')
    const [zones, setZones] = useState<DeliveryZone[]>([])

    const [zoneName, setZoneName] = useState('')
    const [zoneFee, setZoneFee] = useState('')
    const [zoneMinOrder, setZoneMinOrder] = useState('')

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [saving, setSaving] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    useEffect(() => {
        if (!selectionReady) return
        setRestaurant(null)
        setDeliveryEnabled(false)
        setRadius(5)
        setPrice(200)
        setFreeMin('')
        setZones([])
        setZoneName('')
        setZoneFee('')
        setZoneMinOrder('')
        setError(null)
        setActionError(null)
        setNotice(null)
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        fetchVendorOverview(restaurantId)
            .then(({ restaurant: loaded }) => {
                if (cancelled) return
                setRestaurant(loaded)
                setDeliveryEnabled(loaded.delivery_enabled)
                setRadius(loaded.delivery_radius_km)
                setPrice(loaded.delivery_price_da)
                setFreeMin(
                    loaded.free_delivery_min_da != null
                        ? String(loaded.free_delivery_min_da)
                        : ''
                )
                setZones(
                    (loaded.delivery_zones ?? []).map((zone) => ({
                        ...zone,
                        id: zone.id.trim(),
                        name: zone.name.trim(),
                        min_order_da:
                            typeof zone.min_order_da === 'number'
                                ? zone.min_order_da
                                : undefined,
                    }))
                )
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل إعدادات التوصيل'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, reloadKey])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل إعدادات التوصيل...</p>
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
                <p role="status" className="text-sm font-semibold">جارٍ تحميل إعدادات التوصيل...</p>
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
                    onClick={retry}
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
    const controlsDisabled = isSuspended || saving

    const handleSave = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل إعدادات التوصيل.')
            return
        }
        if (!Number.isFinite(radius) || radius < 0) {
            setActionError('نطاق التوصيل يجب أن يكون رقماً غير سالب')
            return
        }
        if (!Number.isInteger(price) || price < 0) {
            setActionError('سعر التوصيل يجب أن يكون رقماً صحيحاً غير سالب')
            return
        }

        let freeDeliveryMin: number | null = null
        const freeRaw = freeMin.trim()
        if (freeRaw !== '') {
            const parsed = Number(freeRaw)
            if (!Number.isInteger(parsed) || parsed < 0) {
                setActionError('الحد الأدنى للتوصيل المجاني يجب أن يكون رقماً صحيحاً غير سالب')
                return
            }
            freeDeliveryMin = parsed === 0 ? null : parsed
        }

        const normalizedZones: DeliveryZone[] = []
        const seenIds = new Set<string>()
        for (const zone of zones) {
            const id = zone.id.trim()
            const name = zone.name.trim()
            if (!id) {
                setActionError('معرّف منطقة التوصيل مطلوب')
                return
            }
            if (seenIds.has(id)) {
                setActionError('يوجد معرّف منطقة توصيل مكرر')
                return
            }
            if (!name) {
                setActionError('اسم منطقة التوصيل مطلوب')
                return
            }
            if (!Number.isInteger(zone.fee_da) || zone.fee_da < 0) {
                setActionError('رسوم منطقة التوصيل يجب أن تكون رقماً صحيحاً غير سالب')
                return
            }
            if (
                zone.min_order_da !== undefined &&
                (!Number.isInteger(zone.min_order_da) || zone.min_order_da < 0)
            ) {
                setActionError('الحد الأدنى لطلب المنطقة يجب أن يكون رقماً صحيحاً غير سالب')
                return
            }
            seenIds.add(id)
            normalizedZones.push({
                id,
                name,
                fee_da: zone.fee_da,
                min_order_da: zone.min_order_da,
                active: zone.active,
            })
        }

        setSaving(true)
        try {
            const { restaurant: updated } = await updateVendorDelivery(
                {
                    delivery_enabled: deliveryEnabled,
                    delivery_radius_km: radius,
                    delivery_price_da: price,
                    free_delivery_min_da: freeDeliveryMin,
                    delivery_zones: normalizedZones,
                },
                restaurantId
            )
            setRestaurant(updated)
            setDeliveryEnabled(updated.delivery_enabled)
            setRadius(updated.delivery_radius_km)
            setPrice(updated.delivery_price_da)
            setFreeMin(
                updated.free_delivery_min_da != null
                    ? String(updated.free_delivery_min_da)
                    : ''
            )
            setZones(
                (updated.delivery_zones ?? []).map((zone) => ({
                    ...zone,
                    id: zone.id.trim(),
                    name: zone.name.trim(),
                    min_order_da:
                        typeof zone.min_order_da === 'number' ? zone.min_order_da : undefined,
                }))
            )
            setNotice('تم حفظ إعدادات التوصيل بنجاح')
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر حفظ إعدادات التوصيل'))
        } finally {
            setSaving(false)
        }
    }

    const handleAddZone = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل مناطق التوصيل.')
            return
        }

        const name = zoneName.trim()
        if (!name) {
            setActionError('اسم المنطقة مطلوب')
            return
        }

        const feeRaw = zoneFee.trim()
        const fee = Number(feeRaw)
        if (feeRaw === '' || !Number.isInteger(fee) || fee < 0) {
            setActionError('رسوم المنطقة يجب أن تكون رقماً صحيحاً غير سالب')
            return
        }

        let minOrder: number | undefined
        const minRaw = zoneMinOrder.trim()
        if (minRaw !== '') {
            const parsed = Number(minRaw)
            if (!Number.isInteger(parsed) || parsed < 0) {
                setActionError('الحد الأدنى للطلب يجب أن يكون رقماً صحيحاً غير سالب')
                return
            }
            minOrder = parsed
        }

        let baseId =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `zone-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        baseId = baseId.trim()
        if (!baseId) baseId = `zone-${Date.now()}`

        setZones((current) => {
            let id = baseId
            let suffix = 1
            while (current.some((zone) => zone.id.trim() === id)) {
                id = `${baseId}-${suffix}`
                suffix += 1
            }
            return [
                ...current,
                {
                    id,
                    name,
                    fee_da: fee,
                    min_order_da: minOrder,
                    active: true,
                },
            ]
        })
        setZoneName('')
        setZoneFee('')
        setZoneMinOrder('')
    }

    const toggleZone = (id: string) => {
        if (isSuspended) return
        setNotice(null)
        setActionError(null)
        setZones((current) =>
            current.map((zone) => (zone.id === id ? { ...zone, active: !zone.active } : zone))
        )
    }

    const removeZone = (id: string) => {
        if (isSuspended) return
        setNotice(null)
        setActionError(null)
        setZones((current) => current.filter((zone) => zone.id !== id))
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إعدادات التوصيل</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={retry}
                        disabled={loading}
                        aria-label="تحديث إعدادات التوصيل"
                        className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                    >
                        <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="submit"
                        form="delivery-form"
                        disabled={controlsDisabled}
                        className="px-5 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات التوصيل'}
                    </button>
                </div>
            </header>

            <ModerationBanner restaurant={restaurant} />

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

            <form id="delivery-form" onSubmit={(event) => void handleSave(event)} noValidate className="space-y-5">
                <section className="card p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                deliveryEnabled
                                    ? 'bg-[var(--success)]/10 text-[var(--success-text)]'
                                    : 'bg-[var(--error)]/10 text-[var(--error-text)]'
                            }`}
                        >
                            <Truck size={19} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="font-bold">تفعيل التوصيل</h2>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">
                                السماح للعملاء بطلب التوصيل
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        disabled={controlsDisabled}
                        onClick={() => {
                            setDeliveryEnabled((value) => !value)
                            setNotice(null)
                        }}
                        aria-pressed={deliveryEnabled}
                        className={`px-4 py-2 rounded-full text-xs font-bold border disabled:opacity-50 ${
                            deliveryEnabled
                                ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                        }`}
                    >
                        {deliveryEnabled ? 'مفعّل' : 'معطّل'}
                    </button>
                </section>

                <section className="card p-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                        <div>
                            <label htmlFor="delivery-radius" className="font-bold block">
                                نطاق التوصيل
                            </label>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">المسافة القصوى للتوصيل</p>
                        </div>
                        <span className="px-3 py-1.5 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)] text-sm font-bold">
                            {radius} كم
                        </span>
                    </div>
                    <input
                        id="delivery-radius"
                        name="delivery_radius_km"
                        type="range"
                        min={0}
                        max={50}
                        step={0.5}
                        disabled={controlsDisabled}
                        value={radius}
                        aria-valuetext={`${radius} كم`}
                        onChange={(event) => {
                            setRadius(Number(event.target.value))
                            setNotice(null)
                        }}
                        className="w-full accent-[var(--primary)]"
                        style={{ padding: 0, border: 'none', background: 'transparent', boxShadow: 'none' }}
                    />
                </section>

                <section className="card p-5">
                    <label htmlFor="delivery-price" className="font-bold block mb-1.5">
                        سعر التوصيل الأساسي (دج)
                    </label>
                    <p className="text-xs text-[var(--text-secondary)] mb-3">المبلغ المضاف لكل طلب توصيل</p>
                    <input
                        id="delivery-price"
                        name="delivery_price_da"
                        type="number"
                        min={0}
                        step={1}
                        required
                        disabled={controlsDisabled}
                        value={price}
                        onChange={(event) => {
                            setPrice(Number(event.target.value))
                            setNotice(null)
                        }}
                        className="w-full"
                    />
                </section>

                <section className="card p-5">
                    <label htmlFor="delivery-free-min" className="font-bold block mb-1.5">
                        الحد الأدنى للتوصيل المجاني (دج)
                    </label>
                    <p className="text-xs text-[var(--text-secondary)] mb-3">
                        اترك القيمة فارغة أو 0 لتعطيل التوصيل المجاني
                    </p>
                    <input
                        id="delivery-free-min"
                        name="free_delivery_min_da"
                        type="number"
                        min={0}
                        step={1}
                        disabled={controlsDisabled}
                        value={freeMin}
                        onChange={(event) => {
                            setFreeMin(event.target.value)
                            setNotice(null)
                        }}
                        className="w-full"
                        placeholder="غير مفعّل"
                    />
                </section>
            </form>

            <section className="card p-5">
                <div className="flex items-center gap-2 mb-1">
                    <MapPin size={18} className="text-[var(--primary)] shrink-0" />
                    <h2 className="font-bold">مناطق التوصيل</h2>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mb-4">
                    أضف المناطق التي تغطيها خدمة التوصيل وفعّل أو احذف المناطق حسب الحاجة، ثم اضغط حفظ.
                </p>

                {zones.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-4 text-center border border-dashed border-[var(--border)] rounded-2xl mb-4">
                        لا توجد مناطق توصيل مضافة.
                    </p>
                ) : (
                    <div className="space-y-2 mb-4">
                        {zones.map((zone) => (
                            <div
                                key={zone.id}
                                className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-2xl bg-[var(--background)] border border-[var(--border)]"
                            >
                                <div className="min-w-0">
                                    <p className="font-bold text-sm break-words">{zone.name}</p>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">
                                        {formatDa(zone.fee_da)}
                                        {typeof zone.min_order_da === 'number'
                                            ? ` · الحد الأدنى للطلب ${formatDa(zone.min_order_da)}`
                                            : ''}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => toggleZone(zone.id)}
                                        disabled={controlsDisabled}
                                        aria-pressed={zone.active}
                                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border disabled:opacity-50 ${
                                            zone.active
                                                ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                                : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                                        }`}
                                    >
                                        {zone.active ? 'نشطة' : 'معطلة'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => removeZone(zone.id)}
                                        disabled={controlsDisabled}
                                        aria-label={`حذف منطقة ${zone.name}`}
                                        className="p-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error-text)] hover:bg-[var(--error)]/20 disabled:opacity-50"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                <form onSubmit={handleAddZone} noValidate className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div className="min-w-0">
                        <label htmlFor="zone-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            اسم المنطقة <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="zone-name"
                            name="zone_name"
                            type="text"
                            required
                            disabled={controlsDisabled}
                            value={zoneName}
                            onChange={(event) => setZoneName(event.target.value)}
                            className="w-full"
                            placeholder="مثال: حي السلام"
                        />
                    </div>
                    <div className="min-w-0">
                        <label htmlFor="zone-fee" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            رسوم المنطقة (دج) <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="zone-fee"
                            name="zone_fee_da"
                            type="number"
                            min={0}
                            step={1}
                            required
                            disabled={controlsDisabled}
                            value={zoneFee}
                            onChange={(event) => setZoneFee(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <div className="min-w-0">
                        <label htmlFor="zone-min" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الحد الأدنى للطلب (دج)
                        </label>
                        <input
                            id="zone-min"
                            name="zone_min_order_da"
                            type="number"
                            min={0}
                            step={1}
                            disabled={controlsDisabled}
                            value={zoneMinOrder}
                            onChange={(event) => setZoneMinOrder(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={controlsDisabled}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        <Plus size={15} />
                        إضافة منطقة
                    </button>
                </form>
            </section>
        </div>
    )
}
