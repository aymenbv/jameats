'use client'

import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    RefreshCw,
} from 'lucide-react'
import { fetchAdminCommissions, markCommissionPaid } from '@/lib/api/client'
import type { Commission } from '@/lib/types'

type CommissionFilterKey = 'all' | 'pending' | 'paid' | 'pro'

interface CommissionsResponse {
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

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

function formatDate(iso?: string): string {
    if (!iso) return '—'
    return iso.slice(0, 10)
}

export default function CommissionsPage() {
    const [filter, setFilter] = useState<CommissionFilterKey>('all')
    const [data, setData] = useState<CommissionsResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)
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
                if (!cancelled) setError(err instanceof Error ? err.message : 'تعذر تحميل العمولات')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [filter, reloadKey])

    const collect = async (id: string) => {
        setBusyId(id)
        setActionError(null)
        try {
            await markCommissionPaid(id)
            setReloadKey((k) => k + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تحصيل العمولة')
        } finally {
            setBusyId(null)
        }
    }

    const commissions = data?.commissions ?? []

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة العمولات</h1>
                <p className="text-xs font-bold text-[var(--text-muted)] mt-1">تتبع وتحصيل عمولات المطاعم</p>
            </div>

            {data && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="card p-6 border border-[var(--warning)]/20 bg-gradient-to-br from-[var(--warning)]/10 to-transparent">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">عمولات معلقة</p>
                        <p className="text-2xl font-bold text-[var(--warning)] mt-2" dir="ltr">
                            {formatDa(data.total_pending_da)}
                        </p>
                    </div>
                    <div className="card p-6 border border-[var(--success)]/20 bg-gradient-to-br from-[var(--success)]/10 to-transparent">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">تم التحصيل</p>
                        <p className="text-2xl font-bold text-[var(--success)] mt-2" dir="ltr">
                            {formatDa(data.total_collected_da)}
                        </p>
                    </div>
                    <div className="card p-6">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">عدد الصفوف المعروضة</p>
                        <p className="text-2xl font-bold mt-2" dir="ltr">{commissions.length.toLocaleString()}</p>
                    </div>
                </div>
            )}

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
                        {f.label}
                    </button>
                ))}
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
                    <p className="text-sm font-semibold">جارٍ تحميل العمولات...</p>
                </div>
            )}

            {data && (
                <div className="card overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[900px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] uppercase font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-right px-5 py-3.5">المطعم</th>
                                    <th className="text-right px-5 py-3.5">الطلب</th>
                                    <th className="text-right px-5 py-3.5">التاريخ</th>
                                    <th className="text-right px-5 py-3.5">قيمة الطلب</th>
                                    <th className="text-right px-5 py-3.5">النسبة</th>
                                    <th className="text-right px-5 py-3.5">العمولة</th>
                                    <th className="text-right px-5 py-3.5">الحالة</th>
                                    <th className="text-right px-5 py-3.5">إجراء</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {commissions.length === 0 && (
                                    <tr>
                                        <td colSpan={8} className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
                                            لا توجد عمولات مطابقة
                                        </td>
                                    </tr>
                                )}
                                {commissions.map((comm) => {
                                    const isPro = comm.subscription_tier === 'pro'
                                    const busy = busyId === comm.id
                                    const collectable = !comm.is_paid && comm.amount_da > 0
                                    return (
                                        <tr key={comm.id} className="text-sm hover:bg-[var(--background)]/60">
                                            <td className="px-5 py-4">
                                                <span className="font-bold">{comm.restaurant_name || comm.restaurant_id}</span>
                                            </td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)]" dir="ltr">
                                                {comm.order_number ? `#${comm.order_number}` : comm.order_id.slice(0, 8)}
                                            </td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)]" dir="ltr">
                                                {formatDate(comm.created_at)}
                                            </td>
                                            <td className="px-5 py-4" dir="ltr">{formatDa(comm.order_total_da)}</td>
                                            <td className="px-5 py-4" dir="ltr">{comm.commission_rate}%</td>
                                            <td className="px-5 py-4 font-bold text-[var(--primary)]" dir="ltr">
                                                {comm.amount_da > 0 ? formatDa(comm.amount_da) : '—'}
                                            </td>
                                            <td className="px-5 py-4">
                                                <div className="flex items-center gap-2">
                                                    {isPro && (
                                                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-500">
                                                            PRO
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                                            comm.is_paid
                                                                ? 'bg-[var(--success)]/10 text-[var(--success)]'
                                                                : 'bg-[var(--warning)]/10 text-[var(--warning)]'
                                                        }`}
                                                    >
                                                        {comm.is_paid ? 'مدفوعة' : 'معلقة'}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-5 py-4">
                                                {collectable && (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => void collect(comm.id)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--success)] text-white text-xs font-bold disabled:opacity-50"
                                                    >
                                                        {busy ? (
                                                            <Loader2 size={13} className="animate-spin" />
                                                        ) : (
                                                            <CheckCircle2 size={13} />
                                                        )}
                                                        تحصيل
                                                    </button>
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
