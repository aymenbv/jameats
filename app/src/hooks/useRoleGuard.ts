'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchMe, getStoredToken, setStoredToken } from '@/lib/api/client'
import { useUserStore } from '@/lib/stores'
import type { UserRole } from '@/lib/types'

interface UseRoleGuardOptions {
    allowedRoles: readonly UserRole[]
    loginRedirect: string
    logoutRedirect?: string
    redirectOnForbidden?: boolean
}

function isUnauthorizedError(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        (error.status === 401 || error.code === 'UNAUTHORIZED')
    )
}

/** Verifies session token and enforces role access for protected portal layouts. */
export function useRoleGuard({
    allowedRoles,
    loginRedirect,
    logoutRedirect = '/login',
    redirectOnForbidden = false,
}: UseRoleGuardOptions) {
    const router = useRouter()
    const user = useUserStore((state) => state.user)
    const setUser = useUserStore((state) => state.setUser)
    const logout = useUserStore((state) => state.logout)
    const [checking, setChecking] = useState(true)
    const [authorized, setAuthorized] = useState(false)
    const [forbidden, setForbidden] = useState(false)
    const rolesKey = allowedRoles.join(',')

    useEffect(() => {
        let cancelled = false
        const accepted = rolesKey.split(',') as UserRole[]

        const clearSessionAndRedirect = () => {
            setStoredToken(null)
            logout()
            setAuthorized(false)
            setForbidden(false)
            setChecking(false)
            router.replace(loginRedirect)
        }

        const verify = async () => {
            if (!getStoredToken()) {
                if (cancelled) return
                clearSessionAndRedirect()
                return
            }
            try {
                const { user: me } = await fetchMe()
                if (cancelled) return
                if (!accepted.includes(me.role)) {
                    setAuthorized(false)
                    setForbidden(true)
                    setChecking(false)
                    if (redirectOnForbidden) {
                        router.replace(loginRedirect)
                    }
                    return
                }
                setUser(me)
                setAuthorized(true)
                setForbidden(false)
                setChecking(false)
            } catch (error) {
                if (cancelled) return
                if (isUnauthorizedError(error)) {
                    clearSessionAndRedirect()
                    return
                }
                setAuthorized(false)
                setForbidden(false)
                setChecking(false)
                router.replace(loginRedirect)
            }
        }

        void verify()
        return () => {
            cancelled = true
        }
    }, [loginRedirect, logout, redirectOnForbidden, rolesKey, router, setUser])

    const handleLogout = useCallback(() => {
        logout()
        setStoredToken(null)
        router.replace(logoutRedirect)
    }, [logout, logoutRedirect, router])

    return { checking, authorized, forbidden, user, handleLogout }
}
