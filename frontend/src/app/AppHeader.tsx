import { startTransition, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { signOut } from '../api'
import { problemText } from '../auth/messages'
import { useMe } from '../auth/session'
import Logo from '../components/Logo'

// The header of every app screen: the wordmark (to the home page) and, when signed in, the
// user's name, their courses and Sign out.
export default function AppHeader() {
  const { state, signedOut } = useMe()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function leave() {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await signOut()
      // One update: otherwise the page's RequireAuth sees "signed out" first and sends the user
      // to sign in without the "You have signed out" message.
      startTransition(() => {
        signedOut()
        navigate('/signin', { replace: true, state: { signedOut: true } })
      })
    } catch (error) {
      // The cookie is still there, so the user is still signed in: say so instead of pretending.
      setProblem(`Could not sign out. ${problemText(error)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <header className="app-header">
      <div className="wrap app-header-inner">
        <Link className="brand" to="/">
          <Logo />
        </Link>
        {state.status === 'signedIn' && (
          <nav className="account" aria-label="Account">
            <p className="account-name">
              <span className="visually-hidden">Signed in as </span>
              {state.user.display_name}
            </p>
            <Link className="account-link" to="/courses">
              Your courses
            </Link>
            <button type="button" className="account-link account-button" aria-disabled={busy} onClick={leave}>
              Sign out
            </button>
          </nav>
        )}
      </div>
      {problem && (
        <div className="wrap">
          <p className="account-problem" role="alert">
            {problem}
          </p>
        </div>
      )}
    </header>
  )
}
