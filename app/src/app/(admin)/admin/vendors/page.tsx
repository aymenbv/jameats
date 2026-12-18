'use client'

import Link from 'next/link'
import { Fragment, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Eye,
    Loader2,
    PauseCircle,
    Pencil,
    Play,
    Plus,
    RefreshCw,
    Search,
    Store,
    X,
} from 'lucide-react'
import { createAdminVendor, fetchAdminVendors, updateAdminVendor } from '@/lib/api/client'
import {
    formatDa,
    formatShortDate as formatDate,
    getVendorStatus as vendorStatus,
    VENDOR_STATUS_META,
} from '@/lib/format'
import type { VendorAccountStatus } from '@/lib/format'
import type { Restaurant } from '@/lib/types'

type VendorFilterKey = 'all' | 'active' | 'pending' | 'suspended'

interface VendorsResponse {
    status: string
    total: number
    counts: { all: number; active: number; pending: number; suspended: number }
    vendors: Restaurant[]
}

const FILTERS: { key: VendorFilterKey; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'active', label: 'نشط' },
    { key: 'pending', label: 'بانتظار الاعتماد' },
    { key: 'suspended', label: 'موقوف' },
]

const EMPTY_COUNTS = { all: 0, active: 0, pending: 0, suspended: 0 }

function OpenBadge({ isOpen }: { isOpen: boolean }) {
    return (
        <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                isOpen
                    ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                    : 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]'
            }`}
        >
            {isOpen ? 'مفتوح' : 'مغلق'}
        </span>
    )
}

function TierBadge({ tier }: { tier?: Restaurant['subscription_tier'] }) {
    const isPro = tier === 'pro'
    return (
        <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                isPro
                    ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20'
                    : 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]'
            }`}
        >
            {isPro ? 'PRO' : 'مجاني'}
        </span>
    )
}

