'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
    AlertTriangle,
    BookOpen,
    ChefHat,
    Home,
    Landmark,
    LayoutDashboard,
    Loader2,
    LogOut,
    Settings,
    Truck,
} from 'lucide-react'
import { fetchMe, getStoredToken, setStoredToken } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'

const NAV_ITEMS = [
    { href: '/vendor', label: 'نظرة عامة', icon: LayoutDashboard },
    { href: '/vendor/kitchen', label: 'المطبخ', icon: ChefHat },
    { href: '/vendor/menu', label: 'القائمة', icon: BookOpen },
    { href: '/vendor/delivery', label: 'التوصيل', icon: Truck },
    { href: '/vendor/earnings', label: 'الأرباح', icon: Landmark },
    { href: '/vendor/settings', label: 'الإعدادات', icon: Settings },
]

export default function VendorLayout({
    children,
}: {
    children: ReactNode
}) {
    const router = useRouter()
    const pathname = usePathname()
    const user = useUserStore((state) => state.user)
    const setUser = useUserStore((state) => state.setUser)
    const logout = useUserStore((state) => state.logout)
    const [checking, setChecking] = useState(true)
    const [authorized, setAuthorized] = useState(false)

    useEffect(() => {
        let cancelled = false

        const verify = async () => {
            if (!getStoredToken()) {
                if (cancelled) return
                setAuthorized(false)
                setChecking(false)
                router.replace('/login?next=/vendor')
                return
            }
            try {
                const { user: me } = await fetchMe()
                if (cancelled) return
                if (me.role !== 'vendor' && me.role !== 'admin') {
                    setAuthorized(false)
                    setChecking(false)
                    router.replace('/login?next=/vendor')
                    return
                }
                setUser(me)
                setAuthorized(true)
                setChecking(false)
            } catch {
                if (cancelled) return
                logout()
                setStoredToken(null)
                setAuthorized(false)
                setChecking(false)
                router.replace('/login?next=/vendor')
            }
        }

        void verify()
        return () => {
            cancelled = true
        }
    }, [logout, router, setUser])

    const handleLogout = () => {
        logout()
        setStoredToken(null)
        router.replace('/login?next=/vendor')
    }

    if (checking) {
        return (
            <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-4 px-6">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold text-[var(--text-secondary)]">
                    جارٍ التحقق من صلاحيات المنشأة...
                </p>
            </div>
        )
    }

    if (!authorized) {
        return (
            <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)] flex items-center justify-center px-6">
                <div role="alert" className="card p-8 max-w-md w-full text-center">
                    <AlertTriangle className="w-9 h-9 text-[var(--error)] mx-auto mb-4" />
                    <h1 className="text-xl font-bold font-drama mb-2">غير مصرح بالوصول</h1>
                    <p className="text-sm text-[var(--text-secondary)] mb-6 leading-relaxed">
                        الوصول إلى بوابة المنشأة يتطلب حساب منشأة أو مشرف. يرجى تسجيل الدخول للمتابعة.
                    </p>
                    <Link
                        href="/login?next=/vendor"
                        className="btn-primary w-full py-3 text-sm font-bold"
                    >
                        تسجيل الدخول
                    </Link>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)]">
            <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
                <div className="mx-auto max-w-7xl px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
                    <Link href="/vendor" className="flex items-center gap-2.5">
                        <Image
                            src="/logo-mark.png"
                            alt=""
                            width={197}
                            height={240}
                            className="h-9 w-auto object-contain"
                        />
                        <div>
                            <p className="text-lg font-black leading-none font-drama text-[var(--primary)]">JamEats</p>
                            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">بوابة المنشأة</p>
                        </div>
                    </Link>

                    <nav
                        aria-label="تنقل بوابة المنشأة"
                        className="flex items-center gap-1 overflow-x-auto no-scrollbar order-3 lg:order-2 w-full lg:w-auto"
                    >
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon
                            const active =
                                item.href === '/vendor'
                                    ? pathname === '/vendor'
                                    : pathname === item.href || pathname.startsWith(`${item.href}/`)
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={`flex items-center gap-2 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                                        active
                                            ? 'bg-[var(--text-primary)] text-[var(--background)]'
                                            : 'text-[var(--text-secondary)] hover:bg-[var(--background)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                    <Icon size={15} />
                                    {item.label}
                                </Link>
                            )
                        })}
                    </nav>

                    <div className="flex items-center gap-2 order-2 lg:order-3">
                        <div className="hidden sm:block text-left pl-2">
                            <p className="text-xs font-bold leading-none">{user?.name || 'حساب المنشأة'}</p>
                            <p className="text-[10px] text-[var(--text-muted)] mt-1" dir="ltr">{user?.phone || user?.email}</p>
                        </div>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <Home size={15} />
                            الرئيسية
                        </Link>
                        <button
                            type="button"
                            onClick={handleLogout}
                            className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--error)] hover:border-[var(--error)]/40 transition-colors"
                            title="تسجيل الخروج"
                            aria-label="تسجيل الخروج"
                        >
                            <LogOut size={16} />
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto w-full max-w-7xl px-4 lg:px-8 py-6 lg:py-8">{children}</main>
        </div>
    )
}
