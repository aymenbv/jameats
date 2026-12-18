'use client'

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    RefreshCw,
    Save,
    Settings,
} from 'lucide-react'
import { ApiError, fetchAdminSettings, updateAdminSettings } from '@/lib/api/client'
import { formatArabicDate } from '@/lib/format'
import type { PlatformSettings } from '@/lib/types'

interface SettingsFormState {
    default_commission_rate: string
    pro_plan_price_da: string
    customer_referral_reward_da: string
    vendor_referral_free_months: string
    maintenance_mode: boolean
    support_phone: string
}

function toForm(settings: PlatformSettings): SettingsFormState {
    return {
        default_commission_rate: String(settings.default_commission_rate),
        pro_plan_price_da: String(settings.pro_plan_price_da),
        customer_referral_reward_da: String(settings.customer_referral_reward_da),
        vendor_referral_free_months: String(settings.vendor_referral_free_months),
        maintenance_mode: settings.maintenance_mode,
        support_phone: settings.support_phone,
    }
}

const DZ_PHONE_ALLOWED = /^[0-9+\- ().]+$/

/** Mirrors the backend normalize_dz_phone rules so invalid numbers fail clearly before the API call. */
function isValidDzPhone(input: string): boolean {
    const trimmed = input.trim()
    if (!trimmed || !DZ_PHONE_ALLOWED.test(trimmed)) return false
    if ((trimmed.match(/\+/g) ?? []).length > 1) return false
    const plusIndex = trimmed.indexOf('+')
    if (plusIndex > 0) return false

    const digits = trimmed.replace(/\D/g, '')
    let national: string
    if (digits.startsWith('00213') && digits.length === 14) {
        national = digits.slice(5)
    } else if (digits.length === 12 && digits.startsWith('213')) {
        national = digits.slice(3)
    } else if (digits.length === 10 && digits.startsWith('0')) {
        national = digits.slice(1)
    } else if (digits.length === 9 && !digits.startsWith('0')) {
        national = digits
    } else {
        return false
    }

    return national.length === 9 && /^[567]/.test(national)
}

function settingsErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.code === 'INVALID_SUPPORT_PHONE') {
            return 'رقم الدعم الفني غير صالح: أدخل رقماً جزائرياً صحيحاً (مثال: +213555123456 أو 0555123456).'
        }
        if (err.code === 'INVALID_COMMISSION_RATE') {
            return 'نسبة العمولة الافتراضية يجب أن تكون بين 0 و 100.'
        }
        if (err.code === 'INVALID_PRO_PRICE') {
            return 'سعر خطة Pro يجب أن يكون رقماً صحيحاً غير سالب.'
        }
        if (err.code === 'INVALID_REFERRAL_REWARD') {
            return 'مكافأة إحالة العميل يجب أن تكون رقماً صحيحاً غير سالب.'
        }
        if (err.code === 'INVALID_FREE_MONTHS') {
            return 'أشهر الإعفاء لإحالة المطاعم يجب أن تكون بين 0 و 24.'
        }
        return err.message || 'تعذر حفظ الإعدادات'
    }
    return err instanceof Error ? err.message : 'تعذر حفظ الإعدادات'
}

