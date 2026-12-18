'use client'

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    Pencil,
    Plus,
    RefreshCw,
    Store,
    Trash2,
    UtensilsCrossed,
    X,
    XCircle,
} from 'lucide-react'
import {
    ApiError,
    createVendorMenuItem,
    deleteVendorMenuItem,
    fetchVendorMenu,
    fetchVendorOverview,
    fetchVendorRestaurants,
    updateVendorMenuItem,
} from '@/lib/api/client'
import {
    effectiveUnitPrice,
    formatDa,
    getVendorStatus,
    VENDOR_STATUS_META,
} from '@/lib/format'
import type { MenuItem, Restaurant } from '@/lib/types'

interface MenuItemFormState {
    name: string
    name_ar: string
    description: string
    description_ar: string
    price_da: string
    discount_price_da: string
    image_url: string
    category: string
    available: boolean
    stock_quantity: string
    preparation_time_min: string
}

interface ValidatedMenuForm {
    name: string
    nameAr: string
    description: string
    descriptionAr: string
    priceDa: number
    discountPriceDa: number | null
    imageUrl: string
    category: string
    available: boolean
    stockQuantity: number
    preparationTimeMin: number
}

const EMPTY_FORM: MenuItemFormState = {
    name: '',
    name_ar: '',
    description: '',
    description_ar: '',
    price_da: '',
    discount_price_da: '',
    image_url: '',
    category: '',
    available: true,
    stock_quantity: '0',
    preparation_time_min: '15',
}

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function validateMenuForm(
    form: MenuItemFormState
): { data: ValidatedMenuForm | null; error: string | null } {
    const name = form.name.trim()
    if (!name) return { data: null, error: 'اسم الصنف مطلوب' }
    const category = form.category.trim()
    if (!category) return { data: null, error: 'التصنيف مطلوب' }

    const priceRaw = form.price_da.trim()
    const price = Number(priceRaw)
    if (priceRaw === '' || !Number.isInteger(price) || price < 0) {
        return { data: null, error: 'السعر يجب أن يكون رقماً صحيحاً غير سالب' }
    }

    let discount: number | null = null
    const discountRaw = form.discount_price_da.trim()
    if (discountRaw !== '') {
        const parsed = Number(discountRaw)
        if (!Number.isInteger(parsed) || parsed <= 0 || parsed >= price) {
            return {
                data: null,
                error: 'سعر العرض يجب أن يكون رقماً صحيحاً أكبر من 0 وأقل من السعر الأصلي',
            }
        }
        discount = parsed
    }

    const stockRaw = form.stock_quantity.trim()
    const stock = Number(stockRaw)
    if (stockRaw === '' || !Number.isInteger(stock) || stock < 0) {
        return { data: null, error: 'الكمية المتوفرة يجب أن تكون رقماً صحيحاً غير سالب' }
    }

    const prepRaw = form.preparation_time_min.trim()
    const prep = Number(prepRaw)
    if (prepRaw === '' || !Number.isInteger(prep) || prep < 0) {
        return { data: null, error: 'وقت التحضير يجب أن يكون رقماً صحيحاً غير سالب' }
    }

    return {
        data: {
            name,
            nameAr: form.name_ar.trim(),
            description: form.description.trim(),
            descriptionAr: form.description_ar.trim(),
            priceDa: price,
            discountPriceDa: discount,
            imageUrl: form.image_url.trim(),
            category,
            available: form.available,
            stockQuantity: stock,
            preparationTimeMin: prep,
        },
        error: null,
    }
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        switch (error.code) {
            case 'RESTAURANT_SUSPENDED':
                return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل قائمتها حالياً.'
            case 'INVALID_DISCOUNT':
                return 'سعر العرض يجب أن يكون أكبر من 0 وأقل من السعر الأصلي.'
            default:
                return error.message || fallback
        }
    }
    if (error instanceof Error && error.message) return error.message
    return fallback
}

