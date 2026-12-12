import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import {
  ApiError,
  getAttempt,
  listCourseAttempts,
  listMissions,
  overrideScore,
  resolveFlag,
  scoreByHand,
  type Attempt,
  type InstructorAttempt,
  type Mission,
  type Review,
  type ReviewFlag,
  type RubricItem,
  type TestRun,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Ledger from '../components/Ledger'
import Status from '../components/Status'
import StudentQuote from '../components/StudentQuote'
import { ai, nb } from '../home/content'
import { outOf5, score } from '../promotion/rule'
import { attemptState, shortDate, type Loaded } from './attempts'
import CourseProblem from './CourseProblem'
import './instructor.css'

// Screen 8, second part: one attempt as the instructor sees it. The scores with the student's
// own words (checked word for word by the server, so they may be marked), Rosa's comments and any
// change already made; the pull request or the design-review conversation; the student's flag,
// which the instructor resolves; and the one action the attempt needs: change a score with a
// reason, or, when the AI could not produce a review, score every rubric item by hand.

type Data = { attempt: Attempt; row: InstructorAttempt | undefined; mission: Mission | null }

const SCORES = [1, 2, 3, 4, 5] as const
const REASON_LIMIT = 400

export default function AttemptPage() {
  const { courseId = '', attemptId = '' } = useParams()
  const course = /^\d+$/.test(courseId) ? Number(courseId) : null
  const id = /^\d+$/.test(attemptId) ? Number(attemptId) : null
  const [loaded, setLoaded] = useState<Loaded<Data>>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    if (course === null || id === null) return
    let cancelled = false
    Promise.all([getAttempt(id), listCourseAttempts(course), listMissions().catch(() => [] as Mission[])]).then(
      ([attempt, rows, missions]) => {
        if (cancelled) return
        if (attempt.course_id !== course) {
          setLoaded({ status: 'error', error: new ApiError(404, 'Attempt not found.') })
          return
        }
        setLoaded({
          status: 'done',
          data: {
            attempt,
            row: rows.find((row) => row.id === attempt.id),
            mission: missions.find((m) => m.key === attempt.mission_key) ?? null,
          },
        })
      },
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [course, id, tries])

  if (course === null || id === null) return <CourseProblem notFound />
  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Opening the attempt…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    return (
      <CourseProblem
        what="the attempt"
        error={loaded.error}
        onRetry={() => {
          setLoaded({ status: 'loading' })
          setTries((n) => n + 1)
        }}
      />
    )
  }
  const { data } = loaded
  return (
    <AttemptScreen
      courseId={course}
      {...data}
      onChange={(attempt) => setLoaded({ status: 'done', data: { ...data, attempt } })}
    />
  )
}

/** The attempt with its latest review replaced, and the status that review gives it. */
function withReview(attempt: Attempt, review: Review): Attempt {
  const [, ...older] = attempt.reviews
  return { ...attempt, status: review.passed ? 'passed' : 'changes_requested', reviews: [review, ...older] }
}

function AttemptScreen({
  courseId,
  attempt,
  row,
  mission,
  onChange,
}: Data & { courseId: number; onChange: (attempt: Attempt) => void }) {
  const review = attempt.reviews[0] as Review | undefined
  const student = row?.student_name ?? 'Student'
  const design = mission?.kind === 'design_review'
  const state = attemptState(attempt.status)
  usePageTitle(`${student}, ${attempt.mission_key}`)

  return (
    <div className="wrap app-page instructor instructor-attempt">
      <h1>
        <Status kind={state.kind}>{state.text}</Status>
      </h1>
      <dl className="course-facts">
        <div>
          <dt>Student</dt>
          <dd>
            {student}
            {row && <span className="attempt-email">{row.student_email}</span>}
          </dd>
        </div>
        <div>
          <dt>Mission</dt>
          <dd>
            {attempt.mission_key} {mission?.title}
          </dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>{attempt.submitted_at ? shortDate(attempt.submitted_at) : 'Not yet'}</dd>
        </div>
        {review && (
          <div>
            <dt>Scored by</dt>
            <dd>{review.model === 'instructor' ? 'You, by hand' : ai('Rosa')}</dd>
          </div>
        )}
      </dl>
      <p className="form-actions">
        <Link className="text-link" to={`/courses/${courseId}/attempts`}>
          Back to the attempts
        </Link>
      </p>

      <div className="grid page-grid">
        <div className="col-text instructor-record">
          {review ? (
            <Scores review={review} mission={mission} />
          ) : attempt.status === 'needs_human_review' ? (
            <p className="instructor-lead">
              {ai('Rosa')} could not produce a review that passed the checks, twice, so this attempt has no score. It waits
              for you to score it by hand. The student sees your scores and comments.
            </p>
          ) : (
            <p className="instructor-lead">This attempt has no review yet.</p>
          )}
          <Submission attempt={attempt} design={design} />
          {attempt.test_results.hidden && <HiddenTests run={attempt.test_results.hidden} />}
        </div>

        <aside className="col-exhibit instructor-side" aria-label="What you can do">
          {review?.flag && (
            <Flag
              flag={review.flag}
              onResolved={(flag) => onChange({ ...attempt, reviews: [{ ...review, flag }, ...attempt.reviews.slice(1)] })}
            />
          )}
          {review ? (
            <ChangeScore review={review} mission={mission} onChanged={(next) => onChange(withReview(attempt, next))} />
          ) : attempt.status === 'needs_human_review' ? (
            <ScoreByHand attempt={attempt} mission={mission} onScored={(next) => onChange(withReview(attempt, next))} />
          ) : null}
        </aside>
      </div>
    </div>
  )
}

