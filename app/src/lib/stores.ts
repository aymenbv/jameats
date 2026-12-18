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
    addItem: (item: MenuItem, quantity?: number, notes?: string) => void
    removeItem: (menuItemId: string) => void
    updateQuantity: (menuItemId: string, quantity: number) => void
    clearCart: () => void
    setRestaurant: (restaurant: Restaurant) => void
    getTotal: () => number
    getItemCount: () => number
}

export const useCartStore = create<CartState>()(
    persist(
        (set, get) => ({
            items: [],
            restaurant: null,

            addItem: (item, quantity = 1, notes) => {
                const { items, restaurant } = get()
                const switchingRestaurant = !!(restaurant && restaurant.id !== item.restaurant_id)
                // Compute the effective item list BEFORE searching/appending so items
                // from another restaurant are actually dropped on switch.
                const currentItems = switchingRestaurant ? [] : items
                const restaurantPatch = switchingRestaurant ? { restaurant: null } : {}

                const existing = currentItems.find(i => i.menu_item_id === item.id)
                if (existing) {
                    set({
                        ...restaurantPatch,
                        items: currentItems.map(i =>
                            i.menu_item_id === item.id
                                ? { ...i, quantity: i.quantity + quantity }
                                : i
                        ),
                    })
                } else {
                    set({
                        ...restaurantPatch,
                        items: [
                            ...currentItems,
                            {
                                menu_item_id: item.id,
                                name: item.name,
                                quantity,
                                price_da: item.price_da,
                                notes,
                                menu_item: item,
                            },
                        ],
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

            setRestaurant: (restaurant) => set({ restaurant }),

            getTotal: () => {
                return get().items.reduce((sum, item) => sum + item.price_da * item.quantity, 0)
            },

            getItemCount: () => {
                return get().items.reduce((sum, item) => sum + item.quantity, 0)
            },
        }),
        { name: 'jameats-cart' }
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

            logout: () => set({ user: null, isAuthenticated: false }),
        }),
        { name: 'jameats-user' }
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

export const useOrderTrackingStore = create<OrderTrackingState>()(
    persist(
        (set, get) => ({
            activeOrder: null,

            setActiveOrder: (order) => {
                if (!order) {
                    set({ activeOrder: null })
                    return
                }

                set({
                    activeOrder: {
                        order,
                        progress: ORDER_PROGRESS[order.status],
                        estimatedMinutes:
                            order.status === 'ready' || order.status === 'delivered' || order.status === 'cancelled'
                                ? 0
                                : 15,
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
                            estimatedMinutes:
                                status === 'ready' || status === 'delivered' || status === 'cancelled'
                                    ? 0
                                    : 15,
                        },
                    })
                }
            },

            clearActiveOrder: () => set({ activeOrder: null }),
        }),
        { name: 'jameats-active-order' }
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
