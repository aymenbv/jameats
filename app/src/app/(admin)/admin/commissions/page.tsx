'use client'

import Link from 'next/link'
import { useState } from 'react'

const MOCK_COMMISSIONS = [
    { id: '1', vendor: 'شاورما ريم', orderCount: 45, totalRevenue: 67500, rate: 5, amount: 3375, status: 'pending', period: 'Feb 2024' },
    { id: '2', vendor: 'ساكورا سوشي', orderCount: 0, totalRevenue: 0, rate: 0, amount: 0, status: 'pro', period: 'Feb 2024' },
    { id: '3', vendor: 'برغر كينغ', orderCount: 23, totalRevenue: 31000, rate: 7, amount: 2170, status: 'pending', period: 'Feb 2024' },
    { id: '4', vendor: 'شاورما ريم', orderCount: 156, totalRevenue: 198000, rate: 5, amount: 9900, status: 'paid', period: 'Jan 2024' },
]

const MOCK_STATS = {
    totalPending: 5545,
    totalCollected: 9900,
    averageRate: 5.3
}

export default function CommissionsPage() {
    const [filter, setFilter] = useState<'all' | 'pending' | 'paid'>('all')

    const filteredCommissions = filter === 'all'
        ? MOCK_COMMISSIONS.filter(c => c.status !== 'pro')
        : MOCK_COMMISSIONS.filter(c => c.status === filter)

    return (
        <div className="min-h-screen bg-[#0f0f1a] text-white p-8">
            {/* Header */}
            <div className="flex items-center gap-4 mb-8">
                <Link href="/admin" className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                    <span className="material-symbols-outlined">arrow_forward</span>
                </Link>
                <div>
                    <h1 className="text-2xl font-bold">إدارة العمولات</h1>
                    <p className="text-gray-400">تتبع وتحصيل عمولات المطاعم</p>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <div className="bg-gradient-to-br from-yellow-500/20 to-orange-500/20 border border-yellow-500/30 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-yellow-400">pending</span>
                        <span className="text-gray-400">عمولات معلقة</span>
                    </div>
                    <p className="text-3xl font-bold text-yellow-400">{MOCK_STATS.totalPending.toLocaleString()} دج</p>
                </div>
                <div className="bg-gradient-to-br from-green-500/20 to-emerald-500/20 border border-green-500/30 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-green-400">check_circle</span>
                        <span className="text-gray-400">تم التحصيل</span>
                    </div>
                    <p className="text-3xl font-bold text-green-400">{MOCK_STATS.totalCollected.toLocaleString()} دج</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-primary">percent</span>
                        <span className="text-gray-400">متوسط العمولة</span>
                    </div>
                    <p className="text-3xl font-bold">{MOCK_STATS.averageRate}%</p>
                </div>
            </div>

            {/* Filters */}
            <div className="flex gap-3 mb-6">
                {[
                    { key: 'all', label: 'الكل' },
                    { key: 'pending', label: 'معلقة' },
                    { key: 'paid', label: 'مدفوعة' },
                ].map((f) => (
                    <button
                        key={f.key}
                        onClick={() => setFilter(f.key as typeof filter)}
                        className={`px-4 py-2 rounded-xl font-medium transition-colors ${filter === f.key
                                ? 'bg-primary text-white'
                                : 'bg-white/10 text-gray-400 hover:bg-white/20'
                            }`}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {/* Table */}
            <div className="bg-[#1a1a2e] rounded-2xl border border-white/10 overflow-hidden">
                <table className="w-full">
                    <thead className="bg-white/5">
                        <tr className="text-gray-400 text-sm">
                            <th className="text-right px-6 py-4 font-medium">المطعم</th>
                            <th className="text-right px-6 py-4 font-medium">الفترة</th>
                            <th className="text-right px-6 py-4 font-medium">الطلبات</th>
                            <th className="text-right px-6 py-4 font-medium">الإيرادات</th>
                            <th className="text-right px-6 py-4 font-medium">النسبة</th>
                            <th className="text-right px-6 py-4 font-medium">العمولة</th>
                            <th className="text-right px-6 py-4 font-medium">الحالة</th>
                            <th className="text-right px-6 py-4 font-medium">إجراء</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredCommissions.map((comm) => (
                            <tr key={comm.id} className="border-t border-white/5 hover:bg-white/5">
                                <td className="px-6 py-4 font-medium">{comm.vendor}</td>
                                <td className="px-6 py-4 text-gray-400">{comm.period}</td>
                                <td className="px-6 py-4">{comm.orderCount}</td>
                                <td className="px-6 py-4">{comm.totalRevenue.toLocaleString()} دج</td>
                                <td className="px-6 py-4">{comm.rate}%</td>
                                <td className="px-6 py-4 font-bold text-primary">{comm.amount.toLocaleString()} دج</td>
                                <td className="px-6 py-4">
                                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${comm.status === 'pending' ? 'bg-yellow-500/20 text-yellow-400' :
                                            comm.status === 'paid' ? 'bg-green-500/20 text-green-400' :
                                                'bg-purple-500/20 text-purple-400'
                                        }`}>
                                        {comm.status === 'pending' ? 'معلقة' : comm.status === 'paid' ? 'مدفوعة' : 'PRO'}
                                    </span>
                                </td>
                                <td className="px-6 py-4">
                                    {comm.status === 'pending' && (
                                        <button className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold">
                                            تحصيل
                                        </button>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