export default function AdminSettingsPage() {
    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [form, setForm] = useState<SettingsFormState | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState<string | null>(null)
    const [saved, setSaved] = useState(false)
    const [reloadKey, setReloadKey] = useState(0)

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setLoadError(null)
            try {
                const res = await fetchAdminSettings()
                if (cancelled) return
                setSettings(res)
                setForm(toForm(res))
            } catch (err) {
                if (!cancelled) {
                    setLoadError(
                        err instanceof Error ? err.message : 'تعذر تحميل إعدادات المنصة'
                    )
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

    const updateField = <K extends keyof SettingsFormState>(key: K, value: SettingsFormState[K]) => {
        setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
        setSaved(false)
        setSaveError(null)
    }

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        if (!form) return

        const rate = Number(form.default_commission_rate)
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            setSaveError('نسبة العمولة الافتراضية يجب أن تكون بين 0 و 100')
            return
        }
        const proPrice = Number(form.pro_plan_price_da)
        if (!Number.isInteger(proPrice) || proPrice < 0) {
            setSaveError('سعر خطة Pro يجب أن يكون رقماً صحيحاً غير سالب')
            return
        }
        const referralReward = Number(form.customer_referral_reward_da)
        if (!Number.isInteger(referralReward) || referralReward < 0) {
            setSaveError('مكافأة إحالة العميل يجب أن تكون رقماً صحيحاً غير سالب')
            return
        }
        const freeMonths = Number(form.vendor_referral_free_months)
        if (!Number.isInteger(freeMonths) || freeMonths < 0 || freeMonths > 24) {
            setSaveError('أشهر الإعفاء لإحالة المطاعم يجب أن تكون بين 0 و 24')
            return
        }
        const phone = form.support_phone.trim()
        if (!phone) {
            setSaveError('رقم الدعم الفني مطلوب')
            return
        }
        if (!isValidDzPhone(phone)) {
            setSaveError('أدخل رقم هاتف جزائري صحيحاً (مثال: +213555123456 أو 0555123456)')
            return
        }

        setSaving(true)
        setSaveError(null)
        setSaved(false)
        try {
            const updated = await updateAdminSettings({
                default_commission_rate: rate,
                pro_plan_price_da: proPrice,
                customer_referral_reward_da: referralReward,
                vendor_referral_free_months: freeMonths,
                maintenance_mode: form.maintenance_mode,
                support_phone: phone,
            })
            setSettings(updated)
            setForm(toForm(updated))
            setSaved(true)
        } catch (err) {
            setSaveError(settingsErrorMessage(err))
        } finally {
            setSaving(false)
        }
    }

    if (loading && !form) {
        return (
            <div
                role="status"
                className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]"
            >
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p className="text-sm font-semibold">جارٍ تحميل إعدادات المنصة...</p>
            </div>
        )
    }

    if (loadError && !form) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                <p className="font-bold text-[var(--text-primary)]">{loadError}</p>
                <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="btn-primary px-5 py-2.5 text-xs font-bold"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!form) return null

    return (
        <div className="space-y-6 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama flex items-center gap-2">
                        <Settings size={24} className="text-[var(--primary)] shrink-0" />
                        إعدادات المنصة
                    </h1>
                    <p className="text-xs font-bold text-[var(--text-secondary)] mt-1">
                        التحكم في العمولات، أسعار Pro، مكافآت الإحالات، رقم الدعم، ووضع الصيانة
                    </p>
                </div>
                {settings && (
                    <time
                        dateTime={settings.updated_at}
                        className="text-[11px] text-[var(--text-muted)]"
                    >
                        آخر تحديث: {formatArabicDate(settings.updated_at)}
                    </time>
                )}
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="card p-5 sm:p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                        <label
                            htmlFor="default-commission-rate"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                        >
                            نسبة العمولة الافتراضية (%)
                        </label>
                        <input
                            id="default-commission-rate"
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            value={form.default_commission_rate}
                            onChange={(e) => updateField('default_commission_rate', e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5 mt-1.5">
                            عند حفظ نسبة جديدة، تُحدَّث تلقائياً عمولة جميع المطاعم في الباقة المجانية
                            (free) في نفس العملية؛ مطاعم PRO لا تتأثر.
                        </p>
                    </div>

                    <div>
                        <label
                            htmlFor="pro-plan-price"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                        >
                            سعر خطة Pro الشهري (دج)
                        </label>
                        <input
                            id="pro-plan-price"
                            type="number"
                            min={0}
                            step={1}
                            value={form.pro_plan_price_da}
                            onChange={(e) => updateField('pro_plan_price_da', e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5 mt-1.5">
                            يُستخدم عند إنشاء أو تمديد اشتراكات PRO.
                        </p>
                    </div>

                    <div>
                        <label
                            htmlFor="customer-referral-reward"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                        >
                            نقاط ولاء مكافأة إحالة العميل
                        </label>
                        <input
                            id="customer-referral-reward"
                            type="number"
                            min={0}
                            step={1}
                            value={form.customer_referral_reward_da}
                            onChange={(e) => updateField('customer_referral_reward_da', e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5 mt-1.5">
                            تُضاف هذه النقاط إلى رصيد ولاء المُحيل عند اعتماد إحالة عميل.
                        </p>
                    </div>

                    <div>
                        <label
                            htmlFor="vendor-referral-months"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                        >
                            أشهر الإعفاء لإحالة المطاعم
                        </label>
                        <input
                            id="vendor-referral-months"
                            type="number"
                            min={0}
                            max={24}
                            step={1}
                            value={form.vendor_referral_free_months}
                            onChange={(e) => updateField('vendor_referral_free_months', e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5 mt-1.5">
                            مدة اشتراك PRO المجاني (بعمولة 0%) لمطعم المُحيل عند اعتماد الإحالة. القيمة 0
                            تعطّل اعتماد إحالات المطاعم.
                        </p>
                    </div>

                    <div className="md:col-span-2">
                        <label
                            htmlFor="support-phone"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-2"
                        >
                            رقم الهاتف وواتساب الدعم (الاعتماد والاشتراكات)
                        </label>
                        <input
                            id="support-phone"
                            type="tel"
                            dir="ltr"
                            inputMode="tel"
                            autoComplete="tel"
                            placeholder="+213555123456"
                            value={form.support_phone}
                            onChange={(e) => updateField('support_phone', e.target.value)}
                            className="w-full !py-2.5 text-sm"
                            required
                        />
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5 mt-1.5">
                            رقم هاتف جزائري صحيح (مثال: +213555123456 أو 0555123456). يظهر
                            لأصحاب المطاعم للتواصل عبر واتساب والاتصال لاعتماد الحسابات وتفعيل باقة Pro.
                        </p>
                    </div>

                    <div className="md:col-span-2">
                        <label className="flex items-start sm:items-center justify-between gap-4 rounded-2xl border border-[var(--border)] px-4 py-3 cursor-pointer">
                            <div className="min-w-0">
                                <p className="text-sm font-bold">وضع الصيانة</p>
                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-5">
                                    عند التفعيل تُعلن المنصة حالة الصيانة وفق ما يقرأه التطبيق من
                                    الإعدادات العامة.
                                </p>
                            </div>
                            <input
                                type="checkbox"
                                checked={form.maintenance_mode}
                                onChange={(e) => updateField('maintenance_mode', e.target.checked)}
                                className="h-5 w-5 shrink-0 mt-0.5 sm:mt-0 accent-[var(--primary)]"
                                aria-label="وضع الصيانة"
                            />
                        </label>
                    </div>
                </div>

                {saveError && (
                    <div
                        role="alert"
                        className="flex items-start gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                    >
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        <span className="min-w-0 break-words">{saveError}</span>
                    </div>
                )}

                {saved && (
                    <div
                        role="status"
                        className="flex items-start gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success-text)]"
                    >
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                        <span className="min-w-0 break-words">تم حفظ الإعدادات بنجاح</span>
                    </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-[var(--border-light)]">
                    <button
                        type="button"
                        disabled={saving || !settings}
                        onClick={() => {
                            if (!settings) return
                            setForm(toForm(settings))
                            setSaveError(null)
                            setSaved(false)
                        }}
                        className="btn-secondary w-full sm:w-auto px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                    >
                        إعادة تعيين
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="btn-primary w-full sm:w-auto px-5 py-2.5 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        حفظ الإعدادات
                    </button>
                </div>
            </form>
        </div>
    )
}
