'use client'

import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import gsap from 'gsap'
import {
    LayoutDashboard, Store, BadgeDollarSign, Crown, Users, Settings, Bell,
    Menu as MenuIcon, Landmark, ReceiptText, ShieldAlert, Edit2, Play, CheckCircle2,
    TrendingUp
} from 'lucide-react'

const MOCK_STATS = {
    totalRevenue: 2450000,
    totalOrders: 1234,
    activeVendors: 45,
    totalCustomers: 3200,
    pendingCommissions: 122500,
    monthlyGrowth: 23.5
}

const MOCK_VENDORS = [
    { id: '1', name: 'شاورما ريم', status: 'active', orders: 234, revenue: 245000, commission: 5, isPro: false },
    { id: '2', name: 'ساكورا سوشي', status: 'active', orders: 156, revenue: 189000, commission: 5, isPro: true },
    { id: '3', name: 'بيتزا هت', status: 'pending', orders: 0, revenue: 0, commission: 5, isPro: false },
    { id: '4', name: 'برغر كينغ', status: 'suspended', orders: 89, revenue: 98000, commission: 7, isPro: false },
]

const menuItems = [
    { icon: LayoutDashboard, label: 'لوحة القيادة', href: '/admin', active: true },
    { icon: Store, label: 'سجل المطاعم النخبة', href: '/admin/vendors' },
    { icon: BadgeDollarSign, label: 'الخزينة والعمولات', href: '/admin/commissions' },
    { icon: Crown, label: 'الباقات الاحترافية', href: '/admin/subscriptions' },
    { icon: Users, label: 'العملاء والإحالات', href: '/admin/referrals' },
    { icon: Settings, label: 'إعدادات النظام', href: '/admin/settings' },
]

