'use client'

import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Gift,
    Loader2,
    RefreshCw,
    UserPlus,
} from 'lucide-react'
import {
    approveAdminReferral,
    fetchAdminReferrals,
    fetchAdminSettings,
} from '@/lib/api/client'
import type { PlatformSettings, Referral } from '@/lib/types'

interface ReferralsResponse {
    total_referrals: number
    pending_count: number
    claimed_count: number
    referrals: Referral[]
}

function formatDate(iso?: string): string {
    if (!iso) return '—'
    return iso.slice(0, 10)
}

const STATUS_BADGE: Record<Referral['status'], string> = {
    pending: 'bg-[var(--warning)]/10 text-[var(--warning)]',
    approved: 'bg-blue-500/10 text-blue-500',
    claimed: 'bg-[var(--success)]/10 text-[var(--success)]',
}

const STATUS_LABEL: Record<Referral['status'], string> = {
    pending: 'معلقة',
    approved: 'موافق عليها',
    claimed: 'تم الاستلام',
}

export default function ReferralsPage() {
    const [data, setData] = useState<ReferralsResponse | null>(null)
    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const [referralsRes, settingsRes] = await Promise.all([
                    fetchAdminReferrals(),
                    fetchAdminSettings(),
                ])
                if (cancelled) return
                setData(referralsRes)
                setSettings(settingsRes)
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : 'تعذر تحميل الإحالات')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    const approve = async (id: string) => {
        setBusyId(id)
        setActionError(null)
        try {
            await approveAdminReferral(id)
            setReloadKey((k) => k + 1)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تأكيد المكافأة')
        } finally {
            setBusyId(null)
        }
    }

    const referrals = data?.referrals ?? []

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold font-drama">نظام الإحالات</h1>
                <p className="text-xs font-bold text-[var(--text-muted)] mt-1">تتبع إحالات العملاء والمطاعم ومكافآتها</p>
            </div>

            {data && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <UserPlus size={17} className="text-[var(--primary)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">إجمالي الإحالات</p>
                        </div>
                        <p className="text-2xl font-bold" dir="ltr">{data.total_referrals.toLocaleString()}</p>
                    </div>
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Gift size={17} className="text-[var(--warning)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">مكافآت معلقة</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--warning)]" dir="ltr">{data.pending_count.toLocaleString()}</p>
                    </div>
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <CheckCircle2 size={17} className="text-[var(--success)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">مكافآت مستلمة</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--success)]" dir="ltr">{data.claimed_count.toLocaleString()}</p>
                    </div>
                </div>
            )}

            {settings && (
                <div className="card p-6 border border-blue-500/20 bg-gradient-to-l from-blue-500/10 to-transparent">
                    <h3 className="text-base font-bold font-drama mb-4">برنامج الإحالة</h3>
                    <div className="grid md:grid-cols-2 gap-5 text-sm">
                        <div>
                            <h4 className="font-bold text-blue-500 mb-1">إحالة مطعم</h4>
                            <p className="text-xs text-[var(--text-secondary)] leading-6">
                                عند إحالة مطعم جديد، يحصل المحيل على إعفاء من العمولات لمدة{' '}
                                {settings.vendor_referral_free_months} شهر (باقة Pro بعمولة 0%).
                            </p>
                        </div>
                        <div>
                            <h4 className="font-bold text-blue-500 mb-1">إحالة عميل</h4>
                            <p className="text-xs text-[var(--text-secondary)] leading-6">
                                عند تأكيد إحالة عميل جديد، يُضاف للمحيل رصيد ولاء بقيمة{' '}
                                {settings.customer_referral_reward_da.toLocaleString()} دج.
                            </p>
                        </div>
                    </div>
                </div>
            )}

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
                    <p className="text-sm font-semibold">جارٍ تحميل الإحالات...</p>
                </div>
            )}

            {data && (
                <div className="card overflow-hidden">
                    <div className="p-5 border-b border-[var(--border)]">
                        <h2 className="text-lg font-bold font-drama">سجل الإحالات</h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[900px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] uppercase font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-right px-5 py-3.5">المُحيل</th>
                                    <th className="text-right px-5 py-3.5">المُحال</th>
                                    <th className="text-right px-5 py-3.5">النوع</th>
                                    <th className="text-right px-5 py-3.5">المكافأة</th>
                                    <th className="text-right px-5 py-3.5">التاريخ</th>
                                    <th className="text-right px-5 py-3.5">الحالة</th>
                                    <th className="text-right px-5 py-3.5">إجراء</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {referrals.length === 0 && (
                                    <tr>
                                        <td colSpan={7} className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
                                            لا توجد إحالات مسجلة
                                        </td>
                                    </tr>
                                )}
                                {referrals.map((ref) => {
                                    const busy = busyId === ref.id
                                    const isVendorReferral = ref.reward_type === 'commission_free_month'
                                    return (
                                        <tr key={ref.id} className="text-sm hover:bg-[var(--background)]/60">
                                            <td className="px-5 py-4">
                                                <p className="font-bold">{ref.referrer_name || ref.referrer_id.slice(0, 8)}</p>
                                                <p className="text-[11px] text-[var(--text-muted)]" dir="ltr">{ref.referrer_phone || '—'}</p>
                                            </td>
                                            <td className="px-5 py-4 font-medium">
                                                {ref.referred_name || ref.referred_id.slice(0, 8)}
                                            </td>
                                            <td className="px-5 py-4">
                                                <span
                                                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                                        isVendorReferral
                                                            ? 'bg-orange-500/10 text-orange-500'
                                                            : 'bg-blue-500/10 text-blue-500'
                                                    }`}
                                                >
                                                    {isVendorReferral ? 'مطعم' : 'عميل'}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-[var(--primary)] font-bold">{ref.reward_label}</td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)]" dir="ltr">{formatDate(ref.created_at)}</td>
                                            <td className="px-5 py-4">
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${STATUS_BADGE[ref.status]}`}>
                                                    {STATUS_LABEL[ref.status]}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4">
                                                {ref.status === 'pending' && (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => void approve(ref.id)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--success)] text-white text-xs font-bold disabled:opacity-50"
                                                    >
                                                        {busy ? (
                                                            <Loader2 size={13} className="animate-spin" />
                                                        ) : (
                                                            <CheckCircle2 size={13} />
                                                        )}
                                                        تأكيد المكافأة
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
