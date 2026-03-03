'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import { Timer, ArrowLeft } from 'lucide-react'

interface FlashDeal {
    id: string
    title: string
    discount_percent: number
    restaurant_name: string
    image_url: string
    ends_at: string
}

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
        const calculateTimeLeft = () => {
            const now = new Date().getTime()
            const end = new Date(deal.ends_at).getTime()
            return Math.max(0, Math.floor((end - now) / 1000))
        }

        setTimeLeft(calculateTimeLeft())

        const timer = setInterval(() => {
            const remaining = calculateTimeLeft()
            setTimeLeft(remaining)
            if (remaining <= 0) clearInterval(timer)
        }, 1000)

        return () => clearInterval(timer)
    }, [deal.ends_at])

    if (timeLeft <= 0) return null

    return (
        <button
            onClick={onClick}
            className="snap-center shrink-0 w-[85%] max-w-[320px] rounded-[2rem] relative overflow-hidden cursor-pointer group shadow-[var(--shadow-md)] transition-transform duration-500 hover:-translate-y-2 hover:shadow-[var(--shadow-lg)]"
        >
            {/* Background Image */}
            <div className="relative h-[180px] w-full">
                <Image
                    src={deal.image_url}
                    alt={deal.title}
                    fill
                    className="object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent transition-opacity duration-300 group-hover:opacity-90" />
            </div>

            {/* Badge Overlay */}
            <div className="absolute top-4 right-4 bg-[var(--warning)] px-3 py-1.5 rounded-full shadow-lg border border-white/10">
                <span className="text-white text-xs font-bold tracking-wider">
                    {deal.discount_percent}% خصم
                </span>
            </div>

            {/* Content overlay */}
            <div className="absolute bottom-0 left-0 right-0 p-5 text-white text-right">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-[12px] font-medium opacity-90 tracking-wide text-[var(--primary-light)]">
                        {deal.restaurant_name}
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
}

export function FlashDealsCarousel({ deals }: FlashDealsCarouselProps) {
    return (
        <section className="pt-6 pb-4">
            <div className="flex items-center justify-between px-6 mb-4">
                <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)] relative inline-block">
                    عروض النخبة الذكية
                    <span className="absolute -bottom-1 left-0 right-0 h-1 bg-[var(--primary-soft)] rounded-full hidden" />
                </h2>
                <button className="text-[11px] font-bold text-[var(--primary)] uppercase tracking-wider flex items-center gap-1 group">
                    عرض الكل
                    <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
                </button>
            </div>

            <div className="flex overflow-x-auto snap-x snap-mandatory px-6 gap-4 no-scrollbar pb-4 pt-1">
                {deals.map((deal, i) => (
                    <FlashDealCard key={deal.id || i} deal={deal} />
                ))}
            </div>
        </section>
    )
}

// Sample data for demo
export const sampleFlashDeals: FlashDeal[] = [
    {
        id: '1',
        title: 'وجبة مجانية مع كل طلبين',
        discount_percent: 50,
        restaurant_name: 'شاورما ريم',
        image_url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC553dAEcK3J5lFBMoTnb5ZDcjR6TkYfLOzz0lutJSbx-lkteTI_eojDwxqJwD2-MTENw1_-D7JEya197RMlhmT1SwHaYRooTrEuqmjI4dPUxMisDtLlP-zdjjGDHVHc6Mr8Kw0OqUxgu0--EUcGkJ1O4T2rZi2mBSEpfDJR2eEXXWf8aOrF8D9GU81Lxtw5hgRdN15fVfLZrGvPmiaT9TlVFvuwWuYseWCAxyh8uhLR_B3IRRJvFUdOp6ZwriutXlR-GXwZklIyuQ',
        ends_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    },
    {
        id: '2',
        title: 'توصيل مجاني للطلبات الكبيرة',
        discount_percent: 100,
        restaurant_name: 'ساكورا سوشي',
        image_url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC2R9pOrWT8eoFkaTCbIDRakRDFYhTu28S7Al4ANeaIwnWETtEfmq7jJuNTPCVS6yq6KpM-xu_shFTM-iEJXB6VViB0K8VSPpOe9a7SI3QL0_Aq74CuQH4WpHBlFXnsvEhVP_FAXcDT3UfiMH-b9k-VqEKhaa8dgw7HQChh4sHfZZgo5KW5sfoTrsyRE2Rv-zL29hUMspPmiv4ZYURQp2iQWYUfUg8fVSCyUNUAAuOg2gDwvoDzoELc3yQFfpaNKgr0kcdedqQZ_S0',
        ends_at: new Date(Date.now() + 45 * 60 * 1000).toISOString(),
    },
]
