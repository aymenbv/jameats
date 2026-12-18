'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import gsap from 'gsap'
import {
    History,
    LogOut,
    Moon,
    Sun,
    Pencil,
    Check,
    CheckCircle2,
    X,
    Store,
    Shield,
    Loader2,
    AlertCircle,
    Copy,
    ChevronLeft,
    Gift,
    Link2,
    Users,
} from 'lucide-react'
import {
    ApiError,
    applyReferralCode,
    fetchMe,
    fetchMyReferrals,
    setStoredToken,
    updateProfile,
    type MyReferralsResponse,
} from '@/lib/api/client'
import { formatArabicDate, REFERRAL_STATUS_META } from '@/lib/format'
import { useThemeStore, useUserStore } from '@/lib/stores'
import { WhatsAppPhoneVerify } from '@/components/WhatsAppPhoneVerify'

const DEFAULT_AVATAR = '/icons/icon-192x192.png'
const PENDING_REFERRAL_STORAGE_KEY = 'jameats_pending_referral_code'

function readPendingReferralCode(): string {
    if (typeof window === 'undefined') return ''
    try {
        const raw = window.localStorage.getItem(PENDING_REFERRAL_STORAGE_KEY)
        if (!raw) return ''
        const cleaned = raw.trim().toUpperCase()
        return /^[A-Z0-9_-]{3,32}$/.test(cleaned) ? cleaned : ''
    } catch {
        return ''
    }
}

function clearPendingReferralCode(): void {
    if (typeof window === 'undefined') return
    try {
        window.localStorage.removeItem(PENDING_REFERRAL_STORAGE_KEY)
    } catch {
        // Ignore storage errors
    }
}

function referralApplyErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        switch (err.code) {
            case 'PHONE_REQUIRED':
                return 'يجب توثيق رقم هاتفك عبر واتساب أعلاه قبل تطبيق رمز الإحالة.'
            case 'ALREADY_REFERRED':
                return 'تم تطبيق رمز إحالة على حسابك مسبقاً.'
            case 'SELF_REFERRAL_NOT_ALLOWED':
                return 'لا يمكنك استخدام رمز الإحالة الخاص بك.'
            case 'CIRCULAR_REFERRAL_NOT_ALLOWED':
                return 'لا يمكن تطبيق إحالة متبادلة مع نفس الحساب.'
            case 'INVALID_REFERRAL_CODE':
                return 'صيغة رمز الإحالة غير صالحة (أحرف إنجليزية وأرقام فقط).'
            case 'NOT_FOUND':
                return 'رمز الإحالة غير صحيح أو غير موجود.'
            default:
                return err.message || 'تعذر تطبيق رمز الإحالة. حاول مجدداً.'
        }
    }
    return err instanceof Error ? err.message : 'تعذر تطبيق رمز الإحالة. حاول مجدداً.'
}

async function copyTextToClipboard(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text)
            return true
        }
    } catch {
        // Fall back to execCommand below
    }
    try {
        const el = document.createElement('textarea')
        el.value = text
        el.setAttribute('readonly', '')
        el.style.position = 'fixed'
        el.style.top = '0'
        el.style.opacity = '0'
        el.style.pointerEvents = 'none'
        document.body.appendChild(el)
        el.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(el)
        return ok
    } catch {
        return false
    }
}

