'use client'

import Link from 'next/link'

const MOCK_REFERRALS = [
    { id: '1', referrer: 'أحمد', referrerPhone: '0555123456', referred: 'شاورما ريم', referredType: 'vendor', reward: '1 شهر مجاني', status: 'claimed', date: '2024-01-15' },
    { id: '2', referrer: 'سارة', referrerPhone: '0666789012', referred: 'محمد', referredType: 'customer', reward: 'خصم 500 دج', status: 'pending', date: '2024-02-01' },
    { id: '3', referrer: 'كريم', referrerPhone: '0777456789', referred: 'بيتزا هت', referredType: 'vendor', reward: '1 شهر مجاني', status: 'pending', date: '2024-02-05' },
]

const MOCK_STATS = {
    totalReferrals: 45,
    activeReferrers: 23,
    pendingRewards: 5,
    claimedRewards: 40
}

export default function ReferralsPage() {
    return (
        <div className="min-h-screen bg-[#0f0f1a] text-white p-8">
            {/* Header */}
            <div className="flex items-center gap-4 mb-8">
                <Link href="/admin" className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                    <span className="material-symbols-outlined">arrow_forward</span>
                </Link>
                <div>
                    <h1 className="text-2xl font-bold">نظام الإحالات</h1>
                    <p className="text-gray-400">تتبع إحالات العملاء والمطاعم</p>
                </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-5">
                    <span className="material-symbols-outlined text-primary text-2xl mb-2">group_add</span>
                    <p className="text-2xl font-bold">{MOCK_STATS.totalReferrals}</p>
                    <p className="text-xs text-gray-400">إجمالي الإحالات</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-5">
                    <span className="material-symbols-outlined text-blue-400 text-2xl mb-2">person</span>
                    <p className="text-2xl font-bold">{MOCK_STATS.activeReferrers}</p>
                    <p className="text-xs text-gray-400">محيلين نشطين</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-5">
                    <span className="material-symbols-outlined text-yellow-400 text-2xl mb-2">pending</span>
                    <p className="text-2xl font-bold">{MOCK_STATS.pendingRewards}</p>
                    <p className="text-xs text-gray-400">مكافآت معلقة</p>
                </div>
                <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-5">
                    <span className="material-symbols-outlined text-green-400 text-2xl mb-2">redeem</span>
                    <p className="text-2xl font-bold">{MOCK_STATS.claimedRewards}</p>
                    <p className="text-xs text-gray-400">مكافآت مستلمة</p>
                </div>
            </div>

            {/* Referral Program Info */}
            <div className="bg-gradient-to-r from-blue-500/20 to-cyan-500/20 border border-blue-500/30 rounded-2xl p-6 mb-8">
                <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                    <span className="material-symbols-outlined">info</span>
                    برنامج الإحالة
                </h3>
                <div className="grid md:grid-cols-2 gap-6">
                    <div>
                        <h4 className="font-bold text-blue-400 mb-2">إحالة مطعم</h4>
                        <p className="text-gray-300">عند إحالة مطعم جديد وانضمامه للمنصة، يحصل المحيل على شهر مجاني من العمولات.</p>
                    </div>
                    <div>
                        <h4 className="font-bold text-blue-400 mb-2">إحالة عميل</h4>
                        <p className="text-gray-300">عند إحالة عميل جديد وإكماله لأول طلب، يحصل المحيل على خصم 500 دج.</p>
                    </div>
                </div>
            </div>

            {/* Referrals Table */}
            <div className="bg-[#1a1a2e] rounded-2xl border border-white/10 overflow-hidden">
                <div className="p-6 border-b border-white/10">
                    <h2 className="text-xl font-bold">سجل الإحالات</h2>
                </div>
                <table className="w-full">
                    <thead className="bg-white/5">
                        <tr className="text-gray-400 text-sm">
                            <th className="text-right px-6 py-4 font-medium">المُحيل</th>
                            <th className="text-right px-6 py-4 font-medium">المُحال</th>
                            <th className="text-right px-6 py-4 font-medium">النوع</th>
                            <th className="text-right px-6 py-4 font-medium">المكافأة</th>
                            <th className="text-right px-6 py-4 font-medium">التاريخ</th>
                            <th className="text-right px-6 py-4 font-medium">الحالة</th>
                            <th className="text-right px-6 py-4 font-medium">إجراء</th>
                        </tr>
                    </thead>
                    <tbody>
                        {MOCK_REFERRALS.map((ref) => (
                            <tr key={ref.id} className="border-t border-white/5 hover:bg-white/5">
                                <td className="px-6 py-4">
                                    <div>
                                        <p className="font-medium">{ref.referrer}</p>
                                        <p className="text-xs text-gray-400">{ref.referrerPhone}</p>
                                    </div>
                                </td>
                                <td className="px-6 py-4 font-medium">{ref.referred}</td>
                                <td className="px-6 py-4">
                                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${ref.referredType === 'vendor' ? 'bg-orange-500/20 text-orange-400' : 'bg-blue-500/20 text-blue-400'
                                        }`}>
                                        {ref.referredType === 'vendor' ? 'مطعم' : 'عميل'}
                                    </span>
                                </td>
                                <td className="px-6 py-4 text-primary font-medium">{ref.reward}</td>
                                <td className="px-6 py-4 text-gray-400">{ref.date}</td>
                                <td className="px-6 py-4">
                                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${ref.status === 'claimed' ? 'bg-green-500/20 text-green-400' : 'bg-yellow-500/20 text-yellow-400'
                                        }`}>
                                        {ref.status === 'claimed' ? 'تم الاستلام' : 'معلق'}
                                    </span>
                                </td>
                                <td className="px-6 py-4">
                                    {ref.status === 'pending' && (
                                        <button className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold">
                                            تأكيد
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
