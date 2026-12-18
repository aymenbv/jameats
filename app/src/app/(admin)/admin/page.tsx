'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import {
    AlertTriangle,
    BadgeDollarSign,
    Bell,
    CheckCircle2,
    Crown,
    Landmark,
    Loader2,
    PauseCircle,
    Play,
    ReceiptText,
    RefreshCw,
    Settings,
    Store,
    Users,
} from 'lucide-react'
import { fetchAdminOverview, updateAdminVendor } from '@/lib/api/client'
import type { AdminOverviewResponse } from '@/lib/api/client'
import type { Restaurant } from '@/lib/types'

function vendorStatus(vendor: Restaurant): 'active' | 'pending' | 'suspended' {
    if (vendor.status) return vendor.status
    if (!vendor.is_verified) return 'pending'
    return vendor.is_active ? 'active' : 'suspended'
}

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

const STATUS_BADGE: Record<string, string> = {
    active: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
    pending: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    suspended: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
}

const STATUS_LABEL: Record<string, string> = {
    active: 'نشط',
    pending: 'بانتظار الاعتماد',
    suspended: 'موقوف',
}

export default function AdminDashboard() {
    const router = useRouter()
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

    const runVendorAction = async (vendor: Restaurant, action: 'approve' | 'activate' | 'suspend') => {
        setBusyId(vendor.id)
        setActionError(null)
        try {
            if (action === 'approve') {
                await updateAdminVendor(vendor.id, { status: 'active' })
            } else if (action === 'activate') {
                await updateAdminVendor(vendor.id, { is_active: true })
            } else {
                await updateAdminVendor(vendor.id, { is_active: false })
            }
            await load()
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء')
        } finally {
            setBusyId(null)
        }
    }

    if (loading && !overview) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p className="text-sm font-semibold">جارٍ تحميل مؤشرات المنصة...</p>
            </div>
        )
    }

    if (error && !overview) {
        return (
            <div className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={() => void load()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!overview) return null

    const vendors = overview.vendors ?? []

    return (
        <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">لوحة القيادة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        نظرة حقيقية ومتزامنة على أداء منصة JamEats
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Link
                        href="/admin/vendors"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        <Store size={15} />
                        إدارة المطاعم
                    </Link>
                    <Link
                        href="/admin/settings"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        <Settings size={15} />
                        الإعدادات
                    </Link>
                    <button
                        type="button"
                        onClick={() => router.push('/admin/vendors?status=pending')}
                        className="relative p-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)]"
                        title="المطاعم بانتظار الاعتماد"
                        aria-label="المطاعم بانتظار الاعتماد"
                    >
                        <Bell size={17} />
                        {overview.pending_vendors > 0 && (
                            <span className="absolute -top-1.5 -left-1.5 min-w-5 h-5 px-1 rounded-full bg-[var(--error)] text-white text-[10px] font-bold flex items-center justify-center">
                                {overview.pending_vendors}
                            </span>
                        )}
                    </button>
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

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="card p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
                            <Landmark size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama text-[var(--primary)]" dir="ltr">
                        {formatDa(overview.total_revenue_da)}
                    </p>
                    <p className="text-[11px] font-bold text-[var(--text-muted)] mt-2">إجمالي إيرادات المنصة (الطلبات المسلّمة)</p>
                </div>

                <div className="card p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-500">
                            <ReceiptText size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama" dir="ltr">{overview.total_orders.toLocaleString()}</p>
                    <p className="text-[11px] font-bold text-[var(--text-muted)] mt-2">إجمالي الطلبات</p>
                </div>

                <div className="card p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-500">
                            <Store size={22} />
                        </div>
                        {overview.pending_vendors > 0 && (
                            <span className="text-[10px] font-bold px-2 py-1 rounded-md border border-amber-500/20 bg-amber-500/10 text-amber-600">
                                {overview.pending_vendors} بانتظار الاعتماد
                            </span>
                        )}
                    </div>
                    <p className="text-2xl font-bold font-drama" dir="ltr">{overview.active_vendors.toLocaleString()}</p>
                    <p className="text-[11px] font-bold text-[var(--text-muted)] mt-2">مطاعم نشطة</p>
                </div>

                <div className="card p-6">
                    <div className="flex items-center justify-between mb-4">
                        <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-500">
                            <Crown size={22} />
                        </div>
                    </div>
                    <p className="text-2xl font-bold font-drama" dir="ltr">{overview.pro_subscribers.toLocaleString()}</p>
                    <p className="text-[11px] font-bold text-[var(--text-muted)] mt-2">مشتركو Pro النشطون</p>
                </div>
            </div>

            <div className="card p-6 border border-[var(--warning)]/30 bg-gradient-to-l from-[var(--warning)]/5 to-transparent flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 shrink-0 rounded-xl bg-[var(--warning)] text-white flex items-center justify-center">
                        <BadgeDollarSign size={24} />
                    </div>
                    <div>
                        <p className="font-bold text-base font-drama">عمولات معلقة بانتظار التحصيل</p>
                        <p className="text-sm font-bold text-[var(--warning)] mt-1" dir="ltr">
                            {formatDa(overview.pending_commissions_da)}
                        </p>
                    </div>
                </div>
                <Link
                    href="/admin/commissions?filter=pending"
                    className="w-full sm:w-auto text-center bg-[var(--warning)] hover:opacity-90 text-white px-6 py-3 rounded-xl text-xs font-bold uppercase tracking-wider"
                >
                    تسوية العمولات
                </Link>
            </div>

            <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-[var(--border)]">
                    <div>
                        <h2 className="text-lg font-bold font-drama">سجل المطاعم</h2>
                        <p className="text-[11px] font-bold text-[var(--text-muted)] mt-1">
                            {vendors.length} مطعم مسجل على المنصة
                        </p>
                    </div>
                    <Link
                        href="/admin/vendors"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--text-primary)] text-[var(--background)] text-xs font-bold"
                    >
                        <Users size={14} />
                        فتح إدارة المطاعم
                    </Link>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px]">
                        <thead className="bg-[var(--background)]">
                            <tr className="text-[var(--text-secondary)] text-[10px] uppercase font-bold tracking-widest border-b border-[var(--border)]">
                                <th className="text-right px-5 py-3.5">المطعم</th>
                                <th className="text-right px-5 py-3.5">الحالة</th>
                                <th className="text-right px-5 py-3.5">الباقة</th>
                                <th className="text-right px-5 py-3.5">العمولة</th>
                                <th className="text-right px-5 py-3.5">المدينة</th>
                                <th className="text-right px-5 py-3.5">إجراءات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-light)]">
                            {vendors.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
                                        لا توجد مطاعم مسجلة بعد
                                    </td>
                                </tr>
                            )}
                            {vendors.map((vendor) => {
                                const status = vendorStatus(vendor)
                                const busy = busyId === vendor.id
                                return (
                                    <tr key={vendor.id} className="text-sm hover:bg-[var(--background)]/60">
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold">{vendor.name}</span>
                                                {vendor.subscription_tier === 'pro' && (
                                                    <span className="px-2 py-0.5 rounded-md bg-purple-500/10 border border-purple-500/20 text-purple-500 text-[9px] font-bold">
                                                        PRO
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5" dir="ltr">@{vendor.username}</p>
                                        </td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold border ${STATUS_BADGE[status]}`}>
                                                {STATUS_LABEL[status]}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4 text-xs font-bold">
                                            {vendor.subscription_tier === 'pro' ? 'Pro' : 'مجاني'}
                                        </td>
                                        <td className="px-5 py-4 font-bold" dir="ltr">{vendor.commission_rate}%</td>
                                        <td className="px-5 py-4 text-[var(--text-secondary)]">{vendor.wilaya || '—'}</td>
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-2">
                                                {status === 'pending' && (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => void runVendorAction(vendor, 'approve')}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--success)] text-white text-[11px] font-bold disabled:opacity-50"
                                                    >
                                                        <CheckCircle2 size={13} />
                                                        اعتماد
                                                    </button>
                                                )}
                                                {status === 'suspended' && (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => void runVendorAction(vendor, 'activate')}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--success)] text-white text-[11px] font-bold disabled:opacity-50"
                                                    >
                                                        <Play size={13} />
                                                        تفعيل
                                                    </button>
                                                )}
                                                {status === 'active' && (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => void runVendorAction(vendor, 'suspend')}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] text-[11px] font-bold disabled:opacity-50"
                                                    >
                                                        <PauseCircle size={13} />
                                                        تعليق
                                                    </button>
                                                )}
                                                {busy && <Loader2 size={14} className="animate-spin text-[var(--text-muted)]" />}
                                            </div>
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    )
}
