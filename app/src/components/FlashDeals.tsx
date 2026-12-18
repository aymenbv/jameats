'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Timer, ArrowLeft } from 'lucide-react'
import { getFlashDealHref } from '@/lib/api/client'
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
    const [timeLeft, setTimeLeft] = useState<number | null>(null)

    useEffect(() => {
        const end = new Date(deal.ends_at).getTime()
        const tick = () => {
            const remaining = Number.isFinite(end)
                ? Math.max(0, Math.floor((end - Date.now()) / 1000))
                : 0
            setTimeLeft(remaining)
        }

        tick()
        const intervalId = window.setInterval(tick, 1000)
        return () => window.clearInterval(intervalId)
    }, [deal.ends_at])

    if (timeLeft !== null && timeLeft <= 0) return null

    const title = deal.title_ar || deal.title
    const discountPercent =
        Number.isFinite(deal.discount_percent) && deal.discount_percent > 0
            ? Math.min(100, Math.round(deal.discount_percent))
            : 0
    const displaySeconds = timeLeft ?? 0
    const itemCount =
        deal.scope === 'items' && Array.isArray(deal.items) ? deal.items.length : 0
    const hasScarcity = typeof deal.remaining_quantity === 'number'

    return (
        <Link
            href={getFlashDealHref(deal.restaurant_id, deal.id)}
            onClick={onClick}
            className="snap-center shrink-0 w-[85%] max-w-[320px] rounded-[2rem] relative overflow-hidden cursor-pointer group shadow-[var(--shadow-md)] transition-transform duration-500 hover:-translate-y-2 hover:shadow-[var(--shadow-lg)] block"
        >
            {/* Background Image */}
            <div className="relative h-[180px] w-full">
                {deal.image_url ? (
                    <Image
                        src={deal.image_url}
                        alt={title}
                        fill
                        className="object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                    />
                ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-[var(--primary)]/40 via-[var(--primary-soft)] to-black/70" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent transition-opacity duration-300 group-hover:opacity-90" />
            </div>

            {/* Badge Overlay */}
            {discountPercent > 0 && (
                <div className="absolute top-4 end-4 bg-[var(--warning-strong)] px-3 py-1.5 rounded-full shadow-lg border border-white/10">
                    <span className="text-white text-xs font-bold">
                        {discountPercent}% خصم
                    </span>
                </div>
            )}

            {/* Content overlay */}
            <div className="absolute inset-x-0 bottom-0 p-5 text-white text-start">
                <div className="flex items-center justify-between gap-2 mb-2">
                    {deal.restaurant_name ? (
                        <span className="text-[12px] font-medium text-[var(--primary-light)] truncate">
                            {deal.restaurant_name}
                        </span>
                    ) : (
                        <span />
                    )}
                    <span className="shrink-0 text-[11px] font-mono text-white flex items-center gap-1.5 bg-black/40 backdrop-blur-md px-2 py-1 rounded-lg border border-white/20">
                        <Timer size={12} className="text-[var(--primary-light)]" aria-hidden="true" />
                        <span className="tabular-nums">{formatTime(displaySeconds)}</span>
                    </span>
                </div>
                {(itemCount > 0 || hasScarcity) && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        {itemCount > 0 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20">
                                {itemCount} منتجات
                            </span>
                        )}
                        {hasScarcity && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--warning-strong)]/85 border border-white/20">
                                متبقي {deal.remaining_quantity}
                            </span>
                        )}
                    </div>
                )}
                <p className="text-lg sm:text-xl font-bold font-drama italic leading-tight group-hover:text-[var(--primary-light)] transition-colors break-words">
                    {title}
                </p>
            </div>
        </Link>
    )
}

interface FlashDealsCarouselProps {
    deals: FlashDeal[]
    onViewAll?: () => void
}

export function FlashDealsCarousel({ deals, onViewAll }: FlashDealsCarouselProps) {
    if (deals.length === 0) return null

    return (
        <section className="pt-6 pb-4">
            <div className="flex items-center justify-between gap-3 px-6 mb-4">
                <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)] relative inline-block">
                    عروض النخبة الذكية
                    <span className="absolute -bottom-1 inset-x-0 h-1 bg-[var(--primary-soft)] rounded-full hidden" />
                </h2>
                <button
                    type="button"
                    onClick={onViewAll}
                    disabled={!onViewAll}
                    className="shrink-0 text-[11px] font-bold text-[var(--primary)] uppercase flex items-center gap-1 group disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                >
                    عرض الكل
                    <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" aria-hidden="true" />
                </button>
            </div>

            <div className="flex overflow-x-auto snap-x snap-mandatory px-6 gap-4 no-scrollbar pb-4 pt-1">
                {deals.map((deal) => (
                    <FlashDealCard key={deal.id} deal={deal} />
                ))}
            </div>
        </section>
    )
}
