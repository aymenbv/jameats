import { effectiveUnitPrice } from './format'
import type { FlashDeal, MenuItem } from './types'

export type FlashDealStatus = 'active' | 'scheduled' | 'ended'

export interface BestFlashPrice {
    deal: FlashDeal
    priceDa: number
    discountPercent: number
    remainingQuantity?: number
}

export function getDealScope(deal: FlashDeal): 'all' | 'items' {
    return deal.scope === 'items' ? 'items' : 'all'
}

export function isDealExhausted(deal: FlashDeal): boolean {
    if (getDealScope(deal) === 'all') {
        return typeof deal.max_quantity === 'number' && (deal.sold_quantity ?? 0) >= deal.max_quantity
    }
    const items = deal.items ?? []
    return (
        items.length === 0 ||
        items.every(
            (item) =>
                typeof item.max_quantity === 'number' && item.sold_quantity >= item.max_quantity
        )
    )
}

/** Mirrors backend `classify_deal_status` for the admin/vendor views. */
export function getDealStatus(deal: FlashDeal, nowMs: number = Date.now()): FlashDealStatus {
    if (!deal.is_active) return 'ended'
    const endsMs = Date.parse(deal.ends_at)
    if (Number.isFinite(endsMs) && endsMs <= nowMs) return 'ended'
    if (isDealExhausted(deal)) return 'ended'
    if (deal.starts_at) {
        const startsMs = Date.parse(deal.starts_at)
        if (Number.isFinite(startsMs) && startsMs > nowMs) return 'scheduled'
    }
    return 'active'
}

export function secondsUntil(iso: string, nowMs: number = Date.now()): number {
    const target = Date.parse(iso)
    if (!Number.isFinite(target)) return 0
    return Math.max(0, Math.floor((target - nowMs) / 1000))
}

export function formatCountdown(totalSeconds: number): string {
    const clamped = Math.max(0, Math.floor(totalSeconds))
    const hrs = Math.floor(clamped / 3600)
    const mins = Math.floor((clamped % 3600) / 60)
    const secs = clamped % 60
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

export function computeAllDealPrice(item: MenuItem, discountPercent: number): number {
    return Math.max(1, Math.round((item.price_da * (100 - discountPercent)) / 100))
}

/** Picks the single lowest active flash price for a menu item without double-discounting. */
export function getBestItemFlashPrice(
    item: MenuItem,
    activeDeals: FlashDeal[]
): BestFlashPrice | null {
    const regularUnit = effectiveUnitPrice(item.price_da, item.discount_price_da)
    let best: BestFlashPrice | null = null

    for (const deal of activeDeals) {
        if (getDealScope(deal) === 'items') {
            const dealItem = deal.items?.find((entry) => entry.menu_item_id === item.id)
            if (
                !dealItem ||
                (typeof dealItem.max_quantity === 'number' &&
                    dealItem.sold_quantity >= dealItem.max_quantity)
            ) {
                continue
            }
            if (dealItem.deal_price_da >= regularUnit) continue
            if (!best || dealItem.deal_price_da < best.priceDa) {
                best = {
                    deal,
                    priceDa: dealItem.deal_price_da,
                    discountPercent: Math.max(
                        0,
                        Math.round(((regularUnit - dealItem.deal_price_da) / regularUnit) * 100)
                    ),
                    remainingQuantity:
                        typeof dealItem.max_quantity === 'number'
                            ? Math.max(0, dealItem.max_quantity - dealItem.sold_quantity)
                            : undefined,
                }
            }
        } else {
            if (isDealExhausted(deal)) continue
            const flashPrice = computeAllDealPrice(item, deal.discount_percent)
            if (flashPrice >= regularUnit) continue
            if (!best || flashPrice < best.priceDa) {
                best = {
                    deal,
                    priceDa: flashPrice,
                    discountPercent: deal.discount_percent,
                    remainingQuantity:
                        typeof deal.max_quantity === 'number'
                            ? Math.max(0, deal.max_quantity - (deal.sold_quantity ?? 0))
                            : undefined,
                }
            }
        }
    }

    return best
}

/**
 * Mirrors backend `compute_order_flash_discounts`: compares each item's regular effective
 * price against every applicable active deal, allocates remaining quotas in order, and
 * picks the single lowest unit price per unit without double-discounting.
 */
export function computeFlashDiscount(
    requestedTotals: Map<string, number>,
    itemOrder: string[],
    menuById: Map<string, MenuItem>,
    activeDeals: FlashDeal[]
): number {
    if (activeDeals.length === 0 || itemOrder.length === 0) return 0

    const allRemaining = new Map<string, number | null>()
    const itemRemaining = new Map<string, number | null>()

    for (const deal of activeDeals) {
        if (getDealScope(deal) === 'all') {
            allRemaining.set(
                deal.id,
                typeof deal.max_quantity === 'number'
                    ? Math.max(0, deal.max_quantity - (deal.sold_quantity ?? 0))
                    : null
            )
        } else {
            for (const dealItem of deal.items ?? []) {
                itemRemaining.set(
                    `${deal.id}::${dealItem.menu_item_id}`,
                    typeof dealItem.max_quantity === 'number'
                        ? Math.max(0, dealItem.max_quantity - dealItem.sold_quantity)
                        : null
                )
            }
        }
    }

    let totalDiscountDa = 0

    for (const menuItemId of itemOrder) {
        const menuItem = menuById.get(menuItemId)
        if (!menuItem) continue
        let unitsLeft = requestedTotals.get(menuItemId) ?? 0
        if (unitsLeft <= 0) continue

        const regularUnit = effectiveUnitPrice(menuItem.price_da, menuItem.discount_price_da)
        const candidates: { price: number; dealId: string; isItemScope: boolean }[] = []

        for (const deal of activeDeals) {
            if (getDealScope(deal) === 'items') {
                const dealItem = deal.items?.find((entry) => entry.menu_item_id === menuItemId)
                if (dealItem && dealItem.deal_price_da < regularUnit) {
                    candidates.push({
                        price: dealItem.deal_price_da,
                        dealId: deal.id,
                        isItemScope: true,
                    })
                }
            } else {
                const flashPrice = computeAllDealPrice(menuItem, deal.discount_percent)
                if (flashPrice < regularUnit) {
                    candidates.push({
                        price: flashPrice,
                        dealId: deal.id,
                        isItemScope: false,
                    })
                }
            }
        }

        candidates.sort(
            (a, b) =>
                a.price - b.price ||
                (a.dealId < b.dealId ? -1 : a.dealId > b.dealId ? 1 : 0)
        )

        for (const candidate of candidates) {
            if (unitsLeft <= 0) break
            const unitSavings = regularUnit - candidate.price
            if (unitSavings <= 0) continue

            if (candidate.isItemScope) {
                const key = `${candidate.dealId}::${menuItemId}`
                const available = itemRemaining.get(key) ?? null
                const take = available === null ? unitsLeft : Math.min(unitsLeft, available)
                if (take <= 0) continue
                if (available !== null) itemRemaining.set(key, available - take)
                totalDiscountDa += unitSavings * take
                unitsLeft -= take
            } else {
                const available = allRemaining.get(candidate.dealId) ?? null
                const take = available === null ? unitsLeft : Math.min(unitsLeft, available)
                if (take <= 0) continue
                if (available !== null) {
                    allRemaining.set(candidate.dealId, available - take)
                }
                totalDiscountDa += unitSavings * take
                unitsLeft -= take
            }
        }
    }

    return totalDiscountDa
}
