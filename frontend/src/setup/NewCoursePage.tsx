import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { createCourse } from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { field, focusField } from '../auth/form'
import { problemText } from '../auth/messages'
import Field from '../components/Field'
import FormAlert from '../components/FormAlert'

const MAX_TITLE = 200

// Screen 7, first step: an instructor names a new course. The backend makes its join code, and
// the course's setup page (materials and skills) opens next.
export default function NewCoursePage() {
  usePageTitle('Create a course')
  const navigate = useNavigate()
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<string | undefined>()
  const [alert, setAlert] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const title = field(new FormData(event.currentTarget), 'title').trim()
    const problem = !title
      ? 'Enter the course title.'
      : title.length > MAX_TITLE
        ? `The title can be at most ${MAX_TITLE} characters.`
        : undefined
    setError(problem)
    setAlert(null)
    if (problem) {
      focusField(formRef.current, 'title')
      return
    }
    setBusy(true)
    try {
      const course = await createCourse(title)
      navigate(`/courses/${course.id}/setup`, { replace: true, state: { created: true } })
    } catch (failure) {
      setBusy(false)
      setAlert(problemText(failure))
    }
  }

  return (
    <div className="wrap app-page">
      <h1>Create a course</h1>
      <p className="form-intro">
        Students see the title when they join. Next you add your course materials and check the skills they teach.
      </p>
      <form ref={formRef} className="form" noValidate onSubmit={submit}>
        {alert && <FormAlert title="Could not create the course">{alert}</FormAlert>}
        <Field
          label="Course title"
          hint="For example, CS 639 Full-Stack Web Development"
          name="title"
          autoComplete="off"
          maxLength={MAX_TITLE + 20}
          error={error}
        />
        <div className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Create course
          </button>
          <Link className="text-link" to="/courses">
            Back to your courses
          </Link>
          <p className="form-busy" role="status">
            {busy ? 'Creating…' : ''}
          </p>
        </div>
      </form>
    </div>
  )
}
