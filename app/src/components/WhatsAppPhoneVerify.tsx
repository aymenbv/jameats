'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    ExternalLink,
    Loader2,
    MessageCircle,
    Phone,
    RefreshCw,
} from 'lucide-react'
import {
    ApiError,
    fetchWhatsAppPhoneStatus,
    setStoredToken,
    startWhatsAppPhoneVerification,
    type WhatsAppPhoneStartResponse,
} from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { User } from '@/lib/types'

interface WhatsAppPhoneVerifyProps {
    currentPhone?: string | null
    variant?: 'profile' | 'cart'
    onVerified?: (user: User) => void
}

function formatCountdown(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds))
    const mins = Math.floor(safe / 60)
    const secs = safe % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function formatDisplayPhone(phone?: string | null): string {
    const trimmed = phone?.trim() ?? ''
    if (!trimmed) return ''
    return trimmed.startsWith('+') ? trimmed : `+213 ${trimmed.replace(/^0/, '')}`
}

export function WhatsAppPhoneVerify({
    currentPhone,
    variant = 'profile',
    onVerified,
}: WhatsAppPhoneVerifyProps) {
    const setUser = useUserStore((state) => state.setUser)

    const [phase, setPhase] = useState<'idle' | 'starting' | 'waiting' | 'verified' | 'error'>('idle')
    const [session, setSession] = useState<WhatsAppPhoneStartResponse | null>(null)
    const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null)
    const [remainingSec, setRemainingSec] = useState<number>(0)
    const [errorMessage, setErrorMessage] = useState<string | null>(null)
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const [checkingNow, setCheckingNow] = useState(false)

    const inFlightPollRef = useRef(false)
    const copyTimerRef = useRef<number | undefined>(undefined)
    const onVerifiedRef = useRef(onVerified)

    useEffect(() => {
        onVerifiedRef.current = onVerified
    }, [onVerified])

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
        }
    }, [])

    const pollStatus = useCallback(
        async (manual = false) => {
            if (inFlightPollRef.current) return
            inFlightPollRef.current = true
            if (manual) setCheckingNow(true)

            try {
                const res = await fetchWhatsAppPhoneStatus()
                if (res.status === 'verified') {
                    if (res.token) setStoredToken(res.token)
                    if (res.user) {
                        setUser(res.user)
                        onVerifiedRef.current?.(res.user)
                    }
                    setVerifiedPhone(res.phone ?? res.user?.phone ?? null)
                    setSession(null)
                    setExpiresAtMs(null)
                    setErrorMessage(null)
                    setPhase('verified')
                    return
                }

                if (res.status === 'conflict') {
                    setSession(null)
                    setExpiresAtMs(null)
                    setErrorMessage(
                        'رقم الهاتف المُرسل منه مرتبط بالفعل بحساب آخر في JamEats. استخدم رقماً آخر.'
                    )
                    setPhase('error')
                    return
                }

                if (res.status === 'invalid_phone') {
                    setSession(null)
                    setExpiresAtMs(null)
                    setErrorMessage(
                        'يجب إرسال الرمز من رقم هاتف جزائري صالح (05 / 06 / 07) لتوثيق حسابك.'
                    )
                    setPhase('error')
                    return
                }

                if (res.status === 'expired' || res.status === 'none') {
                    setSession(null)
                    setExpiresAtMs(null)
                    setErrorMessage('انتهت صلاحية رمز التوثيق. أنشئ رمزاً جديداً للمحاولة مرة أخرى.')
                    setPhase('error')
                }
            } catch (err) {
                if (manual) {
                    setErrorMessage(
                        err instanceof ApiError
                            ? err.message
                            : 'تعذر التحقق من الحالة حالياً. حاول مرة أخرى.'
                    )
                }
            } finally {
                inFlightPollRef.current = false
                if (manual) setCheckingNow(false)
            }
        },
        [setUser]
    )

    useEffect(() => {
        if (phase !== 'waiting' || expiresAtMs === null) return

        const tickId = window.setInterval(() => {
            const left = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
            setRemainingSec(left)
            if (left <= 0) {
                setSession(null)
                setExpiresAtMs(null)
                setErrorMessage('انتهت صلاحية رمز التوثيق. أنشئ رمزاً جديداً للمحاولة مرة أخرى.')
                setPhase('error')
            }
        }, 1000)

        const pollId = window.setInterval(() => {
            void pollStatus(false)
        }, 3000)

        const handleFocus = () => {
            if (document.visibilityState === 'visible') {
                void pollStatus(false)
            }
        }
        window.addEventListener('focus', handleFocus)
        document.addEventListener('visibilitychange', handleFocus)

        return () => {
            window.clearInterval(tickId)
            window.clearInterval(pollId)
            window.removeEventListener('focus', handleFocus)
            document.removeEventListener('visibilitychange', handleFocus)
        }
    }, [phase, expiresAtMs, pollStatus])

    const handleStart = async () => {
        if (phase === 'starting') return
        setPhase('starting')
        setErrorMessage(null)
        setVerifiedPhone(null)
        try {
            const started = await startWhatsAppPhoneVerification()
            setSession(started)
            setExpiresAtMs(Date.now() + started.expires_in_sec * 1000)
            setRemainingSec(started.expires_in_sec)
            setPhase('waiting')
        } catch (err) {
            setSession(null)
            setExpiresAtMs(null)
            setErrorMessage(
                err instanceof ApiError
                    ? err.message
                    : 'تعذر بدء التحقق عبر واتساب حالياً. حاول مرة أخرى.'
            )
            setPhase('error')
        }
    }

    const handleCopyCode = async () => {
        if (!session?.code) return
        let ok = false
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(session.code)
                ok = true
            }
        } catch {
            ok = false
        }
        if (!ok) {
            try {
                const el = document.createElement('textarea')
                el.value = session.code
                el.setAttribute('readonly', '')
                el.style.position = 'fixed'
                el.style.top = '0'
                el.style.opacity = '0'
                document.body.appendChild(el)
                el.select()
                ok = document.execCommand('copy')
                document.body.removeChild(el)
            } catch {
                ok = false
            }
        }
        if (ok) {
            setCopied(true)
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
            copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
        }
    }

    const hasPhone = Boolean(currentPhone?.trim())
    const isCart = variant === 'cart'

    return (
        <div
            className={`card p-5 border ${
                isCart
                    ? 'border-[var(--warning)]/40 bg-[var(--warning)]/5'
                    : 'border-[var(--border)]'
            } space-y-4`}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                    <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            hasPhone
                                ? 'bg-[var(--success)]/15 text-[var(--success-text)]'
                                : 'bg-[#25D366]/15 text-[#128C7E] dark:text-[#25D366]'
                        }`}
                    >
                        <Phone size={18} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-sm font-bold text-[var(--text-primary)]">
                            {isCart
                                ? 'توثيق رقم الهاتف مطلوب قبل الطلب'
                                : hasPhone
                                    ? 'رقم الهاتف الموثّق'
                                    : 'ربط وتوثيق رقم الهاتف'}
                        </h2>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                            {isCart
                                ? 'لضمان تأكيد طلبك وتواصل المطعم معك، أرسل رمز التوثيق عبر واتساب من رقمك الجزائري.'
                                : hasPhone
                                    ? 'يمكنك تحديث رقم هاتفك في أي وقت عبر إرسال رمز تحقق من رقمك الجديد على واتساب.'
                                    : 'أضف رقم هاتفك الجزائري عبر واتساب لإتمام الطلبات واستلام اتصال المطعم.'}
                        </p>
                    </div>
                </div>

                {hasPhone && (
                    <span
                        className="shrink-0 px-3 py-1 rounded-full bg-[var(--background)] border border-[var(--border)] text-[11px] font-bold text-[var(--text-primary)]"
                        dir="ltr"
                    >
                        {formatDisplayPhone(currentPhone)}
                    </span>
                )}
            </div>

            {phase === 'verified' && (
                <div
                    role="status"
                    className="flex items-center gap-2.5 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-xs font-bold text-[var(--success-text)]"
                >
                    <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
                    <span>
                        تم توثيق رقم هاتفك بنجاح
                        {verifiedPhone ? (
                            <>
                                {' '}
                                (<span dir="ltr">{formatDisplayPhone(verifiedPhone)}</span>)
                            </>
                        ) : null}
                        .
                    </span>
                </div>
            )}

            {errorMessage && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-bold text-[var(--error-text)]"
                >
                    <AlertTriangle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="min-w-0 break-words leading-relaxed">{errorMessage}</span>
                </div>
            )}

            {phase === 'waiting' && session ? (
                <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-4">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--text-secondary)]">
                        <span className="flex items-center gap-1.5">
                            <Loader2 size={13} className="animate-spin text-[#25D366]" aria-hidden="true" />
                            بانتظار رسالتك على واتساب...
                        </span>
                        <span className="tabular-nums text-[var(--primary)]" dir="ltr">
                            {formatCountdown(remainingSec)}
                        </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
                        <span className="font-mono font-bold text-base tracking-wider text-[var(--text-primary)]" dir="ltr">
                            {session.code}
                        </span>
                        <button
                            type="button"
                            onClick={() => void handleCopyCode()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                        >
                            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                            {copied ? 'تم النسخ' : 'نسخ الرمز'}
                        </button>
                    </div>

                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        1. اضغط على الزر أدناه لفتح واتساب بالرسالة الجاهزة. 2. اضغط <strong>إرسال</strong> ثم عُد إلى هذه الصفحة — سيتم التوثيق تلقائياً.
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                            href={session.wa_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-w-[12rem] inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] text-white px-4 py-2.5 text-xs font-bold shadow-sm hover:opacity-95 transition-opacity"
                        >
                            <MessageCircle size={15} aria-hidden="true" />
                            فتح واتساب وإرسال الرمز
                            <ExternalLink size={13} aria-hidden="true" />
                        </a>
                        <button
                            type="button"
                            onClick={() => void pollStatus(true)}
                            disabled={checkingNow}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--primary)] disabled:opacity-50 transition-colors"
                        >
                            <RefreshCw size={13} className={checkingNow ? 'animate-spin' : ''} aria-hidden="true" />
                            تحقق الآن
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            setPhase('idle')
                            setSession(null)
                            setExpiresAtMs(null)
                            setErrorMessage(null)
                        }}
                        className="text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)] underline underline-offset-4"
                    >
                        إلغاء
                    </button>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => void handleStart()}
                    disabled={phase === 'starting'}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-xs font-bold transition-opacity disabled:opacity-50 ${
                        hasPhone
                            ? 'bg-[var(--background)] border border-[var(--border)] text-[var(--text-primary)] hover:border-[var(--primary)]'
                            : 'bg-[#25D366] text-white shadow-sm hover:opacity-95'
                    }`}
                >
                    {phase === 'starting' ? (
                        <>
                            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                            جاري تجهيز رمز التوثيق...
                        </>
                    ) : (
                        <>
                            <MessageCircle size={15} aria-hidden="true" />
                            {hasPhone ? 'تغيير رقم الهاتف عبر واتساب' : 'توثيق رقم الهاتف عبر واتساب'}
                        </>
                    )}
                </button>
            )}
        </div>
    )
}