function rubricLabel(mission: Mission | null, key: string) {
  const item = mission?.rubric.find((r) => r.key === key)
  if (!item) return key.replace(/_/g, ' ')
  return item.source === 'hidden_tests' ? `${item.label} (hidden${nb}tests)` : item.label
}

function Scores({ review, mission }: { review: Review; mission: Mission | null }) {
  return (
    <section aria-labelledby="scores-title">
      <h2 className="subhead" id="scores-title">
        Scores
      </h2>
      <p className="instructor-lead">
        Each quote passed the server’s check: it appears word for word in what the student handed in or in its test results.
      </p>
      <Ledger
        caption="Rubric scores out of 5, each followed by its evidence"
        columns={['Rubric item', 'Score']}
        evidenceLabel="Evidence: "
        rows={review.items.map((item) => ({
          label: rubricLabel(mission, item.key),
          value: <span className="tabular">{item.score}</span>,
          evidence: (
            <>
              {item.evidence && (
                <span className="instructor-quote">
                  <StudentQuote>{item.evidence}</StudentQuote>
                </span>
              )}
              {item.comment && <span className="instructor-comment">{item.comment}</span>}
              {item.override && (
                <span className="instructor-change">
                  Changed from {item.override.old_score} to {item.score} on {shortDate(item.override.created_at)}. Reason:{' '}
                  {item.override.reason}
                </span>
              )}
            </>
          ),
        }))}
        total={{
          label: 'Score',
          value: (
            <>
              <strong>{score(review.average)}</strong> <span className="unit">{outOf5}</span>
            </>
          ),
        }}
      />
      <p className="instructor-verdict">
        {review.passed ? <Status kind="ok">Passes the mission</Status> : <Status kind="bad">Does not pass yet</Status>}
      </p>
    </section>
  )
}

function Submission({ attempt, design }: { attempt: Attempt; design: boolean }) {
  // An attempt in progress may hold the last pull request's text, for the student to start from:
  // it is not a submission yet.
  if (attempt.status === 'in_progress' || (!attempt.pr_title && !attempt.pr_description)) return null
  return (
    <section className="instructor-submission" aria-labelledby="submission-title">
      <h2 className="subhead" id="submission-title">
        {design ? 'The design review, as graded' : 'The pull request'}
      </h2>
      {attempt.pr_title && <p className="instructor-pr-title">{attempt.pr_title}</p>}
      {attempt.pr_description && <blockquote className="voice instructor-pr">{attempt.pr_description}</blockquote>}
      {design && <p className="note">In M3 the whole conversation is the submission, so any answer in it counts.</p>}
    </section>
  )
}

function HiddenTests({ run }: { run: TestRun }) {
  const passed = run.tests.filter((test) => test.outcome === 'passed').length
  return (
    <section className="instructor-hidden" aria-labelledby="hidden-title">
      <h2 className="small-heading" id="hidden-title">
        Hidden tests
      </h2>
      <p>
        {passed} of {run.tests.length} passed
        {run.status === 'timeout' ? '. They ran out of time.' : '.'}
      </p>
    </section>
  )
}

