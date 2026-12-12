import { useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { joinCourse } from '../api'
import SplitPage from '../app/SplitPage'
import { usePageTitle } from '../app/usePageTitle'
import Field from '../components/Field'
import FormAlert from '../components/FormAlert'
import DemoVideo from '../demo/DemoVideo'
import { field, focusField, normaliseCode } from './form'
import { problemText, statusOf } from './messages'

// Screen 1 (docs/mockups/01-start.png), second half: a student enters the join code from their
// instructor. A link can carry the code (/join?code=...), and sign-in keeps it.
export default function JoinPage() {
  usePageTitle('Join your course')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<string | undefined>()
  const [alert, setAlert] = useState<{ title: string; text?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const code = normaliseCode(field(new FormData(event.currentTarget), 'join_code'))
    const problem = !code
      ? 'Enter the join code.'
      : code.length < 4 || code.length > 16
        ? 'Enter the whole join code. It has 8 letters and numbers.'
        : undefined
    setError(problem)
    setAlert(null)
    if (problem) {
      focusField(formRef.current, 'join_code')
      return
    }

    setBusy(true)
    try {
      const course = await joinCourse(code)
      navigate('/courses', { replace: true, state: { joined: course.title } })
    } catch (failure) {
      setBusy(false)
      const status = statusOf(failure)
      if (status === 404) {
        setError('No course has this join code. Check it with your instructor.')
        focusField(formRef.current, 'join_code')
      } else if (status === 403) {
        setAlert({ title: 'Only students can join a course', text: 'You are signed in as an instructor.' })
      } else {
        setAlert({ title: status === 429 ? 'Too many tries' : 'Could not join the course', text: problemText(failure) })
      }
    }
  }

  return (
    <SplitPage aside={<DemoVideo />} asideLabel="What students do in CourseQuest">
      <h1>Join your course</h1>
      <p className="form-intro">Your instructor gives you a join code. It has 8 letters and numbers.</p>
      <form ref={formRef} className="form" noValidate onSubmit={submit}>
        {alert && <FormAlert title={alert.title}>{alert.text}</FormAlert>}
        <Field
          label="Join code"
          name="join_code"
          className="input-code"
          defaultValue={normaliseCode(params.get('code') ?? '')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          error={error}
        />
        <div className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Join course
          </button>
          <p className="form-busy" role="status">
            {busy ? 'Joining…' : ''}
          </p>
        </div>
      </form>
    </SplitPage>
  )
}
