'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
    AlertTriangle,
    Banknote,
    Bell,
    BookOpen,
    ChefHat,
    Clock,
    Home,
    Landmark,
    Loader2,
    ReceiptText,
    RefreshCw,
    Settings,
    Star,
    Truck,
} from 'lucide-react'
import { fetchVendorOverview } from '@/lib/api/client'
import type { Order, OrderStatus, Restaurant } from '@/lib/types'

interface VendorOverviewStats {
    today_orders: number
    today_revenue_da: number
    active_orders: number
    rating: number
    pending_commission_da: number
}

interface VendorOverviewResponse {
    restaurant: Restaurant
    stats: VendorOverviewStats
    recent_orders: Order[]
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
    pending: 'جديد',
    accepted: 'مقبول',
    cooking: 'قيد الطهي',
    ready: 'جاهز',
    delivered: 'تم التسليم',
    cancelled: 'ملغى',
}

const ORDER_STATUS_STYLES: Record<OrderStatus, string> = {
    pending: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    accepted: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
    cooking: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    ready: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
    delivered: 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]',
    cancelled: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
}

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

export default function VendorDashboard() {
    const [overview, setOverview] = useState<VendorOverviewResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)

    useEffect(() => {
        let cancelled = false
        fetchVendorOverview()
            .then((res) => {
                if (cancelled) return
                setOverview(res)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المنشأة')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (loading && !overview) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل لوحة المنشأة...</p>
            </div>
        )
    }

    if (error && !overview) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!overview) return null

    const { restaurant, stats, recent_orders: recentOrders } = overview

    const actions = [
        { href: '/vendor/kitchen', label: 'لوحة المطبخ', icon: ChefHat, badge: stats.active_orders, accent: true },
        { href: '/vendor/menu', label: 'إدارة القائمة', icon: BookOpen, badge: 0, accent: false },
        { href: '/vendor/delivery', label: 'أسطول التوصيل', icon: Truck, badge: 0, accent: false },
        { href: '/vendor/earnings', label: 'الأرباح والعمولات', icon: Landmark, badge: 0, accent: false },
        { href: '/vendor/settings', label: 'إعدادات المنشأة', icon: Settings, badge: 0, accent: false },
        { href: '/', label: 'واجهة المتجر', icon: Home, badge: 0, accent: false },
    ]

    return (
        <div className="space-y-8">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                restaurant.is_active
                                    ? 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20'
                                    : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20'
                            }`}
                        >
                            {restaurant.is_active ? 'مفتوح' : 'مغلق'}
                        </span>
                        {restaurant.panic_mode && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20">
                                وضع الطوارئ
                            </span>
                        )}
                    </div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama tracking-tight">
                        مرحباً، {restaurant.name}
                    </h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        مركز إدارة المنشأة
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={retry}
                        disabled={loading}
                        aria-label="تحديث البيانات"
                        className="p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors disabled:opacity-50"
                    >
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <Link
                        href="/vendor/kitchen"
                        aria-label={`طلبات المطبخ النشطة: ${stats.active_orders}`}
                        className="relative p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
                    >
                        <Bell size={18} />
                        {stats.active_orders > 0 && (
                            <span className="absolute -top-1 -left-1 min-w-5 h-5 px-1 rounded-full bg-[var(--error)] text-white text-[10px] font-bold flex items-center justify-center">
                                {stats.active_orders}
                            </span>
                        )}
                    </Link>
                    <div className="w-11 h-11 rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)] border border-[var(--border)] flex items-center justify-center">
                        <ChefHat size={20} />
                    </div>
                </div>
            </header>

            {error && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {error}
                </div>
            )}

            <section aria-label="مؤشرات الأداء" className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="card p-5">
                    <div className="flex items-center gap-2 mb-3">
                        <ReceiptText size={17} className="text-[var(--primary)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">طلبات اليوم</span>
                    </div>
                    <p className="text-3xl font-drama font-bold">{stats.today_orders.toLocaleString()}</p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center gap-2 mb-3">
                        <Banknote size={17} className="text-[var(--primary)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">إيرادات اليوم</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--primary)]" dir="ltr">
                        {formatDa(stats.today_revenue_da)}
                    </p>
                </div>

                <div className="card p-5 relative overflow-hidden">
                    <div className="flex items-center gap-2 mb-3 relative z-10">
                        <Clock size={17} className="text-[var(--warning)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">الطلبات النشطة</span>
                    </div>
                    <p className="text-3xl font-drama font-bold text-[var(--warning)] relative z-10">
                        {stats.active_orders.toLocaleString()}
                    </p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center gap-2 mb-3">
                        <Landmark size={17} className="text-[var(--warning)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">عمولات مستحقة</span>
                    </div>
                    <p className="text-2xl sm:text-3xl font-drama font-bold text-[var(--warning)]" dir="ltr">
                        {formatDa(stats.pending_commission_da)}
                    </p>
                </div>

                <div className="card p-5">
                    <div className="flex items-center gap-2 mb-3">
                        <Star size={17} className="text-[var(--warning)] fill-[var(--warning)]" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">التقييم العام</span>
                    </div>
                    <p className="text-3xl font-drama font-bold">{stats.rating.toFixed(1)}</p>
                </div>
            </section>

            <section className="card p-6">
                <h2 className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)] mb-5">
                    أدوات التحكم الشاملة
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {actions.map((item) => {
                        const Icon = item.icon
                        return (
                            <Link key={item.href} href={item.href} className="group block h-full">
                                <div
                                    className={`h-full p-5 rounded-[var(--radius-md)] relative flex flex-col items-center justify-center text-center transition-all duration-300 hover:scale-[1.02] active:scale-95 ${
                                        item.accent
                                            ? 'bg-[var(--primary)] text-white'
                                            : 'bg-[var(--background)] border border-[var(--border)] text-[var(--text-primary)]'
                                    }`}
                                >
                                    <Icon size={26} strokeWidth={1.6} className="mb-3" />
                                    <p className="text-xs font-bold tracking-wide">{item.label}</p>
                                    {item.badge > 0 && (
                                        <span className="absolute -top-2 -right-2 bg-[var(--error)] text-white text-[10px] font-bold min-w-6 h-6 px-1 rounded-full flex items-center justify-center border-2 border-[var(--surface)]">
                                            {item.badge}
                                        </span>
                                    )}
                                </div>
                            </Link>
                        )
                    })}
                </div>
            </section>

            <section className="card p-6">
                <div className="flex items-center justify-between gap-3 mb-5">
                    <h2 className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)]">أحدث الطلبات</h2>
                    <Link href="/vendor/kitchen" className="text-xs font-bold text-[var(--primary)]">
                        عرض المطبخ
                    </Link>
                </div>

                {recentOrders.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)] py-6 text-center">لا توجد طلبات بعد.</p>
                ) : (
                    <div className="space-y-3">
                        {recentOrders.map((order) => (
                            <Link
                                key={order.id}
                                href="/vendor/kitchen"
                                className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/40 transition-colors"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="text-base font-bold font-drama">#{order.order_number}</span>
                                    <span className="text-sm text-[var(--text-secondary)]">
                                        {order.customer_name || 'عميل'}
                                    </span>
                                    <span
                                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${ORDER_STATUS_STYLES[order.status]}`}
                                    >
                                        {ORDER_STATUS_LABELS[order.status]}
                                    </span>
                                </div>
                                <div className="flex items-center gap-3 text-sm">
                                    <span className="text-[var(--text-secondary)]">
                                        {order.items.reduce((total, item) => total + item.quantity, 0)} صنف
                                    </span>
                                    <span className="font-bold" dir="ltr">{formatDa(order.total_da)}</span>
                                </div>
                            </Link>
                        ))}
                    </div>
                )}
            </section>
        </div>
    )
}
