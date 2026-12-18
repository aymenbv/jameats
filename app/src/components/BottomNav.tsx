'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Search, ShoppingBag, ReceiptText, User } from 'lucide-react'

const navItems = [
    { icon: Home, label: 'الرئيسية', href: '/' },
    { icon: Search, label: 'بحث', href: '/search' },
    { icon: ShoppingBag, label: 'السلة', href: '/cart' },
    { icon: ReceiptText, label: 'طلباتي', href: '/orders' },
    { icon: User, label: 'حسابي', href: '/profile' },
]

export function BottomNav() {
    const pathname = usePathname()

    return (
        <div className="fixed bottom-0 inset-x-0 w-full z-50 safe-bottom px-6 pointer-events-none">
            <nav
                aria-label="التنقل الرئيسي"
                className="pill-nav flex items-center justify-around py-2.5 px-2.5 max-w-sm mx-auto pointer-events-auto shadow-[var(--shadow-lg)]"
            >
                {navItems.map((item) => {
                    const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href))
                    const Icon = item.icon
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            aria-label={item.label}
                            title={item.label}
                            aria-current={isActive ? 'page' : undefined}
                            data-testid={`nav-${item.href.replace('/', '') || 'home'}`}
                            className={`pill-nav-link relative flex h-11 w-11 items-center justify-center rounded-[1.2rem] transition-all duration-200 ease-out active:scale-95 ${isActive ? 'text-[var(--primary)]' : 'text-[var(--text-muted)] hover:bg-[var(--border-light)] hover:text-[var(--text-primary)]'}`}
                        >
                            <Icon
                                size={24}
                                aria-hidden="true"
                                focusable="false"
                                className="transition-colors duration-200"
                                strokeWidth={isActive ? 2.5 : 2}
                            />
                            <span
                                aria-hidden="true"
                                className={`absolute bottom-1 inset-x-0 mx-auto h-1.5 w-1.5 rounded-full bg-[var(--primary)] transition-all duration-200 ease-out ${isActive ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}`}
                            />
                        </Link>
                    )
                })}
            </nav>
        </div>
    )
}
