'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'

const MOCK_MENU = [
    {
        id: '1',
        name: 'شاورما دجاج',
        price: 300,
        category: 'سندويتشات',
        available: true,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBx76ny_IWdxFm2vyeJnRfyk9KrUuyUdrk0toJ4xjrmJBiEt3UVHcyE83EWRykShbCoW1HjOEBDnGb30cxPNfFWBoP5ehebEVAklozl7L9gvBd5N-JuX6MKQzyresnvp_bgO5Acu8-oDjKOmqp5VGHYK9olHdWKICK4yk_m1yzbmEVwV2GXiq3HGRhTR0qjgjIeL3IFDhYAgNLWUjSJX9AoHH8tQamt1eGNm1hwJ_WDVvJF0RpQmNFP2yuImhZzG-87y_SJKRDBGmg'
    },
    {
        id: '2',
        name: 'صحن ميكست',
        price: 950,
        category: 'وجبات',
        available: true,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBc0NFeB3GbETCo77KsiJAQhrfwKGKK4bz1Fu-0kD4LJqTy9jXcFmSJiTb372BNjrcyGNIDoIXhSQS549IwjLsIBP9lNwpJaANH2wjyUuetRVf8t9Xb_n0sSibI9VTM6XlR4ssehn-cq91FkA8TQgQ-BqkWziw_SJcfUPeqGp2ECyevOzRYiIPyNK9xnF3f1CUdGFAvDjbEiw98mCtnnFAyPgwSjZVLjxCibRkf7M1yYO3Oq2oBF1fBQgFJUYpqijtATUVLoRiOIwg'
    },
    {
        id: '3',
        name: 'برغر كلاسيك',
        price: 450,
        category: 'برغر',
        available: false,
        image: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC553dAEcK3J5lFBMoTnb5ZDcjR6TkYfLOzz0lutJSbx-lkteTI_eojDwxqJwD2-MTENw1_-D7JEya197RMlhmT1SwHaYRooTrEuqmjI4dPUxMisDtLlP-zdjjGDHVHc6Mr8Kw0OqUxgu0--EUcGkJ1O4T2rZi2mBSEpfDJR2eEXXWf8aOrF8D9GU81Lxtw5hgRdN15fVfLZrGvPmiaT9TlVFvuwWuYseWCAxyh8uhLR_B3IRRJvFUdOp6ZwriutXlR-GXwZklIyuQ'
    }
]

export default function MenuManagementPage() {
    const [menu, setMenu] = useState(MOCK_MENU)
    const [showAddModal, setShowAddModal] = useState(false)

    const toggleAvailability = (id: string) => {
        setMenu(menu.map(item =>
            item.id === id ? { ...item, available: !item.available } : item
        ))
    }

    const categories = [...new Set(menu.map(item => item.category))]

    return (
        <div className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] pb-24">
            {/* Header */}
            <header className="sticky top-0 z-50 glass px-6 py-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/vendor" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                            <span className="material-symbols-outlined">arrow_forward</span>
                        </Link>
                        <h1 className="text-xl font-bold">إدارة القائمة</h1>
                    </div>
                    <button
                        onClick={() => setShowAddModal(true)}
                        className="bg-primary hover:bg-orange-600 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-2"
                    >
                        <span className="material-symbols-outlined">add</span>
                        إضافة صنف
                    </button>
                </div>
            </header>

            {/* Categories */}
            <div className="px-6 py-4">
                <div className="flex gap-2 overflow-x-auto no-scrollbar">
                    <button className="px-4 py-2 bg-[var(--primary)] text-white rounded-full text-sm font-bold whitespace-nowrap">
                        الكل ({menu.length})
                    </button>
                    {categories.map((cat, idx) => (
                        <button key={idx} className="px-4 py-2 bg-[var(--surface)] text-[var(--text-secondary)] rounded-full text-sm font-medium whitespace-nowrap hover:bg-[var(--surface-elevated)] border border-[var(--border)]">
                            {cat} ({menu.filter(m => m.category === cat).length})
                        </button>
                    ))}
                </div>
            </div>

            {/* Menu Items */}
            <div className="px-6 space-y-4">
                {menu.map((item) => (
                    <div
                        key={item.id}
                        className={`card p-4 flex gap-4 ${!item.available ? 'opacity-60' : ''
                            }`}
                    >
                        <div className="relative w-20 h-20 rounded-xl overflow-hidden shrink-0">
                            <Image src={item.image} alt={item.name} fill className="object-cover" />
                            {!item.available && (
                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                    <span className="text-xs font-bold text-red-400">غير متوفر</span>
                                </div>
                            )}
                        </div>

                        <div className="flex-1">
                            <div className="flex items-start justify-between">
                                <div>
                                    <h3 className="font-bold text-lg">{item.name}</h3>
                                    <span className="text-xs text-gray-400">{item.category}</span>
                                </div>
                                <span className="text-primary font-bold">{item.price} دج</span>
                            </div>

                            <div className="flex items-center gap-2 mt-3">
                                <button
                                    onClick={() => toggleAvailability(item.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 ${item.available
                                        ? 'bg-green-500/20 text-green-400'
                                        : 'bg-red-500/20 text-red-400'
                                        }`}
                                >
                                    <span className="material-symbols-outlined text-[14px]">
                                        {item.available ? 'check_circle' : 'cancel'}
                                    </span>
                                    {item.available ? 'متوفر' : 'غير متوفر'}
                                </button>
                                <button className="p-2 bg-white/10 rounded-lg hover:bg-white/20">
                                    <span className="material-symbols-outlined text-[18px]">edit</span>
                                </button>
                                <button className="p-2 bg-red-500/20 text-red-400 rounded-lg hover:bg-red-500/30">
                                    <span className="material-symbols-outlined text-[18px]">delete</span>
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Add Item Modal */}
            {showAddModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-6">
                    <div className="bg-[var(--surface-elevated)] rounded-3xl w-full max-w-md p-6">
                        <div className="flex items-center justify-between mb-6">
                            <h2 className="text-xl font-bold">إضافة صنف جديد</h2>
                            <button onClick={() => setShowAddModal(false)} className="text-gray-400 hover:text-white">
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="text-sm text-gray-400 mb-1 block">اسم الصنف</label>
                                <input
                                    type="text"
                                    placeholder="مثال: شاورما لحم"
                                    className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none"
                                />
                            </div>
                            <div>
                                <label className="text-sm text-gray-400 mb-1 block">السعر (دج)</label>
                                <input
                                    type="number"
                                    placeholder="350"
                                    className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none"
                                />
                            </div>
                            <div>
                                <label className="text-sm text-gray-400 mb-1 block">التصنيف</label>
                                <select className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none">
                                    <option value="">اختر تصنيف</option>
                                    {categories.map((cat, idx) => (
                                        <option key={idx} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="text-sm text-gray-400 mb-1 block">صورة الصنف</label>
                                <div className="border-2 border-dashed border-white/20 rounded-xl p-8 text-center hover:border-primary cursor-pointer">
                                    <span className="material-symbols-outlined text-4xl text-gray-500 mb-2">cloud_upload</span>
                                    <p className="text-sm text-gray-400">اضغط لرفع صورة</p>
                                </div>
                            </div>
                        </div>

                        <div className="flex gap-3 mt-6">
                            <button
                                onClick={() => setShowAddModal(false)}
                                className="flex-1 py-3 bg-white/10 rounded-xl font-bold hover:bg-white/20"
                            >
                                إلغاء
                            </button>
                            <button className="flex-1 py-3 bg-primary rounded-xl font-bold hover:bg-orange-600">
                                إضافة
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
