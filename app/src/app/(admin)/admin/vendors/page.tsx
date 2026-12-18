'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Eye,
    Loader2,
    PauseCircle,
    Pencil,
    Play,
    RefreshCw,
    Search,
    X,
} from 'lucide-react'
import { fetchAdminVendors, updateAdminVendor } from '@/lib/api/client'
import type { Restaurant } from '@/lib/types'

type VendorFilterKey = 'all' | 'active' | 'pending' | 'suspended'

interface VendorsResponse {
    status: string
    total: number
    counts: { all: number; active: number; pending: number; suspended: number }
    vendors: Restaurant[]
}

interface VendorUpdatePayload {
    is_verified?: boolean
    is_active?: boolean
    commission_rate?: number
    status?: 'active' | 'pending' | 'suspended'
}

const FILTERS: { key: VendorFilterKey; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'active', label: 'نشط' },
    { key: 'pending', label: 'معلق' },
    { key: 'suspended', label: 'موقوف' },
]

function vendorStatus(vendor: Restaurant): 'active' | 'pending' | 'suspended' {
    if (vendor.status) return vendor.status
    if (!vendor.is_verified) return 'pending'
    return vendor.is_active ? 'active' : 'suspended'
}

const STATUS_BADGE: Record<string, string> = {
    active: 'bg-[var(--success)]/10 text-[var(--success)]',
    pending: 'bg-[var(--warning)]/10 text-[var(--warning)]',
    suspended: 'bg-[var(--error)]/10 text-[var(--error)]',
}

const STATUS_LABEL: Record<string, string> = {
    active: 'نشط',
    pending: 'معلق',
    suspended: 'موقوف',
}

function formatDate(iso?: string): string {
    if (!iso) return '—'
    return iso.slice(0, 10)
}

