'use client'

import { useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2, Flame, Loader2 } from 'lucide-react'
import type {
    CreateFlashDealItemPayload,
    CreateFlashDealPayload,
    VendorDealLimits,
} from '@/lib/api/client'
import { formatDa } from '@/lib/format'
import type { MenuItem } from '@/lib/types'

export interface FlashDealDraftItemSummary {
    menu_item_id: string
    name: string
    originalPriceDa: number
    dealPriceDa: number
    discountPercent: number
    maxQuantity: number | null
}

export interface FlashDealDraftSummary {
    scope: 'all' | 'items'
    title: string
    titleAr: string
    description: string
    imageUrl: string
    discountPercent: number
    maxQuantity: number | null
    items: FlashDealDraftItemSummary[]
    durationHours: number
    startsAtIso: string | null
}

interface ItemDealDraft {
    selected: boolean
    dealPriceDa: string
    maxQuantity: string
}

const EMPTY_ITEM_DRAFT: ItemDealDraft = {
    selected: false,
    dealPriceDa: '',
    maxQuantity: '',
}

const DEFAULT_LIMITS: VendorDealLimits = {
    max_concurrent: 2,
    max_weekly: 5,
    min_duration_hours: 1,
    max_duration_hours: 72,
}

const DURATION_PRESETS: { hours: number; label: string }[] = [
    { hours: 2, label: '2 ساعات' },
    { hours: 6, label: '6 ساعات' },
    { hours: 12, label: '12 ساعة' },
    { hours: 24, label: 'يوم (24 ساعة)' },
    { hours: 48, label: 'يومان (48 ساعة)' },
    { hours: 72, label: '3 أيام (72 ساعة)' },
]

const MIN_ITEM_DISCOUNT_PERCENT = 5
const MAX_ITEM_DISCOUNT_PERCENT = 80
const MIN_ALL_DISCOUNT_PERCENT = 5
const MAX_ALL_DISCOUNT_PERCENT = 70
const MAX_SCHEDULE_LEAD_HOURS = 48

function parsePositiveInteger(raw: string): number | null {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    const value = Number(trimmed)
    if (!Number.isInteger(value) || value <= 0) return null
    return value
}

function validateStartsAtInput(
    raw: string
): { iso: string | null; error: string | null } {
    if (!raw.trim()) return { iso: null, error: null }
    const parsedStart = new Date(raw)
    if (Number.isNaN(parsedStart.getTime())) {
        return { iso: null, error: 'وقت بداية العرض غير صالح' }
    }
    const nowMs = Date.now()
    if (parsedStart.getTime() + 60_000 < nowMs) {
        return { iso: null, error: 'وقت بداية العرض لا يمكن أن يكون في الماضي' }
    }
    if (parsedStart.getTime() > nowMs + MAX_SCHEDULE_LEAD_HOURS * 3_600_000) {
        return {
            iso: null,
            error: `لا يمكن جدولة بداية العرض لأكثر من ${MAX_SCHEDULE_LEAD_HOURS} ساعة مسبقاً`,
        }
    }
    return { iso: parsedStart.toISOString(), error: null }
}

interface FlashDealFormProps {
    menuItems: MenuItem[]
    limits?: VendorDealLimits
    submitLabel?: string
    disabled?: boolean
    submitting?: boolean
    onSubmit: (payload: CreateFlashDealPayload, summary: FlashDealDraftSummary) => void
}

