'use client'

import Image from 'next/image'
import Link from 'next/link'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import gsap from 'gsap'
import { ArrowRight, Star, Clock, MapPin, Plus, ShoppingBag, AlertTriangle, RefreshCw, UtensilsCrossed, Flame, Timer } from 'lucide-react'
import { ApiError, fetchRestaurantDetail } from '@/lib/api/client'
import { computeFlashDiscount, formatCountdown, getBestItemFlashPrice, secondsUntil } from '@/lib/flashDeals'
import { effectiveUnitPrice, formatDa } from '@/lib/format'
import { useCartStore } from '@/lib/stores'
import type { FlashDeal, MenuItem, Restaurant } from '@/lib/types'

function LoadingState() {
  return (
    <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
      <div className="w-12 h-12 border-4 border-[var(--primary-soft)] border-t-[var(--primary)] rounded-full animate-spin mb-5" />
      <p className="text-sm font-bold text-[var(--text-secondary)]">جاري تحميل المطعم...</p>
    </div>
  )
}

function FlashDealBanner({ deal, onShowAll }: { deal: FlashDeal; onShowAll: () => void }) {
  const [secondsLeft, setSecondsLeft] = useState(() => secondsUntil(deal.ends_at))

  useEffect(() => {
    const tick = () => setSecondsLeft(secondsUntil(deal.ends_at))
    tick()
    const intervalId = window.setInterval(tick, 1000)
    return () => window.clearInterval(intervalId)
  }, [deal.ends_at])

  const title = deal.title_ar || deal.title
  const discountPercent = Math.min(100, Math.max(0, Math.round(deal.discount_percent)))
  const itemCount = deal.scope === 'items' ? (deal.items?.length ?? 0) : 0

  return (
    <section
      data-testid="focused-flash-deal-banner"
      aria-label={`العرض السريع: ${title}`}
      className="mx-6 mt-5 card p-4 sm:p-5 border border-[var(--warning)]/30 bg-gradient-to-br from-[var(--warning)]/10 to-transparent space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--warning-text)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 px-2 py-0.5 rounded-full">
              <Flame size={12} aria-hidden="true" />
              عرض سريع
            </span>
            <span className="text-[11px] font-bold text-[var(--on-primary)] bg-[var(--warning-strong)] px-2 py-0.5 rounded-full">
              خصم {discountPercent}%
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-bold font-drama text-[var(--text-primary)] break-words">
            {title}
          </h2>
          {deal.description && (
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words">
              {deal.description}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onShowAll}
          className="shrink-0 px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--text-primary)] hover:border-[var(--primary)] transition-colors"
        >
          عرض القائمة كاملة
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)]">
          <Timer size={12} className="text-[var(--warning-text)]" aria-hidden="true" />
          <span className="tabular-nums font-mono" dir="ltr">
            {formatCountdown(secondsLeft)}
          </span>
        </span>
        {typeof deal.remaining_quantity === 'number' && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-[var(--warning-text)]">
            متبقي {deal.remaining_quantity}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)]">
          {deal.scope === 'items' ? `${itemCount} منتجات مخصصة` : 'كل منتجات المطعم'}
        </span>
      </div>
    </section>
  )
}