function readInitialRestaurantId(): string | null {
    if (typeof window === 'undefined') return null
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('restaurant_id')?.trim()
        if (fromUrl) return fromUrl
        return window.localStorage.getItem(RESTAURANT_STORAGE_KEY)?.trim() || null
    } catch {
        return null
    }
}

function useVendorRestaurantSelection() {
    const [restaurantId, setRestaurantId] = useState<string | null>(null)
    const [ready, setReady] = useState(false)
    const [selectionError, setSelectionError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null

        const clearFallback = () => {
            if (fallbackTimer) {
                clearTimeout(fallbackTimer)
                fallbackTimer = null
            }
        }

        const applySelection = (nextId: string | null, error: string | null) => {
            if (cancelled) return
            setRestaurantId(nextId)
            setSelectionError(error)
            setReady(true)
        }

        const initial = readInitialRestaurantId()
        if (initial) {
            applySelection(initial, null)
        } else {
            fallbackTimer = setTimeout(() => {
                fetchVendorRestaurants()
                    .then(({ restaurants }) => {
                        if (cancelled) return
                        const urlId = new URLSearchParams(window.location.search)
                            .get('restaurant_id')
                            ?.trim() || ''
                        let storedId = ''
                        try {
                            storedId = window.localStorage.getItem(RESTAURANT_STORAGE_KEY)?.trim() || ''
                        } catch {
                            storedId = ''
                        }
                        const validId = [urlId, storedId].find(
                            (candidate) =>
                                candidate !== '' &&
                                restaurants.some((restaurant) => restaurant.id === candidate)
                        )
                        const chosen = validId || restaurants[0]?.id || null
                        if (chosen) {
                            try {
                                window.localStorage.setItem(RESTAURANT_STORAGE_KEY, chosen)
                            } catch {
                                // Ignore storage errors.
                            }
                        }
                        applySelection(chosen, null)
                    })
                    .catch((err) => {
                        applySelection(null, getErrorMessage(err, 'تعذر تحميل قائمة المنشآت'))
                    })
            }, 500)
        }

        const handleChange = (event: Event) => {
            clearFallback()
            const detail = (event as CustomEvent<RestaurantSelectionDetail>).detail
            const nextId =
                typeof detail?.restaurantId === 'string' && detail.restaurantId.trim()
                    ? detail.restaurantId.trim()
                    : null
            applySelection(nextId, detail?.error ?? null)
        }

        window.addEventListener(RESTAURANT_CHANGE_EVENT, handleChange)
        return () => {
            cancelled = true
            clearFallback()
            window.removeEventListener(RESTAURANT_CHANGE_EVENT, handleChange)
        }
    }, [])

    return { restaurantId, ready, selectionError }
}

