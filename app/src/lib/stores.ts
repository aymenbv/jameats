import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { MenuItem, Order, OrderItem, OrderStatus, Restaurant, User } from './types'

// ============ CART STORE ============
interface CartItem extends OrderItem {
    menu_item: MenuItem
}

interface CartState {
    items: CartItem[]
    restaurant: Restaurant | null
    addItem: (item: MenuItem, quantity?: number, notes?: string, restaurant?: Restaurant) => void
    removeItem: (menuItemId: string) => void
    updateQuantity: (menuItemId: string, quantity: number) => void
    clearCart: () => void
    setRestaurant: (restaurant: Restaurant) => void
    getTotal: () => number
    getItemCount: () => number
}

function effectiveUnitPrice(item: MenuItem): number {
    if (
        typeof item.discount_price_da === 'number' &&
        item.discount_price_da > 0 &&
        item.discount_price_da < item.price_da
    ) {
        return item.discount_price_da
    }
    return item.price_da
}

export const useCartStore = create<CartState>()(
    persist(
        (set, get) => ({
            items: [],
            restaurant: null,

            addItem: (item, quantity = 1, notes, restaurantArg) => {
                const { items, restaurant } = get()
                const unitPrice = effectiveUnitPrice(item)
                const activeRestaurantId = items.length > 0
                    ? items[0].menu_item?.restaurant_id ?? restaurant?.id ?? null
                    : restaurant?.id ?? null
                const switchingRestaurant =
                    activeRestaurantId !== null && activeRestaurantId !== item.restaurant_id
                // Compute the effective item list BEFORE searching/appending so items
                // from another restaurant are actually dropped on switch.
                const currentItems = switchingRestaurant ? [] : items
                const matchingRestaurant =
                    restaurantArg && restaurantArg.id === item.restaurant_id
                        ? restaurantArg
                        : restaurant && restaurant.id === item.restaurant_id
                            ? restaurant
                            : null
                const nextRestaurant = matchingRestaurant ?? (switchingRestaurant ? null : restaurant)

                const existing = currentItems.find(i => i.menu_item_id === item.id)
                if (existing) {
                    set({
                        items: currentItems.map(i =>
                            i.menu_item_id === item.id
                                ? {
                                    ...i,
                                    quantity: i.quantity + quantity,
                                    price_da: unitPrice,
                                    menu_item: item,
                                    ...(notes !== undefined ? { notes } : {}),
                                }
                                : i
                        ),
                        restaurant: nextRestaurant,
                    })
                } else {
                    set({
                        items: [
                            ...currentItems,
                            {
                                menu_item_id: item.id,
                                name: item.name,
                                quantity,
                                price_da: unitPrice,
                                notes,
                                menu_item: item,
                            },
                        ],
                        restaurant: nextRestaurant,
                    })
                }
            },

            removeItem: (menuItemId) => {
                set({ items: get().items.filter(i => i.menu_item_id !== menuItemId) })
            },

            updateQuantity: (menuItemId, quantity) => {
                if (quantity <= 0) {
                    get().removeItem(menuItemId)
                    return
                }
                set({
                    items: get().items.map(i =>
                        i.menu_item_id === menuItemId ? { ...i, quantity } : i
                    ),
                })
            },

            clearCart: () => set({ items: [], restaurant: null }),

            setRestaurant: (restaurant) => {
                const { items, restaurant: currentRestaurant } = get()
                if (items.length > 0) {
                    const activeRestaurantId =
                        items[0].menu_item?.restaurant_id ?? currentRestaurant?.id
                    if (activeRestaurantId && activeRestaurantId !== restaurant.id) {
                        // Keep the cart locked to the restaurant that owns its items until
                        // addItem explicitly switches restaurants or clearCart resets it.
                        return
                    }
                }
                set({ restaurant })
            },

            getTotal: () => {
                return get().items.reduce((sum, item) => sum + item.price_da * item.quantity, 0)
            },

            getItemCount: () => {
                return get().items.reduce((sum, item) => sum + item.quantity, 0)
            },
        }),
        {
            name: 'jameats-cart',
            merge: (persistedState, currentState) => {
                const persisted = (persistedState ?? {}) as Partial<CartState>
                const items = Array.isArray(persisted.items) ? persisted.items : []
                const persistedRestaurant = persisted.restaurant ?? null
                const itemsRestaurantId = items[0]?.menu_item?.restaurant_id
                const restaurant =
                    items.length > 0 &&
                    persistedRestaurant &&
                    itemsRestaurantId &&
                    persistedRestaurant.id !== itemsRestaurantId
                        ? null
                        : persistedRestaurant
                return { ...currentState, items, restaurant }
            },
        }
    )
)

// ============ USER STORE ============
interface UserState {
    user: User | null
    isAuthenticated: boolean
    setUser: (user: User | null) => void
    logout: () => void
}

