'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ArrowRight, Star, Clock, MapPin, Plus, ShoppingBag, AlertTriangle, RefreshCw, UtensilsCrossed } from 'lucide-react'
import { ApiError, fetchRestaurantDetail } from '@/lib/api/client'
import { formatDa } from '@/lib/format'
import { useCartStore } from '@/lib/stores'
import type { MenuItem, Restaurant } from '@/lib/types'

export default function RestaurantDetailClient() {
  const params = useParams<{ id?: string | string[] }>()
  const routeId = Array.isArray(params?.id) ? (params.id[0] ?? '') : (params?.id ?? '')
  const [queryId, setQueryId] = useState<string | null>(null)

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
  const [menuItems, setMenuItems] = useState<MenuItem[]>([])
  const [selectedCategory, setSelectedCategory] = useState('الكل')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const containerRef = useRef<HTMLDivElement>(null)
  const addItem = useCartStore((state) => state.addItem)
  const cartItems = useCartStore((state) => state.items)
  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price_da * item.quantity, 0)

  // Support the static placeholder route `/restaurant/_?id=<restaurantId>`
  useEffect(() => {
    if (routeId && routeId !== '_') {
      setQueryId(null)
      return
    }
    const searchParams = new URLSearchParams(window.location.search)
    setQueryId(searchParams.get('id') ?? '')
  }, [routeId])

  const restaurantId = routeId && routeId !== '_' ? routeId : queryId

  useEffect(() => {
    if (!restaurantId) {
      if (queryId !== null) {
        setRestaurant(null)
        setMenuItems([])
        setError('لم يتم تحديد المطعم المطلوب')
        setIsLoading(false)
      }
      return
    }

    let cancelled = false
    const load = async () => {
      setIsLoading(true)
      setError(null)
      try {
        const res = await fetchRestaurantDetail(restaurantId)
        if (cancelled) return
        setRestaurant(res.restaurant)
        setMenuItems(res.menu_items ?? [])
        setSelectedCategory('الكل')
        useCartStore.getState().setRestaurant(res.restaurant)
      } catch (err) {
        if (cancelled) return
        setRestaurant(null)
        setMenuItems([])
        setError(err instanceof ApiError ? err.message : 'تعذر تحميل بيانات المطعم')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [restaurantId, queryId, reloadToken])

  useEffect(() => {
    if (!restaurant) return
    const ctx = gsap.context(() => {
      gsap.fromTo('.hero-img', { scale: 1.1 }, { scale: 1, duration: 1.5, ease: 'power2.out' })
      gsap.fromTo(
        '.hero-content',
        { opacity: 0, y: 30 },
        { opacity: 1, y: 0, duration: 0.8, delay: 0.2, ease: 'power3.out' }
      )
      gsap.fromTo(
        '.menu-item',
        { opacity: 0, y: 20 },
        { opacity: 1, y: 0, duration: 0.6, stagger: 0.08, ease: 'power3.out', delay: 0.3 }
      )
    }, containerRef)
    return () => ctx.revert()
  }, [restaurant, selectedCategory, menuItems.length])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center">
        <div className="w-12 h-12 border-4 border-[var(--primary-soft)] border-t-[var(--primary)] rounded-full animate-spin mb-5" />
        <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل المطعم...</p>
      </div>
    )
  }

  if (error || !restaurant) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center">
        <div className="w-20 h-20 rounded-[1.8rem] bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mb-5">
          <AlertTriangle size={34} className="text-amber-600" />
        </div>
        <h1 className="text-2xl font-bold font-drama text-[var(--text-primary)] mb-2">تعذّر عرض المطعم</h1>
        <p className="text-sm text-[var(--text-secondary)] mb-6 max-w-sm">{error || 'المطعم غير موجود'}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => setReloadToken((token) => token + 1)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
          >
            <RefreshCw size={14} />
            إعادة المحاولة
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] text-xs font-bold"
          >
            <ArrowRight size={14} />
            العودة للرئيسية
          </Link>
        </div>
      </div>
    )
  }

  const categories = Array.from(new Set(menuItems.map((item) => item.category).filter(Boolean)))
  const categoryPills = ['الكل', ...categories]
  const filteredItems =
    selectedCategory === 'الكل'
      ? menuItems
      : menuItems.filter((item) => item.category === selectedCategory)
  const restaurantUnavailable = restaurant.panic_mode || !restaurant.is_active
  const heroImage = restaurant.cover_url || restaurant.image_url

  return (
    <div ref={containerRef} className="bg-[var(--background)] min-h-screen max-w-7xl mx-auto pb-28">
      <div>
        {/* Hero Section Cinematic */}
        <div className="relative h-[35vh] lg:h-[45vh] w-full overflow-hidden rounded-b-[3rem] shadow-[var(--shadow-lg)] bg-[#0D0D12]">
          {heroImage ? (
            <Image
              src={heroImage}
              alt={restaurant.name}
              fill
              className="hero-img object-cover origin-center"
            />
          ) : (
            <div className="hero-img absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1C1C24] via-[#14141A] to-[#0D0D12]">
              <Image
                src="/logo-mark.png"
                alt={restaurant.name}
                width={197}
                height={240}
                className="h-28 w-auto object-contain opacity-90"
              />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D12]/90 via-[#0D0D12]/40 to-transparent" />

          {/* Back button */}
          <div className="absolute top-6 left-6 z-20">
            <Link href="/" className="bg-[#0D0D12]/40 backdrop-blur-md p-3 rounded-full text-white inline-flex hover:bg-[#0D0D12]/60 transition-colors border border-white/10 hover:scale-105 active:scale-95">
              <ArrowRight size={20} />
            </Link>
          </div>

          {/* Content */}
          <div className="hero-content absolute bottom-0 w-full p-8 text-white z-10">
            <h1 className="text-4xl font-bold font-drama italic tracking-tight mb-1 drop-shadow-md">
              {restaurant.name}
            </h1>
            {restaurant.name_ar && restaurant.name_ar !== restaurant.name && (
              <p className="text-sm text-white/80 font-medium mb-3">{restaurant.name_ar}</p>
            )}
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold uppercase text-white/90">
              <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                <Star size={14} className="text-[#CC5833] fill-[#CC5833]" />
                {typeof restaurant.rating === 'number' ? restaurant.rating.toFixed(1) : '—'}
              </span>
              <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                <Clock size={14} />
                {restaurant.pickup_time ?? 15} دقيقة
              </span>
              <span className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                <MapPin size={14} />
                {restaurant.wilaya || restaurant.address || 'الجزائر'}
              </span>
            </div>
          </div>
        </div>

        {/* Panic / unavailable banner */}
        {restaurantUnavailable && (
          <div className="mx-6 mt-5 card p-4 border border-amber-500/30 bg-amber-500/5 flex items-start gap-3">
            <AlertTriangle size={20} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">المطعم غير متاح حالياً</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                المطعم متوقف مؤقتاً عن استقبال الطلبات. يمكنك تصفح القائمة والعودة لاحقاً.
              </p>
            </div>
          </div>
        )}

        <h2 className="sr-only">قائمة الطعام</h2>

        {/* Categories - Sticky */}
        <div className="sticky top-0 z-20 glass px-6 py-4 border-b border-[var(--border-light)] transform-gpu">
          <div className="flex gap-2 mb-1 overflow-x-auto no-scrollbar">
            {categoryPills.map((category) => (
              <button
                key={category}
                onClick={() => setSelectedCategory(category)}
                className={`px-5 py-2.5 rounded-full text-xs font-bold whitespace-nowrap transition-all duration-300 ${selectedCategory === category
                  ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-md'
                  : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]'
                  }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        {/* Menu Layout */}
        {filteredItems.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-[1.5rem] bg-[var(--surface)] border border-dashed border-[var(--border)] flex items-center justify-center">
              <UtensilsCrossed size={26} className="text-[var(--text-muted)]" />
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)]">لا توجد أطباق في هذه الفئة</p>
            <button
              onClick={() => setSelectedCategory('الكل')}
              className="mt-3 text-xs font-bold text-[var(--primary)]"
            >
              عرض جميع الأطباق
            </button>
          </div>
        ) : (
          <div className="px-6 py-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredItems.map((item) => {
              const unitPrice = item.discount_price_da && item.discount_price_da > 0
                ? item.discount_price_da
                : item.price_da
              const hasDiscount = Boolean(item.discount_price_da && item.discount_price_da > 0 && item.discount_price_da < item.price_da)
              const unavailable = restaurantUnavailable || !item.available || item.stock_quantity <= 0
              const unavailableLabel = restaurantUnavailable
                ? 'المطعم غير متاح'
                : !item.available
                  ? 'غير متاح'
                  : 'نفد المخزون'

              return (
                <div
                  key={item.id}
                  className={`menu-item card p-4 flex gap-4 group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:-translate-y-1 hover:border-[var(--primary-light)] ${unavailable ? 'opacity-60' : ''}`}
                >
                  {item.image_url ? (
                    <div className="relative w-28 h-28 rounded-[1.5rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm">
                      <Image src={item.image_url} alt={item.name} fill className="object-cover transition-transform duration-700 group-hover:scale-110" />
                    </div>
                  ) : (
                    <div className="relative w-28 h-28 rounded-[1.5rem] bg-[var(--background)] shrink-0 flex items-center justify-center border border-[var(--border)]">
                      <UtensilsCrossed size={28} className="text-[var(--text-muted)]" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0 py-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-lg font-drama tracking-tight text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors line-clamp-1">
                          {item.name_ar || item.name}
                        </h3>
                        {unavailable && (
                          <span className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-full bg-red-500/10 text-red-600 border border-red-500/20">
                            {unavailableLabel}
                          </span>
                        )}
                      </div>
                      {(item.description_ar || item.description) && (
                        <p className="text-sm font-medium leading-relaxed text-[var(--text-muted)] line-clamp-2 mt-1 pr-1">
                          {item.description_ar || item.description}
                        </p>
                      )}
                      {!unavailable && item.stock_quantity > 0 && item.stock_quantity <= 5 && (
                        <p className="text-[11px] font-bold text-amber-600 mt-1">متبقي {item.stock_quantity} فقط</p>
                      )}
                    </div>
                    <div className="flex items-end justify-between mt-2">
                      <div className="flex items-baseline gap-2">
                        <p className="font-bold text-base text-[var(--primary)] font-drama" dir="ltr">
                          {formatDa(unitPrice)}
                        </p>
                        {hasDiscount && (
                          <span className="text-[11px] text-[var(--text-muted)] line-through" dir="ltr">
                            {formatDa(item.price_da)}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => addItem(item)}
                        disabled={unavailable}
                        aria-label={`إضافة ${item.name} إلى السلة`}
                        className="bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 hover:bg-[var(--primary)] hover:text-white hover:border-[var(--primary)] hover:scale-110 active:scale-95 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[var(--surface)] disabled:hover:text-[var(--text-primary)]"
                      >
                        <Plus size={18} strokeWidth={3} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Floating Cart Link */}
      {cartCount > 0 && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-30 px-6 w-full max-w-md">
          <Link
            href="/cart"
            className="flex items-center justify-between gap-4 px-6 py-4 rounded-[1.5rem] bg-[var(--primary)] text-white shadow-[var(--shadow-lg)]"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <ShoppingBag size={18} />
              {cartCount} عنصر في السلة
            </span>
            <span className="text-sm font-bold" dir="ltr">{formatDa(cartTotal)}</span>
          </Link>
        </div>
      )}
    </div>
  )
}
