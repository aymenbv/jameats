'use client'

import Link from 'next/link'
import { useState, useRef, useEffect } from 'react'
import gsap from 'gsap'

export default function LoginPage() {
    const [phone, setPhone] = useState('')
    const [step, setStep] = useState<'phone' | 'otp'>('phone')
    const [otp, setOtp] = useState(['', '', '', '', '', ''])

    const containerRef = useRef<HTMLDivElement>(null)
    const otpRefs = useRef<(HTMLInputElement | null)[]>([])

    // Ensure array length matches max length
    useEffect(() => {
        otpRefs.current = otpRefs.current.slice(0, 6);
    }, []);

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 30, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.8, stagger: 0.1, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [step])

    const handleSendOTP = () => {
        if (phone.length >= 9) {
            setStep('otp')
        }
    }

    return (
        <div ref={containerRef} className="min-h-screen flex flex-col bg-[var(--background)]">
            {/* Main */}
            <div className="flex-1 flex flex-col items-center justify-center px-8 pt-12 max-w-md mx-auto w-full">
                {/* Logo Cinematic Entrance */}
                <div className="animate-item w-24 h-24 bg-[var(--text-primary)] rounded-[2rem] flex flex-col items-center justify-center mb-8 shadow-[var(--shadow-lg)] relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-tr from-[var(--primary)] via-transparent to-transparent opacity-50" />
                    <span className="text-4xl font-black text-[var(--background)] font-drama italic z-10">JE</span>
                </div>

                <h1 className="animate-item text-4xl font-bold mb-2 font-drama tracking-tight">JamEats</h1>
                <p className="animate-item text-[var(--text-muted)] text-sm font-medium text-center mb-12 tracking-wide uppercase">
                    بوابة التذوق الفاخر
                </p>

                {step === 'phone' ? (
                    <div className="w-full">
                        <label className="animate-item text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2 block">رقم الهاتف القياسي</label>
                        <div className="animate-item relative mb-8">
                            <span className="absolute right-5 top-1/2 -translate-y-1/2 text-[var(--text-primary)] font-bold text-sm bg-[var(--surface)] px-2 rounded-md">+213</span>
                            <input
                                type="tel"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                                placeholder="555 12 34 56"
                                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[1.5rem] px-5 py-4 pr-20 text-lg font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all shadow-[var(--shadow-sm)]"
                                maxLength={10}
                                autoFocus
                            />
                        </div>

                        <div className="animate-item">
                            <button
                                onClick={handleSendOTP}
                                disabled={phone.length < 9}
                                className="w-full btn-primary py-4 text-sm uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed group"
                            >
                                <span className="relative z-10 font-bold">إرسال رمز التوثيق</span>
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="w-full">
                        <p className="animate-item text-center text-[var(--text-muted)] text-sm mb-8 font-medium">
                            أدخل الرمز الآمن المرسل إلى <br />
                            <span className="font-bold text-[var(--text-primary)] tracking-widest mt-2 block" dir="ltr">+213 {phone}</span>
                        </p>
                        <div className="animate-item flex gap-3 justify-center mb-8" dir="ltr">
                            {otp.map((digit, idx) => (
                                <input
                                    key={idx}
                                    ref={el => { otpRefs.current[idx] = el }}
                                    type="text"
                                    maxLength={1}
                                    value={digit}
                                    onChange={(e) => {
                                        const newOtp = [...otp]
                                        newOtp[idx] = e.target.value
                                        setOtp(newOtp)
                                        if (e.target.value && idx < 5) {
                                            otpRefs.current[idx + 1]?.focus()
                                        }
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
                                            otpRefs.current[idx - 1]?.focus()
                                        }
                                    }}
                                    className="w-12 h-14 text-center text-xl font-bold bg-[var(--surface)] border border-[var(--border)] rounded-[1rem] focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all shadow-sm"
                                />
                            ))}
                        </div>

                        <div className="animate-item">
                            <Link href="/">
                                <button className="w-full btn-primary py-4 text-sm uppercase tracking-widest font-bold">
                                    دخول آمن
                                </button>
                            </Link>
                        </div>

                        <div className="animate-item text-center mt-6">
                            <button
                                onClick={() => setStep('phone')}
                                className="text-[var(--text-muted)] font-bold text-[11px] uppercase tracking-widest hover:text-[var(--primary)] transition-colors"
                            >
                                تغيير رقم الهاتف
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="p-8 text-center animate-item">
                <p className="text-[10px] text-[var(--text-muted)] uppercase tracking-wide font-bold">
                    بالمتابعة، أنت توافق على بروتوكولات <Link href="#" className="text-[var(--primary)] underline decoration-transparent hover:decoration-[var(--primary)] transition-colors">شروط الاستخدام</Link> و <Link href="#" className="text-[var(--primary)] underline decoration-transparent hover:decoration-[var(--primary)] transition-colors">الخصوصية</Link>
                </p>
            </div>
        </div>
    )
}
