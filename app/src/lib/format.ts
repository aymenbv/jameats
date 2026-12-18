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

/** Formats an Algerian Dinar value with locale thousands separators. */
export function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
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

/** Formats an ISO date relative to today (اليوم / أمس / منذ X أيام / Arabic month+day). */
export function formatRelativeDate(dateString: string): string {
    const date = new Date(dateString)
    if (Number.isNaN(date.getTime())) return dateString
    const diffDays = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24))
    if (diffDays <= 0) return 'اليوم'
    if (diffDays === 1) return 'أمس'
    if (diffDays < 7) return `منذ ${diffDays} أيام`
    return date.toLocaleDateString('ar-DZ', { day: 'numeric', month: 'short' })
}

/** Formats elapsed time since an ISO timestamp (الآن / X دقيقة / X ساعة / X يوم). */
export function formatRelativeTime(iso: string): string {
    const timestamp = new Date(iso).getTime()
    if (!Number.isFinite(timestamp)) return ''
    const diffMinutes = Math.floor((Date.now() - timestamp) / 60000)
    if (diffMinutes < 1) return 'الآن'
    if (diffMinutes < 60) return `${diffMinutes} دقيقة`
    const hours = Math.floor(diffMinutes / 60)
    if (hours < 24) return `${hours} ساعة`
    return `${Math.floor(hours / 24)} يوم`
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
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
    },
    pending: {
        label: 'بانتظار الاعتماد',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    },
    suspended: {
        label: 'موقوف',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
    },
}

export const ORDER_STATUS_META: Record<
    OrderStatus,
    { label: string; vendorLabel: string; color: string; badgeClass: string }
> = {
    pending: {
        label: 'في الانتظار',
        vendorLabel: 'جديد',
        color: '#6b7280',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    accepted: {
        label: 'مقبول',
        vendorLabel: 'مقبول',
        color: '#3b82f6',
        badgeClass: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
    },
    cooking: {
        label: 'يتم التحضير',
        vendorLabel: 'قيد الطهي',
        color: '#f59e0b',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    },
    ready: {
        label: 'جاهز للاستلام',
        vendorLabel: 'جاهز',
        color: '#22c55e',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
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
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
    },
}

export const PAYOUT_STATUS_META: Record<PayoutStatus, StatusMeta> = {
    pending: {
        label: 'قيد المراجعة',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)] border-[var(--warning)]/20',
    },
    approved: {
        label: 'موافق عليه',
        badgeClass: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    },
    paid: {
        label: 'مدفوع',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20',
    },
    rejected: {
        label: 'مرفوض',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20',
    },
}

export const SUBSCRIPTION_STATUS_META: Record<SubscriptionStatus, StatusMeta> = {
    active: {
        label: 'نشط',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)]',
    },
    expired: {
        label: 'منتهي',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)]',
    },
    cancelled: {
        label: 'ملغى',
        badgeClass: 'bg-[var(--error)]/10 text-[var(--error)]',
    },
}

export const REFERRAL_STATUS_META: Record<ReferralStatus, StatusMeta> = {
    pending: {
        label: 'معلقة',
        badgeClass: 'bg-[var(--warning)]/10 text-[var(--warning)]',
    },
    approved: {
        label: 'موافق عليها',
        badgeClass: 'bg-blue-500/10 text-blue-500',
    },
    claimed: {
        label: 'تم الاستلام',
        badgeClass: 'bg-[var(--success)]/10 text-[var(--success)]',
    },
}
