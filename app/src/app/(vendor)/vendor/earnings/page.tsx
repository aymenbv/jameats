'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Crown,
    Landmark,
    Loader2,
    Percent,
    RefreshCw,
    Wallet,
} from 'lucide-react'
import {
    fetchVendorEarnings,
    requestVendorPayout,
    subscribeVendorPro,
} from '@/lib/api/client'
import type { PayoutRequest, SubscriptionTier } from '@/lib/types'

type EarningsPeriod = 'week' | 'month' | 'year'

interface EarningsTransaction {
    id: string
    order_number: number
    amount_da: number
    commission_da: number
    created_at: string
}

interface VendorEarningsResponse {
    period: string
    gross_revenue_da: number
    commission_due_da: number
    net_balance_da: number
    subscription_tier: SubscriptionTier
    commission_rate: number
    transactions: EarningsTransaction[]
    payouts: PayoutRequest[]
}

const PERIOD_OPTIONS = [
    { value: 'week', label: 'أسبوع' },
    { value: 'month', label: 'شهر' },
    { value: 'year', label: 'سنة' },
] as const

const PAYOUT_STATUS_LABELS: Record<PayoutRequest['status'], string> = {
    pending: 'قيد المراجعة',
    approved: 'موافق عليه',
    paid: 'مدفوع',
    rejected: 'مرفوض',
}

const PAYOUT_STATUS_STYLES: Record<PayoutRequest['status'], string> = {
    pending: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    approved: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    paid: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
    rejected: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
}

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

function formatDate(iso: string): string {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return date.toLocaleDateString('ar-DZ', { year: 'numeric', month: 'short', day: 'numeric' })
}

