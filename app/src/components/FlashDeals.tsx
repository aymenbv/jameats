'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Timer, ArrowLeft } from 'lucide-react'
import { getRestaurantHref } from '@/lib/api/client'
import type { FlashDeal } from '@/lib/types'

interface FlashDealCardProps {
    deal: FlashDeal
    onClick?: () => void
}

function formatTime(seconds: number): string {
    const hrs = Math.floor(seconds / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    const secs = seconds % 60
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

export function FlashDealCard({ deal, onClick }: FlashDealCardProps) {
    const [timeLeft, setTimeLeft] = useState(0)

    useEffect(() => {
        const tick = () => {
            const now = new Date().getTime()
            const end = new Date(deal.ends_at).getTime()
            const remaining = Math.max(0, Math.floor((end - now) / 1000))
            setTimeLeft(remaining)
            if (remaining <= 0) clearInterval(intervalId)
        }

        const initialId = window.setTimeout(tick, 0)
        const intervalId = window.setInterval(tick, 1000)

        return () => {
            clearTimeout(initialId)
            clearInterval(intervalId)
        }
    }, [deal.ends_at])

    if (timeLeft <= 0) return null

    return (
        <button
            type="button"
            onClick={onClick}
            className="snap-center shrink-0 w-[85%] max-w-[320px] rounded-[2rem] relative overflow-hidden cursor-pointer group shadow-[var(--shadow-md)] transition-transform duration-500 hover:-translate-y-2 hover:shadow-[var(--shadow-lg)]"
        >
            {/* Background Image */}
            <div className="relative h-[180px] w-full">
                {deal.image_url ? (
                    <Image
                        src={deal.image_url}
                        alt={deal.title}
                        fill
                        className="object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                    />
                ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-[var(--primary)]/40 via-[var(--primary-soft)] to-black/70" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent transition-opacity duration-300 group-hover:opacity-90" />
            </div>

            {/* Badge Overlay */}
            <div className="absolute top-4 right-4 bg-[var(--warning-strong)] px-3 py-1.5 rounded-full shadow-lg border border-white/10">
                <span className="text-white text-xs font-bold">
                    {deal.discount_percent}% خصم
                </span>
            </div>

            {/* Content overlay */}
            <div className="absolute bottom-0 left-0 right-0 p-5 text-white text-right">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-[12px] font-medium opacity-90 text-[var(--primary-light)]">
                        {deal.restaurant_name || ''}
                    </span>
                    <span className="text-[11px] font-mono opacity-90 flex items-center gap-1.5 bg-black/40 backdrop-blur-md px-2 py-1 rounded-lg border border-white/20">
                        <Timer size={12} className="text-[var(--primary)]" />
                        <span className="tabular-nums">{formatTime(timeLeft)}</span>
                    </span>
                </div>
                <p className="text-xl font-bold font-drama italic leading-tight group-hover:text-[var(--primary-light)] transition-colors">
                    {deal.title}
                </p>
            </div>
        </button>
    )
}

interface FlashDealsCarouselProps {
    deals: FlashDeal[]
    onViewAll?: () => void
}

export function FlashDealsCarousel({ deals, onViewAll }: FlashDealsCarouselProps) {
    const router = useRouter()

    if (deals.length === 0) return null

    return (
        <section className="pt-6 pb-4">
            <div className="flex items-center justify-between px-6 mb-4">
                <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)] relative inline-block">
                    عروض النخبة الذكية
                    <span className="absolute -bottom-1 left-0 right-0 h-1 bg-[var(--primary-soft)] rounded-full hidden" />
                </h2>
                <button
                    type="button"
                    onClick={onViewAll}
                    disabled={!onViewAll}
                    className="text-[11px] font-bold text-[var(--primary)] uppercase flex items-center gap-1 group disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    عرض الكل
                    <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
                </button>
            </div>

            <div className="flex overflow-x-auto snap-x snap-mandatory px-6 gap-4 no-scrollbar pb-4 pt-1">
                {deals.map((deal) => (
                    <FlashDealCard
                        key={deal.id}
                        deal={deal}
                        onClick={() => router.push(getRestaurantHref(deal.restaurant_id))}
                    />
                ))}
            </div>
        </section>
    )
}
