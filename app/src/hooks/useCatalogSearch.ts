'use client'

import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchRestaurants, searchCatalog } from '@/lib/api/client'
import type { MenuItem, Restaurant } from '@/lib/types'
import { useDebounce } from '@/hooks/useDebounce'

export type SearchProduct = MenuItem & {
    restaurant_name?: string
    restaurant_name_ar?: string
}

export interface SearchCategoryCount {
    label: string
    count: number
}

export interface CatalogSearchResults {
    restaurants: Restaurant[]
    products: SearchProduct[]
    debouncedQuery: string
    isBootstrapping: boolean
    isReady: boolean
    isSearching: boolean
    hasSearched: boolean
    error: string | null
    searchError: string | null
    categoriesError: string | null
    retry: () => void
    setQuery: (q: string) => void
    query: string
    recentSearches: string[]
    clearRecentSearches: () => void
    categories: SearchCategoryCount[]
}

const RECENT_SEARCHES_KEY = 'jameats-recent-searches'
const MAX_RECENT_SEARCHES = 8

function errorMessage(err: unknown, fallback: string): string {
    if (err instanceof ApiError) return err.message
    if (err instanceof Error && err.message) return err.message
    return fallback
}

/** Provides debounced live catalog search, recent query persistence, and category counts. */
export function useCatalogSearch(): CatalogSearchResults {
    const [query, setQuery] = useState('')
    const debouncedQuery = useDebounce(query.trim(), 300)

    const [restaurants, setRestaurants] = useState<Restaurant[]>([])
    const [products, setProducts] = useState<SearchProduct[]>([])

    const [isBootstrapping, setIsBootstrapping] = useState(true)
    const [isReady, setIsReady] = useState(false)
    const [isSearching, setIsSearching] = useState(false)
    const [hasSearched, setHasSearched] = useState(false)
    const [searchError, setSearchError] = useState<string | null>(null)
    const [categoriesError, setCategoriesError] = useState<string | null>(null)

    const [recentSearches, setRecentSearches] = useState<string[]>([])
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
        // Search failures own the error state while a query is active so a failed
        // categories bootstrap cannot hide valid search results; the idle view still
        // surfaces categoriesError for retry.
        error: debouncedQuery ? searchError : categoriesError,
        searchError,
        categoriesError,
        retry,
        setQuery,
        query,
        recentSearches,
        clearRecentSearches,
        categories,
    }
}
