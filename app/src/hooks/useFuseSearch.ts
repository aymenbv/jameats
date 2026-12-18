'use client'

import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchRestaurants, searchCatalog } from '@/lib/api/client'
import type { MenuItem, Restaurant } from '@/lib/types'
import { useDebounce } from '@/hooks/useDebounce'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SearchProduct = MenuItem & {
    restaurant_name?: string
    restaurant_name_ar?: string
}

export interface SearchCategoryCount {
    label: string
    count: number
}

export interface FuseSearchResults {
    /** Filtered restaurant results */
    restaurants: Restaurant[]
    /** Filtered product/menu-item results */
    products: SearchProduct[]
    /** The debounced query string currently being searched */
    debouncedQuery: string
    /** True while live categories are being fetched on mount */
    isBootstrapping: boolean
    /** True once bootstrap/search finished (including failures) */
    isReady: boolean
    /** True while a search request is in flight */
    isSearching: boolean
    /** True after at least one non-empty query has been executed */
    hasSearched: boolean
    /** Live error message from the API, or null */
    error: string | null
    /** Retry the current search and categories load */
    retry: () => void
    /** Raw query setter — pass this to your <input> onChange */
    setQuery: (q: string) => void
    /** Current raw (un-debounced) query for controlled input */
    query: string
    /** Persisted recent searches (localStorage) */
    recentSearches: string[]
    /** Clear persisted recent searches */
    clearRecentSearches: () => void
    /** Real category counts derived from live restaurants */
    categories: SearchCategoryCount[]
}

const RECENT_SEARCHES_KEY = 'jameats-recent-searches'
const MAX_RECENT_SEARCHES = 8

function errorMessage(err: unknown, fallback: string): string {
    if (err instanceof ApiError) return err.message
    if (err instanceof Error && err.message) return err.message
    return fallback
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useFuseSearch(): FuseSearchResults {
    // Raw user input
    const [query, setQuery] = useState('')
    // Debounce for 300 ms so we're not hitting the API on every keystroke
    const debouncedQuery = useDebounce(query.trim(), 300)

    // Search results
    const [restaurants, setRestaurants] = useState<Restaurant[]>([])
    const [products, setProducts] = useState<SearchProduct[]>([])

    // Loading / error states
    const [isBootstrapping, setIsBootstrapping] = useState(true)
    const [isReady, setIsReady] = useState(false)
    const [isSearching, setIsSearching] = useState(false)
    const [hasSearched, setHasSearched] = useState(false)
    const [searchError, setSearchError] = useState<string | null>(null)
    const [categoriesError, setCategoriesError] = useState<string | null>(null)

    // Recent searches persisted in localStorage
    const [recentSearches, setRecentSearches] = useState<string[]>([])
    // Live categories with real counts
    const [categories, setCategories] = useState<SearchCategoryCount[]>([])
    const [retryToken, setRetryToken] = useState(0)

    useEffect(() => {
        try {
            const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY)
            if (!raw) return
            const parsed: unknown = JSON.parse(raw)
            if (Array.isArray(parsed)) {
                const cleaned = parsed
                    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
                    .slice(0, MAX_RECENT_SEARCHES)
                setRecentSearches(cleaned)
            }
        } catch {
            // Ignore malformed or unavailable storage
        }
    }, [])

    const addRecentSearch = useCallback((term: string) => {
        const trimmed = term.trim()
        if (!trimmed) return
        setRecentSearches((prev) => {
            const next = [
                trimmed,
                ...prev.filter((item) => item !== trimmed),
            ].slice(0, MAX_RECENT_SEARCHES)
            try {
                window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next))
            } catch {
                // Ignore storage errors
            }
            return next
        })
    }, [])

    const clearRecentSearches = useCallback(() => {
        setRecentSearches([])
        try {
            window.localStorage.removeItem(RECENT_SEARCHES_KEY)
        } catch {
            // Ignore storage errors
        }
    }, [])

    const retry = useCallback(() => {
        setRetryToken((token) => token + 1)
    }, [])

    // ------------------------------------------------------------------
    // 1. Fetch live restaurants to build real category counts
    // ------------------------------------------------------------------
    useEffect(() => {
        let cancelled = false

        const bootstrap = async () => {
            setCategoriesError(null)
            try {
                const res = await fetchRestaurants()
                if (cancelled) return

                const counts = new Map<string, number>()
                for (const restaurant of res.restaurants ?? []) {
                    const key = restaurant.cuisine?.trim()
                    if (!key) continue
                    counts.set(key, (counts.get(key) ?? 0) + 1)
                }
                setCategories(
                    Array.from(counts.entries()).map(([label, count]) => ({ label, count }))
                )
            } catch (err) {
                if (!cancelled) {
                    setCategoriesError(errorMessage(err, 'تعذر تحميل التصنيفات'))
                }
            } finally {
                if (!cancelled) {
                    setIsReady(true)
                    setIsBootstrapping(false)
                }
            }
        }

        void bootstrap()

        return () => {
            cancelled = true
        }
    }, [retryToken])

    // ------------------------------------------------------------------
    // 2. Execute live search via the Rust API when the debounced query changes
    // ------------------------------------------------------------------
    useEffect(() => {
        if (!debouncedQuery) {
            setRestaurants([])
            setProducts([])
            setHasSearched(false)
            setIsSearching(false)
            setSearchError(null)
            return
        }

        let cancelled = false
        setIsSearching(true)
        setSearchError(null)

        const runSearch = async () => {
            try {
                const res = await searchCatalog(debouncedQuery, 'all')
                if (cancelled) return
                setRestaurants(res.restaurants ?? [])
                setProducts(res.products ?? [])
                setHasSearched(true)
                addRecentSearch(debouncedQuery)
            } catch (err) {
                if (cancelled) return
                setRestaurants([])
                setProducts([])
                setHasSearched(true)
                setSearchError(errorMessage(err, 'تعذر إجراء البحث. يرجى المحاولة مجدداً.'))
            } finally {
                if (!cancelled) {
                    setIsSearching(false)
                    setIsReady(true)
                }
            }
        }

        void runSearch()

        return () => {
            cancelled = true
        }
    }, [debouncedQuery, retryToken, addRecentSearch])

    return {
        restaurants,
        products,
        debouncedQuery,
        isBootstrapping,
        isReady,
        isSearching,
        hasSearched,
        error: searchError ?? categoriesError,
        retry,
        setQuery,
        query,
        recentSearches,
        clearRecentSearches,
        categories,
    }
}