export function FlashDealForm({
    menuItems,
    limits = DEFAULT_LIMITS,
    submitLabel = 'مراجعة وإطلاق العرض',
    disabled = false,
    submitting = false,
    onSubmit,
}: FlashDealFormProps) {
    const availableItems = menuItems.filter((item) => item.available && item.stock_quantity > 0)

    const [scope, setScope] = useState<'items' | 'all'>('items')
    const [title, setTitle] = useState('')
    const [titleAr, setTitleAr] = useState('')
    const [description, setDescription] = useState('')
    const [imageUrl, setImageUrl] = useState('')
    const [allDiscountPercent, setAllDiscountPercent] = useState('')
    const [allMaxQuantity, setAllMaxQuantity] = useState('')
    const [itemDrafts, setItemDrafts] = useState<Record<string, ItemDealDraft>>({})
    const [durationHours, setDurationHours] = useState('6')
    const [startsAtInput, setStartsAtInput] = useState('')
    const [formError, setFormError] = useState<string | null>(null)

    const minDuration = limits.min_duration_hours
    const maxDuration = limits.max_duration_hours
    const controlsDisabled = disabled || submitting

    const updateItemDraft = (itemId: string, patch: Partial<ItemDealDraft>) => {
        setItemDrafts((prev) => ({
            ...prev,
            [itemId]: { ...(prev[itemId] ?? EMPTY_ITEM_DRAFT), ...patch },
        }))
    }

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setFormError(null)

        if (availableItems.length === 0) {
            setFormError('لا توجد منتجات متاحة في قائمة المطعم لإطلاق عرض سريع')
            return
        }

        const trimmedTitle = title.trim()
        if (!trimmedTitle) {
            setFormError('عنوان العرض مطلوب')
            return
        }
        if (trimmedTitle.length > 100) {
            setFormError('عنوان العرض لا يتجاوز 100 حرف')
            return
        }
        const trimmedTitleAr = titleAr.trim()
        if (trimmedTitleAr.length > 100) {
            setFormError('العنوان بالعربية لا يتجاوز 100 حرف')
            return
        }
        const trimmedDescription = description.trim()
        if (trimmedDescription.length > 300) {
            setFormError('وصف العرض لا يتجاوز 300 حرف')
            return
        }
        const trimmedImageUrl = imageUrl.trim()
        if (
            trimmedImageUrl &&
            !(
                trimmedImageUrl.startsWith('https://') ||
                trimmedImageUrl.startsWith('http://') ||
                trimmedImageUrl.startsWith('/')
            )
        ) {
            setFormError('رابط صورة العرض غير صالح')
            return
        }

        const duration = Number(durationHours)
        if (!Number.isInteger(duration) || duration < minDuration || duration > maxDuration) {
            setFormError(`مدة العرض يجب أن تكون بين ${minDuration} و${maxDuration} ساعة`)
            return
        }

        const startsCheck = validateStartsAtInput(startsAtInput)
        if (startsCheck.error) {
            setFormError(startsCheck.error)
            return
        }
        const startsAtIso = startsCheck.iso

        let payload: CreateFlashDealPayload
        let summary: FlashDealDraftSummary

        if (scope === 'all') {
            const discount = Number(allDiscountPercent)
            if (
                !Number.isInteger(discount) ||
                discount < MIN_ALL_DISCOUNT_PERCENT ||
                discount > MAX_ALL_DISCOUNT_PERCENT
            ) {
                setFormError(
                    `نسبة الخصم يجب أن تكون بين ${MIN_ALL_DISCOUNT_PERCENT}% و${MAX_ALL_DISCOUNT_PERCENT}%`
                )
                return
            }
            let maxQuantity: number | null = null
            if (allMaxQuantity.trim() !== '') {
                maxQuantity = parsePositiveInteger(allMaxQuantity)
                if (maxQuantity === null) {
                    setFormError('إجمالي الكمية المخفّضة يجب أن يكون أكبر من صفر أو يُترك فارغاً')
                    return
                }
            }
            payload = {
                title: trimmedTitle,
                ...(trimmedTitleAr ? { title_ar: trimmedTitleAr } : {}),
                ...(trimmedDescription ? { description: trimmedDescription } : {}),
                ...(trimmedImageUrl ? { image_url: trimmedImageUrl } : {}),
                scope: 'all',
                discount_percent: discount,
                ...(maxQuantity !== null ? { max_quantity: maxQuantity } : {}),
                duration_hours: duration,
                ...(startsAtIso ? { starts_at: startsAtIso } : {}),
            }
            summary = {
                scope: 'all',
                title: trimmedTitle,
                titleAr: trimmedTitleAr,
                description: trimmedDescription,
                imageUrl: trimmedImageUrl,
                discountPercent: discount,
                maxQuantity,
                items: [],
                durationHours: duration,
                startsAtIso,
            }
        } else {
            const selectedItems = availableItems.filter(
                (item) => (itemDrafts[item.id] ?? EMPTY_ITEM_DRAFT).selected
            )
            if (selectedItems.length === 0) {
                setFormError('اختر منتجاً واحداً على الأقل لإدراجه في العرض السريع')
                return
            }

            const itemPayloads: CreateFlashDealItemPayload[] = []
            const itemSummaries: FlashDealDraftItemSummary[] = []
            let maxDiscountPercent = 0

            for (const item of selectedItems) {
                const draft = itemDrafts[item.id] ?? EMPTY_ITEM_DRAFT
                const displayName = item.name_ar || item.name
                const priceRaw = draft.dealPriceDa.trim()
                const price = Number(priceRaw)
                if (
                    priceRaw === '' ||
                    !Number.isInteger(price) ||
                    price <= 0 ||
                    price >= item.price_da
                ) {
                    setFormError(
                        `السعر المخفّض للمنتج «${displayName}» يجب أن يكون أكبر من 0 وأقل من ${formatDa(item.price_da)}`
                    )
                    return
                }
                const discountPercent = Math.round(
                    ((item.price_da - price) / item.price_da) * 100
                )
                if (
                    discountPercent < MIN_ITEM_DISCOUNT_PERCENT ||
                    discountPercent > MAX_ITEM_DISCOUNT_PERCENT
                ) {
                    setFormError(
                        `نسبة التخفيض على «${displayName}» (${discountPercent}%) يجب أن تكون بين ${MIN_ITEM_DISCOUNT_PERCENT}% و${MAX_ITEM_DISCOUNT_PERCENT}%`
                    )
                    return
                }
                let maxQuantity: number | null = null
                if (draft.maxQuantity.trim() !== '') {
                    maxQuantity = parsePositiveInteger(draft.maxQuantity)
                    if (maxQuantity === null) {
                        setFormError(
                            `كمية العرض للمنتج «${displayName}» يجب أن تكون أكبر من صفر أو تُترك فارغة`
                        )
                        return
                    }
                }
                if (discountPercent > maxDiscountPercent) {
                    maxDiscountPercent = discountPercent
                }
                itemPayloads.push({
                    menu_item_id: item.id,
                    deal_price_da: price,
                    ...(maxQuantity !== null ? { max_quantity: maxQuantity } : {}),
                })
                itemSummaries.push({
                    menu_item_id: item.id,
                    name: displayName,
                    originalPriceDa: item.price_da,
                    dealPriceDa: price,
                    discountPercent,
                    maxQuantity,
                })
            }

            payload = {
                title: trimmedTitle,
                ...(trimmedTitleAr ? { title_ar: trimmedTitleAr } : {}),
                ...(trimmedDescription ? { description: trimmedDescription } : {}),
                ...(trimmedImageUrl ? { image_url: trimmedImageUrl } : {}),
                scope: 'items',
                items: itemPayloads,
                duration_hours: duration,
                ...(startsAtIso ? { starts_at: startsAtIso } : {}),
            }
            summary = {
                scope: 'items',
                title: trimmedTitle,
                titleAr: trimmedTitleAr,
                description: trimmedDescription,
                imageUrl: trimmedImageUrl,
                discountPercent: Math.min(Math.max(maxDiscountPercent, 1), 100),
                maxQuantity: null,
                items: itemSummaries,
                durationHours: duration,
                startsAtIso,
            }
        }

        onSubmit(payload, summary)
    }

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {formError && (
                <div
                    role="alert"
                    className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    {formError}
                </div>
            )}

            {availableItems.length === 0 && (
                <div
                    role="status"
                    className="rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3 text-sm font-semibold text-[var(--warning-text)]"
                >
                    لا توجد منتجات متاحة حالياً في قائمة المطعم. أضف منتجاً متاحاً ومتوفّراً في المخزون أولاً.
                </div>
            )}

            <section className="space-y-3">
                <h2 className="font-bold">نطاق العرض</h2>
                <div
                    className="grid grid-cols-2 gap-2 bg-[var(--background)] border border-[var(--border)] p-1.5 rounded-[1rem]"
                    role="group"
                    aria-label="نطاق العرض"
                >
                    <button
                        type="button"
                        aria-pressed={scope === 'items'}
                        disabled={controlsDisabled}
                        onClick={() => {
                            setScope('items')
                            setFormError(null)
                        }}
                        className={`py-2.5 rounded-[0.8rem] text-xs font-bold transition-all disabled:cursor-not-allowed ${
                            scope === 'items'
                                ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        منتجات مخصصة
                    </button>
                    <button
                        type="button"
                        aria-pressed={scope === 'all'}
                        disabled={controlsDisabled}
                        onClick={() => {
                            setScope('all')
                            setFormError(null)
                        }}
                        className={`py-2.5 rounded-[0.8rem] text-xs font-bold transition-all disabled:cursor-not-allowed ${
                            scope === 'all'
                                ? 'bg-[var(--text-primary)] text-[var(--background)] shadow-sm'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        كل منتجات المطعم
                    </button>
                </div>
            </section>

            {scope === 'items' ? (
                <section className="space-y-3">
                    <div>
                        <h2 className="font-bold">اختر المنتجات والأسعار</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                            فعّل المنتجات المشمولة، وحدّد لكل منتج سعراً مخفّضاً (تخفيض بين 5% و80% وأقل من السعر الأصلي) مع كمية اختيارية.
                        </p>
                    </div>
                    {availableItems.length > 0 && (
                        <div className="space-y-3">
                            {availableItems.map((item) => {
                                const draft = itemDrafts[item.id] ?? EMPTY_ITEM_DRAFT
                                const displayName = item.name_ar || item.name
                                const priceRaw = draft.dealPriceDa.trim()
                                const parsedPrice = Number(priceRaw)
                                const hasPriceInput = priceRaw !== ''
                                const priceIsBelow =
                                    Number.isInteger(parsedPrice) &&
                                    parsedPrice > 0 &&
                                    parsedPrice < item.price_da
                                const savingsPercent = priceIsBelow
                                    ? Math.round(((item.price_da - parsedPrice) / item.price_da) * 100)
                                    : null
                                const priceInRange =
                                    savingsPercent !== null &&
                                    savingsPercent >= MIN_ITEM_DISCOUNT_PERCENT &&
                                    savingsPercent <= MAX_ITEM_DISCOUNT_PERCENT

                                return (
                                    <div
                                        key={item.id}
                                        className={`rounded-2xl border p-3 transition-colors ${
                                            draft.selected
                                                ? 'border-[var(--primary)] bg-[var(--primary-soft)]/40'
                                                : 'border-[var(--border)] bg-[var(--surface)]'
                                        }`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <input
                                                id={`deal-item-${item.id}`}
                                                type="checkbox"
                                                checked={draft.selected}
                                                disabled={controlsDisabled}
                                                onChange={(event) =>
                                                    updateItemDraft(item.id, {
                                                        selected: event.target.checked,
                                                    })
                                                }
                                                style={{ width: '1.15rem', height: '1.15rem', padding: 0 }}
                                                className="mt-1 shrink-0 accent-[var(--primary)]"
                                            />
                                            <label
                                                htmlFor={`deal-item-${item.id}`}
                                                className="flex-1 min-w-0 cursor-pointer"
                                            >
                                                <span className="block font-bold text-sm text-[var(--text-primary)] break-words">
                                                    {displayName}
                                                </span>
                                                <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">
                                                    {item.category} · السعر الأصلي:{' '}
                                                    <bdi dir="ltr">{formatDa(item.price_da)}</bdi> · المخزون:{' '}
                                                    {item.stock_quantity}
                                                </span>
                                            </label>
                                        </div>

                                        {draft.selected && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 ps-7">
                                                <div className="min-w-0">
                                                    <label
                                                        htmlFor={`deal-price-${item.id}`}
                                                        className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                                                    >
                                                        السعر المخفّض (دج) <span aria-hidden="true">*</span>
                                                    </label>
                                                    <input
                                                        id={`deal-price-${item.id}`}
                                                        type="number"
                                                        min={1}
                                                        max={Math.max(1, item.price_da - 1)}
                                                        step={1}
                                                        inputMode="numeric"
                                                        disabled={controlsDisabled}
                                                        value={draft.dealPriceDa}
                                                        onChange={(event) =>
                                                            updateItemDraft(item.id, {
                                                                dealPriceDa: event.target.value,
                                                            })
                                                        }
                                                        className="w-full"
                                                        placeholder={`أقل من ${item.price_da}`}
                                                    />
                                                    {hasPriceInput &&
                                                        (priceInRange ? (
                                                            <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--success-text)]">
                                                                <CheckCircle2 size={12} aria-hidden="true" />
                                                                خصم {savingsPercent}%
                                                            </p>
                                                        ) : (
                                                            <p className="mt-1.5 text-[11px] font-bold text-[var(--warning-text)]">
                                                                {priceIsBelow
                                                                    ? `النسبة ${savingsPercent}% يجب أن تكون بين ${MIN_ITEM_DISCOUNT_PERCENT}% و${MAX_ITEM_DISCOUNT_PERCENT}%`
                                                                    : `السعر يجب أن يكون أكبر من 0 وأقل من ${formatDa(item.price_da)}`}
                                                            </p>
                                                        ))}
                                                </div>
                                                <div className="min-w-0">
                                                    <label
                                                        htmlFor={`deal-qty-${item.id}`}
                                                        className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                                                    >
                                                        الكمية المتاحة للعرض (اختياري)
                                                    </label>
                                                    <input
                                                        id={`deal-qty-${item.id}`}
                                                        type="number"
                                                        min={1}
                                                        step={1}
                                                        inputMode="numeric"
                                                        disabled={controlsDisabled}
                                                        value={draft.maxQuantity}
                                                        onChange={(event) =>
                                                            updateItemDraft(item.id, {
                                                                maxQuantity: event.target.value,
                                                            })
                                                        }
                                                        className="w-full"
                                                        placeholder="اتركه فارغاً لكمية غير محدودة"
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </section>
            ) : (
                <section className="space-y-3">
                    <h2 className="font-bold">خصم شامل لكل المنتجات</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="min-w-0">
                            <label
                                htmlFor="deal-all-discount"
                                className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                            >
                                نسبة الخصم (%) <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="deal-all-discount"
                                type="number"
                                min={MIN_ALL_DISCOUNT_PERCENT}
                                max={MAX_ALL_DISCOUNT_PERCENT}
                                step={1}
                                inputMode="numeric"
                                disabled={controlsDisabled}
                                value={allDiscountPercent}
                                onChange={(event) => setAllDiscountPercent(event.target.value)}
                                className="w-full"
                                placeholder="بين 5 و70"
                            />
                            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                                تُطبّق على كل منتجات المطعم المتاحة (بين {MIN_ALL_DISCOUNT_PERCENT}% و{MAX_ALL_DISCOUNT_PERCENT}%).
                            </p>
                        </div>
                        <div className="min-w-0">
                            <label
                                htmlFor="deal-all-quantity"
                                className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                            >
                                إجمالي الكمية المخفّضة (اختياري)
                            </label>
                            <input
                                id="deal-all-quantity"
                                type="number"
                                min={1}
                                step={1}
                                inputMode="numeric"
                                disabled={controlsDisabled}
                                value={allMaxQuantity}
                                onChange={(event) => setAllMaxQuantity(event.target.value)}
                                className="w-full"
                                placeholder="اتركه فارغاً لكمية غير محدودة"
                            />
                        </div>
                    </div>
                </section>
            )}

            <section className="space-y-4">
                <h2 className="font-bold">تفاصيل العرض</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="min-w-0">
                        <label
                            htmlFor="deal-title"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                            عنوان العرض <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="deal-title"
                            type="text"
                            required
                            maxLength={100}
                            disabled={controlsDisabled}
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            className="w-full"
                            placeholder="مثال: عرض الغداء السريع"
                        />
                    </div>
                    <div className="min-w-0">
                        <label
                            htmlFor="deal-title-ar"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                            العنوان بالعربية (اختياري)
                        </label>
                        <input
                            id="deal-title-ar"
                            type="text"
                            maxLength={100}
                            disabled={controlsDisabled}
                            value={titleAr}
                            onChange={(event) => setTitleAr(event.target.value)}
                            className="w-full"
                            placeholder="مثال: عرض الغداء السريع"
                        />
                    </div>
                </div>
                <div className="min-w-0">
                    <label
                        htmlFor="deal-description"
                        className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                    >
                        وصف العرض (اختياري)
                    </label>
                    <textarea
                        id="deal-description"
                        rows={2}
                        maxLength={300}
                        disabled={controlsDisabled}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        className="w-full"
                        placeholder="تفاصيل مختصرة عن العرض"
                    />
                </div>
                <div className="min-w-0">
                    <label
                        htmlFor="deal-image-url"
                        className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                    >
                        رابط صورة العرض (اختياري)
                    </label>
                    <input
                        id="deal-image-url"
                        type="text"
                        disabled={controlsDisabled}
                        value={imageUrl}
                        onChange={(event) => setImageUrl(event.target.value)}
                        className="w-full"
                        placeholder="https://..."
                        dir="ltr"
                    />
                </div>
            </section>

            <section className="space-y-3">
                <h2 className="font-bold">المدة والجدولة</h2>
                <div>
                    <span className="block text-xs font-bold text-[var(--text-secondary)] mb-2">
                        مدد سريعة
                    </span>
                    <div
                        className="flex flex-wrap gap-2"
                        role="group"
                        aria-label="مدد سريعة للعرض"
                    >
                        {DURATION_PRESETS.map((preset) => {
                            const active = Number(durationHours) === preset.hours
                            return (
                                <button
                                    key={preset.hours}
                                    type="button"
                                    aria-pressed={active}
                                    disabled={controlsDisabled}
                                    onClick={() => setDurationHours(String(preset.hours))}
                                    className={`px-3.5 py-2 rounded-full text-[11px] font-bold border transition-colors disabled:opacity-50 ${
                                        active
                                            ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                                            : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            )
                        })}
                    </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="min-w-0">
                        <label
                            htmlFor="deal-duration-hours"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                            مدة مخصصة (ساعات) <span aria-hidden="true">*</span>
                        </label>
                        <input
                            id="deal-duration-hours"
                            type="number"
                            min={minDuration}
                            max={maxDuration}
                            step={1}
                            inputMode="numeric"
                            disabled={controlsDisabled}
                            value={durationHours}
                            onChange={(event) => setDurationHours(event.target.value)}
                            className="w-full"
                        />
                        <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                            المدة بين {minDuration} ساعة و{maxDuration} ساعة (3 أيام).
                        </p>
                    </div>
                    <div className="min-w-0">
                        <label
                            htmlFor="deal-starts-at"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                            وقت البدء (اختياري — حتى {MAX_SCHEDULE_LEAD_HOURS} ساعة مسبقاً)
                        </label>
                        <input
                            id="deal-starts-at"
                            type="datetime-local"
                            disabled={controlsDisabled}
                            value={startsAtInput}
                            onChange={(event) => setStartsAtInput(event.target.value)}
                            className="w-full"
                        />
                        <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                            اتركه فارغاً للبدء فوراً. إذا حدّدت وقت بدء، تُحسب المدة من ذلك الوقت.
                        </p>
                    </div>
                </div>
            </section>

            <div className="flex justify-end pt-1">
                <button
                    type="submit"
                    disabled={controlsDisabled || availableItems.length === 0}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                >
                    {submitting ? (
                        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                    ) : (
                        <Flame size={15} aria-hidden="true" />
                    )}
                    {submitting ? 'جارٍ الإرسال...' : submitLabel}
                </button>
            </div>
        </form>
    )
}
