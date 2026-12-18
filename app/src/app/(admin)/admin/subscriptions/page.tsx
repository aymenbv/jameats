'use client'

import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Crown,
    Loader2,
    Plus,
    RefreshCw,
    X,
} from 'lucide-react'
import {
    ApiError,
    createAdminSubscription,
    fetchAdminSettings,
    fetchAdminSubscriptions,
    fetchAdminVendors,
} from '@/lib/api/client'
import { formatDa, formatShortDate as formatDate, SUBSCRIPTION_STATUS_META } from '@/lib/format'
import type { PlatformSettings, Restaurant, Subscription } from '@/lib/types'

interface SubscriptionsResponse {
    active_pro_count: number
    total_pro_revenue_da: number
    subscriptions: Subscription[]
}

type Tier = 'free' | 'pro'

function subscriptionErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.code === 'INVALID_MONTHS') return 'عدد الأشهر يجب أن يكون بين 1 و 60.'
        if (err.code === 'INVALID_TIER') return 'الخطة المحددة غير صالحة.'
        if (err.code === 'INVALID_PRICE') return 'السعر المحدد غير صالح.'
        if (err.status === 404) return 'المطعم المحدد غير موجود.'
        return err.message || 'تعذر إنشاء الاشتراك'
    }
    return err instanceof Error ? err.message : 'تعذر إنشاء الاشتراك'
}

