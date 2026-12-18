'use client'

import type { ChangeEvent, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    BookOpen,
    ChefHat,
    Flame,
    Landmark,
    LayoutDashboard,
    RefreshCw,
    Settings,
    Store,
    Truck,
} from 'lucide-react'
import { PortalShell } from '@/components/PortalShell'
import type { PortalNavItem } from '@/components/PortalShell'
import { fetchMe, fetchVendorRestaurants } from '@/lib/api/client'
import type { Restaurant } from '@/lib/types'

const NAV_ITEMS: readonly PortalNavItem[] = [
    { href: '/vendor', label: 'نظرة عامة', icon: LayoutDashboard },
    { href: '/vendor/kitchen', label: 'المطبخ', icon: ChefHat },
    { href: '/vendor/menu', label: 'القائمة', icon: BookOpen },
    { href: '/vendor/deals', label: 'العروض السريعة', icon: Flame },
    { href: '/vendor/delivery', label: 'التوصيل', icon: Truck },
    { href: '/vendor/earnings', label: 'الأرباح', icon: Landmark },
    { href: '/vendor/settings', label: 'الإعدادات', icon: Settings },
]

const ALLOWED_ROLES = ['vendor', 'admin'] as const

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'
const RESTAURANT_REFRESH_EVENT = 'jameats:vendor-restaurants-refresh'

interface RestaurantChangeDetail {
    restaurantId: string | null
    error: string | null
}

interface RestaurantRefreshDetail {
    selectId?: string | null
}

function persistRestaurantSelection(restaurantId: string): void {
    if (typeof window === 'undefined') return
    try {
        if (restaurantId) {
            window.localStorage.setItem(RESTAURANT_STORAGE_KEY, restaurantId)
        } else {
            window.localStorage.removeItem(RESTAURANT_STORAGE_KEY)
        }
    } catch {
        // Ignore storage errors in private browsing.
    }

    try {
        const url = new URL(window.location.href)
        if (restaurantId) {
            url.searchParams.set('restaurant_id', restaurantId)
        } else {
            url.searchParams.delete('restaurant_id')
        }
        const nextUrl = `${url.pathname}${url.search}${url.hash}`
        window.history.replaceState(window.history.state, '', nextUrl)
    } catch {
        // Ignore URL update errors.
    }
}

function broadcastRestaurantChange(restaurantId: string, error: string | null = null): void {
    if (typeof window === 'undefined') return
    window.dispatchEvent(
        new CustomEvent<RestaurantChangeDetail>(RESTAURANT_CHANGE_EVENT, {
            detail: { restaurantId: restaurantId || null, error },
        })
    )
}

export default function VendorLayout({ children }: { children: ReactNode }) {
    const [restaurants, setRestaurants] = useState<Restaurant[]>([])
    const [selectedRestaurantId, setSelectedRestaurantId] = useState('')
    const [isAdmin, setIsAdmin] = useState(false)
    const [selectorError, setSelectorError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    useEffect(() => {
        let cancelled = false

        const loadRestaurants = async () => {
            try {
                const [{ restaurants: loaded }, meResult] = await Promise.all([
                    fetchVendorRestaurants(),
                    fetchMe().catch(() => null),
                ])
                if (cancelled) return

                const admin = meResult?.user.role === 'admin'
                setIsAdmin(admin)
                setRestaurants(loaded)
                setSelectorError(null)

                let urlId = ''
                let storedId = ''
                try {
                    urlId = new URLSearchParams(window.location.search).get('restaurant_id')?.trim() || ''
                    storedId = window.localStorage.getItem(RESTAURANT_STORAGE_KEY)?.trim() || ''
                } catch {
                    // Ignore storage/URL read errors.
                }

                const validUrlId = loaded.some((restaurant) => restaurant.id === urlId) ? urlId : ''
                const validStoredId = loaded.some((restaurant) => restaurant.id === storedId) ? storedId : ''
                const chosenId = validUrlId || validStoredId || loaded[0]?.id || ''

                setSelectedRestaurantId(chosenId)
                persistRestaurantSelection(chosenId)
                broadcastRestaurantChange(chosenId, null)
            } catch (err) {
                if (cancelled) return
                setRestaurants([])
                setSelectedRestaurantId('')
                const message = err instanceof Error ? err.message : 'تعذر تحميل قائمة المنشآت'
                setSelectorError(message)
                broadcastRestaurantChange('', message)
            }
        }

        void loadRestaurants()
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    useEffect(() => {
        const handleRefresh = (event: Event) => {
            const detail = (event as CustomEvent<RestaurantRefreshDetail>).detail
            if (detail?.selectId) {
                persistRestaurantSelection(detail.selectId)
            }
            setReloadKey((key) => key + 1)
        }
        window.addEventListener(RESTAURANT_REFRESH_EVENT, handleRefresh)
        return () => window.removeEventListener(RESTAURANT_REFRESH_EVENT, handleRefresh)
    }, [])

    const handleRestaurantSelect = (event: ChangeEvent<HTMLSelectElement>) => {
        const nextId = event.target.value
        setSelectedRestaurantId(nextId)
        persistRestaurantSelection(nextId)
        broadcastRestaurantChange(nextId, null)
    }

    const showSelector = restaurants.length > 1 || (isAdmin && restaurants.length > 0)

    const headerExtra = showSelector ? (
        <div className="flex flex-wrap items-center gap-2.5">
            <label
                htmlFor="vendor-restaurant-select"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]"
            >
                <Store size={14} />
                المنشأة النشطة
            </label>
            <select
                id="vendor-restaurant-select"
                value={selectedRestaurantId}
                onChange={handleRestaurantSelect}
                className="max-w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] sm:max-w-xs"
            >
                {restaurants.map((restaurant) => (
                    <option key={restaurant.id} value={restaurant.id}>
                        {restaurant.name_ar ? `${restaurant.name_ar} — ${restaurant.name}` : restaurant.name}
                    </option>
                ))}
            </select>
        </div>
    ) : selectorError ? (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--error-text)]"
        >
            <AlertTriangle size={14} />
            <span>{selectorError}</span>
            <button
                type="button"
                onClick={() => setReloadKey((key) => key + 1)}
                className="inline-flex items-center gap-1 underline"
            >
                <RefreshCw size={12} />
                إعادة المحاولة
            </button>
        </div>
    ) : null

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
            headerExtra={headerExtra}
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
