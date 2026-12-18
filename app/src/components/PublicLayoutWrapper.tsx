'use client'

import { usePathname } from 'next/navigation'
import { SmartCartBubble } from '@/components/SmartCartBubble'
import { BottomNav } from '@/components/BottomNav'

export function PublicLayoutWrapper({ children }: { children: React.ReactNode }) {
    const pathname = usePathname()

    if (pathname === '/login') {
        return (
            <div className="relative min-h-screen w-full bg-[var(--background)]">
                {children}
            </div>
        )
    }

    return (
        <div className="relative min-h-screen w-full bg-[var(--background)] pb-[calc(9.5rem_+_env(safe-area-inset-bottom))]">
            {children}
            <SmartCartBubble />
            <BottomNav />
        </div>
    )
}
