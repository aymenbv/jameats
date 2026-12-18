'use client'

import type { ReactNode } from 'react'
import {
    BookOpen,
    ChefHat,
    Landmark,
    LayoutDashboard,
    Settings,
    Truck,
} from 'lucide-react'
import { PortalShell } from '@/components/PortalShell'
import type { PortalNavItem } from '@/components/PortalShell'

const NAV_ITEMS: readonly PortalNavItem[] = [
    { href: '/vendor', label: 'نظرة عامة', icon: LayoutDashboard },
    { href: '/vendor/kitchen', label: 'المطبخ', icon: ChefHat },
    { href: '/vendor/menu', label: 'القائمة', icon: BookOpen },
    { href: '/vendor/delivery', label: 'التوصيل', icon: Truck },
    { href: '/vendor/earnings', label: 'الأرباح', icon: Landmark },
    { href: '/vendor/settings', label: 'الإعدادات', icon: Settings },
]

const ALLOWED_ROLES = ['vendor', 'admin'] as const

export default function VendorLayout({ children }: { children: ReactNode }) {
    return (
        <PortalShell
            baseHref="/vendor"
            subtitle="بوابة المنشأة"
            navItems={NAV_ITEMS}
            navAriaLabel="تنقل بوابة المنشأة"
            allowedRoles={ALLOWED_ROLES}
            checkingMessage="جارٍ التحقق من صلاحيات المنشأة..."
            defaultUserName="حساب المنشأة"
            loginRedirect="/login?next=/vendor"
            logoutRedirect="/login?next=/vendor"
            storeLinkLabel="الرئيسية"
            showStoreHomeIcon
            unauthorized={{
                title: 'غير مصرح بالوصول',
                message: 'الوصول إلى بوابة المنشأة يتطلب حساب منشأة أو مشرف. يرجى تسجيل الدخول للمتابعة.',
                actionLabel: 'تسجيل الدخول',
            }}
        >
            {children}
        </PortalShell>
    )
}
