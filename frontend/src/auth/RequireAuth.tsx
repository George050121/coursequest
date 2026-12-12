import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import type { Role } from '../api'
import Status from '../components/Status'
import { problems } from './messages'
import { useMe } from './session'

// Shows its page only to a signed-in user, and only to `role` if one is given. A signed-out
// user goes to sign-in, which comes back here afterwards (?next=). A user with the other role
// goes to their course list. The server checks every request anyway: this only spares people a
// page they cannot use.
export default function RequireAuth({ role, children }: { role?: Role; children: ReactNode }) {
  const { state, retry } = useMe()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Checking that you are signed in…</Status>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="wrap app-page">
        <div className="form-alert" role="alert">
          <p>
            <Status kind="bad">Not responding</Status>
          </p>
          <p>{problems.noAnswer}</p>
        </div>
        <p className="form-actions">
          <button type="button" className="button button-outline" onClick={retry}>
            Try again
          </button>
        </p>
      </div>
    )
  }
  if (state.status === 'signedOut') {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/signin?next=${encodeURIComponent(next)}`} replace />
  }
  if (role && state.user.role !== role) return <Navigate to="/courses" replace />
  return children
}