function StatusActionButton({
    status,
    busy,
    onAction,
}: {
    status: VendorAccountStatus
    busy: boolean
    onAction: (next: 'active' | 'suspended') => void
}) {
    if (status === 'pending') {
        return (
            <button
                type="button"
                disabled={busy}
                onClick={() => onAction('active')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
            >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                اعتماد
            </button>
        )
    }
    if (status === 'suspended') {
        return (
            <button
                type="button"
                disabled={busy}
                onClick={() => onAction('active')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
            >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                تفعيل
            </button>
        )
    }
    return (
        <button
            type="button"
            disabled={busy}
            onClick={() => onAction('suspended')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/25 text-[var(--error-text)] text-xs font-bold disabled:opacity-50"
        >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <PauseCircle size={14} />}
            تعليق
        </button>
    )
}

function CommissionEditor({
    vendor,
    idPrefix,
    editing,
    rateInput,
    busy,
    saving,
    onStart,
    onCancel,
    onChange,
    onSubmit,
}: {
    vendor: Restaurant
    idPrefix: string
    editing: boolean
    rateInput: string
    busy: boolean
    saving: boolean
    onStart: () => void
    onCancel: () => void
    onChange: (value: string) => void
    onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
    if (!editing) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold" dir="ltr">
                    {vendor.commission_rate}%
                </span>
                <button
                    type="button"
                    onClick={onStart}
                    disabled={busy}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    aria-label={`تعديل نسبة عمولة ${vendor.name}`}
                >
                    <Pencil size={12} />
                    تعديل
                </button>
            </div>
        )
    }

    return (
        <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${idPrefix}-rate-${vendor.id}`} className="sr-only">
                نسبة العمولة (%)
            </label>
            <input
                id={`${idPrefix}-rate-${vendor.id}`}
                type="number"
                min={0}
                max={100}
                step="0.1"
                inputMode="decimal"
                value={rateInput}
                onChange={(e) => onChange(e.target.value)}
                disabled={busy}
                className="w-24 !py-1.5 !px-2.5 text-sm"
                required
            />
            <span className="text-xs font-bold text-[var(--text-secondary)]">%</span>
            <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-[11px] font-bold disabled:opacity-50"
            >
                {saving ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                حفظ
            </button>
            <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-[11px] font-bold text-[var(--text-secondary)] disabled:opacity-50"
            >
                إلغاء
            </button>
        </form>
    )
}

export default function VendorsManagementPage() {
    const [filter, setFilter] = useState<VendorFilterKey>('all')
    const [search, setSearch] = useState('')
    const [data, setData] = useState<VendorsResponse | null>(null)
    const [counts, setCounts] = useState<VendorsResponse['counts']>(EMPTY_COUNTS)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [busyAction, setBusyAction] = useState<'status' | 'rate' | null>(null)
    const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
    const [selectedVendor, setSelectedVendor] = useState<Restaurant | null>(null)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [rateInput, setRateInput] = useState('')
    const [createOpen, setCreateOpen] = useState(false)
    const [createBusy, setCreateBusy] = useState(false)
    const [createError, setCreateError] = useState<string | null>(null)
    const [createNotice, setCreateNotice] = useState<string | null>(null)
    const [newName, setNewName] = useState('')
    const [newNameAr, setNewNameAr] = useState('')
    const [newUsername, setNewUsername] = useState('')
    const [newCuisine, setNewCuisine] = useState('')
    const [newPhone, setNewPhone] = useState('')
    const [newWilaya, setNewWilaya] = useState('')
    const [newAddress, setNewAddress] = useState('')
    const [newWorkingHours, setNewWorkingHours] = useState('10:00 - 23:00')
    const [newPickupTime, setNewPickupTime] = useState('15')
    const [newCommissionRate, setNewCommissionRate] = useState('')
    const [newOwnerEmail, setNewOwnerEmail] = useState('')
    const [newOwnerPhone, setNewOwnerPhone] = useState('')
    const [newOwnerName, setNewOwnerName] = useState('')
    const [newIsVerified, setNewIsVerified] = useState(true)
    const [newDeliveryEnabled, setNewDeliveryEnabled] = useState(false)

    // Pick up ?status=... (e.g. from the dashboard bell).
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
                if (cancelled) return
                setData(res)
                setCounts(res.counts)
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة المطاعم')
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
        if (!selectedVendor && !createOpen) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                if (createOpen && !createBusy) setCreateOpen(false)
                else if (selectedVendor) setSelectedVendor(null)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [selectedVendor, createOpen, createBusy])

    const resetCreateForm = () => {
        setNewName('')
        setNewNameAr('')
        setNewUsername('')
        setNewCuisine('')
        setNewPhone('')
        setNewWilaya('')
        setNewAddress('')
        setNewWorkingHours('10:00 - 23:00')
        setNewPickupTime('15')
        setNewCommissionRate('')
        setNewOwnerEmail('')
        setNewOwnerPhone('')
        setNewOwnerName('')
        setNewIsVerified(true)
        setNewDeliveryEnabled(false)
        setCreateError(null)
    }

    const openCreateModal = () => {
        resetCreateForm()
        setCreateNotice(null)
        setCreateOpen(true)
    }

    const submitCreateVendor = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setCreateError(null)

        const trimmedName = newName.trim()
        if (!trimmedName) {
            setCreateError('اسم المطعم مطلوب')
            return
        }
        if (!newOwnerEmail.trim() && !newOwnerPhone.trim()) {
            setCreateError('يرجى إدخال البريد الإلكتروني أو رقم الهاتف لصاحب المطعم')
            return
        }

        const parsedPickup = Number(newPickupTime.trim() || '15')
        if (!Number.isInteger(parsedPickup) || parsedPickup < 1 || parsedPickup > 240) {
            setCreateError('وقت التحضير يجب أن يكون رقماً صحيحاً بين 1 و 240 دقيقة')
            return
        }

        let commissionRate: number | undefined
        if (newCommissionRate.trim() !== '') {
            const parsedRate = Number(newCommissionRate.trim())
            if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100) {
                setCreateError('نسبة العمولة يجب أن تكون بين 0 و 100')
                return
            }
            commissionRate = parsedRate
        }

        setCreateBusy(true)
        try {
            const res = await createAdminVendor({
                name: trimmedName,
                name_ar: newNameAr.trim() || undefined,
                username: newUsername.trim() || undefined,
                cuisine: newCuisine.trim() || undefined,
                phone: newPhone.trim() || undefined,
                wilaya: newWilaya.trim() || undefined,
                address: newAddress.trim() || undefined,
                working_hours: newWorkingHours.trim() || undefined,
                pickup_time: parsedPickup,
                commission_rate: commissionRate,
                owner_email: newOwnerEmail.trim() || undefined,
                owner_phone: newOwnerPhone.trim() || undefined,
                owner_name: newOwnerName.trim() || undefined,
                is_verified: newIsVerified,
                delivery_enabled: newDeliveryEnabled,
            })
            setCreateOpen(false)
            resetCreateForm()
            setCreateNotice(
                res.owner.created
                    ? `تم إنشاء مطعم «${res.vendor.name}» وإنشاء حساب بائع جديد للمالك بنجاح.`
                    : `تم إنشاء مطعم «${res.vendor.name}» وربطه بحساب المالك (${res.owner.name}) بنجاح.`
            )
            setReloadKey((k) => k + 1)
        } catch (err) {
            setCreateError(err instanceof Error ? err.message : 'تعذر إنشاء المطعم')
        } finally {
            setCreateBusy(false)
        }
    }

    const changeFilter = (next: VendorFilterKey) => {
        if (next === filter) return
        setFilter(next)
        setEditingId(null)
        setRateInput('')
        setRowError(null)
    }

    const startEdit = (vendor: Restaurant) => {
        setEditingId(vendor.id)
        setRateInput(String(vendor.commission_rate))
        setRowError(null)
    }

    const cancelEdit = () => {
        if (busyAction === 'rate') return
        setEditingId(null)
        setRateInput('')
        setRowError(null)
    }

    const applyStatus = async (vendor: Restaurant, nextStatus: 'active' | 'suspended') => {
        setBusyId(vendor.id)
        setBusyAction('status')
        setRowError(null)
        try {
            await updateAdminVendor(vendor.id, { status: nextStatus })
            setReloadKey((k) => k + 1)
        } catch (err) {
            setRowError({
                id: vendor.id,
                message: err instanceof Error ? err.message : 'تعذر تحديث حالة المطعم',
            })
        } finally {
            setBusyId(null)
            setBusyAction(null)
        }
    }

    const submitRate = async (vendor: Restaurant, event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        const rate = Number(rateInput)
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            setRowError({ id: vendor.id, message: 'أدخل نسبة عمولة صحيحة بين 0 و 100' })
            return
        }
        setBusyId(vendor.id)
        setBusyAction('rate')
        setRowError(null)
        try {
            await updateAdminVendor(vendor.id, { commission_rate: rate })
            setEditingId(null)
            setRateInput('')
            setReloadKey((k) => k + 1)
        } catch (err) {
            setRowError({
                id: vendor.id,
                message: err instanceof Error ? err.message : 'تعذر تحديث نسبة العمولة',
            })
        } finally {
            setBusyId(null)
            setBusyAction(null)
        }
    }

    const activeData = data && data.status === filter ? data : null
    const query = search.trim().toLowerCase()
    const visibleVendors = (activeData?.vendors ?? []).filter((vendor) => {
        if (!query) return true
        return [vendor.name, vendor.name_ar, vendor.username, vendor.phone, vendor.wilaya]
            .filter(Boolean)
            .some((field) => (field as string).toLowerCase().includes(query))
    })

    const emptyMessage = query
        ? 'لا توجد مطاعم مطابقة للبحث'
        : counts.all === 0
            ? 'لا توجد مطاعم مسجلة بعد'
            : 'لا توجد مطاعم في هذا الفلتر'

    const renderRowError = (vendorId: string) => {
        if (rowError?.id !== vendorId) return null
        return (
            <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-3 py-2 text-xs font-semibold text-[var(--error-text)]"
            >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span className="min-w-0 break-words">{rowError.message}</span>
            </p>
        )
    }

    return (
        <div className="space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة المطاعم</h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        {activeData
                            ? query
                                ? `عرض ${visibleVendors.length.toLocaleString('ar-DZ')} من ${activeData.total.toLocaleString('ar-DZ')} مطعم`
                                : `عرض ${activeData.total.toLocaleString('ar-DZ')} من أصل ${counts.all.toLocaleString('ar-DZ')} مطعم`
                            : 'جارٍ تحميل المطاعم...'}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={openCreateModal}
                        className="btn-primary px-4 py-2 text-xs font-bold"
                    >
                        <Plus size={15} />
                        إضافة مطعم
                    </button>
                    <Link
                        href="/admin/commissions"
                        className="btn-secondary px-4 py-2 text-xs font-bold"
                    >
                        الانتقال إلى العمولات
                    </Link>
                </div>
            </div>

            {createNotice && (
                <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success-text)]"
                >
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{createNotice}</span>
                    <button
                        type="button"
                        onClick={() => setCreateNotice(null)}
                        className="ms-auto text-xs font-bold underline underline-offset-4"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="تصفية المطاعم حسب الحالة">
                    {FILTERS.map((f) => (
                        <button
                            key={f.key}
                            type="button"
                            aria-pressed={filter === f.key}
                            onClick={() => changeFilter(f.key)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                                filter === f.key
                                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {f.label} ({counts[f.key].toLocaleString('ar-DZ')})
                        </button>
                    ))}
                </div>
                <div className="relative w-full lg:max-w-xs lg:ms-auto">
                    <Search
                        size={15}
                        className="absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
                    />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="بحث بالاسم، المستخدم، الهاتف..."
                        className="w-full !py-2.5 ps-9 text-sm"
                        aria-label="بحث في المطاعم"
                    />
                </div>
            </div>

            {error && activeData && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <button
                        type="button"
                        onClick={() => setReloadKey((k) => k + 1)}
                        className="ms-auto inline-flex items-center gap-1.5 text-xs font-bold underline underline-offset-4"
                    >
                        <RefreshCw size={13} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {error && !activeData && (
                <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                    <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                    <p className="font-bold text-[var(--text-primary)]">{error}</p>
                    <button
                        type="button"
                        onClick={() => setReloadKey((k) => k + 1)}
                        className="btn-primary px-5 py-2.5 text-xs font-bold"
                    >
                        <RefreshCw size={15} />
                        إعادة المحاولة
                    </button>
                </div>
            )}

            {loading && !activeData && !error && (
                <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]"
                >
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل المطاعم...</p>
                </div>
            )}

            {activeData && (
                <div aria-busy={loading} className="space-y-5">
                    {/* Desktop table */}
                    <div className="hidden lg:block card overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[920px]">
                                <thead className="bg-[var(--background)]">
                                    <tr className="text-[var(--text-secondary)] text-[10px] font-bold tracking-widest border-b border-[var(--border)]">
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">المطعم</th>
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">الحالة والتشغيل</th>
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">الباقة</th>
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">نسبة العمولة</th>
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">التواصل والولاية</th>
                                        <th className="text-start px-5 py-3.5 whitespace-nowrap">إجراءات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border-light)]">
                                    {visibleVendors.length === 0 && (
                                        <tr>
                                            <td
                                                colSpan={6}
                                                className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]"
                                            >
                                                {emptyMessage}
                                            </td>
                                        </tr>
                                    )}
                                    {visibleVendors.map((vendor) => {
                                        const status = vendorStatus(vendor)
                                        const busy = busyId === vendor.id
                                        const editing = editingId === vendor.id
                                        const saving = busy && busyAction === 'rate'
                                        const displayName = vendor.name_ar || vendor.name
                                        const secondaryName =
                                            vendor.name_ar && vendor.name_ar !== vendor.name
                                                ? vendor.name
                                                : null

                                        return (
                                            <Fragment key={vendor.id}>
                                                <tr className="text-sm hover:bg-[var(--background)]/60">
                                                    <td className="px-5 py-4">
                                                        <p className="font-bold break-words">{displayName}</p>
                                                        {secondaryName && (
                                                            <p className="text-[11px] text-[var(--text-secondary)] break-words">
                                                                {secondaryName}
                                                            </p>
                                                        )}
                                                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5 break-all">
                                                            <bdi dir="ltr">@{vendor.username}</bdi>
                                                        </p>
                                                    </td>
                                                    <td className="px-5 py-4">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span
                                                                className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${VENDOR_STATUS_META[status].badgeClass}`}
                                                            >
                                                                {VENDOR_STATUS_META[status].label}
                                                            </span>
                                                            <OpenBadge isOpen={Boolean(vendor.is_open)} />
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-4">
                                                        <TierBadge tier={vendor.subscription_tier} />
                                                    </td>
                                                    <td className="px-5 py-4">
                                                        <CommissionEditor
                                                            vendor={vendor}
                                                            idPrefix="desktop"
                                                            editing={editing}
                                                            rateInput={rateInput}
                                                            busy={busy}
                                                            saving={saving}
                                                            onStart={() => startEdit(vendor)}
                                                            onCancel={cancelEdit}
                                                            onChange={setRateInput}
                                                            onSubmit={(event) => void submitRate(vendor, event)}
                                                        />
                                                    </td>
                                                    <td className="px-5 py-4 text-[var(--text-secondary)]">
                                                        <p className="text-xs break-all">
                                                            <bdi dir="ltr">{vendor.phone || '—'}</bdi>
                                                        </p>
                                                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                                            {vendor.wilaya || '—'}
                                                        </p>
                                                    </td>
                                                    <td className="px-5 py-4">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <StatusActionButton
                                                                status={status}
                                                                busy={busy}
                                                                onAction={(next) => void applyStatus(vendor, next)}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelectedVendor(vendor)}
                                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                                                aria-label={`عرض تفاصيل ${vendor.name}`}
                                                            >
                                                                <Eye size={14} />
                                                                تفاصيل
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                                {rowError?.id === vendor.id && (
                                                    <tr>
                                                        <td colSpan={6} className="px-5 pb-4 pt-0">
                                                            {renderRowError(vendor.id)}
                                                        </td>
                                                    </tr>
                                                )}
                                            </Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Mobile / tablet cards */}
                    <div className="lg:hidden">
                        {visibleVendors.length === 0 ? (
                            <div className="card p-8 text-center text-sm text-[var(--text-secondary)]">
                                {emptyMessage}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                                {visibleVendors.map((vendor) => {
                                    const status = vendorStatus(vendor)
                                    const busy = busyId === vendor.id
                                    const editing = editingId === vendor.id
                                    const saving = busy && busyAction === 'rate'
                                    const displayName = vendor.name_ar || vendor.name
                                    const secondaryName =
                                        vendor.name_ar && vendor.name_ar !== vendor.name
                                            ? vendor.name
                                            : null
                                    const isPro = vendor.subscription_tier === 'pro'

                                    return (
                                        <div
                                            key={vendor.id}
                                            className="card p-4 sm:p-5 flex flex-col gap-4 min-w-0"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <h3 className="font-bold text-base break-words flex flex-wrap items-center gap-2">
                                                        <span>{displayName}</span>
                                                        <TierBadge tier={vendor.subscription_tier} />
                                                    </h3>
                                                    {secondaryName && (
                                                        <p className="text-[11px] text-[var(--text-secondary)] break-words mt-0.5">
                                                            {secondaryName}
                                                        </p>
                                                    )}
                                                    <p className="text-xs text-[var(--text-secondary)] mt-1 break-all">
                                                        <bdi dir="ltr">@{vendor.username}</bdi>
                                                    </p>
                                                    <p className="text-xs text-[var(--text-secondary)] mt-1 break-all">
                                                        <bdi dir="ltr">{vendor.phone || '—'}</bdi>
                                                        {vendor.wilaya ? ` • ${vendor.wilaya}` : ''}
                                                    </p>
                                                </div>
                                                <div className="flex flex-col items-end gap-1 shrink-0">
                                                    <span
                                                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${VENDOR_STATUS_META[status].badgeClass}`}
                                                    >
                                                        {VENDOR_STATUS_META[status].label}
                                                    </span>
                                                    <OpenBadge isOpen={Boolean(vendor.is_open)} />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-3 py-3 border-y border-[var(--border-light)] text-center">
                                                <div>
                                                    <p className="text-base font-bold" dir="ltr">
                                                        {typeof vendor.rating === 'number'
                                                            ? vendor.rating.toFixed(1)
                                                            : '—'}
                                                    </p>
                                                    <p className="text-[10px] text-[var(--text-muted)]">التقييم</p>
                                                </div>
                                                <div>
                                                    <p className="text-base font-bold" dir="ltr">
                                                        {(vendor.review_count ?? 0).toLocaleString('ar-DZ')}
                                                    </p>
                                                    <p className="text-[10px] text-[var(--text-muted)]">مراجعة</p>
                                                </div>
                                            </div>

                                            <div>
                                                <p className="text-[11px] font-bold text-[var(--text-secondary)] mb-1.5">
                                                    نسبة العمولة
                                                </p>
                                                <CommissionEditor
                                                    vendor={vendor}
                                                    idPrefix="mobile"
                                                    editing={editing}
                                                    rateInput={rateInput}
                                                    busy={busy}
                                                    saving={saving}
                                                    onStart={() => startEdit(vendor)}
                                                    onCancel={cancelEdit}
                                                    onChange={setRateInput}
                                                    onSubmit={(event) => void submitRate(vendor, event)}
                                                />
                                                {isPro && (
                                                    <p className="text-[11px] text-[var(--text-muted)] mt-1.5">
                                                        باقة PRO (العمولة الافتراضية 0%)؛ أي قيمة هنا تُعد تجاوزاً صريحاً.
                                                    </p>
                                                )}
                                            </div>

                                            {renderRowError(vendor.id)}

                                            <div className="flex flex-wrap items-center gap-2 mt-auto">
                                                <StatusActionButton
                                                    status={status}
                                                    busy={busy}
                                                    onAction={(next) => void applyStatus(vendor, next)}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedVendor(vendor)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                                    aria-label={`عرض تفاصيل ${vendor.name}`}
                                                >
                                                    <Eye size={14} />
                                                    تفاصيل
                                                </button>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Vendor details modal */}
            {selectedVendor && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                    onClick={() => setSelectedVendor(null)}
                >
                    <div
                        className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`تفاصيل ${selectedVendor.name}`}
                    >
                        <div className="flex items-start justify-between gap-3 mb-5">
                            <div className="min-w-0">
                                <h2 className="text-xl font-bold font-drama break-words">
                                    {selectedVendor.name_ar || selectedVendor.name}
                                </h2>
                                {selectedVendor.name_ar && selectedVendor.name_ar !== selectedVendor.name && (
                                    <p className="text-xs text-[var(--text-secondary)] break-words">
                                        {selectedVendor.name}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedVendor(null)}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] shrink-0"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">المستخدم</dt>
                                <dd className="font-bold mt-1 break-all">
                                    <bdi dir="ltr">@{selectedVendor.username}</bdi>
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الحالة</dt>
                                <dd className="font-bold mt-1">
                                    {VENDOR_STATUS_META[vendorStatus(selectedVendor)].label}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">التشغيل</dt>
                                <dd className="mt-1">
                                    <OpenBadge isOpen={Boolean(selectedVendor.is_open)} />
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الباقة</dt>
                                <dd className="mt-1">
                                    <TierBadge tier={selectedVendor.subscription_tier} />
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">نسبة العمولة</dt>
                                <dd className="font-bold mt-1">
                                    <bdi dir="ltr">{selectedVendor.commission_rate}%</bdi>
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الهاتف</dt>
                                <dd className="font-bold mt-1 break-all">
                                    <bdi dir="ltr">{selectedVendor.phone || '—'}</bdi>
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">الولاية</dt>
                                <dd className="font-bold mt-1">{selectedVendor.wilaya || '—'}</dd>
                            </div>
                            <div className="sm:col-span-2">
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">العنوان</dt>
                                <dd className="font-bold mt-1 break-words">{selectedVendor.address || '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">التوصيل</dt>
                                <dd className="font-bold mt-1 break-words">
                                    {selectedVendor.delivery_enabled ? 'مفعّل' : 'معطّل'}
                                    {selectedVendor.delivery_enabled
                                        ? ` (${formatDa(selectedVendor.delivery_price_da)}، ${selectedVendor.delivery_radius_km} كم)`
                                        : ''}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">وضع الذعر</dt>
                                <dd className="font-bold mt-1">
                                    {selectedVendor.panic_mode ? 'نشط' : 'غير نشط'}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">تاريخ التسجيل</dt>
                                <dd className="font-bold mt-1">
                                    <bdi dir="ltr">{formatDate(selectedVendor.created_at)}</bdi>
                                </dd>
                            </div>
                            <div>
                                <dt className="text-[10px] font-bold text-[var(--text-muted)]">آخر تحديث</dt>
                                <dd className="font-bold mt-1">
                                    <bdi dir="ltr">{formatDate(selectedVendor.updated_at)}</bdi>
                                </dd>
                            </div>
                        </dl>
                        <div className="mt-6 flex flex-wrap justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    const vendor = selectedVendor
                                    setSelectedVendor(null)
                                    startEdit(vendor)
                                }}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                                <Pencil size={13} />
                                تعديل العمولة
                            </button>
                            <button
                                type="button"
                                onClick={() => setSelectedVendor(null)}
                                className="btn-primary px-5 py-2 text-xs font-bold"
                            >
                                إغلاق
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {createOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => {
                        if (!createBusy) setCreateOpen(false)
                    }}
                >
                    <div
                        className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="إضافة مطعم جديد"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
                                    <Store size={20} />
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-xl font-bold font-drama">إضافة مطعم جديد</h2>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                        أنشئ المطعم واربطه بحساب صاحبه مباشرة من لوحة الإدارة.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={createBusy}
                                onClick={() => setCreateOpen(false)}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] shrink-0 disabled:opacity-50"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {createError && (
                            <div
                                role="alert"
                                className="flex items-start gap-2.5 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-semibold text-[var(--error-text)]"
                            >
                                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                                <span className="min-w-0 break-words">{createError}</span>
                            </div>
                        )}

                        <form onSubmit={submitCreateVendor} className="space-y-5">
                            <div className="space-y-3">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    بيانات المطعم
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label htmlFor="admin-create-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            اسم المطعم *
                                        </label>
                                        <input
                                            id="admin-create-name"
                                            type="text"
                                            value={newName}
                                            onChange={(e) => setNewName(e.target.value)}
                                            placeholder="مثال: بيتزا نابولي"
                                            maxLength={120}
                                            required
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-name-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            الاسم بالعربية (اختياري)
                                        </label>
                                        <input
                                            id="admin-create-name-ar"
                                            type="text"
                                            value={newNameAr}
                                            onChange={(e) => setNewNameAr(e.target.value)}
                                            maxLength={120}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-username" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            المعرّف @username (اختياري)
                                        </label>
                                        <input
                                            id="admin-create-username"
                                            type="text"
                                            dir="ltr"
                                            value={newUsername}
                                            onChange={(e) => setNewUsername(e.target.value)}
                                            placeholder="يُولّد تلقائياً إن تُرك فارغاً"
                                            maxLength={60}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm text-start"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-cuisine" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            نوع المطبخ
                                        </label>
                                        <input
                                            id="admin-create-cuisine"
                                            type="text"
                                            value={newCuisine}
                                            onChange={(e) => setNewCuisine(e.target.value)}
                                            placeholder="شاورما، بيتزا، برغر..."
                                            maxLength={80}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-phone" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            هاتف المطعم
                                        </label>
                                        <input
                                            id="admin-create-phone"
                                            type="tel"
                                            dir="ltr"
                                            value={newPhone}
                                            onChange={(e) => setNewPhone(e.target.value)}
                                            placeholder="0555 12 34 56"
                                            maxLength={30}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm text-start"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-wilaya" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            الولاية
                                        </label>
                                        <input
                                            id="admin-create-wilaya"
                                            type="text"
                                            value={newWilaya}
                                            onChange={(e) => setNewWilaya(e.target.value)}
                                            placeholder="الجزائر، غرداية..."
                                            maxLength={80}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label htmlFor="admin-create-address" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            العنوان
                                        </label>
                                        <input
                                            id="admin-create-address"
                                            type="text"
                                            value={newAddress}
                                            onChange={(e) => setNewAddress(e.target.value)}
                                            maxLength={240}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-hours" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            ساعات العمل
                                        </label>
                                        <input
                                            id="admin-create-hours"
                                            type="text"
                                            value={newWorkingHours}
                                            onChange={(e) => setNewWorkingHours(e.target.value)}
                                            maxLength={120}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label htmlFor="admin-create-pickup" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                                التحضير (دقيقة)
                                            </label>
                                            <input
                                                id="admin-create-pickup"
                                                type="number"
                                                min={1}
                                                max={240}
                                                value={newPickupTime}
                                                onChange={(e) => setNewPickupTime(e.target.value)}
                                                disabled={createBusy}
                                                className="w-full !py-2.5 !px-3 text-sm"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="admin-create-rate" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                                العمولة %
                                            </label>
                                            <input
                                                id="admin-create-rate"
                                                type="number"
                                                min={0}
                                                max={100}
                                                step="0.1"
                                                inputMode="decimal"
                                                value={newCommissionRate}
                                                onChange={(e) => setNewCommissionRate(e.target.value)}
                                                placeholder="افتراضي"
                                                disabled={createBusy}
                                                className="w-full !py-2.5 !px-3 text-sm"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3 pt-3 border-t border-[var(--border)]">
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                        حساب صاحب المطعم (المالك) *
                                    </h3>
                                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                                        أدخل البريد الإلكتروني أو رقم الهاتف. إذا كان الحساب موجوداً سيتم ربطه وترقيته تلقائياً إلى بائع، وإلا سيُنشأ حساب بائع جديد جاهز للدخول.
                                    </p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label htmlFor="admin-create-owner-email" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            البريد الإلكتروني للمالك (Google)
                                        </label>
                                        <input
                                            id="admin-create-owner-email"
                                            type="email"
                                            dir="ltr"
                                            value={newOwnerEmail}
                                            onChange={(e) => setNewOwnerEmail(e.target.value)}
                                            placeholder="owner@gmail.com"
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm text-start"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="admin-create-owner-phone" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            رقم هاتف المالك
                                        </label>
                                        <input
                                            id="admin-create-owner-phone"
                                            type="tel"
                                            dir="ltr"
                                            value={newOwnerPhone}
                                            onChange={(e) => setNewOwnerPhone(e.target.value)}
                                            placeholder="0555 12 34 56"
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm text-start"
                                        />
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label htmlFor="admin-create-owner-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1">
                                            اسم صاحب المطعم (اختياري عند إنشاء حساب جديد)
                                        </label>
                                        <input
                                            id="admin-create-owner-name"
                                            type="text"
                                            value={newOwnerName}
                                            onChange={(e) => setNewOwnerName(e.target.value)}
                                            placeholder="مثال: كريم بن علي"
                                            maxLength={80}
                                            disabled={createBusy}
                                            className="w-full !py-2.5 !px-3.5 text-sm"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-5 pt-2">
                                <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={newIsVerified}
                                        onChange={(e) => setNewIsVerified(e.target.checked)}
                                        disabled={createBusy}
                                        className="h-4 w-4 rounded accent-[var(--primary)]"
                                    />
                                    معتمد ونشط فوراً
                                </label>
                                <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={newDeliveryEnabled}
                                        onChange={(e) => setNewDeliveryEnabled(e.target.checked)}
                                        disabled={createBusy}
                                        className="h-4 w-4 rounded accent-[var(--primary)]"
                                    />
                                    تفعيل خدمة التوصيل
                                </label>
                            </div>

                            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[var(--border)]">
                                <button
                                    type="button"
                                    disabled={createBusy}
                                    onClick={() => setCreateOpen(false)}
                                    className="btn-secondary px-5 py-2.5 text-xs font-bold disabled:opacity-50"
                                >
                                    إلغاء
                                </button>
                                <button
                                    type="submit"
                                    disabled={createBusy}
                                    className="btn-primary px-6 py-2.5 text-xs font-bold disabled:opacity-50"
                                >
                                    {createBusy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                                    {createBusy ? 'جارٍ الإنشاء...' : 'إنشاء المطعم'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    )
}
