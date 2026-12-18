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
    Trash2,
    Truck,
} from 'lucide-react'
import { fetchVendorOverview, updateVendorDelivery } from '@/lib/api/client'
import type { DeliveryZone, Restaurant } from '@/lib/types'

interface DeliveryUpdateRequest {
    delivery_enabled: boolean
    delivery_radius_km: number
    delivery_price_da: number
    free_delivery_min_da?: number
    delivery_zones?: DeliveryZone[]
}

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

export default function DeliverySettingsPage() {
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [deliveryEnabled, setDeliveryEnabled] = useState(false)
    const [radius, setRadius] = useState(5)
    const [price, setPrice] = useState(200)
    const [freeMin, setFreeMin] = useState(0)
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
        let cancelled = false
        fetchVendorOverview()
            .then(({ restaurant: loaded }) => {
                if (cancelled) return
                setRestaurant(loaded)
                setDeliveryEnabled(loaded.delivery_enabled)
                setRadius(loaded.delivery_radius_km)
                setPrice(loaded.delivery_price_da)
                setFreeMin(loaded.free_delivery_min_da ?? 0)
                setZones(loaded.delivery_zones ?? [])
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات التوصيل')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    const handleSave = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        if (!Number.isFinite(radius) || radius < 0) {
            setActionError('نطاق التوصيل يجب أن يكون رقماً غير سالب')
            return
        }
        if (!Number.isInteger(price) || price < 0) {
            setActionError('سعر التوصيل يجب أن يكون رقماً صحيحاً غير سالب')
            return
        }
        if (!Number.isInteger(freeMin) || freeMin < 0) {
            setActionError('الحد الأدنى للتوصيل المجاني يجب أن يكون رقماً صحيحاً غير سالب')
            return
        }

        setSaving(true)
        try {
            // The backend expects null to clear free_delivery_min_da when disabled.
            const payload = {
                delivery_enabled: deliveryEnabled,
                delivery_radius_km: radius,
                delivery_price_da: price,
                free_delivery_min_da: freeMin > 0 ? freeMin : null,
                delivery_zones: zones,
            } as unknown as DeliveryUpdateRequest
            const { restaurant: updated } = await updateVendorDelivery(payload)
            setRestaurant(updated)
            setDeliveryEnabled(updated.delivery_enabled)
            setRadius(updated.delivery_radius_km)
            setPrice(updated.delivery_price_da)
            setFreeMin(updated.free_delivery_min_da ?? 0)
            setZones(updated.delivery_zones ?? [])
            setNotice('تم حفظ إعدادات التوصيل بنجاح')
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات التوصيل')
        } finally {
            setSaving(false)
        }
    }

    const handleAddZone = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        const name = zoneName.trim()
        const fee = Number(zoneFee)
        const minOrder = zoneMinOrder.trim() === '' ? undefined : Number(zoneMinOrder)

        if (!name) {
            setActionError('اسم المنطقة مطلوب')
            return
        }
        if (!Number.isInteger(fee) || fee < 0) {
            setActionError('رسوم المنطقة يجب أن تكون رقماً صحيحاً غير سالب')
            return
        }
        if (minOrder !== undefined && (!Number.isInteger(minOrder) || minOrder < 0)) {
            setActionError('الحد الأدنى للطلب يجب أن يكون رقماً صحيحاً غير سالب')
            return
        }

        const id =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `zone-${Date.now()}`
        setZones((current) => [
            ...current,
            {
                id,
                name,
                fee_da: fee,
                min_order_da: minOrder,
                active: true,
            },
        ])
        setZoneName('')
        setZoneFee('')
        setZoneMinOrder('')
    }

    const toggleZone = (id: string) => {
        setNotice(null)
        setZones((current) =>
            current.map((zone) => (zone.id === id ? { ...zone, active: !zone.active } : zone))
        )
    }

    const removeZone = (id: string) => {
        setNotice(null)
        setZones((current) => current.filter((zone) => zone.id !== id))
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
                <AlertTriangle className="w-8 h-8 text-[var(--error)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!restaurant) return null

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إعدادات التوصيل</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        {restaurant.name}
                    </p>
                </div>
                <button
                    type="submit"
                    form="delivery-form"
                    disabled={saving}
                    className="px-5 py-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                >
                    {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات التوصيل'}
                </button>
            </header>

            {actionError && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {actionError}
                    <button type="button" onClick={() => setActionError(null)} className="mr-auto text-xs underline">
                        إغلاق
                    </button>
                </div>
            )}

            {notice && (
                <div role="status" className="flex items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success)]">
                    <CheckCircle2 size={16} />
                    {notice}
                </div>
            )}

            <form id="delivery-form" onSubmit={(event) => void handleSave(event)} className="space-y-5">
                <section className="card p-5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${deliveryEnabled ? 'bg-[var(--success)]/10 text-[var(--success)]' : 'bg-[var(--error)]/10 text-[var(--error)]'}`}>
                            <Truck size={19} />
                        </div>
                        <div>
                            <h2 className="font-bold">تفعيل التوصيل</h2>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">السماح للعملاء بطلب التوصيل</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setDeliveryEnabled((value) => !value)
                            setNotice(null)
                        }}
                        aria-pressed={deliveryEnabled}
                        className={`px-4 py-2 rounded-full text-xs font-bold border ${
                            deliveryEnabled
                                ? 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20'
                                : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20'
                        }`}
                    >
                        {deliveryEnabled ? 'مفعّل' : 'معطّل'}
                    </button>
                </section>

                <section className="card p-5">
                    <div className="flex items-center justify-between gap-4 mb-4">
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
                        min={1}
                        max={50}
                        step={1}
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
                    <p className="text-xs text-[var(--text-secondary)] mb-3">اترك 0 لتعطيل التوصيل المجاني</p>
                    <input
                        id="delivery-free-min"
                        name="free_delivery_min_da"
                        type="number"
                        min={0}
                        step={1}
                        value={freeMin}
                        onChange={(event) => {
                            setFreeMin(Number(event.target.value))
                            setNotice(null)
                        }}
                        className="w-full"
                    />
                </section>
            </form>

            <section className="card p-5">
                <div className="flex items-center gap-2 mb-1">
                    <MapPin size={18} className="text-[var(--primary)]" />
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
                                <div>
                                    <p className="font-bold text-sm">{zone.name}</p>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                        {formatDa(zone.fee_da)}
                                        {zone.min_order_da !== undefined
                                            ? ` · الحد الأدنى للطلب ${formatDa(zone.min_order_da)}`
                                            : ''}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => toggleZone(zone.id)}
                                        aria-pressed={zone.active}
                                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                                            zone.active
                                                ? 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20'
                                                : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20'
                                        }`}
                                    >
                                        {zone.active ? 'نشطة' : 'معطلة'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => removeZone(zone.id)}
                                        aria-label={`حذف منطقة ${zone.name}`}
                                        className="p-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] hover:bg-[var(--error)]/20"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                <form onSubmit={handleAddZone} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div>
                        <label htmlFor="zone-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            اسم المنطقة <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="zone-name"
                            name="zone_name"
                            type="text"
                            required
                            value={zoneName}
                            onChange={(event) => setZoneName(event.target.value)}
                            className="w-full"
                            placeholder="مثال: حي السلام"
                        />
                    </div>
                    <div>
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
                            value={zoneFee}
                            onChange={(event) => setZoneFee(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <div>
                        <label htmlFor="zone-min" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الحد الأدنى للطلب (دج)
                        </label>
                        <input
                            id="zone-min"
                            name="zone_min_order_da"
                            type="number"
                            min={0}
                            step={1}
                            value={zoneMinOrder}
                            onChange={(event) => setZoneMinOrder(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <button
                        type="submit"
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold"
                    >
                        <Plus size={15} />
                        إضافة منطقة
                    </button>
                </form>
            </section>
        </div>
    )
}
