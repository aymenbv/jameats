import { useState, useEffect } from 'react'

/**
 * useDebounce - Custom hook that delays updating a value until the user
 * stops changing it for the specified delay (in milliseconds).
 * Prevents excessive API calls during rapid typing.
 */
export function useDebounce<T>(value: T, delay: number = 300): T {
    const [debouncedValue, setDebouncedValue] = useState<T>(value)

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedValue(value)
        }, delay)

        return () => clearTimeout(timer)
    }, [value, delay])

    return debouncedValue
}
