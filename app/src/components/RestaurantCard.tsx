'use client'

import Image from 'next/image'
import Link from 'next/link'
import { Star, Clock, Heart } from 'lucide-react'
import type { Restaurant } from '@/lib/supabase'

interface RestaurantCardProps {
    restaurant: Restaurant & {
        rating?: number
        review_count?: number
        cuisine?: string
        price_level?: number
        pickup_time?: number
        tags?: string[]
        image_url?: string
    }
}

export function RestaurantCard({ restaurant }: RestaurantCardProps) {
    const {
        id,
        name,
        is_active,
        rating = 4.5,
        review_count = 100,
        cuisine = 'متنوع',
        pickup_time = 15,
        image_url = 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg',
    } = restaurant

    return (
        <Link href={`/restaurant/${id}`} className="block">
            <div className="card group overflow-hidden bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] transition-all duration-500 hover:shadow-[var(--shadow-lg)] hover:-translate-y-1">
                {/* Image Area */}
                <div className="relative h-[200px] w-full overflow-hidden rounded-[1.8rem] m-1">
                    <Image
                        src={image_url}
                        alt={name}
                        fill
                        className="object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                    />

                    {/* Dark gradient overlay at bottom for contrast */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/10 transition-opacity duration-300 group-hover:opacity-80" />

                    {/* Status */}
                    {!is_active && (
                        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-10">
                            <span className="bg-[var(--surface)] text-[var(--text-primary)] px-4 py-1.5 rounded-full text-xs font-bold shadow-lg tracking-wider">
                                مغلق حالياً
                            </span>
                        </div>
                    )}

                    {/* Favorite Button */}
                    <button
                        className="absolute top-4 left-4 p-2.5 rounded-full bg-black/20 backdrop-blur-md text-white transition-all duration-300 hover:bg-black/40 hover:scale-110 active:scale-95 z-20"
                        onClick={(e) => { e.preventDefault() }}
                    >
                        <Heart size={18} strokeWidth={2.5} />
                    </button>

                    {/* Embedded Time Badge */}
                    <div className="absolute bottom-4 right-4 bg-[var(--surface)]/95 backdrop-blur-md px-3 py-1.5 rounded-[1rem] flex items-center gap-1.5 shadow-lg border border-[var(--border)] z-20">
                        <Clock size={14} className="text-[var(--text-secondary)]" />
                        <span className="text-[11px] font-bold text-[var(--text-primary)]">{pickup_time} دقيقة</span>
                    </div>
                </div>

                {/* Info Area */}
                <div className="p-5 pt-4">
                    <div className="flex items-start justify-between mb-2">
                        <div>
                            <h3 className="font-bold text-[18px] text-[var(--text-primary)] font-drama tracking-tight leading-none mb-1.5 group-hover:text-[var(--primary)] transition-colors">
                                {name}
                            </h3>
                            <p className="text-[13px] text-[var(--text-muted)] font-medium">
                                {cuisine}
                            </p>
                        </div>
                        <div className="flex flex-col items-end">
                            <div className="flex items-center gap-1 bg-[var(--background)] px-2 py-1 rounded-[0.8rem] border border-[var(--border)]">
                                <Star size={14} className="text-[#CC5833] fill-[#CC5833]" />
                                <span className="text-xs font-bold text-[var(--text-primary)]">{rating.toFixed(1)}</span>
                            </div>
                            <span className="text-[10px] text-[var(--text-muted)] mt-1 font-medium">
                                {review_count > 1000 ? `${(review_count / 1000).toFixed(1)}k` : review_count} تقييم
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </Link>
    )
}

// Sample restaurants for demo
export const sampleRestaurants: (RestaurantCardProps['restaurant'])[] = [
    {
        id: '1',
        name: 'شاورما ريم',
        owner_id: 'owner1',
        username: 'shawarma-reem',
        is_active: true,
        is_verified: true,
        rating: 4.8,
        review_count: 1250,
        cuisine: 'شاورما دجاج ولحم بالبهارات الخاصة',
        price_level: 2,
        pickup_time: 15,
        image_url: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    },
    {
        id: '2',
        name: 'ساكورا سوشي',
        owner_id: 'owner2',
        username: 'sakura-sushi',
        is_active: true,
        is_verified: true,
        rating: 4.6,
        review_count: 890,
        cuisine: 'المطبخ الياباني المعاصر',
        price_level: 3,
        pickup_time: 25,
        image_url: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?q=80&w=1000&auto=format&fit=crop',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    }
]
