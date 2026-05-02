'use client'

import { useRef, useEffect, useState } from 'react'
import gsap from 'gsap'
import { Header, Greeting, SearchBar, CategoryFilters } from '@/components/HomeComponents'
import { FlashDealsCarousel, sampleFlashDeals } from '@/components/FlashDeals'
import { RestaurantCard, sampleRestaurants } from '@/components/RestaurantCard'
import { ArrowLeft } from 'lucide-react'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'

// ---------------------------------------------------------------------------
// Restaurant Loading Skeleton
// ---------------------------------------------------------------------------
function RestaurantSkeleton() {
  return (
    <div
      className="bg-[var(--surface)] border border-[var(--border)] rounded-[2rem] overflow-hidden animate-pulse"
      data-testid="restaurant-loading-skeleton"
    >
      {/* Image Skeleton */}
      <div className="h-[200px] w-full bg-[var(--border)] rounded-[1.8rem] m-1" />
      {/* Info Skeleton */}
      <div className="p-5 pt-4 space-y-3">
        <div className="flex items-start justify-between">
          <div className="space-y-2 flex-1">
            <div className="h-5 w-3/4 bg-[var(--border)] rounded-lg" />
            <div className="h-3 w-1/2 bg-[var(--border)] rounded-lg" />
          </div>
          <div className="h-8 w-14 bg-[var(--border)] rounded-[0.8rem]" />
        </div>
      </div>
    </div>
  )
}

export default function HomePage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [firebaseRestaurants, setFirebaseRestaurants] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  // Fetch restaurants from Firebase
  useEffect(() => {
    const fetchRestaurants = async () => {
      try {
        const snapshot = await getDocs(collection(db, 'restaurants'))
        const data = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        setFirebaseRestaurants(data)
      } catch (err) {
        console.error('[HomePage] Failed to fetch restaurants:', err)
        setHasError(true)
      } finally {
        setIsLoading(false)
      }
    }

    fetchRestaurants()
  }, [])

  // Determine which restaurants to display
  const displayRestaurants = firebaseRestaurants.length > 0 ? firebaseRestaurants : sampleRestaurants

  useEffect(() => {
    // Cinematic entrance animation
    const ctx = gsap.context(() => {
      // Set initial state
      gsap.set('.animate-section', { y: 30, opacity: 0 })

      // Staggered reveal
      gsap.to('.animate-section', {
        y: 0,
        opacity: 1,
        duration: 0.8,
        stagger: 0.1,
        ease: 'power3.out',
        delay: 0.1
      })
    }, containerRef)

    return () => ctx.revert()
  }, [])

  return (
    <div ref={containerRef} className="min-h-screen pb-28 max-w-7xl mx-auto">
      <div className="animate-section">
        <Header userName="أحمد" location="الجزائر، القصبة" />
      </div>

      <div className="animate-section">
        <Greeting userName="أحمد" />
      </div>

      <div className="animate-section">
        <SearchBar />
      </div>

      <div className="animate-section">
        <FlashDealsCarousel deals={sampleFlashDeals} />
      </div>

      <div className="animate-section">
        <CategoryFilters />
      </div>

      {/* Nearby Restaurants */}
      <section className="px-6 mt-6 animate-section">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)]">
            المطاعم النخبة القريبة
          </h2>
          <button className="text-[11px] font-bold text-[var(--primary)] uppercase tracking-wider flex items-center gap-1 group">
            عرض الكل
            <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
          </button>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            data-testid="restaurants-loading"
            role="status"
            aria-label="Loading restaurants"
          >
            <RestaurantSkeleton />
            <RestaurantSkeleton />
            <RestaurantSkeleton />
          </div>
        )}

        {/* Error State */}
        {!isLoading && hasError && (
          <div data-testid="restaurants-error" className="text-center py-10">
            <p className="text-[var(--text-secondary)] font-bold text-sm">تعذّر تحميل المطاعم</p>
            <p className="text-[var(--text-muted)] text-xs mt-1">يرجى التحقق من الاتصال والمحاولة مجدداً</p>
          </div>
        )}

        {/* Restaurant List */}
        {!isLoading && !hasError && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            data-testid="restaurants-list"
          >
            {displayRestaurants.map((restaurant: any) => (
              <div
                key={restaurant.id}
                className="transform transition-all duration-500 w-full"
                data-testid="restaurant-card"
              >
                <RestaurantCard restaurant={restaurant} />
              </div>
            ))}
          </div>
        )}
      </section>

    </div >
  )
}
