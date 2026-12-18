'use client'

import { useEffect, useRef } from 'react'
import { useThemeStore } from '@/lib/stores'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const { theme, language } = useThemeStore()
    const swRegisteredRef = useRef(false)

    useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
        document.documentElement.lang = language
    }, [theme, language])

    useEffect(() => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
        if (swRegisteredRef.current) return
        swRegisteredRef.current = true
        navigator.serviceWorker.register('/sw.js').catch(() => {})
    }, [])

    return <>{children}</>
}
