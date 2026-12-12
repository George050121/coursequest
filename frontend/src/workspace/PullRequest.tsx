import { useEffect, useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, submitAttempt, type Attempt } from '../api'
import { modelDidNotAnswer } from '../modelFailure'
import { problemText } from '../auth/messages'
import Field from '../components/Field'
import FormAlert from '../components/FormAlert'
import Waiting from '../components/Waiting'
import { ai } from '../home/content'

// Open a pull request (M1, M2): the title and description, then Rosa's review
// (POST /api/attempts/{id}/submit). Every change is saved first. The text is kept in the tab's
// session storage until a send succeeds, so a reload does not lose it. On success, and when Rosa
// did not answer (503, nginx's 504 or our deadline), the student goes to the review screen, which
// says what happened.

const MAX_TITLE = 120
const MAX_DESCRIPTION = 10_000

type Draft = { title: string; description: string }
type Problems = Partial<Record<keyof Draft, string>>

const storageKey = (attemptId: number) => `coursequest.pr.${attemptId}`

function loadDraft(attempt: Attempt): Draft {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(attempt.id)) ?? 'null')
    if (saved && typeof saved.title === 'string' && typeof saved.description === 'string') return saved
  } catch {
    // A broken draft starts again from the attempt.
  }
  return { title: attempt.pr_title ?? '', description: attempt.pr_description ?? '' }
}

function check({ title, description }: Draft): Problems {
  const problems: Problems = {}
  if (!title.trim()) problems.title = 'Give the pull request a title.'
  else if (title.trim().length > MAX_TITLE) problems.title = `The title can be at most ${MAX_TITLE} characters.`
  if (description.length > MAX_DESCRIPTION) problems.description = 'The description can be at most 10,000 characters.'
  return problems
}

type Props = {
  attempt: Attempt
  /** Saves every change first; false if something could not be saved. */
  beforeSubmit: () => Promise<boolean>
}

export default function PullRequest({ attempt, beforeSubmit }: Props) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<Draft>(() => loadDraft(attempt))
  const [problems, setProblems] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const descriptionId = useId()

  useEffect(() => {
    sessionStorage.setItem(storageKey(attempt.id), JSON.stringify(draft))
  }, [attempt.id, draft])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const found = check(draft)
    setProblems(found)
    if (Object.keys(found).length > 0) {
      event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    setFailure(null)
    setBusy(true)
    try {
      if (!(await beforeSubmit())) {
        setFailure('Some changes could not be saved, so the pull request was not sent. See the message above.')
        return
      }
      await submitAttempt(attempt.id, { pr_title: draft.title.trim(), pr_description: draft.description })
      sessionStorage.removeItem(storageKey(attempt.id))
      navigate(`/attempts/${attempt.id}`)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1
      if (modelDidNotAnswer(error)) {
        // The server saves the pull request before the tests and Rosa, so it is usually saved: the
        // review screen shows the review if it came after all, or offers to ask Rosa again. If the
        // request never arrived, that screen says so, and this draft, which stays, brings back the
        // text the student typed when the mission opens again.
        navigate(`/attempts/${attempt.id}`)
        return
      }
      const own = error instanceof ApiError && [409, 422].includes(status) ? error.detail : ''
      setFailure(own || problemText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="ws-pr" aria-labelledby="pr-title">
      <h2 className="ws-heading" id="pr-title">
        Open a pull request
      </h2>
      <p className="ws-note">
        {ai('Rosa')} reviews the description along with the code, against the rubric on the left. Once you send it,
        this text and the files of this attempt are fixed; if changes are requested, you can start again from them.
      </p>
      <form className="form ws-pr-form" onSubmit={submit} noValidate>
        {failure && <FormAlert title="The pull request was not sent">{failure}</FormAlert>}
        <Field
          label="Title"
          value={draft.title}
          maxLength={MAX_TITLE + 20}
          error={problems.title}
          onChange={(event) => setDraft((d) => ({ ...d, title: event.target.value }))}
          onKeyDown={(event) => {
            // Enter in a text field submits its form, which would send a half-written pull request
            // to Rosa. Here it moves on to the description instead. An Enter that ends an IME
            // composition is left alone (Safari reports it as keyCode 229).
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            document.getElementById(descriptionId)?.focus()
          }}
        />
        <div className="field">
          <label className="field-label" htmlFor={descriptionId}>
            Description
          </label>
          <p className="field-hint" id={`${descriptionId}-hint`}>
            Write it for the next person: what changed, why, how you tested it, and what else you considered.
          </p>
          {problems.description && (
            <p className="field-error" id={`${descriptionId}-error`}>
              <span className="visually-hidden">Error:</span> {problems.description}
            </p>
          )}
          <textarea
            id={descriptionId}
            className="input ws-pr-description"
            rows={10}
            value={draft.description}
            aria-invalid={problems.description ? true : undefined}
            aria-describedby={`${descriptionId}-hint${problems.description ? ` ${descriptionId}-error` : ''}`}
            onChange={(event) => setDraft((d) => ({ ...d, description: event.target.value }))}
          />
        </div>
        <p className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Request a review from Rosa
          </button>
        </p>
        <p className="form-busy" role="status">
          {busy && <Waiting>Running the hidden tests and waiting for Rosa. This can take a minute…</Waiting>}
        </p>
      </form>
    </article>
  )
}
