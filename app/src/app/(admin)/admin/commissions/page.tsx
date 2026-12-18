'use client'

import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Loader2,
    ReceiptText,
    RefreshCw,
} from 'lucide-react'
import { fetchAdminCommissions, markCommissionPaid } from '@/lib/api/client'
import { formatDa, formatShortDate as formatDate } from '@/lib/format'
import type { Commission } from '@/lib/types'

type CommissionFilterKey = 'all' | 'pending' | 'paid' | 'pro'

interface CommissionsResponse {
    filter?: string
    total_pending_da: number
    total_collected_da: number
    commissions: Commission[]
}

const FILTERS: { key: CommissionFilterKey; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'pending', label: 'معلقة' },
    { key: 'paid', label: 'مدفوعة' },
    { key: 'pro', label: 'PRO' },
]

export default function CommissionsPage() {
    const [filter, setFilter] = useState<CommissionFilterKey>('all')
    const [data, setData] = useState<CommissionsResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [confirmingId, setConfirmingId] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    // Pick up ?filter=... (e.g. from the dashboard pending-commissions CTA).
    useEffect(() => {
        const raw = new URLSearchParams(window.location.search).get('filter')
        if (raw === 'all' || raw === 'pending' || raw === 'paid' || raw === 'pro') {
            setFilter(raw)
        }
    }, [])

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const res = await fetchAdminCommissions(filter)
                if (!cancelled) setData(res)
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'تعذر تحميل العمولات')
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

    const changeFilter = (next: CommissionFilterKey) => {
        if (next === filter) return
        setConfirmingId(null)
        setActionError(null)
        setNotice(null)
        setFilter(next)
    }

    const collect = async (id: string) => {
        setBusyId(id)
        setActionError(null)
        setNotice(null)
        try {
            await markCommissionPaid(id)
            setConfirmingId(null)
            setNotice('تم تحصيل العمولة بنجاح.')
            setReloadKey((k) => k + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تحصيل العمولة')
        } finally {
            setBusyId(null)
        }
    }

    const responseMatchesFilter = data ? (!data.filter || data.filter === filter) : false
    const commissions = responseMatchesFilter ? (data?.commissions ?? []) : []

    return (
        <div className="space-y-6 min-w-0">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة العمولات</h1>
                <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                    تتبع وتحصيل عمولات المطاعم
                </p>
            </div>

            {data && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
                    <div className="card p-5 sm:p-6 border border-[var(--warning)]/20 bg-gradient-to-br from-[var(--warning)]/10 to-transparent">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Clock size={17} className="text-[var(--warning-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">عمولات معلقة</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--warning-text)]" dir="ltr">
                            {formatDa(data.total_pending_da)}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6 border border-[var(--success)]/20 bg-gradient-to-br from-[var(--success)]/10 to-transparent">
                        <div className="flex items-center gap-2.5 mb-2">
                            <CheckCircle2 size={17} className="text-[var(--success-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">تم التحصيل</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--success-text)]" dir="ltr">
                            {formatDa(data.total_collected_da)}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6">
                        <div className="flex items-center gap-2.5 mb-2">
                            <ReceiptText size={17} className="text-[var(--primary)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                الصفوف المعروضة
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--text-primary)]" dir="ltr">
                            {commissions.length.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                </div>
            )}

            <div className="flex flex-wrap gap-2" role="group" aria-label="تصفية العمولات">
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
                        {f.label}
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

            {error && !responseMatchesFilter && (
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

            {error && responseMatchesFilter && (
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

            {loading && !responseMatchesFilter && !error && (
                <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]"
                >
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل العمولات...</p>
                </div>
            )}

            {responseMatchesFilter && (
                <div className="card overflow-hidden" aria-busy={loading}>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1040px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المطعم</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الطلب</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">التاريخ</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">قيمة الطلب</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">النسبة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">العمولة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الباقة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الحالة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">إجراء</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {commissions.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={9}
                                            className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]"
                                        >
                                            لا توجد عمولات مطابقة للفلتر المحدد
                                        </td>
                                    </tr>
                                )}
                                {commissions.map((comm) => {
                                    const isPro = comm.subscription_tier === 'pro'
                                    const busy = busyId === comm.id
                                    const confirming = confirmingId === comm.id
                                    const collectable = !comm.is_paid && comm.amount_da > 0
                                    return (
                                        <tr key={comm.id} className="text-sm hover:bg-[var(--background)]/60">
                                            <td className="px-5 py-4">
                                                <span className="font-bold break-words">
                                                    {comm.restaurant_name || comm.restaurant_id}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)]">
                                                <bdi dir="ltr">
                                                    {comm.order_number
                                                        ? `#${comm.order_number}`
                                                        : comm.order_id.slice(0, 8)}
                                                </bdi>
                                            </td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)]">
                                                <bdi dir="ltr">{formatDate(comm.created_at)}</bdi>
                                            </td>
                                            <td className="px-5 py-4">
                                                <bdi dir="ltr">{formatDa(comm.order_total_da)}</bdi>
                                            </td>
                                            <td className="px-5 py-4">
                                                <bdi dir="ltr">{comm.commission_rate}%</bdi>
                                            </td>
                                            <td className="px-5 py-4 font-bold text-[var(--primary)]">
                                                <bdi dir="ltr">
                                                    {comm.amount_da > 0 ? formatDa(comm.amount_da) : '—'}
                                                </bdi>
                                            </td>
                                            <td className="px-5 py-4">
                                                <span
                                                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                                        isPro
                                                            ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20'
                                                            : 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]'
                                                    }`}
                                                    title="لقطة باقة المطعم وقت تسجيل العمولة"
                                                >
                                                    {isPro ? 'PRO' : 'مجاني'}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4">
                                                <div className="flex flex-col items-start gap-1">
                                                    <span
                                                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                                            comm.is_paid
                                                                ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                                                : 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20'
                                                        }`}
                                                    >
                                                        {comm.is_paid ? 'مدفوعة' : 'معلقة'}
                                                    </span>
                                                    {comm.is_paid && comm.paid_at && (
                                                        <span className="text-[10px] text-[var(--text-muted)]">
                                                            <bdi dir="ltr">{formatDate(comm.paid_at)}</bdi>
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-5 py-4">
                                                {collectable ? (
                                                    confirming ? (
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                aria-busy={busy}
                                                                onClick={() => void collect(comm.id)}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                                                            >
                                                                {busy ? (
                                                                    <Loader2
                                                                        size={13}
                                                                        className="animate-spin"
                                                                    />
                                                                ) : (
                                                                    <CheckCircle2 size={13} />
                                                                )}
                                                                تأكيد التحصيل
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => setConfirmingId(null)}
                                                                className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                                                            >
                                                                إلغاء
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => setConfirmingId(comm.id)}
                                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold"
                                                        >
                                                            <CheckCircle2 size={13} />
                                                            تحصيل
                                                        </button>
                                                    )
                                                ) : (
                                                    <span className="text-xs text-[var(--text-secondary)]">—</span>
                                                )}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    )
}
