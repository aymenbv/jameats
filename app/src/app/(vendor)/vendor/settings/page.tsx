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
import { deleteVendorRestaurant, fetchVendorOverview, updateVendorSettings } from '@/lib/api/client'
import type { Restaurant } from '@/lib/types'

export default function VendorSettingsPage() {
    const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
    const [name, setName] = useState('')
    const [nameAr, setNameAr] = useState('')
    const [description, setDescription] = useState('')
    const [phone, setPhone] = useState('')
    const [address, setAddress] = useState('')
    const [wilaya, setWilaya] = useState('')
    const [workingHours, setWorkingHours] = useState('')
    const [isActive, setIsActive] = useState(true)

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [reloadKey, setReloadKey] = useState(0)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [deleted, setDeleted] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const deleteDialogRef = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        let cancelled = false
        fetchVendorOverview()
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
                setIsActive(loaded.is_active)
                setError(null)
            })
            .catch((err) => {
                if (cancelled) return
                setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات المنشأة')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [reloadKey])

    const retry = () => {
        setLoading(true)
        setError(null)
        setReloadKey((key) => key + 1)
    }

    const handleSave = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setActionError(null)
        setNotice(null)

        const trimmedName = name.trim()
        if (!trimmedName) {
            setActionError('اسم المطعم مطلوب')
            return
        }

        setSaving(true)
        try {
            const { restaurant: updated } = await updateVendorSettings({
                name: trimmedName,
                name_ar: nameAr.trim(),
                description: description.trim(),
                phone: phone.trim(),
                address: address.trim(),
                wilaya: wilaya.trim(),
                working_hours: workingHours.trim(),
                is_active: isActive,
            })
            setRestaurant(updated)
            setName(updated.name)
            setNameAr(updated.name_ar ?? '')
            setDescription(updated.description ?? '')
            setPhone(updated.phone ?? '')
            setAddress(updated.address ?? '')
            setWilaya(updated.wilaya ?? '')
            setWorkingHours(updated.working_hours ?? '')
            setIsActive(updated.is_active)
            setNotice('تم حفظ إعدادات المنشأة بنجاح')
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات المنشأة')
        } finally {
            setSaving(false)
        }
    }

    const openDeleteDialog = () => {
        setActionError(null)
        deleteDialogRef.current?.showModal()
    }

    const closeDeleteDialog = () => {
        deleteDialogRef.current?.close()
    }

    const handleDeleteRestaurant = async () => {
        setDeleting(true)
        setActionError(null)
        setNotice(null)
        try {
            await deleteVendorRestaurant()
            deleteDialogRef.current?.close()
            setDeleted(true)
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'تعذر حذف المطعم')
            deleteDialogRef.current?.close()
        } finally {
            setDeleting(false)
        }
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
                <AlertTriangle className="w-8 h-8 text-[var(--error)]" />
                <p className="font-bold">{error}</p>
                <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold text-sm"
                >
                    <RefreshCw size={15} />
                    إعادة المحاولة
                </button>
            </div>
        )
    }

    if (deleted) {
        return (
            <div className="card p-8 max-w-lg mx-auto text-center">
                <CheckCircle2 className="w-10 h-10 text-[var(--success)] mx-auto mb-4" />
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

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold font-drama">إعدادات المنشأة</h1>
                    <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mt-1">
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

            <form onSubmit={(event) => void handleSave(event)} className="space-y-5">
                <div className="flex justify-end">
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--primary)] text-white text-xs font-bold disabled:opacity-50"
                    >
                        <Save size={15} />
                        {saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
                    </button>
                </div>

                <section className="card p-5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isActive ? 'bg-[var(--success)]/10 text-[var(--success)]' : 'bg-[var(--error)]/10 text-[var(--error)]'}`}>
                            <Store size={19} />
                        </div>
                        <div>
                            <h2 className="font-bold">حالة المطعم</h2>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">
                                {isActive ? 'المطعم مفتوح ويستقبل الطلبات' : 'المطعم مغلق مؤقتاً'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setIsActive((value) => !value)
                            setNotice(null)
                        }}
                        aria-pressed={isActive}
                        className={`px-4 py-2 rounded-full text-xs font-bold border ${
                            isActive
                                ? 'bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/20'
                                : 'bg-[var(--error)]/10 text-[var(--error)] border-[var(--error)]/20'
                        }`}
                    >
                        {isActive ? 'مفتوح' : 'مغلق'}
                    </button>
                </section>

                <section className="card p-5 space-y-4">
                    <h2 className="font-bold">معلومات المطعم</h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label htmlFor="restaurant-name" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                اسم المطعم <span aria-hidden="true">*</span>
                            </label>
                            <input
                                id="restaurant-name"
                                name="name"
                                type="text"
                                required
                                value={name}
                                onChange={(event) => setName(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="restaurant-name-ar" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الاسم بالعربية
                            </label>
                            <input
                                id="restaurant-name-ar"
                                name="name_ar"
                                type="text"
                                value={nameAr}
                                onChange={(event) => setNameAr(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="restaurant-phone" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                رقم الهاتف
                            </label>
                            <input
                                id="restaurant-phone"
                                name="phone"
                                type="tel"
                                autoComplete="tel"
                                value={phone}
                                onChange={(event) => setPhone(event.target.value)}
                                className="w-full"
                                dir="ltr"
                            />
                        </div>
                        <div>
                            <label htmlFor="restaurant-wilaya" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                الولاية
                            </label>
                            <input
                                id="restaurant-wilaya"
                                name="wilaya"
                                type="text"
                                value={wilaya}
                                onChange={(event) => setWilaya(event.target.value)}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label htmlFor="restaurant-working-hours" className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                                أوقات العمل
                            </label>
                            <input
                                id="restaurant-working-hours"
                                name="working_hours"
                                type="text"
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
                            value={address}
                            onChange={(event) => setAddress(event.target.value)}
                            className="w-full"
                        />
                    </div>
                </section>

                <section className="rounded-[var(--radius-md)] border border-[var(--error)]/30 bg-[var(--error)]/5 p-5">
                    <h2 className="font-bold text-[var(--error)] mb-1">منطقة الخطر</h2>
                    <p className="text-xs text-[var(--text-secondary)] mb-4">
                        هذا الإجراء لا يمكن التراجع عنه وسيؤدي إلى حذف المنشأة من المنصة.
                    </p>
                    <button
                        type="button"
                        onClick={openDeleteDialog}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--error)] text-white text-xs font-bold"
                    >
                        <Trash2 size={15} />
                        حذف المطعم نهائياً
                    </button>
                </section>
            </form>

            <dialog
                ref={deleteDialogRef}
                aria-labelledby="delete-restaurant-title"
                className="w-[min(92vw,28rem)] rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50"
            >
                <h2 id="delete-restaurant-title" className="text-lg font-bold font-drama mb-2">
                    حذف المطعم نهائياً؟
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-5 leading-relaxed">
                    سيتم حذف منشأة «{restaurant.name}» وجميع بيانات قائمتها نهائياً. لا يمكن التراجع عن هذا الإجراء.
                </p>
                <div className="flex justify-end gap-2">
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
                        disabled={deleting}
                        className="px-4 py-2.5 rounded-xl bg-[var(--error)] text-white text-xs font-bold disabled:opacity-50"
                    >
                        {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف النهائي'}
                    </button>
                </div>
            </dialog>
        </div>
    )
}
