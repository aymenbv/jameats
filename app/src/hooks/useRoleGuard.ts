'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { fetchMe, getStoredToken, setStoredToken } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { UserRole } from '@/lib/types'

interface UseRoleGuardOptions {
    allowedRoles: readonly UserRole[]
    loginRedirect: string
    logoutRedirect?: string
}

/** Verifies session token and enforces role access for protected portal layouts. */
export function useRoleGuard({
    allowedRoles,
    loginRedirect,
    logoutRedirect = '/login',
}: UseRoleGuardOptions) {
    const router = useRouter()
    const user = useUserStore((state) => state.user)
    const setUser = useUserStore((state) => state.setUser)
    const logout = useUserStore((state) => state.logout)
    const [checking, setChecking] = useState(true)
    const [authorized, setAuthorized] = useState(false)
    const rolesKey = allowedRoles.join(',')

    useEffect(() => {
        let cancelled = false
        const accepted = rolesKey.split(',') as UserRole[]

        const verify = async () => {
            if (!getStoredToken()) {
                if (cancelled) return
                setAuthorized(false)
                setChecking(false)
                router.replace(loginRedirect)
                return
            }
            try {
                const { user: me } = await fetchMe()
                if (cancelled) return
                if (!accepted.includes(me.role)) {
                    setAuthorized(false)
                    setChecking(false)
                    router.replace(loginRedirect)
                    return
                }
                setUser(me)
                setAuthorized(true)
                setChecking(false)
            } catch {
                if (cancelled) return
                logout()
                setStoredToken(null)
                setAuthorized(false)
                setChecking(false)
                router.replace(loginRedirect)
            }
        }

        void verify()
        return () => {
            cancelled = true
        }
    }, [loginRedirect, logout, rolesKey, router, setUser])

    const handleLogout = useCallback(() => {
        logout()
        setStoredToken(null)
        router.replace(logoutRedirect)
    }, [logout, logoutRedirect, router])

    return { checking, authorized, user, handleLogout }
}
