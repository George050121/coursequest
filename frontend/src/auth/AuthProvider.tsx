import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, getMe, type User } from '../api'
import { AuthContext, type Auth, type AuthState } from './session'

// Asks the server who is signed in (GET /api/auth/me) when the app screens open. The session
// cookie is HttpOnly, so the browser cannot read it: the server is the only one who knows.
// The home page is outside this provider and never calls /me.
export default function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // Bumped when sign-in or sign-out sets the state, so a /me answer that arrives later cannot
  // undo it (for example a 401 from before the user signed in).
  const version = useRef(0)

  useEffect(() => {
    const started = version.current
    let cancelled = false
    getMe().then(
      (user) => {
        if (!cancelled && version.current === started) setState({ status: 'signedIn', user })
      },
      (error: unknown) => {
        if (cancelled || version.current !== started) return
        setState(error instanceof ApiError && error.status === 401 ? { status: 'signedOut' } : { status: 'error' })
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  const auth = useMemo<Auth>(
    () => ({
      state,
      retry: () => {
        setState({ status: 'loading' })
        setAttempt((n) => n + 1)
      },
      signedIn: (user: User) => {
        version.current++
        setState({ status: 'signedIn', user })
      },
      signedOut: () => {
        version.current++
        setState({ status: 'signedOut' })
      },
    }),
    [state],
  )

  return <AuthContext value={auth}>{children}</AuthContext>
}
