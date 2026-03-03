'use client'

import { useRef, useEffect } from 'react'
import gsap from 'gsap'
import { Header, Greeting, SearchBar, CategoryFilters } from '@/components/HomeComponents'
import { FlashDealsCarousel, sampleFlashDeals } from '@/components/FlashDeals'
import { RestaurantCard, sampleRestaurants } from '@/components/RestaurantCard'
import { ArrowLeft } from 'lucide-react'

export default function HomePage() {
  const containerRef = useRef<HTMLDivElement>(null)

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
    <div ref={containerRef} className="min-h-screen pb-28">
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
        <div className="space-y-4">
          {sampleRestaurants.map((restaurant) => (
            <div key={restaurant.id} className="transform transition-all duration-500">
              <RestaurantCard restaurant={restaurant} />
            </div>
          ))}
        </div>
      </section>

    </div >
  )
}