function RestaurantDetailContent() {
  const params = useParams<{ id?: string | string[] }>()
  const searchParams = useSearchParams()
  const routeId = Array.isArray(params?.id) ? (params.id[0] ?? '') : (params?.id ?? '')
  const queryId = searchParams.get('id') ?? ''
  const restaurantId = routeId && routeId !== '_' ? routeId : queryId.trim()

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
  const [menuItems, setMenuItems] = useState<MenuItem[]>([])
  const [selectedCategory, setSelectedCategory] = useState('الكل')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [cartHydrated, setCartHydrated] = useState(false)
  const [activeDeals, setActiveDeals] = useState<FlashDeal[]>([])
  const [focusedDealId, setFocusedDealId] = useState('')
  const [dealFilterDismissed, setDealFilterDismissed] = useState(false)
  const dealParam = searchParams.get('deal')?.trim() || ''

  const containerRef = useRef<HTMLDivElement>(null)
  const addItem = useCartStore((state) => state.addItem)
  const cartItems = useCartStore((state) => state.items)
  const cartRestaurant = useCartStore((state) => state.restaurant)

  useEffect(() => {
    let active = true
    const maybeFinish = () => {
      if (active && useCartStore.persist.hasHydrated()) setCartHydrated(true)
    }
    maybeFinish()
    const unsubCart = useCartStore.persist.onFinishHydration(maybeFinish)
    if (!useCartStore.persist.hasHydrated()) void useCartStore.persist.rehydrate()
    maybeFinish()
    const fallback = window.setTimeout(() => {
      if (active) setCartHydrated(true)
    }, 300)
    return () => {
      active = false
      window.clearTimeout(fallback)
      unsubCart()
    }
  }, [])

  useEffect(() => {
    setFocusedDealId(dealParam)
    setDealFilterDismissed(false)
  }, [dealParam, restaurantId])

  useEffect(() => {
    if (!restaurantId) {
      setRestaurant(null)
      setMenuItems([])
      setActiveDeals([])
      setError('لم يتم تحديد المطعم المطلوب')
      setIsLoading(false)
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
        setActiveDeals(res.active_deals ?? [])
        setSelectedCategory('الكل')
        useCartStore.getState().setRestaurant(res.restaurant)
      } catch (err) {
        if (cancelled) return
        setRestaurant(null)
        setMenuItems([])
        setActiveDeals([])
        setError(err instanceof ApiError ? err.message : 'تعذر تحميل بيانات المطعم')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [restaurantId, reloadToken])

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
    return <LoadingState />
  }

  if (error || !restaurant) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center px-6 text-center pb-28">
        <div className="w-20 h-20 rounded-[1.8rem] bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-center justify-center mb-5">
          <AlertTriangle size={34} className="text-[var(--warning-text)]" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold font-drama text-[var(--text-primary)] mb-2">تعذّر عرض المطعم</h1>
        <p className="text-sm text-[var(--text-secondary)] mb-6 max-w-sm">{error || 'المطعم غير موجود'}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => setReloadToken((token) => token + 1)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold hover:bg-[var(--primary-dark)] transition-colors"
          >
            <RefreshCw size={14} aria-hidden="true" />
            إعادة المحاولة
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] text-xs font-bold"
          >
            <ArrowRight size={14} aria-hidden="true" />
            العودة للرئيسية
          </Link>
        </div>
      </div>
    )
  }

  const focusedDeal =
    !dealFilterDismissed && focusedDealId
      ? activeDeals.find((deal) => deal.id === focusedDealId) ?? null
      : null
  const focusedDealItemIds =
    focusedDeal?.scope === 'items'
      ? new Set((focusedDeal.items ?? []).map((item) => item.menu_item_id))
      : null
  const scopedMenuItems = focusedDealItemIds
    ? menuItems.filter((item) => focusedDealItemIds.has(item.id))
    : menuItems
  const categories = Array.from(new Set(scopedMenuItems.map((item) => item.category).filter(Boolean)))
  const categoryPills = ['الكل', ...categories]
  const effectiveCategory = categoryPills.includes(selectedCategory) ? selectedCategory : 'الكل'
  const filteredItems =
    effectiveCategory === 'الكل'
      ? scopedMenuItems
      : scopedMenuItems.filter((item) => item.category === effectiveCategory)

  const isRestaurantInactive = !restaurant.is_active
  const isRestaurantUnverified = !restaurant.is_verified
  const isRestaurantClosed = restaurant.is_open === false
  const isPanic = Boolean(restaurant.panic_mode)
  const restaurantUnavailable =
    isRestaurantInactive || isRestaurantUnverified || isRestaurantClosed || isPanic

  const unavailableTitle = isRestaurantInactive
    ? 'المطعم موقوف حالياً'
    : isRestaurantUnverified
      ? 'المطعم قيد المراجعة'
      : isRestaurantClosed
        ? 'مغلق حالياً'
        : isPanic
          ? 'مشغول مؤقتاً'
          : ''

  const unavailableDescription = isRestaurantInactive
    ? 'المطعم غير مفعل حالياً ولا يمكنه استقبال الطلبات.'
    : isRestaurantUnverified
      ? 'المطعم قيد المراجعة ولم يتم اعتماده بعد.'
      : isRestaurantClosed
        ? 'المطعم مغلق حالياً. يمكنك تصفح القائمة والعودة لاحقاً.'
        : 'المطعم مشغول مؤقتاً ولا يستقبل طلبات جديدة حالياً. يمكنك تصفح القائمة والعودة لاحقاً.'

  const heroImage = restaurant.cover_url || restaurant.image_url
  const restaurantDisplayName = restaurant.name_ar || restaurant.name
  const hasPickupTime = typeof restaurant.pickup_time === 'number' && restaurant.pickup_time > 0
  const etaLabel = hasPickupTime ? `${restaurant.pickup_time} دقيقة` : 'قيد التقدير'

  const activeCartItems = cartHydrated ? cartItems : []
  const cartCount = activeCartItems.reduce((sum, item) => sum + item.quantity, 0)
  const menuById = new Map<string, MenuItem>()
  for (const menuItem of menuItems) menuById.set(menuItem.id, menuItem)

  const cartQtyByItem = new Map<string, number>()
  const cartItemOrder: string[] = []
  for (const item of activeCartItems) {
    if (!cartQtyByItem.has(item.menu_item_id)) cartItemOrder.push(item.menu_item_id)
    cartQtyByItem.set(item.menu_item_id, (cartQtyByItem.get(item.menu_item_id) ?? 0) + item.quantity)
  }

  const cartRestaurantId = activeCartItems[0]?.menu_item?.restaurant_id ?? cartRestaurant?.id ?? null
  const hasCartSwitchWarning =
    activeCartItems.length > 0 && cartRestaurantId !== null && cartRestaurantId !== restaurant.id
  const cartRestaurantName = cartRestaurant?.name_ar || cartRestaurant?.name || ''
  const showCartBar = cartCount > 0 && cartRestaurantId === restaurant.id

  const cartSubtotal = activeCartItems.reduce((sum, item) => {
    const liveItem = menuById.get(item.menu_item_id) ?? item.menu_item
    const unitPrice = liveItem
      ? effectiveUnitPrice(liveItem.price_da, liveItem.discount_price_da)
      : item.price_da
    return sum + unitPrice * item.quantity
  }, 0)
  const cartFlashDiscount = showCartBar
    ? computeFlashDiscount(cartQtyByItem, cartItemOrder, menuById, activeDeals)
    : 0
  const cartTotal = Math.max(0, cartSubtotal - cartFlashDiscount)

  const handleAddToCart = (item: MenuItem) => {
    if (restaurantUnavailable) return
    if (!item.available || item.stock_quantity <= 0) return
    const inCartQty = cartQtyByItem.get(item.id) ?? 0
    const remaining = item.stock_quantity - inCartQty
    if (remaining <= 0) return
    addItem(item, Math.min(1, remaining), undefined, restaurant)
  }

  return (
    <div ref={containerRef} className="bg-[var(--background)] min-h-screen max-w-7xl mx-auto pb-28">
      <div>
        {/* Hero Section Cinematic */}
        <div className="relative h-[35vh] lg:h-[45vh] w-full overflow-hidden rounded-b-[3rem] shadow-[var(--shadow-lg)] bg-[#0D0D12]">
          {heroImage ? (
            <Image
              src={heroImage}
              alt={restaurantDisplayName}
              fill
              className="hero-img object-cover origin-center"
            />
          ) : (
            <div className="hero-img absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1C1C24] via-[#14141A] to-[#0D0D12]">
              <Image
                src="/logo-mark.png"
                alt={restaurantDisplayName}
                width={197}
                height={240}
                className="h-28 w-auto object-contain"
              />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D12]/90 via-[#0D0D12]/40 to-transparent" />

          {/* Back button */}
          <div className="absolute top-4 start-4 sm:top-6 sm:start-6 z-20">
            <Link
              href="/"
              aria-label="العودة للرئيسية"
              className="bg-[#0D0D12]/70 backdrop-blur-md p-3 rounded-full text-white inline-flex hover:bg-[#0D0D12] transition-colors border border-white/20 hover:scale-105 active:scale-95"
            >
              <ArrowRight size={20} aria-hidden="true" />
            </Link>
          </div>

          {/* Content */}
          <div className="hero-content absolute bottom-0 w-full p-6 sm:p-8 text-white z-10">
            <h1 className="text-3xl sm:text-4xl font-bold font-drama italic tracking-tight mb-1 drop-shadow-md break-words">
              {restaurant.name}
            </h1>
            {restaurant.name_ar && restaurant.name_ar !== restaurant.name && (
              <p className="text-sm text-white font-medium mb-3 break-words">{restaurant.name_ar}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-bold uppercase text-white">
              <span className="flex items-center gap-1.5 bg-[#0D0D12]/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                <Star size={14} className="text-[#CC5833] fill-[#CC5833]" aria-hidden="true" />
                {typeof restaurant.rating === 'number' ? restaurant.rating.toFixed(1) : '—'}
              </span>
              <span className="flex items-center gap-1.5 bg-[#0D0D12]/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                <Clock size={14} aria-hidden="true" />
                {etaLabel}
              </span>
              {(restaurant.wilaya || restaurant.address) && (
                <span className="flex items-center gap-1.5 bg-[#0D0D12]/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20">
                  <MapPin size={14} aria-hidden="true" />
                  {restaurant.wilaya || restaurant.address}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Unavailable banner */}
        {restaurantUnavailable && (
          <div
            data-testid="restaurant-unavailable-banner"
            role="status"
            className="mx-6 mt-5 card p-4 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start gap-3"
          >
            <AlertTriangle size={20} className="text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">{unavailableTitle}</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{unavailableDescription}</p>
            </div>
          </div>
        )}

        {/* Cart restaurant-switch warning */}
        {hasCartSwitchWarning && (
          <div
            data-testid="cart-switch-warning"
            role="status"
            className="mx-6 mt-5 card p-4 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start gap-3"
          >
            <AlertTriangle size={20} className="text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">لديك عناصر في السلة من مطعم آخر</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                {cartRestaurantName ? `السلة الحالية من ${cartRestaurantName}. ` : ''}
                إضافة أي طبق من {restaurantDisplayName} ستستبدل محتويات السلة الحالية.
              </p>
            </div>
          </div>
        )}

        {focusedDeal && (
          <FlashDealBanner
            deal={focusedDeal}
            onShowAll={() => {
              setDealFilterDismissed(true)
              setFocusedDealId('')
            }}
          />
        )}

        {activeDeals.length > 0 && (
          <section aria-label="العروض السريعة النشطة" className="px-6 pt-5">
            <div className="flex items-center gap-2 mb-2">
              <Flame size={15} className="text-[var(--warning-text)]" aria-hidden="true" />
              <h2 className="text-sm font-bold font-drama text-[var(--text-primary)]">
                العروض السريعة النشطة
              </h2>
            </div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
              {activeDeals.map((deal) => {
                const isFocused = focusedDeal?.id === deal.id
                const dealTitle = deal.title_ar || deal.title
                const dealItemCount =
                  deal.scope === 'items' ? (deal.items?.length ?? 0) : 0
                return (
                  <button
                    key={deal.id}
                    type="button"
                    aria-pressed={isFocused}
                    onClick={() => {
                      setFocusedDealId(deal.id)
                      setDealFilterDismissed(false)
                      setSelectedCategory('الكل')
                    }}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
                      isFocused
                        ? 'bg-[var(--warning-strong)] text-white border-[var(--warning-strong)]'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)] hover:border-[var(--warning)]'
                    }`}
                  >
                    <Flame size={12} aria-hidden="true" />
                    <span className="max-w-[160px] truncate">{dealTitle}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-black/10">
                      خصم {Math.round(deal.discount_percent)}%
                    </span>
                    {dealItemCount > 0 && (
                      <span className="opacity-80">{dealItemCount} منتجات</span>
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <h2 className="sr-only">قائمة الطعام</h2>

        {/* Categories - Sticky */}
        <div className="sticky top-0 z-20 glass px-6 py-4 border-b border-[var(--border-light)] transform-gpu">
          <div className="flex gap-2 mb-1 overflow-x-auto no-scrollbar">
            {categoryPills.map((category) => (
              <button
                key={category}
                onClick={() => setSelectedCategory(category)}
                className={`px-5 py-2.5 rounded-full text-xs font-bold whitespace-nowrap transition-all duration-300 ${effectiveCategory === category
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
              <UtensilsCrossed size={26} className="text-[var(--text-muted)]" aria-hidden="true" />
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
              const unitPrice = effectiveUnitPrice(item.price_da, item.discount_price_da)
              const hasDiscount =
                typeof item.discount_price_da === 'number' &&
                item.discount_price_da > 0 &&
                item.discount_price_da < item.price_da
              const flashPrice = getBestItemFlashPrice(item, activeDeals)
              const displayUnitPrice = flashPrice ? flashPrice.priceDa : unitPrice
              const showStruckPrice =
                (Boolean(flashPrice) || hasDiscount) && item.price_da > displayUnitPrice
              const itemUnavailable = !item.available || item.stock_quantity <= 0
              const inCartQty = cartQtyByItem.get(item.id) ?? 0
              const atStockLimit = item.stock_quantity > 0 && inCartQty >= item.stock_quantity
              const canAdd = !restaurantUnavailable && !itemUnavailable && !atStockLimit
              const displayName = item.name_ar || item.name

              return (
                <div
                  key={item.id}
                  className="menu-item card p-3 sm:p-4 flex gap-3 sm:gap-4 group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:-translate-y-1 hover:border-[var(--primary-light)]"
                >
                  {item.image_url ? (
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[1.5rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm">
                      <Image src={item.image_url} alt={displayName} fill className="object-cover transition-transform duration-700 group-hover:scale-110" />
                    </div>
                  ) : (
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[1.5rem] bg-[var(--background)] shrink-0 flex items-center justify-center border border-[var(--border)]">
                      <UtensilsCrossed size={28} className="text-[var(--text-muted)]" aria-hidden="true" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0 py-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-lg font-drama tracking-tight text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors line-clamp-1">
                          {displayName}
                        </h3>
                        {itemUnavailable && (
                          <span className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-full bg-[var(--error-soft)] text-[var(--error-text)] border border-[var(--error)]/30">
                            {!item.available ? 'غير متاح' : 'نفد المخزون'}
                          </span>
                        )}
                        {!itemUnavailable && restaurantUnavailable && (
                          <span className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-full bg-[var(--warning)]/10 text-[var(--warning-text)] border border-[var(--warning)]/30">
                            {unavailableTitle}
                          </span>
                        )}
                        {!itemUnavailable && !restaurantUnavailable && atStockLimit && (
                          <span className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-full bg-[var(--warning)]/10 text-[var(--warning-text)] border border-[var(--warning)]/30">
                            الحد المتاح
                          </span>
                        )}
                      </div>
                      {(item.description_ar || item.description) && (
                        <p className="text-sm font-medium leading-relaxed text-[var(--text-muted)] line-clamp-2 mt-1">
                          {item.description_ar || item.description}
                        </p>
                      )}
                      {!itemUnavailable && !restaurantUnavailable && item.stock_quantity > 0 && item.stock_quantity <= 5 && (
                        <p className="text-[11px] font-bold text-[var(--warning-text)] mt-1">متبقي {item.stock_quantity} فقط</p>
                      )}
                    </div>
                    <div className="flex items-end justify-between gap-2 mt-2">
                      <div className="flex flex-col gap-1 min-w-0">
                        {flashPrice && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--warning)]/10 text-[var(--warning-text)] border border-[var(--warning)]/30">
                              <Flame size={11} aria-hidden="true" />
                              عرض سريع -{flashPrice.discountPercent}%
                            </span>
                            {typeof flashPrice.remainingQuantity === 'number' && (
                              <span className="text-[10px] font-bold text-[var(--warning-text)]">
                                متبقي {flashPrice.remainingQuantity} في العرض
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex items-baseline gap-2 min-w-0">
                          <p className="font-bold text-base text-[var(--primary)] font-drama shrink-0" dir="ltr">
                            {formatDa(displayUnitPrice)}
                          </p>
                          {showStruckPrice && (
                            <span className="text-[11px] text-[var(--text-muted)] line-through" dir="ltr">
                              {formatDa(item.price_da)}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => handleAddToCart(item)}
                        disabled={!canAdd}
                        title={atStockLimit && !restaurantUnavailable && !itemUnavailable ? 'بلغت الحد المتاح من المخزون' : undefined}
                        aria-label={`إضافة ${displayName} إلى السلة`}
                        className="shrink-0 bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] w-9 h-9 rounded-full flex items-center justify-center transition-all duration-300 hover:bg-[var(--primary)] hover:text-[var(--on-primary)] hover:border-[var(--primary)] hover:scale-110 active:scale-95 shadow-sm disabled:bg-[var(--background)] disabled:text-[var(--text-muted)] disabled:border-[var(--border)] disabled:cursor-not-allowed disabled:hover:scale-100 disabled:hover:bg-[var(--background)] disabled:hover:text-[var(--text-muted)] disabled:hover:border-[var(--border)]"
                      >
                        <Plus size={18} strokeWidth={3} aria-hidden="true" />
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
      {showCartBar && (
        <div className="fixed bottom-[176px] inset-x-6 z-30 mx-auto max-w-md">
          <Link
            href="/cart"
            className="flex items-center justify-between gap-4 px-6 py-4 rounded-[1.5rem] bg-[var(--primary)] text-[var(--on-primary)] shadow-[var(--shadow-lg)]"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <ShoppingBag size={18} aria-hidden="true" />
              {cartCount} عنصر في السلة
            </span>
            <span className="text-sm font-bold" dir="ltr">{formatDa(cartTotal)}</span>
          </Link>
        </div>
      )}
    </div>
  )
}

export default function RestaurantDetailClient() {
  return (
    <Suspense fallback={<LoadingState />}>
      <RestaurantDetailContent />
    </Suspense>
  )
}
