'use client'

import Link from 'next/link'
import { useState } from 'react'

const MOCK_VENDORS = [
    { id: '1', name: 'شاورما ريم', phone: '0555123456', wilaya: 'الجزائر', status: 'active', orders: 234, revenue: 245000, commission: 5, isPro: false, createdAt: '2024-01-15' },
    { id: '2', name: 'ساكورا سوشي', phone: '0666789012', wilaya: 'وهران', status: 'active', orders: 156, revenue: 189000, commission: 0, isPro: true, createdAt: '2024-01-20' },
    { id: '3', name: 'بيتزا هت', phone: '0777456789', wilaya: 'قسنطينة', status: 'pending', orders: 0, revenue: 0, commission: 5, isPro: false, createdAt: '2024-02-05' },
    { id: '4', name: 'برغر كينغ', phone: '0888321654', wilaya: 'الجزائر', status: 'suspended', orders: 89, revenue: 98000, commission: 7, isPro: false, createdAt: '2024-01-10' },
]

export default function VendorsManagementPage() {
    const [filter, setFilter] = useState<'all' | 'active' | 'pending' | 'suspended'>('all')
    const [selectedVendor, setSelectedVendor] = useState<string | null>(null)

    const filteredVendors = filter === 'all'
        ? MOCK_VENDORS
        : MOCK_VENDORS.filter(v => v.status === filter)

    return (
        <div className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] p-8">
            {/* Header */}
            <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-4">
                    <Link href="/admin" className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                        <span className="material-symbols-outlined">arrow_forward</span>
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold">إدارة المطاعم</h1>
                        <p className="text-[var(--text-secondary)]">{MOCK_VENDORS.length} مطعم مسجل</p>
                    </div>
                </div>
                <button className="bg-primary hover:bg-orange-600 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2">
                    <span className="material-symbols-outlined">add</span>
                    إضافة مطعم
                </button>
            </div>

            {/* Filters */}
            <div className="flex gap-3 mb-6">
                {[
                    { key: 'all', label: 'الكل', count: MOCK_VENDORS.length },
                    { key: 'active', label: 'نشط', count: MOCK_VENDORS.filter(v => v.status === 'active').length },
                    { key: 'pending', label: 'معلق', count: MOCK_VENDORS.filter(v => v.status === 'pending').length },
                    { key: 'suspended', label: 'موقوف', count: MOCK_VENDORS.filter(v => v.status === 'suspended').length },
                ].map((f) => (
                    <button
                        key={f.key}
                        onClick={() => setFilter(f.key as typeof filter)}
                        className={`px-4 py-2 rounded-xl font-medium transition-colors ${filter === f.key
                            ? 'bg-[var(--primary)] text-white'
                            : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]'
                            }`}
                    >
                        {f.label} ({f.count})
                    </button>
                ))}
            </div>

            {/* Vendors Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredVendors.map((vendor) => (
                    <div key={vendor.id} className="card p-6">
                        <div className="flex items-start justify-between mb-4">
                            <div>
                                <h3 className="font-bold text-lg flex items-center gap-2">
                                    {vendor.name}
                                    {vendor.isPro && (
                                        <span className="px-2 py-0.5 bg-purple-500/20 text-purple-400 rounded text-xs">PRO</span>
                                    )}
                                </h3>
                                <p className="text-sm text-[var(--text-secondary)]">{vendor.wilaya}</p>
                            </div>
                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${vendor.status === 'active' ? 'bg-[var(--success-soft)] text-[var(--success)]' :
                                vendor.status === 'pending' ? 'bg-[var(--warning-soft)] text-[var(--warning)]' :
                                    'bg-[var(--error-soft)] text-[var(--error)]'
                                }`}>
                                {vendor.status === 'active' ? 'نشط' : vendor.status === 'pending' ? 'معلق' : 'موقوف'}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-4 mb-4 py-4 border-y border-white/10">
                            <div>
                                <p className="text-2xl font-bold">{vendor.orders}</p>
                                <p className="text-xs text-gray-400">طلب</p>
                            </div>
                            <div>
                                <p className="text-2xl font-bold">{(vendor.revenue / 1000).toFixed(0)}K</p>
                                <p className="text-xs text-gray-400">إيرادات (دج)</p>
                            </div>
                        </div>

                        <div className="flex items-center justify-between text-sm mb-4">
                            <span className="text-gray-400">نسبة العمولة</span>
                            <span className={`font-bold ${vendor.commission === 0 ? 'text-green-400' : 'text-primary'}`}>
                                {vendor.commission}%
                            </span>
                        </div>

                        <div className="flex gap-2">
                            {vendor.status === 'pending' && (
                                <button className="flex-1 bg-green-500 hover:bg-green-600 text-white py-2 rounded-xl font-bold">
                                    قبول
                                </button>
                            )}
                            {vendor.status === 'suspended' && (
                                <button className="flex-1 bg-green-500 hover:bg-green-600 text-white py-2 rounded-xl font-bold">
                                    تفعيل
                                </button>
                            )}
                            {vendor.status === 'active' && (
                                <button className="flex-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 py-2 rounded-xl font-bold">
                                    إيقاف
                                </button>
                            )}
                            <button className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                                <span className="material-symbols-outlined">edit</span>
                            </button>
                            <button className="p-2 bg-white/10 rounded-xl hover:bg-white/20">
                                <span className="material-symbols-outlined">visibility</span>
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}
