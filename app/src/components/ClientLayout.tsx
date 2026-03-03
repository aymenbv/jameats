'use client'

import { useEffect } from 'react'
import { useThemeStore } from '@/lib/stores'
import { SmartCartBubble } from '@/components/SmartCartBubble'

export function ClientLayout({ children }: { children: React.ReactNode }) {
    const { theme, language } = useThemeStore()

    // Initialize theme and language from persisted store on mount
    useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
        document.documentElement.lang = language
    }, [theme, language])

    return (
        <>
            {children}
            <SmartCartBubble />
        </>
    )
}
