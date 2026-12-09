// Dispose a memoized GPU resource when it is REPLACED or unmounted — not on
// every effect cleanup. React StrictMode (and Suspense reveals under it)
// re-run effects on the same, still-mounted value; a plain cleanup would
// dispose a live object and leave a black canvas or a corrupt layout.
import { useEffect, useRef } from 'react'

export function useDisposeWhenReplaced<T>(value: T, dispose: (value: T) => void): void {
  const live = useRef<T | null>(null)
  useEffect(() => {
    live.current = value
    return () => {
      live.current = null
      // A re-run on the same value sets it live again before this fires.
      queueMicrotask(() => {
        if (live.current !== value) dispose(value)
      })
    }
  }, [value, dispose])
}
