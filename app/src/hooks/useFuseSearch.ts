'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import Fuse, { type IFuseOptions } from 'fuse.js'
import { collection, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { useDebounce } from '@/hooks/useDebounce'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FuseSearchResults {
    /** Filtered restaurant results */
    restaurants: any[]
    /** Filtered product/menu-item results */
    products: any[]
    /** The debounced query string currently being searched */
    debouncedQuery: string
    /** True while data is being fetched from Supabase on mount */
    isBootstrapping: boolean
    /** True while a search is in progress or data hasn't loaded yet */
    isSearching: boolean
    /** True after at least one non-empty query has been executed with data */
    hasSearched: boolean
    /** Raw query setter — pass this to your <input> onChange */
    setQuery: (q: string) => void
    /** Current raw (un-debounced) query for controlled input */
    query: string
}

// ---------------------------------------------------------------------------
// Arabic text normaliser
// ---------------------------------------------------------------------------

/**
 * Normalises Arabic text so that common variant characters are treated as
 * identical.  This dramatically improves recall for Arabic fuzzy search.
 *
 * Normalisation steps:
 *  1. Strip diacritics / tashkeel  (الشَّاوَرْمَا → الشاورما)
 *  2. Unify hamza forms            (أ إ آ ٱ → ا)
 *  3. Unify taa marbuta / haa      (ة → ه)
 *  4. Unify alef maqsura / yaa     (ى → ي)
 *  5. Trim + collapse whitespace
 */
function normaliseArabic(text: string): string {
    if (!text) return ''
    return text
        // Remove Arabic diacritics (fathah, dammah, kasrah, sukun, shadda, etc.)
        .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g, '')
        // Normalise hamza-carrying alefs → bare alef
        .replace(/[أإآٱ]/g, 'ا')
        // Normalise taa marbuta → haa
        .replace(/ة/g, 'ه')
        // Normalise alef maqsura → yaa
        .replace(/ى/g, 'ي')
        // Collapse whitespace
        .replace(/\s+/g, ' ')
        .trim()
}

// ---------------------------------------------------------------------------
// Fuse helper – build a Fuse index with a custom "getter" that normalises
// Arabic text on-the-fly so the fuzzy compare works correctly.
// ---------------------------------------------------------------------------

function createArabicFuse<T>(
    items: T[],
    options: IFuseOptions<T>
): Fuse<T> {
    return new Fuse(items, {
        ...options,
        // Custom getter: normalise every value Fuse reads from items
        getFn: (obj: T, path: string | string[]) => {
            const pathArray = Array.isArray(path) ? path : path.split('.')
            let value: any = obj
            for (const key of pathArray) {
                if (value == null) return ''
                value = value[key]
            }
            if (value == null) return ''
            if (Array.isArray(value)) {
                return value.map((v: any) =>
                    typeof v === 'string' ? normaliseArabic(v) : String(v)
                )
            }
            return typeof value === 'string' ? normaliseArabic(value) : String(value)
        },
    })
}

// ---------------------------------------------------------------------------
// Fuse option presets
// ---------------------------------------------------------------------------

const RESTAURANT_FUSE_OPTIONS: IFuseOptions<any> = {
    keys: [
        { name: 'name', weight: 2.0 },
        { name: 'name_ar', weight: 2.0 },
        { name: 'description', weight: 0.8 },
        { name: 'address', weight: 0.6 },
        { name: 'wilaya', weight: 0.6 },
        { name: 'username', weight: 0.5 },
    ],
    threshold: 0.4,
    ignoreLocation: true,
    minMatchCharLength: 1, // Allow single Arabic character matches
}

