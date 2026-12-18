'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Bell, Search, Filter } from 'lucide-react'

interface HeaderProps {
    userName?: string
    profileImage?: string
}

export function Header({
    userName,
    profileImage = '/icons/icon-192x192.png'
}: HeaderProps) {
    return (
        <header className="flex items-center justify-between gap-2 px-6 py-4 sticky top-0 z-30 glass w-full">
            {/* Profile */}
            <Link
                href="/profile"
                aria-label={userName ? `حساب ${userName}` : 'الملف الشخصي'}
                className="flex min-w-0 items-center gap-2 transition-transform hover:scale-105 active:scale-95 group shrink-0"
            >
                <div className="h-11 w-11 rounded-[1.2rem] overflow-hidden relative border border-[var(--border)] shadow-sm group-hover:shadow-md transition-shadow">
                    <Image
                        src={profileImage}
                        alt={userName || 'Profile'}
                        fill
                        className="object-cover"
                    />
                </div>
                {userName && (
                    <span className="hidden sm:inline max-w-[90px] truncate text-xs font-bold text-[var(--text-primary)]">
                        {userName}
                    </span>
                )}
            </Link>

            {/* Brand */}
            <Link
                href="/"
                aria-label="JamEats — الصفحة الرئيسية"
                className="flex min-w-0 items-center gap-2"
            >
                <Image
                    src="/logo-mark.png"
                    alt=""
                    width={197}
                    height={240}
                    className="h-10 w-auto object-contain sm:h-11"
                />
                <span className="text-lg sm:text-xl font-bold font-drama italic tracking-tight text-[var(--text-primary)] whitespace-nowrap">JamEats</span>
            </Link>

            {/* Notifications */}
            <Link
                href="/orders"
                aria-label="الطلبات والإشعارات"
                className="relative shrink-0 h-11 w-11 rounded-[1.2rem] flex items-center justify-center bg-[var(--surface)] border border-[var(--border)] transition-all hover:bg-[var(--background)] hover:scale-105 hover:shadow-sm active:scale-95"
            >
                <Bell size={20} className="text-[var(--text-secondary)]" aria-hidden="true" />
                <span className="absolute top-2.5 end-2.5 h-2 w-2 bg-[var(--primary)] rounded-full border border-[var(--surface)]" aria-hidden="true" />
            </Link>
        </header>
    )
}

interface GreetingProps {
    userName?: string
}

export function Greeting({ userName = 'أحمد' }: GreetingProps) {
    // Neutral initial greeting keeps SSR and the first client render identical;
    // the time-of-day greeting is applied after mount on the client only.
    const [greeting, setGreeting] = useState('أهلاً')

    useEffect(() => {
        const timer = window.setTimeout(() => {
            const hour = new Date().getHours()
            if (hour < 12) setGreeting('صباح الخير')
            else if (hour < 18) setGreeting('مساء الخير')
            else setGreeting('مساء النور')
        }, 0)
        return () => clearTimeout(timer)
    }, [])

    return (
        <section className="px-6 pt-6 pb-2 relative z-10">
            <h1 className="text-3xl font-bold text-[var(--text-primary)] font-drama tracking-tight">
                {greeting}، <br />
                <span className="text-[var(--primary)] italic">{userName}</span>
            </h1>
            <p className="text-[var(--text-muted)] text-sm mt-2 font-medium">ماذا يقدم لنا الطهاة اليوم؟</p>
        </section>
    )
}

export function SearchBar() {
    return (
        <section className="px-6 py-4 relative z-10 w-full">
            <Link href="/search" className="block w-full group">
                <div className="flex items-center gap-3 px-5 py-4 bg-[var(--surface)] rounded-[1.5rem] border border-[var(--border)] shadow-[var(--shadow-sm)] transition-all duration-300 group-hover:shadow-[var(--shadow-md)] group-hover:scale-[1.01] group-hover:border-[var(--border-light)]">
                    <Search size={22} className="shrink-0 text-[var(--text-muted)] group-hover:text-[var(--primary)] transition-colors" aria-hidden="true" />
                    <span className="text-[var(--text-muted)] text-sm font-medium flex-1 min-w-0 truncate">ابحث عن مطعم النخبة أو طبقك المفضل...</span>
                    <div className="shrink-0 w-8 h-8 rounded-xl bg-[var(--background)] flex items-center justify-center border border-[var(--border-light)] group-hover:bg-[var(--primary-soft)] transition-colors">
                        <Filter size={16} className="text-[var(--text-secondary)] group-hover:text-[var(--primary)]" aria-hidden="true" />
                    </div>
                </div>
            </Link>
        </section>
    )
}

const DEFAULT_CATEGORIES = ['الكل', 'برغر', 'بيتزا', 'شاورما', 'آسيوي', 'حلويات']

export interface CategoryFiltersProps {
    categories?: string[]
    selectedCategory?: string
    onSelectCategory?: (category: string) => void
}

export function CategoryFilters({
    categories = DEFAULT_CATEGORIES,
    selectedCategory,
    onSelectCategory,
}: CategoryFiltersProps = {}) {
    const [localSelected, setLocalSelected] = useState(categories[0] ?? 'الكل')
    const isControlled = selectedCategory !== undefined
    const activeCategory = isControlled ? selectedCategory : localSelected

    return (
        <section className="px-6 py-2 relative z-10">
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-2 pt-1 -mx-6 px-6">
                {categories.map((category) => {
                    const isActive = category === activeCategory
                    return (
                        <button
                            key={category}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                                if (!isControlled) setLocalSelected(category)
                                onSelectCategory?.(category)
                            }}
                            className={`px-5 py-2.5 rounded-full shrink-0 text-sm font-bold transition-all duration-300 hover:scale-105 active:scale-95 shadow-sm ${isActive
                                ? 'bg-[var(--text-primary)] text-[var(--background)]'
                                : 'bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:border-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                }`}
                        >
                            {category}
                        </button>
                    )
                })}
            </div>
        </section>
    )
}
