'use client'

import { useEffect, useRef } from 'react'
import { useThemeStore } from '@/lib/stores'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const theme = useThemeStore((state) => state.theme)
    const language = useThemeStore((state) => state.language)
    const swRegisteredRef = useRef(false)

    useEffect(() => {
        const root = document.documentElement
        root.classList.toggle('dark', theme === 'dark')
        root.style.colorScheme = theme
        const lang = language || 'ar'
        root.lang = lang
        root.dir = lang === 'ar' ? 'rtl' : 'ltr'
    }, [theme, language])

    useEffect(() => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
        if (swRegisteredRef.current) return
        swRegisteredRef.current = true
        navigator.serviceWorker.register('/sw.js').catch(() => {})
    }, [])

    return <>{children}</>
}
