'use client'

import Link from 'next/link'
import { useState } from 'react'

export default function VendorSettingsPage() {
    const [isOpen, setIsOpen] = useState(true)
    const [acceptOrders, setAcceptOrders] = useState(true)

    return (
        <div className="min-h-screen bg-[#1a1a2e] text-white pb-8">
            {/* Header */}
            <header className="sticky top-0 z-50 bg-[#1a1a2e]/95 backdrop-blur-md border-b border-white/10 px-6 py-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/vendor" className="text-gray-400 hover:text-white">
                            <span className="material-symbols-outlined">arrow_forward</span>
                        </Link>
                        <h1 className="text-xl font-bold">إعدادات المطعم</h1>
                    </div>
                    <button className="bg-primary hover:bg-orange-600 text-white px-4 py-2 rounded-xl font-bold">
                        حفظ
                    </button>
                </div>
            </header>

            <div className="px-6 py-6 space-y-6">
                {/* Store Status */}
                <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className={`w-3 h-3 rounded-full ${isOpen ? 'bg-green-500' : 'bg-red-500'}`} />
                            <div>
                                <h3 className="font-bold text-lg">حالة المطعم</h3>
                                <p className="text-sm text-gray-400">{isOpen ? 'مفتوح الآن' : 'مغلق'}</p>
                            </div>
                        </div>
                        <button
                            onClick={() => setIsOpen(!isOpen)}
                            className={`w-14 h-8 rounded-full p-1 transition-colors ${isOpen ? 'bg-green-500' : 'bg-gray-600'
                                }`}
                        >
                            <div className={`w-6 h-6 bg-white rounded-full transition-transform ${isOpen ? 'translate-x-6' : 'translate-x-0'
                                }`} />
                        </button>
                    </div>
                </div>

                {/* Accept Orders */}
                <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="font-bold text-lg">استقبال الطلبات</h3>
                            <p className="text-sm text-gray-400">السماح بطلبات جديدة</p>
                        </div>
                        <button
                            onClick={() => setAcceptOrders(!acceptOrders)}
                            className={`w-14 h-8 rounded-full p-1 transition-colors ${acceptOrders ? 'bg-green-500' : 'bg-gray-600'
                                }`}
                        >
                            <div className={`w-6 h-6 bg-white rounded-full transition-transform ${acceptOrders ? 'translate-x-6' : 'translate-x-0'
                                }`} />
                        </button>
                    </div>
                </div>

                {/* Store Info */}
                <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10 space-y-4">
                    <h3 className="font-bold text-lg mb-4">معلومات المطعم</h3>

                    <div>
                        <label className="text-sm text-gray-400 mb-1 block">اسم المطعم</label>
                        <input
                            type="text"
                            defaultValue="شاورما ريم"
                            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none"
                        />
                    </div>

                    <div>
                        <label className="text-sm text-gray-400 mb-1 block">الوصف</label>
                        <textarea
                            rows={3}
                            defaultValue="أجود أنواع الشاورما اللبنانية في الجزائر"
                            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none resize-none"
                        />
                    </div>

                    <div>
                        <label className="text-sm text-gray-400 mb-1 block">رقم الهاتف</label>
                        <input
                            type="tel"
                            defaultValue="0555123456"
                            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none"
                        />
                    </div>

                    <div>
                        <label className="text-sm text-gray-400 mb-1 block">العنوان</label>
                        <input
                            type="text"
                            defaultValue="حي السلام، الجزائر العاصمة"
                            className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 focus:border-primary outline-none"
                        />
                    </div>
                </div>

                {/* Working Hours */}
                <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                    <h3 className="font-bold text-lg mb-4">أوقات العمل</h3>
                    <div className="space-y-3">
                        {['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'].map((day, idx) => (
                            <div key={idx} className="flex items-center justify-between py-2">
                                <span>{day}</span>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="time"
                                        defaultValue="09:00"
                                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1 text-sm"
                                    />
                                    <span className="text-gray-400">-</span>
                                    <input
                                        type="time"
                                        defaultValue="23:00"
                                        className="bg-white/10 border border-white/20 rounded-lg px-2 py-1 text-sm"
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Danger Zone */}
                <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-5">
                    <h3 className="font-bold text-lg text-red-400 mb-2">منطقة الخطر</h3>
                    <p className="text-sm text-gray-400 mb-4">هذه الإجراءات لا يمكن التراجع عنها</p>
                    <button className="bg-red-500 hover:bg-red-600 text-white px-6 py-3 rounded-xl font-bold">
                        حذف المطعم نهائياً
                    </button>
                </div>
            </div>
        </div>
    )
}
