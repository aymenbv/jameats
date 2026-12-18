'use client'

import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    Banknote,
    CheckCircle2,
    Clock,
    Loader2,
    RefreshCw,
    Wallet,
    XCircle,
} from 'lucide-react'
import { ApiError, fetchAdminPayouts, updateAdminPayout } from '@/lib/api/client'
import { formatArabicDate, formatDa, PAYOUT_STATUS_META } from '@/lib/format'
import type { PayoutStatus, PayoutWithRestaurant } from '@/lib/types'

type PayoutFilterKey = 'all' | 'pending' | 'approved' | 'paid' | 'rejected'
type PayoutActionStatus = Exclude<PayoutStatus, 'pending'>

interface PayoutItem extends PayoutWithRestaurant {
    restaurant_name_ar?: string | null
}

const FILTERS: { key: PayoutFilterKey; label: string }[] = [
    { key: 'all', label: 'الكل' },
    { key: 'pending', label: 'قيد المراجعة' },
    { key: 'approved', label: 'موافق عليه' },
    { key: 'paid', label: 'مدفوع' },
    { key: 'rejected', label: 'مرفوض' },
]

const ACTION_NOTICES: Record<PayoutActionStatus, string> = {
    approved: 'تمت الموافقة على طلب التحويل',
    paid: 'تم تحديد طلب التحويل كمدفوع',
    rejected: 'تم رفض طلب التحويل',
}

function payoutErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.code === 'INVALID_TRANSITION') {
            return 'انتقال الحالة غير مسموح من الحالة الحالية لهذا الطلب. أُعيد تحميل القائمة.'
        }
        if (err.code === 'PAYOUT_ALREADY_PROCESSED') {
            return 'تغيّرت حالة هذا الطلب قبل التحديث. أُعيد تحميل القائمة للمزامنة.'
        }
        if (err.code === 'INVALID_STATUS') {
            return 'حالة التحويل المطلوبة غير صالحة.'
        }
        if (err.status === 404) {
            return 'طلب التحويل غير موجود.'
        }
        return err.message || 'تعذر تحديث حالة التحويل'
    }
    return err instanceof Error ? err.message : 'تعذر تحديث حالة التحويل'
}

