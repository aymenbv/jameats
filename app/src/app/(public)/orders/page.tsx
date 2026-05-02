'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import gsap from 'gsap'
import { Clock, CheckCircle2, ChefHat, CheckSquare, XCircle, RotateCcw, ArrowRight } from 'lucide-react'

const MOCK_ORDERS = [
    {
        id: '1',
        order_number: 1042,
        restaurant: {
            name: 'شاورما ريم',
            image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg'
        },
        items: [
            { name: 'شاورما دجاج', quantity: 2, price: 300 },
            { name: 'صحن ميكست', quantity: 1, price: 950 }
        ],
        total: 1550,
        status: 'delivered',
        created_at: '2024-02-05T18:30:00Z'
    },
    {
        id: '2',
        order_number: 1038,
        restaurant: {
            name: 'ساكورا سوشي',
            image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBx76ny_IWdxFm2vyeJnRfyk9KrUuyUdrk0toJ4xjrmJBiEt3UVHcyE83EWRykShbCoW1HjOEBDnGb30cxPNfFWBoP5ehebEVAklozl7L9gvBd5N-JuX6MKQzyresnvp_bgO5Acu8-oDjKOmqp5VGHYK9olHdWKICK4yk_m1yzbmEVwV2GXiq3HGRhTR0qjgjIeL3IFDhYAgNLWUjSJX9AoHH8tQamt1eGNm1hwJ_WDVvJF0RpQmNFP2yuImhZzG-87y_SJKRDBGmg'
        },
        items: [
            { name: 'سوشي سلمون مميز', quantity: 1, price: 1200 }
        ],
        total: 1200,
        status: 'delivered',
        created_at: '2024-02-03T12:15:00Z'
    },
    {
        id: '3',
        order_number: 1045,
        restaurant: {
            name: 'شاورما ريم',
            image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg'
        },
        items: [
            { name: 'برغر كلاسيك النخبة', quantity: 2, price: 450 }
        ],
        total: 900,
        status: 'cooking',
        created_at: new Date().toISOString()
    }
]

const statusConfig: Record<string, { label: string; color: string; icon: any }> = {
    pending: { label: 'في الانتظار', color: '#6b7280', icon: Clock },
    accepted: { label: 'مقبول', color: '#3b82f6', icon: CheckCircle2 },
    cooking: { label: 'يتم التحضير', color: '#f59e0b', icon: ChefHat },
    ready: { label: 'جاهز للاستلام', color: '#22c55e', icon: CheckSquare },
    delivered: { label: 'تم التسليم برقي', color: '#22c55e', icon: CheckCircle2 },
    cancelled: { label: 'ملغي', color: '#ef4444', icon: XCircle }
}

function formatDate(dateString: string) {
    const date = new Date(dateString)
    const now = new Date()
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))

    if (diffDays === 0) return 'اليوم'
    if (diffDays === 1) return 'أمس'
    if (diffDays < 7) return `منذ ${diffDays} أيام`
    return date.toLocaleDateString('ar-DZ', { day: 'numeric', month: 'short' })
}