export default function SubscriptionsPage() {
    const [data, setData] = useState<SubscriptionsResponse | null>(null)
    const [vendors, setVendors] = useState<Restaurant[]>([])
    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    const [modalOpen, setModalOpen] = useState(false)
    const [restaurantId, setRestaurantId] = useState('')
    const [tier, setTier] = useState<Tier>('pro')
    const [months, setMonths] = useState('1')
    const [submitting, setSubmitting] = useState(false)
    const [modalError, setModalError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(null)
            try {
                const [subsRes, vendorsRes, settingsRes] = await Promise.all([
                    fetchAdminSubscriptions(),
                    fetchAdminVendors('all'),
                    fetchAdminSettings(),
                ])
                if (cancelled) return
                setData(subsRes)
                setVendors(vendorsRes.vendors)
                setSettings(settingsRes)
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'تعذر تحميل الاشتراكات')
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

    const openModal = useCallback(() => {
        setRestaurantId((current) =>
            current && vendors.some((vendor) => vendor.id === current) ? current : vendors[0]?.id || ''
        )
        setTier('pro')
        setMonths('1')
        setModalError(null)
        setModalOpen(true)
    }, [vendors])

    const closeModal = () => {
        if (submitting) return
        setModalOpen(false)
    }

    const submitSubscription = async (e: FormEvent) => {
        e.preventDefault()
        const parsedMonths = Number(months)
        if (!restaurantId) {
            setModalError('اختر مطعماً')
            return
        }
        if (!Number.isInteger(parsedMonths) || parsedMonths < 1 || parsedMonths > 60) {
            setModalError('عدد الأشهر يجب أن يكون بين 1 و 60')
            return
        }
        setSubmitting(true)
        setModalError(null)
        setNotice(null)
        try {
            await createAdminSubscription({
                restaurant_id: restaurantId,
                tier,
                months: parsedMonths,
            })
            setModalOpen(false)
            setNotice(
                tier === 'pro'
                    ? 'تم منح أو تمديد اشتراك PRO بنجاح.'
                    : 'تم تبديل المطعم إلى الباقة المجانية بنجاح.'
            )
            setReloadKey((k) => k + 1)
        } catch (err) {
            setModalError(subscriptionErrorMessage(err))
        } finally {
            setSubmitting(false)
        }
    }

    const subscriptions = data?.subscriptions ?? []

    return (
        <div className="space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة الاشتراكات</h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        JamEats Pro — عمولة 0% على الطلبات
                    </p>
                </div>
                <button
                    type="button"
                    onClick={openModal}
                    disabled={loading || vendors.length === 0}
                    className="btn-primary w-full sm:w-auto px-4 py-2.5 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                    title={vendors.length === 0 ? 'لا توجد مطاعم متاحة' : undefined}
                >
                    <Plus size={15} />
                    إضافة اشتراك يدوي
                </button>
            </div>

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

            {data && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
                    <div className="card p-5 sm:p-6 border border-purple-500/20 bg-gradient-to-br from-purple-500/10 to-pink-500/5">
                        <div className="flex items-center gap-2.5 mb-2">
                            <Crown size={18} className="text-purple-700 dark:text-purple-300" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">
                                مشتركو PRO النشطون
                            </p>
                        </div>
                        <p className="text-2xl font-bold text-purple-700 dark:text-purple-300" dir="ltr">
                            {data.active_pro_count.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">
                            إجمالي إيرادات PRO
                        </p>
                        <p className="text-2xl font-bold text-[var(--success-text)] mt-2" dir="ltr">
                            {formatDa(data.total_pro_revenue_da)}
                        </p>
                    </div>
                    <div className="card p-5 sm:p-6">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">
                            إجمالي الاشتراكات المسجلة
                        </p>
                        <p className="text-2xl font-bold text-[var(--text-primary)] mt-2" dir="ltr">
                            {subscriptions.length.toLocaleString('ar-DZ')}
                        </p>
                    </div>
                </div>
            )}

            {settings && (
                <div className="card p-5 sm:p-6 bg-gradient-to-l from-purple-600/10 to-pink-600/5 border border-purple-500/20 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h2 className="text-lg font-bold font-drama">JamEats Pro</h2>
                        <ul className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
                            <li className="flex items-center gap-2">
                                <CheckCircle2 size={14} className="text-[var(--success-text)] shrink-0" />
                                عمولة 0% على جميع الطلبات
                            </li>
                            <li className="flex items-center gap-2">
                                <CheckCircle2 size={14} className="text-[var(--success-text)] shrink-0" />
                                أولوية في نتائج البحث وشارة PRO مميزة
                            </li>
                        </ul>
                    </div>
                    <div className="text-end">
                        <p className="text-2xl font-bold text-[var(--text-primary)]" dir="ltr">
                            {formatDa(settings.pro_plan_price_da)}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] mt-1">شهرياً</p>
                    </div>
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
                    <p className="text-sm font-semibold">جارٍ تحميل الاشتراكات...</p>
                </div>
            )}

            {data && (
                <div className="card overflow-hidden" aria-busy={loading}>
                    <div className="p-5 border-b border-[var(--border)]">
                        <h2 className="text-lg font-bold font-drama">سجل الاشتراكات</h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[820px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المطعم</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الخطة</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">المبلغ</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">تاريخ البدء</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">تاريخ الانتهاء</th>
                                    <th className="text-start px-5 py-3.5 whitespace-nowrap">الحالة</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {subscriptions.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={6}
                                            className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]"
                                        >
                                            لا توجد اشتراكات مسجلة
                                        </td>
                                    </tr>
                                )}
                                {subscriptions.map((sub) => (
                                    <tr key={sub.id} className="text-sm hover:bg-[var(--background)]/60">
                                        <td className="px-5 py-4 font-bold break-words">
                                            {sub.restaurant_name || sub.restaurant_id}
                                        </td>
                                        <td className="px-5 py-4">
                                            {sub.tier === 'pro' ? (
                                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20">
                                                    PRO
                                                </span>
                                            ) : (
                                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]">
                                                    مجاني
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-5 py-4 font-bold">
                                            <bdi dir="ltr">{sub.price_da > 0 ? formatDa(sub.price_da) : '—'}</bdi>
                                        </td>
                                        <td className="px-5 py-4 text-[var(--text-secondary)]">
                                            <bdi dir="ltr">{formatDate(sub.starts_at)}</bdi>
                                        </td>
                                        <td className="px-5 py-4 text-[var(--text-secondary)]">
                                            <bdi dir="ltr">{formatDate(sub.ends_at)}</bdi>
                                        </td>
                                        <td className="px-5 py-4">
                                            <span
                                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${SUBSCRIPTION_STATUS_META[sub.status].badgeClass}`}
                                            >
                                                {SUBSCRIPTION_STATUS_META[sub.status].label}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {modalOpen && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                    onClick={closeModal}
                >
                    <form
                        onSubmit={(e) => void submitSubscription(e)}
                        className="card w-full max-w-md max-h-[90vh] overflow-y-auto p-5 sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="subscription-modal-title"
                    >
                        <div className="flex items-start justify-between gap-3 mb-4">
                            <div className="min-w-0">
                                <h2 id="subscription-modal-title" className="text-lg font-bold font-drama">
                                    منح أو تمديد PRO / التبديل إلى مجاني
                                </h2>
                                <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                                    تحديث يدوي لاشتراك مطعم
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeModal}
                                disabled={submitting}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] shrink-0 disabled:opacity-50"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label
                                    htmlFor="sub-restaurant"
                                    className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                                >
                                    المطعم
                                </label>
                                <select
                                    id="sub-restaurant"
                                    value={restaurantId}
                                    onChange={(e) => setRestaurantId(e.target.value)}
                                    className="w-full !py-2.5 text-sm"
                                    required
                                    disabled={submitting || vendors.length === 0}
                                >
                                    <option value="" disabled>
                                        اختر مطعماً...
                                    </option>
                                    {vendors.map((vendor) => (
                                        <option key={vendor.id} value={vendor.id}>
                                            {vendor.name_ar || vendor.name} —{' '}
                                            {vendor.subscription_tier === 'pro' ? 'Pro' : 'مجاني'}
                                        </option>
                                    ))}
                                </select>
                                {vendors.length === 0 && (
                                    <p className="text-[11px] font-semibold text-[var(--error-text)] mt-1.5">
                                        لا توجد مطاعم متاحة لإضافة اشتراك لها.
                                    </p>
                                )}
                            </div>
                            <div>
                                <label
                                    htmlFor="sub-tier"
                                    className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                                >
                                    الخطة
                                </label>
                                <select
                                    id="sub-tier"
                                    value={tier}
                                    onChange={(e) => setTier(e.target.value as Tier)}
                                    className="w-full !py-2.5 text-sm"
                                    disabled={submitting}
                                >
                                    <option value="pro">PRO (عمولة 0%)</option>
                                    <option value="free">مجاني (العمولة الافتراضية)</option>
                                </select>
                            </div>
                            <div>
                                <label
                                    htmlFor="sub-months"
                                    className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                                >
                                    مدة الاشتراك (أشهر)
                                </label>
                                <input
                                    id="sub-months"
                                    type="number"
                                    min={1}
                                    max={60}
                                    step={1}
                                    value={months}
                                    onChange={(e) => setMonths(e.target.value)}
                                    className="w-full !py-2.5 text-sm"
                                    disabled={submitting}
                                    required
                                />
                            </div>
                            {tier === 'pro' ? (
                                <p className="text-[11px] text-[var(--text-muted)] leading-5">
                                    {settings
                                        ? `سيُسجَّل أو يُمدَّد اشتراك PRO بسعر الخطة الحالي ${formatDa(settings.pro_plan_price_da)} شهرياً. إذا كان للمطعم اشتراك PRO نشط فسيُمدَّد من تاريخ انتهائه.`
                                        : 'سيُسجَّل أو يُمدَّد اشتراك PRO للمدة المحددة.'}
                                </p>
                            ) : (
                                <p className="text-[11px] text-[var(--text-muted)] leading-5">
                                    سيتم إنهاء أي اشتراك نشط للمطعم والتبديل إلى الباقة المجانية مع تطبيق نسبة العمولة الافتراضية.
                                </p>
                            )}
                        </div>

                        {modalError && (
                            <div
                                role="alert"
                                className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-3 py-2 text-xs font-semibold text-[var(--error-text)]"
                            >
                                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                                <span className="min-w-0 break-words">{modalError}</span>
                            </div>
                        )}

                        <div className="mt-5 flex flex-wrap justify-end gap-2">
                            <button
                                type="button"
                                onClick={closeModal}
                                disabled={submitting}
                                className="btn-secondary w-full sm:w-auto px-4 py-2 text-xs font-bold disabled:opacity-50"
                            >
                                إلغاء
                            </button>
                            <button
                                type="submit"
                                disabled={submitting || vendors.length === 0}
                                className="btn-primary w-full sm:w-auto px-5 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {submitting && <Loader2 size={13} className="animate-spin" />}
                                {tier === 'pro' ? 'تأكيد اشتراك PRO' : 'تبديل إلى مجاني'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}
