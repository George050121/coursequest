import { useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { signIn } from '../api'
import SplitPage from '../app/SplitPage'
import { usePageTitle } from '../app/usePageTitle'
import Field from '../components/Field'
import FormAlert from '../components/FormAlert'
import PasswordField from '../components/PasswordField'
import Status from '../components/Status'
import DemoVideo from '../demo/DemoVideo'
import { checks, emailFormat, field, firstError, focusField } from './form'
import { problemText, statusOf } from './messages'
import { safeNext, withNext } from './next'
import { useMe } from './session'

type Errors = Partial<Record<'email' | 'password', string>>
const order = ['email', 'password'] as const

export default function SignInPage() {
  usePageTitle('Sign in')
  const { state, signedIn } = useMe()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const formRef = useRef<HTMLFormElement>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [alert, setAlert] = useState<{ title: string; text?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const signedOut = (location.state as { signedOut?: boolean } | null)?.signedOut === true

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const email = field(form, 'email').trim()
    const password = field(form, 'password')
    const found: Errors = {
      email: checks.email(email),
      password: password ? undefined : 'Enter your password.',
    }
    setErrors(found)
    setAlert(null)
    const first = firstError(found, order)
    if (first) {
      focusField(formRef.current, first)
      return
    }

    setBusy(true)
    try {
      const user = await signIn({ email, password })
      signedIn(user)
      navigate(next ?? '/courses', { replace: true })
    } catch (error) {
      setBusy(false)
      const status = statusOf(error)
      if (status === 401) setAlert({ title: 'Wrong email or password', text: 'Check both and try again.' })
      else if (status === 422) setErrors({ email: emailFormat })
      else setAlert({ title: status === 429 ? 'Too many tries' : 'Could not sign in', text: problemText(error) })
    }
  }

  // Already signed in (for example from the home page's Sign in link): nothing to do here.
  if (state.status === 'signedIn' && !busy) return <Navigate to={next ?? '/courses'} replace />

  return (
    <SplitPage standalone aside={<DemoVideo />} asideLabel="What students do in CourseQuest">
      <h1>Sign in</h1>
      <p className="form-switch">
        New to CourseQuest? <Link to={withNext('/signup', next)}>Create an account</Link>
      </p>
      {signedOut && (
        <p className="form-message" role="status">
          <Status kind="ok">You have signed out.</Status>
        </p>
      )}
      <form ref={formRef} className="form" noValidate onSubmit={submit}>
        {alert && <FormAlert title={alert.title}>{alert.text}</FormAlert>}
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          error={errors.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          maxLength={128}
          error={errors.password}
        />
        <div className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Sign in
          </button>
          <p className="form-busy" role="status">
            {busy ? 'Signing in…' : ''}
          </p>
        </div>
      </form>
    </SplitPage>
  )
}