export default function AdminDashboard() {
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const [isLg, setIsLg] = useState(true)
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const handleResize = () => setIsLg(window.innerWidth >= 1024)
        handleResize()
        window.addEventListener('resize', handleResize)
        return () => window.removeEventListener('resize', handleResize)
    }, [])

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { opacity: 0, y: 20 },
                { opacity: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [])

    return (
        <div ref={containerRef} className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] flex overflow-hidden">

            {/* Overlay for mobile sidebar */}
            {!isLg && sidebarOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40" onClick={() => setSidebarOpen(false)} />
            )}

            {/* Sidebar (Cinematic) */}
            <aside className={`fixed lg:static inset-y-0 right-0 z-50 w-72 bg-[var(--surface)] border-l border-[var(--border)] transform transition-transform duration-500 ease-[cubic-bezier(0.25,0.46,0.45,0.94)] lg:transform-none shadow-[var(--shadow-lg)] lg:shadow-none ${sidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'}`}>
                <div className="p-8 border-b border-[var(--border-light)] relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--primary)] opacity-10 blur-3xl rounded-full" />
                    <h1 className="text-3xl font-black font-drama italic tracking-tight text-[var(--primary)] relative z-10">JamEats</h1>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 relative z-10">لـوحـة الإدارة العـليــا</p>
                </div>

                <nav className="p-4 space-y-2 mt-4">
                    {menuItems.map((item, idx) => {
                        const Icon = item.icon
                        return (
                            <Link key={idx} href={item.href}>
                                <div className={`flex items-center gap-3 px-5 py-3.5 rounded-[1.2rem] transition-all duration-300 font-bold text-sm ${item.active
                                    ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md translate-y-[-2px]'
                                    : 'text-[var(--text-secondary)] hover:bg-[var(--background)] hover:text-[var(--text-primary)] border border-transparent hover:border-[var(--border)]'
                                    }`}>
                                    <Icon size={18} />
                                    <span className="tracking-wide">{item.label}</span>
                                </div>
                            </Link>
                        )
                    })}
                </nav>

                <div className="absolute bottom-6 left-4 right-4 animate-item">
                    <div className="bg-[var(--background)] rounded-[1.5rem] p-4 flex items-center gap-4 border border-[var(--border)] shadow-sm">
                        <div className="w-10 h-10 rounded-xl bg-[var(--primary)] shadow-sm flex items-center justify-center text-white">
                            <ShieldAlert size={18} />
                        </div>
                        <div>
                            <p className="font-bold text-sm tracking-wide">المدير التنفيذي</p>
                            <p className="text-[10px] text-[var(--text-muted)] tracking-widest uppercase font-medium mt-0.5">super@jameats.com</p>
                        </div>
                    </div>
                </div>
            </aside>

            {/* Main Content */}
            <main className="flex-1 p-6 lg:p-10 lg:mr-0 h-screen overflow-y-auto no-scrollbar relative">

                {/* Header */}
                <div className="flex items-center justify-between mb-10 animate-item">
                    <div>
                        <h1 className="text-3xl font-bold font-drama tracking-tight">مرحباً بالقيادة 👋</h1>
                        <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-2">نظرة شاملة على أداء النظام البيئي لـ JamEats</p>
                    </div>
                    <div className="flex items-center gap-4">
                        <button className="p-3.5 bg-[var(--surface)] border border-[var(--border)] rounded-[1.2rem] shadow-sm relative transition-transform duration-300 hover:scale-[1.05] hover:shadow-[var(--shadow-md)] active:scale-95 group">
                            <Bell size={20} className="text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors" />
                            <span className="absolute top-3 right-3 w-2.5 h-2.5 bg-[var(--error)] border-2 border-[var(--surface)] rounded-full animate-pulse" />
                        </button>
                        <button
                            onClick={() => setSidebarOpen(true)}
                            className="p-3.5 bg-[var(--text-primary)] text-[var(--background)] rounded-[1.2rem] shadow-md lg:hidden transition-transform active:scale-95"
                        >
                            <MenuIcon size={20} />
                        </button>
                    </div>
                </div>

                {/* KPI Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8 animate-item">
                    <div className="card p-6 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] transition-all bg-gradient-to-br from-[var(--surface)] to-[var(--background)] group hover:-translate-y-1">
                        <div className="flex items-center justify-between mb-4">
                            <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-500">
                                <Landmark size={24} />
                            </div>
                            <span className="text-emerald-500 text-[11px] font-bold px-2 py-1 rounded-md border border-emerald-500/20 bg-emerald-500/5 flex items-center gap-1">
                                <TrendingUp size={12} />
                                {MOCK_STATS.monthlyGrowth}%
                            </span>
                        </div>
                        <p className="text-3xl font-bold font-drama text-emerald-600 dark:text-emerald-400" dir="ltr">{(MOCK_STATS.totalRevenue / 1000000).toFixed(2)}M</p>
                        <p className="text-[10px] uppercase font-bold tracking-widest text-[var(--text-muted)] mt-2 group-hover:text-[var(--text-primary)] transition-colors">إجمالي إيرادات المنصة (دج)</p>
                    </div>

                    <div className="card p-6 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] transition-all group hover:-translate-y-1">
                        <div className="flex items-center justify-between mb-4">
                            <div className="p-3 rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
                                <ReceiptText size={24} />
                            </div>
                        </div>
                        <p className="text-3xl font-bold font-drama" dir="ltr">{MOCK_STATS.totalOrders.toLocaleString()}</p>
                        <p className="text-[10px] uppercase font-bold tracking-widest text-[var(--text-muted)] mt-2 group-hover:text-[var(--text-primary)] transition-colors">إجمالي الطلبات المنفذة</p>
                    </div>

                    <div className="card p-6 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] transition-all group hover:-translate-y-1">
                        <div className="flex items-center justify-between mb-4">
                            <div className="p-3 rounded-xl bg-amber-500/10 text-amber-500">
                                <Store size={24} />
                            </div>
                        </div>
                        <p className="text-3xl font-bold font-drama">{MOCK_STATS.activeVendors}</p>
                        <p className="text-[10px] uppercase font-bold tracking-widest text-[var(--text-muted)] mt-2 group-hover:text-[var(--text-primary)] transition-colors">مطاعم الشراكة النشطة</p>
                    </div>

                    <div className="card p-6 border border-[var(--border)] shadow-sm hover:shadow-[var(--shadow-md)] transition-all group hover:-translate-y-1">
                        <div className="flex items-center justify-between mb-4">
                            <div className="p-3 rounded-xl bg-purple-500/10 text-purple-500">
                                <Users size={24} />
                            </div>
                        </div>
                        <p className="text-3xl font-bold font-drama" dir="ltr">{MOCK_STATS.totalCustomers.toLocaleString()}</p>
                        <p className="text-[10px] uppercase font-bold tracking-widest text-[var(--text-muted)] mt-2 group-hover:text-[var(--text-primary)] transition-colors">قاعدة العملاء المسجلين</p>
                    </div>
                </div>

                {/* Commission Alert Cinematic */}
                <div className="animate-item card p-6 mb-10 border border-[var(--warning)]/30 bg-gradient-to-l from-[var(--warning)]/5 to-transparent relative overflow-hidden flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 shadow-sm">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--warning)] opacity-10 blur-3xl rounded-full pointer-events-none" />

                    <div className="flex items-center gap-5 relative z-10 w-full sm:w-auto">
                        <div className="w-14 h-14 shrink-0 rounded-[1.2rem] bg-[var(--warning)] text-[var(--surface)] flex items-center justify-center shadow-lg transform -rotate-6">
                            <BadgeDollarSign size={28} />
                        </div>
                        <div>
                            <p className="font-bold text-lg font-drama tracking-wide text-[var(--text-primary)]">أرصدة العمولات المعلقة</p>
                            <p className="text-xs font-bold uppercase tracking-widest text-[var(--warning)] mt-1">{MOCK_STATS.pendingCommissions.toLocaleString()} DZD جاهزة للتسوية الآلية</p>
                        </div>
                    </div>

                    <button className="w-full sm:w-auto bg-[var(--warning)] hover:bg-[#b04b2b] text-white px-6 py-3.5 rounded-[1.2rem] text-[11px] font-bold uppercase tracking-wider transition-all shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5 active:translate-y-0 relative z-10 block whitespace-nowrap">
                        البدء بإجراءات التسوية
                    </button>
                </div>

                {/* Vendors Data Table Cinematic */}
                <div className="animate-item card overflow-hidden border border-[var(--border)] shadow-[var(--shadow-md)]">
                    <div className="flex items-center justify-between p-6 border-b border-[var(--border-light)] bg-[var(--surface)]">
                        <div>
                            <h2 className="text-xl font-bold font-drama">سجل شركاء المنصة</h2>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-1">حالة وإحصائيات شركاء المطاعم النخبة</p>
                        </div>
                        <button className="bg-[var(--text-primary)] hover:bg-black dark:bg-[var(--background)] dark:hover:bg-white dark:text-black text-white px-5 py-3 rounded-[1.2rem] text-[11px] font-bold flex items-center gap-2 transition-all shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 uppercase tracking-wider">
                            <Plu size={16} />
                            إضافة شريك جديد
                        </button>
                    </div>
                    <div className="overflow-x-auto no-scrollbar">
                        <table className="w-full min-w-[700px]">
                            <thead className="bg-[var(--background)]">
                                <tr className="text-[var(--text-secondary)] text-[10px] uppercase font-bold tracking-widest border-b border-[var(--border)]">
                                    <th className="text-right px-6 py-4">الشريك المطعم</th>
                                    <th className="text-right px-6 py-4">الحالة التنظيمية</th>
                                    <th className="text-right px-6 py-4">حجم العمليات</th>
                                    <th className="text-right px-6 py-4">إجمالي التدفق (DZD)</th>
                                    <th className="text-right px-6 py-4">هامش العمولة</th>
                                    <th className="text-right px-6 py-4">مركز القيادة</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)] bg-[var(--surface)]">
                                {MOCK_VENDORS.map((vendor) => (
                                    <tr key={vendor.id} className="hover:bg-[var(--background)] transition-colors text-sm group">
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-[var(--text-primary)] tracking-wide">{vendor.name}</span>
                                                {vendor.isPro && (
                                                    <span className="px-2 py-0.5 bg-purple-500/10 border border-purple-500/20 text-purple-600 dark:text-purple-400 rounded-md text-[9px] font-bold tracking-widest items-center -ml-2 mr-2">PRO</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <span className={`px-3 py-1.5 rounded-md text-[10px] font-bold tracking-widest uppercase border ${vendor.status === 'active' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400' :
                                                    vendor.status === 'pending' ? 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400' :
                                                        'bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400'
                                                }`}>
                                                {vendor.status === 'active' ? 'نشط مؤكد' : vendor.status === 'pending' ? 'جاري المراجعة' : 'إيقاف تحفظي'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-5 font-bold" dir="ltr">{vendor.orders.toLocaleString()}</td>
                                        <td className="px-6 py-5 font-bold text-[var(--primary)]" dir="ltr">{vendor.revenue.toLocaleString()}</td>
                                        <td className="px-6 py-5 font-bold">{vendor.commission}%</td>
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-2 opacity-50 group-hover:opacity-100 transition-opacity">
                                                <button className="p-2 border border-[var(--border)] rounded-[0.8rem] hover:bg-[var(--background)] hover:border-[var(--text-primary)] transition-all bg-[var(--surface)] text-[var(--text-secondary)] shadow-sm">
                                                    <Edit2 size={16} />
                                                </button>
                                                {vendor.status === 'active' ? (
                                                    <button className="p-2 bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 rounded-[0.8rem] hover:bg-red-500/20 transition-all shadow-sm">
                                                        <ShieldAlert size={16} />
                                                    </button>
                                                ) : vendor.status === 'pending' ? (
                                                    <button className="p-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-[0.8rem] hover:bg-emerald-500/20 transition-all shadow-sm">
                                                        <CheckCircle2 size={16} />
                                                    </button>
                                                ) : (
                                                    <button className="p-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-[0.8rem] hover:bg-emerald-500/20 transition-all shadow-sm">
                                                        <Play size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Spacer so content doesn't get cut off */}
                <div className="h-10" />
            </main>
        </div>
    )
}

// Quick hack for missing icon
function Plu(props: any) {
    return <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M5 12h14" /><path d="M12 5v14" /></svg>
}
