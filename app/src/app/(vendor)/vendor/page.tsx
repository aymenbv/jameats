'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ArrowRight, Bell, ReceiptText, Banknote, Clock, Star, ChefHat, BookOpen, Truck, Landmark, BarChart3, Settings } from 'lucide-react'

const stats = {
    todayOrders: 23,
    todayRevenue: 34500,
    pendingOrders: 3,
    rating: 4.8
}

const menuItems = [
    { icon: ChefHat, label: 'لوحة المطبخ', href: '/vendor/kitchen', badge: 3, color: 'bg-[var(--primary)]', text: 'text-[var(--background)]' },
    { icon: BookOpen, label: 'إدارة القائمة النخبوية', href: '/vendor/menu', color: 'bg-[var(--surface)] border border-[var(--border)]', text: 'text-[var(--text-primary)]' },
    { icon: Truck, label: 'أسطول التوصيل', href: '/vendor/delivery', color: 'bg-[var(--surface)] border border-[var(--border)]', text: 'text-[var(--text-primary)]' },
    { icon: Landmark, label: 'الأرباح والعمولات', href: '/vendor/earnings', color: 'bg-[var(--surface)] border border-[var(--border)]', text: 'text-[var(--text-primary)]' },
    { icon: BarChart3, label: 'رؤى وتحليلات', href: '/vendor/analytics', color: 'bg-[var(--surface)] border border-[var(--border)]', text: 'text-[var(--text-primary)]' },
    { icon: Settings, label: 'إعدادات المنشأة', href: '/vendor/settings', color: 'bg-[var(--surface)] border border-[var(--border)]', text: 'text-[var(--text-primary)]' },
]

export default function VendorDashboard() {
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [])

    return (
        <div ref={containerRef} className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] pb-8 overflow-hidden">
            {/* Header Cinematic */}
            <header className="px-6 pt-10 pb-8 animate-item relative">
                <div className="flex items-center justify-between mb-8 relative z-10">
                    <Link href="/" className="p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm transition-transform hover:scale-110 active:scale-95 group">
                        <ArrowRight size={20} className="text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors" />
                    </Link>
                    <div className="flex items-center gap-4">
                        <button className="p-3 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm relative transition-transform hover:scale-110 active:scale-95 group">
                            <Bell size={20} className="text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors" />
                            <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 bg-[var(--warning)] border-2 border-[var(--surface)] rounded-full animate-pulse" />
                        </button>
                        <div className="w-12 h-12 rounded-[1.2rem] overflow-hidden relative shadow-[var(--shadow-sm)] border border-[var(--border)] transition-transform hover:scale-105">
                            <Image
                                src="https://lh3.googleusercontent.com/aida-public/AB6AXuB3cr5_S0Wace9t22s3APWNdMPpF-ElpWEy666hqyq3mY-8vE4dLmVXiPVknp7_UPs4HwoOIA9xJRTKSnsXJwC2kwzhpXhzXWjzjMKHa1FO4Jmx1vTwjUqs9LBdSulRFm0SySujXGBSqogFK5LW94OILmWIhFmrTkfTMAHiXAMq_2h_bZ3_8TJz7PpYEhOIv5R4xtPlxiBAaG3WBWZ-WYW41-DI32Hg_w6-b0JF-68vIBLD0FgI9prGFjXnyYDp__UgWBa97-cu8t0"
                                alt="Profile"
                                fill
                                className="object-cover"
                            />
                        </div>
                    </div>
                </div>

                <div className="relative z-10">
                    <h1 className="text-3xl font-bold font-drama italic tracking-tight mb-1 text-[var(--text-primary)]">مرحباً، شاورما ريم 👋</h1>
                    <p className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)]">مركز إدارة المنشأة</p>
                </div>
            </header>

            {/* Stats Cards Dashboard */}
            <div className="px-6 mb-8 animate-item">
                <div className="grid grid-cols-2 gap-4">
                    <div className="card p-5 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] hover:-translate-y-1 transition-all group">
                        <div className="flex items-center gap-2 mb-3">
                            <ReceiptText size={18} className="text-[var(--primary)]" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">طلبات اليوم</span>
                        </div>
                        <p className="text-3xl font-drama font-bold">{stats.todayOrders}</p>
                    </div>

                    <div className="card p-5 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] hover:-translate-y-1 transition-all group bg-gradient-to-br from-[var(--surface)] to-[var(--background)]">
                        <div className="flex items-center gap-2 mb-3">
                            <Banknote size={18} className="text-emerald-500" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">الإيرادات اليومية</span>
                        </div>
                        <p className="text-3xl font-drama font-bold text-emerald-600 dark:text-emerald-400" dir="ltr">{stats.todayRevenue.toLocaleString()} <span className="text-sm font-inter text-[var(--text-muted)] block md:inline mt-1 md:mt-0">DZD</span></p>
                    </div>

                    <div className="card p-5 border border-[var(--warning)]/20 shadow-sm hover:shadow-[var(--shadow-md)] hover:-translate-y-1 transition-all group relative overflow-hidden bg-[var(--surface)]">
                        {stats.pendingOrders > 0 && <div className="absolute top-0 right-0 w-16 h-16 bg-[var(--warning)] opacity-10 blur-xl rounded-full" />}
                        <div className="flex items-center gap-2 mb-3 relative z-10">
                            <Clock size={18} className="text-[var(--warning)]" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">قيد التحضير</span>
                        </div>
                        <p className="text-3xl font-drama font-bold text-[var(--warning)] relative z-10">{stats.pendingOrders}</p>
                    </div>

                    <div className="card p-5 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] hover:-translate-y-1 transition-all group">
                        <div className="flex items-center gap-2 mb-3">
                            <Star size={18} className="text-[#CC5833] fill-[#CC5833]" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">التقييم العام</span>
                        </div>
                        <p className="text-3xl font-drama font-bold">{stats.rating.toFixed(1)}</p>
                    </div>
                </div>
            </div>

            {/* Quick Actions / Main Menu Container */}
            <div className="px-6 pb-6 animate-item">
                <div className="card p-6 bg-[var(--surface)] border-[var(--border)] shadow-[var(--shadow-sm)]">
                    <h2 className="text-sm font-bold uppercase tracking-widest text-[var(--text-muted)] mb-5">أدوات التحكم الشاملة</h2>
                    <div className="grid grid-cols-2 gap-4">
                        {menuItems.map((item, idx) => {
                            const Icon = item.icon
                            return (
                                <Link key={idx} href={item.href} className="group block h-full">
                                    <div className={`h-full p-5 rounded-[1.5rem] relative flex flex-col items-center justify-center text-center transition-all duration-300 hover:scale-[1.03] active:scale-95 ${item.color} shadow-sm group-hover:shadow-[var(--shadow-md)]`}>
                                        <div className={`mb-3 transition-transform duration-300 group-hover:-translate-y-1 ${item.text}`}>
                                            <Icon size={28} strokeWidth={1.5} />
                                        </div>
                                        <p className={`text-[11px] font-bold tracking-wide ${item.text}`}>{item.label}</p>

                                        {item.badge && (
                                            <span className="absolute -top-2 -right-2 bg-[var(--error)] text-white text-[10px] font-bold w-6 h-6 rounded-full flex items-center justify-center shadow-md animate-pulse border-2 border-[var(--surface)]">
                                                {item.badge}
                                            </span>
                                        )}
                                    </div>
                                </Link>
                            )
                        })}
                    </div>
                </div>
            </div>
        </div>
    )
}
