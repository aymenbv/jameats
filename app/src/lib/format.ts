import type {
    OrderStatus,
    PayoutStatus,
    ReferralStatus,
    Restaurant,
    SubscriptionStatus,
} from './types'

export type VendorAccountStatus = 'active' | 'pending' | 'suspended'

export interface StatusMeta {
    label: string
    badgeClass: string
}

const DA_NUMBER_FORMAT = new Intl.NumberFormat('ar-DZ')

/** Formats an Algerian Dinar value with locale thousands separators. */
export function formatDa(value: number): string {
    return `${DA_NUMBER_FORMAT.format(value)} دج`
}

/** Returns the effective unit price after applying a valid discount. */
export function effectiveUnitPrice(priceDa: number, discountPriceDa?: number | null): number {
    if (
        typeof discountPriceDa === 'number' &&
        discountPriceDa > 0 &&
        discountPriceDa < priceDa
    ) {
        return discountPriceDa
    }
    return priceDa
}

/** Formats an ISO timestamp as `YYYY-MM-DD`, or `'—'` when absent. */
export function formatShortDate(iso?: string): string {
    if (!iso) return '—'
    return iso.slice(0, 10)
}

/** Formats an ISO timestamp in localized Arabic (`ar-DZ`), falling back to raw input. */
export function formatArabicDate(iso: string): string {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return date.toLocaleDateString('ar-DZ', { year: 'numeric', month: 'short', day: 'numeric' })
}

/** Formats an ISO timestamp with date and 24-hour time (`HH:MM`) in Arabic (`ar-DZ`). */
export function formatArabicDateTime(iso: string): string {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return date.toLocaleString('ar-DZ', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    })
}

interface ArabicUnitForms {
    one: string
    two: string
    few: string
    many: string
}

const MINUTE_FORMS: ArabicUnitForms = {
    one: 'دقيقة',
    two: 'دقيقتان',
    few: 'دقائق',
    many: 'دقيقة',
}

const HOUR_FORMS: ArabicUnitForms = {
    one: 'ساعة',
    two: 'ساعتان',
    few: 'ساعات',
    many: 'ساعة',
}

const DAY_FORMS: ArabicUnitForms = {
    one: 'يوم',
    two: 'يومان',
    few: 'أيام',
    many: 'يوم',
}

function formatArabicUnit(count: number, forms: ArabicUnitForms): string {
    if (count === 1) return forms.one
    if (count === 2) return forms.two
    if (count >= 3 && count <= 10) return `${count} ${forms.few}`
    return `${count} ${forms.many}`
}

/** Formats an ISO date relative to today (اليوم / أمس / منذ X أيام / Arabic month+day). */
export function formatRelativeDate(dateString: string): string {
    const date = new Date(dateString)
    if (Number.isNaN(date.getTime())) return dateString

    const today = new Date()
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    const dayDiff = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86_400_000)

    if (dayDiff <= 0) return 'اليوم'
    if (dayDiff === 1) return 'أمس'
    if (dayDiff === 2) return 'منذ يومين'
    if (dayDiff < 7) return `منذ ${dayDiff} أيام`
    return date.toLocaleDateString('ar-DZ', { day: 'numeric', month: 'short' })
}

/** Formats elapsed time since an ISO timestamp (الآن / X دقيقة / X ساعة / X يوم). */
export function formatRelativeTime(iso: string): string {
    const timestamp = new Date(iso).getTime()
    if (!Number.isFinite(timestamp)) return ''

    const diffMinutes = Math.floor((Date.now() - timestamp) / 60_000)
    if (diffMinutes <= 0) return 'الآن'
    if (diffMinutes < 60) return formatArabicUnit(diffMinutes, MINUTE_FORMS)

    const hours = Math.floor(diffMinutes / 60)
    if (hours < 24) return formatArabicUnit(hours, HOUR_FORMS)

    const days = Math.floor(hours / 24)
    return formatArabicUnit(days, DAY_FORMS)
}

/** Derives canonical moderation status from restaurant flags or explicit status. */
export function getVendorStatus(vendor: Restaurant): VendorAccountStatus {
    if (vendor.status) return vendor.status
    if (!vendor.is_verified) return 'pending'
    return vendor.is_active ? 'active' : 'suspended'
}

export const VENDOR_STATUS_META: Record<VendorAccountStatus, StatusMeta> = {
    active: {
        label: 'نشط',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
    pending: {
        label: 'بانتظار الاعتماد',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    suspended: {
        label: 'موقوف',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20',
    },
}

export const ORDER_STATUS_META: Record<
    OrderStatus,
    { label: string; vendorLabel: string; color: string; badgeClass: string }
> = {
    pending: {
        label: 'في الانتظار',
        vendorLabel: 'جديد',
        color: '#3b82f6',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    accepted: {
        label: 'مقبول',
        vendorLabel: 'مقبول',
        color: '#8b5cf6',
        badgeClass: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
    },
    cooking: {
        label: 'يتم التحضير',
        vendorLabel: 'قيد الطهي',
        color: '#f59e0b',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    ready: {
        label: 'جاهز للاستلام',
        vendorLabel: 'جاهز',
        color: '#22c55e',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
    delivered: {
        label: 'تم التسليم',
        vendorLabel: 'تم التسليم',
        color: '#22c55e',
        badgeClass: 'bg-[var(--text-secondary)]/10 text-[var(--text-secondary)] border-[var(--border)]',
    },
    cancelled: {
        label: 'ملغي',
        vendorLabel: 'ملغى',
        color: '#ef4444',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20',
    },
}

export const PAYOUT_STATUS_META: Record<PayoutStatus, StatusMeta> = {
    pending: {
        label: 'قيد المراجعة',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    approved: {
        label: 'موافق عليه',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    paid: {
        label: 'مدفوع',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
    rejected: {
        label: 'مرفوض',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20',
    },
}

export const SUBSCRIPTION_STATUS_META: Record<SubscriptionStatus, StatusMeta> = {
    active: {
        label: 'نشط',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
    expired: {
        label: 'منتهي',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    cancelled: {
        label: 'ملغى',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20',
    },
}

export const REFERRAL_STATUS_META: Record<ReferralStatus, StatusMeta> = {
    pending: {
        label: 'معلقة',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning-text)] border-[var(--warning)]/20',
    },
    approved: {
        label: 'موافق عليها',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    claimed: {
        label: 'تم الاستلام',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20',
    },
}
