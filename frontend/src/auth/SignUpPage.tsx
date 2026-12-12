import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { signUp, type Role } from '../api'
import SplitPage from '../app/SplitPage'
import { usePageTitle } from '../app/usePageTitle'
import Field from '../components/Field'
import FormAlert from '../components/FormAlert'
import PasswordField from '../components/PasswordField'
import DemoVideo from '../demo/DemoVideo'
import { InstructorExhibit } from './exhibits'
import { checks, emailFormat, field, firstError, focusField } from './form'
import { problemText, statusOf } from './messages'
import { safeNext, withNext } from './next'
import { useMe } from './session'

type Errors = Partial<Record<'display_name' | 'email' | 'password' | 'invite_code', ReactNode>>
const order = ['display_name', 'email', 'password', 'invite_code'] as const

const roles = [
  { value: 'student', label: 'Student', hint: 'Join with a code from your instructor.' },
  { value: 'instructor', label: 'Instructor', hint: 'Needs the instructor invite code.' },
] as const satisfies ReadonlyArray<{ value: Role; label: string; hint: string }>

// Screen 1 (docs/mockups/01-start.png), first half: a student or an instructor makes an account.
// A student then joins a course with a code (JoinPage); an instructor needs the invite code from
// the server's .env (INSTRUCTOR_INVITE_CODE), so nobody can make themselves an instructor.
export default function SignUpPage() {
  usePageTitle('Create an account')
  const { state, signedIn } = useMe()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const formRef = useRef<HTMLFormElement>(null)
  const [role, setRole] = useState<Role>(params.get('role') === 'instructor' ? 'instructor' : 'student')
  const [errors, setErrors] = useState<Errors>({})
  const [alert, setAlert] = useState<{ title: string; text?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const tileId = useId()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const body = {
      role,
      display_name: field(form, 'display_name').trim(),
      email: field(form, 'email').trim(),
      password: field(form, 'password'),
      invite_code: role === 'instructor' ? field(form, 'invite_code').trim() : undefined,
    }
    const found: Errors = {
      display_name: body.display_name ? undefined : 'Enter your name.',
      email: checks.email(body.email),
      password: checks.newPassword(body.password),
      invite_code: role === 'instructor' && !body.invite_code ? 'Enter the instructor invite code.' : undefined,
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
      const user = await signUp(body)
      signedIn(user)
      // A new student has no course yet, so the next step is the join code.
      navigate(next ?? (user.role === 'student' ? '/join' : '/courses'), { replace: true })
    } catch (error) {
      setBusy(false)
      const status = statusOf(error)
      if (status === 409) {
        setErrors({
          email: (
            <>
              An account with this email address already exists.{' '}
              <Link to={withNext('/signin', next)}>Sign in instead</Link>
            </>
          ),
        })
        focusField(formRef.current, 'email')
      } else if (status === 403 && role === 'instructor') {
        setErrors({ invite_code: 'This invite code is not right. Check it and try again.' })
        focusField(formRef.current, 'invite_code')
      } else if (status === 422) {
        setErrors({ email: emailFormat })
        focusField(formRef.current, 'email')
      } else {
        setAlert({
          title: status === 429 ? 'Too many tries' : 'Could not create your account',
          text: problemText(error),
        })
      }
    }
  }

  // Already signed in (for example from the home page's Sign in link): nothing to do here.
  if (state.status === 'signedIn' && !busy) return <Navigate to={next ?? '/courses'} replace />

  return (
    <SplitPage
      standalone
      aside={role === 'student' ? <DemoVideo /> : <InstructorExhibit />}
      asideLabel={role === 'student' ? 'What students do in CourseQuest' : 'What instructors do in CourseQuest'}
    >
      <h1>Create an account</h1>
      <p className="form-switch">
        Already have an account? <Link to={withNext('/signin', next)}>Sign in</Link>
      </p>
      <form ref={formRef} className="form" noValidate onSubmit={submit}>
        {alert && <FormAlert title={alert.title}>{alert.text}</FormAlert>}
        <fieldset className="field">
          <legend className="field-label">Sign up as</legend>
          <div className="tiles">
            {roles.map((choice) => (
              <div key={choice.value} className="tile">
                <input
                  type="radio"
                  id={`${tileId}-${choice.value}`}
                  name="role"
                  value={choice.value}
                  checked={role === choice.value}
                  aria-describedby={`${tileId}-${choice.value}-hint`}
                  onChange={() => {
                    setRole(choice.value)
                    setErrors((current) => ({ ...current, invite_code: undefined }))
                  }}
                />
                <label htmlFor={`${tileId}-${choice.value}`}>{choice.label}</label>
                <p className="tile-hint" id={`${tileId}-${choice.value}-hint`}>
                  {choice.hint}
                </p>
              </div>
            ))}
          </div>
        </fieldset>
        <Field
          label="Your name"
          name="display_name"
          autoComplete="name"
          maxLength={100}
          hint={role === 'student' ? 'Your instructor sees this name.' : 'Your students see this name.'}
          error={errors.display_name}
        />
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
          autoComplete="new-password"
          maxLength={128}
          hint="At least 8 characters."
          error={errors.password}
        />
        {role === 'instructor' && (
          <Field
            label="Instructor invite code"
            name="invite_code"
            autoComplete="off"
            spellCheck={false}
            error={errors.invite_code}
          />
        )}
        <div className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Create account
          </button>
          <p className="form-busy" role="status">
            {busy ? 'Creating your account…' : ''}
          </p>
        </div>
      </form>
      <p className="form-note">CourseQuest is a class project. Sign up with a made-up name and a test email address.</p>
    </SplitPage>
  )
}