function Flag({ flag, onResolved }: { flag: ReviewFlag; onResolved: (flag: ReviewFlag) => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function resolve() {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      onResolved(await resolveFlag(flag.id))
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="instructor-flag" aria-labelledby="flag-title">
      <h2 className="small-heading" id="flag-title">
        Flagged by the student
      </h2>
      <blockquote className="voice">{flag.reason}</blockquote>
      <p className="source">Sent {shortDate(flag.created_at)}</p>
      {problem && <FormAlert title="The flag was not resolved">{problem}</FormAlert>}
      <div role="status">
        {flag.status === 'resolved' ? (
          <p>
            <Status kind="ok">Resolved. The student sees that you checked it.</Status>
          </p>
        ) : (
          <>
            <p className="instructor-hint">
              If the student is right, change the score below first. Either way, mark the flag resolved.
            </p>
            <p className="form-actions">
              <button type="button" className="button button-outline" aria-disabled={busy} onClick={resolve}>
                Mark the flag resolved
              </button>
            </p>
          </>
        )}
      </div>
    </section>
  )
}

type ChangeErrors = { item?: string; score?: string; reason?: string }

function ChangeScore({
  review,
  mission,
  onChanged,
}: {
  review: Review
  mission: Mission | null
  onChanged: (review: Review) => void
}) {
  const ids = useId()
  const [item, setItem] = useState('')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<ChangeErrors>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const current = review.items.find((i) => i.key === item)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const next: ChangeErrors = {}
    if (!item) next.item = 'Choose the rubric item to change.'
    if (!value) next.score = 'Choose the new score.'
    else if (current && Number(value) === current.score) next.score = `The score is already ${current.score}. Choose a different one.`
    if (!reason.trim()) next.reason = 'Write the reason. The student sees it.'
    setErrors(next)
    setSaved(null)
    setProblem(null)
    if (Object.keys(next).length > 0) {
      const first = next.item ? 'item' : next.score ? 'score' : 'reason'
      document.getElementById(`${ids}-${first}`)?.focus()
      return
    }
    setBusy(true)
    try {
      const changed = await overrideScore(review.id, { item, score: Number(value), reason: reason.trim() })
      onChanged(changed)
      setSaved(`Saved. ${rubricLabel(mission, item)} is now ${value}${nb}${outOf5}, and the student sees your reason.`)
      setItem('')
      setValue('')
      setReason('')
    } catch (error) {
      const own = error instanceof ApiError && [404, 409, 422].includes(error.status) ? error.detail : ''
      setProblem(own || problemText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="instructor-change-form" aria-labelledby="change-title">
      <h2 className="small-heading" id="change-title">
        Change a score
      </h2>
      <form className="form" noValidate onSubmit={save}>
        {problem && <FormAlert title="The score was not changed">{problem}</FormAlert>}
        <FieldShell id={`${ids}-item`} label="Rubric item" error={errors.item}>
          <select
            id={`${ids}-item`}
            className="input"
            value={item}
            aria-invalid={errors.item ? true : undefined}
            aria-describedby={errors.item ? `${ids}-item-error` : undefined}
            onChange={(event) => setItem(event.target.value)}
          >
            <option value="">Choose an item</option>
            {review.items.map((i) => (
              <option key={i.key} value={i.key}>
                {rubricLabel(mission, i.key)}, now {i.score}
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell id={`${ids}-score`} label="New score" error={errors.score}>
          <select
            id={`${ids}-score`}
            className="input"
            value={value}
            aria-invalid={errors.score ? true : undefined}
            aria-describedby={errors.score ? `${ids}-score-error` : undefined}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="">Choose a score</option>
            {SCORES.map((n) => (
              <option key={n} value={n}>
                {n} out of 5
              </option>
            ))}
          </select>
        </FieldShell>
        <FieldShell id={`${ids}-reason`} label="Reason" hint="The student sees it beside the new score." error={errors.reason}>
          <textarea
            id={`${ids}-reason`}
            className="input instructor-reason"
            rows={4}
            maxLength={REASON_LIMIT}
            value={reason}
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={[`${ids}-reason-hint`, errors.reason ? `${ids}-reason-error` : ''].join(' ').trim()}
            onChange={(event) => setReason(event.target.value)}
          />
        </FieldShell>
        <p className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Save the change
          </button>
        </p>
        <p className="form-busy" role="status">
          {busy ? 'Saving…' : saved ? <Status kind="ok">{saved}</Status> : ''}
        </p>
      </form>
      <p className="note">
        Logged with who changed it, when, the old score, the new score and the reason. Pass or fail and promotion run
        again with the new score.
      </p>
    </section>
  )
}

/** The hidden-tests score code would give: 5 if every hidden test passed, 3 if at least half did. */
function hiddenSuggestion(run: TestRun | null): number | null {
  if (!run || run.tests.length === 0) return null
  const passed = run.tests.filter((t) => t.outcome === 'passed').length
  return passed === run.tests.length ? 5 : passed * 2 >= run.tests.length ? 3 : 1
}

function ScoreByHand({
  attempt,
  mission,
  onScored,
}: {
  attempt: Attempt
  mission: Mission | null
  onScored: (review: Review) => void
}) {
  const ids = useId()
  const rubric: RubricItem[] = mission?.rubric ?? []
  const hidden = hiddenSuggestion(attempt.test_results.hidden)
  const [scores, setScores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      rubric.map((r) => [r.key, r.source === 'hidden_tests' && hidden !== null ? String(hidden) : '']),
    ),
  )
  const [comments, setComments] = useState<Record<string, string>>({})
  const [missing, setMissing] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  if (rubric.length === 0) {
    return (
      <section aria-labelledby="hand-title">
        <h2 className="small-heading" id="hand-title">
          Score it by hand
        </h2>
        <p className="instructor-lead">The mission’s rubric did not load. Reload the page to score this attempt.</p>
      </section>
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const unscored = rubric.filter((r) => !scores[r.key]).map((r) => r.key)
    setMissing(unscored)
    setProblem(null)
    if (unscored.length > 0) {
      document.getElementById(`${ids}-${unscored[0]}`)?.focus()
      return
    }
    setBusy(true)
    try {
      onScored(
        await scoreByHand(
          attempt.id,
          rubric.map((r) => ({ key: r.key, score: Number(scores[r.key]), comment: (comments[r.key] ?? '').trim() })),
        ),
      )
    } catch (error) {
      const own = error instanceof ApiError && [409, 422].includes(error.status) ? error.detail : ''
      setProblem(own || problemText(error))
      setBusy(false)
    }
  }

  return (
    <section className="instructor-hand" aria-labelledby="hand-title">
      <h2 className="small-heading" id="hand-title">
        Score it by hand
      </h2>
      <p className="instructor-lead">
        Score every rubric item from 1 to 5. Pass or fail is computed from your scores, as for {ai('Rosa')}’s.
      </p>
      <form className="form" noValidate onSubmit={save}>
        {problem && <FormAlert title="The scores were not saved">{problem}</FormAlert>}
        {missing.length > 0 && (
          <FormAlert title="Some items have no score">
            Score {missing.map((key) => rubricLabel(mission, key)).join(', ')}.
          </FormAlert>
        )}
        <ol className="instructor-items" role="list">
          {rubric.map((r) => {
            const error = missing.includes(r.key)
            return (
              <li key={r.key}>
                <FieldShell
                  id={`${ids}-${r.key}`}
                  label={rubricLabel(mission, r.key)}
                  hint={
                    r.source === 'hidden_tests' && hidden !== null
                      ? `From the hidden tests, code would give ${hidden}.`
                      : undefined
                  }
                  error={error ? 'Choose a score.' : undefined}
                >
                  <select
                    id={`${ids}-${r.key}`}
                    className="input"
                    value={scores[r.key] ?? ''}
                    aria-invalid={error || undefined}
                    aria-describedby={
                      [r.source === 'hidden_tests' && hidden !== null ? `${ids}-${r.key}-hint` : '', error ? `${ids}-${r.key}-error` : '']
                        .join(' ')
                        .trim() || undefined
                    }
                    onChange={(event) => setScores({ ...scores, [r.key]: event.target.value })}
                  >
                    <option value="">Choose a score</option>
                    {SCORES.map((n) => (
                      <option key={n} value={n}>
                        {n} out of 5
                      </option>
                    ))}
                  </select>
                </FieldShell>
                <div className="field">
                  <label className="field-label" htmlFor={`${ids}-${r.key}-comment`}>
                    Comment on {rubricLabel(mission, r.key)} (optional)
                  </label>
                  <input
                    id={`${ids}-${r.key}-comment`}
                    className="input"
                    maxLength={REASON_LIMIT}
                    value={comments[r.key] ?? ''}
                    onChange={(event) => setComments({ ...comments, [r.key]: event.target.value })}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        <p className="form-actions">
          <button type="submit" className="button" aria-disabled={busy}>
            Save the scores
          </button>
        </p>
        <p className="form-busy" role="status">
          {busy ? 'Saving…' : ''}
        </p>
      </form>
    </section>
  )
}

/** A label, an optional hint and the error above a control, in the GOV.UK order that Field uses. */
function FieldShell({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          <span className="visually-hidden">Error:</span> {error}
        </p>
      )}
      {children}
    </div>
  )
}
