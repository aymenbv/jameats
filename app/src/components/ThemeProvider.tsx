'use client'

import { useEffect } from 'react'
import { useThemeStore } from '@/lib/stores'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const { theme, language } = useThemeStore()

    useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
        document.documentElement.lang = language
    }, [theme, language])

    return <>{children}</>
}
