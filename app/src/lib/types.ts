export type UserRole = 'customer' | 'vendor' | 'admin'
export type OrderStatus = 'pending' | 'accepted' | 'cooking' | 'ready' | 'delivered' | 'cancelled'
export type SubscriptionTier = 'free' | 'pro'
export type SubscriptionStatus = 'active' | 'expired' | 'cancelled'
export type PayoutStatus = 'pending' | 'approved' | 'paid' | 'rejected'
export type ReferralStatus = 'pending' | 'approved' | 'claimed'

export interface User {
    id: string
    phone?: string
    email?: string
    google_sub?: string
    name: string
    role: UserRole
    avatar_url?: string
    loyalty_points?: number
    order_count?: number
    preferences?: Record<string, unknown>
    referral_code?: string
    referred_by?: string
    created_at: string
    updated_at?: string
}

export interface DeliveryZone {
    id: string
    name: string
    fee_da: number
    min_order_da?: number
    active: boolean
}

export interface Restaurant {
    id: string
    owner_id: string
    name: string
    name_ar?: string
    username: string
    description?: string
    cuisine?: string
    image_url?: string
    cover_url?: string
    phone?: string
    address?: string
    wilaya?: string
    latitude?: number
    longitude?: number
    working_hours?: string
    is_active: boolean
    is_open?: boolean
    is_verified: boolean
    delivery_enabled: boolean
    delivery_radius_km: number
    delivery_price_da: number
    free_delivery_min_da?: number
    delivery_zones?: DeliveryZone[]
    panic_mode: boolean
    panic_until?: string
    commission_rate: number // Default 5% (0% for Pro)
    subscription_tier?: SubscriptionTier
    status?: 'active' | 'pending' | 'suspended'
    rating?: number
    review_count?: number
    pickup_time?: number
    price_level?: number
    created_at: string
    updated_at?: string
}

export interface MenuItem {
    id: string
    restaurant_id: string
    name: string
    name_ar?: string
    description?: string
    description_ar?: string
    price_da: number
    discount_price_da?: number
    image_url?: string
    category: string
    available: boolean
    stock_quantity: number
    preparation_time_min: number
    created_at?: string
    updated_at?: string
}

export interface OrderItem {
    menu_item_id: string
    name: string
    name_ar?: string
    quantity: number
    price_da: number
    notes?: string
}

export interface DeliveryLocation {
    lat: number
    lng: number
    address: string
}

export interface Order {
    id: string
    order_number: number
    customer_id: string
    customer_name?: string
    customer_phone?: string
    restaurant_id: string
    restaurant_name?: string
    restaurant_phone?: string
    restaurant_image?: string
    status: OrderStatus
    items: OrderItem[]
    subtotal_da: number
    delivery_fee_da: number
    discount_da: number
    total_da: number
    delivery_location?: DeliveryLocation
    delivery_notes?: string
    is_delivery: boolean
    cancellation_reason?: string
    created_at: string
    updated_at: string
}

export interface FlashDealItem {
    menu_item_id: string
    name?: string
    name_ar?: string
    image_url?: string
    original_price_da?: number
    deal_price_da: number
    max_quantity?: number
    sold_quantity: number
    remaining_quantity?: number
}

export interface FlashDeal {
    id: string
    restaurant_id: string
    restaurant_name?: string
    title: string
    title_ar?: string
    description?: string
    discount_percent: number
    scope?: 'all' | 'items'
    max_quantity?: number
    sold_quantity?: number
    remaining_quantity?: number
    items?: FlashDealItem[]
    image_url?: string
    starts_at?: string
    ends_at: string
    is_active: boolean
    created_at?: string
    status?: 'active' | 'scheduled' | 'ended'
}

export interface Commission {
    id: string
    restaurant_id: string
    restaurant_name?: string
    subscription_tier?: SubscriptionTier
    order_id: string
    order_number?: number
    order_total_da: number
    commission_rate: number
    amount_da: number
    is_paid: boolean
    paid_at?: string
    created_at: string
}

export interface Subscription {
    id: string
    restaurant_id: string
    restaurant_name?: string
    tier: SubscriptionTier
    price_da: number
    status: SubscriptionStatus
    starts_at: string
    ends_at: string
    created_at: string
}

export interface Referral {
    id: string
    referrer_id: string
    referrer_name?: string
    referrer_phone?: string
    referrer_role: UserRole
    referred_id: string
    referred_name?: string
    referred_phone?: string
    reward_type: 'commission_free_month' | 'credit_500_da'
    reward_label: string
    status: ReferralStatus
    reward_claimed_at?: string
    created_at: string
}

export interface PayoutRequest {
    id: string
    restaurant_id: string
    amount_da: number
    status: PayoutStatus
    notes?: string
    created_at: string
    processed_at?: string
}

export type PayoutWithRestaurant = PayoutRequest & { restaurant_name?: string }

export interface AdminPayoutsResponse {
    payouts: PayoutWithRestaurant[]
    pending_count?: number
    total_pending_da?: number
}

export interface PlatformSettings {
    default_commission_rate: number
    pro_plan_price_da: number
    customer_referral_reward_da: number
    vendor_referral_free_months: number
    maintenance_mode: boolean
    support_phone: string
    updated_at: string
}

export interface PublicSettings {
    maintenance_mode: boolean
    support_phone: string
}

export interface OrderEvent {
    type: 'order_created' | 'order_updated' | 'panic_mode_updated'
    restaurant_id: string
    order?: Order
    panic_mode?: boolean
    timestamp: string
}

export interface ApiErrorBody {
    error: {
        code: string
        message: string
        details?: Record<string, unknown>
    }
}