const PRODUCT_FUSE_OPTIONS: IFuseOptions<any> = {
    keys: [
        { name: 'name', weight: 2.0 },
        { name: 'name_ar', weight: 2.0 },
        { name: 'description', weight: 1.0 },
        { name: 'description_ar', weight: 1.0 },
        { name: 'category', weight: 1.5 },
        { name: 'restaurants.name', weight: 0.6 },
    ],
    threshold: 0.4,
    ignoreLocation: true,
    minMatchCharLength: 1,
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useFuseSearch(): FuseSearchResults {
    // Raw user input
    const [query, setQuery] = useState('')
    // Debounce for 300 ms so we're not re-scoring on every keystroke
    const debouncedQuery = useDebounce(query.trim(), 300)

    // Search results
    const [restaurants, setRestaurants] = useState<any[]>([])
    const [products, setProducts] = useState<any[]>([])

    // Loading states
    const [isBootstrapping, setIsBootstrapping] = useState(true)
    const [hasSearched, setHasSearched] = useState(false)

    // Fuse instances (populated once data is loaded)
    const restaurantFuse = useRef<Fuse<any> | null>(null)
    const productFuse = useRef<Fuse<any> | null>(null)

    // Track if Fuse indices are ready (using state so useEffect can depend on it)
    const [isReady, setIsReady] = useState(false)

    // ------------------------------------------------------------------
    // Core search function (reusable)
    // ------------------------------------------------------------------
    const executeSearch = useCallback((searchTerm: string) => {
        if (!searchTerm || !restaurantFuse.current || !productFuse.current) {
            return
        }

        const normalisedQuery = normaliseArabic(searchTerm)

        const rResults = restaurantFuse.current
            .search(normalisedQuery)
            .slice(0, 15)
            .map(r => r.item)

        const pResults = productFuse.current
            .search(normalisedQuery)
            .slice(0, 20)
            .map(r => r.item)

        setRestaurants(rResults)
        setProducts(pResults)
        setHasSearched(true)
    }, [])

    // ------------------------------------------------------------------
    // 1.  Fetch all searchable data ONCE on mount
    // ------------------------------------------------------------------
    useEffect(() => {
        const bootstrap = async () => {
            try {
                const restSnapshot = await getDocs(collection(db, 'restaurants'))
                const prodSnapshot = await getDocs(collection(db, 'menu_items'))

                const restData = restSnapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }))
                let prodData = prodSnapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }))

                const restMap = new Map<string, any>(restData.map((r: any) => [r.id, r]))
                prodData = prodData.map((p: any) => {
                    const r = restMap.get(p.restaurant_id)
                    return {
                        ...p,
                        restaurants: r ? {
                            name: r.name,
                            name_ar: r.name_ar,
                        } : null
                    }
                })

                console.log(`[useFuseSearch] Loaded ${restData.length} restaurants, ${prodData.length} products`)

                // Build Fuse indices with Arabic-aware getter
                restaurantFuse.current = createArabicFuse(restData, RESTAURANT_FUSE_OPTIONS)
                productFuse.current = createArabicFuse(prodData, PRODUCT_FUSE_OPTIONS)

                // Signal that Fuse is ready (this triggers the search effect)
                setIsReady(true)
            } catch (err: any) {
                console.error('[useFuseSearch] bootstrap error:', err)

                // Add explicit warning for ERR_BLOCKED_BY_CLIENT
                if (err?.message?.includes('Failed to fetch') || err?.code === 'unavailable') {
                    console.warn(
                        '⚠️ تنبيه: تعذر تحميل البيانات. إذا ظهر لك خطأ ERR_BLOCKED_BY_CLIENT، فهذا يعني أن مانع الإعلانات (Ad-blocker) أو دروع متصفح Brave تمنع الاتصال بـ Firebase. يرجى إيقافها وتحديث الصفحة.'
                    )
                }
            } finally {
                setIsBootstrapping(false)
            }
        }

        bootstrap()
    }, [])

    // ------------------------------------------------------------------
    // 2.  Execute search whenever the debounced query changes OR when
    //     Fuse indices become ready (fixes the race condition)
    // ------------------------------------------------------------------
    useEffect(() => {
        // Empty query → reset
        if (!debouncedQuery) {
            setRestaurants([])
            setProducts([])
            setHasSearched(false)
            return
        }

        // Don't search until Fuse indices are built
        if (!isReady) {
            return // Will re-run when isReady flips to true
        }

        executeSearch(debouncedQuery)
    }, [debouncedQuery, isReady, executeSearch])

    // Derive a combined "searching" flag for the UI
    const isSearching = (!!debouncedQuery && !isReady) || (!!debouncedQuery && !hasSearched)

    return {
        restaurants,
        products,
        debouncedQuery,
        isBootstrapping,
        isSearching,
        hasSearched,
        setQuery,
        query,
    }
}
