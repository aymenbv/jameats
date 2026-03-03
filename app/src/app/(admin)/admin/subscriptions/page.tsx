'use client'

import Link from 'next/link'

const MOCK_SUBSCRIPTIONS = [
    { id: '1', vendor: 'ساكورا سوشي', plan: 'pro', startDate: '2024-01-20', endDate: '2024-02-20', amount: 5000, status: 'active' },
    { id: '2', vendor: 'شاورما ريم', plan: 'pro', startDate: '2024-02-01', endDate: '2024-03-01', amount: 5000, status: 'active' },
    { id: '3', vendor: 'بيتزا هت', plan: 'free', startDate: '2024-02-05', endDate: null, amount: 0, status: 'free' },
]

const MOCK_STATS = {
    activeProUsers: 2,
    monthlyRevenue: 10000,
    totalProRevenue: 45000
}

export default function SubscriptionsPage() {
    return (
        <div className="min-h-screen bg-[#0f0f1a] text-white p-8">
            {/* Header */}
            <div className="flex items-center gap-4 mb-8">
                <Link href="/admin" className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                    <span className="material-symbols-outlined">arrow_forward</span>
                </Link>
                <div>
                    <h1 className="text-2xl font-bold">إدارة الاشتراكات</h1>
                    <p className="text-gray-400">JamEats Pro - عمولة 0%</p>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <div className="bg-gradient-to-br from-purple-500/20 to-pink-500/20 border border-purple-500/30 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-purple-400">workspace_premium</span>
                        <span className="text-gray-400">مشتركين PRO</span>
                    </div>
                    <p className="text-3xl font-bold text-purple-400">{MOCK_STATS.activeProUsers}</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-green-400">calendar_month</span>
                        <span className="text-gray-400">إيرادات الشهر</span>
                    </div>
                    <p className="text-3xl font-bold">{MOCK_STATS.monthlyRevenue.toLocaleString()} دج</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <span className="material-symbols-outlined text-primary">payments</span>
                        <span className="text-gray-400">إجمالي الإيرادات</span>
                    </div>
                    <p className="text-3xl font-bold">{MOCK_STATS.totalProRevenue.toLocaleString()} دج</p>
                </div>
            </div>

            {/* Plan Info */}
            <div className="bg-gradient-to-r from-purple-600 to-pink-600 rounded-2xl p-8 mb-8">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-2xl font-bold mb-2">JamEats Pro 👑</h2>
                        <ul className="space-y-2 text-white/80">
                            <li className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[18px]">check</span>
                                عمولة 0% على جميع الطلبات
                            </li>
                            <li className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[18px]">check</span>
                                أولوية في نتائج البحث
                            </li>
                            <li className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[18px]">check</span>
                                شارة PRO مميزة
                            </li>
                            <li className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-[18px]">check</span>
                                دعم فني أولوي
                            </li>
                        </ul>
                    </div>
                    <div className="text-right">
                        <p className="text-5xl font-bold">5,000</p>
                        <p className="text-xl">دج / شهر</p>
                    </div>
                </div>
            </div>

            {/* Subscriptions Table */}
            <div className="bg-[#1a1a2e] rounded-2xl border border-white/10 overflow-hidden">
                <div className="p-6 border-b border-white/10 flex items-center justify-between">
                    <h2 className="text-xl font-bold">الاشتراكات</h2>
                    <button className="bg-purple-500 hover:bg-purple-600 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-2">
                        <span className="material-symbols-outlined">add</span>
                        إضافة اشتراك يدوي
                    </button>
                </div>
                <table className="w-full">
                    <thead className="bg-white/5">
                        <tr className="text-gray-400 text-sm">
                            <th className="text-right px-6 py-4 font-medium">المطعم</th>
                            <th className="text-right px-6 py-4 font-medium">الخطة</th>
                            <th className="text-right px-6 py-4 font-medium">تاريخ البدء</th>
                            <th className="text-right px-6 py-4 font-medium">تاريخ الانتهاء</th>
                            <th className="text-right px-6 py-4 font-medium">المبلغ</th>
                            <th className="text-right px-6 py-4 font-medium">الحالة</th>
                        </tr>
                    </thead>
                    <tbody>
                        {MOCK_SUBSCRIPTIONS.map((sub) => (
                            <tr key={sub.id} className="border-t border-white/5 hover:bg-white/5">
                                <td className="px-6 py-4 font-medium">{sub.vendor}</td>
                                <td className="px-6 py-4">
                                    {sub.plan === 'pro' ? (
                                        <span className="px-3 py-1 bg-purple-500/20 text-purple-400 rounded-full text-xs font-bold">PRO</span>
                                    ) : (
                                        <span className="px-3 py-1 bg-gray-500/20 text-gray-400 rounded-full text-xs font-bold">مجاني</span>
                                    )}
                                </td>
                                <td className="px-6 py-4 text-gray-400">{sub.startDate}</td>
                                <td className="px-6 py-4 text-gray-400">{sub.endDate || '-'}</td>
                                <td className="px-6 py-4 font-bold">{sub.amount > 0 ? `${sub.amount.toLocaleString()} دج` : '-'}</td>
                                <td className="px-6 py-4">
                                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${sub.status === 'active' ? 'bg-green-500/20 text-green-400' : 'bg-gray-500/20 text-gray-400'
                                        }`}>
                                        {sub.status === 'active' ? 'نشط' : 'مجاني'}
                                    </span>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
