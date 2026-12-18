'use client'

import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useState, useRef, useEffect } from 'react'
import type { ClipboardEvent, KeyboardEvent } from 'react'
import gsap from 'gsap'
import { AlertCircle, Gift, Loader2, Store, UserRound, X } from 'lucide-react'
import { ApiError, fetchAuthProviders, fetchMe, getGoogleSignInUrl, sendOtp, setStoredToken, verifyOtp } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { UserRole } from '@/lib/types'

type SignupRole = Extract<UserRole, 'customer' | 'vendor'>

const OTP_LENGTH = 6
const RESEND_COOLDOWN_SECS = 30
const PENDING_REFERRAL_STORAGE_KEY = 'jameats_pending_referral_code'

function normalizeReferralCode(raw: string | null | undefined): string | null {
    if (!raw) return null
    const cleaned = raw.trim().toUpperCase()
    if (!/^[A-Z0-9_-]{3,32}$/.test(cleaned)) return null
    return cleaned
}

function readStoredReferralCode(): string | null {
    if (typeof window === 'undefined') return null
    try {
        return normalizeReferralCode(window.localStorage.getItem(PENDING_REFERRAL_STORAGE_KEY))
    } catch {
        return null
    }
}

function writeStoredReferralCode(code: string | null): void {
    if (typeof window === 'undefined') return
    try {
        if (code) {
            window.localStorage.setItem(PENDING_REFERRAL_STORAGE_KEY, code)
        } else {
            window.localStorage.removeItem(PENDING_REFERRAL_STORAGE_KEY)
        }
    } catch {
        // Ignore storage errors in private browsing
    }
}

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
    not_configured: 'تسجيل الدخول عبر Google غير مفعّل بعد على السيرفر (يلزم إضافة GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Cloudflare).',
    access_denied: 'تم إلغاء تسجيل الدخول عبر Google.',
    google_oauth_denied: 'تم رفض طلب تسجيل الدخول من Google.',
    invalid_role: 'نوع الحساب المحدد غير صالح.',
    OAUTH_STATE_EXPIRED: 'انتهت صلاحية جلسة Google، يرجى المحاولة مجدداً.',
    INVALID_OAUTH_STATE: 'تعذر التحقق من أمان جلسة Google (state)، يرجى المحاولة مجدداً.',
    google_invalid_client: 'مفاتيح Google OAuth غير متطابقة (تحقق من GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Cloudflare).',
    google_redirect_mismatch: 'رابط العودة (Redirect URI) غير مطابق لإعدادات Google Cloud Console.',
    google_invalid_grant: 'انتهت صلاحية رمز Google أو استُخدم مسبقاً، يرجى المحاولة مجدداً.',
    google_token_rejected: 'رفض خادم Google تبادل رمز الدخول، تحقق من إعدادات OAuth في Google Cloud Console.',
    google_token_parse_error: 'تعذر قراءة استجابة Google لتسجيل الدخول. حاول مجدداً.',
    google_userinfo_failed: 'تعذر جلب بيانات حساب Google، حاول مجدداً.',
    google_userinfo_parse_error: 'تعذر قراءة بيانات حساب Google. حاول مجدداً.',
    google_email_unverified: 'يرجى توثيق بريدك الإلكتروني في Google أولاً.',
    google_no_email: 'لم يُرجع حساب Google بريداً إلكترونياً.',
    oauth_config_error: 'تعذر تحديد رابط العودة الخاص بـ Google OAuth. تحقق من إعدادات الخادم.',
    state_sign_failed: 'تعذر إنشاء جلسة تسجيل الدخول عبر Google. تحقق من إعدادات الخادم وحاول مجدداً.',
    MISSING_CODE: 'لم يُرجع Google رمز التفويض المطلوب. حاول مجدداً.',
    MISSING_STATE: 'طلب تسجيل الدخول عبر Google غير مكتمل (state مفقود). حاول مجدداً.',
    INTERNAL_ERROR: 'حدث خطأ داخلي في الخادم أثناء تسجيل الدخول عبر Google. حاول مجدداً.',
}

