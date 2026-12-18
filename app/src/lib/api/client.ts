import type {
    ApiErrorBody,
    Commission,
    DeliveryZone,
    FlashDeal,
    MenuItem,
    Order,
    OrderEvent,
    OrderStatus,
    PayoutRequest,
    PlatformSettings,
    Referral,
    Restaurant,
    Subscription,
    User,
    UserRole,
} from '@/lib/types'

const TOKEN_KEY = 'jameats_auth_token'

export function getApiBaseUrl(): string {
    if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) {
        return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '')
    }
    if (typeof window !== 'undefined') {
        const host = window.location.hostname
        if (host === 'localhost' || host === '127.0.0.1') {
            return 'http://127.0.0.1:8787'
        }
        return window.location.origin
    }
    return 'http://127.0.0.1:8787'
}

export function getStoredToken(): string | null {
    if (typeof window === 'undefined') return null
    try {
        return window.localStorage.getItem(TOKEN_KEY)
    } catch {
        return null
    }
}

export function setStoredToken(token: string | null): void {
    if (typeof window === 'undefined') return
    try {
        if (token) {
            window.localStorage.setItem(TOKEN_KEY, token)
        } else {
            window.localStorage.removeItem(TOKEN_KEY)
        }
    } catch {
        // Ignore storage errors in private browsing
    }
}

export class ApiError extends Error {
    code: string
    status: number
    details?: Record<string, unknown>

    constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
        super(message)
        this.name = 'ApiError'
        this.status = status
        this.code = code
        this.details = details
    }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const base = getApiBaseUrl()
    const token = getStoredToken()
    const headers = new Headers(init.headers)
    if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json')
    }
    if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`)
    }

    const res = await fetch(`${base}${path}`, {
        ...init,
        headers,
    })

    const text = await res.text()
    let data: unknown = null
    if (text) {
        try {
            data = JSON.parse(text)
        } catch {
            data = null
        }
    }

    if (!res.ok) {
        const errBody = data as ApiErrorBody | null
        const code = errBody?.error?.code || 'HTTP_ERROR'
        const msg = errBody?.error?.message || `HTTP ${res.status}`
        throw new ApiError(res.status, code, msg, errBody?.error?.details)
    }

    return data as T
}

// ============================================================
// Auth
// ============================================================

export interface SendOtpResponse {
    sent: boolean
    expires_in_sec: number
    dev_otp?: string
}

export interface VerifyOtpResponse {
    token: string
    user: User
}

export interface AuthProvidersResponse {
    phone_otp: boolean
    dev_otp_enabled: boolean
    google: boolean
}

const STATIC_RESTAURANT_IDS = new Set([
    'rest-shami-1',
    'rest-burger-2',
    'rest-pizza-3',
    'rest-sushi-4',
    'rest-coffee-5',
])

export function getRestaurantHref(restaurantId: string): string {
    if (STATIC_RESTAURANT_IDS.has(restaurantId)) {
        return `/restaurant/${restaurantId}`
    }
    return `/restaurant/_?id=${encodeURIComponent(restaurantId)}`
}

export function fetchAuthProviders() {
    return request<AuthProvidersResponse>('/api/auth/providers')
}

export function getGoogleSignInUrl(role: Extract<UserRole, 'customer' | 'vendor'> = 'customer', next?: string | null): string {
    const base = getApiBaseUrl()
    const qs = new URLSearchParams({ role })
    if (next && next.startsWith('/') && !next.startsWith('//')) {
        qs.set('next', next)
    }
    return `${base}/api/auth/google/start?${qs.toString()}`
}

export function sendOtp(phone: string, role?: UserRole) {
    return request<SendOtpResponse>('/api/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ phone, role }),
    })
}

export function verifyOtp(phone: string, code: string, name?: string, role?: UserRole) {
    return request<VerifyOtpResponse>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phone, code, name, role }),
    })
}

export function fetchMe() {
    return request<{ user: User }>('/api/auth/me')
}

export function updateProfile(payload: { name?: string; phone?: string; preferences?: Record<string, unknown> }) {
    return request<{ user: User }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

// ============================================================
// Public Catalog & Search
// ============================================================

export function fetchRestaurants(params?: { category?: string; active_only?: boolean }) {
    const qs = new URLSearchParams()
    if (params?.category) qs.set('category', params.category)
    if (params?.active_only !== undefined) qs.set('active_only', String(params.active_only))
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<{ restaurants: Restaurant[] }>(`/api/restaurants${suffix}`)
}

export function fetchRestaurantDetail(id: string) {
    return request<{ restaurant: Restaurant; menu_items: MenuItem[] }>(`/api/restaurants/${encodeURIComponent(id)}`)
}

export function fetchFlashDeals() {
    return request<{ deals: FlashDeal[] }>('/api/flash-deals')
}

export function searchCatalog(q: string, filter: 'all' | 'restaurants' | 'products' = 'all') {
    const qs = new URLSearchParams({ q, filter })
    return request<{ restaurants: Restaurant[]; products: (MenuItem & { restaurant_name?: string; restaurant_name_ar?: string })[] }>(`/api/search?${qs.toString()}`)
}

// ============================================================
// Customer Orders & Real-Time Subscription
// ============================================================

export interface CreateOrderPayload {
    restaurant_id: string
    items: {
        menu_item_id: string
        quantity: number
        notes?: string
    }[]
    is_delivery: boolean
    delivery_location?: {
        lat: number
        lng: number
        address: string
    }
    delivery_notes?: string
}

export function createOrderApi(payload: CreateOrderPayload) {
    return request<{ order: Order }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function fetchMyOrders() {
    return request<{ orders: Order[] }>('/api/orders')
}

export function fetchOrderById(id: string) {
    return request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}`)
}

