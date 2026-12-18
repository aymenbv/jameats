'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { History, LogOut, Moon, Sun, Pencil, Check, X, Store, Shield, Loader2, AlertCircle } from 'lucide-react'
import { ApiError, fetchMe, setStoredToken, updateProfile } from '@/lib/api/client'
import { useOrderTrackingStore, useThemeStore, useUserStore } from '@/lib/stores'

const DEFAULT_AVATAR =
    'https://lh3.googleusercontent.com/aida-public/AB6AXuB3cr5_S0Wace9t22s3APWNdMPpF-ElpWEy666hqyq3mY-8vE4dLmVXiPVknp7_UPs4HwoOIA9xJRTKSnsXJwC2kwzhpXhzXWjzjMKHa1FO4Jmx1vTwjUqs9LBdSulRFm0SySujXGBSqogFK5LW94OILmWIhFmrTkfTMAHiXAMq_2h_bZ3_8TJz7PpYEhOIv5R4xtPlxiBAaG3WBWZ-WYW41-DI32Hg_w6-b0JF-68vIBLD0FgI9prGFjXnyYDp__UgWBa97-cu8t0'

export default function ProfilePage() {
    const router = useRouter()
    const user = useUserStore((state) => state.user)
    const isAuthenticated = useUserStore((state) => state.isAuthenticated)
    const setUser = useUserStore((state) => state.setUser)
    const logout = useUserStore((state) => state.logout)
    const { theme, toggleTheme } = useThemeStore()
    const clearActiveOrder = useOrderTrackingStore((state) => state.clearActiveOrder)
    const containerRef = useRef<HTMLDivElement>(null)

    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [isEditing, setIsEditing] = useState(false)
    const [nameInput, setNameInput] = useState('')
    const [phoneInput, setPhoneInput] = useState('')
    const [isSaving, setIsSaving] = useState(false)
    const [saveError, setSaveError] = useState<string | null>(null)

    useEffect(() => {
        if (!isAuthenticated) {
            setIsLoading(false)
            return
        }
        let cancelled = false
        const load = async () => {
            setIsLoading(true)
            try {
                const res = await fetchMe()
                if (cancelled) return
                setUser(res.user)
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
    }, [isAuthenticated, setUser, logout, router])

    useEffect(() => {
        if (user) {
            setNameInput(user.name ?? '')
            setPhoneInput(user.phone ?? '')
        }
    }, [user])

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [isAuthenticated])

    const handleStartEdit = () => {
        setNameInput(user?.name ?? '')
        setPhoneInput(user?.phone ?? '')
        setSaveError(null)
        setIsEditing(true)
    }

    const handleSaveName = async () => {
        const trimmed = nameInput.trim()
        if (!trimmed) {
            setSaveError('يرجى إدخال الاسم')
            return
        }
        if (isSaving) return
        setIsSaving(true)
        setSaveError(null)
        try {
            const cleanPhone = phoneInput.trim()
            const res = await updateProfile({
                name: trimmed,
                ...(cleanPhone ? { phone: cleanPhone } : {}),
            })
            setUser(res.user)
            setIsEditing(false)
        } catch (err) {
            setSaveError(err instanceof ApiError ? err.message : 'تعذر تحديث الملف الشخصي')
        } finally {
            setIsSaving(false)
        }
    }

    const handleLogout = () => {
        setStoredToken(null)
        logout()
        clearActiveOrder()
        router.push('/login')
    }

    if (!isAuthenticated) {
        return (
            <div className="min-h-screen pb-28 bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center">
                <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                    <LogOut size={38} className="text-[var(--text-muted)]" strokeWidth={1.5} />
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
            <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center">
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
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-sm h-32 bg-gradient-to-b from-[var(--primary-soft)] to-transparent opacity-50 pointer-events-none" />

                <div className="w-24 h-24 mx-auto mb-4 rounded-full overflow-hidden relative border-4 border-[var(--surface)] shadow-[var(--shadow-lg)] z-10 transition-transform duration-500 hover:scale-105 bg-[var(--surface)]">
                    <Image src={user?.avatar_url || DEFAULT_AVATAR} alt={user?.name || 'الملف الشخصي'} fill className="object-cover" />
                </div>
                <h1 className="text-3xl font-bold font-drama tracking-tight text-[var(--text-primary)] mb-1 relative z-10">{user?.name || 'مستخدم JamEats'}</h1>
                <p className="text-[var(--text-muted)] text-sm font-medium tracking-widest relative z-10" dir="ltr">{displayPhone}</p>
                {user?.email && (
                    <p className="text-[var(--text-secondary)] text-xs font-medium mt-1 relative z-10" dir="ltr">{user.email}</p>
                )}

                {!isEditing ? (
                    <button
                        onClick={handleStartEdit}
                        className="relative z-10 mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                    >
                        <Pencil size={13} />
                        تعديل الملف الشخصي
                    </button>
                ) : (
                    <div className="relative z-10 mt-4 flex flex-col items-center gap-2">
                        <div className="flex flex-col gap-2 w-full max-w-xs">
                            <input
                                type="text"
                                value={nameInput}
                                onChange={(e) => setNameInput(e.target.value)}
                                placeholder="الاسم الكامل"
                                maxLength={80}
                                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[1rem] px-4 py-2.5 text-sm font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all"
                                autoFocus
                            />
                            <input
                                type="tel"
                                value={phoneInput}
                                onChange={(e) => setPhoneInput(e.target.value)}
                                placeholder="رقم الهاتف (مثال: 0555123456)"
                                maxLength={16}
                                dir="ltr"
                                className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-[1rem] px-4 py-2.5 text-sm font-medium focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all"
                            />
                            <div className="flex items-center justify-center gap-2">
                                <button
                                    onClick={() => void handleSaveName()}
                                    disabled={isSaving}
                                    aria-label="حفظ التغييرات"
                                    className="px-4 h-10 rounded-full bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                    {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                                    حفظ
                                </button>
                                <button
                                    onClick={() => { setIsEditing(false); setSaveError(null) }}
                                    disabled={isSaving}
                                    aria-label="إلغاء التعديل"
                                    className="px-4 h-10 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] flex items-center justify-center gap-1 disabled:opacity-50"
                                >
                                    <X size={15} />
                                    إلغاء
                                </button>
                            </div>
                        </div>
                        {saveError && <p className="text-[11px] font-bold text-red-500">{saveError}</p>}
                    </div>
                )}
            </div>

            {error && (
                <div className="px-6 mb-6 animate-item">
                    <div className="card p-4 border border-amber-500/30 bg-amber-500/5 flex items-start gap-3">
                        <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-xs font-medium text-[var(--text-secondary)]">{error}</p>
                    </div>
                </div>
            )}

            {/* Stats */}
            <div className="px-6 mb-8 animate-item">
                <div className="grid grid-cols-2 gap-4">
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--primary)] hover:-translate-y-1 transition-transform">
                        <h3 className="text-3xl font-bold font-drama text-[var(--primary)]">{orderCount}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">إجمالي الطلبات</p>
                    </div>
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--warning)] hover:-translate-y-1 transition-transform">
                        <h3 className="text-3xl font-bold font-drama text-[var(--warning)]">{loyaltyPoints}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">نقطة ولاء</p>
                    </div>
                </div>
            </div>

            {/* Menu Options */}
            <div className="px-6 space-y-2.5">
                <Link href="/orders" className="block animate-item">
                    <div className="card p-4 flex items-center justify-between group hover:border-[var(--primary-light)]">
                        <div className="flex items-center gap-4">
                            <div className="w-10 h-10 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                                <History size={20} />
                            </div>
                            <span className="font-bold text-sm tracking-wide text-[var(--text-primary)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">سجل الطلبات</span>
                        </div>
                    </div>
                </Link>

                {roleShortcut && RoleIcon && (
                    <Link href={roleShortcut.href} className="block animate-item">
                        <div className="card p-4 flex items-center justify-between group hover:border-[var(--primary-light)]">
                            <div className="flex items-center gap-4">
                                <div className="w-10 h-10 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                                    <RoleIcon size={20} />
                                </div>
                                <span className="font-bold text-sm tracking-wide text-[var(--text-primary)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">{roleShortcut.label}</span>
                            </div>
                        </div>
                    </Link>
                )}

                {/* Theme Toggle */}
                <button
                    onClick={toggleTheme}
                    className="w-full card p-4 flex items-center justify-between animate-item group hover:border-purple-500/30"
                >
                    <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-purple-500 group-hover:bg-purple-500/10 transition-colors">
                            {theme === 'dark' ? <Moon size={20} /> : <Sun size={20} />}
                        </div>
                        <span className="font-bold text-sm tracking-wide text-[var(--text-primary)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">نمط العرض</span>
                    </div>
                    <span className="text-[10px] font-bold tracking-widest text-[var(--text-muted)] uppercase bg-[var(--background)] px-3 py-1.5 rounded-full border border-[var(--border)]">
                        {theme === 'dark' ? 'داكن' : 'مضيء'}
                    </span>
                </button>

                {/* Logout */}
                <button
                    onClick={handleLogout}
                    className="w-full card p-4 flex items-center gap-4 animate-item mt-6 border-transparent bg-[var(--background)] hover:bg-[var(--surface)] hover:border-[var(--error)] transition-colors group"
                >
                    <div className="w-10 h-10 rounded-[1rem] bg-[var(--error-soft)] flex items-center justify-center text-[var(--error)]">
                        <LogOut size={20} />
                    </div>
                    <span className="font-bold text-sm tracking-wide text-[var(--error)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">تسجيل الخروج</span>
                </button>
            </div>
        </div>
    )
}
