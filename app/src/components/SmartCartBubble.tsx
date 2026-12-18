'use client'

import { useOrderTrackingStore, useCartStore } from '@/lib/stores'
import { fetchOrderById, subscribeOrderEvents } from '@/lib/api/client'
import { useState, useRef, useEffect, useCallback } from 'react'
import { motion, useAnimation, useMotionValue, type PanInfo } from 'framer-motion'
import gsap from 'gsap'
import { ChefHat, CheckCircle2, ShoppingBag, X, Clock, MapPin, ReceiptText, Phone } from 'lucide-react'
import { useRouter } from 'next/navigation'

interface SmartCartBubbleProps {
    className?: string
}

export function SmartCartBubble({ className = '' }: SmartCartBubbleProps) {
    const { activeOrder, setActiveOrder, clearActiveOrder } = useOrderTrackingStore()
    const { getItemCount } = useCartStore()
    const itemCount = getItemCount()
    const router = useRouter()

    const [mounted, setMounted] = useState(false)
    const [isExpanded, setIsExpanded] = useState(false)
    const [isDragging, setIsDragging] = useState(false)

    useEffect(() => {
        const timer = window.setTimeout(() => setMounted(true), 0)
        return () => clearTimeout(timer)
    }, [])

    // Framer motion drag state
    const controls = useAnimation()
    const x = useMotionValue(0)
    const y = useMotionValue(0)

    // GSAP refs for modal
    const modalRef = useRef<HTMLDivElement>(null)
    const overlayRef = useRef<HTMLDivElement>(null)
    const contentRef = useRef<HTMLDivElement>(null)
    const dragTimeoutRef = useRef<number | undefined>(undefined)

    // Clear drag release timer on unmount.
    useEffect(() => {
        return () => {
            clearTimeout(dragTimeoutRef.current)
        }
    }, [])

    // Subscribe to live order updates while the tracked order is non-terminal.
    const activeOrderId = activeOrder?.order.id
    const activeOrderStatus = activeOrder?.order.status

    useEffect(() => {
        if (!activeOrderId || activeOrderStatus === 'delivered' || activeOrderStatus === 'cancelled') {
            return
        }

        return subscribeOrderEvents(
            { kind: 'order', id: activeOrderId },
            (ev) => {
                if (ev.order) setActiveOrder(ev.order)
            },
            () => {
                fetchOrderById(activeOrderId)
                    .then((r) => setActiveOrder(r.order))
                    .catch(() => {})
            }
        )
    }, [activeOrderId, activeOrderStatus, setActiveOrder])

    // Snap to edge logic
    const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
        clearTimeout(dragTimeoutRef.current)
        dragTimeoutRef.current = window.setTimeout(() => setIsDragging(false), 100) // Delay to prevent click on drag release

        const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 400
        const bubbleSize = 64 // 16rem = 64px approx
        const snapThreshold = screenWidth / 2

        if (info.point.x > snapThreshold) {
            // Snap to right edge
            controls.start({ x: 0, transition: { type: 'spring', stiffness: 300, damping: 20 } })
        } else {
            // Snap to left edge
            controls.start({ x: -(screenWidth - bubbleSize - 40), transition: { type: 'spring', stiffness: 300, damping: 20 } })
        }
    }

    // Modal entrance animations
    useEffect(() => {
        if (!isExpanded) return

        const ctx = gsap.context(() => {
            gsap.fromTo(overlayRef.current,
                { opacity: 0 },
                { opacity: 1, duration: 0.4, ease: 'power3.out' }
            )

            gsap.fromTo(modalRef.current,
                { y: '100%', scale: 0.95, opacity: 0 },
                { y: '0%', scale: 1, opacity: 1, duration: 0.6, ease: 'power3.out' }
            )

            if (contentRef.current) {
                gsap.fromTo(contentRef.current.children,
                    { y: 20, opacity: 0 },
                    { y: 0, opacity: 1, duration: 0.5, stagger: 0.08, ease: 'power3.out', delay: 0.2 }
                )
            }
        })

        return () => ctx.revert()
    }, [isExpanded])

    const closeAnimations = useCallback((onComplete: () => void) => {
        const ctx = gsap.context(() => {
            gsap.to(overlayRef.current, { opacity: 0, duration: 0.3, ease: 'power2.inOut' })
            gsap.to(modalRef.current, { y: '100%', scale: 0.95, opacity: 0, duration: 0.4, ease: 'power2.inOut', onComplete })
        })
        return () => ctx.revert()
    }, [])

    const handleCloseModal = useCallback(() => {
        closeAnimations(() => setIsExpanded(false))
    }, [closeAnimations])

    const handleCloseRecord = () => {
        closeAnimations(() => {
            setIsExpanded(false)
            clearActiveOrder()
        })
    }

    useEffect(() => {
        if (!isExpanded) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') handleCloseModal()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [isExpanded, handleCloseModal])

    const handleClick = () => {
        if (isDragging) return

        if (activeOrder) {
            setIsExpanded(true)
        } else {
            router.push('/cart')
        }
    }

    // Avoid rendering on server to prevent Hydration Mismatch for persisted stores
    if (!mounted) return null

    // Setup Ring properties if active order
    let progress = 0
    const radius = 26
    const circumference = 2 * Math.PI * radius
    let strokeDashoffset = circumference

    if (activeOrder) {
        progress = activeOrder.progress
        strokeDashoffset = circumference - (progress / 100) * circumference
    }

    const getStatusColor = () => {
        if (!activeOrder) return 'var(--text-primary)'
        if (activeOrder.order.status === 'cancelled') return '#ef4444'
        if (progress <= 25) return '#3b82f6'
        if (progress <= 75) return '#CC5833'
        return '#22c55e'
    }

    const getStatusText = () => {
        if (!activeOrder) return ''
        switch (activeOrder.order.status) {
            case 'pending': return 'في الانتظار...'
            case 'accepted': return 'المطعم يجهز طلبك'
            case 'cooking': return 'قيد التحضير'
            case 'ready': return 'الطلب جاهز!'
            case 'delivered': return 'تم التسليم'
            case 'cancelled': return 'تم إلغاء الطلب'
            default: return activeOrder.order.status
        }
    }

    return (
        <>
            {/* Draggable Bubble */}
            {!isExpanded && (
                <motion.div
                    data-testid="smart-cart-bubble"
                    drag
                    dragMomentum={false}
                    onDragStart={() => setIsDragging(true)}
                    onDragEnd={handleDragEnd}
                    animate={controls}
                    style={{ x, y }}
                    className={`fixed bottom-[100px] right-5 z-[60] hover-lift touch-none cursor-grab active:cursor-grabbing ${className}`}
                >
                    <button
                        type="button"
                        onClick={handleClick}
                        aria-label={
                            activeOrder
                                ? `تتبع الطلب رقم ${activeOrder.order.order_number}`
                                : `عرض السلة (${itemCount} عنصر)`
                        }
                        className="relative w-16 h-16 rounded-full bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border)] shadow-[var(--shadow-lg)] shadow-black/20 flex items-center justify-center transition-all duration-300 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                    >
                        {/* Progress Ring (Only if active order) */}
                        {activeOrder && (
                            <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 60 60">
                                <circle cx="30" cy="30" r={radius} fill="none" stroke="var(--border-light)" strokeWidth="2.5" />
                                <circle
                                    cx="30" cy="30" r={radius}
                                    fill="none"
                                    stroke={getStatusColor()}
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={strokeDashoffset}
                                    className="transition-all duration-1000 ease-out"
                                />
                            </svg>
                        )}

                        {/* Icon */}
                        <span className="relative z-10 transition-transform duration-300 group-hover:scale-110 pointer-events-none">
                            {activeOrder ? (
                                activeOrder.order.status === 'ready' || activeOrder.order.status === 'delivered' ? (
                                    <CheckCircle2 size={24} color={getStatusColor()} />
                                ) : activeOrder.order.status === 'cancelled' ? (
                                    <X size={24} color={getStatusColor()} />
                                ) : (
                                    <ChefHat size={24} color={getStatusColor()} />
                                )
                            ) : (
                                <ShoppingBag size={24} className="text-[var(--text-primary)]" />
                            )}
                        </span>

                        {/* Ping Animation for Ready state */}
                        {activeOrder && activeOrder.order.status === 'ready' && (
                            <span className="absolute inset-0 rounded-full animate-ping opacity-20 pointer-events-none" style={{ backgroundColor: getStatusColor() }} />
                        )}

                        {/* Badges */}
                        {activeOrder ? (
                            <span className="absolute -top-1 -left-1 bg-[var(--text-primary)] text-[var(--background)] text-[11px] font-bold px-1.5 py-0.5 rounded-full shadow-md border border-[var(--border)] pointer-events-none">
                                #{activeOrder.order.order_number}
                            </span>
                        ) : (
                            itemCount > 0 && (
                                <span className="absolute -top-1 -right-1 h-5 w-5 bg-[var(--primary)] text-white text-[11px] font-bold rounded-full flex items-center justify-center shadow-md border border-[var(--surface)] pointer-events-none">
                                    {itemCount > 9 ? '9+' : itemCount}
                                </span>
                            )
                        )}
                    </button>
                </motion.div>
            )}

            {/* Expanded Cinematic Modal (Only applies if there's an active order) */}
            {isExpanded && activeOrder && (
                <div
                    ref={overlayRef}
                    className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-md"
                    onClick={handleCloseModal}
                    role="dialog"
                    aria-modal="true"
                    aria-label="تتبع الطلب"
                >
                    <div
                        ref={modalRef}
                        className="w-full max-w-lg bg-[var(--surface)] text-[var(--text-primary)] sm:rounded-[2.5rem] rounded-t-[2.5rem] p-6 sm:p-8 border border-[var(--border)] shadow-[var(--shadow-lg)] relative overflow-hidden"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Close button */}
                        <button
                            type="button"
                            onClick={handleCloseModal}
                            aria-label="إغلاق نافذة تتبع الطلب"
                            className="absolute top-6 left-6 p-2 rounded-full bg-[var(--background)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors z-20"
                        >
                            <X size={18} />
                        </button>

                        <div ref={contentRef} className="relative z-10">
                            {/* Header */}
                            <div className="text-center mb-8">
                                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[var(--background)] border border-[var(--border)] mb-4 shadow-[var(--shadow-sm)]">
                                    {activeOrder.order.status === 'ready' || activeOrder.order.status === 'delivered' ? (
                                        <CheckCircle2 size={32} color={getStatusColor()} />
                                    ) : activeOrder.order.status === 'cancelled' ? (
                                        <X size={32} color={getStatusColor()} />
                                    ) : (
                                        <ChefHat size={32} color={getStatusColor()} />
                                    )}
                                </div>
                                <h2 className="text-3xl font-bold font-drama italic tracking-tight mb-2">
                                    {getStatusText()}
                                </h2>
                                <p className="text-sm font-bold tracking-widest uppercase text-[var(--text-muted)]">
                                    طلب رقم #{activeOrder.order.order_number}
                                </p>
                            </div>

                            {/* Cinematic Progress */}
                            <div className="mb-8">
                                <div className="flex justify-between text-[11px] font-bold mb-3 tracking-widest uppercase text-[var(--text-muted)]">
                                    <span>تقدم التحضير الملكي</span>
                                    <span style={{ color: getStatusColor() }}>{progress}%</span>
                                </div>
                                <div className="h-1.5 bg-[var(--background)] rounded-full overflow-hidden relative border border-[var(--border-light)]">
                                    {/* Glow track */}
                                    <div
                                        className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-transparent via-white/50 to-transparent w-full opacity-30"
                                        style={{ transform: `translateX(-${100 - progress}%)` }}
                                    />
                                    <div
                                        className="h-full rounded-full transition-all duration-1000 ease-out relative shadow-[0_0_10px_rgba(0,0,0,0.1)]"
                                        style={{ width: `${progress}%`, backgroundColor: getStatusColor() }}
                                    />
                                </div>
                            </div>

                            {/* Info Grid */}
                            <div className="grid grid-cols-2 gap-4 mb-8">
                                {activeOrder.estimatedMinutes > 0 && (
                                    <div className="bg-[var(--background)] p-4 rounded-[1.2rem] border border-[var(--border)] flex flex-col justify-center items-center text-center gap-2 shadow-[var(--shadow-sm)]">
                                        <div className="p-2 rounded-full bg-[var(--surface)] text-[var(--warning)]">
                                            <Clock size={16} />
                                        </div>
                                        <div>
                                            <p className="text-[11px] uppercase font-bold text-[var(--text-muted)] tracking-widest mb-1 mt-1">الوقت المتوقع</p>
                                            <p className="font-bold text-sm font-drama">{activeOrder.estimatedMinutes} دقيقة</p>
                                        </div>
                                    </div>
                                )}
                                <div className="bg-[var(--background)] p-4 rounded-[1.2rem] border border-[var(--border)] flex flex-col justify-center items-center text-center gap-2 shadow-[var(--shadow-sm)]">
                                    <div className="p-2 rounded-full bg-[var(--surface)] text-[var(--primary)]">
                                        <MapPin size={16} />
                                    </div>
                                    <div>
                                        <p className="text-[11px] uppercase font-bold text-[var(--text-muted)] tracking-widest mb-1 mt-1">موقع الاستلام</p>
                                        <p className="font-bold text-sm font-drama">{activeOrder.order.restaurant_name || 'المطعم'}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Details Summary */}
                            <div className="bg-[var(--background)] p-5 rounded-[1.2rem] border border-[var(--border)] mb-8 shadow-[var(--shadow-sm)]">
                                <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[var(--border-light)]">
                                    <ReceiptText size={16} className="text-[var(--text-secondary)]" />
                                    <span className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">تفاصيل الفاتورة النخبوية</span>
                                </div>
                                <div className="space-y-3 mb-4">
                                    {activeOrder.order.items.map((item, idx) => (
                                        <div key={idx} className="flex justify-between items-center text-sm">
                                            <div className="flex items-center gap-3">
                                                <span className="text-[var(--background)] font-bold text-[11px] bg-[var(--text-primary)] w-6 h-6 flex items-center justify-center rounded-md">
                                                    {item.quantity}x
                                                </span>
                                                <span className="font-bold tracking-wide">{item.name}</span>
                                            </div>
                                            <span className="text-[11px] font-bold text-[var(--text-muted)] font-drama">{item.price_da} دج</span>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex justify-between items-center pt-4 border-t border-[var(--border)]">
                                    <span className="font-bold text-xs uppercase tracking-widest">المبلغ الإجمالي</span>
                                    <span className="text-2xl font-bold font-drama text-[var(--primary)]">{activeOrder.order.total_da} دج</span>
                                </div>
                            </div>

                            {/* Actions */}
                            <div className="flex gap-3">
                                {activeOrder.order.restaurant_phone ? (
                                    <a
                                        href={`tel:${activeOrder.order.restaurant_phone}`}
                                        className="flex-1 btn-primary text-[11px] tracking-widest py-3.5 uppercase rounded-full font-bold flex items-center justify-center gap-2"
                                    >
                                        <Phone size={16} />
                                        الاتصال بمركز المطعم
                                    </a>
                                ) : (
                                    <button
                                        type="button"
                                        disabled
                                        aria-disabled="true"
                                        className="flex-1 btn-primary text-[11px] tracking-widest py-3.5 uppercase rounded-full font-bold flex items-center justify-center gap-2 opacity-50 cursor-not-allowed"
                                    >
                                        <Phone size={16} />
                                        الاتصال بمركز المطعم
                                    </button>
                                )}
                                {(activeOrder.order.status === 'delivered' || activeOrder.order.status === 'cancelled') && (
                                    <button
                                        type="button"
                                        onClick={handleCloseRecord}
                                        className="flex-1 bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] py-3.5 text-[11px] tracking-widest uppercase rounded-full font-bold flex items-center justify-center shadow-sm"
                                    >
                                        إغلاق السجل
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}
