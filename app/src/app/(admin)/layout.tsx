'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
    BadgeDollarSign,
    Crown,
    LayoutDashboard,
    Loader2,
    LogOut,
    Settings,
    Store,
    Users,
} from 'lucide-react'
import { fetchMe, getStoredToken, setStoredToken } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'

const NAV_ITEMS = [
    { href: '/admin', label: 'لوحة القيادة', icon: LayoutDashboard },
    { href: '/admin/vendors', label: 'المطاعم', icon: Store },
    { href: '/admin/commissions', label: 'العمولات', icon: BadgeDollarSign },
    { href: '/admin/subscriptions', label: 'الاشتراكات', icon: Crown },
    { href: '/admin/referrals', label: 'الإحالات', icon: Users },
    { href: '/admin/settings', label: 'الإعدادات', icon: Settings },
]

export default function AdminLayout({
    children,
}: {
    children: React.ReactNode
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
                router.replace('/login?next=/admin')
                return
            }
            try {
                const { user: me } = await fetchMe()
                if (cancelled) return
                setUser(me)
                if (me.role !== 'admin') {
                    setAuthorized(false)
                    setChecking(false)
                    router.replace('/login?next=/admin')
                    return
                }
                setAuthorized(true)
                setChecking(false)
            } catch {
                if (cancelled) return
                logout()
                setAuthorized(false)
                setChecking(false)
                router.replace('/login?next=/admin')
            }
        }

        void verify()
        return () => {
            cancelled = true
        }
    }, [logout, router, setUser])

    if (checking || !authorized) {
        return (
            <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-4">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                <p className="text-sm font-semibold text-[var(--text-secondary)]">
                    جارٍ التحقق من صلاحيات الإدارة...
                </p>
            </div>
        )
    }

    const handleLogout = () => {
        logout()
        setStoredToken(null)
        router.replace('/login')
    }

    return (
        <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)]">
            <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
                <div className="mx-auto max-w-7xl px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
                    <Link href="/admin" className="flex items-center gap-2.5">
                        <Image
                            src="/logo-mark.png"
                            alt=""
                            width={197}
                            height={240}
                            className="h-9 w-auto object-contain"
                        />
                        <div>
                            <p className="text-lg font-black leading-none font-drama text-[var(--primary)]">JamEats</p>
                            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">لوحة الإدارة العليا</p>
                        </div>
                    </Link>

                    <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar order-3 lg:order-2 w-full lg:w-auto">
                        {NAV_ITEMS.map((item) => {
                            const Icon = item.icon
                            const active =
                                item.href === '/admin'
                                    ? pathname === '/admin'
                                    : pathname.startsWith(item.href)
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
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
                            <p className="text-xs font-bold leading-none">{user?.name || 'مدير النظام'}</p>
                            <p className="text-[10px] text-[var(--text-muted)] mt-1" dir="ltr">{user?.phone || user?.email}</p>
                        </div>
                        <Link
                            href="/"
                            className="px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            المتجر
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