export default function AdminPayoutsPage() {
    const [filter, setFilter] = useState<PayoutFilterKey>('all')
    const [data, setData] = useState<{ filter: PayoutFilterKey; payouts: PayoutItem[] } | null>(null)
    const [summary, setSummary] = useState<{ pending_count: number; total_pending_da: number }>({
        pending_count: 0,
        total_pending_da: 0,
    })
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [busyById, setBusyById] = useState<Record<string, PayoutActionStatus>>({})
    const [notes, setNotes] = useState<Record<string, string>>({})
    const [reloadKey, setReloadKey] = useState(0)

    // Pick up ?status=... when linked from another admin screen.
    useEffect(() => {
        const raw = new URLSearchParams(window.location.search).get('status')
        if (
            raw === 'all' ||
            raw === 'pending' ||
            raw === 'approved' ||
            raw === 'paid' ||
            raw === 'rejected'
        ) {
            setFilter(raw)
        }
    }, [])

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const res = await fetchAdminPayouts(filter)
                if (cancelled) return
                setData({
                    filter,
                    payouts: res.payouts.map((payout) => payout as PayoutItem),
                })
                setSummary({
                    pending_count: res.pending_count ?? 0,
                    total_pending_da: res.total_pending_da ?? 0,
                })
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'تعذر تحميل طلبات التحويل')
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

    const changeFilter = (next: PayoutFilterKey) => {
        if (next === filter) return
        setFilter(next)
        setActionError(null)
        setNotice(null)
    }

    const applyTransition = async (payout: PayoutItem, status: PayoutActionStatus) => {
        if (busyById[payout.id]) return
        setBusyById((prev) => ({ ...prev, [payout.id]: status }))
        setActionError(null)
        setNotice(null)
        const adminNotes = (notes[payout.id] ?? '').trim()
        const name = payout.restaurant_name_ar || payout.restaurant_name || payout.restaurant_id
        try {
            await updateAdminPayout(payout.id, status, adminNotes || undefined)
            setNotes((prev) => {
                const next = { ...prev }
                delete next[payout.id]
                return next
            })
            setData((prev) =>
                prev && prev.filter === filter
                    ? {
                          ...prev,
                          payouts: prev.payouts.map((item) =>
                              item.id === payout.id
                                  ? {
                                        ...item,
                                        status,
                                        notes: adminNotes || item.notes,
                                        processed_at: new Date().toISOString(),
                                    }
                                  : item
                          ),
                      }
                    : prev
            )
            setNotice(`${ACTION_NOTICES[status]} — ${name}`)
            setReloadKey((k) => k + 1)
        } catch (err) {
            setActionError(payoutErrorMessage(err))
            if (
                err instanceof ApiError &&
                (err.code === 'INVALID_TRANSITION' ||
                    err.code === 'PAYOUT_ALREADY_PROCESSED' ||
                    err.status === 404)
            ) {
                setReloadKey((k) => k + 1)
            }
        } finally {
            setBusyById((prev) => {
                const next = { ...prev }
                delete next[payout.id]
                return next
            })
        }
    }

    const payouts = data && data.filter === filter ? data.payouts : null

    return (
        <div className="space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة التحويلات</h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        مراجعة واعتماد ورفض ودفع طلبات سحب أرباح المطاعم
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    disabled={loading}
                    className="btn-secondary px-4 py-2 text-xs font-bold disabled:opacity-50"
                >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
                    تحديث
                </button>
            </div>

            {data && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
                    <div className="card p-5 sm:p-6 border border-[var(--warning)]/20 bg-gradient-to-br from-[var(--warning)]/10 to-transparent">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Clock size={17} className="text-[var(--warning-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                تحويلات بانتظار المراجعة
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--warning-text)]" dir="ltr">
                            {summary.pending_count.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Wallet size={17} className="text-[var(--warning-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                إجمالي المبالغ المعلقة
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--warning-text)]" dir="ltr">
                            {formatDa(summary.total_pending_da)}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Banknote size={17} className="text-[var(--primary)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                {filter === 'all' ? 'إجمالي التحويلات' : 'تحويلات الفلتر الحالي'}
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--text-primary)]" dir="ltr">
                            {payouts ? payouts.length.toLocaleString('ar-DZ') : '—'}
                        </p>
                    </div>
                </div>
            )}

            <div className="flex flex-wrap gap-2" role="group" aria-label="تصفية التحويلات حسب الحالة">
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

            {error && !payouts && (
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

            {error && payouts && (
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

            {!payouts && !error && (
                <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]"
                >
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل طلبات التحويل...</p>
                </div>
            )}

            {payouts && (
                <div className="space-y-4" aria-busy={loading}>
                    {payouts.length === 0 ? (
                        <div className="card p-8 sm:p-10 text-center space-y-4">
                            <p className="text-sm text-[var(--text-secondary)]">
                                لا توجد تحويلات مطابقة للفلتر المحدد.
                            </p>
                            {filter !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => changeFilter('all')}
                                    className="btn-secondary px-5 py-2.5 text-xs font-bold"
                                >
                                    عرض كل التحويلات
                                </button>
                            )}
                        </div>
                    ) : (
                        payouts.map((payout) => {
                            const meta = PAYOUT_STATUS_META[payout.status]
                            const busyStatus = busyById[payout.id]
                            const itemBusy = Boolean(busyStatus)
                            const name =
                                payout.restaurant_name_ar ||
                                payout.restaurant_name ||
                                payout.restaurant_id
                            const altName =
                                payout.restaurant_name_ar &&
                                payout.restaurant_name &&
                                payout.restaurant_name_ar !== payout.restaurant_name
                                    ? payout.restaurant_name
                                    : null
                            const actionable = payout.status === 'pending' || payout.status === 'approved'
                            const notesValue = notes[payout.id] ?? ''

                            return (
                                <article key={payout.id} className="card p-4 sm:p-5 space-y-4 min-w-0">
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h2 className="text-base sm:text-lg font-bold break-words">
                                                {name}
                                            </h2>
                                            {altName && (
                                                <p className="text-xs text-[var(--text-secondary)] break-words mt-0.5">
                                                    {altName}
                                                </p>
                                            )}
                                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                                معرّف الطلب:{' '}
                                                <bdi dir="ltr">{payout.id.slice(0, 8)}</bdi>
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span
                                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${meta.badgeClass}`}
                                            >
                                                {meta.label}
                                            </span>
                                            <span
                                                className="text-lg sm:text-xl font-bold text-[var(--primary)]"
                                                dir="ltr"
                                            >
                                                {formatDa(payout.amount_da)}
                                            </span>
                                        </div>
                                    </div>

                                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-y border-[var(--border-light)] py-3">
                                        <div>
                                            <dt className="font-bold text-[var(--text-muted)]">
                                                تاريخ الطلب
                                            </dt>
                                            <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                                                {formatArabicDate(payout.created_at)}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="font-bold text-[var(--text-muted)]">
                                                تاريخ المعالجة
                                            </dt>
                                            <dd className="mt-1 font-semibold text-[var(--text-primary)]">
                                                {payout.processed_at
                                                    ? formatArabicDate(payout.processed_at)
                                                    : '—'}
                                            </dd>
                                        </div>
                                        {payout.notes && (
                                            <div className="sm:col-span-2">
                                                <dt className="font-bold text-[var(--text-muted)]">
                                                    ملاحظات مسجلة
                                                </dt>
                                                <dd className="mt-1 font-semibold text-[var(--text-secondary)] break-words whitespace-pre-wrap">
                                                    {payout.notes}
                                                </dd>
                                            </div>
                                        )}
                                    </dl>

                                    {actionable && (
                                        <div className="space-y-3">
                                            <div>
                                                <label
                                                    htmlFor={`payout-notes-${payout.id}`}
                                                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                                                >
                                                    ملاحظات الإدارة (اختياري)
                                                </label>
                                                <textarea
                                                    id={`payout-notes-${payout.id}`}
                                                    rows={2}
                                                    value={notesValue}
                                                    onChange={(e) => {
                                                        const value = e.target.value
                                                        setNotes((prev) => ({
                                                            ...prev,
                                                            [payout.id]: value,
                                                        }))
                                                    }}
                                                    disabled={itemBusy}
                                                    placeholder="تُحفظ مع الطلب عند الموافقة أو الدفع أو الرفض..."
                                                    className="w-full !py-2.5 text-sm"
                                                />
                                            </div>
                                            <div
                                                className="flex flex-wrap gap-2"
                                                role="group"
                                                aria-label={`إجراءات التحويل ${name}`}
                                            >
                                                {payout.status === 'pending' && (
                                                    <button
                                                        type="button"
                                                        disabled={itemBusy}
                                                        aria-busy={busyStatus === 'approved'}
                                                        onClick={() => void applyTransition(payout, 'approved')}
                                                        className="btn-primary px-4 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                                                    >
                                                        {busyStatus === 'approved' ? (
                                                            <Loader2 size={14} className="animate-spin" />
                                                        ) : (
                                                            <CheckCircle2 size={14} />
                                                        )}
                                                        موافقة
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={itemBusy}
                                                    aria-busy={busyStatus === 'paid'}
                                                    onClick={() => void applyTransition(payout, 'paid')}
                                                    className="btn-primary px-4 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    {busyStatus === 'paid' ? (
                                                        <Loader2 size={14} className="animate-spin" />
                                                    ) : (
                                                        <Banknote size={14} />
                                                    )}
                                                    تحديد كمدفوع
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={itemBusy}
                                                    aria-busy={busyStatus === 'rejected'}
                                                    onClick={() => void applyTransition(payout, 'rejected')}
                                                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full border border-[var(--error)]/30 bg-[var(--error)]/10 text-[var(--error-text)] text-xs font-bold hover:bg-[var(--error)]/15 disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    {busyStatus === 'rejected' ? (
                                                        <Loader2 size={14} className="animate-spin" />
                                                    ) : (
                                                        <XCircle size={14} />
                                                    )}
                                                    رفض
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </article>
                            )
                        })
                    )}
                </div>
            )}
        </div>
    )
}
