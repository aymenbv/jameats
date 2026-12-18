'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import {
    AlertTriangle,
    BadgeDollarSign,
    Banknote,
    Bell,
    CheckCircle2,
    Clock,
    Crown,
    Landmark,
    Loader2,
    PauseCircle,
    Play,
    ReceiptText,
    RefreshCw,
    Settings,
    Store,
} from 'lucide-react'
import { fetchAdminOverview, updateAdminVendor } from '@/lib/api/client'
import type { AdminOverviewResponse } from '@/lib/api/client'
import { formatDa, getVendorStatus as vendorStatus, VENDOR_STATUS_META } from '@/lib/format'
import type { Restaurant } from '@/lib/types'

export default function AdminDashboard() {
    const [overview, setOverview] = useState<AdminOverviewResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            setOverview(await fetchAdminOverview())
        } catch (err) {
            setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات لوحة القيادة')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void load()
    }, [load])

    const runVendorStatusUpdate = async (vendor: Restaurant, status: 'active' | 'suspended') => {
        setBusyId(vendor.id)
        setActionError(null)
        try {
            await updateAdminVendor(vendor.id, { status })
            await load()
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء')
        } finally {
            setBusyId(null)
        }
    }

    if (loading && !overview) {
        return (
            <div
                role="status"
                className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]"
            >
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p className="text-sm font-semibold">جارٍ تحميل مؤشرات المنصة...</p>
            </div>
        )
    }

    if (error && !overview) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                <p className="font-bold text-[var(--text-primary)]">{error}</p>
                <button
                    type="button"
                    onClick={() => void load()}
                    className="btn-primary px-5 py-2.5 text-xs font-bold"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!overview) return null

    const vendors = overview.vendors ?? []
    const gmvDa = overview.total_gmv_da ?? overview.total_revenue_da
    const collectedCommissionsDa = overview.collected_commissions_da ?? 0

    return (
        <div className="space-y-6 sm:space-y-8 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">لوحة القيادة</h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        نظرة حقيقية ومتزامنة على أداء منصة JamEats
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Link
                        href="/admin/vendors"
                        className="btn-secondary px-4 py-2 text-xs font-bold"
                    >
                        <Store size={15} />
                        إدارة المطاعم
                    </Link>
                    <Link
                        href="/admin/payouts"
                        className="btn-secondary px-4 py-2 text-xs font-bold"
                    >
                        <Banknote size={15} />
                        التحويلات
                    </Link>
                    <Link
                        href="/admin/settings"
                        className="btn-secondary px-4 py-2 text-xs font-bold"
                    >
                        <Settings size={15} />
                        الإعدادات
                    </Link>
                    <Link
                        href="/admin/vendors?status=pending"
                        className="relative p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        title="المطاعم بانتظار الاعتماد"
                        aria-label={`المطاعم بانتظار الاعتماد (${overview.pending_vendors})`}
                    >
                        <Bell size={17} />
                        {overview.pending_vendors > 0 && (
                            <span className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-full bg-[var(--error-text)] text-[var(--surface)] text-[10px] font-bold flex items-center justify-center">
                                {overview.pending_vendors}
                            </span>
                        )}
                    </Link>
                </div>
            </div>

            {error && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <div className="flex items-center gap-2 ms-auto">
                        <button
                            type="button"
                            onClick={() => void load()}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 text-xs font-bold underline underline-offset-4 disabled:opacity-50"
                        >
                            <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
                            إعادة المحاولة
                        </button>
                        <button
                            type="button"
                            onClick={() => setError(null)}
                            className="text-xs font-bold underline underline-offset-4"
                        >
                            إغلاق
                        </button>
                    </div>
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
                        className="ms-auto text-xs font-bold underline underline-offset-4"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
                <div className="card p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
                            <Landmark size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--primary)]" dir="ltr">
                        {formatDa(gmvDa)}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-2">
                        إجمالي المبيعات (GMV)
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        مجموع الطلبات المسلّمة
                    </p>
                </div>

                <div className="card p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-[var(--success)]/10 text-[var(--success-text)]">
                            <BadgeDollarSign size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--success-text)]" dir="ltr">
                        {formatDa(collectedCommissionsDa)}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-2">
                        العمولات المحصلة
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        عمولات المنصة المسددة
                    </p>
                </div>

                <div className="card p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-[var(--warning)]/10 text-[var(--warning-text)]">
                            <Clock size={22} />
                        </div>
                        {overview.pending_commissions_da > 0 && (
                            <span className="text-[10px] font-bold px-2 py-1 rounded-md border border-[var(--warning)]/20 bg-[var(--warning)]/10 text-[var(--warning-text)]">
                                بانتظار التحصيل
                            </span>
                        )}
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--warning-text)]" dir="ltr">
                        {formatDa(overview.pending_commissions_da)}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-2">
                        عمولات بانتظار التحصيل
                    </p>
                    <Link
                        href="/admin/commissions?filter=pending"
                        className="inline-flex items-center mt-2 text-[11px] font-bold text-[var(--primary)] hover:underline underline-offset-4"
                    >
                        تسوية العمولات
                    </Link>
                </div>

                <div className="card p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-700 dark:text-blue-300">
                            <ReceiptText size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--text-primary)]" dir="ltr">
                        {overview.total_orders.toLocaleString('ar-DZ')}
                    </p>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-2">
                        إجمالي الطلبات
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        كل الطلبات المسجلة
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
                <div className="card p-5">
                    <div className="flex items-center gap-2.5 mb-2">
                        <div className="p-2 rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]">
                            <Store size={18} />
                        </div>
                        <p className="text-xs font-bold text-[var(--text-secondary)]">مطاعم نشطة</p>
                    </div>
                    <p className="text-2xl font-bold font-drama" dir="ltr">
                        {overview.active_vendors.toLocaleString('ar-DZ')}
                    </p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center gap-2.5 mb-2">
                        <div className="p-2 rounded-lg bg-[var(--warning)]/10 text-[var(--warning-text)]">
                            <Bell size={18} />
                        </div>
                        <p className="text-xs font-bold text-[var(--text-secondary)]">مطاعم بانتظار الاعتماد</p>
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--warning-text)]" dir="ltr">
                        {overview.pending_vendors.toLocaleString('ar-DZ')}
                    </p>
                    {overview.pending_vendors > 0 && (
                        <Link
                            href="/admin/vendors?status=pending"
                            className="inline-flex items-center mt-2 text-[11px] font-bold text-[var(--primary)] hover:underline underline-offset-4"
                        >
                            مراجعة الطلبات
                        </Link>
                    )}
                </div>

                <div className="card p-5">
                    <div className="flex items-center gap-2.5 mb-2">
                        <div className="p-2 rounded-lg bg-purple-500/10 text-purple-700 dark:text-purple-300">
                            <Crown size={18} />
                        </div>
                        <p className="text-xs font-bold text-[var(--text-secondary)]">مشتركو Pro النشطون</p>
                    </div>
                    <p className="text-2xl font-bold font-drama" dir="ltr">
                        {overview.pro_subscribers.toLocaleString('ar-DZ')}
                    </p>
                    <Link
                        href="/admin/subscriptions"
                        className="inline-flex items-center mt-2 text-[11px] font-bold text-[var(--primary)] hover:underline underline-offset-4"
                    >
                        إدارة الاشتراكات
                    </Link>
                </div>
            </div>

            <div className="card p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-bold font-drama">قائمة المطاعم</h2>
                        <p className="text-[11px] font-bold text-[var(--text-secondary)] mt-1">
                            {vendors.length.toLocaleString('ar-DZ')} مطعم معروض
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Link
                            href="/admin/vendors"
                            className="btn-secondary px-4 py-2 text-xs font-bold"
                        >
                            <Store size={14} />
                            إدارة المطاعم
                        </Link>
                        <Link
                            href="/admin/payouts"
                            className="btn-secondary px-4 py-2 text-xs font-bold"
                        >
                            <Banknote size={14} />
                            إدارة التحويلات
                        </Link>
                    </div>
                </div>

                {vendors.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-secondary)]">
                        لا توجد مطاعم مسجلة بعد.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                        {vendors.map((vendor) => {
                            const status = vendorStatus(vendor)
                            const busy = busyId === vendor.id
                            const isOpen = Boolean(vendor.is_open)
                            const isPro = vendor.subscription_tier === 'pro'
                            const displayName = vendor.name_ar || vendor.name
                            const secondaryName =
                                vendor.name_ar && vendor.name_ar !== vendor.name ? vendor.name : null

                            return (
                                <div
                                    key={vendor.id}
                                    className="rounded-2xl border border-[var(--border-light)] bg-[var(--background)]/40 p-4 flex flex-col gap-3 min-w-0"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <p className="font-bold text-sm break-words">{displayName}</p>
                                            {secondaryName && (
                                                <p className="text-[11px] text-[var(--text-secondary)] break-words">
                                                    {secondaryName}
                                                </p>
                                            )}
                                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 break-all">
                                                <bdi dir="ltr">@{vendor.username}</bdi>
                                            </p>
                                        </div>
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <span
                                                className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${VENDOR_STATUS_META[status].badgeClass}`}
                                            >
                                                {VENDOR_STATUS_META[status].label}
                                            </span>
                                            <span
                                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                                    isOpen
                                                        ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                                        : 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]'
                                                }`}
                                            >
                                                {isOpen ? 'مفتوح' : 'مغلق'}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                        <span
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                                isPro
                                                    ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20'
                                                    : 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]'
                                            }`}
                                        >
                                            {isPro ? 'PRO' : 'مجاني'}
                                        </span>
                                        <span className="text-[var(--text-secondary)]">
                                            العمولة:{' '}
                                            <bdi dir="ltr" className="font-bold text-[var(--text-primary)]">
                                                {vendor.commission_rate}%
                                            </bdi>
                                        </span>
                                        <span className="text-[var(--text-secondary)]">
                                            {vendor.wilaya || '—'}
                                        </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 mt-auto">
                                        {status === 'pending' && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void runVendorStatusUpdate(vendor, 'active')}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                                            >
                                                {busy ? (
                                                    <Loader2 size={14} className="animate-spin" />
                                                ) : (
                                                    <CheckCircle2 size={14} />
                                                )}
                                                اعتماد
                                            </button>
                                        )}
                                        {status === 'suspended' && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void runVendorStatusUpdate(vendor, 'active')}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                                            >
                                                {busy ? (
                                                    <Loader2 size={14} className="animate-spin" />
                                                ) : (
                                                    <Play size={14} />
                                                )}
                                                تفعيل
                                            </button>
                                        )}
                                        {status === 'active' && (
                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void runVendorStatusUpdate(vendor, 'suspended')}
                                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/25 text-[var(--error-text)] text-xs font-bold disabled:opacity-50"
                                            >
                                                {busy ? (
                                                    <Loader2 size={14} className="animate-spin" />
                                                ) : (
                                                    <PauseCircle size={14} />
                                                )}
                                                تعليق
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>
        </div>
    )
}
