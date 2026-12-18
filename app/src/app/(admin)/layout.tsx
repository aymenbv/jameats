'use client'

import type { ReactNode } from 'react'
import {
    BadgeDollarSign,
    Banknote,
    Crown,
    Flame,
    LayoutDashboard,
    Settings,
    Store,
    Users,
} from 'lucide-react'
import { PortalShell } from '@/components/PortalShell'
import type { PortalNavItem } from '@/components/PortalShell'

const NAV_ITEMS: readonly PortalNavItem[] = [
    { href: '/admin', label: 'لوحة القيادة', icon: LayoutDashboard },
    { href: '/admin/vendors', label: 'المطاعم', icon: Store },
    { href: '/admin/commissions', label: 'العمولات', icon: BadgeDollarSign },
    { href: '/admin/subscriptions', label: 'الاشتراكات', icon: Crown },
    { href: '/admin/referrals', label: 'الإحالات', icon: Users },
    { href: '/admin/payouts', label: 'التحويلات', icon: Banknote },
    { href: '/admin/deals', label: 'العروض السريعة', icon: Flame },
    { href: '/admin/settings', label: 'الإعدادات', icon: Settings },
]

const ALLOWED_ROLES = ['admin'] as const

export default function AdminLayout({ children }: { children: ReactNode }) {
    return (
        <PortalShell
            baseHref="/admin"
            subtitle="لوحة الإدارة العليا"
            navItems={NAV_ITEMS}
            navAriaLabel="تنقل لوحة الإدارة العليا"
            allowedRoles={ALLOWED_ROLES}
            checkingMessage="جارٍ التحقق من صلاحيات الإدارة..."
            defaultUserName="مدير النظام"
            loginRedirect="/login?next=/admin"
            logoutRedirect="/login"
            storeLinkLabel="المتجر"
        >
            {children}
        </PortalShell>
    )
}
