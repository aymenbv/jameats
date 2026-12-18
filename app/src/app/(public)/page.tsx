'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import { ArrowLeft, RefreshCw, AlertTriangle } from 'lucide-react'
import { Header, Greeting, SearchBar, CategoryFilters } from '@/components/HomeComponents'
import { FlashDealsCarousel } from '@/components/FlashDeals'
import { RestaurantCard } from '@/components/RestaurantCard'
import { fetchFlashDeals, fetchRestaurants } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { FlashDeal, Restaurant } from '@/lib/types'

const ALL_CATEGORY = 'الكل'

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
  const router = useRouter()
  const containerRef = useRef<HTMLDivElement>(null)
  const user = useUserStore((state) => state.user)
  const userName = user?.name?.trim() || 'ضيفنا'

  const [restaurants, setRestaurants] = useState<Restaurant[]>([])
  const [deals, setDeals] = useState<FlashDeal[]>([])
  const [categories, setCategories] = useState<string[]>([ALL_CATEGORY])
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY)
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  const loadHome = useCallback(async (category: string) => {
    setIsLoading(true)
    setHasError(false)
    try {
      const [restaurantsRes, dealsRes] = await Promise.all([
        category !== ALL_CATEGORY ? fetchRestaurants({ category }) : fetchRestaurants(),
        fetchFlashDeals(),
      ])

      const restaurantList = restaurantsRes.restaurants ?? []
      setRestaurants(restaurantList)
      setDeals(dealsRes.deals ?? [])

      if (category === ALL_CATEGORY) {
        const cuisineCategories = Array.from(
          new Set(
            restaurantList
              .map((restaurant) => restaurant.cuisine?.trim())
              .filter((cuisine): cuisine is string => Boolean(cuisine))
          )
        )
        setCategories([ALL_CATEGORY, ...cuisineCategories])
      }
    } catch (err) {
      console.error('[HomePage] Failed to fetch catalog:', err)
      setRestaurants([])
      setDeals([])
      setHasError(true)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadHome(ALL_CATEGORY)
  }, [loadHome])

  const handleSelectCategory = useCallback((category: string) => {
    const nextCategory = !category || category === ALL_CATEGORY ? ALL_CATEGORY : category
    setSelectedCategory(nextCategory)
    void loadHome(nextCategory)
  }, [loadHome])

  const handleViewAll = useCallback(() => {
    if (selectedCategory !== ALL_CATEGORY) {
      setSelectedCategory(ALL_CATEGORY)
      void loadHome(ALL_CATEGORY)
      return
    }
    router.push('/search')
  }, [loadHome, router, selectedCategory])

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
        <Header userName={userName} />
      </div>

      <div className="animate-section">
        <Greeting userName={userName} />
      </div>

      <div className="animate-section">
        <SearchBar />
      </div>

      {deals.length > 0 && (
        <div className="animate-section">
          <FlashDealsCarousel deals={deals} onViewAll={() => router.push('/search')} />
        </div>
      )}

      <div className="animate-section">
        <CategoryFilters
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectCategory}
        />
      </div>

      {/* Nearby Restaurants */}
      <section className="px-6 mt-6 animate-section">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)]">
            {selectedCategory === ALL_CATEGORY ? 'المطاعم النخبة القريبة' : `مطاعم ${selectedCategory}`}
          </h2>
          <button
            onClick={handleViewAll}
            className="text-[11px] font-bold text-[var(--primary)] uppercase flex items-center gap-1 group"
          >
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
          <div data-testid="restaurants-error" className="text-center py-10 card border border-[var(--border)] bg-[var(--surface)]">
            <div className="w-14 h-14 mx-auto mb-4 rounded-[1.2rem] bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
              <AlertTriangle size={26} className="text-amber-600" />
            </div>
            <p className="text-[var(--text-secondary)] font-bold text-sm">تعذّر تحميل المطاعم</p>
            <p className="text-[var(--text-muted)] text-xs mt-1">يرجى التحقق من الاتصال والمحاولة مجدداً</p>
            <button
              onClick={() => void loadHome(selectedCategory)}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
            >
              <RefreshCw size={14} />
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !hasError && restaurants.length === 0 && (
          <div data-testid="restaurants-empty" className="text-center py-12 card border border-[var(--border)] bg-[var(--surface)]">
            <p className="text-[var(--text-primary)] font-bold text-sm mb-1">
              {selectedCategory === ALL_CATEGORY ? 'لا توجد مطاعم متاحة حالياً' : `لا توجد مطاعم في تصنيف "${selectedCategory}"`}
            </p>
            <p className="text-[var(--text-muted)] text-xs mb-5">جرّب تصنيفاً آخر أو تصفح جميع المطاعم.</p>
            {selectedCategory !== ALL_CATEGORY && (
              <button
                onClick={() => handleSelectCategory(ALL_CATEGORY)}
                className="px-5 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
              >
                عرض كل المطاعم
              </button>
            )}
          </div>
        )}

        {/* Restaurant List */}
        {!isLoading && !hasError && restaurants.length > 0 && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            data-testid="restaurants-list"
          >
            {restaurants.map((restaurant) => (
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

    </div>
  )
}
