'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import gsap from 'gsap'
import { ArrowRight, AlertTriangle, Printer, PhoneCall, CheckCircle2, ListTodo, Flame, UtensilsCrossed, PackageCheck } from 'lucide-react'

const MOCK_ORDERS = [
    {
        id: '1',
        order_number: 1045,
        customer_name: 'أحمد',
        customer_phone: '0555123456',
        items: [
            { name: 'شاورما دجاج', quantity: 2, notes: 'بدون بصل' },
            { name: 'صحن ميكست', quantity: 1 }
        ],
        total: 1550,
        status: 'pending',
        created_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
        is_delivery: false
    },
    {
        id: '2',
        order_number: 1044,
        customer_name: 'سارة',
        customer_phone: '0666789012',
        items: [
            { name: 'برغر كلاسيك', quantity: 3 }
        ],
        total: 1350,
        status: 'cooking',
        created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
        is_delivery: true,
        delivery_address: 'حي السلام، الجزائر'
    },
    {
        id: '3',
        order_number: 1043,
        customer_name: 'كريم',
        customer_phone: '0777456789',
        items: [
            { name: 'بيتزا مارغريتا', quantity: 1 },
            { name: 'شاورما دجاج', quantity: 1 }
        ],
        total: 900,
        status: 'ready',
        created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
        is_delivery: false
    }
]