export default function EarningsPage() {
    const [period, setPeriod] = useState<EarningsPeriod>('month')
    const [data, setData] = useState<VendorEarningsResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    const [payoutAmount, setPayoutAmount] = useState('')
    const [payoutNotes, setPayoutNotes] = useState('')
    const [payoutBusy, setPayoutBusy] = useState(false)
    const [subscribeBusy, setSubscribeBusy] = useState(false)

    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        fetchVendorEarnings(period)
            .then((res) => {
                if (cancelled) return
                setData(res)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل الأرباح')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [period, reloadKey])

    const selectPeriod = (next: EarningsPeriod) => {
        if (next === period) return
        setLoading(true)
        setError(null)
        setData(null)
        setActionError(null)
        setNotice(null)
        setPeriod(next)
    }

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    const handleRequestPayout = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        const amount = Number(payoutAmount)
        if (!Number.isInteger(amount) || amount <= 0) {
            setActionError('أدخل مبلغاً صحيحاً أكبر من صفر')
            return
        }
        setPayoutBusy(true)
        setActionError(null)
        setNotice(null)
        try {
            await requestVendorPayout(amount, payoutNotes.trim() || undefined)
            setPayoutAmount('')
            setPayoutNotes('')
            setNotice('تم إرسال طلب السحب بنجاح وسيتم مراجعته من الإدارة')
            setReloadKey((key) => key + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر إرسال طلب السحب')
        } finally {
            setPayoutBusy(false)
        }
    }

    const handleSubscribePro = async () => {
        setSubscribeBusy(true)
        setActionError(null)
        setNotice(null)
        try {
            const { subscription } = await subscribeVendorPro()
            setNotice(`تم تفعيل JamEats Pro بنجاح حتى ${formatDate(subscription.ends_at)}`)
            setReloadKey((key) => key + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تفعيل الاشتراك')
        } finally {
            setSubscribeBusy(false)
        }
    }

    if (loading && !data) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل الأرباح...</p>
            </div>
        )
    }

    if (error && !data) {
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

    if (!data) return null

    const isPro = data.subscription_tier === 'pro'

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">الأرباح والعمولات</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        ملخص الأداء المالي للمنشأة
                    </p>
                </div>
                <button
                    type="button"
                    onClick={retry}
                    disabled={loading}
                    aria-label="تحديث الأرباح"
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                >
                    <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                </button>
            </header>

            <div role="group" aria-label="الفترة الزمنية" className="flex bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full w-fit">
                {PERIOD_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => selectPeriod(option.value)}
                        aria-pressed={period === option.value}
                        className={`px-5 py-2 rounded-full text-xs font-bold transition-colors ${
                            period === option.value
                                ? 'bg-[var(--primary)] text-white'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        {option.label}
                    </button>
                ))}
            </div>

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

            {error && (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {error}
                    <button type="button" onClick={retry} className="mr-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="card p-6 bg-gradient-to-br from-[var(--primary)] to-[var(--primary-dark)] text-white border-none">
                    <div className="flex items-center gap-2 mb-3">
                        <Wallet size={18} />
                        <span className="text-xs font-bold opacity-90">إجمالي الإيرادات</span>
                    </div>
                    <p className="text-3xl font-drama font-bold" dir="ltr">{formatDa(data.gross_revenue_da)}</p>
                </div>

                <div className="card p-6">
                    <div className="flex items-center gap-2 mb-3">
                        <Percent size={18} className="text-[var(--warning)]" />
                        <span className="text-xs font-bold text-[var(--text-secondary)]">العمولة المستحقة</span>
                    </div>
                    <p className="text-3xl font-drama font-bold text-[var(--warning)]" dir="ltr">{formatDa(data.commission_due_da)}</p>
                </div>

                <div className="card p-6">
                    <div className="flex items-center gap-2 mb-3">
                        <Landmark size={18} className="text-[var(--success)]" />
                        <span className="text-xs font-bold text-[var(--text-secondary)]">صافي الرصيد</span>
                    </div>
                    <p className="text-3xl font-drama font-bold text-[var(--success)]" dir="ltr">{formatDa(data.net_balance_da)}</p>
                </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="card p-5">
                    <h2 className="font-bold mb-3">تفاصيل الخطة</h2>
                    <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-[var(--text-secondary)]">الاشتراك الحالي</span>
                        <span className={`px-3 py-1 rounded-full text-xs font-bold border ${isPro ? 'bg-[var(--primary-soft)] text-[var(--primary)] border-[var(--primary)]/20' : 'bg-[var(--background)] text-[var(--text-secondary)] border-[var(--border)]'}`}>
                            {isPro ? 'JamEats Pro' : 'مجاني'}
                        </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm mt-3">
                        <span className="text-[var(--text-secondary)]">نسبة العمولة</span>
                        <span className="font-bold" dir="ltr">{data.commission_rate}%</span>
                    </div>
                </div>

                {isPro ? (
                    <div className="card p-5 border border-[var(--primary)]/30 bg-[var(--primary-soft)]">
                        <div className="flex items-center gap-2 mb-2 text-[var(--primary)]">
                            <Crown size={19} />
                            <h2 className="font-bold">JamEats Pro مفعّل</h2>
                        </div>
                        <p className="text-sm text-[var(--text-secondary)]">
                            أنت مشترك في خطة Pro بعمولة 0% على الطلبات.
                        </p>
                    </div>
                ) : (
                    <div className="card p-5 bg-gradient-to-r from-[var(--primary)] to-[var(--primary-dark)] text-white border-none">
                        <div className="flex items-center gap-2 mb-2">
                            <Crown size={19} />
                            <h2 className="font-bold">JamEats Pro</h2>
                        </div>
                        <p className="text-sm opacity-90 mb-4">اشترك الآن واحصل على عمولة 0% على جميع الطلبات.</p>
                        <button
                            type="button"
                            onClick={() => void handleSubscribePro()}
                            disabled={subscribeBusy}
                            className="bg-white text-[var(--primary-dark)] px-5 py-2.5 rounded-full font-bold text-xs disabled:opacity-50"
                        >
                            {subscribeBusy ? 'جارٍ تفعيل الاشتراك...' : 'اشترك بـ 5000 دج/شهر'}
                        </button>
                    </div>
                )}
            </section>

            <section className="card p-5">
                <div className="flex items-center justify-between gap-3 mb-4">
                    <div>
                        <h2 className="font-bold">طلب سحب الأرباح</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                            رصيد الفترة الحالية: {formatDa(data.net_balance_da)}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setPayoutAmount(String(Math.max(data.net_balance_da, 0)))}
                        disabled={data.net_balance_da <= 0}
                        className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        استخدام الرصيد المتاح
                    </button>
                </div>

                <form onSubmit={(event) => void handleRequestPayout(event)} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                        <label htmlFor="payout-amount" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            المبلغ (دج) <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="payout-amount"
                            name="amount_da"
                            type="number"
                            min={1}
                            step={1}
                            required
                            value={payoutAmount}
                            onChange={(event) => setPayoutAmount(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <div>
                        <label htmlFor="payout-notes" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            ملاحظات
                        </label>
                        <input
                            id="payout-notes"
                            name="notes"
                            type="text"
                            value={payoutNotes}
                            onChange={(event) => setPayoutNotes(event.target.value)}
                            className="w-full"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={payoutBusy}
                        className="px-5 py-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                    >
                        {payoutBusy ? 'جارٍ الإرسال...' : 'طلب سحب'}
                    </button>
                </form>
            </section>

            <section className="card p-5">
                <h2 className="font-bold mb-4">سجل المعاملات</h2>
                {data.transactions.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                        لا توجد معاملات مسلّمة في هذه الفترة.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {data.transactions.map((transaction) => (
                            <div
                                key={transaction.id}
                                className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--background)] border border-[var(--border)]"
                            >
                                <div>
                                    <p className="font-bold text-sm">طلب #{transaction.order_number}</p>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                        {formatDate(transaction.created_at)}
                                    </p>
                                </div>
                                <div className="text-left">
                                    <p className="font-bold" dir="ltr">{formatDa(transaction.amount_da)}</p>
                                    <p className="text-xs text-[var(--error)]" dir="ltr">
                                        -{formatDa(transaction.commission_da)} عمولة
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section className="card p-5">
                <h2 className="font-bold mb-4">طلبات السحب</h2>
                {data.payouts.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                        لا توجد طلبات سحب مسجلة.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {data.payouts.map((payout) => (
                            <div
                                key={payout.id}
                                className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--background)] border border-[var(--border)]"
                            >
                                <div>
                                    <p className="font-bold text-sm" dir="ltr">{formatDa(payout.amount_da)}</p>
                                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                        {formatDate(payout.created_at)}
                                        {payout.notes ? ` · ${payout.notes}` : ''}
                                    </p>
                                </div>
                                <span className={`px-3 py-1 rounded-full text-[11px] font-bold border ${PAYOUT_STATUS_STYLES[payout.status]}`}>
                                    {PAYOUT_STATUS_LABELS[payout.status]}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    )
}
