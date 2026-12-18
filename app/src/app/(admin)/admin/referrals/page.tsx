'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Gift,
    Loader2,
    RefreshCw,
    UserCheck,
    UserPlus,
} from 'lucide-react'
import {
    ApiError,
    approveAdminReferral,
    fetchAdminReferrals,
    fetchAdminSettings,
} from '@/lib/api/client'
import { formatArabicDate, REFERRAL_STATUS_META } from '@/lib/format'
import type { PlatformSettings, Referral } from '@/lib/types'

interface ReferralsResponse {
    total_referrals: number
    pending_count: number
    approved_count?: number
    claimed_count: number
    referrals: Referral[]
}

function referralErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.code === 'REFERRAL_ALREADY_PROCESSED') {
            return 'تمت معالجة هذه الإحالة مسبقاً. أُعيد تحميل القائمة لعرض حالتها الحالية.'
        }
        if (err.code === 'VENDOR_REWARD_DISABLED') {
            return 'مكافأة إحالة المطاعم معطّلة: اضبط مدة الإعفاء (شهر واحد على الأقل) من إعدادات المنصة.'
        }
        if (err.code === 'REFERRER_HAS_NO_RESTAURANT') {
            return 'تعذر اعتماد الإحالة: المُحيل لا يملك مطعماً مسجلاً للحصول على فترة الإعفاء.'
        }
        if (err.code === 'INVALID_REWARD_TYPE') {
            return 'نوع مكافأة الإحالة غير مدعوم.'
        }
        return err.message || 'تعذر اعتماد الإحالة'
    }
    return err instanceof Error ? err.message : 'تعذر اعتماد الإحالة'
}

