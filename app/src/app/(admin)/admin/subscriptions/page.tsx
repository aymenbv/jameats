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
    createAdminSubscription,
    fetchAdminSettings,
    fetchAdminSubscriptions,
    fetchAdminVendors,
} from '@/lib/api/client'
import type { PlatformSettings, Restaurant, Subscription } from '@/lib/types'

interface SubscriptionsResponse {
    active_pro_count: number
    total_pro_revenue_da: number
    subscriptions: Subscription[]
}

type Tier = 'free' | 'pro'

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

function formatDate(iso?: string): string {
    if (!iso) return '—'
    return iso.slice(0, 10)
}

const STATUS_BADGE: Record<Subscription['status'], string> = {
    active: 'bg-[var(--success)]/10 text-[var(--success)]',
    expired: 'bg-[var(--warning)]/10 text-[var(--warning)]',
    cancelled: 'bg-[var(--error)]/10 text-[var(--error)]',
}

const STATUS_LABEL: Record<Subscription['status'], string> = {
    active: 'نشط',
    expired: 'منتهي',
    cancelled: 'ملغى',
}

export default function SubscriptionsPage() {
    const [data, setData] = useState<SubscriptionsResponse | null>(null)
    const [vendors, setVendors] = useState<Restaurant[]>([])
    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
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
                if (!cancelled) setError(err instanceof Error ? err.message : 'تعذر تحميل الاشتراكات')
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
        setRestaurantId((current) => current || vendors[0]?.id || '')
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
        try {
            await createAdminSubscription({
                restaurant_id: restaurantId,
                tier,
                months: parsedMonths,
            })
            setModalOpen(false)
            setReloadKey((k) => k + 1)
        } catch (err) {
            setModalError(err instanceof Error ? err.message : 'تعذر إنشاء الاشتراك')
        } finally {
            setSubmitting(false)
        }
    }

    const subscriptions = data?.subscriptions ?? []

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة الاشتراكات</h1>
                    <p className="text-xs font-bold text-[var(--text-muted)] mt-1">JamEats Pro — عمولة 0% على الطلبات</p>
                </div>
                <button
                    type="button"
                    onClick={openModal}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold"
                >
                    <Plus size={15} />
                    إضافة اشتراك يدوي
                </button>
            </div>

            {data && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="card p-6 border border-purple-500/20 bg-gradient-to-br from-purple-500/10 to-pink-500/5">
                        <div className="flex items-center gap-3 mb-2">
                            <Crown size={18} className="text-purple-500" />
                            <p className="text-xs font-bold text-[var(--text-secondary)]">مشتركو PRO النشطون</p>
                        </div>
                        <p className="text-2xl font-bold text-purple-500" dir="ltr">
                            {data.active_pro_count.toLocaleString()}
                        </p>
                    </div>
                    <div className="card p-6">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">إجمالي إيرادات PRO</p>
                        <p className="text-2xl font-bold text-[var(--success)] mt-2" dir="ltr">
                            {formatDa(data.total_pro_revenue_da)}
                        </p>
                    </div>
                    <div className="card p-6">
                        <p className="text-xs font-bold text-[var(--text-secondary)]">إجمالي الاشتراكات المسجلة</p>
                        <p className="text-2xl font-bold mt-2" dir="ltr">
                            {subscriptions.length.toLocaleString()}
                        </p>
                    </div>
                </div>
            )}

            {settings && (
                <div className="card p-6 bg-gradient-to-l from-purple-600/10 to-pink-600/5 border border-purple-500/20 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-bold font-drama">JamEats Pro</h2>
                        <ul className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
                            <li className="flex items-center gap-2">
                                <CheckCircle2 size={14} className="text-purple-500" />
                                عمولة 0% على جميع الطلبات
                            </li>
                            <li className="flex items-center gap-2">
                                <CheckCircle2 size={14} className="text-purple-500" />
                                أولوية في نتائج البحث وشارة PRO مميزة
                            </li>
                        </ul>
                    </div>
                    <div className="text-left">
                        <p className="text-2xl font-bold" dir="ltr">{formatDa(settings.pro_plan_price_da)}</p>
                        <p className="text-xs text-[var(--text-muted)] mt-1">شهرياً</p>
                    </div>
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
                    <p className="text-sm font-semibold">جارٍ تحميل الاشتراكات...</p>
                </div>
            )}

            {data && (
                <div className="card overflow-hidden">
                    <div className="p-5 border-b border-[var(--border)]">
                        <h2 className="text-lg font-bold font-drama">سجل الاشتراكات</h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[820px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] uppercase font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-right px-5 py-3.5">المطعم</th>
                                    <th className="text-right px-5 py-3.5">الخطة</th>
                                    <th className="text-right px-5 py-3.5">المبلغ</th>
                                    <th className="text-right px-5 py-3.5">تاريخ البدء</th>
                                    <th className="text-right px-5 py-3.5">تاريخ الانتهاء</th>
                                    <th className="text-right px-5 py-3.5">الحالة</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                                {subscriptions.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
                                            لا توجد اشتراكات مسجلة
                                        </td>
                                    </tr>
                                )}
                                {subscriptions.map((sub) => (
                                    <tr key={sub.id} className="text-sm hover:bg-[var(--background)]/60">
                                        <td className="px-5 py-4 font-bold">{sub.restaurant_name || sub.restaurant_id}</td>
                                        <td className="px-5 py-4">
                                            {sub.tier === 'pro' ? (
                                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-500">PRO</span>
                                            ) : (
                                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[var(--border)] text-[var(--text-secondary)]">مجاني</span>
                                            )}
                                        </td>
                                        <td className="px-5 py-4 font-bold" dir="ltr">
                                            {sub.price_da > 0 ? formatDa(sub.price_da) : '—'}
                                        </td>
                                        <td className="px-5 py-4 text-[var(--text-secondary)]" dir="ltr">{formatDate(sub.starts_at)}</td>
                                        <td className="px-5 py-4 text-[var(--text-secondary)]" dir="ltr">{formatDate(sub.ends_at)}</td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${STATUS_BADGE[sub.status]}`}>
                                                {STATUS_LABEL[sub.status]}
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
                        className="card w-full max-w-md p-6"
                        onClick={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label="إضافة اشتراك يدوي"
                    >
                        <div className="flex items-start justify-between mb-4">
                            <h2 className="text-lg font-bold font-drama">إضافة اشتراك يدوي</h2>
                            <button
                                type="button"
                                onClick={closeModal}
                                className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)]"
                                aria-label="إغلاق"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label htmlFor="sub-restaurant" className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                                    المطعم
                                </label>
                                <select
                                    id="sub-restaurant"
                                    value={restaurantId}
                                    onChange={(e) => setRestaurantId(e.target.value)}
                                    className="w-full !py-2.5 text-sm"
                                    required
                                >
                                    <option value="" disabled>اختر مطعماً...</option>
                                    {vendors.map((vendor) => (
                                        <option key={vendor.id} value={vendor.id}>
                                            {vendor.name} — {vendor.subscription_tier === 'pro' ? 'Pro' : 'مجاني'}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="sub-tier" className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                                    الخطة
                                </label>
                                <select
                                    id="sub-tier"
                                    value={tier}
                                    onChange={(e) => setTier(e.target.value as Tier)}
                                    className="w-full !py-2.5 text-sm"
                                >
                                    <option value="pro">Pro (عمولة 0%)</option>
                                    <option value="free">مجاني</option>
                                </select>
                            </div>
                            <div>
                                <label htmlFor="sub-months" className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                                    عدد الأشهر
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
                                    required
                                />
                            </div>
                            {settings && tier === 'pro' && (
                                <p className="text-[11px] text-[var(--text-muted)]">
                                    سيُسجَّل الاشتراك بسعر الخطة الحالي: {formatDa(settings.pro_plan_price_da)} شهرياً.
                                </p>
                            )}
                        </div>

                        {modalError && (
                            <p className="text-xs font-semibold text-[var(--error)] mt-3">{modalError}</p>
                        )}

                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={closeModal}
                                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)]"
                            >
                                إلغاء
                            </button>
                            <button
                                type="submit"
                                disabled={submitting}
                                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                            >
                                {submitting && <Loader2 size={13} className="animate-spin" />}
                                حفظ الاشتراك
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    )
}
