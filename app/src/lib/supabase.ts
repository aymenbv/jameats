import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

// Database Types
export type UserRole = 'customer' | 'vendor' | 'admin'
export type OrderStatus = 'pending' | 'accepted' | 'cooking' | 'ready' | 'delivered'

export interface User {
    id: string
    phone: string
    name: string
    role: UserRole
    preferences?: Record<string, unknown>
    created_at: string
}

export interface Restaurant {
    id: string
    owner_id: string
    name: string
    username: string
    image_url?: string
    is_active: boolean
    is_verified?: boolean
    delivery_enabled?: boolean
    delivery_radius_km?: number
    delivery_price_da?: number
    panic_mode?: boolean
    panic_until?: string
    commission_rate?: number // Default 5%
    created_at: string
    updated_at?: string
}

export interface MenuItem {
    id: string
    restaurant_id: string
    name: string
    name_ar?: string
    description?: string
    price_da: number
    image_url?: string
    category: string
    available: boolean
}

export interface Order {
    id: string
    order_number: number
    customer_id: string
    restaurant_id: string
    status: OrderStatus
    items: OrderItem[]
    total_da: number
    delivery_location?: {
        lat: number
        lng: number
        address: string
    }
    is_delivery: boolean
    created_at: string
    updated_at: string
}

export interface OrderItem {
    menu_item_id: string
    name: string
    quantity: number
    price_da: number
    notes?: string
}

export interface FlashDeal {
    id: string
    restaurant_id: string
    title: string
    discount_percent: number
    ends_at: string
    is_active: boolean
}

export interface Commission {
    id: string
    restaurant_id: string
    order_id: string
    amount_da: number
    is_paid: boolean
    created_at: string
}
