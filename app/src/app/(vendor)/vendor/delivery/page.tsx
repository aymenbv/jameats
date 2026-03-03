'use client'

import { useState } from 'react'
import Link from 'next/link'

export default function DeliverySettingsPage() {
    const [deliveryEnabled, setDeliveryEnabled] = useState(true)
    const [radius, setRadius] = useState(5)
    const [price, setPrice] = useState(200)
    const [freeDeliveryMin, setFreeDeliveryMin] = useState(2000)

    return (
        <div className="min-h-screen bg-[#1a1a2e] text-white pb-8">
            {/* Header */}
            <header className="sticky top-0 z-50 bg-[#1a1a2e]/95 backdrop-blur-md border-b border-white/10 px-6 py-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <Link href="/vendor" className="text-gray-400 hover:text-white">
                            <span className="material-symbols-outlined">arrow_forward</span>
                        </Link>
                        <h1 className="text-xl font-bold">إعدادات التوصيل</h1>
                    </div>
                    <button className="bg-primary hover:bg-orange-600 text-white px-4 py-2 rounded-xl font-bold">
                        حفظ
                    </button>
                </div>
            </header>

            <div className="px-6 py-6 space-y-6">
                {/* Enable/Disable */}
                <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="font-bold text-lg">تفعيل التوصيل</h3>
                            <p className="text-sm text-gray-400 mt-1">السماح للعملاء بطلب التوصيل</p>
                        </div>
                        <button
                            onClick={() => setDeliveryEnabled(!deliveryEnabled)}
                            className={`w-14 h-8 rounded-full p-1 transition-colors ${deliveryEnabled ? 'bg-green-500' : 'bg-gray-600'
                                }`}
                        >
                            <div className={`w-6 h-6 bg-white rounded-full transition-transform ${deliveryEnabled ? 'translate-x-6' : 'translate-x-0'
                                }`} />
                        </button>
                    </div>
                </div>

                {deliveryEnabled && (
                    <>
                        {/* Delivery Radius */}
                        <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                            <div className="flex items-center gap-3 mb-4">
                                <span className="material-symbols-outlined text-primary">radar</span>
                                <div>
                                    <h3 className="font-bold">نطاق التوصيل</h3>
                                    <p className="text-sm text-gray-400">المسافة القصوى للتوصيل</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-4">
                                <input
                                    type="range"
                                    min="1"
                                    max="20"
                                    value={radius}
                                    onChange={(e) => setRadius(Number(e.target.value))}
                                    className="flex-1 accent-primary"
                                />
                                <div className="bg-primary/20 text-primary px-4 py-2 rounded-xl font-bold min-w-[80px] text-center">
                                    {radius} كم
                                </div>
                            </div>
                        </div>

                        {/* Delivery Price */}
                        <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                            <div className="flex items-center gap-3 mb-4">
                                <span className="material-symbols-outlined text-green-400">local_shipping</span>
                                <div>
                                    <h3 className="font-bold">سعر التوصيل</h3>
                                    <p className="text-sm text-gray-400">المبلغ المضاف لكل طلب توصيل</p>
                                </div>
                            </div>
                            <div className="relative">
                                <input
                                    type="number"
                                    value={price}
                                    onChange={(e) => setPrice(Number(e.target.value))}
                                    className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 pr-16 focus:border-primary outline-none text-lg font-bold"
                                />
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">دج</span>
                            </div>
                        </div>

                        {/* Free Delivery Threshold */}
                        <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                            <div className="flex items-center gap-3 mb-4">
                                <span className="material-symbols-outlined text-yellow-400">card_giftcard</span>
                                <div>
                                    <h3 className="font-bold">توصيل مجاني</h3>
                                    <p className="text-sm text-gray-400">الحد الأدنى للطلب للحصول على توصيل مجاني</p>
                                </div>
                            </div>
                            <div className="relative">
                                <input
                                    type="number"
                                    value={freeDeliveryMin}
                                    onChange={(e) => setFreeDeliveryMin(Number(e.target.value))}
                                    className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 pr-16 focus:border-primary outline-none text-lg font-bold"
                                />
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">دج</span>
                            </div>
                            <p className="text-xs text-gray-500 mt-2">اترك 0 لتعطيل التوصيل المجاني</p>
                        </div>

                        {/* Delivery Zones */}
                        <div className="bg-[#25253a] rounded-2xl p-5 border border-white/10">
                            <div className="flex items-center justify-between mb-4">
                                <div className="flex items-center gap-3">
                                    <span className="material-symbols-outlined text-blue-400">map</span>
                                    <div>
                                        <h3 className="font-bold">مناطق التوصيل</h3>
                                        <p className="text-sm text-gray-400">حدد الأحياء المتاحة للتوصيل</p>
                                    </div>
                                </div>
                                <button className="text-primary text-sm font-bold">إضافة</button>
                            </div>
                            <div className="space-y-2">
                                {['حي السلام', 'القصبة', 'باب الوادي', 'حسين داي'].map((zone, idx) => (
                                    <div key={idx} className="flex items-center justify-between py-2 px-3 bg-white/5 rounded-lg">
                                        <span>{zone}</span>
                                        <button className="text-red-400 text-sm">
                                            <span className="material-symbols-outlined text-[18px]">delete</span>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    )
}
