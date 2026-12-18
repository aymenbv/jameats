import type {
    AdminPayoutsResponse,
    ApiErrorBody,
    Commission,
    DeliveryZone,
    FlashDeal,
    MenuItem,
    Order,
    OrderEvent,
    OrderStatus,
    PayoutRequest,
    PayoutStatus,
    PayoutWithRestaurant,
    PlatformSettings,
    PublicSettings,
    Referral,
    Restaurant,
    Subscription,
    User,
    UserRole,
} from '@/lib/types'

const TOKEN_KEY = 'jameats_auth_token'
const REQUEST_TIMEOUT_MS = 15_000

function withRestaurantId(path: string, restaurantId?: string | null): string {
    if (!restaurantId) return path
    const trimmed = restaurantId.trim()
    if (!trimmed) return path
    const separator = path.includes('?') ? '&' : '?'
    return `${path}${separator}restaurant_id=${encodeURIComponent(trimmed)}`
}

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

    const controller = new AbortController()
    const externalSignal = init.signal
    const onExternalAbort = () => controller.abort()
    if (externalSignal) {
        if (externalSignal.aborted) {
            controller.abort()
        } else {
            externalSignal.addEventListener('abort', onExternalAbort, { once: true })
        }
    }
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

    let res: Response
    let text: string
    try {
        res = await fetch(`${base}${path}`, {
            ...init,
            headers,
            signal: controller.signal,
        })
        text = await res.text()
    } catch (error) {
        if (error instanceof ApiError) throw error
        if (externalSignal?.aborted) {
            throw new ApiError(0, 'REQUEST_ABORTED', 'تم إلغاء الطلب.')
        }
        if (controller.signal.aborted) {
            throw new ApiError(
                408,
                'REQUEST_TIMEOUT',
                'انتهت مهلة الاتصال بالخادم. تحقق من اتصالك وحاول مجدداً.'
            )
        }
        throw new ApiError(0, 'NETWORK_ERROR', 'تعذر الاتصال بالخادم. تحقق من اتصالك بالإنترنت.')
    } finally {
        clearTimeout(timeoutId)
        externalSignal?.removeEventListener('abort', onExternalAbort)
    }

    let data: unknown = null
    if (text) {
        try {
            data = JSON.parse(text)
        } catch {
            data = null
        }
    }

    if (!res.ok) {
        if (res.status === 401 && token && !path.startsWith('/api/auth/otp/')) {
            setStoredToken(null)
        }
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
    whatsapp_phone_verify: boolean
}

export interface WhatsAppPhoneStartResponse {
    code: string
    wa_url: string
    business_phone: string
    expires_in_sec: number
}

export interface WhatsAppPhoneStatusResponse {
    status: 'none' | 'pending' | 'verified' | 'conflict' | 'invalid_phone' | 'expired'
    phone?: string
    expires_in_sec?: number
    user?: User
    token?: string
}

export interface MyReferralItem {
    id: string
    referred_name: string
    reward_type: 'commission_free_month' | 'credit_500_da' | string
    reward_label: string
    status: 'pending' | 'approved' | 'claimed'
    reward_claimed_at?: string
    created_at: string
}

export interface MyReferralsResponse {
    referral_code?: string
    referred_by_name?: string
    customer_reward_points: number
    vendor_free_months: number
    total_invited: number
    pending_count: number
    claimed_count: number
    referrals: MyReferralItem[]
}