function sanitizeNextPath(raw: string | null | undefined): string | null {
    if (!raw) return null
    const candidate = raw.trim()
    if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
        return null
    }
    if (candidate.includes('\\') || /[\u0000-\u001f\u007f]/.test(candidate)) {
        return null
    }
    const lower = candidate.toLowerCase()
    if (lower.includes('%5c') || lower.includes('%2f%2f') || lower.includes('%00')) {
        return null
    }
    try {
        const resolved = new URL(candidate, window.location.origin)
        if (resolved.origin !== window.location.origin) return null
        return `${resolved.pathname}${resolved.search}${resolved.hash}`
    } catch {
        return null
    }
}

export default function LoginPage() {
    const router = useRouter()
    const [phone, setPhone] = useState('')
    const [name, setName] = useState('')
    const [selectedRole, setSelectedRole] = useState<SignupRole>('customer')
    const [step, setStep] = useState<'phone' | 'otp'>('phone')
    const [otp, setOtp] = useState(['', '', '', '', '', ''])
    const [devOtp, setDevOtp] = useState<string | null>(null)
    const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [resendCooldown, setResendCooldown] = useState(0)
    const [inviteCode, setInviteCode] = useState<string | null>(null)

    const containerRef = useRef<HTMLDivElement>(null)
    const otpRefs = useRef<(HTMLInputElement | null)[]>([])

    // Ensure array length matches max length
    useEffect(() => {
        otpRefs.current = otpRefs.current.slice(0, OTP_LENGTH)
    }, [])

    useEffect(() => {
        let cancelled = false
        fetchAuthProviders()
            .then((res) => {
                if (!cancelled) setGoogleEnabled(res.google)
            })
            .catch(() => {
                if (!cancelled) setGoogleEnabled(false)
            })
        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        const search = new URLSearchParams(window.location.search)
        const refFromUrl = normalizeReferralCode(search.get('ref'))
        if (refFromUrl) {
            writeStoredReferralCode(refFromUrl)
            setInviteCode(refFromUrl)
        } else {
            const storedRef = readStoredReferralCode()
            if (storedRef) setInviteCode(storedRef)
        }

        const googleErr = search.get('google_error')
        if (googleErr) {
            setError(
                GOOGLE_ERROR_MESSAGES[googleErr] ||
                    `تعذر تسجيل الدخول عبر Google (${googleErr}). حاول مجدداً.`
            )
            search.delete('google_error')
            const remaining = search.toString()
            window.history.replaceState(
                null,
                '',
                `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`
            )
        }

        const hashRaw = window.location.hash.replace(/^#/, '')
        if (!hashRaw) return
        const hashParams = new URLSearchParams(hashRaw)
        const googleToken = hashParams.get('google_token')
        if (!googleToken) return

        const rawNext = hashParams.get('next') || search.get('next')
        const safeNext = sanitizeNextPath(rawNext)
        window.history.replaceState(null, '', window.location.pathname + window.location.search)

        let cancelled = false
        setIsLoading(true)
        setError(null)
        setStoredToken(googleToken)
        fetchMe()
            .then((res) => {
                if (cancelled) return
                useUserStore.getState().setUser(res.user)
                const pendingRef = readStoredReferralCode()
                if (res.user.referred_by || (pendingRef && res.user.referral_code?.toUpperCase() === pendingRef)) {
                    writeStoredReferralCode(null)
                }
                const hasApplicableRef = Boolean(
                    pendingRef &&
                    !res.user.referred_by &&
                    res.user.referral_code?.toUpperCase() !== pendingRef
                )
                const destination =
                    safeNext ||
                    (hasApplicableRef
                        ? '/profile'
                        : res.user.role === 'vendor'
                            ? '/vendor'
                            : res.user.role === 'admin'
                                ? '/admin'
                                : '/')
                router.replace(destination)
            })
            .catch((err) => {
                if (cancelled) return
                setStoredToken(null)
                setError(err instanceof ApiError ? err.message : 'فشل إتمام الدخول عبر Google.')
                setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [router])

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 30, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.8, stagger: 0.1, ease: 'power3.out' }
            )
        }, containerRef)
        if (step === 'otp') {
            const focusTimer = window.setTimeout(() => otpRefs.current[0]?.focus(), 50)
            return () => {
                window.clearTimeout(focusTimer)
                ctx.revert()
            }
        }
        return () => ctx.revert()
    }, [step])

    useEffect(() => {
        if (step !== 'otp' || resendCooldown <= 0) return
        const timer = window.setTimeout(() => {
            setResendCooldown((seconds) => Math.max(0, seconds - 1))
        }, 1000)
        return () => window.clearTimeout(timer)
    }, [step, resendCooldown])

    const handleSendOTP = async () => {
        if (phone.length < 9 || isLoading) return
        if (step === 'otp' && resendCooldown > 0) return
        setIsLoading(true)
        setError(null)
        setDevOtp(null)
        try {
            const res = await sendOtp(phone, selectedRole)
            if (res.dev_otp) {
                setDevOtp(res.dev_otp)
            }
            setOtp(['', '', '', '', '', ''])
            setResendCooldown(RESEND_COOLDOWN_SECS)
            setStep('otp')
        } catch (err) {
            const retryAfter = err instanceof ApiError ? err.details?.retry_after_sec : undefined
            if (typeof retryAfter === 'number' && retryAfter > 0) {
                setResendCooldown(Math.ceil(retryAfter))
            }
            setError(err instanceof ApiError ? err.message : 'تعذر إرسال رمز التوثيق. حاول مجدداً.')
        } finally {
            setIsLoading(false)
        }
    }

    const handleVerifyOTP = async () => {
        const code = otp.join('')
        if (code.length !== 6 || isLoading) {
            if (code.length !== 6) setError('يرجى إدخال رمز التحقق المكوّن من 6 أرقام.')
            return
        }
        setIsLoading(true)
        setError(null)
        try {
            const res = await verifyOtp(phone, code, name.trim() || undefined, selectedRole)
            setStoredToken(res.token)
            useUserStore.getState().setUser(res.user)

            const rawNext = new URLSearchParams(window.location.search).get('next')
            const safeNext = sanitizeNextPath(rawNext)
            const pendingRef = readStoredReferralCode()
            if (res.user.referred_by || (pendingRef && res.user.referral_code?.toUpperCase() === pendingRef)) {
                writeStoredReferralCode(null)
            }
            const hasApplicableRef = Boolean(
                pendingRef &&
                !res.user.referred_by &&
                res.user.referral_code?.toUpperCase() !== pendingRef
            )
            const destination =
                safeNext ||
                (hasApplicableRef
                    ? '/profile'
                    : res.user.role === 'vendor'
                        ? '/vendor'
                        : res.user.role === 'admin'
                            ? '/admin'
                            : '/')
            router.replace(destination)
        } catch (err) {
            setError(err instanceof ApiError ? err.message : 'رمز التحقق غير صحيح أو منتهي الصلاحية.')
        } finally {
            setIsLoading(false)
        }
    }

    const handleOtpChange = (index: number, value: string) => {
        const digits = value.replace(/\D/g, '')
        if (!digits) {
            const nextOtp = [...otp]
            nextOtp[index] = ''
            setOtp(nextOtp)
            return
        }
        const nextOtp = [...otp]
        let cursor = index
        for (const digit of digits.slice(0, OTP_LENGTH - index)) {
            nextOtp[cursor] = digit
            cursor += 1
        }
        setOtp(nextOtp)
        otpRefs.current[Math.min(cursor, OTP_LENGTH - 1)]?.focus()
    }

    const handleOtpKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Backspace') {
            event.preventDefault()
            const nextOtp = [...otp]
            if (nextOtp[index]) {
                nextOtp[index] = ''
                setOtp(nextOtp)
            } else if (index > 0) {
                nextOtp[index - 1] = ''
                setOtp(nextOtp)
                otpRefs.current[index - 1]?.focus()
            }
            return
        }
        if (event.key === 'ArrowLeft' && index > 0) {
            event.preventDefault()
            otpRefs.current[index - 1]?.focus()
        } else if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
            event.preventDefault()
            otpRefs.current[index + 1]?.focus()
        }
    }

    const handleOtpPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData('text').replace(/\D/g, '')
        if (!pasted) return
        event.preventDefault()
        const nextOtp = [...otp]
        const digits = pasted.slice(0, OTP_LENGTH - index).split('')
        digits.forEach((digit, offset) => {
            nextOtp[index + offset] = digit
        })
        setOtp(nextOtp)
        otpRefs.current[Math.min(index + digits.length, OTP_LENGTH - 1)]?.focus()
    }

    const phoneNational = phone.replace(/^0/, '')

    return (
        <div ref={containerRef} className="min-h-screen flex flex-col bg-[var(--background)]">
            {/* Main */}
            <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 pt-12 max-w-md mx-auto w-full">
                {/* Logo Cinematic Entrance */}
                <div className="animate-item w-36 h-36 bg-[var(--background)] rounded-[2rem] flex items-center justify-center mb-5 shadow-[var(--shadow-lg)] border border-[var(--border)] relative overflow-hidden">
                    <Image
                        src="/logo.png"
                        alt=""
                        width={276}
                        height={300}
                        className="h-28 w-auto object-contain"
                    />
                </div>

                <h1 className="animate-item text-2xl font-bold tracking-tight text-[var(--text-primary)] text-center mb-2">
                    تسجيل الدخول إلى JamEats
                </h1>

                <p className="animate-item text-[var(--text-muted)] text-sm font-medium text-center mb-10 uppercase">
                    بوابة التذوق الفاخر
                </p>

                {inviteCode && (
                    <div
                        role="status"
                        className="animate-item w-full mb-5 card p-3.5 border border-[var(--primary)]/30 bg-[var(--primary-soft)] flex items-start gap-3"
                    >
                        <Gift size={18} className="text-[var(--primary)] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[var(--text-primary)]">
                                تمت دعوتك برمز الإحالة{' '}
                                <span className="font-mono text-[var(--primary)]" dir="ltr">{inviteCode}</span>
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                                سجّل دخولك الآن لتطبيقه مباشرة من ملفك الشخصي بعد توثيق رقم هاتفك.
                            </p>
                        </div>
                        <button
                            type="button"
                            aria-label="إزالة رمز الدعوة"
                            onClick={() => {
                                writeStoredReferralCode(null)
                                setInviteCode(null)
                            }}
                            className="shrink-0 p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                            <X size={14} aria-hidden="true" />
                        </button>
                    </div>
                )}

                {error && (
                    <div className="animate-item w-full mb-6 card p-4 border border-[var(--error)]/30 bg-[var(--error-soft)] flex items-start gap-3" role="alert">
                        <AlertCircle size={18} className="text-[var(--error-text)] shrink-0 mt-0.5" />
                        <p className="text-xs font-medium text-[var(--text-secondary)] leading-relaxed text-pretty">{error}</p>
                    </div>
                )}

                {step === 'phone' ? (
                    <div className="w-full">
                        {/* Role toggle */}
                        <div className="animate-item mb-6">
                            <span className="text-xs font-bold uppercase text-[var(--text-muted)] mb-2 block">نوع الحساب</span>
                            <div role="group" aria-label="نوع الحساب" className="grid grid-cols-2 gap-2 bg-[var(--surface)] border border-[var(--border)] p-1.5 rounded-[1.2rem]">
                                <button
                                    type="button"
                                    aria-pressed={selectedRole === 'customer'}
                                    onClick={() => setSelectedRole('customer')}
                                    className={`py-2.5 rounded-[0.8rem] text-xs font-bold flex items-center justify-center gap-2 transition-all ${selectedRole === 'customer'
                                        ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                        }`}
                                >
                                    <UserRound size={14} />
                                    زبون
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={selectedRole === 'vendor'}
                                    onClick={() => setSelectedRole('vendor')}
                                    className={`py-2.5 rounded-[0.8rem] text-xs font-bold flex items-center justify-center gap-2 transition-all ${selectedRole === 'vendor'
                                        ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                        }`}
                                >
                                    <Store size={14} />
                                    مطعم (بائع)
                                </button>
                            </div>
                        </div>

                        <label htmlFor="login-name" className="animate-item text-xs font-bold uppercase text-[var(--text-muted)] mb-2 block">الاسم الكامل</label>
                        <input
                            id="login-name"
                            type="text"
                            autoComplete="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="مثال: أحمد بن علي"
                            maxLength={80}
                            className="animate-item w-full mb-6 bg-[var(--surface)] border border-[var(--border)] rounded-[1.5rem] px-5 py-4 text-sm font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all shadow-[var(--shadow-sm)]"
                        />

                        <label htmlFor="login-phone" className="animate-item text-xs font-bold uppercase text-[var(--text-muted)] mb-2 block">رقم الهاتف القياسي</label>
                        <div className="animate-item relative mb-8">
                            <span className="absolute start-5 top-1/2 -translate-y-1/2 text-[var(--text-primary)] font-bold text-sm bg-[var(--surface)] px-2 rounded-md">+213</span>
                            <input
                                id="login-phone"
                                type="tel"
                                inputMode="numeric"
                                autoComplete="tel"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                placeholder="555 12 34 56"
                                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[1.5rem] px-5 py-4 ps-20 text-lg font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all shadow-[var(--shadow-sm)]"
                                maxLength={10}
                                autoFocus
                            />
                        </div>

                        <div className="animate-item space-y-4">
                            <button
                                type="button"
                                onClick={() => void handleSendOTP()}
                                disabled={phone.length < 9 || isLoading}
                                className="w-full btn-primary py-4 text-sm uppercase disabled:opacity-40 disabled:cursor-not-allowed group flex items-center justify-center gap-2"
                            >
                                {isLoading ? (
                                    <>
                                        <Loader2 size={18} className="animate-spin" />
                                        <span className="relative z-10 font-bold">جاري الإرسال...</span>
                                    </>
                                ) : (
                                    <span className="relative z-10 font-bold">إرسال رمز التوثيق</span>
                                )}
                            </button>

                            <div className="flex items-center gap-3 py-1">
                                <div className="h-px flex-1 bg-[var(--border)]" />
                                <span className="text-[11px] font-bold text-[var(--text-muted)]">أو</span>
                                <div className="h-px flex-1 bg-[var(--border)]" />
                            </div>

                            <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => {
                                    if (googleEnabled === false) {
                                        setError(GOOGLE_ERROR_MESSAGES.not_configured)
                                        return
                                    }
                                    const rawNext = new URLSearchParams(window.location.search).get('next')
                                    window.location.href = getGoogleSignInUrl(selectedRole, sanitizeNextPath(rawNext))
                                }}
                                className="w-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--text-primary)] text-[var(--text-primary)] py-3.5 px-5 rounded-[1.5rem] text-sm font-bold flex items-center justify-center gap-3 transition-all shadow-[var(--shadow-sm)] disabled:opacity-50"
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                                    <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z" />
                                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                                    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                                </svg>
                                <span>المتابعة بحساب Google</span>
                            </button>
                            {googleEnabled === false && (
                                <p className="text-sm text-center text-[var(--text-muted)]">
                                    يتطلب تفعيل Google OAuth إضافة مفاتيح Google في إعدادات Cloudflare Worker
                                </p>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="w-full">
                        <p className="animate-item text-center text-[var(--text-muted)] text-sm mb-8 font-medium">
                            أدخل الرمز الآمن المرسل إلى <br />
                            <span className="font-bold text-[var(--text-primary)] tracking-widest mt-2 block" dir="ltr">+213 {phoneNational}</span>
                        </p>

                        {devOtp && (
                            <div className="animate-item mb-6 p-4 rounded-[1.2rem] border border-[var(--primary)]/30 bg-[var(--primary-soft)]">
                                <p className="text-[11px] font-bold text-[var(--text-primary)] text-center mb-1">
                                    وضع التطوير — رمز التحقق
                                </p>
                                <div className="flex items-center justify-center gap-3">
                                    <span className="text-xl font-black tracking-[0.3em] text-[var(--primary)]" dir="ltr">{devOtp}</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const digits = devOtp.replace(/\D/g, '').slice(0, OTP_LENGTH)
                                            const filled = Array.from({ length: OTP_LENGTH }, (_, i) => digits[i] ?? '')
                                            setOtp(filled)
                                            otpRefs.current[Math.min(filled.filter(Boolean).length, OTP_LENGTH - 1)]?.focus()
                                        }}
                                        className="text-[11px] font-bold px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                                    >
                                        تعبئة تلقائية
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="animate-item flex gap-1.5 sm:gap-3 justify-center mb-8 w-full" dir="ltr">
                            {otp.map((digit, idx) => (
                                <input
                                    key={idx}
                                    id={`otp-digit-${idx}`}
                                    ref={el => { otpRefs.current[idx] = el }}
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                                    maxLength={1}
                                    value={digit}
                                    aria-label={`الرقم ${idx + 1} من ${OTP_LENGTH}`}
                                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                                    onPaste={(e) => handleOtpPaste(idx, e)}
                                    onFocus={(e) => e.currentTarget.select()}
                                    className="w-10 sm:w-12 h-14 p-0 min-w-0 text-center text-xl font-bold bg-[var(--surface)] border border-[var(--border)] rounded-[1rem] focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all shadow-sm"
                                />
                            ))}
                        </div>

                        <div className="animate-item">
                            <button
                                type="button"
                                onClick={() => void handleVerifyOTP()}
                                disabled={isLoading || otp.join('').length !== 6}
                                className="w-full btn-primary py-4 text-sm uppercase font-bold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                            >
                                {isLoading ? (
                                    <>
                                        <Loader2 size={18} className="animate-spin" />
                                        <span>جاري التحقق...</span>
                                    </>
                                ) : (
                                    <span>دخول آمن</span>
                                )}
                            </button>
                        </div>

                        <div className="animate-item text-center mt-6 flex flex-col gap-3">
                            <button
                                type="button"
                                disabled={isLoading || resendCooldown > 0}
                                onClick={() => void handleSendOTP()}
                                className="text-[var(--primary)] font-bold text-[11px] uppercase hover:text-[var(--text-primary)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {resendCooldown > 0
                                    ? `إعادة إرسال الرمز بعد ${resendCooldown} ثانية`
                                    : 'إعادة إرسال الرمز'}
                            </button>
                            <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => {
                                    setStep('phone')
                                    setError(null)
                                    setDevOtp(null)
                                    setOtp(['', '', '', '', '', ''])
                                    setResendCooldown(0)
                                }}
                                className="text-[var(--text-muted)] font-bold text-[11px] uppercase hover:text-[var(--primary)] transition-colors disabled:opacity-40"
                            >
                                تغيير رقم الهاتف
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="p-8 text-center animate-item">
                <p className="text-sm text-[var(--text-muted)] uppercase font-bold">
                    بالمتابعة، أنت توافق على بروتوكولات{' '}
                    <span className="font-medium text-[var(--text-secondary)]">شروط الاستخدام</span>{' '}
                    و{' '}
                    <span className="font-medium text-[var(--text-secondary)]">الخصوصية</span>
                </p>
            </div>
        </div>
    )
}
