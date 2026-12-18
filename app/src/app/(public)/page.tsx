'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import gsap from 'gsap'
import { ArrowLeft, RefreshCw, AlertTriangle } from 'lucide-react'
import { Header, Greeting, SearchBar, CategoryFilters } from '@/components/HomeComponents'
import { FlashDealsCarousel } from '@/components/FlashDeals'
import { RestaurantCard } from '@/components/RestaurantCard'
import {
  ApiError,
  fetchFlashDeals,
  fetchPublicSettings,
  fetchRestaurants,
} from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { FlashDeal, PublicSettings, Restaurant } from '@/lib/types'

const ALL_CATEGORY = 'الكل'

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message) return err.message
  if (err instanceof Error && err.message) return err.message
  return fallback
}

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
      <div className="p-1">
        <div className="h-[200px] w-full bg-[var(--border)] rounded-[1.8rem]" />
      </div>
      {/* Info Skeleton */}
      <div className="p-5 pt-3 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="h-5 w-3/4 bg-[var(--border)] rounded-lg" />
            <div className="h-3 w-1/2 bg-[var(--border)] rounded-lg" />
          </div>
          <div className="h-8 w-14 bg-[var(--border)] rounded-[0.8rem] shrink-0" />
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
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [categories, setCategories] = useState<string[]>([ALL_CATEGORY])
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY)
  const [isLoading, setIsLoading] = useState(true)
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null)

  const loadHome = useCallback(async (category: string) => {
    setIsLoading(true)
    setRestaurantsError(null)
    try {
      const [restaurantsResult, dealsResult, settingsResult] = await Promise.allSettled([
        category !== ALL_CATEGORY ? fetchRestaurants({ category }) : fetchRestaurants(),
        fetchFlashDeals(),
        fetchPublicSettings(),
      ])

      if (settingsResult.status === 'fulfilled') {
        setSettings(settingsResult.value)
      } else {
        console.error('[HomePage] Failed to fetch public settings:', settingsResult.reason)
      }

      if (dealsResult.status === 'fulfilled') {
        setDeals(dealsResult.value.deals ?? [])
      } else {
        console.error('[HomePage] Failed to fetch flash deals:', dealsResult.reason)
        setDeals([])
      }

      if (restaurantsResult.status === 'fulfilled') {
        const restaurantList = restaurantsResult.value.restaurants ?? []
        setRestaurants(restaurantList)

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
      } else {
        console.error('[HomePage] Failed to fetch catalog:', restaurantsResult.reason)
        setRestaurants([])
        setRestaurantsError(getErrorMessage(restaurantsResult.reason, 'تعذر تحميل المطاعم'))
      }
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

  const hasError = Boolean(restaurantsError)
  const maintenanceMode = Boolean(settings?.maintenance_mode)
  const supportPhone = settings?.support_phone ?? ''

  return (
    <div ref={containerRef} className="min-h-screen pb-28 max-w-7xl mx-auto">
      <div className="animate-section">
        <Header userName={userName} profileImage={user?.avatar_url || undefined} />
      </div>

      {maintenanceMode && (
        <div className="px-6 mt-4" data-testid="maintenance-banner">
          <div
            role="status"
            className="card p-4 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start gap-3"
          >
            <AlertTriangle size={20} className="text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">المنصة في وضع الصيانة حالياً</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                قد يتعذر إرسال الطلبات الجديدة مؤقتاً. يمكنك تصفح المطاعم والعودة لاحقاً.
              </p>
              {supportPhone && (
                <a
                  href={`tel:${supportPhone}`}
                  className="inline-block mt-2 text-xs font-bold text-[var(--text-primary)] underline"
                  dir="ltr"
                >
                  {supportPhone}
                </a>
              )}
            </div>
          </div>
        </div>
      )}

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
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-xl font-bold font-drama tracking-tight text-[var(--text-primary)] break-words">
            {selectedCategory === ALL_CATEGORY ? 'المطاعم النخبة القريبة' : `مطاعم ${selectedCategory}`}
          </h2>
          <button
            onClick={handleViewAll}
            className="shrink-0 text-[11px] font-bold text-[var(--primary)] uppercase flex items-center gap-1 group"
          >
            عرض الكل
            <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" aria-hidden="true" />
          </button>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
            data-testid="restaurants-loading"
            role="status"
            aria-label="جاري تحميل المطاعم"
          >
            <RestaurantSkeleton />
            <RestaurantSkeleton />
            <RestaurantSkeleton />
          </div>
        )}

        {/* Error State */}
        {!isLoading && hasError && (
          <div
            data-testid="restaurants-error"
            role="alert"
            className="text-center py-10 px-4 card border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="w-14 h-14 mx-auto mb-4 rounded-[1.2rem] bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-center justify-center">
              <AlertTriangle size={26} className="text-[var(--warning-text)]" aria-hidden="true" />
            </div>
            <p className="text-[var(--text-primary)] font-bold text-sm">تعذّر تحميل المطاعم</p>
            <p className="text-[var(--text-secondary)] text-xs mt-1 leading-relaxed">
              {restaurantsError}
            </p>
            <button
              onClick={() => void loadHome(selectedCategory)}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold hover:bg-[var(--primary-dark)] transition-colors"
            >
              <RefreshCw size={14} aria-hidden="true" />
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !hasError && restaurants.length === 0 && (
          <div
            data-testid="restaurants-empty"
            className="text-center py-12 px-4 card border border-[var(--border)] bg-[var(--surface)]"
          >
            <p className="text-[var(--text-primary)] font-bold text-sm mb-1">
              {selectedCategory === ALL_CATEGORY ? 'لا توجد مطاعم متاحة حالياً' : `لا توجد مطاعم في تصنيف "${selectedCategory}"`}
            </p>
            <p className="text-[var(--text-secondary)] text-xs mb-5">جرّب تصنيفاً آخر أو تصفح جميع المطاعم.</p>
            {selectedCategory !== ALL_CATEGORY && (
              <button
                onClick={() => handleSelectCategory(ALL_CATEGORY)}
                className="px-5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold hover:bg-[var(--primary-dark)] transition-colors"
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
                className="transform transition-all duration-500 w-full min-w-0"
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