export interface ApplyReferralResponse {
    user: User
    referral: MyReferralItem
    referrer_name: string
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

export function getFlashDealHref(restaurantId: string, dealId: string): string {
    const base = getRestaurantHref(restaurantId)
    const separator = base.includes('?') ? '&' : '?'
    return `${base}${separator}deal=${encodeURIComponent(dealId)}`
}

export function fetchAuthProviders() {
    return request<AuthProvidersResponse>('/api/auth/providers')
}

export function getGoogleSignInUrl(role: Extract<UserRole, 'customer' | 'vendor'> = 'customer', next?: string | null): string {
    const base = getApiBaseUrl()
    const qs = new URLSearchParams({ role })
    if (next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\')) {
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

export function startWhatsAppPhoneVerification() {
    return request<WhatsAppPhoneStartResponse>('/api/auth/phone/whatsapp/start', {
        method: 'POST',
    })
}

export function fetchWhatsAppPhoneStatus() {
    return request<WhatsAppPhoneStatusResponse>('/api/auth/phone/whatsapp/status')
}

export function fetchMyReferrals() {
    return request<MyReferralsResponse>('/api/auth/referrals')
}

export function applyReferralCode(code: string) {
    return request<ApplyReferralResponse>('/api/auth/referral/apply', {
        method: 'POST',
        body: JSON.stringify({ code }),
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
    return request<{
        restaurant: Restaurant
        menu_items: MenuItem[]
        active_deals?: FlashDeal[]
    }>(`/api/restaurants/${encodeURIComponent(id)}`)
}

export function fetchFlashDeals() {
    return request<{ deals: FlashDeal[] }>('/api/flash-deals')
}

export function fetchPublicSettings() {
    return request<PublicSettings>('/api/public/settings')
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
    expected_discount_da?: number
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

export function fetchVendorRestaurants() {
    return request<{ restaurants: Restaurant[] }>('/api/vendor/restaurants')
}

export interface CreateVendorRestaurantPayload {
    name: string
    name_ar?: string
    username?: string
    description?: string
    cuisine?: string
    phone?: string
    address?: string
    wilaya?: string
    working_hours?: string
    delivery_enabled?: boolean
    pickup_time?: number
}

export function createVendorRestaurant(payload: CreateVendorRestaurantPayload) {
    return request<{ restaurant: Restaurant }>('/api/vendor/restaurants', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function fetchVendorOverview(restaurantId?: string) {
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
    }>(withRestaurantId('/api/vendor/overview', restaurantId))
}

export function fetchVendorKitchenOrders(restaurantId?: string) {
    return request<{ orders: Order[]; panic_mode: boolean; panic_until?: string | null }>(
        withRestaurantId('/api/vendor/kitchen/orders', restaurantId)
    )
}

export function updateVendorOrderStatus(
    orderId: string,
    status: OrderStatus,
    reason?: string,
    restaurantId?: string
) {
    return request<{ order: Order }>(
        withRestaurantId(`/api/vendor/orders/${encodeURIComponent(orderId)}/status`, restaurantId),
        {
            method: 'PATCH',
            body: JSON.stringify({ status, reason }),
        }
    )
}

export function updateVendorPanicMode(
    panicMode: boolean,
    durationMinutes?: number,
    restaurantId?: string
) {
    return request<{ restaurant: Restaurant }>(withRestaurantId('/api/vendor/panic', restaurantId), {
        method: 'PATCH',
        body: JSON.stringify({ panic_mode: panicMode, duration_minutes: durationMinutes }),
    })
}

export function fetchVendorMenu(restaurantId?: string) {
    return request<{ items: MenuItem[] }>(withRestaurantId('/api/vendor/menu', restaurantId))
}

export function createVendorMenuItem(
    payload: Omit<MenuItem, 'id' | 'restaurant_id' | 'created_at' | 'updated_at'>,
    restaurantId?: string
) {
    return request<{ item: MenuItem }>(withRestaurantId('/api/vendor/menu', restaurantId), {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export type UpdateVendorMenuItemPayload = Omit<
    Partial<MenuItem>,
    'discount_price_da' | 'name_ar' | 'description' | 'description_ar' | 'image_url'
> & {
    discount_price_da?: number | null
    name_ar?: string | null
    description?: string | null
    description_ar?: string | null
    image_url?: string | null
}

export function updateVendorMenuItem(
    id: string,
    payload: UpdateVendorMenuItemPayload,
    restaurantId?: string
) {
    return request<{ item: MenuItem }>(
        withRestaurantId(`/api/vendor/menu/${encodeURIComponent(id)}`, restaurantId),
        {
            method: 'PATCH',
            body: JSON.stringify(payload),
        }
    )
}

export function deleteVendorMenuItem(id: string, restaurantId?: string) {
    return request<{ deleted: boolean }>(
        withRestaurantId(`/api/vendor/menu/${encodeURIComponent(id)}`, restaurantId),
        {
            method: 'DELETE',
        }
    )
}

export interface CreateFlashDealItemPayload {
    menu_item_id: string
    deal_price_da: number
    max_quantity?: number | null
}

export interface CreateFlashDealPayload {
    title: string
    title_ar?: string
    description?: string
    scope: 'all' | 'items'
    discount_percent?: number
    max_quantity?: number | null
    items?: CreateFlashDealItemPayload[]
    image_url?: string
    duration_hours?: number
    starts_at?: string
    ends_at?: string
}

export interface VendorDealLimits {
    max_concurrent: number
    max_weekly: number
    min_duration_hours: number
    max_duration_hours: number
}

export interface VendorDealsResponse {
    deals: FlashDeal[]
    limits: VendorDealLimits
}

export function fetchVendorDeals(restaurantId?: string) {
    return request<VendorDealsResponse>(withRestaurantId('/api/vendor/deals', restaurantId))
}

export function createVendorDeal(payload: CreateFlashDealPayload, restaurantId?: string) {
    return request<{ deal: FlashDeal }>(withRestaurantId('/api/vendor/deals', restaurantId), {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function updateVendorDelivery(
    payload: {
        delivery_enabled: boolean
        delivery_radius_km: number
        delivery_price_da: number
        free_delivery_min_da?: number | null
        delivery_zones?: DeliveryZone[]
    },
    restaurantId?: string
) {
    return request<{ restaurant: Restaurant }>(withRestaurantId('/api/vendor/delivery', restaurantId), {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export type VendorSettingsUpdatePayload = Omit<Partial<Restaurant>, 'latitude' | 'longitude'> & {
    latitude?: number | null
    longitude?: number | null
}

export function updateVendorSettings(payload: VendorSettingsUpdatePayload, restaurantId?: string) {
    return request<{ restaurant: Restaurant }>(withRestaurantId('/api/vendor/settings', restaurantId), {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function deleteVendorRestaurant(restaurantId?: string) {
    return request<{ deleted: boolean; soft_deleted?: boolean; restaurant?: Restaurant }>(
        withRestaurantId('/api/vendor/settings', restaurantId),
        {
            method: 'DELETE',
        }
    )
}

export function fetchVendorEarnings(
    period: 'week' | 'month' | 'year' = 'month',
    restaurantId?: string
) {
    return request<{
        period: string
        gross_revenue_da: number
        commission_due_da: number
        net_balance_da: number
        available_balance_da?: number
        subscription_tier: 'free' | 'pro'
        commission_rate: number
        pro_plan_price_da?: number
        transactions: { id: string; order_number: number; amount_da: number; commission_da: number; created_at: string }[]
        transactions_truncated?: boolean
        payouts: PayoutRequest[]
    }>(withRestaurantId(`/api/vendor/earnings?period=${period}`, restaurantId))
}

export function requestVendorPayout(amount_da: number, notes?: string, restaurantId?: string) {
    return request<{ payout: PayoutRequest }>(withRestaurantId('/api/vendor/payouts', restaurantId), {
        method: 'POST',
        body: JSON.stringify({ amount_da, notes }),
    })
}

export function subscribeVendorPro(restaurantId?: string) {
    return request<{ subscription: Subscription; restaurant: Restaurant }>(
        withRestaurantId('/api/vendor/subscribe', restaurantId),
        {
            method: 'POST',
        }
    )
}

// ============================================================
// Admin Portal API
// ============================================================

export interface AdminOverviewResponse {
    total_revenue_da: number
    total_gmv_da?: number
    collected_commissions_da?: number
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

export interface CreateAdminVendorPayload {
    name: string
    name_ar?: string
    username?: string
    description?: string
    cuisine?: string
    phone?: string
    address?: string
    wilaya?: string
    working_hours?: string
    owner_id?: string
    owner_email?: string
    owner_phone?: string
    owner_name?: string
    commission_rate?: number
    is_verified?: boolean
    delivery_enabled?: boolean
    pickup_time?: number
}

export interface CreateAdminVendorResponse {
    vendor: Restaurant
    owner: {
        id: string
        name: string
        phone?: string | null
        email?: string | null
        role: UserRole
        created: boolean
    }
}

export function createAdminVendor(payload: CreateAdminVendorPayload) {
    return request<CreateAdminVendorResponse>('/api/admin/vendors', {
        method: 'POST',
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
        approved_count?: number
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

export function fetchAdminPayouts(status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : ''
    return request<AdminPayoutsResponse>(`/api/admin/payouts${qs}`)
}

export function updateAdminPayout(id: string, status: PayoutStatus, notes?: string) {
    return request<{ payout: PayoutWithRestaurant }>(`/api/admin/payouts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, notes }),
    })
}

export interface AdminDealsResponse {
    total_deals: number
    active_count: number
    scheduled_count: number
    ended_count: number
    deals: FlashDeal[]
}

export function fetchAdminDeals(status?: 'all' | 'active' | 'scheduled' | 'ended') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : ''
    return request<AdminDealsResponse>(`/api/admin/deals${qs}`)
}

export function createAdminDeal(payload: CreateFlashDealPayload & { restaurant_id: string }) {
    return request<{ deal: FlashDeal }>('/api/admin/deals', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export function updateAdminDeal(id: string, payload: { is_active: boolean }) {
    return request<{ deal: FlashDeal }>(`/api/admin/deals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
    })
}

export function deleteAdminDeal(id: string) {
    return request<{ deleted: boolean }>(`/api/admin/deals/${encodeURIComponent(id)}`, {
        method: 'DELETE',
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

    let closed = false
    let ws: WebSocket | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let reconnectAttempt = 0

    const stopPollingFallback = () => {
        if (pollTimer) {
            clearInterval(pollTimer)
            pollTimer = null
        }
    }

    const startPollingFallback = () => {
        if (closed || pollTimer || !onFallbackPoll) return
        pollTimer = setInterval(() => {
            if (!closed) onFallbackPoll()
        }, 5000)
    }

    const scheduleReconnect = () => {
        if (closed || reconnectTimer) return
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(reconnectAttempt, 5))
        reconnectAttempt += 1
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            if (!closed) void connect()
        }, delay)
    }

    const connect = async () => {
        if (closed) return
        const token = getStoredToken()
        if (!token) {
            startPollingFallback()
            return
        }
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

            const socket = new WebSocket(`${wsBase}${path}`)
            ws = socket
            socket.onopen = () => {
                if (closed) {
                    socket.close()
                    return
                }
                reconnectAttempt = 0
                stopPollingFallback()
            }
            socket.onmessage = (msg) => {
                try {
                    const parsed = JSON.parse(msg.data) as OrderEvent
                    onEvent(parsed)
                } catch {
                    // Ignore malformed keepalive frames
                }
            }
            socket.onerror = () => {
                startPollingFallback()
            }
            socket.onclose = () => {
                if (ws === socket) ws = null
                if (closed) return
                startPollingFallback()
                scheduleReconnect()
            }
        } catch {
            if (closed) return
            startPollingFallback()
            scheduleReconnect()
        }
    }

    void connect()

    return () => {
        closed = true
        stopPollingFallback()
        if (reconnectTimer) {
            clearTimeout(reconnectTimer)
            reconnectTimer = null
        }
        if (ws && ws.readyState < WebSocket.CLOSING) {
            ws.close()
        }
        ws = null
    }
}
