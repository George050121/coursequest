import { createContext, use } from 'react'
import type { User } from '../api'

// Who is signed in, as AuthProvider knows it. "loading" until GET /api/auth/me answers; "error"
// when it could not answer (the server is down), which is not the same as being signed out.
export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; user: User }
  | { status: 'error' }

export type Auth = {
  state: AuthState
  /** Asks GET /api/auth/me again, after an error. */
  retry: () => void
  /** After sign-up or sign-in: the server set the cookie and returned the user. */
  signedIn: (user: User) => void
  /** After sign-out. */
  signedOut: () => void
}

export const AuthContext = createContext<Auth | null>(null)

/** The signed-in user and the auth actions. Only screens inside AuthProvider use it. */
export function useMe(): Auth {
  const auth = use(AuthContext)
  if (!auth) throw new Error('useMe() needs an AuthProvider above it')
  return auth
}
