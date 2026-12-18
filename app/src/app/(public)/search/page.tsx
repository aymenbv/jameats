'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import gsap from 'gsap'
import { RestaurantCard } from '@/components'
import {
    Search,
    History,
    SearchX,
    Compass,
    Sparkles,
    UtensilsCrossed,
    X,
    AlertTriangle,
    ChevronLeft,
} from 'lucide-react'
import { getRestaurantHref } from '@/lib/api/client'
import { effectiveUnitPrice, formatDa } from '@/lib/format'
import { useCatalogSearch } from '@/hooks/useCatalogSearch'

type FilterType = 'all' | 'restaurants' | 'products'

export default function SearchPage() {
    const router = useRouter()
    const [activeFilter, setActiveFilter] = useState<FilterType>('all')
    const containerRef = useRef<HTMLDivElement>(null)

    // Close search page handler
    const handleClose = useCallback(() => {
        router.push('/')
    }, [router])

    // Escape key listener — reliably closes search regardless of focus/query state
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                handleClose()
            }
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    }, [handleClose])

    // Use the extracted hook for all search logic
    const {
        query,
        setQuery,
        debouncedQuery,
        restaurants,
        products,
        isBootstrapping,
        isReady,
        isSearching,
        hasSearched,
        searchError,
        categoriesError,
        retry,
        recentSearches,
        clearRecentSearches,
        categories,
    } = useCatalogSearch()

    // GSAP staggered entrance animation
    useEffect(() => {
        const ctx = gsap.context(() => {
            gsap.fromTo('.animate-stagger',
                { y: 20, opacity: 0 },
                { y: 0, opacity: 1, duration: 0.6, stagger: 0.05, ease: 'power3.out' }
            )
        }, containerRef)
        return () => ctx.revert()
    }, [debouncedQuery, activeFilter, isSearching])

    // Determine what's visible based on current filter
    const visibleRestaurants = (activeFilter === 'all' || activeFilter === 'restaurants') ? restaurants : []
    const visibleProducts = (activeFilter === 'all' || activeFilter === 'products') ? products : []
    const totalResults = visibleRestaurants.length + visibleProducts.length
    const showEmptyState = hasSearched && !isSearching && !searchError && totalResults === 0

    const renderProducts = () => (
        <div className="grid grid-cols-1 gap-4 animate-stagger">
            {visibleProducts.map((product) => {
                const unitPrice = effectiveUnitPrice(product.price_da, product.discount_price_da)
                const hasDiscount =
                    typeof product.discount_price_da === 'number' &&
                    product.discount_price_da > 0 &&
                    product.discount_price_da < product.price_da
                const displayName = product.name_ar || product.name
                const restaurantName = product.restaurant_name_ar || product.restaurant_name

                return (
                    <Link
                        key={product.id}
                        href={getRestaurantHref(product.restaurant_id)}
                        className="block"
                        data-testid="search-product-card"
                    >
                        <div className="card p-3 flex gap-3 sm:gap-4 group transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:border-[var(--primary-light)] border border-[var(--border)] bg-[var(--surface)] rounded-[1.5rem]">
                            {product.image_url ? (
                                <div className="relative w-20 h-20 rounded-[1.2rem] overflow-hidden shrink-0 border border-[var(--border)] shadow-sm">
                                    <Image src={product.image_url} alt={displayName} fill className="object-cover group-hover:scale-110 transition-transform duration-500" />
                                </div>
                            ) : (
                                <div className="relative w-20 h-20 rounded-[1.2rem] bg-[var(--background)] shrink-0 flex items-center justify-center border border-[var(--border)]">
                                    <UtensilsCrossed size={24} className="text-[var(--text-muted)]" aria-hidden="true" />
                                </div>
                            )}
                            <div className="flex-1 min-w-0 py-1 flex flex-col justify-center">
                                <h3 className="font-bold text-base font-drama tracking-tight text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors line-clamp-1">
                                    {displayName}
                                </h3>
                                {(product.description_ar || product.description) && (
                                    <p className="text-sm font-medium text-[var(--text-muted)] mt-0.5 line-clamp-1">
                                        {product.description_ar || product.description}
                                    </p>
                                )}
                                {restaurantName && (
                                    <p className="text-[11px] font-bold text-[var(--text-muted)] mt-1 truncate">
                                        {restaurantName}
                                    </p>
                                )}
                                <div className="flex items-center justify-between gap-2 mt-1.5">
                                    <div className="flex items-baseline gap-2 min-w-0">
                                        <p className="font-bold text-sm text-[var(--primary)] font-drama shrink-0" dir="ltr">
                                            {formatDa(unitPrice)}
                                        </p>
                                        {hasDiscount && (
                                            <span className="text-[11px] text-[var(--text-muted)] line-through" dir="ltr">
                                                {formatDa(product.price_da)}
                                            </span>
                                        )}
                                    </div>
                                    <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-bold text-[var(--primary)]">
                                        عرض القائمة
                                        <ChevronLeft size={13} aria-hidden="true" />
                                    </span>
                                </div>
                            </div>
                        </div>
                    </Link>
                )
            })}
        </div>
    )

    const renderRestaurants = () => (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-stagger">
            {visibleRestaurants.map((rest) => (
                <RestaurantCard key={rest.id} restaurant={rest} />
            ))}
        </div>
    )

    return (
        <div ref={containerRef} className="min-h-screen px-6 pt-8 pb-10 bg-[var(--background)] max-w-7xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-bold font-drama tracking-tight text-[var(--text-primary)] mb-6 animate-stagger">
                اكتشف المذاق الأرقى
            </h1>

            {/* Search Input */}
            <div className="relative mb-6 animate-stagger group">
                <div className="pointer-events-none absolute inset-y-0 start-0 ps-5 flex items-center text-[var(--text-muted)] group-focus-within:text-[var(--primary)] transition-colors">
                    <Search size={20} aria-hidden="true" />
                </div>
                <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="ابحث عن مطاعم، أطباق، أو فئات..."
                    className="w-full ps-14 pe-12 py-4 bg-[var(--surface)] rounded-[2rem] border border-[var(--border)] focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] outline-none transition-all text-sm font-medium shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)]"
                    autoFocus
                    data-testid="search-input"
                    aria-label="البحث في المطاعم والأطباق"
                />
                {/* Close Button */}
                <button
                    type="button"
                    onClick={handleClose}
                    className="absolute end-4 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-primary)] hover:border-[var(--text-muted)] transition-all hover:scale-110 active:scale-95"
                    aria-label="إغلاق البحث"
                    data-testid="search-close-button"
                >
                    <X size={16} aria-hidden="true" />
                </button>
            </div>

            {/* Filter Tabs / Pills */}
            <div className="flex gap-2 mb-8 overflow-x-auto no-scrollbar pb-1 animate-stagger">
                {[
                    { id: 'all' as FilterType, label: 'الكل', count: restaurants.length + products.length },
                    { id: 'restaurants' as FilterType, label: 'المطاعم', count: restaurants.length },
                    { id: 'products' as FilterType, label: 'المنتجات', count: products.length }
                ].map(filter => (
                    <button
                        key={filter.id}
                        onClick={() => setActiveFilter(filter.id)}
                        className={`px-6 py-2.5 rounded-full text-xs font-bold whitespace-nowrap transition-all duration-300 flex items-center gap-2 ${activeFilter === filter.id
                            ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-[var(--shadow-md)]'
                            : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]'
                            }`}
                    >
                        {filter.label}
                        {hasSearched && debouncedQuery && !searchError && (
                            <span className={`text-[11px] px-1.5 py-0.5 rounded-full ${activeFilter === filter.id
                                ? 'bg-[var(--background)]/20'
                                : 'bg-[var(--background)] border border-[var(--border)]'
                                }`}>
                                {filter.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Content Area */}
            {!debouncedQuery ? (
                <>
                    {categoriesError && (
                        <div
                            data-testid="categories-error"
                            role="alert"
                            className="mb-6 card p-4 border border-[var(--warning)]/30 bg-[var(--warning)]/10 flex items-start justify-between gap-4 animate-stagger"
                        >
                            <div className="flex items-start gap-3 min-w-0">
                                <AlertTriangle size={18} className="text-[var(--warning-text)] shrink-0 mt-0.5" aria-hidden="true" />
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-[var(--text-primary)]">تعذّر تحميل التصنيفات</p>
                                    <p className="text-xs font-medium text-[var(--text-secondary)] mt-0.5">{categoriesError}</p>
                                </div>
                            </div>
                            <button
                                onClick={retry}
                                className="shrink-0 px-4 py-2 rounded-full text-[11px] font-bold bg-[var(--surface)] border border-[var(--border)] text-[var(--primary)] hover:border-[var(--primary)] transition-colors"
                            >
                                إعادة المحاولة
                            </button>
                        </div>
                    )}

                    {/* Recent Searches */}
                    <section className="mb-10">
                        <div className="flex items-center justify-between gap-3 mb-4 animate-stagger">
                            <h2 className="font-bold text-xs uppercase text-[var(--text-muted)] flex items-center gap-2">
                                <History size={16} aria-hidden="true" />
                                سجل البحث المميز
                            </h2>
                            <button
                                onClick={clearRecentSearches}
                                disabled={recentSearches.length === 0}
                                className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-bold text-[var(--error-text)] transition-colors hover:border-[var(--error)] disabled:border-[var(--border)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed"
                            >
                                مسح السجل
                            </button>
                        </div>
                        {recentSearches.length === 0 ? (
                            <p className="text-xs text-[var(--text-muted)] font-medium">لا يوجد سجل بحث بعد.</p>
                        ) : (
                            <div className="flex flex-wrap gap-2.5">
                                {recentSearches.map((term, idx) => (
                                    <button
                                        key={`${term}-${idx}`}
                                        onClick={() => setQuery(term)}
                                        className="animate-stagger px-4 py-2 bg-[var(--surface)] border border-[var(--border)] rounded-full text-xs font-bold text-[var(--text-secondary)] transition-all hover:-translate-y-1 hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] shadow-sm"
                                    >
                                        {term}
                                    </button>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Live Categories */}
                    {categories.length > 0 && (
                        <section className="pb-10">
                            <h2 className="font-bold text-xs uppercase text-[var(--text-muted)] mb-4 animate-stagger flex items-center gap-2">
                                <Compass size={16} aria-hidden="true" />
                                استكشف التصنيفات
                            </h2>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                {categories.map((cat) => (
                                    <button
                                        key={cat.label}
                                        onClick={() => setQuery(cat.label)}
                                        className="animate-stagger group bg-[var(--surface)] p-4 rounded-[1.5rem] flex flex-col items-center justify-center gap-2 border border-[var(--border)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-md)] hover:border-[var(--primary-light)]"
                                    >
                                        <div className="w-11 h-11 rounded-[1.2rem] bg-[var(--background)] border border-[var(--border)] flex items-center justify-center text-[var(--primary)] group-hover:scale-110 transition-transform duration-300">
                                            <UtensilsCrossed size={20} aria-hidden="true" />
                                        </div>
                                        <span className="font-bold text-xs mt-1 text-[var(--text-primary)] group-hover:text-[var(--primary)] transition-colors text-center">{cat.label}</span>
                                        <span className="text-[11px] font-medium text-[var(--text-muted)]">{cat.count} مطعم</span>
                                    </button>
                                ))}
                            </div>
                        </section>
                    )}
                </>
            ) : (isSearching || (isBootstrapping && !isReady)) ? (
                /* Loading State */
                <div className="animate-stagger text-center py-20 flex flex-col items-center justify-center">
                    <div className="w-12 h-12 border-4 border-[var(--primary-soft)] border-t-[var(--primary)] rounded-full animate-spin mb-5" />
                    <p className="text-[var(--text-secondary)] font-bold text-sm">جاري البحث عن الأفضل...</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1 uppercase">يتم مسح المطاعم والوجبات</p>
                </div>
            ) : searchError ? (
                /* Error State */
                <div
                    className="animate-stagger text-center py-16 flex flex-col items-center justify-center"
                    data-testid="search-error"
                    role="alert"
                >
                    <div className="w-24 h-24 bg-[var(--warning)]/10 border-2 border-[var(--warning)]/30 rounded-[2rem] flex items-center justify-center mb-6">
                        <AlertTriangle size={36} className="text-[var(--warning-text)]" strokeWidth={1.5} aria-hidden="true" />
                    </div>
                    <h3 className="text-[var(--text-primary)] font-drama text-2xl mb-3 tracking-tight">تعذّر إكمال البحث</h3>
                    <p className="text-sm font-medium text-[var(--text-secondary)] mb-6 max-w-xs">{searchError}</p>
                    <button
                        onClick={retry}
                        className="px-6 py-3 rounded-full text-xs font-bold bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-dark)] transition-colors"
                    >
                        إعادة المحاولة
                    </button>
                </div>
            ) : showEmptyState ? (
                /* Enhanced Empty State */
                <div
                    className="animate-stagger text-center py-16 flex flex-col items-center justify-center"
                    data-testid="search-no-results"
                    role="status"
                    aria-live="polite"
                >
                    <div className="relative mb-8">
                        <div className="w-28 h-28 bg-[var(--surface)] border-2 border-dashed border-[var(--border)] rounded-[2.5rem] flex items-center justify-center shadow-[var(--shadow-sm)]">
                            <SearchX size={40} className="text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
                        </div>
                        <div className="absolute -top-2 -end-2 w-8 h-8 bg-[var(--primary-soft)] rounded-full flex items-center justify-center border border-[var(--primary-light)]">
                            <Sparkles size={14} className="text-[var(--primary)]" aria-hidden="true" />
                        </div>
                    </div>
                    {/* Hidden text for testing tools */}
                    <span className="sr-only">No results</span>
                    <h3 className="text-[var(--text-primary)] font-drama text-2xl mb-3 italic tracking-tight">
                        لم نعثر على &quot;{debouncedQuery}&quot;
                    </h3>
                    <p className="text-sm font-medium text-[var(--text-secondary)] mb-2 max-w-xs">
                        لم نجد مطاعم أو وجبات بهذا الاسم في قاعدة بياناتنا.
                    </p>
                    <p className="text-[var(--text-muted)] text-xs mb-1">No results found</p>
                    <p className="text-xs text-[var(--text-muted)] mb-8 max-w-xs">
                        💡 جرّب كلمات بحث مختلفة مثل &quot;بيتزا&quot;، &quot;شاورما&quot;، أو اسم مطعم معين
                    </p>
                    <div className="flex flex-wrap gap-2 justify-center">
                        {['شاورما', 'بيتزا', 'برغر', 'سوشي'].map((suggestion, idx) => (
                            <button
                                key={idx}
                                onClick={() => setQuery(suggestion)}
                                className="px-4 py-2 bg-[var(--surface)] text-[var(--primary)] rounded-full text-xs font-bold transition-all hover:bg-[var(--primary)] hover:text-[var(--on-primary)] hover:scale-105 active:scale-95 border border-[var(--primary-light)]"
                            >
                                {suggestion}
                            </button>
                        ))}
                    </div>
                </div>
            ) : (
                /* Results */
                <div className="pb-10 space-y-8">
                    {/* Restaurants Section */}
                    {visibleRestaurants.length > 0 && (
                        <div>
                            {activeFilter === 'all' && (
                                <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)] mb-4 flex items-center gap-2 animate-stagger">
                                    🍽️ المطاعم
                                    <span className="text-[11px] font-bold text-[var(--text-muted)] bg-[var(--background)] px-2 py-0.5 rounded-full border border-[var(--border)]">
                                        {visibleRestaurants.length}
                                    </span>
                                </h2>
                            )}
                            {renderRestaurants()}
                        </div>
                    )}

                    {/* Products Section */}
                    {visibleProducts.length > 0 && (
                        <div>
                            {activeFilter === 'all' && (
                                <h2 className="text-sm font-bold tracking-tight text-[var(--text-primary)] mb-4 flex items-center gap-2 animate-stagger">
                                    🍔 المنتجات والوجبات
                                    <span className="text-[11px] font-bold text-[var(--text-muted)] bg-[var(--background)] px-2 py-0.5 rounded-full border border-[var(--border)]">
                                        {visibleProducts.length}
                                    </span>
                                </h2>
                            )}
                            {renderProducts()}
                        </div>
                    )}

                    {/* Per-filter empty states */}
                    {activeFilter === 'restaurants' && visibleRestaurants.length === 0 && (
                        <div className="text-center py-12 animate-stagger">
                            <div className="w-16 h-16 bg-[var(--surface)] border border-dashed border-[var(--border)] rounded-[1.5rem] flex items-center justify-center mx-auto mb-4">
                                <SearchX size={24} className="text-[var(--text-muted)]" aria-hidden="true" />
                            </div>
                            <p className="text-sm font-bold text-[var(--text-primary)] mb-1">لا توجد مطاعم تطابق بحثك</p>
                            <p className="text-xs text-[var(--text-muted)]">جرّب تبديل الفلتر إلى &quot;المنتجات&quot; أو &quot;الكل&quot;</p>
                        </div>
                    )}
                    {activeFilter === 'products' && visibleProducts.length === 0 && (
                        <div className="text-center py-12 animate-stagger">
                            <div className="w-16 h-16 bg-[var(--surface)] border border-dashed border-[var(--border)] rounded-[1.5rem] flex items-center justify-center mx-auto mb-4">
                                <SearchX size={24} className="text-[var(--text-muted)]" aria-hidden="true" />
                            </div>
                            <p className="text-sm font-bold text-[var(--text-primary)] mb-1">لا توجد وجبات تطابق بحثك</p>
                            <p className="text-xs text-[var(--text-muted)]">جرّب تبديل الفلتر إلى &quot;المطاعم&quot; أو &quot;الكل&quot;</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