export default function ProfilePage() {
    const router = useRouter()
    const user = useUserStore((state) => state.user)
    const isAuthenticated = useUserStore((state) => state.isAuthenticated)
    const setUser = useUserStore((state) => state.setUser)
    const logout = useUserStore((state) => state.logout)
    const { theme, toggleTheme } = useThemeStore()
    const containerRef = useRef<HTMLDivElement>(null)
    const copyTimerRef = useRef<number | undefined>(undefined)
    const copyLinkTimerRef = useRef<number | undefined>(undefined)

    const [hydrated, setHydrated] = useState(false)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadToken, setReloadToken] = useState(0)

    const [isEditing, setIsEditing] = useState(false)
    const [nameInput, setNameInput] = useState('')
    const [isSaving, setIsSaving] = useState(false)
    const [saveError, setSaveError] = useState<string | null>(null)
    const [saveSuccess, setSaveSuccess] = useState<string | null>(null)

    const [prefsOrderUpdates, setPrefsOrderUpdates] = useState(true)
    const [prefsPromotions, setPrefsPromotions] = useState(false)
    const [isSavingPrefs, setIsSavingPrefs] = useState(false)
    const [prefsError, setPrefsError] = useState<string | null>(null)
    const [prefsSuccess, setPrefsSuccess] = useState<string | null>(null)

    const [copied, setCopied] = useState(false)
    const [copiedLink, setCopiedLink] = useState(false)
    const [copyError, setCopyError] = useState<string | null>(null)

    const [referralsData, setReferralsData] = useState<MyReferralsResponse | null>(null)
    const [referralInput, setReferralInput] = useState('')
    const [applyingReferral, setApplyingReferral] = useState(false)
    const [referralError, setReferralError] = useState<string | null>(null)
    const [referralSuccess, setReferralSuccess] = useState<string | null>(null)

    useEffect(() => {
        let active = true
        const maybeFinish = () => {
            if (!active) return
            if (useUserStore.persist.hasHydrated()) {
                setHydrated(true)
            }
        }

        maybeFinish()
        const unsubUser = useUserStore.persist.onFinishHydration(maybeFinish)
        if (!useUserStore.persist.hasHydrated()) void useUserStore.persist.rehydrate()
        maybeFinish()

        const fallback = window.setTimeout(() => {
            if (active) setHydrated(true)
        }, 300)

        return () => {
            active = false
            window.clearTimeout(fallback)
            unsubUser()
        }
    }, [])

    useEffect(() => {
        if (!hydrated) return
        if (!isAuthenticated) {
            setIsLoading(false)
            return
        }
        let cancelled = false
        const load = async () => {
            setIsLoading(true)
            try {
                const [meRes, refRes] = await Promise.all([
                    fetchMe(),
                    fetchMyReferrals().catch(() => null),
                ])
                if (cancelled) return
                setUser(meRes.user)
                if (refRes) setReferralsData(refRes)
                if (meRes.user.referred_by) {
                    clearPendingReferralCode()
                } else {
                    const pending = readPendingReferralCode()
                    if (pending && pending !== meRes.user.referral_code?.toUpperCase()) {
                        setReferralInput((current) => current || pending)
                    } else if (pending && pending === meRes.user.referral_code?.toUpperCase()) {
                        clearPendingReferralCode()
                    }
                }
                setError(null)
            } catch (err) {
                if (cancelled) return
                if (err instanceof ApiError && (err.code === 'UNAUTHORIZED' || err.status === 401)) {
                    setStoredToken(null)
                    logout()
                    router.replace('/login?next=/profile')
                    return
                }
                setError(err instanceof ApiError ? err.message : 'تعذر تحميل الملف الشخصي')
            } finally {
                if (!cancelled) setIsLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [hydrated, isAuthenticated, reloadToken, setUser, logout, router])

    useEffect(() => {
        if (!user) return
        setNameInput(user.name ?? '')
        const preferences = user.preferences
        setPrefsOrderUpdates(Boolean(preferences?.order_updates ?? true))
        setPrefsPromotions(Boolean(preferences?.promotions ?? false))
    }, [user])

    const hasUser = Boolean(user)
    useEffect(() => {
        if (!hydrated || !isAuthenticated || !containerRef.current) return
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [hydrated, isAuthenticated, hasUser])

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
            if (copyLinkTimerRef.current) window.clearTimeout(copyLinkTimerRef.current)
        }
    }, [])

    const handleStartEdit = () => {
        setNameInput(user?.name ?? '')
        setSaveError(null)
        setSaveSuccess(null)
        setIsEditing(true)
    }

    const handleSaveName = async () => {
        const trimmed = nameInput.trim()
        if (!trimmed) {
            setSaveError('يرجى إدخال الاسم')
            setSaveSuccess(null)
            return
        }
        if (isSaving) return
        setIsSaving(true)
        setSaveError(null)
        setSaveSuccess(null)
        try {
            // Phone changes require OTP verification; never submit a phone field from this form.
            const res = await updateProfile({ name: trimmed })
            setUser(res.user)
            setIsEditing(false)
            setSaveSuccess('تم تحديث الاسم بنجاح')
        } catch (err) {
            setSaveError(err instanceof ApiError ? err.message : 'تعذر تحديث الملف الشخصي')
        } finally {
            setIsSaving(false)
        }
    }

    const handleSavePreferences = async () => {
        if (isSavingPrefs) return
        setIsSavingPrefs(true)
        setPrefsError(null)
        setPrefsSuccess(null)
        try {
            const existingPrefs = user?.preferences
            const existing =
                existingPrefs && typeof existingPrefs === 'object' ? existingPrefs : {}
            const res = await updateProfile({
                preferences: {
                    ...existing,
                    order_updates: prefsOrderUpdates,
                    promotions: prefsPromotions,
                },
            })
            setUser(res.user)
            setPrefsSuccess('تم حفظ التفضيلات بنجاح')
        } catch (err) {
            setPrefsError(err instanceof ApiError ? err.message : 'تعذر حفظ التفضيلات')
        } finally {
            setIsSavingPrefs(false)
        }
    }

    const handleCopyReferral = async () => {
        const code = user?.referral_code
        if (!code) return
        setCopyError(null)
        const success = await copyTextToClipboard(code)
        if (success) {
            setCopied(true)
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
            copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
        } else {
            setCopyError('تعذر نسخ رمز الإحالة. حاول مرة أخرى.')
        }
    }

    const handleCopyReferralLink = async () => {
        const code = user?.referral_code
        if (!code || typeof window === 'undefined') return
        setCopyError(null)
        const inviteUrl = `${window.location.origin}/login?ref=${encodeURIComponent(code)}`
        const success = await copyTextToClipboard(inviteUrl)
        if (success) {
            setCopiedLink(true)
            if (copyLinkTimerRef.current) window.clearTimeout(copyLinkTimerRef.current)
            copyLinkTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2000)
        } else {
            setCopyError('تعذر نسخ رابط الدعوة. حاول مرة أخرى.')
        }
    }

    const handleApplyReferral = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (applyingReferral) return
        const cleaned = referralInput.trim().toUpperCase()
        if (!cleaned) {
            setReferralError('يرجى إدخال رمز الإحالة أولاً.')
            setReferralSuccess(null)
            return
        }
        if (!user?.phone?.trim()) {
            setReferralError('يجب توثيق رقم هاتفك عبر واتساب أعلاه قبل تطبيق رمز الإحالة.')
            setReferralSuccess(null)
            return
        }

        setApplyingReferral(true)
        setReferralError(null)
        setReferralSuccess(null)
        try {
            const res = await applyReferralCode(cleaned)
            setUser(res.user)
            clearPendingReferralCode()
            setReferralInput('')
            setReferralSuccess(
                `تم تطبيق رمز الدعوة بنجاح (${res.referrer_name}). ستُراجع المكافأة من الإدارة.`
            )
            const updatedReferrals = await fetchMyReferrals().catch(() => null)
            if (updatedReferrals) setReferralsData(updatedReferrals)
        } catch (err) {
            setReferralError(referralApplyErrorMessage(err))
            if (err instanceof ApiError && err.code === 'ALREADY_REFERRED') {
                clearPendingReferralCode()
                setReloadToken((t) => t + 1)
            }
        } finally {
            setApplyingReferral(false)
        }
    }

    const handleLogout = () => {
        setStoredToken(null)
        logout()
        router.push('/login')
    }

    if (!hydrated) {
        return (
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
                <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل الملف الشخصي...</p>
            </div>
        )
    }

    if (!isAuthenticated) {
        return (
            <div className="min-h-screen pb-28 bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center">
                <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                    <LogOut size={38} className="text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h1 className="text-3xl font-bold font-drama italic tracking-tight text-[var(--text-primary)] mb-2">الملف الشخصي</h1>
                <p className="text-sm text-[var(--text-secondary)] mb-8 max-w-xs">
                    سجّل الدخول للوصول إلى ملفك الشخصي وطلباتك ونقاط الولاء.
                </p>
                <Link
                    href="/login?next=/profile"
                    className="btn-primary text-sm uppercase tracking-widest w-full max-w-xs shadow-[var(--shadow-md)]"
                >
                    تسجيل الدخول
                </Link>
            </div>
        )
    }

    if (isLoading && !user) {
        return (
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
                <Loader2 size={28} className="animate-spin text-[var(--primary)] mb-4" />
                <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل الملف الشخصي...</p>
            </div>
        )
    }

    const orderCount = user?.order_count ?? 0
    const loyaltyPoints = user?.loyalty_points ?? 0
    const rawPhone = user?.phone ?? ''
    const displayPhone = rawPhone
        ? rawPhone.startsWith('+')
            ? rawPhone
            : `+213 ${rawPhone.replace(/^0/, '')}`
        : '—'
    const referralCode = user?.referral_code ?? ''
    const roleShortcut =
        user?.role === 'vendor'
            ? { href: '/vendor', label: 'لوحة المطعم', icon: Store }
            : user?.role === 'admin'
                ? { href: '/admin', label: 'لوحة الإدارة', icon: Shield }
                : null
    const RoleIcon = roleShortcut?.icon

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)]">
            {/* Profile Header (Cinematic) */}
            <div className="pt-12 pb-8 px-6 text-center animate-item relative">
                {/* Decorative background element */}
                <div className="absolute top-0 inset-x-0 mx-auto w-full max-w-sm h-32 bg-gradient-to-b from-[var(--primary-soft)] to-transparent pointer-events-none" aria-hidden="true" />

                <div className="w-24 h-24 mx-auto mb-4 rounded-full overflow-hidden relative border-4 border-[var(--surface)] shadow-[var(--shadow-lg)] z-10 transition-transform duration-500 hover:scale-105 bg-[var(--surface)]">
                    <Image src={user?.avatar_url || DEFAULT_AVATAR} alt={user?.name || 'الملف الشخصي'} fill className="object-cover" />
                </div>
                <h1 className="text-3xl font-bold font-drama tracking-tight text-[var(--text-primary)] mb-1 relative z-10 break-words">{user?.name || 'مستخدم JamEats'}</h1>
                <p className="text-[var(--text-secondary)] text-sm font-medium tracking-widest relative z-10" dir="ltr">{displayPhone}</p>
                {user?.email && (
                    <p className="text-[var(--text-secondary)] text-xs font-medium mt-1 relative z-10 break-all" dir="ltr">{user.email}</p>
                )}

                {!isEditing ? (
                    <button
                        onClick={handleStartEdit}
                        className="relative z-10 mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                    >
                        <Pencil size={13} aria-hidden="true" />
                        تعديل الملف الشخصي
                    </button>
                ) : (
                    <div className="relative z-10 mt-4 flex flex-col items-center gap-2">
                        <div className="flex flex-col gap-2 w-full max-w-xs">
                            <input
                                type="text"
                                value={nameInput}
                                onChange={(e) => { setNameInput(e.target.value); setSaveError(null); setSaveSuccess(null) }}
                                placeholder="الاسم الكامل"
                                maxLength={80}
                                aria-label="الاسم الكامل"
                                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[1rem] px-4 py-2.5 text-sm font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all"
                                autoFocus
                            />
                            <div className="flex items-center justify-center gap-2">
                                <button
                                    onClick={() => void handleSaveName()}
                                    disabled={isSaving}
                                    aria-label="حفظ التغييرات"
                                    className="px-4 h-10 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[var(--primary-dark)] transition-colors disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                >
                                    {isSaving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                                    حفظ
                                </button>
                                <button
                                    onClick={() => { setIsEditing(false); setSaveError(null) }}
                                    disabled={isSaving}
                                    aria-label="إلغاء التعديل"
                                    className="px-4 h-10 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] flex items-center justify-center gap-1 disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                >
                                    <X size={15} aria-hidden="true" />
                                    إلغاء
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {saveError && (
                    <p role="alert" className="relative z-10 mt-3 max-w-xs mx-auto text-[11px] font-bold text-[var(--error-text)]">{saveError}</p>
                )}
                {saveSuccess && (
                    <p role="status" className="relative z-10 mt-3 max-w-xs mx-auto text-[11px] font-bold text-[var(--success-text)]">{saveSuccess}</p>
                )}
            </div>

            {error && (
                <div className="px-6 mb-6 animate-item">
                    <div role="alert" className="card p-4 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <AlertCircle size={18} className="text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
                            <p className="text-xs font-medium text-[var(--text-secondary)] break-words">{error}</p>
                        </div>
                        <button
                            onClick={() => setReloadToken((token) => token + 1)}
                            className="shrink-0 px-4 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                        >
                            إعادة المحاولة
                        </button>
                    </div>
                </div>
            )}

            {/* Phone Verification (WhatsApp Cloud API) */}
            <div className="px-6 mb-6 animate-item">
                <WhatsAppPhoneVerify currentPhone={user?.phone} variant="profile" />
            </div>

            {/* Stats */}
            <div className="px-6 mb-6 animate-item">
                <div className="grid grid-cols-2 gap-4">
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--primary)] hover:-translate-y-1 transition-transform min-w-0">
                        <h3 className="text-2xl sm:text-3xl font-bold font-drama text-[var(--primary)] tabular-nums break-all">{orderCount}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">إجمالي الطلبات</p>
                    </div>
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--warning)] hover:-translate-y-1 transition-transform min-w-0">
                        <h3 className="text-2xl sm:text-3xl font-bold font-drama text-[var(--warning-text)] tabular-nums break-all">{loyaltyPoints}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">نقطة ولاء</p>
                    </div>
                </div>
            </div>

            {/* Referral Code & Invited Users */}
            <div className="px-6 mb-6 animate-item space-y-4">
                <div className="card p-5 border border-[var(--border)] flex flex-col gap-4">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                                <Gift size={13} className="text-[var(--primary)]" aria-hidden="true" />
                                برنامج الإحالة والدعوات
                            </p>
                            <p className="text-[11px] font-medium text-[var(--text-secondary)] mt-1 leading-relaxed">
                                {user?.role === 'vendor'
                                    ? `ادعُ أصحاب المطاعم برمزك لتحصل على ${referralsData?.vendor_free_months ?? 1} شهر عمولة 0% (Pro)، أو ادعُ زبائنك لتحصل على ${(referralsData?.customer_reward_points ?? 500).toLocaleString('ar-DZ')} نقطة ولاء بعد الاعتماد.`
                                    : `شارك رمزك أو رابط الدعوة مع أصدقائك لتحصل على ${(referralsData?.customer_reward_points ?? 500).toLocaleString('ar-DZ')} نقطة ولاء عن كل دعوة معتمدة.`}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 bg-[var(--background)] border border-[var(--border)] rounded-[1rem] px-4 py-3">
                        <span className="font-mono font-bold text-base text-[var(--text-primary)] tracking-wider break-all" dir="ltr">
                            {referralCode || 'غير متوفر'}
                        </span>
                        <span role="status" aria-live="polite" className="sr-only">
                            {copied ? 'تم نسخ رمز الإحالة' : copiedLink ? 'تم نسخ رابط الدعوة' : ''}
                        </span>
                    </div>

                    {referralCode && (
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => void handleCopyReferral()}
                                aria-label="نسخ رمز الإحالة"
                                className="flex-1 min-w-[8rem] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                            >
                                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                                {copied ? 'تم نسخ الرمز' : 'نسخ الرمز'}
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleCopyReferralLink()}
                                aria-label="نسخ رابط الدعوة"
                                className="flex-1 min-w-[9rem] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-[11px] font-bold hover:bg-[var(--primary-dark)] transition-colors"
                            >
                                {copiedLink ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                                {copiedLink ? 'تم نسخ الرابط' : 'نسخ رابط الدعوة'}
                            </button>
                        </div>
                    )}

                    {copyError && (
                        <p role="alert" className="text-[11px] font-bold text-[var(--error-text)]">{copyError}</p>
                    )}

                    {/* Apply referral code */}
                    <div className="pt-3 border-t border-[var(--border-light)] space-y-2.5">
                        {user?.referred_by ? (
                            <div
                                role="status"
                                className="flex items-center gap-2 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-3.5 py-2.5 text-xs font-bold text-[var(--success-text)]"
                            >
                                <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
                                <span className="min-w-0 break-words">
                                    تم تطبيق رمز الدعوة على حسابك
                                    {referralsData?.referred_by_name
                                        ? ` (بدعوة من ${referralsData.referred_by_name})`
                                        : ''}
                                    .
                                </span>
                            </div>
                        ) : (
                            <form onSubmit={(e) => void handleApplyReferral(e)} className="space-y-2">
                                <label
                                    htmlFor="apply-referral-code"
                                    className="block text-[11px] font-bold text-[var(--text-secondary)]"
                                >
                                    هل لديك رمز دعوة من صديق؟
                                </label>
                                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                    <input
                                        id="apply-referral-code"
                                        type="text"
                                        dir="ltr"
                                        maxLength={32}
                                        value={referralInput}
                                        onChange={(e) => {
                                            setReferralInput(e.target.value.toUpperCase())
                                            setReferralError(null)
                                            setReferralSuccess(null)
                                        }}
                                        placeholder="مثال: JE12AB34"
                                        disabled={applyingReferral}
                                        className="flex-1 min-w-[10rem] bg-[var(--background)] border border-[var(--border)] rounded-[1rem] px-3.5 py-2.5 text-xs font-mono font-bold tracking-wider uppercase focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all"
                                    />
                                    <button
                                        type="submit"
                                        disabled={applyingReferral || !referralInput.trim() || !user?.phone?.trim()}
                                        className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[var(--text-primary)] text-[var(--background)] text-xs font-bold hover:opacity-90 transition-opacity disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                                    >
                                        {applyingReferral ? (
                                            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                                        ) : (
                                            <Check size={14} aria-hidden="true" />
                                        )}
                                        تطبيق الرمز
                                    </button>
                                </div>
                                {!user?.phone?.trim() && (
                                    <p className="text-[11px] font-medium text-[var(--warning-text)] leading-relaxed">
                                        وثّق رقم هاتفك عبر واتساب أعلاه أولاً لتفعيل تطبيق رمز الدعوة.
                                    </p>
                                )}
                                {referralError && (
                                    <p role="alert" className="text-[11px] font-bold text-[var(--error-text)]">
                                        {referralError}
                                    </p>
                                )}
                                {referralSuccess && (
                                    <p role="status" className="text-[11px] font-bold text-[var(--success-text)]">
                                        {referralSuccess}
                                    </p>
                                )}
                            </form>
                        )}
                    </div>

                    {/* Invited referrals history */}
                    {referralsData && (
                        <div className="pt-3 border-t border-[var(--border-light)] space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                                    <Users size={14} className="text-[var(--primary)]" aria-hidden="true" />
                                    المدعوون عبر رمزك
                                </span>
                                <span className="text-[11px] font-bold text-[var(--text-muted)] tabular-nums">
                                    {referralsData.total_invited.toLocaleString('ar-DZ')} إجمالي •{' '}
                                    {referralsData.pending_count.toLocaleString('ar-DZ')} معلّقة •{' '}
                                    {referralsData.claimed_count.toLocaleString('ar-DZ')} مصروفة
                                </span>
                            </div>

                            {referralsData.referrals.length === 0 ? (
                                <p className="text-[11px] text-[var(--text-muted)] text-center py-2">
                                    لم يقم أحد باستخدام رمز دعوتك بعد.
                                </p>
                            ) : (
                                <ul className="space-y-2">
                                    {referralsData.referrals.map((item) => {
                                        const meta = REFERRAL_STATUS_META[item.status] ?? REFERRAL_STATUS_META.pending
                                        return (
                                            <li
                                                key={item.id}
                                                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                                        {item.referred_name}
                                                    </p>
                                                    <p className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                                                        {item.reward_label} • {formatArabicDate(item.created_at)}
                                                    </p>
                                                </div>
                                                <span
                                                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                                                >
                                                    {meta.label}
                                                </span>
                                            </li>
                                        )
                                    })}
                                </ul>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Preferences */}
            <div className="px-6 mb-6 animate-item">
                <div className="card p-5 space-y-4">
                    <div>
                        <h2 className="text-sm font-bold text-[var(--text-primary)]">تفضيلات الإشعارات</h2>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">اختر ما ترغب في تلقيه من تحديثات.</p>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--text-primary)]">تحديثات الطلب</p>
                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">إشعارات عند تغيّر حالة طلبك</p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={prefsOrderUpdates}
                            aria-label="تفعيل تحديثات الطلب"
                            disabled={isSavingPrefs}
                            onClick={() => {
                                setPrefsOrderUpdates((value) => !value)
                                setPrefsSuccess(null)
                                setPrefsError(null)
                            }}
                            className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed ${prefsOrderUpdates
                                ? 'bg-[var(--primary)] border-[var(--primary)]'
                                : 'bg-[var(--background)] border-[var(--border)]'
                                }`}
                        >
                            <span
                                className={`absolute top-1 h-5 w-5 rounded-full shadow transition-all ${prefsOrderUpdates
                                    ? 'start-6 bg-[var(--on-primary)]'
                                    : 'start-1 bg-[var(--text-secondary)]'
                                    }`}
                            />
                        </button>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--text-primary)]">العروض والتخفيضات</p>
                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">عروض المطاعم والخصومات الموسمية</p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={prefsPromotions}
                            aria-label="تفعيل العروض والتخفيضات"
                            disabled={isSavingPrefs}
                            onClick={() => {
                                setPrefsPromotions((value) => !value)
                                setPrefsSuccess(null)
                                setPrefsError(null)
                            }}
                            className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed ${prefsPromotions
                                ? 'bg-[var(--primary)] border-[var(--primary)]'
                                : 'bg-[var(--background)] border-[var(--border)]'
                                }`}
                        >
                            <span
                                className={`absolute top-1 h-5 w-5 rounded-full shadow transition-all ${prefsPromotions
                                    ? 'start-6 bg-[var(--on-primary)]'
                                    : 'start-1 bg-[var(--text-secondary)]'
                                    }`}
                            />
                        </button>
                    </div>

                    {prefsError && (
                        <p role="alert" className="text-[11px] font-bold text-[var(--error-text)]">{prefsError}</p>
                    )}
                    {prefsSuccess && (
                        <p role="status" className="text-[11px] font-bold text-[var(--success-text)]">{prefsSuccess}</p>
                    )}

                    <button
                        type="button"
                        onClick={() => void handleSavePreferences()}
                        disabled={isSavingPrefs}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--primary)] text-[var(--on-primary)] px-4 py-3 text-xs font-bold hover:bg-[var(--primary-dark)] transition-colors disabled:bg-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                    >
                        {isSavingPrefs ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                        {isSavingPrefs ? 'جاري الحفظ...' : 'حفظ التفضيلات'}
                    </button>
                </div>
            </div>

            {/* Menu Options */}
            <div className="px-6 space-y-2.5">
                <Link href="/orders" className="block animate-item">
                    <div className="card p-4 flex items-center justify-between gap-3 group hover:border-[var(--primary-light)]">
                        <div className="flex items-center gap-4 min-w-0">
                            <div className="w-10 h-10 shrink-0 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                                <History size={20} aria-hidden="true" />
                            </div>
                            <span className="font-bold text-sm tracking-wide text-[var(--text-primary)]">سجل الطلبات</span>
                        </div>
                        <ChevronLeft size={16} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                    </div>
                </Link>

                {roleShortcut && RoleIcon && (
                    <Link href={roleShortcut.href} className="block animate-item">
                        <div className="card p-4 flex items-center justify-between gap-3 group hover:border-[var(--primary-light)]">
                            <div className="flex items-center gap-4 min-w-0">
                                <div className="w-10 h-10 shrink-0 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                                    <RoleIcon size={20} aria-hidden="true" />
                                </div>
                                <span className="font-bold text-sm tracking-wide text-[var(--text-primary)]">{roleShortcut.label}</span>
                            </div>
                            <ChevronLeft size={16} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                        </div>
                    </Link>
                )}

                {/* Theme Toggle */}
                <button
                    onClick={toggleTheme}
                    className="w-full card p-4 flex items-center justify-between gap-3 animate-item group hover:border-[var(--primary)]/30"
                >
                    <div className="flex items-center gap-4 min-w-0">
                        <div className="w-10 h-10 shrink-0 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                            {theme === 'dark' ? <Moon size={20} aria-hidden="true" /> : <Sun size={20} aria-hidden="true" />}
                        </div>
                        <span className="font-bold text-sm tracking-wide text-[var(--text-primary)]">نمط العرض</span>
                    </div>
                    <span className="text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase bg-[var(--background)] px-3 py-1.5 rounded-full border border-[var(--border)] shrink-0">
                        {theme === 'dark' ? 'داكن' : 'مضيء'}
                    </span>
                </button>

                {/* Logout */}
                <button
                    onClick={handleLogout}
                    className="w-full card p-4 flex items-center gap-4 animate-item mt-6 border-transparent bg-[var(--background)] hover:bg-[var(--surface)] hover:border-[var(--error)] transition-colors group"
                >
                    <div className="w-10 h-10 shrink-0 rounded-[1rem] bg-[var(--error-soft)] flex items-center justify-center text-[var(--error-text)]">
                        <LogOut size={20} aria-hidden="true" />
                    </div>
                    <span className="font-bold text-sm tracking-wide text-[var(--error-text)]">تسجيل الخروج</span>
                </button>
            </div>
        </div>
    )
}
