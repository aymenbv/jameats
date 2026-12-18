'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, MessageCircle, Phone } from 'lucide-react'
import { fetchPublicSettings } from '@/lib/api/client'
import { getVendorStatus, VENDOR_STATUS_META } from '@/lib/format'
import type { Restaurant } from '@/lib/types'

let cachedSupportPhone: string | null = null
let pendingSupportRequest: Promise<string> | null = null

function loadSupportPhone(): Promise<string> {
    if (cachedSupportPhone !== null) {
        return Promise.resolve(cachedSupportPhone)
    }
    if (!pendingSupportRequest) {
        pendingSupportRequest = fetchPublicSettings()
            .then((settings) => {
                const phone = (settings.support_phone ?? '').trim()
                cachedSupportPhone = phone
                return phone
            })
            .catch(() => '')
            .finally(() => {
                pendingSupportRequest = null
            })
    }
    return pendingSupportRequest
}

export function useSupportPhone(): string {
    const [phone, setPhone] = useState<string>(() => cachedSupportPhone ?? '')

    useEffect(() => {
        if (cachedSupportPhone !== null) {
            return
        }
        let cancelled = false
        void loadSupportPhone().then((resolved) => {
            if (!cancelled) setPhone(resolved)
        })
        return () => {
            cancelled = true
        }
    }, [])

    return phone
}

export function buildWhatsAppUrl(phone: string, message: string): string {
    const digits = phone.replace(/\D/g, '')
    const normalized = digits.startsWith('00') ? digits.slice(2) : digits
    return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}

export function VendorContactActions({
    phone,
    whatsappMessage,
    whatsappLabel = 'تواصل عبر واتساب',
    callLabel = 'اتصال هاتفي',
    tone = 'default',
}: {
    phone: string
    whatsappMessage: string
    whatsappLabel?: string
    callLabel?: string
    tone?: 'default' | 'on-primary'
}) {
    const trimmed = phone.trim()
    if (!trimmed) return null

    const waHref = buildWhatsAppUrl(trimmed, whatsappMessage)
    const waClass =
        tone === 'on-primary'
            ? 'inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] text-[var(--text-primary)] px-4 py-2.5 text-xs font-bold shadow-sm hover:opacity-95 transition-opacity'
            : 'inline-flex items-center gap-1.5 rounded-full bg-[#25D366] text-white px-4 py-2 text-xs font-bold shadow-sm hover:opacity-95 transition-opacity'
    const callClass =
        tone === 'on-primary'
            ? 'inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-white/10 text-[var(--on-primary)] px-4 py-2.5 text-xs font-bold hover:bg-white/20 transition-colors'
            : 'inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] px-4 py-2 text-xs font-bold hover:border-[var(--primary)] transition-colors'

    return (
        <div className="flex flex-wrap items-center gap-2">
            <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className={waClass}
            >
                <MessageCircle size={15} aria-hidden="true" />
                {whatsappLabel}
            </a>
            <a href={`tel:${trimmed}`} className={callClass}>
                <Phone size={14} aria-hidden="true" />
                <span>{callLabel}</span>
                <span className="opacity-80" dir="ltr">{trimmed}</span>
            </a>
        </div>
    )
}

export function VendorModerationBanner({
    restaurant,
    suspendedMessage = 'تم إيقاف المنشأة من قبل الإدارة. لا يمكن تعديل البيانات أو استقبال الطلبات حتى إعادة تفعيلها.',
}: {
    restaurant: Restaurant
    suspendedMessage?: string
}) {
    const supportPhone = useSupportPhone()
    const status = getVendorStatus(restaurant)
    if (status === 'active') return null

    const meta = VENDOR_STATUS_META[status]
    const waMessage =
        status === 'pending'
            ? `السلام عليكم، أرغب في اعتماد وتفعيل مطعمي «${restaurant.name}» (@${restaurant.username}) على منصة JamEats.`
            : `السلام عليكم، أرغب في الاستفسار وتسوية وضعية مطعمي الموقوف «${restaurant.name}» (@${restaurant.username}) على منصة JamEats.`

    return (
        <div
            role="status"
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm font-semibold ${meta.badgeClass}`}
        >
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2.5">
                <div>
                    <p className="font-bold">{meta.label}</p>
                    <p className="mt-1 text-xs leading-relaxed">
                        {status === 'pending'
                            ? 'منشأتك بانتظار الاعتماد من الإدارة. تواصل معنا عبر واتساب أو الهاتف لتسريع التفعيل.'
                            : suspendedMessage}
                    </p>
                </div>
                {supportPhone && (
                    <VendorContactActions
                        phone={supportPhone}
                        whatsappMessage={waMessage}
                        whatsappLabel={status === 'pending' ? 'واتساب لاعتماد الحساب' : 'تواصل عبر واتساب'}
                    />
                )}
            </div>
        </div>
    )
}
