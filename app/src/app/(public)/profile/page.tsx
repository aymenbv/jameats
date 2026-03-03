'use client'

import Image from 'next/image'
import { useThemeStore, useOrderTrackingStore } from '@/lib/stores'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { History, Heart, MapPin, CreditCard, Bell, HelpCircle, LogOut, Moon, Sun, Beaker } from 'lucide-react'

export default function ProfilePage() {
    const { theme, toggleTheme } = useThemeStore()
    const { setActiveOrder } = useOrderTrackingStore()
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

    const simulateOrder = () => {
        setActiveOrder({
            id: 'demo-123',
            order_number: 1045,
            restaurant_id: 'rest-1',
            customer_id: 'user-1',
            status: 'cooking',
            total_da: 1500,
            items: [{ name: 'شاورما دجاج', quantity: 2, price_da: 300 }, { name: 'بيتزا إيطالية', quantity: 1, price_da: 900 }],
            created_at: new Date().toISOString()
        } as any)
    }

    const user = {
        name: 'أحمد',
        phone: '0555 12 34 56',
        orders: 12,
        points: 450,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuB3cr5_S0Wace9t22s3APWNdMPpF-ElpWEy666hqyq3mY-8vE4dLmVXiPVknp7_UPs4HwoOIA9xJRTKSnsXJwC2kwzhpXhzXWjzjMKHa1FO4Jmx1vTwjUqs9LBdSulRFm0SySujXGBSqogFK5LW94OILmWIhFmrTkfTMAHiXAMq_2h_bZ3_8TJz7PpYEhOIv5R4xtPlxiBAaG3WBWZ-WYW41-DI32Hg_w6-b0JF-68vIBLD0FgI9prGFjXnyYDp__UgWBa97-cu8t0'
    }

    const menuItems = [
        { icon: History, label: 'سجل الطلبات', href: '/orders' },
        { icon: Heart, label: 'أطباقي المفضلة', href: '#' },
        { icon: MapPin, label: 'عناوين التوصيل', href: '#' },
        { icon: CreditCard, label: 'المحفظة والدفع', href: '#' },
        { icon: Bell, label: 'إعدادات الإشعارات', href: '#' },
        { icon: HelpCircle, label: 'الدعم والمساعدة', href: '#' },
    ]

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)]">
            {/* Profile Header (Cinematic) */}
            <div className="pt-12 pb-8 px-6 text-center animate-item relative">
                {/* Decorative background element */}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-sm h-32 bg-gradient-to-b from-[var(--primary-soft)] to-transparent opacity-50 pointer-events-none" />

                <div className="w-24 h-24 mx-auto mb-4 rounded-full overflow-hidden relative border-4 border-[var(--surface)] shadow-[var(--shadow-lg)] z-10 transition-transform duration-500 hover:scale-105">
                    <Image src={user.image} alt={user.name} fill className="object-cover" />
                </div>
                <h1 className="text-3xl font-bold font-drama tracking-tight text-[var(--text-primary)] mb-1 relative z-10">{user.name}</h1>
                <p className="text-[var(--text-muted)] text-sm font-medium tracking-widest relative z-10" dir="ltr">+213 {user.phone.replace(/^0/, '')}</p>
            </div>

            {/* Stats */}
            <div className="px-6 mb-8 animate-item">
                <div className="grid grid-cols-2 gap-4">
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--primary)] hover:-translate-y-1 transition-transform">
                        <h3 className="text-3xl font-bold font-drama text-[var(--primary)]">{user.orders}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">طلبات مكتملة</p>
                    </div>
                    <div className="card p-5 text-center flex flex-col items-center justify-center border-t-2 border-t-[var(--warning)] hover:-translate-y-1 transition-transform">
                        <h3 className="text-3xl font-bold font-drama text-[var(--warning)]">{user.points}</h3>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mt-1">نقطة ولاء</p>
                    </div>
                </div>
            </div>

            {/* Menu Options */}
            <div className="px-6 space-y-2.5">
                {menuItems.map((item, idx) => {
                    const Icon = item.icon
                    return (
                        <Link key={idx} href={item.href} className="block animate-item">
                            <div className="card p-4 flex items-center justify-between group hover:border-[var(--primary-light)]">
                                <div className="flex items-center gap-4">
                                    <div className="w-10 h-10 rounded-[1rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--primary)] group-hover:bg-[var(--primary-soft)] transition-colors">
                                        <Icon size={20} />
                                    </div>
                                    <span className="font-bold text-sm tracking-wide text-[var(--text-primary)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">{item.label}</span>
                                </div>
                            </div>
                        </Link>
                    )
                })}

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

                {/* Demo Order */}
                <button
                    onClick={simulateOrder}
                    className="w-full card p-4 flex items-center gap-4 border border-dashed border-[var(--primary)]/30 animate-item hover:bg-[var(--primary-soft)] transition-colors text-right relative overflow-hidden group"
                >
                    <div className="w-10 h-10 rounded-[1rem] bg-[var(--primary)] shadow-[var(--shadow-sm)] flex items-center justify-center text-white z-10">
                        <Beaker size={20} />
                    </div>
                    <div className="flex-1 z-10">
                        <span className="font-bold block tracking-wide text-[var(--primary)] text-sm mb-0.5">محاكاة طلب نشط</span>
                        <span className="text-[10px] font-medium text-[var(--text-muted)]">اضغط لعرض تجربة الفقاعة الذكية (Cinematic SmartBubble)</span>
                    </div>
                </button>

                {/* Logout */}
                <button className="w-full card p-4 flex items-center gap-4 animate-item mt-6 border-transparent bg-[var(--background)] hover:bg-[var(--surface)] hover:border-[var(--error)] transition-colors group">
                    <div className="w-10 h-10 rounded-[1rem] bg-[var(--error-soft)] flex items-center justify-center text-[var(--error)]">
                        <LogOut size={20} />
                    </div>
                    <span className="font-bold text-sm tracking-wide text-[var(--error)] group-hover:translate-x-1 transition-transform rtl:group-hover:-translate-x-1">تسجيل الخروج</span>
                </button>
            </div>
        </div>
    )
}