export default function OrdersPage() {
    const [activeTab, setActiveTab] = useState<'active' | 'history'>('active')
    const containerRef = useRef<HTMLDivElement>(null)

    const activeOrders = MOCK_ORDERS.filter(o => !['delivered', 'cancelled'].includes(o.status))
    const historyOrders = MOCK_ORDERS.filter(o => ['delivered', 'cancelled'].includes(o.status))
    const displayOrders = activeTab === 'active' ? activeOrders : historyOrders

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.order-card',
                { opacity: 0, scale: 0.95, y: 20 },
                { opacity: 1, scale: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [activeTab]) // Re-animate on tab switch

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)] max-w-7xl mx-auto">
            {/* Header Cinematic */}
            <div className="sticky top-0 z-30 glass pt-8 px-6 pb-4 border-b border-[var(--border-light)] transform-gpu">
                <h1 className="text-3xl font-bold font-drama italic tracking-tight mb-4 text-[var(--text-primary)]">سجل الطلبات</h1>

                {/* Tabs */}
                <div className="flex bg-[var(--surface)] border border-[var(--border)] p-1.5 rounded-[1.2rem] shadow-sm">
                    <button
                        onClick={() => setActiveTab('active')}
                        className={`flex-1 py-2.5 rounded-[0.8rem] text-xs font-bold uppercase tracking-wider transition-all duration-300 ${activeTab === 'active'
                            ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                    >
                        الطلبات النشطة ({activeOrders.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('history')}
                        className={`flex-1 py-2.5 rounded-[0.8rem] text-xs font-bold uppercase tracking-wider transition-all duration-300 ${activeTab === 'history'
                            ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                    >
                        السجل الفاخر ({historyOrders.length})
                    </button>
                </div>
            </div>

            {/* Orders List */}
            <div className={`px-6 mt-6 ${displayOrders.length > 0 ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6' : ''}`}>
                {displayOrders.length === 0 ? (
                    <div className="text-center py-20 flex flex-col items-center">
                        <div className="w-24 h-24 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-6">
                            {activeTab === 'active' ? <Clock size={48} className="text-[var(--text-muted)]" strokeWidth={1} /> : <RotateCcw size={48} className="text-[var(--text-muted)]" strokeWidth={1} />}
                        </div>
                        <p className="text-[var(--text-primary)] font-drama text-2xl mb-1">
                            {activeTab === 'active' ? 'لا توجد طلبات قيد التحضير' : 'سجل الطلبات فارغ'}
                        </p>
                        <p className="text-xs uppercase tracking-widest text-[var(--text-muted)] font-medium mt-1">
                            اكتشف المذاق الأصيل وابدأ طلبك الآن.
                        </p>
                    </div>
                ) : (
                    displayOrders.map((order) => {
                        const status = statusConfig[order.status]
                        const StatusIcon = status.icon
                        return (
                            <div key={order.id} className="order-card card p-5 border border-[var(--border)] transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)] relative overflow-hidden group">
                                {/* Subtle background glow based on status */}
                                {order.status === 'cooking' && (
                                    <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--warning)] opacity-[0.03] blur-2xl rounded-full" />
                                )}

                                {/* Header */}
                                <div className="flex items-center justify-between mb-4 relative z-10">
                                    <div className="flex items-center gap-4">
                                        <div className="relative w-12 h-12 rounded-[1rem] overflow-hidden shadow-sm group-hover:scale-105 transition-transform duration-500">
                                            <Image src={order.restaurant.image} alt={order.restaurant.name} fill className="object-cover" />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-base font-drama text-[var(--text-primary)] truncate max-w-[120px]">{order.restaurant.name}</h3>
                                            <p className="text-[10px] text-[var(--text-muted)] font-bold tracking-widest uppercase mt-0.5">طلب #{order.order_number}</p>
                                        </div>
                                    </div>
                                    <div
                                        className="px-3 py-1.5 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-sm border"
                                        style={{ backgroundColor: `${status.color}15`, color: status.color, borderColor: `${status.color}30` }}
                                    >
                                        <StatusIcon size={12} strokeWidth={3} />
                                        {status.label}
                                    </div>
                                </div>

                                {/* Items */}
                                <div className="text-xs font-medium tracking-wide text-[var(--text-secondary)] mb-4 relative z-10 leading-relaxed bg-[var(--background)] p-3 rounded-[1rem] border border-[var(--border)]">
                                    {order.items.map((item, idx) => (
                                        <span key={idx} className="inline-block">
                                            <strong className="text-[var(--text-primary)]">{item.quantity}×</strong> {item.name}
                                            {idx < order.items.length - 1 && <span className="text-[var(--border)] mx-1">|</span>}
                                        </span>
                                    ))}
                                </div>

                                {/* Footer */}
                                <div className="flex items-center justify-between pt-4 border-t border-[var(--border)] relative z-10">
                                    <div className="flex items-center gap-3">
                                        <span className="text-[10px] font-bold tracking-wider text-[var(--text-muted)] uppercase bg-[var(--background)] px-2 py-1 rounded-md border border-[var(--border)]">{formatDate(order.created_at)}</span>
                                        <span className="font-bold text-base text-[var(--primary)] font-drama" dir="ltr">{order.total} DZD</span>
                                    </div>

                                    {order.status === 'delivered' && (
                                        <button className="flex items-center gap-1.5 px-4 py-2 bg-[var(--primary)] text-white rounded-full text-[11px] font-bold uppercase tracking-wider transition-all hover:bg-[var(--primary-dark)] shadow-[var(--shadow-sm)] hover:scale-105 active:scale-95">
                                            <RotateCcw size={14} />
                                            إعادة الطلب
                                        </button>
                                    )}

                                    {order.status === 'cooking' && (
                                        <Link href="/" className="flex items-center gap-1 text-[var(--warning)] text-[11px] font-bold uppercase tracking-wider bg-[var(--warning)]/10 px-3 py-2 rounded-full border border-[var(--warning)]/20 hover:bg-[var(--warning)]/20 transition-colors">
                                            <span>تتبع التوصيل</span>
                                            <ArrowRight size={14} />
                                        </Link>
                                    )}
                                </div>
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}
