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
    Trash2,
    UtensilsCrossed,
    X,
    XCircle,
} from 'lucide-react'
import {
    createVendorMenuItem,
    deleteVendorMenuItem,
    fetchVendorMenu,
    updateVendorMenuItem,
} from '@/lib/api/client'
import type { MenuItem } from '@/lib/types'

interface MenuItemPayload {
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
}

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

function formatDa(value: number): string {
    return `${value.toLocaleString()} دج`
}

function buildPayload(form: MenuItemFormState): { payload: MenuItemPayload | null; error: string | null } {
    const name = form.name.trim()
    const category = form.category.trim()
    if (!name) return { payload: null, error: 'اسم الصنف مطلوب' }
    if (!category) return { payload: null, error: 'التصنيف مطلوب' }

    const price = Number(form.price_da)
    if (!Number.isInteger(price) || price < 0) {
        return { payload: null, error: 'السعر يجب أن يكون رقماً صحيحاً غير سالب' }
    }

    let discount: number | undefined
    if (form.discount_price_da.trim() !== '') {
        discount = Number(form.discount_price_da)
        if (!Number.isInteger(discount) || discount < 0) {
            return { payload: null, error: 'سعر العرض يجب أن يكون رقماً صحيحاً غير سالب' }
        }
    }

    const stock = Number(form.stock_quantity)
    if (!Number.isInteger(stock) || stock < 0) {
        return { payload: null, error: 'الكمية المتوفرة يجب أن تكون رقماً صحيحاً غير سالب' }
    }

    const prep = Number(form.preparation_time_min)
    if (!Number.isInteger(prep) || prep < 0) {
        return { payload: null, error: 'وقت التحضير يجب أن يكون رقماً صحيحاً غير سالب' }
    }

    return {
        payload: {
            name,
            name_ar: form.name_ar.trim(),
            description: form.description.trim(),
            description_ar: form.description_ar.trim(),
            price_da: price,
            discount_price_da: discount,
            image_url: form.image_url.trim(),
            category,
            available: form.available,
            stock_quantity: stock,
            preparation_time_min: prep,
        },
        error: null,
    }
}

