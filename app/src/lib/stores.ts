import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { MenuItem, Order, OrderItem, OrderStatus, Restaurant, User } from './supabase'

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

                // If adding from different restaurant, clear cart first
                if (restaurant && restaurant.id !== item.restaurant_id) {
                    set({ items: [], restaurant: null })
                }

                const existing = items.find(i => i.menu_item_id === item.id)
                if (existing) {
                    set({
                        items: items.map(i =>
                            i.menu_item_id === item.id
                                ? { ...i, quantity: i.quantity + quantity }
                                : i
                        ),
                    })
                } else {
                    set({
                        items: [
                            ...items,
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

export const useOrderTrackingStore = create<OrderTrackingState>((set, get) => ({
    activeOrder: null,

    setActiveOrder: (order) => {
        if (!order) {
            set({ activeOrder: null })
            return
        }

        // Calculate progress based on status
        const progressMap: Record<OrderStatus, number> = {
            pending: 0,
            accepted: 25,
            cooking: 75,
            ready: 100,
            delivered: 100,
        }

        set({
            activeOrder: {
                order,
                progress: progressMap[order.status],
                estimatedMinutes: order.status === 'ready' ? 0 : 15,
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
            const progressMap: Record<OrderStatus, number> = {
                pending: 0,
                accepted: 25,
                cooking: 75,
                ready: 100,
                delivered: 100,
            }
            set({
                activeOrder: {
                    ...activeOrder,
                    order: { ...activeOrder.order, status },
                    progress: progressMap[status],
                    estimatedMinutes: status === 'ready' ? 0 : 15,
                },
            })
        }
    },

    clearActiveOrder: () => set({ activeOrder: null }),
}))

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
                if (typeof document !== 'undefined') {
                    document.documentElement.classList.toggle('dark', theme === 'dark')
                }
            },

            toggleTheme: () => {
                const newTheme = get().theme === 'light' ? 'dark' : 'light'
                get().setTheme(newTheme)
            },

            setLanguage: (language) => {
                set({ language })
                if (typeof document !== 'undefined') {
                    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
                    document.documentElement.lang = language
                }
            },
        }),
        { name: 'jameats-theme' }
    )
)
