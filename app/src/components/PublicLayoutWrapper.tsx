'use client'

import { SmartCartBubble } from '@/components/SmartCartBubble'
import { BottomNav } from '@/components/BottomNav'

export function PublicLayoutWrapper({ children }: { children: React.ReactNode }) {
    return (
        <div className="relative min-h-screen w-full max-w-md mx-auto shadow-xl bg-background pb-28">
            {children}
            <SmartCartBubble />
            <BottomNav />
        </div>
    )
}