const statusConfig = {
    pending: { label: 'استقبال جديد', color: 'bg-blue-500/10 text-blue-500 border-blue-500/20', icon: ListTodo, nextStatus: 'cooking', nextLabel: 'بدء التحضير النخبوي', nextColor: 'bg-emerald-500 hover:bg-emerald-600' },
    cooking: { label: 'يتم الطهي ببراعة', color: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20', icon: Flame, nextStatus: 'ready', nextLabel: 'تأكيد الجاهزية', nextColor: 'bg-emerald-500 hover:bg-emerald-600' },
    ready: { label: 'جاهز بانتظار العميل', color: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20', icon: PackageCheck, nextStatus: 'delivered', nextLabel: 'تسليم الطلب', nextColor: 'bg-[var(--text-primary)] hover:bg-black dark:hover:bg-white text-[var(--background)]' },
    delivered: { label: 'عملية مكتملة', color: 'bg-gray-500/10 text-gray-500 border-gray-500/20', icon: CheckCircle2, nextStatus: null, nextLabel: null, nextColor: '' }
}

function getTimeSince(dateString: string) {
    const diff = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000 / 60)
    if (diff < 1) return 'الآن'
    if (diff < 60) return `${diff} دقيقة`
    return `${Math.floor(diff / 60)} ساعة`
}

export default function KitchenPage() {
    const [orders, setOrders] = useState(MOCK_ORDERS)
    const [panicMode, setPanicMode] = useState(false)
    const gridRef = useRef<HTMLDivElement>(null)

    const updateOrderStatus = (orderId: string, newStatus: string) => {
        setOrders(orders.map(o =>
            o.id === orderId ? { ...o, status: newStatus } : o
        ))
    }

    const pendingOrders = orders.filter(o => o.status === 'pending')
    const cookingOrders = orders.filter(o => o.status === 'cooking')
    const readyOrders = orders.filter(o => o.status === 'ready')

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.order-card',
                { opacity: 0, scale: 0.95, y: 30 },
                { opacity: 1, scale: 1, y: 0, duration: 0.5, stagger: 0.05, ease: 'back.out(1.2)' }
            )
        }, gridRef)
        return () => ctx.revert()
    }, [])

    return (
        <div className="min-h-screen bg-[var(--background)] pb-10">
            {/* Header Cinematic */}
            <header className="sticky top-0 z-50 glass border-b border-[var(--border)] px-6 py-4 transform-gpu">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/vendor" className="p-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm transition-transform hover:scale-110 active:scale-95 group">
                            <ArrowRight size={18} className="text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors" />
                        </Link>
                        <div>
                            <h1 className="text-xl font-bold font-drama italic tracking-tight text-[var(--text-primary)] mb-0.5">لوحة المطبخ المركزية</h1>
                            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">مركز التحكميات | شاورما ريم</p>
                        </div>
                    </div>

                    <button
                        onClick={() => setPanicMode(!panicMode)}
                        className={`flex items-center gap-2 px-5 py-2.5 rounded-[1rem] text-[11px] font-bold uppercase tracking-wider transition-all shadow-[var(--shadow-sm)] hover:scale-[1.03] active:scale-95 border ${panicMode
                            ? 'bg-[var(--error)] text-white border-[var(--error)] shadow-[var(--error)]/30 shadow-lg animate-pulse'
                            : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20 hover:bg-red-500/20'
                            }`}
                    >
                        <AlertTriangle size={16} className={panicMode ? 'animate-bounce' : ''} />
                        {panicMode ? 'إيقاف الطوارئ' : 'حالة الطوارئ'}
                    </button>
                </div>

                {/* KPI Stats */}
                <div className="flex flex-wrap gap-3 mt-5">
                    <div className="flex items-center gap-3 px-4 py-2.5 rounded-[1.2rem] bg-blue-500/10 border border-blue-500/20 shadow-sm">
                        <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-500">
                            <ListTodo size={16} />
                        </div>
                        <div>
                            <span className="block text-[10px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400 opacity-80 mb-0.5">وارد جديد</span>
                            <span className="block text-xl font-drama font-bold text-blue-600 dark:text-blue-400 leading-none">{pendingOrders.length}</span>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 px-4 py-2.5 rounded-[1.2rem] bg-[var(--warning)]/10 border border-[var(--warning)]/20 shadow-sm">
                        <div className="w-8 h-8 rounded-full bg-[var(--warning)]/20 flex items-center justify-center text-[var(--warning)]">
                            <Flame size={16} />
                        </div>
                        <div>
                            <span className="block text-[10px] font-bold uppercase tracking-widest text-[var(--warning)] opacity-80 mb-0.5">قيد الطهي</span>
                            <span className="block text-xl font-drama font-bold text-[var(--warning)] leading-none">{cookingOrders.length}</span>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 px-4 py-2.5 rounded-[1.2rem] bg-emerald-500/10 border border-emerald-500/20 shadow-sm">
                        <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500">
                            <PackageCheck size={16} />
                        </div>
                        <div>
                            <span className="block text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400 opacity-80 mb-0.5">جاهز للتسليم</span>
                            <span className="block text-xl font-drama font-bold text-emerald-600 dark:text-emerald-400 leading-none">{readyOrders.length}</span>
                        </div>
                    </div>
                </div>
            </header>

            {/* Panic Banner Cinematic */}
            <div className={`overflow-hidden transition-all duration-500 ease-in-out ${panicMode ? 'max-h-20 opacity-100' : 'max-h-0 opacity-0'}`}>
                <div className="bg-[var(--error)] text-white text-center py-3 text-[11px] font-bold uppercase tracking-widest flex items-center justify-center gap-2 shadow-inner">
                    <AlertTriangle size={16} />
                    نظام الطوارئ النشط - استقبال الطلبات متوقف مؤقتاً
                    <AlertTriangle size={16} />
                </div>
            </div>

            {/* Orders Grid Cinematic */}
            <div ref={gridRef} className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {orders.filter(o => o.status !== 'delivered').map((order) => {
                    const status = statusConfig[order.status as keyof typeof statusConfig]
                    const StatusIcon = status.icon

                    return (
                        <div
                            key={order.id}
                            className={`order-card card p-5 flex flex-col justify-between border shadow-sm transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:-translate-y-1 relative overflow-hidden group ${order.status === 'pending' ? 'border-blue-500/30' : 'border-[var(--border)]'}`}
                        >
                            {order.status === 'pending' && <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500 opacity-5 blur-3xl rounded-full pointer-events-none" />}
                            {order.status === 'cooking' && <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--warning)] opacity-5 blur-3xl rounded-full pointer-events-none" />}

                            <div className="relative z-10 w-full">
                                {/* Order Header */}
                                <div className="flex items-start justify-between mb-5">
                                    <div className="flex flex-col gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xl font-drama font-bold tracking-tight text-[var(--text-primary)]">
                                                #{order.order_number}
                                            </span>
                                        </div>
                                        <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest border flex items-center gap-1.5 w-fit uppercase ${status.color}`}>
                                            <StatusIcon size={12} strokeWidth={2.5} />
                                            {status.label}
                                        </span>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] bg-[var(--surface)] px-2 py-1 rounded-md border border-[var(--border)] shadow-sm">
                                            {getTimeSince(order.created_at)}
                                        </span>
                                        {order.is_delivery && (
                                            <span className="px-2 py-1 bg-purple-500/10 border border-purple-500/20 text-purple-600 dark:text-purple-400 rounded-md text-[10px] font-bold tracking-widest mt-1 uppercase">
                                                توصيل خارجي
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Items List Cinematic */}
                                <div className="space-y-2.5 mb-5 pb-5 border-b border-[var(--border-light)]">
                                    {order.items.map((item, idx) => (
                                        <div key={idx} className="flex gap-3 bg-[var(--background)] p-3 rounded-[1.2rem] border border-[var(--border)] shadow-sm">
                                            <span className="bg-[var(--text-primary)] text-[var(--background)] text-[12px] font-bold w-7 h-7 rounded-lg flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                                                {item.quantity}×
                                            </span>
                                            <div className="flex-1">
                                                <span className="font-bold text-sm tracking-wide text-[var(--text-primary)]">{item.name}</span>
                                                {'notes' in item && item.notes && (
                                                    <p className="text-[11px] font-bold text-[var(--warning)] mt-1.5 flex items-start gap-1 bg-[var(--warning)]/10 px-2 py-1.5 rounded-lg border border-[var(--warning)]/20">
                                                        <span>توضيح:</span> {item.notes}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Actions Footer Cinematic */}
                            <div className="relative z-10 w-full mt-auto">
                                <div className="flex gap-2">
                                    {status.nextStatus && (
                                        <button
                                            onClick={() => updateOrderStatus(order.id, status.nextStatus!)}
                                            className={`flex-1 py-3.5 rounded-[1.2rem] text-[11px] font-bold uppercase tracking-widest text-white transition-all shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5 active:translate-y-0 flex items-center justify-center gap-2 ${status.nextColor}`}
                                        >
                                            {status.nextLabel}
                                        </button>
                                    )}
                                    <div className="flex flex-col gap-2 shrink-0">
                                        <button className="p-2.5 border border-[var(--border)] rounded-xl transition-colors hover:bg-[var(--background)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] text-[var(--text-secondary)] bg-[var(--surface)]">
                                            <Printer size={16} />
                                        </button>
                                        <button className="p-2.5 border border-[var(--border)] rounded-xl transition-colors hover:bg-[var(--background)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] text-[var(--text-secondary)] bg-[var(--surface)]">
                                            <PhoneCall size={16} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )
                })}

                {orders.filter(o => o.status !== 'delivered').length === 0 && (
                    <div className="col-span-full border-2 border-dashed border-[var(--border)] rounded-[2rem] p-12 flex flex-col items-center justify-center opacity-70">
                        <div className="w-20 h-20 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-5 text-[var(--text-muted)] shadow-[var(--shadow-sm)]">
                            <UtensilsCrossed size={32} />
                        </div>
                        <p className="text-xl font-drama font-bold text-[var(--text-primary)] tracking-tight">لا توجد طلبات جارية</p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mt-2">المطبخ النخبوي في وضع الاستعداد الكامل</p>
                    </div>
                )}
            </div>
        </div>
    )
}
