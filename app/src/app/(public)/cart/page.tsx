'use client'

import { useCartStore } from '@/lib/stores'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { ArrowRight, ShoppingBag, Plus, Minus, ReceiptText } from 'lucide-react'

export default function CartPage() {
    const { items, updateQuantity, getTotal } = useCartStore()
    const total = getTotal()
    const deliveryFee = 200
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-item',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.1, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [items.length]) // Re-run if items go from 0 to >0

    if (items.length === 0) {
        return (
            <div ref={containerRef} className="min-h-screen flex flex-col items-center justify-center p-8 text-center pb-28 bg-[var(--background)]">
                <div className="animate-item w-32 h-32 bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] flex items-center justify-center mb-6 shadow-[var(--shadow-sm)]">
                    <ShoppingBag size={48} className="text-[var(--text-muted)]" strokeWidth={1} />
                </div>
                <h2 className="animate-item text-3xl font-bold font-drama italic tracking-tight mb-2">سلتك فارغة</h2>
                <p className="animate-item text-[var(--text-muted)] text-sm font-medium tracking-wide mb-10">المذاق الرفيع في انتظارك، تصفح قوائمنا النخبوية.</p>
                <Link href="/" className="animate-item btn-primary text-sm uppercase tracking-widest w-full max-w-xs shadow-[var(--shadow-md)]">
                    اكتشف المطاعم
                </Link>
            </div>
        )
    }

    return (
        <div ref={containerRef} className="min-h-screen pb-28 bg-[var(--background)]">
            {/* Header (Cinematic) */}
            <div className="sticky top-0 z-30 glass px-6 py-5 border-b border-[var(--border-light)] transform-gpu animate-item">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/" className="p-2.5 rounded-full bg-[var(--background)] border border-[var(--border)] transition-colors hover:bg-[var(--surface)] shadow-sm">
                            <ArrowRight size={20} className="text-[var(--text-primary)]" />
                        </Link>
                        <div>
                            <h1 className="text-xl font-bold font-drama tracking-tight">قائمة مشترياتك</h1>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">{items.length} أصناف</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Cart Items */}
            <div className="px-6 py-6 space-y-4">
                {items.map((item) => (
                    <div key={item.menu_item_id} className="animate-item card p-4 flex gap-4 items-center group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--border-light)]">
                        {item.menu_item?.image_url && (
                            <div className="relative w-20 h-20 rounded-[1.2rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm group-hover:shadow-md transition-shadow">
                                <Image src={item.menu_item.image_url} alt={item.name} fill className="object-cover group-hover:scale-110 transition-transform duration-500" />
                            </div>
                        )}

                        <div className="flex-1 min-w-0 py-1">
                            <h3 className="font-bold text-base tracking-tight truncate group-hover:text-[var(--primary)] transition-colors">{item.name}</h3>
                            <p className="text-[var(--text-muted)] font-medium text-xs mt-1 mb-2">{item.price_da} دج للقطعة</p>
                            <p className="text-[var(--text-primary)] font-bold text-sm tracking-wide">{(item.price_da * item.quantity).toLocaleString()} دج</p>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex flex-col items-center justify-between h-20 bg-[var(--background)] rounded-full p-1.5 border border-[var(--border)]">
                            <button
                                onClick={() => updateQuantity(item.menu_item_id, item.quantity + 1)}
                                className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--primary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm"
                            >
                                <Plus size={14} strokeWidth={3} />
                            </button>
                            <span className="font-bold text-sm text-[var(--text-primary)]">{item.quantity}</span>
                            <button
                                onClick={() => updateQuantity(item.menu_item_id, item.quantity - 1)}
                                className="w-7 h-7 rounded-full bg-[var(--surface)] text-[var(--text-secondary)] flex items-center justify-center border border-[var(--border)] transition-transform active:scale-95 shadow-sm"
                            >
                                <Minus size={14} strokeWidth={3} />
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            {/* Summary */}
            <div className="px-6 py-4 animate-item">
                <div className="card p-6 bg-[var(--surface)] border-[var(--border)] relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[var(--primary-soft)] rounded-full blur-3xl -z-10" />

                    <div className="flex items-center gap-2 mb-6 pb-4 border-b border-[var(--border)]">
                        <ReceiptText size={20} className="text-[var(--primary)]" />
                        <span className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-widest">تفاصيل الفاتورة الدقيقة</span>
                    </div>

                    <div className="space-y-4 mb-6 relative z-10">
                        <div className="flex justify-between text-sm font-medium text-[var(--text-secondary)]">
                            <span>القيمة الإجمالية للأصناف</span>
                            <span className="tracking-wide">{total.toLocaleString()} دج</span>
                        </div>
                        <div className="flex justify-between text-sm font-medium text-[var(--text-secondary)]">
                            <span>خدمة التوصيل القياسية</span>
                            <span className="tracking-wide">{deliveryFee.toLocaleString()} دج</span>
                        </div>
                    </div>

                    <div className="p-4 bg-[var(--background)] rounded-[1rem] border border-[var(--border)] flex justify-between items-center relative z-10 transition-colors hover:border-[var(--primary-light)]">
                        <span className="font-bold text-sm tracking-wide">الإجمالي المستحق</span>
                        <span className="text-2xl font-bold font-drama italic text-[var(--primary)] text-left" dir="ltr">{(total + deliveryFee).toLocaleString()} DZD</span>
                    </div>
                </div>
            </div>

            {/* Checkout Button */}
            <div className="px-6 py-4 animate-item">
                <button className="w-full btn-primary py-4 text-sm uppercase tracking-widest shadow-[var(--shadow-lg)]">
                    تأكيد الطلب
                </button>
            </div>
        </div>
    )
}
