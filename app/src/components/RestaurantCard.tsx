'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { Star, Clock, Heart } from 'lucide-react'
import { getRestaurantHref } from '@/lib/api/client'
import type { Restaurant } from '@/lib/types'
import { useFavoritesStore } from '@/lib/stores'

const emptySubscribe = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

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
        is_open,
        panic_mode,
        rating,
        review_count,
        cuisine,
        pickup_time,
        image_url,
        cover_url,
    } = restaurant

    const mounted = useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot)

    const isFavoriteStored = useFavoritesStore((state) => state.favoriteIds.includes(id))
    const toggleFavorite = useFavoritesStore((state) => state.toggleFavorite)
    const isFavorite = mounted && isFavoriteStored

    const imageSrc = image_url || cover_url || '/icons/icon-192x192.png'
    const isClosed = is_open === false || !is_active
    const isBusy = Boolean(panic_mode)
    const hasRating = typeof rating === 'number' && Number.isFinite(rating)
    const hasReviews = typeof review_count === 'number' && review_count > 0
    const hasPickupTime = typeof pickup_time === 'number' && pickup_time > 0

    return (
        <div className="relative">
            <Link href={getRestaurantHref(id)} className="block">
                <div className="card group overflow-hidden bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] transition-all duration-500 hover:shadow-[var(--shadow-lg)] hover:-translate-y-1">
                    {/* Image Area */}
                    <div className="p-1">
                        <div className="relative h-[200px] w-full overflow-hidden rounded-[1.8rem]">
                            <Image
                                src={imageSrc}
                                alt={name}
                                fill
                                className="object-cover transition-transform duration-700 ease-out group-hover:scale-110"
                            />

                            {/* Dark gradient overlay at bottom for contrast */}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/10 transition-opacity duration-300 group-hover:opacity-80" />

                            {/* Closed overlay */}
                            {isClosed && (
                                <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-10">
                                    <span className="bg-[var(--surface)] text-[var(--error-text)] border border-[var(--error)]/30 px-4 py-1.5 rounded-full text-xs font-bold shadow-lg">
                                        مغلق حالياً
                                    </span>
                                </div>
                            )}

                            {/* Busy (panic mode) badge */}
                            {isBusy && (
                                <div className="absolute top-4 end-4 z-20 bg-[var(--surface)] text-[var(--warning-text)] border border-[var(--warning)]/30 px-3 py-1.5 rounded-full text-[11px] font-bold shadow-lg">
                                    مشغول مؤقتاً
                                </div>
                            )}

                            {/* ETA badge */}
                            <div className="absolute bottom-4 end-4 bg-[var(--surface)] backdrop-blur-md px-3 py-1.5 rounded-[1rem] flex items-center gap-1.5 shadow-lg border border-[var(--border)] z-20">
                                <Clock size={14} className="text-[var(--text-secondary)]" aria-hidden="true" />
                                <span className="text-[11px] font-bold text-[var(--text-primary)]">
                                    {hasPickupTime ? `${pickup_time} دقيقة` : 'قيد التقدير'}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Info Area */}
                    <div className="p-5 pt-3">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h3 className="font-bold text-[18px] text-[var(--text-primary)] font-drama tracking-tight leading-tight mb-1.5 group-hover:text-[var(--primary)] transition-colors break-words">
                                    {name}
                                </h3>
                                {cuisine && (
                                    <p className="text-[13px] text-[var(--text-muted)] font-medium">
                                        {cuisine}
                                    </p>
                                )}
                            </div>
                            {(hasRating || hasReviews) && (
                                <div className="flex flex-col items-end shrink-0">
                                    {hasRating && (
                                        <div className="flex items-center gap-1 bg-[var(--background)] px-2 py-1 rounded-[0.8rem] border border-[var(--border)]">
                                            <Star size={14} className="text-[#CC5833] fill-[#CC5833]" aria-hidden="true" />
                                            <span className="text-xs font-bold text-[var(--text-primary)]">{rating.toFixed(1)}</span>
                                        </div>
                                    )}
                                    {hasReviews && (
                                        <span className="text-[11px] text-[var(--text-muted)] mt-1 font-medium">
                                            {review_count > 1000 ? `${(review_count / 1000).toFixed(1)}k` : review_count} تقييم
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </Link>

            {/* Favorite button as a sibling overlay, not nested inside the link */}
            <button
                type="button"
                onClick={() => toggleFavorite(id)}
                aria-label={isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                aria-pressed={isFavorite}
                className={`absolute top-5 start-5 p-2.5 rounded-full backdrop-blur-md transition-all duration-300 hover:scale-110 active:scale-95 z-30 border border-[var(--border)] shadow-md ${isFavorite
                    ? 'bg-[var(--surface)] text-[var(--primary)]'
                    : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
            >
                <Heart
                    size={18}
                    strokeWidth={2.5}
                    className={isFavorite ? 'fill-current' : ''}
                />
            </button>
        </div>
    )
}