export const useUserStore = create<UserState>()(
    persist(
        (set) => ({
            user: null,
            isAuthenticated: false,

            setUser: (user) => set({ user, isAuthenticated: !!user }),

            logout: () => {
                set({ user: null, isAuthenticated: false })
                useCartStore.getState().clearCart()
                useOrderTrackingStore.getState().clearOrder()
            },
        }),
        {
            name: 'jameats-user',
            // Defer reading persisted auth until after hydration; callers rehydrate in a client effect.
            skipHydration: true,
            merge: (persistedState, currentState) => {
                const persisted = (persistedState ?? {}) as Partial<UserState>
                const user = persisted.user ?? null
                return { ...currentState, user, isAuthenticated: !!user }
            },
        }
    )
)

// ============ FAVORITES STORE ============
interface FavoritesState {
    favoriteIds: string[]
    toggleFavorite: (id: string) => void
    isFavorite: (id: string) => boolean
}

export const useFavoritesStore = create<FavoritesState>()(
    persist(
        (set, get) => ({
            favoriteIds: [],

            toggleFavorite: (id) => {
                set((state) => ({
                    favoriteIds: state.favoriteIds.includes(id)
                        ? state.favoriteIds.filter((favoriteId) => favoriteId !== id)
                        : [...state.favoriteIds, id],
                }))
            },

            isFavorite: (id) => get().favoriteIds.includes(id),
        }),
        { name: 'jameats-favorites' }
    )
)

// ============ ORDER TRACKING STORE ============
interface ActiveOrder {
    order: Order
    progress: number // 0-100
    estimatedMinutes: number
}

interface OrderTrackingState {
    activeOrder: ActiveOrder | null
    setActiveOrder: (order: Order | null) => void
    updateProgress: (progress: number) => void
    updateStatus: (status: OrderStatus) => void
    clearOrder: () => void
    clearActiveOrder: () => void
}

const ORDER_PROGRESS: Record<OrderStatus, number> = {
    pending: 0,
    accepted: 25,
    cooking: 75,
    ready: 100,
    delivered: 100,
    cancelled: 0,
}

function isTerminalOrderStatus(status: OrderStatus): boolean {
    return status === 'ready' || status === 'delivered' || status === 'cancelled'
}

export const useOrderTrackingStore = create<OrderTrackingState>()(
    persist(
        (set, get) => ({
            activeOrder: null,

            setActiveOrder: (order) => {
                if (!order) {
                    set({ activeOrder: null })
                    return
                }

                const existing = get().activeOrder
                const cartRestaurant = useCartStore.getState().restaurant
                const pickupTime =
                    cartRestaurant && cartRestaurant.id === order.restaurant_id
                        ? cartRestaurant.pickup_time
                        : undefined
                const derivedMinutes =
                    typeof pickupTime === 'number' && Number.isFinite(pickupTime) && pickupTime > 0
                        ? pickupTime
                        : existing?.order.id === order.id
                            ? existing.estimatedMinutes
                            : 0

                set({
                    activeOrder: {
                        order,
                        progress: ORDER_PROGRESS[order.status],
                        estimatedMinutes: isTerminalOrderStatus(order.status) ? 0 : derivedMinutes,
                    },
                })
            },

            updateProgress: (progress) => {
                const { activeOrder } = get()
                if (activeOrder) {
                    set({ activeOrder: { ...activeOrder, progress } })
                }
            },

            updateStatus: (status) => {
                const { activeOrder } = get()
                if (activeOrder) {
                    set({
                        activeOrder: {
                            ...activeOrder,
                            order: { ...activeOrder.order, status },
                            progress: ORDER_PROGRESS[status],
                            estimatedMinutes: isTerminalOrderStatus(status)
                                ? 0
                                : activeOrder.estimatedMinutes,
                        },
                    })
                }
            },

            clearOrder: () => set({ activeOrder: null }),
            clearActiveOrder: () => set({ activeOrder: null }),
        }),
        {
            name: 'jameats-active-order',
            version: 2,
            migrate: (persistedState, version) => {
                const state = (persistedState ?? {}) as Partial<OrderTrackingState>
                if (version < 2 && state.activeOrder) {
                    // Legacy records stored a hardcoded 15-minute estimate; clear it so the UI
                    // shows "قيد التقدير" until a real pickup_time is known.
                    return {
                        ...state,
                        activeOrder: { ...state.activeOrder, estimatedMinutes: 0 },
                    } as OrderTrackingState
                }
                return state as OrderTrackingState
            },
        }
    )
)

// ============ THEME STORE ============
type Theme = 'light' | 'dark'
type Language = 'ar' | 'fr' | 'en'

interface ThemeState {
    theme: Theme
    language: Language
    setTheme: (theme: Theme) => void
    toggleTheme: () => void
    setLanguage: (language: Language) => void
}

export const useThemeStore = create<ThemeState>()(
    persist(
        (set, get) => ({
            theme: 'light',
            language: 'ar',

            setTheme: (theme) => {
                set({ theme })
            },

            toggleTheme: () => {
                const newTheme = get().theme === 'light' ? 'dark' : 'light'
                set({ theme: newTheme })
            },

            setLanguage: (language) => {
                set({ language })
            },
        }),
        { name: 'jameats-theme' }
    )
)