export default function VendorsManagementPage() {
    const router = useRouter()
    const [filter, setFilter] = useState<VendorFilterKey>('all')
    const [search, setSearch] = useState('')
    const [data, setData] = useState<VendorsResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [selectedVendor, setSelectedVendor] = useState<Restaurant | null>(null)
    const [editingVendor, setEditingVendor] = useState<Restaurant | null>(null)
    const [rateInput, setRateInput] = useState('')
    const [modalError, setModalError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    // Pick up ?status=... (e.g. from the dashboard notification bell).
    useEffect(() => {
        const raw = new URLSearchParams(window.location.search).get('status')
        if (raw === 'all' || raw === 'active' || raw === 'pending' || raw === 'suspended') {
            setFilter(raw)
        }
    }, [])

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const res = await fetchAdminVendors(filter)
                if (!cancelled) setData(res)
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة المطاعم')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [filter, reloadKey])

    const applyUpdate = useCallback(
        async (vendorId: string, payload: VendorUpdatePayload) => {
            setBusyId(vendorId)
            setActionError(null)
            try {
                await updateAdminVendor(vendorId, payload)
                setReloadKey((k) => k + 1)
            } catch (err) {
                setActionError(err instanceof Error ? err.message : 'تعذر تحديث المطعم')
            } finally {
                setBusyId(null)
            }
        },
        []
    )

    const openEdit = (vendor: Restaurant) => {
        setEditingVendor(vendor)
        setRateInput(String(vendor.commission_rate))
        setModalError(null)
    }

    const submitRate = async (e: FormEvent) => {
        e.preventDefault()
        if (!editingVendor) return
        const rate = Number(rateInput)
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            setModalError('أدخل نسبة عمولة صحيحة بين 0 و 100')
            return
        }
        setSaving(true)
        setModalError(null)
        try {
            await updateAdminVendor(editingVendor.id, { commission_rate: rate })
            setEditingVendor(null)
            setReloadKey((k) => k + 1)
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'تعذر تحديث نسبة العمولة')
        } finally {
            setSaving(false)
        }
    }

    const counts = data?.counts ?? { all: 0, active: 0, pending: 0, suspended: 0 }
    const query = search.trim().toLowerCase()
    const visibleVendors = (data?.vendors ?? []).filter((vendor) => {
        if (!query) return true
        return [vendor.name, vendor.name_ar, vendor.username, vendor.phone, vendor.wilaya]
            .filter(Boolean)
            .some((field) => (field as string).toLowerCase().includes(query))
    })

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة المطاعم</h1>
                    <p className="text-xs font-bold text-[var(--text-muted)] mt-1">
                        {data ? `${data.total} مطعم حسب الفلتر المحدد` : 'تحميل...'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => router.push('/admin/commissions')}
                    className="text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4"
                >
                    الانتقال إلى العمولات
                </button>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
                <div className="flex flex-wrap gap-2">
                    {FILTERS.map((f) => (
                        <button
                            key={f.key}
                            type="button"
                            onClick={() => setFilter(f.key)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                                filter === f.key
                                    ? 'bg-[var(--primary)] text-white'
                                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {f.label} ({counts[f.key]})
                        </button>
                    ))}
                </div>
                <div className="relative flex-1 lg:max-w-xs mr-auto">
                    <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="بحث بالاسم، المستخدم، الهاتف..."
                        className="w-full !py-2.5 pr-9 text-sm"
                        aria-label="بحث في المطاعم"
                    />
                </div>
            </div>

            {actionError && (
                <div className="flex items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {actionError}
                    <button type="button" onClick={() => setActionError(null)} className="mr-auto text-xs underline">
                        إغلاق
                    </button>
                </div>
            )}

            {error && (
                <div className="card p-8 flex flex-col items-center gap-4 text-center">
                    <AlertTriangle className="w-8 h-8 text-[var(--error)]" />
                    <p className="font-bold">{error}</p>
                    <button
                        type="button"
                        onClick={() => setReloadKey((k) => k + 1)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold text-sm"
                    >
                        <RefreshCw size={15} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {loading && !data && (
                <div className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]">
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل المطاعم...</p>
                </div>
            )}

            {data && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {visibleVendors.length === 0 && (
                        <div className="card p-10 col-span-full text-center text-sm text-[var(--text-muted)]">
                            لا توجد مطاعم مطابقة
                        </div>
                    )}
                    {visibleVendors.map((vendor) => {
                        const status = vendorStatus(vendor)
                        const busy = busyId === vendor.id
                        return (
                            <div key={vendor.id} className="card p-5 flex flex-col gap-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h3 className="font-bold text-lg flex items-center gap-2">
                                            {vendor.name}
                                            {vendor.subscription_tier === 'pro' && (
                                                <span className="px-2 py-0.5 bg-purple-500/10 border border-purple-500/20 text-purple-500 rounded text-[10px] font-bold">PRO</span>
                                            )}
                                        </h3>
                                        <p className="text-xs text-[var(--text-secondary)] mt-0.5" dir="ltr">
                                            @{vendor.username}
                                            {vendor.wilaya ? ` • ${vendor.wilaya}` : ''}
                                        </p>
                                    </div>
                                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${STATUS_BADGE[status]}`}>
                                        {STATUS_LABEL[status]}
                                    </span>
                                </div>

                                <div className="grid grid-cols-3 gap-3 py-3 border-y border-[var(--border-light)] text-center">
                                    <div>
                                        <p className="text-base font-bold" dir="ltr">{vendor.commission_rate}%</p>
                                        <p className="text-[10px] text-[var(--text-muted)]">العمولة</p>
                                    </div>
                                    <div>
                                        <p className="text-base font-bold" dir="ltr">
                                            {typeof vendor.rating === 'number' ? vendor.rating.toFixed(1) : '—'}
                                        </p>
                                        <p className="text-[10px] text-[var(--text-muted)]">التقييم</p>
                                    </div>
                                    <div>
                                        <p className="text-base font-bold" dir="ltr">
                                            {vendor.review_count ?? 0}
                                        </p>
                                        <p className="text-[10px] text-[var(--text-muted)]">مراجعة</p>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {status === 'pending' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void applyUpdate(vendor.id, { status: 'active' })}
                                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--success)] text-white text-xs font-bold disabled:opacity-50"
                                        >
                                            <CheckCircle2 size={14} />
                                            اعتماد
                                        </button>
                                    )}
                                    {status === 'suspended' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void applyUpdate(vendor.id, { is_active: true })}
                                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--success)] text-white text-xs font-bold disabled:opacity-50"
                                        >
                                            <Play size={14} />
                                            تفعيل
                                        </button>
                                    )}
                                    {status === 'active' && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void applyUpdate(vendor.id, { is_active: false })}
                                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] text-xs font-bold disabled:opacity-50"
                                        >
                                            <PauseCircle size={14} />
                                            تعليق
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => openEdit(vendor)}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    >
                                        <Pencil size={14} />
                                        تعديل العمولة
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedVendor(vendor)}
                                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                        aria-label={`عرض تفاصيل ${vendor.name}`}
                                    >
                                        <Eye size={14} />
                                        عرض
                                    </button>
                                    {busy && <Loader2 size={14} className="animate-spin text-[var(--text-muted)]" />}
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}

            {/* Vendor details modal (selectedVendor) */}
            {selectedVendor && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                    onClick={() => setSelectedVendor(null)}
                >
                    <div
                        className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="تفاصيل المطعم"
                    >
                        <div className="flex items-start justify-between mb-5">
                            <div>
                                <h2 className="text-xl font-bold font-drama">{selectedVendor.name}</h2>
                                {selectedVendor.name_ar && (
                                    <p className="text-xs text-[var(--text-secondary)]">{selectedVendor.name_ar}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedVendor(null)}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)]"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <dl className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">المستخدم</dt>
                                <dd dir="ltr" className="font-bold mt-1">@{selectedVendor.username}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الحالة</dt>
                                <dd className="font-bold mt-1">{STATUS_LABEL[vendorStatus(selectedVendor)]}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الباقة</dt>
                                <dd className="font-bold mt-1">{selectedVendor.subscription_tier === 'pro' ? 'Pro' : 'مجاني'}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">نسبة العمولة</dt>
                                <dd dir="ltr" className="font-bold mt-1">{selectedVendor.commission_rate}%</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الهاتف</dt>
                                <dd dir="ltr" className="font-bold mt-1">{selectedVendor.phone || '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الولاية</dt>
                                <dd className="font-bold mt-1">{selectedVendor.wilaya || '—'}</dd>
                            </div>
                            <div className="col-span-2">
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">العنوان</dt>
                                <dd className="font-bold mt-1">{selectedVendor.address || '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">التوصيل</dt>
                                <dd className="font-bold mt-1">
                                    {selectedVendor.delivery_enabled ? 'مفعّل' : 'معطّل'}
                                    {selectedVendor.delivery_enabled ? ` (${selectedVendor.delivery_price_da.toLocaleString()} دج، ${selectedVendor.delivery_radius_km} كم)` : ''}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">وضع الذعر</dt>
                                <dd className="font-bold mt-1">{selectedVendor.panic_mode ? 'نشط' : 'غير نشط'}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">تاريخ التسجيل</dt>
                                <dd dir="ltr" className="font-bold mt-1">{formatDate(selectedVendor.created_at)}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">آخر تحديث</dt>
                                <dd dir="ltr" className="font-bold mt-1">{formatDate(selectedVendor.updated_at)}</dd>
                            </div>
                        </dl>
                        <div className="mt-6 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedVendor(null)
                                    openEdit(selectedVendor)
                                }}
                                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)]"
                            >
                                تعديل العمولة
                            </button>
                            <button
                                type="button"
                                onClick={() => setSelectedVendor(null)}
                                className="px-4 py-2 rounded-xl bg-[var(--text-primary)] text-[var(--background)] text-xs font-bold"
                            >
                                إغلاق
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit commission-rate modal */}
            {editingVendor && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                    onClick={() => setEditingVendor(null)}
                >
                    <form
                        onSubmit={(e) => void submitRate(e)}
                        className="card w-full max-w-md p-6"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="تعديل نسبة العمولة"
                    >
                        <div className="flex items-start justify-between mb-4">
                            <h2 className="text-lg font-bold font-drama">تعديل نسبة العمولة — {editingVendor.name}</h2>
                            <button
                                type="button"
                                onClick={() => setEditingVendor(null)}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)]"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <label className="block text-xs font-bold text-[var(--text-secondary)] mb-2" htmlFor="commission-rate">
                            نسبة العمولة (%)
                        </label>
                        <input
                            id="commission-rate"
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            value={rateInput}
                            onChange={(e) => setRateInput(e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        {editingVendor.subscription_tier === 'pro' && (
                            <p className="text-[11px] text-[var(--text-muted)] mt-2">
                                هذا المطعم على باقة Pro (العمولة الافتراضية 0%)؛ أي قيمة تُدخلها هنا تُعد تجاوزاً صريحاً.
                            </p>
                        )}
                        {modalError && (
                            <p className="text-xs font-semibold text-[var(--error)] mt-3">{modalError}</p>
                        )}
                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setEditingVendor(null)}
                                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)]"
                            >
                                إلغاء
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                            >
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                حفظ
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}