export function cancelOrderApi(id: string, reason?: string) {
    return request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
    })
}

// ============================================================
// Vendor Portal API
// ============================================================

export function fetchVendorOverview() {
    return request<{
        restaurant: Restaurant
        stats: {
            today_orders: number
            today_revenue_da: number
            active_orders: number
            rating: number
            pending_commission_da: number
        }
        recent_orders: Order[]
    }>('/api/vendor/overview')
}

export function fetchVendorKitchenOrders() {
    return request<{ orders: Order[]; panic_mode: boolean }>('/api/vendor/kitchen/orders')
}

export function updateVendorOrderStatus(orderId: string, status: OrderStatus, reason?: string) {
    return request<{ order: Order }>(`/api/vendor/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
    })
}

export function updateVendorPanicMode(panicMode: boolean, durationMinutes?: number) {
    return request<{ restaurant: Restaurant }>('/api/vendor/panic', {
        method: 'PATCH',
        body: JSON.stringify({ panic_mode: panicMode, duration_minutes: durationMinutes }),
    })
}

export function fetchVendorMenu() {
    return request<{ items: MenuItem[] }>('/api/vendor/menu')
}

export function createVendorMenuItem(payload: Omit<MenuItem, 'id' | 'restaurant_id' | 'created_at' | 'updated_at'>) {
    return request<{ item: MenuItem }>('/api/vendor/menu', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function updateVendorMenuItem(id: string, payload: Partial<MenuItem>) {
    return request<{ item: MenuItem }>(`/api/vendor/menu/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function deleteVendorMenuItem(id: string) {
    return request<{ deleted: boolean }>(`/api/vendor/menu/${encodeURIComponent(id)}`, {
        method: 'DELETE',
    })
}

export function updateVendorDelivery(payload: {
    delivery_enabled: boolean
    delivery_radius_km: number
    delivery_price_da: number
    free_delivery_min_da?: number
    delivery_zones?: DeliveryZone[]
}) {
    return request<{ restaurant: Restaurant }>('/api/vendor/delivery', {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function updateVendorSettings(payload: Partial<Restaurant>) {
    return request<{ restaurant: Restaurant }>('/api/vendor/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function deleteVendorRestaurant() {
    return request<{ deleted: boolean }>('/api/vendor/settings', {
        method: 'DELETE',
    })
}

export function fetchVendorEarnings(period: 'week' | 'month' | 'year' = 'month') {
    return request<{
        period: string
        gross_revenue_da: number
        commission_due_da: number
        net_balance_da: number
        subscription_tier: 'free' | 'pro'
        commission_rate: number
        transactions: { id: string; order_number: number; amount_da: number; commission_da: number; created_at: string }[]
        payouts: PayoutRequest[]
    }>(`/api/vendor/earnings?period=${period}`)
}

export function requestVendorPayout(amount_da: number, notes?: string) {
    return request<{ payout: PayoutRequest }>('/api/vendor/payouts', {
        method: 'POST',
        body: JSON.stringify({ amount_da, notes }),
    })
}

export function subscribeVendorPro() {
    return request<{ subscription: Subscription; restaurant: Restaurant }>('/api/vendor/subscribe', {
        method: 'POST',
    })
}

// ============================================================
// Admin Portal API
// ============================================================

export interface AdminOverviewResponse {
    total_revenue_da: number
    total_orders: number
    active_vendors: number
    pending_vendors: number
    pending_commissions_da: number
    pro_subscribers: number
    vendors: Restaurant[]
}

export function fetchAdminOverview() {
    return request<AdminOverviewResponse>('/api/admin/overview')
}

export function fetchAdminVendors(status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : ''
    return request<{
        status: string
        total: number
        counts: { all: number; active: number; pending: number; suspended: number }
        vendors: Restaurant[]
    }>(`/api/admin/vendors${qs}`)
}

export function updateAdminVendor(id: string, payload: { is_verified?: boolean; is_active?: boolean; commission_rate?: number; status?: 'active' | 'pending' | 'suspended' }) {
    return request<{ vendor: Restaurant }>(`/api/admin/vendors/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function fetchAdminCommissions(filter?: 'all' | 'pending' | 'paid' | 'pro') {
    const qs = filter ? `?filter=${encodeURIComponent(filter)}` : ''
    return request<{
        total_pending_da: number
        total_collected_da: number
        commissions: Commission[]
    }>(`/api/admin/commissions${qs}`)
}

export function markCommissionPaid(id: string) {
    return request<{ commission: Commission }>(`/api/admin/commissions/${encodeURIComponent(id)}/collect`, {
        method: 'POST',
    })
}

export function fetchAdminSubscriptions() {
    return request<{
        active_pro_count: number
        total_pro_revenue_da: number
        subscriptions: Subscription[]
    }>('/api/admin/subscriptions')
}

export function createAdminSubscription(payload: { restaurant_id: string; tier: 'free' | 'pro'; months: number }) {
    return request<{ subscription: Subscription }>('/api/admin/subscriptions', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function fetchAdminReferrals() {
    return request<{
        total_referrals: number
        pending_count: number
        claimed_count: number
        referrals: Referral[]
    }>('/api/admin/referrals')
}

export function approveAdminReferral(id: string) {
    return request<{ referral: Referral }>(`/api/admin/referrals/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
    })
}

export function fetchAdminSettings() {
    return request<PlatformSettings>('/api/admin/settings')
}

export function updateAdminSettings(payload: Partial<PlatformSettings>) {
    return request<PlatformSettings>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

// ============================================================
// Real-Time WebSocket / Polling Helper
// ============================================================

export interface WsTicketResponse {
    ticket: string
    expires_in_sec: number
}

export function createWsTicket() {
    return request<WsTicketResponse>('/api/auth/ws-ticket', {
        method: 'POST',
    })
}

export function subscribeOrderEvents(
    channel: { kind: 'order'; id: string } | { kind: 'kitchen'; restaurantId: string },
    onEvent: (event: OrderEvent) => void,
    onFallbackPoll?: () => void
): () => void {
    if (typeof window === 'undefined') return () => {}

    const base = getApiBaseUrl()
    const wsBase = base.replace(/^http/i, 'ws')
    const token = getStoredToken()

    let closed = false
    let ws: WebSocket | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null

    const startPollingFallback = () => {
        if (closed || pollTimer || !onFallbackPoll) return
        pollTimer = setInterval(() => {
            if (!closed) onFallbackPoll()
        }, 5000)
    }

    if (!token) {
        startPollingFallback()
        return () => {
            closed = true
            if (pollTimer) clearInterval(pollTimer)
        }
    }

    void (async () => {
        try {
            const { ticket } = await createWsTicket()
            if (closed) return
            const params = new URLSearchParams({ ticket })
            if (channel.kind === 'kitchen' && channel.restaurantId) {
                params.set('restaurant_id', channel.restaurantId)
            }
            const path =
                channel.kind === 'order'
                    ? `/api/orders/${encodeURIComponent(channel.id)}/ws?${params.toString()}`
                    : `/api/vendor/kitchen/ws?${params.toString()}`

            ws = new WebSocket(`${wsBase}${path}`)
            ws.onmessage = (msg) => {
                try {
                    const parsed = JSON.parse(msg.data) as OrderEvent
                    onEvent(parsed)
                } catch {
                    // Ignore malformed keepalive frames
                }
            }
            ws.onerror = () => startPollingFallback()
            ws.onclose = () => {
                if (!closed) startPollingFallback()
            }
        } catch {
            startPollingFallback()
        }
    })()

    return () => {
        closed = true
        if (pollTimer) clearInterval(pollTimer)
        if (ws && ws.readyState < WebSocket.CLOSING) {
            ws.close()
        }
    }
}