function ModerationBanner({ restaurant }: { restaurant: Restaurant }) {
    const status = getVendorStatus(restaurant)
    if (status === 'active') return null
    const meta = VENDOR_STATUS_META[status]
    return (
        <div
            role="status"
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold ${meta.badgeClass}`}
        >
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
                <p className="font-bold">{meta.label}</p>
                <p className="mt-1 text-xs leading-relaxed">
                    {status === 'pending'
                        ? 'منشأتك قيد المراجعة من قبل الإدارة. قد تتطلب بعض العمليات الاعتماد أولاً.'
                        : 'تم إيقاف المنشأة من قبل الإدارة. لا يمكن تعديل القائمة أو استقبال الطلبات حتى إعادة تفعيلها.'}
                </p>
            </div>
        </div>
    )
}

function NoRestaurantState({ error }: { error?: string | null }) {
    return (
        <div className="card mx-auto flex max-w-lg flex-col items-center gap-3 p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                <Store size={26} />
            </div>
            <h1 className="text-xl font-bold font-drama">
                {error ? 'تعذر تحميل المنشآت' : 'لا توجد منشأة مرتبطة بحسابك'}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {error
                    ? error
                    : 'لم نعثر على أي منشأة مسجلة لهذا الحساب. تواصل مع الإدارة لإضافة منشأتك أو تحقق من رابط المنشأة.'}
            </p>
            {error && (
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-[var(--on-primary)]"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            )}
        </div>
    )
}

export default function MenuManagementPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [items, setItems] = useState<MenuItem[]>([])
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [activeCategory, setActiveCategory] = useState('all')

    const [editingItem, setEditingItem] = useState<MenuItem | null>(null)
    const [form, setForm] = useState<MenuItemFormState>({ ...EMPTY_FORM })
    const [formError, setFormError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    const [deleteTarget, setDeleteTarget] = useState<MenuItem | null>(null)
    const [deletingId, setDeletingId] = useState<string | null>(null)
    const [deleteError, setDeleteError] = useState<string | null>(null)
    const [togglingId, setTogglingId] = useState<string | null>(null)

    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const itemDialogRef = useRef<HTMLDialogElement>(null)
    const deleteDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (!selectionReady) return
        setItems([])
        setRestaurant(null)
        setError(null)
        setActionError(null)
        setNotice(null)
        setActiveCategory('all')
        setEditingItem(null)
        setDeleteTarget(null)
        setForm({ ...EMPTY_FORM })
        setFormError(null)
        setDeleteError(null)
        setTogglingId(null)
        if (itemDialogRef.current?.open) itemDialogRef.current.close()
        if (deleteDialogRef.current?.open) deleteDialogRef.current.close()
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        Promise.all([fetchVendorMenu(restaurantId), fetchVendorOverview(restaurantId)])
            .then(([menuResponse, overview]) => {
                if (cancelled) return
                setItems(menuResponse.items)
                setRestaurant(overview.restaurant)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل القائمة'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, reloadKey])

    const reload = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل القائمة...</p>
            </div>
        )
    }

    if (!restaurantId) {
        return <NoRestaurantState error={selectionError} />
    }

    if (loading && !restaurant) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل القائمة...</p>
            </div>
        )
    }

    if (error && !restaurant) {
        return (
            <div role="alert" className="card p-8 flex flex-col items-center gap-4 text-center">
                <AlertTriangle className="w-8 h-8 text-[var(--error-text)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={reload}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (!restaurant) return null

    const vendorStatus = getVendorStatus(restaurant)
    const isSuspended = vendorStatus === 'suspended' || !restaurant.is_active

    const openAddDialog = () => {
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل القائمة.')
            return
        }
        setEditingItem(null)
        setForm({ ...EMPTY_FORM })
        setFormError(null)
        setNotice(null)
        setActionError(null)
        itemDialogRef.current?.showModal()
    }

    const openEditDialog = (item: MenuItem) => {
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل القائمة.')
            return
        }
        setEditingItem(item)
        setForm({
            name: item.name,
            name_ar: item.name_ar ?? '',
            description: item.description ?? '',
            description_ar: item.description_ar ?? '',
            price_da: String(item.price_da),
            discount_price_da:
                typeof item.discount_price_da === 'number' ? String(item.discount_price_da) : '',
            image_url: item.image_url ?? '',
            category: item.category,
            available: item.available,
            stock_quantity: String(item.stock_quantity),
            preparation_time_min: String(item.preparation_time_min),
        })
        setFormError(null)
        setActionError(null)
        setNotice(null)
        itemDialogRef.current?.showModal()
    }

    const closeItemDialog = () => {
        itemDialogRef.current?.close()
        setEditingItem(null)
        setFormError(null)
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (!restaurantId) return
        if (isSuspended) {
            setFormError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل القائمة.')
            return
        }
        const { data, error: validationError } = validateMenuForm(form)
        if (!data) {
            setFormError(validationError)
            return
        }
        setSaving(true)
        setFormError(null)
        setActionError(null)
        setNotice(null)
        try {
            if (editingItem) {
                const { item } = await updateVendorMenuItem(
                    editingItem.id,
                    {
                        name: data.name,
                        name_ar: data.nameAr || null,
                        description: data.description || null,
                        description_ar: data.descriptionAr || null,
                        price_da: data.priceDa,
                        discount_price_da: data.discountPriceDa,
                        image_url: data.imageUrl || null,
                        category: data.category,
                        available: data.available,
                        stock_quantity: data.stockQuantity,
                        preparation_time_min: data.preparationTimeMin,
                    },
                    restaurantId
                )
                setItems((current) =>
                    current.map((existing) => (existing.id === item.id ? item : existing))
                )
                if (
                    activeCategory !== 'all' &&
                    editingItem.category === activeCategory &&
                    item.category !== activeCategory
                ) {
                    setActiveCategory('all')
                }
                setNotice('تم تحديث الصنف بنجاح')
            } else {
                const { item } = await createVendorMenuItem(
                    {
                        name: data.name,
                        name_ar: data.nameAr || undefined,
                        description: data.description || undefined,
                        description_ar: data.descriptionAr || undefined,
                        price_da: data.priceDa,
                        discount_price_da: data.discountPriceDa ?? undefined,
                        image_url: data.imageUrl || undefined,
                        category: data.category,
                        available: data.available,
                        stock_quantity: data.stockQuantity,
                        preparation_time_min: data.preparationTimeMin,
                    },
                    restaurantId
                )
                setItems((current) => [...current, item])
                setActiveCategory(item.category)
                setNotice('تمت إضافة الصنف بنجاح')
            }
            closeItemDialog()
        } catch (err) {
            setFormError(getErrorMessage(err, 'تعذر حفظ الصنف'))
        } finally {
            setSaving(false)
        }
    }

    const handleToggleAvailable = async (item: MenuItem) => {
        if (!restaurantId) return
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل القائمة.')
            return
        }
        setTogglingId(item.id)
        setActionError(null)
        setNotice(null)
        try {
            const { item: updated } = await updateVendorMenuItem(
                item.id,
                { available: !item.available },
                restaurantId
            )
            setItems((current) =>
                current.map((existing) => (existing.id === updated.id ? updated : existing))
            )
            setNotice(updated.available ? 'تم تفعيل توفر الصنف' : 'تم تعطيل توفر الصنف')
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر تحديث التوفر'))
        } finally {
            setTogglingId(null)
        }
    }

    const openDeleteDialog = (item: MenuItem) => {
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل القائمة.')
            return
        }
        setDeleteTarget(item)
        setDeleteError(null)
        setActionError(null)
        deleteDialogRef.current?.showModal()
    }

    const closeDeleteDialog = () => {
        deleteDialogRef.current?.close()
        setDeleteTarget(null)
        setDeleteError(null)
    }

    const confirmDelete = async () => {
        if (!deleteTarget || !restaurantId) return
        const target = deleteTarget
        setDeletingId(target.id)
        setDeleteError(null)
        setNotice(null)
        try {
            await deleteVendorMenuItem(target.id, restaurantId)
            const remaining = items.filter((item) => item.id !== target.id)
            setItems(remaining)
            if (
                activeCategory !== 'all' &&
                !remaining.some((item) => item.category === activeCategory)
            ) {
                setActiveCategory('all')
            }
            closeDeleteDialog()
            setNotice('تم حذف الصنف من القائمة')
        } catch (err) {
            setDeleteError(getErrorMessage(err, 'تعذر حذف الصنف'))
        } finally {
            setDeletingId(null)
        }
    }

    const categories = Array.from(new Set(items.map((item) => item.category)))
    const filteredItems =
        activeCategory === 'all' ? items : items.filter((item) => item.category === activeCategory)

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة القائمة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={reload}
                        disabled={loading}
                        aria-label="تحديث القائمة"
                        className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                    >
                        <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        onClick={openAddDialog}
                        disabled={isSuspended}
                        className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        <Plus size={16} />
                        إضافة صنف
                    </button>
                </div>
            </header>

            <ModerationBanner restaurant={restaurant} />

            {actionError && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="ms-auto text-xs underline"
                    >
                        إغلاق
                    </button>
                </div>
            )}

            {notice && (
                <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success-text)]"
                >
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{notice}</span>
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                >
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                    <button type="button" onClick={reload} className="ms-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <div
                className="flex gap-2 overflow-x-auto no-scrollbar pb-1"
                role="group"
                aria-label="تصنيفات القائمة"
            >
                <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    aria-pressed={activeCategory === 'all'}
                    className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${
                        activeCategory === 'all'
                            ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                            : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                    }`}
                >
                    الكل ({items.length})
                </button>
                {categories.map((category) => (
                    <button
                        key={category}
                        type="button"
                        onClick={() => setActiveCategory(category)}
                        aria-pressed={activeCategory === category}
                        className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${
                            activeCategory === category
                                ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                                : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border)] hover:text-[var(--text-primary)]'
                        }`}
                    >
                        {category} ({items.filter((item) => item.category === category).length})
                    </button>
                ))}
            </div>

            {loading && items.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-20 text-[var(--text-secondary)]">
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                    <p role="status" className="text-sm font-semibold">جارٍ تحميل القائمة...</p>
                </div>
            ) : filteredItems.length === 0 ? (
                <div className="border-2 border-dashed border-[var(--border)] rounded-[var(--radius-lg)] p-12 flex flex-col items-center justify-center text-center">
                    <div className="w-16 h-16 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center mb-4 text-[var(--text-muted)]">
                        <UtensilsCrossed size={28} />
                    </div>
                    <p className="text-lg font-drama font-bold">
                        {items.length === 0 ? 'لا توجد أصناف في القائمة' : 'لا توجد أصناف في هذا التصنيف'}
                    </p>
                    {items.length > 0 && activeCategory !== 'all' && (
                        <button
                            type="button"
                            onClick={() => setActiveCategory('all')}
                            className="mt-3 text-xs font-bold text-[var(--primary)] underline"
                        >
                            عرض جميع الأصناف
                        </button>
                    )}
                </div>
            ) : (
                <section aria-label="أصناف القائمة" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {filteredItems.map((item) => {
                        const busy = togglingId === item.id
                        const hasValidDiscount =
                            typeof item.discount_price_da === 'number' &&
                            item.discount_price_da > 0 &&
                            item.discount_price_da < item.price_da
                        const effectivePrice = effectiveUnitPrice(item.price_da, item.discount_price_da)
                        return (
                            <article
                                key={item.id}
                                className={`card p-4 flex gap-3 sm:gap-4 min-w-0 ${
                                    item.available ? '' : 'bg-[var(--background)]'
                                }`}
                            >
                                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden shrink-0 bg-[var(--background)] border border-[var(--border)] flex items-center justify-center">
                                    {item.image_url ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img
                                            src={item.image_url}
                                            alt={item.name}
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <UtensilsCrossed size={26} className="text-[var(--text-muted)]" />
                                    )}
                                </div>

                                <div className="flex-1 min-w-0">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h3 className="font-bold text-base break-words">{item.name}</h3>
                                            {item.name_ar && (
                                                <p className="text-xs text-[var(--text-secondary)] break-words">
                                                    {item.name_ar}
                                                </p>
                                            )}
                                            <span className="inline-block mt-1 text-[10px] font-bold text-[var(--text-secondary)] bg-[var(--background)] border border-[var(--border)] px-2 py-0.5 rounded-md">
                                                {item.category}
                                            </span>
                                        </div>
                                        <div className="text-end shrink-0">
                                            <span className="block font-bold text-[var(--primary)]" dir="ltr">
                                                {formatDa(effectivePrice)}
                                            </span>
                                            {hasValidDiscount && (
                                                <span className="block text-xs text-[var(--text-secondary)] line-through" dir="ltr">
                                                    {formatDa(item.price_da)}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {item.description && (
                                        <p className="text-xs text-[var(--text-secondary)] mt-2 line-clamp-2 break-words">
                                            {item.description}
                                        </p>
                                    )}
                                    {item.description_ar && (
                                        <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2 break-words">
                                            {item.description_ar}
                                        </p>
                                    )}

                                    <p className="text-[11px] text-[var(--text-secondary)] mt-2">
                                        المخزون: {item.stock_quantity} · التحضير: {item.preparation_time_min} دقيقة
                                    </p>

                                    <div className="flex flex-wrap items-center gap-2 mt-3">
                                        <button
                                            type="button"
                                            onClick={() => void handleToggleAvailable(item)}
                                            disabled={busy || isSuspended}
                                            aria-pressed={item.available}
                                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border disabled:opacity-50 ${
                                                item.available
                                                    ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                                    : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                                            }`}
                                        >
                                            {item.available ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                                            {busy ? 'جارٍ التحديث...' : item.available ? 'متوفر' : 'غير متوفر'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => openEditDialog(item)}
                                            disabled={isSuspended || busy}
                                            aria-label={`تعديل ${item.name}`}
                                            className="p-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                                        >
                                            <Pencil size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => openDeleteDialog(item)}
                                            disabled={isSuspended || busy}
                                            aria-label={`حذف ${item.name}`}
                                            className="p-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error-text)] hover:bg-[var(--error)]/20 disabled:opacity-50"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>
                            </article>
                        )
                    })}
                </section>
            )}

            <dialog
                ref={itemDialogRef}
                aria-labelledby="item-dialog-title"
                onCancel={(event) => {
                    if (saving) event.preventDefault()
                }}
                onClose={() => {
                    setEditingItem(null)
                    setFormError(null)
                }}
                className="w-[min(94vw,42rem)] max-h-[90vh] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <div className="flex items-center justify-between gap-3 mb-5">
                    <h2 id="item-dialog-title" className="text-lg font-bold font-drama">
                        {editingItem ? 'تعديل الصنف' : 'إضافة صنف جديد'}
                    </h2>
                    <button
                        type="button"
                        onClick={closeItemDialog}
                        disabled={saving}
                        aria-label="إغلاق"
                        className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        <X size={17} />
                    </button>
                </div>

                <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
                    {formError && (
                        <div
                            role="alert"
                            className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                        >
                            {formError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label htmlFor="menu-item-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الاسم (فرنسي / إنجليزي) <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-name"
                                name="name"
                                type="text"
                                required
                                disabled={saving}
                                value={form.name}
                                onChange={(event) => setForm({ ...form, name: event.target.value })}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-name-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الاسم بالعربية
                            </label>
                            <input
                                id="menu-item-name-ar"
                                name="name_ar"
                                type="text"
                                disabled={saving}
                                value={form.name_ar}
                                onChange={(event) => setForm({ ...form, name_ar: event.target.value })}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-category" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                التصنيف <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-category"
                                name="category"
                                type="text"
                                required
                                disabled={saving}
                                value={form.category}
                                onChange={(event) => setForm({ ...form, category: event.target.value })}
                                className="w-full"
                                placeholder="مثال: سندويتشات"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-price" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                السعر (دج) <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-price"
                                name="price_da"
                                type="number"
                                min={0}
                                step={1}
                                required
                                disabled={saving}
                                value={form.price_da}
                                onChange={(event) => setForm({ ...form, price_da: event.target.value })}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-discount" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                سعر العرض (دج)
                            </label>
                            <input
                                id="menu-item-discount"
                                name="discount_price_da"
                                type="number"
                                min={1}
                                step={1}
                                disabled={saving}
                                value={form.discount_price_da}
                                onChange={(event) => setForm({ ...form, discount_price_da: event.target.value })}
                                className="w-full"
                                placeholder="اتركه فارغاً لإلغاء الخصم"
                            />
                            <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                                يجب أن يكون أكبر من 0 وأقل من السعر الأصلي، أو فارغاً لإلغاء الخصم.
                            </p>
                        </div>
                        <div>
                            <label htmlFor="menu-item-stock" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الكمية المتوفرة <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-stock"
                                name="stock_quantity"
                                type="number"
                                min={0}
                                step={1}
                                required
                                disabled={saving}
                                value={form.stock_quantity}
                                onChange={(event) => setForm({ ...form, stock_quantity: event.target.value })}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-prep" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                وقت التحضير (دقيقة) <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-prep"
                                name="preparation_time_min"
                                type="number"
                                min={0}
                                step={1}
                                required
                                disabled={saving}
                                value={form.preparation_time_min}
                                onChange={(event) => setForm({ ...form, preparation_time_min: event.target.value })}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="menu-item-image" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                رابط الصورة
                            </label>
                            <input
                                id="menu-item-image"
                                name="image_url"
                                type="text"
                                disabled={saving}
                                value={form.image_url}
                                onChange={(event) => setForm({ ...form, image_url: event.target.value })}
                                className="w-full"
                                placeholder="https://..."
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="menu-item-description" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الوصف (فرنسي / إنجليزي)
                        </label>
                        <textarea
                            id="menu-item-description"
                            name="description"
                            rows={2}
                            disabled={saving}
                            value={form.description}
                            onChange={(event) => setForm({ ...form, description: event.target.value })}
                            className="w-full"
                        />
                    </div>

                    <div>
                        <label htmlFor="menu-item-description-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الوصف بالعربية
                        </label>
                        <textarea
                            id="menu-item-description-ar"
                            name="description_ar"
                            rows={2}
                            disabled={saving}
                            value={form.description_ar}
                            onChange={(event) => setForm({ ...form, description_ar: event.target.value })}
                            className="w-full"
                        />
                    </div>

                    <div className="flex items-center gap-2">
                        <input
                            id="menu-item-available"
                            name="available"
                            type="checkbox"
                            checked={form.available}
                            disabled={saving}
                            onChange={(event) => setForm({ ...form, available: event.target.checked })}
                            style={{ width: '1.25rem', height: '1.25rem', padding: 0 }}
                            className="accent-[var(--primary)]"
                        />
                        <label htmlFor="menu-item-available" className="text-sm font-bold text-[var(--text-primary)]">
                            الصنف متوفر للطلب
                        </label>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={closeItemDialog}
                            disabled={saving}
                            className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                            إلغاء
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                        >
                            {saving ? 'جارٍ الحفظ...' : editingItem ? 'حفظ التغييرات' : 'إضافة الصنف'}
                        </button>
                    </div>
                </form>
            </dialog>

            <dialog
                ref={deleteDialogRef}
                aria-labelledby="delete-item-title"
                onCancel={(event) => {
                    if (deletingId) event.preventDefault()
                }}
                onClose={() => {
                    setDeleteTarget(null)
                    setDeleteError(null)
                }}
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="delete-item-title" className="text-lg font-bold font-drama mb-2">
                    حذف الصنف؟
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
                    سيتم حذف الصنف {deleteTarget ? `«${deleteTarget.name}»` : ''} نهائياً من القائمة. لا يمكن التراجع عن هذا الإجراء.
                </p>
                {deleteError && (
                    <div
                        role="alert"
                        className="mb-4 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error-text)]"
                    >
                        {deleteError}
                    </div>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                    <button
                        type="button"
                        autoFocus
                        onClick={closeDeleteDialog}
                        disabled={deletingId === deleteTarget?.id}
                        className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        إلغاء
                    </button>
                    <button
                        type="button"
                        onClick={() => void confirmDelete()}
                        disabled={deletingId === deleteTarget?.id || isSuspended}
                        className="px-4 py-2.5 rounded-xl bg-[var(--error-text)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        {deletingId === deleteTarget?.id ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                    </button>
                </div>
            </dialog>
        </div>
    )
}
