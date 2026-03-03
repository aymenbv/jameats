'use client'

import { useState } from 'react'
import Link from 'next/link'

const MOCK_EARNINGS = {
    thisMonth: 245000,
    lastMonth: 198000,
    commissionRate: 5,
    commissionOwed: 12250,
    pendingPayout: 232750,
    transactions: [
        { id: '1', date: '2024-02-06', orders: 23, revenue: 34500, commission: 1725 },
        { id: '2', date: '2024-02-05', orders: 18, revenue: 28000, commission: 1400 },
        { id: '3', date: '2024-02-04', orders: 31, revenue: 42000, commission: 2100 },
        { id: '4', date: '2024-02-03', orders: 15, revenue: 21500, commission: 1075 },
        { id: '5', date: '2024-02-02', orders: 27, revenue: 38000, commission: 1900 },
    ]
}

export default function EarningsPage() {
    const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month')
    const growth = ((MOCK_EARNINGS.thisMonth - MOCK_EARNINGS.lastMonth) / MOCK_EARNINGS.lastMonth * 100).toFixed(1)

    return (
        <div className="min-h-screen bg-[#1a1a2e] text-white pb-8">
            {/* Header */}
            <header className="sticky top-0 z-50 bg-[#1a1a2e]/95 backdrop-blur-md border-b border-white/10 px-6 py-4">
                <div className="flex items-center gap-4">
                    <Link href="/vendor" className="text-gray-400 hover:text-white">
                        <span className="material-symbols-outlined">arrow_forward</span>
                    </Link>
                    <h1 className="text-xl font-bold">الأرباح والعمولات</h1>
                </div>
            </header>

            {/* Period Selector */}
            <div className="px-6 py-4">
                <div className="flex bg-white/10 p-1 rounded-full">
                    {(['week', 'month', 'year'] as const).map((p) => (
                        <button
                            key={p}
                            onClick={() => setPeriod(p)}
                            className={`flex-1 py-2 rounded-full text-sm font-bold transition-all ${period === p ? 'bg-primary text-white' : 'text-gray-400'
                                }`}
                        >
                            {p === 'week' ? 'أسبوع' : p === 'month' ? 'شهر' : 'سنة'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Main Stats */}
            <div className="px-6 mb-6">
                <div className="bg-gradient-to-br from-primary to-orange-600 rounded-3xl p-6 text-white">
                    <p className="text-white/80 mb-1">إجمالي الإيرادات</p>
                    <p className="text-4xl font-bold mb-2">{MOCK_EARNINGS.thisMonth.toLocaleString()} دج</p>
                    <div className="flex items-center gap-2 text-sm">
                        <span className={`px-2 py-0.5 rounded ${Number(growth) > 0 ? 'bg-green-500/30' : 'bg-red-500/30'}`}>
                            {Number(growth) > 0 ? '↑' : '↓'} {Math.abs(Number(growth))}%
                        </span>
                        <span className="text-white/70">مقارنة بالشهر الماضي</span>
                    </div>
                </div>
            </div>

            {/* Commission Info */}
            <div className="px-6 mb-6">
                <div className="grid grid-cols-2 gap-4">
                    <div className="bg-[#25253a] rounded-2xl p-4 border border-white/10">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="material-symbols-outlined text-red-400">percent</span>
                            <span className="text-sm text-gray-400">نسبة العمولة</span>
                        </div>
                        <p className="text-2xl font-bold">{MOCK_EARNINGS.commissionRate}%</p>
                        <p className="text-xs text-gray-500 mt-1">من كل طلب</p>
                    </div>
                    <div className="bg-[#25253a] rounded-2xl p-4 border border-white/10">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="material-symbols-outlined text-yellow-400">account_balance</span>
                            <span className="text-sm text-gray-400">عمولة مستحقة</span>
                        </div>
                        <p className="text-2xl font-bold text-yellow-400">{MOCK_EARNINGS.commissionOwed.toLocaleString()} دج</p>
                        <p className="text-xs text-gray-500 mt-1">هذا الشهر</p>
                    </div>
                </div>
            </div>

            {/* Payout Card */}
            <div className="px-6 mb-6">
                <div className="bg-[#25253a] border border-green-500/30 rounded-2xl p-5">
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-gray-400 mb-1">صافي الربح المتاح</p>
                            <p className="text-3xl font-bold text-green-400">{MOCK_EARNINGS.pendingPayout.toLocaleString()} دج</p>
                        </div>
                        <button className="bg-green-500 hover:bg-green-600 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2">
                            <span className="material-symbols-outlined">request_quote</span>
                            طلب سحب
                        </button>
                    </div>
                </div>
            </div>

            {/* Transactions */}
            <div className="px-6">
                <h2 className="font-bold text-lg mb-4">سجل المعاملات</h2>
                <div className="space-y-3">
                    {MOCK_EARNINGS.transactions.map((tx) => (
                        <div key={tx.id} className="bg-[#25253a] rounded-xl p-4 border border-white/10">
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-gray-400">{new Date(tx.date).toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'short' })}</span>
                                <span className="text-sm text-gray-500">{tx.orders} طلب</span>
                            </div>
                            <div className="flex items-center justify-between">
                                <div>
                                    <span className="text-lg font-bold">{tx.revenue.toLocaleString()} دج</span>
                                </div>
                                <div className="text-left">
                                    <span className="text-red-400 text-sm">-{tx.commission.toLocaleString()} دج</span>
                                    <span className="text-xs text-gray-500 block">عمولة</span>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* JamEats Pro Banner */}
            <div className="px-6 mt-6">
                <div className="bg-gradient-to-r from-purple-600 to-pink-600 rounded-2xl p-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2" />
                    <h3 className="text-xl font-bold mb-2">JamEats Pro 👑</h3>
                    <p className="text-sm text-white/80 mb-4">اشترك الآن واحصل على عمولة 0%</p>
                    <button className="bg-white text-purple-600 px-6 py-2 rounded-full font-bold text-sm">
                        اشترك بـ 5000 دج/شهر
                    </button>
                </div>
            </div>
        </div>
    )
}