export default function MenuManagementPage() {
    const [items, setItems] = useState<MenuItem[]>([])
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
    const [togglingId, setTogglingId] = useState<string | null>(null)

    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const itemDialogRef = useRef<HTMLDialogElement>(null)
    const deleteDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        let cancelled = false
        fetchVendorMenu()
            .then(({ items: loaded }) => {
                if (cancelled) return
                setItems(loaded)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل القائمة')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    const reload = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    const openAddDialog = () => {
        setEditingItem(null)
        setForm({ ...EMPTY_FORM })
        setFormError(null)
        setNotice(null)
        itemDialogRef.current?.showModal()
    }

    const openEditDialog = (item: MenuItem) => {
        setEditingItem(item)
        setForm({
            name: item.name,
            name_ar: item.name_ar ?? '',
            description: item.description ?? '',
            description_ar: item.description_ar ?? '',
            price_da: String(item.price_da),
            discount_price_da: item.discount_price_da !== undefined ? String(item.discount_price_da) : '',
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
        const { payload, error: validationError } = buildPayload(form)
        if (!payload) {
            setFormError(validationError)
            return
        }
        setSaving(true)
        setFormError(null)
        setActionError(null)
        setNotice(null)
        try {
            if (editingItem) {
                const { item } = await updateVendorMenuItem(editingItem.id, payload)
                setItems((current) => current.map((existing) => (existing.id === item.id ? item : existing)))
                if (activeCategory !== 'all' && editingItem.category === activeCategory && item.category !== activeCategory) {
                    setActiveCategory('all')
                }
                setNotice('تم تحديث الصنف بنجاح')
            } else {
                const { item } = await createVendorMenuItem(payload)
                setItems((current) => [...current, item])
                setActiveCategory(item.category)
                setNotice('تمت إضافة الصنف بنجاح')
            }
            closeItemDialog()
        } catch (err) {
            setFormError(err instanceof Error ? err.message : 'تعذر حفظ الصنف')
        } finally {
            setSaving(false)
        }
    }

    const handleToggleAvailable = async (item: MenuItem) => {
        setTogglingId(item.id)
        setActionError(null)
        setNotice(null)
        try {
            const { item: updated } = await updateVendorMenuItem(item.id, { available: !item.available })
            setItems((current) => current.map((existing) => (existing.id === updated.id ? updated : existing)))
            setNotice(updated.available ? 'تم تفعيل توفر الصنف' : 'تم تعطيل توفر الصنف')
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر تحديث التوفر')
        } finally {
            setTogglingId(null)
        }
    }

    const openDeleteDialog = (item: MenuItem) => {
        setDeleteTarget(item)
        setActionError(null)
        deleteDialogRef.current?.showModal()
    }

    const closeDeleteDialog = () => {
        deleteDialogRef.current?.close()
        setDeleteTarget(null)
    }

    const confirmDelete = async () => {
        if (!deleteTarget) return
        const target = deleteTarget
        setDeletingId(target.id)
        setActionError(null)
        setNotice(null)
        try {
            await deleteVendorMenuItem(target.id)
            const remaining = items.filter((item) => item.id !== target.id)
            setItems(remaining)
            if (activeCategory !== 'all' && !remaining.some((item) => item.category === activeCategory)) {
                setActiveCategory('all')
            }
            deleteDialogRef.current?.close()
            setDeleteTarget(null)
            setNotice('تم حذف الصنف من القائمة')
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر حذف الصنف')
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
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إدارة القائمة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
                        الأصناف المتاحة في المنشأة
                    </p>
                </div>
                <div className="flex items-center gap-2">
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
                        className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold"
                    >
                        <Plus size={16} />
                        إضافة صنف
                    </button>
                </div>
            </header>

            {actionError && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {actionError}
                    <button type="button" onClick={() => setActionError(null)} className="mr-auto text-xs underline">
                        إغلاق
                    </button>
                </div>
            )}

            {notice && (
                <div role="status" className="flex items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success)]/10 px-4 py-3 text-sm font-semibold text-[var(--success)]">
                    <CheckCircle2 size={16} />
                    {notice}
                </div>
            )}

            {error && (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                    <AlertTriangle size={16} />
                    {error}
                    <button type="button" onClick={reload} className="mr-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" role="group" aria-label="تصنيفات القائمة">
                <button
                    type="button"
                    onClick={() => setActiveCategory('all')}
                    aria-pressed={activeCategory === 'all'}
                    className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap border transition-colors ${
                        activeCategory === 'all'
                            ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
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
                                ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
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
                        const effectivePrice =
                            item.discount_price_da !== undefined && item.discount_price_da > 0
                                ? item.discount_price_da
                                : item.price_da
                        return (
                            <article
                                key={item.id}
                                className={`card p-4 flex gap-4 ${!item.available ? 'opacity-70' : ''}`}
                            >
                                <div className="w-24 h-24 rounded-2xl overflow-hidden shrink-0 bg-[var(--background)] border border-[var(--border)] flex items-center justify-center">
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
                                            <h3 className="font-bold text-base truncate">{item.name}</h3>
                                            {item.name_ar && (
                                                <p className="text-xs text-[var(--text-secondary)] truncate">{item.name_ar}</p>
                                            )}
                                            <span className="inline-block mt-1 text-[10px] font-bold text-[var(--text-muted)] bg-[var(--background)] border border-[var(--border)] px-2 py-0.5 rounded-md">
                                                {item.category}
                                            </span>
                                        </div>
                                        <div className="text-left shrink-0">
                                            <span className="block font-bold text-[var(--primary)]" dir="ltr">
                                                {formatDa(effectivePrice)}
                                            </span>
                                            {item.discount_price_da !== undefined &&
                                                item.discount_price_da > 0 &&
                                                item.discount_price_da < item.price_da && (
                                                    <span className="block text-xs text-[var(--text-muted)] line-through" dir="ltr">
                                                        {formatDa(item.price_da)}
                                                    </span>
                                                )}
                                        </div>
                                    </div>

                                    {item.description && (
                                        <p className="text-xs text-[var(--text-secondary)] mt-2 line-clamp-2">
                                            {item.description}
                                        </p>
                                    )}

                                    <p className="text-[11px] text-[var(--text-muted)] mt-2">
                                        المخزون: {item.stock_quantity} · التحضير: {item.preparation_time_min} دقيقة
                                    </p>

                                    <div className="flex flex-wrap items-center gap-2 mt-3">
                                        <button
                                            type="button"
                                            onClick={() => void handleToggleAvailable(item)}
                                            disabled={busy}
                                            aria-pressed={item.available}
                                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border disabled:opacity-50 ${
                                                item.available
                                                    ? 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20'
                                                    : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20'
                                            }`}
                                        >
                                            {item.available ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                                            {busy ? 'جارٍ التحديث...' : item.available ? 'متوفر' : 'غير متوفر'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => openEditDialog(item)}
                                            aria-label={`تعديل ${item.name}`}
                                            className="p-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--primary)]"
                                        >
                                            <Pencil size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => openDeleteDialog(item)}
                                            aria-label={`حذف ${item.name}`}
                                            className="p-2 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20 text-[var(--error)] hover:bg-[var(--error)]/20"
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
                onClose={() => {
                    setEditingItem(null)
                    setFormError(null)
                }}
                className="w-[min(94vw,42rem)] max-h-[90vh] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <div className="flex items-center justify-between gap-3 mb-5">
                    <h2 id="item-dialog-title" className="text-lg font-bold font-drama">
                        {editingItem ? 'تعديل الصنف' : 'إضافة صنف جديد'}
                    </h2>
                    <button
                        type="button"
                        onClick={closeItemDialog}
                        aria-label="إغلاق"
                        className="p-2 rounded-xl border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        <X size={17} />
                    </button>
                </div>

                <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
                    {formError && (
                        <div role="alert" className="rounded-2xl border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-sm font-semibold text-[var(--error)]">
                            {formError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label htmlFor="menu-item-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                اسم الصنف <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="menu-item-name"
                                name="name"
                                type="text"
                                required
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
                                min={0}
                                step={1}
                                value={form.discount_price_da}
                                onChange={(event) => setForm({ ...form, discount_price_da: event.target.value })}
                                className="w-full"
                            />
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
                                value={form.image_url}
                                onChange={(event) => setForm({ ...form, image_url: event.target.value })}
                                className="w-full"
                                placeholder="https://..."
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="menu-item-description" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الوصف
                        </label>
                        <textarea
                            id="menu-item-description"
                            name="description"
                            rows={2}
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
                            onChange={(event) => setForm({ ...form, available: event.target.checked })}
                            style={{ width: '1.25rem', height: '1.25rem', padding: 0 }}
                            className="accent-[var(--primary)]"
                        />
                        <label htmlFor="menu-item-available" className="text-sm font-bold text-[var(--text-primary)]">
                            الصنف متوفر للطلب
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={closeItemDialog}
                            className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            إلغاء
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                        >
                            {saving ? 'جارٍ الحفظ...' : editingItem ? 'حفظ التغييرات' : 'إضافة الصنف'}
                        </button>
                    </div>
                </form>
            </dialog>

            <dialog
                ref={deleteDialogRef}
                aria-labelledby="delete-item-title"
                onClose={() => setDeleteTarget(null)}
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="delete-item-title" className="text-lg font-bold font-drama mb-2">
                    حذف الصنف؟
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
                    سيتم حذف الصنف {deleteTarget ? `«${deleteTarget.name}»` : ''} نهائياً من القائمة. لا يمكن التراجع عن هذا الإجراء.
                </p>
                <div className="flex justify-end gap-2">
                    <button
                        type="button"
                        autoFocus
                        onClick={closeDeleteDialog}
                        className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                        إلغاء
                    </button>
                    <button
                        type="button"
                        onClick={() => void confirmDelete()}
                        disabled={deletingId === deleteTarget?.id}
                        className="px-4 py-2.5 rounded-xl bg-[var(--error)] text-white text-xs font-bold disabled:opacity-50"
                    >
                        {deletingId === deleteTarget?.id ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                    </button>
                </div>
            </dialog>
        </div>
    )
}
