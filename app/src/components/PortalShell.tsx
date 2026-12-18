'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, Home, Loader2, LogOut } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useRoleGuard } from '@/hooks/useRoleGuard'
import type { UserRole } from '@/lib/types'

export interface PortalNavItem {
    href: string
    label: string
    icon: LucideIcon
}

interface PortalShellProps {
    baseHref: string
    subtitle: string
    navItems: readonly PortalNavItem[]
    navAriaLabel?: string
    allowedRoles: readonly UserRole[]
    checkingMessage: string
    defaultUserName: string
    loginRedirect: string
    logoutRedirect?: string
    storeLinkLabel: string
    showStoreHomeIcon?: boolean
    headerExtra?: ReactNode
    unauthorized?: {
        title: string
        message: string
        actionLabel: string
    }
    children: ReactNode
}

/** Shared authenticated header/nav chrome and role guard for admin and vendor portals. */
export function PortalShell({
    baseHref,
    subtitle,
    navItems,
    navAriaLabel,
    allowedRoles,
    checkingMessage,
    defaultUserName,
    loginRedirect,
    logoutRedirect = '/login',
    storeLinkLabel,
    showStoreHomeIcon = false,
    headerExtra,
    unauthorized,
    children,
}: PortalShellProps) {
    const pathname = usePathname()
    const navRef = useRef<HTMLElement>(null)
    const { checking, authorized, forbidden, user, handleLogout } = useRoleGuard({
        allowedRoles,
        loginRedirect,
        logoutRedirect,
        redirectOnForbidden: !unauthorized,
    })

    useEffect(() => {
        if (!authorized) return
        const activeLink = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
        activeLink?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }, [pathname, authorized])

    if (!authorized && (forbidden || !checking) && unauthorized) {
        return (
            <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)] flex items-center justify-center px-6">
                <div role="alert" className="card p-8 max-w-md w-full text-center">
                    <AlertTriangle className="w-9 h-9 text-[var(--error)] mx-auto mb-4" />
                    <h1 className="text-xl font-bold font-drama mb-2">{unauthorized.title}</h1>
                    <p className="text-sm text-[var(--text-secondary)] mb-6 leading-relaxed">
                        {unauthorized.message}
                    </p>
                    <Link href={loginRedirect} className="btn-primary w-full py-3 text-sm font-bold">
                        {unauthorized.actionLabel}
                    </Link>
                </div>
            </div>
        )
    }

    if (checking || (!authorized && !unauthorized)) {
        return (
            <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-4 px-6">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold text-[var(--text-secondary)]">
                    {checkingMessage}
                </p>
            </div>
        )
    }

    return (
        <div className="min-h-screen w-full bg-[var(--background)] text-[var(--text-primary)]">
            <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
                <div className="mx-auto max-w-7xl px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
                    <Link href={baseHref} className="flex items-center gap-2.5">
                        <Image
                            src="/logo-mark.png"
                            alt=""
                            width={197}
                            height={240}
                            className="h-9 w-auto object-contain"
                        />
                        <div>
                            <p className="text-lg font-black leading-none font-drama text-[var(--primary)]">
                                JamEats
                            </p>
                            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                                {subtitle}
                            </p>
                        </div>
                    </Link>

                    <nav
                        ref={navRef}
                        aria-label={navAriaLabel}
                        className="flex items-center gap-1 overflow-x-auto no-scrollbar overscroll-x-contain snap-x snap-proximity scroll-px-1 p-1 order-3 lg:order-2 w-full lg:w-auto min-w-0"
                    >
                        {navItems.map((item) => {
                            const Icon = item.icon
                            const active =
                                item.href === baseHref
                                    ? pathname === baseHref
                                    : pathname === item.href || pathname.startsWith(`${item.href}/`)
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={`flex shrink-0 snap-start items-center gap-2 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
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
                        <div className="hidden sm:block text-end pe-2">
                            <p className="text-xs font-bold leading-none">
                                {user?.name || defaultUserName}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] mt-1">
                                <bdi dir="ltr">{user?.phone || user?.email}</bdi>
                            </p>
                        </div>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            {showStoreHomeIcon && <Home size={15} />}
                            {storeLinkLabel}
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
                {headerExtra ? (
                    <div className="mx-auto max-w-7xl px-4 lg:px-8 pb-3">{headerExtra}</div>
                ) : null}
            </header>

            <main className="mx-auto w-full max-w-7xl px-4 lg:px-8 py-6 lg:py-8">{children}</main>
        </div>
    )
}
