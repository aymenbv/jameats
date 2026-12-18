'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    Loader2,
    RefreshCw,
    Save,
    Store,
    Trash2,
} from 'lucide-react'
import {
    ApiError,
    deleteVendorRestaurant,
    fetchVendorOverview,
    fetchVendorRestaurants,
    updateVendorSettings,
} from '@/lib/api/client'
import { getVendorStatus, VENDOR_STATUS_META } from '@/lib/format'
import type { Restaurant } from '@/lib/types'

const RESTAURANT_STORAGE_KEY = 'jameats_selected_restaurant_id'
const RESTAURANT_CHANGE_EVENT = 'jameats:vendor-restaurant-change'

interface RestaurantSelectionDetail {
    restaurantId?: string | null
    error?: string | null
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError) {
        if (error.code === 'RESTAURANT_SUSPENDED') {
            return 'المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل بياناتها حالياً.'
        }
        return error.message || fallback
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
                        : 'تم إيقاف المنشأة من قبل الإدارة. لا يمكن تعديل البيانات أو استقبال الطلبات حتى إعادة تفعيلها.'}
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

export default function VendorSettingsPage() {
    const { restaurantId, ready: selectionReady, selectionError } = useVendorRestaurantSelection()
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [name, setName] = useState('')
    const [nameAr, setNameAr] = useState('')
    const [description, setDescription] = useState('')
    const [phone, setPhone] = useState('')
    const [address, setAddress] = useState('')
    const [wilaya, setWilaya] = useState('')
    const [workingHours, setWorkingHours] = useState('')
    const [isOpen, setIsOpen] = useState(true)

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [hardDeleted, setHardDeleted] = useState(false)
    const [softDeleted, setSoftDeleted] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteError, setDeleteError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const deleteDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (!selectionReady) return
        setRestaurant(null)
        setName('')
        setNameAr('')
        setDescription('')
        setPhone('')
        setAddress('')
        setWilaya('')
        setWorkingHours('')
        setIsOpen(true)
        setError(null)
        setActionError(null)
        setDeleteError(null)
        setNotice(null)
        setHardDeleted(false)
        setSoftDeleted(false)
        if (deleteDialogRef.current?.open) {
            deleteDialogRef.current.close()
        }
        setLoading(Boolean(restaurantId))
    }, [selectionReady, restaurantId])

    useEffect(() => {
        if (!selectionReady || !restaurantId) return
        let cancelled = false
        setLoading(true)
        fetchVendorOverview(restaurantId)
            .then(({ restaurant: loaded }) => {
                if (cancelled) return
                setRestaurant(loaded)
                setName(loaded.name)
                setNameAr(loaded.name_ar ?? '')
                setDescription(loaded.description ?? '')
                setPhone(loaded.phone ?? '')
                setAddress(loaded.address ?? '')
                setWilaya(loaded.wilaya ?? '')
                setWorkingHours(loaded.working_hours ?? '')
                setIsOpen(loaded.is_open !== false)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(getErrorMessage(err, 'تعذر تحميل إعدادات المنشأة'))
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [selectionReady, restaurantId, reloadKey])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    if (!selectionReady) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 animate-spin text-[var(--primary)]" />
                <p role="status" className="text-sm font-semibold">جارٍ تحميل إعدادات المنشأة...</p>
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
                <p role="status" className="text-sm font-semibold">جارٍ تحميل إعدادات المنشأة...</p>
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
                    onClick={retry}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (hardDeleted) {
        return (
            <div className="card p-8 max-w-lg mx-auto text-center">
                <CheckCircle2 className="w-10 h-10 text-[var(--success-text)] mx-auto mb-4" />
                <h1 className="text-xl font-bold font-drama mb-2">تم حذف المطعم نهائياً</h1>
                <p className="text-sm text-[var(--text-secondary)] mb-6">
                    تمت إزالة بيانات المنشأة من بوابة المنشأة.
                </p>
                <Link href="/" className="btn-primary px-6 py-3 text-sm">
                    العودة إلى الرئيسية
                </Link>
            </div>
        )
    }

    if (!restaurant) return null

    const vendorStatus = getVendorStatus(restaurant)
    const statusMeta = VENDOR_STATUS_META[vendorStatus]
    const isSuspended = vendorStatus === 'suspended' || !restaurant.is_active
    const controlsDisabled = isSuspended || saving || softDeleted

    const handleSave = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن تعديل بياناتها.')
            return
        }
        const trimmedName = name.trim()
        if (!trimmedName) {
            setActionError('اسم المطعم مطلوب')
            return
        }

        setSaving(true)
        try {
            const { restaurant: updated } = await updateVendorSettings(
                {
                    name: trimmedName,
                    name_ar: nameAr.trim(),
                    description: description.trim(),
                    phone: phone.trim(),
                    address: address.trim(),
                    wilaya: wilaya.trim(),
                    working_hours: workingHours.trim(),
                    is_open: isOpen,
                },
                restaurantId
            )
            setRestaurant(updated)
            setName(updated.name)
            setNameAr(updated.name_ar ?? '')
            setDescription(updated.description ?? '')
            setPhone(updated.phone ?? '')
            setAddress(updated.address ?? '')
            setWilaya(updated.wilaya ?? '')
            setWorkingHours(updated.working_hours ?? '')
            setIsOpen(updated.is_open !== false)
            setNotice('تم حفظ إعدادات المنشأة بنجاح')
        } catch (err) {
            setActionError(getErrorMessage(err, 'تعذر حفظ إعدادات المنشأة'))
        } finally {
            setSaving(false)
        }
    }

    const openDeleteDialog = () => {
        if (isSuspended) {
            setActionError('المنشأة موقوفة من قبل الإدارة ولا يمكن حذفها أو أرشفتها.')
            return
        }
        setDeleteError(null)
        setActionError(null)
        deleteDialogRef.current?.showModal()
    }

    const closeDeleteDialog = () => {
        deleteDialogRef.current?.close()
        setDeleteError(null)
    }

    const handleDeleteRestaurant = async () => {
        if (isSuspended) {
            setDeleteError('المنشأة موقوفة من قبل الإدارة ولا يمكن حذفها أو أرشفتها.')
            return
        }
        setDeleting(true)
        setDeleteError(null)
        setActionError(null)
        setNotice(null)
        try {
            const result = await deleteVendorRestaurant(restaurantId)
            if (!result.deleted) {
                setDeleteError('لم يتم حذف المطعم. حاول مجدداً.')
                return
            }
            deleteDialogRef.current?.close()
            if (result.soft_deleted === true) {
                if (result.restaurant) {
                    setRestaurant(result.restaurant)
                    setIsOpen(result.restaurant.is_open === true)
                } else {
                    setIsOpen(false)
                }
                setSoftDeleted(true)
            } else {
                setHardDeleted(true)
            }
        } catch (err) {
            setDeleteError(getErrorMessage(err, 'تعذر حذف المطعم'))
        } finally {
            setDeleting(false)
        }
    }

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${statusMeta.badgeClass}`}
                        >
                            {statusMeta.label}
                        </span>
                        {softDeleted && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border border-[var(--warning)]/20 bg-[var(--warning)]/10 text-[var(--warning-text)]">
                                مؤرشفة
                            </span>
                        )}
                    </div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إعدادات المنشأة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1 break-words">
                        {restaurant.name}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={retry}
                    disabled={loading}
                    aria-label="تحديث الإعدادات"
                    className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--primary)] disabled:opacity-50"
                >
                    <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                </button>
            </header>

            <ModerationBanner restaurant={restaurant} />

            {softDeleted && (
                <div
                    role="status"
                    className="flex items-start gap-3 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3 text-sm font-semibold text-[var(--warning-text)]"
                >
                    <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                        <p className="font-bold">تمت أرشفة المنشأة</p>
                        <p className="mt-1 text-xs leading-relaxed">
                            تحتوي المنشأة على سجل طلبات، لذا تم أرشفتها وإغلاقها بدلاً من حذفها نهائياً.
                            لن تستقبل طلبات جديدة، ولا يمكن تعديل بياناتها حتى إعادة تفعيلها من الإدارة.
                        </p>
                    </div>
                </div>
            )}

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
                    <button type="button" onClick={retry} className="ms-auto text-xs underline">
                        إعادة المحاولة
                    </button>
                </div>
            )}

            <form onSubmit={(event) => void handleSave(event)} noValidate className="space-y-5">
                <div className="flex justify-end">
                    <button
                        type="submit"
                        disabled={controlsDisabled}
                        className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--primary)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        <Save size={15} />
                        {saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
                    </button>
                </div>

                <section className="card p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                isOpen
                                    ? 'bg-[var(--success)]/10 text-[var(--success-text)]'
                                    : 'bg-[var(--error)]/10 text-[var(--error-text)]'
                            }`}
                        >
                            <Store size={19} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="font-bold">حالة استقبال الطلبات الآن</h2>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">
                                {isOpen
                                    ? 'المنشأة مفتوحة وتستقبل الطلبات الآن'
                                    : 'المنشأة مغلقة مؤقتاً ولا تستقبل طلبات جديدة'}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                                حالة الاعتماد أو الإيقاف تُدار من قبل الإدارة فقط.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        disabled={controlsDisabled}
                        onClick={() => {
                            setIsOpen((value) => !value)
                            setNotice(null)
                        }}
                        aria-pressed={isOpen}
                        className={`px-4 py-2 rounded-full text-xs font-bold border disabled:opacity-50 ${
                            isOpen
                                ? 'bg-[var(--success)]/10 text-[var(--success-text)] border-[var(--success)]/20'
                                : 'bg-[var(--error)]/10 text-[var(--error-text)] border-[var(--error)]/20'
                        }`}
                    >
                        {isOpen ? 'مفتوح' : 'مغلق'}
                    </button>
                </section>

                <section className="card p-5 space-y-4">
                    <h2 className="font-bold">معلومات المطعم</h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="min-w-0">
                            <label htmlFor="restaurant-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                اسم المطعم <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="restaurant-name"
                                name="name"
                                type="text"
                                required
                                disabled={controlsDisabled}
                                value={name}
                                onChange={(event) => setName(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div className="min-w-0">
                            <label htmlFor="restaurant-name-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الاسم بالعربية
                            </label>
                            <input
                                id="restaurant-name-ar"
                                name="name_ar"
                                type="text"
                                disabled={controlsDisabled}
                                value={nameAr}
                                onChange={(event) => setNameAr(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div className="min-w-0">
                            <label htmlFor="restaurant-phone" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                رقم الهاتف
                            </label>
                            <input
                                id="restaurant-phone"
                                name="phone"
                                type="tel"
                                autoComplete="tel"
                                disabled={controlsDisabled}
                                value={phone}
                                onChange={(event) => setPhone(event.target.value)}
                                className="w-full"
                                dir="ltr"
                            />
                        </div>
                        <div className="min-w-0">
                            <label htmlFor="restaurant-wilaya" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الولاية
                            </label>
                            <input
                                id="restaurant-wilaya"
                                name="wilaya"
                                type="text"
                                disabled={controlsDisabled}
                                value={wilaya}
                                onChange={(event) => setWilaya(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div className="min-w-0">
                            <label htmlFor="restaurant-working-hours" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                أوقات العمل
                            </label>
                            <input
                                id="restaurant-working-hours"
                                name="working_hours"
                                type="text"
                                disabled={controlsDisabled}
                                value={workingHours}
                                onChange={(event) => setWorkingHours(event.target.value)}
                                className="w-full"
                                placeholder="مثال: 09:00 - 23:00"
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="restaurant-description" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            الوصف
                        </label>
                        <textarea
                            id="restaurant-description"
                            name="description"
                            rows={3}
                            disabled={controlsDisabled}
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            className="w-full"
                        />
                    </div>

                    <div>
                        <label htmlFor="restaurant-address" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                            العنوان
                        </label>
                        <textarea
                            id="restaurant-address"
                            name="address"
                            rows={2}
                            autoComplete="street-address"
                            disabled={controlsDisabled}
                            value={address}
                            onChange={(event) => setAddress(event.target.value)}
                            className="w-full"
                        />
                    </div>
                </section>

                <section className="rounded-[var(--radius-md)] border border-[var(--error)]/30 bg-[var(--error)]/5 p-5">
                    <h2 className="font-bold text-[var(--error-text)] mb-1">منطقة الخطر</h2>
                    <p className="text-xs text-[var(--text-secondary)] mb-4">
                        {softDeleted
                            ? 'تمت أرشفة المنشأة وإغلاقها. لا يمكن تنفيذ إجراءات إضافية عليها من هذه الصفحة.'
                            : 'إذا لم يكن للمنشأة سجل طلبات فسيتم حذفها نهائياً مع قائمتها وبياناتها. أما إذا كان لها سجل طلبات فسيتم أرشفتها وإغلاقها بدلاً من الحذف. لا يمكن التراجع عن هذا الإجراء.'}
                    </p>
                    <button
                        type="button"
                        onClick={openDeleteDialog}
                        disabled={controlsDisabled || softDeleted}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--error-text)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        <Trash2 size={15} />
                        {softDeleted ? 'تمت أرشفة المنشأة' : 'حذف أو أرشفة المطعم'}
                    </button>
                </section>
            </form>

            <dialog
                ref={deleteDialogRef}
                aria-labelledby="delete-restaurant-title"
                onCancel={(event) => {
                    if (deleting) event.preventDefault()
                }}
                onClose={() => setDeleteError(null)}
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="delete-restaurant-title" className="text-lg font-bold font-drama mb-2">
                    تأكيد حذف المطعم؟
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
                    سيتم حذف منشأة «{restaurant.name}» نهائياً إذا لم يكن لها سجل طلبات. وإذا كان لها
                    سجل طلبات فسيتم أرشفتها وإغلاقها بدلاً من الحذف. لا يمكن التراجع عن هذا الإجراء.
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
                        disabled={deleting}
                        className="px-4 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                        إلغاء
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleDeleteRestaurant()}
                        disabled={deleting || isSuspended}
                        className="px-4 py-2.5 rounded-xl bg-[var(--error-text)] text-[var(--on-primary)] text-xs font-bold disabled:opacity-50"
                    >
                        {deleting ? 'جارٍ التنفيذ...' : 'تأكيد الحذف'}
                    </button>
                </div>
            </dialog>
        </div>
    )
}