export default function ReferralsPage() {
    const [data, setData] = useState<ReferralsResponse | null>(null)
    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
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
                    fetchAdminSettings().catch(() => null),
                ])
                if (cancelled) return
                setData(referralsRes)
                setSettings(settingsRes)
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'تعذر تحميل الإحالات')
                }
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
        setNotice(null)
        try {
            await approveAdminReferral(id)
            setNotice('تم اعتماد الإحالة وصرف المكافأة بنجاح.')
            setReloadKey((k) => k + 1)
        } catch (err) {
            setActionError(referralErrorMessage(err))
            if (err instanceof ApiError && err.code === 'REFERRAL_ALREADY_PROCESSED') {
                setReloadKey((k) => k + 1)
            }
        } finally {
            setBusyId(null)
        }
    }

    const referrals = data?.referrals ?? []
    const approvedCount = data?.approved_count ?? 0

    return (
        <div className="space-y-6 min-w-0">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold font-drama">نظام الإحالات</h1>
                <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                    تتبع إحالات العملاء والمطاعم ومكافآتها
                </p>
            </div>

            {data && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <UserPlus size={17} className="text-[var(--primary)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">إجمالي الإحالات</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--text-primary)]" dir="ltr">
                            {data.total_referrals.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Clock size={17} className="text-[var(--warning-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">بانتظار الاعتماد</p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--warning-text)]" dir="ltr">
                            {data.pending_count.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <UserCheck size={17} className="text-blue-700 dark:text-blue-300" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">موافق عليها</p>
                        </div>
                        <p className="text-2xl font-bold text-blue-700 dark:text-blue-300" dir="ltr">
                            {approvedCount.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                    <div className="card p-5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Gift size={17} className="text-[var(--success-text)]" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                تم صرف المكافأة
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-[var(--success-text)]" dir="ltr">
                            {data.claimed_count.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                </div>
            )}

            {settings && (
                <div className="space-y-3">
                    <div className="card p-5 sm:p-6 border border-blue-500/20 bg-gradient-to-l from-blue-500/10 to-transparent">
                        <h2 className="text-lg font-bold font-drama mb-4">برنامج الإحالة</h2>
                        <div className="grid gap-4 md:grid-cols-2 text-sm">
                            <div>
                                <h3 className="font-bold text-blue-700 dark:text-blue-300 mb-1">
                                    إحالة مطعم
                                </h3>
                                <p className="text-xs text-[var(--text-secondary)] leading-6">
                                    عند اعتماد الإحالة، يُفعَّل أو يُمدَّد اشتراك PRO لمطعم المُحيل بعمولة 0%
                                    لمدة {settings.vendor_referral_free_months} شهر. يشترط أن يكون للمُحيل
                                    مطعم مسجّل وأن تكون مدة الإعفاء شهراً واحداً على الأقل.
                                </p>
                            </div>
                            <div>
                                <h3 className="font-bold text-blue-700 dark:text-blue-300 mb-1">
                                    إحالة عميل
                                </h3>
                                <p className="text-xs text-[var(--text-secondary)] leading-6">
                                    عند اعتماد الإحالة، تُضاف{' '}
                                    {settings.customer_referral_reward_da.toLocaleString('ar-DZ')} نقطة
                                    ولاء إلى رصيد المُحيل.
                                </p>
                            </div>
                        </div>
                    </div>
                    {settings.vendor_referral_free_months < 1 && (
                        <div
                            role="alert"
                            className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3 text-xs font-semibold text-[var(--warning-text)]"
                        >
                            <AlertTriangle size={15} className="shrink-0" />
                            <span className="min-w-0 break-words">
                                مكافآت إحالة المطاعم معطّلة حالياً لأن مدة الإعفاء أقل من شهر. اضبط
                                الإعدادات لتمكين اعتماد إحالات المطاعم.
                            </span>
                            <Link
                                href="/admin/settings"
                                className="ms-auto font-bold underline underline-offset-4"
                            >
                                إعدادات المنصة
                            </Link>
                        </div>
                    )}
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

            {error && !data && (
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

            {error && data && (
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

            {loading && !data && (
                <div
                    role="status"
                    className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]"
                >
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p className="text-sm font-semibold">جارٍ تحميل الإحالات...</p>
                </div>
            )}

            {data && (
                <div className="card overflow-hidden" aria-busy={loading}>
                    <div className="p-5 border-b border-[var(--border)]">
                        <h2 className="text-lg font-bold font-drama">سجل الإحالات</h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1040px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المُحيل</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المُحال</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">النوع</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المكافأة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">التاريخ</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الحالة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">إجراء</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {referrals.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={7}
                                            className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]"
                                        >
                                            لا توجد إحالات مسجلة
                                        </td>
                                    </tr>
                                )}
                                {referrals.map((ref) => {
                                    const busy = busyId === ref.id
                                    const isVendorReferral = ref.reward_type === 'commission_free_month'
                                    const meta = REFERRAL_STATUS_META[ref.status]
                                    return (
                                        <tr key={ref.id} className="text-sm hover:bg-[var(--background)]/60">
                                            <td className="px-5 py-4">
                                                <p className="font-bold break-words">
                                                    {ref.referrer_name || ref.referrer_id.slice(0, 8)}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                                                    <bdi dir="ltr">{ref.referrer_phone || '—'}</bdi>
                                                </p>
                                            </td>
                                            <td className="px-5 py-4">
                                                <p className="font-medium break-words">
                                                    {ref.referred_name || ref.referred_id.slice(0, 8)}
                                                </p>
                                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                                                    <bdi dir="ltr">{ref.referred_phone || '—'}</bdi>
                                                </p>
                                            </td>
                                            <td className="px-5 py-4">
                                                <span
                                                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                                        isVendorReferral
                                                            ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20'
                                                            : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20'
                                                    }`}
                                                >
                                                    {isVendorReferral ? 'مطعم' : 'عميل'}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-[var(--primary)] font-bold break-words">
                                                {ref.reward_label || '—'}
                                            </td>
                                            <td className="px-5 py-4 text-[var(--text-secondary)] whitespace-nowrap">
                                                {formatArabicDate(ref.created_at)}
                                            </td>
                                            <td className="px-5 py-4">
                                                <div className="flex flex-col items-start gap-1">
                                                    <span
                                                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                                                    >
                                                        {meta.label}
                                                    </span>
                                                    {ref.reward_claimed_at && (
                                                        <span className="text-[10px] text-[var(--text-muted)] whitespace-nowrap">
                                                            صُرفت: {formatArabicDate(ref.reward_claimed_at)}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-5 py-4">
                                                {ref.status === 'pending' ? (
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        aria-busy={busy}
                                                        onClick={() => void approve(ref.id)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                                                        title="يعتمد الإحالة ويطبّق المكافأة فوراً وفق شروطها"
                                                    >
                                                        {busy ? (
                                                            <Loader2 size={13} className="animate-spin" />
                                                        ) : (
                                                            <CheckCircle2 size={13} />
                                                        )}
                                                        اعتماد وصرف المكافأة
                                                    </button>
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
