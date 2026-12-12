import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import {
  ApiError,
  finishDesignReview,
  flagReview,
  getAttempt,
  getDashboard,
  listMissions,
  submitAttempt,
  type Attempt,
  type DashboardMission,
  type DashboardMissionStatus,
  type Mission,
  type Review,
  type ReviewFlag,
  type TestRun,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { problemText } from '../auth/messages'
import Avatar from '../components/Avatar'
import FormAlert from '../components/FormAlert'
import Ledger from '../components/Ledger'
import Status, { type StatusKind } from '../components/Status'
import StudentQuote from '../components/StudentQuote'
import Waiting from '../components/Waiting'
import { ai, nb, people } from '../home/content'
import { busyText, modelDidNotAnswer, ROSA_BUSY, ROSA_BUSY_FINISH } from '../modelFailure'
import { score } from '../promotion/rule'
import './review.css'

// Screen 4, the code review (docs/spec.md, Screens): Rosa's scores, each with the student's own
// words as evidence (checked word for word by the server, so they may be marked) and a comment;
// the hidden tests by name; what to revisit in the course; and what to do next: resubmit,
// continue, or flag the review to the instructor. It also says when there is no review yet:
// Rosa was busy (the pull request is saved and can be sent again), the instructor scores it, or
// the pull request never reached the server (after a timeout), so it is still to be sent.

const next: Record<string, string | undefined> = { M1: 'M2', M2: 'M3' }

// The next mission's button, named as on the dashboard (nextStep there). A review opened later
// from the dashboard offers none for a next mission that has passed or waits for a review.
const nextVerb: Partial<Record<DashboardMissionStatus, string>> = {
  not_started: 'Start',
  in_progress: 'Continue',
  changes_requested: 'Resubmit',
}

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; attempt: Attempt; mission: Mission | null }

export default function ReviewPage() {
  const { attemptId = '' } = useParams()
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([getAttempt(Number(attemptId)), listMissions().catch(() => [] as Mission[])]).then(
      ([attempt, missions]) =>
        !cancelled &&
        setLoaded({ status: 'ready', attempt, mission: missions.find((m) => m.key === attempt.mission_key) ?? null }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [attemptId, tries])

  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Opening the review…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    return (
      <div className="wrap app-page">
        <FormAlert title="Could not open the review">
          {problemText(loaded.error, { 404: 'There is no such pull request, or it is not yours.' })}
        </FormAlert>
        <p className="form-actions">
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setLoaded({ status: 'loading' })
              setTries((n) => n + 1)
            }}
          >
            Try again
          </button>
          <Link className="text-link" to="/courses">
            Back to your courses
          </Link>
        </p>
      </div>
    )
  }
  return (
    <ReviewScreen
      attempt={loaded.attempt}
      mission={loaded.mission}
      onChange={(attempt) => setLoaded({ status: 'ready', attempt, mission: loaded.mission })}
    />
  )
}

function verdict(attempt: Attempt, review: Review | undefined): { kind: StatusKind; title: string } {
  if (review) return review.passed ? { kind: 'ok', title: 'Passed' } : { kind: 'bad', title: 'Changes requested' }
  if (attempt.status === 'needs_human_review') return { kind: 'waiting', title: 'Waiting for your instructor' }
  if (attempt.status === 'in_progress') return { kind: 'later', title: 'Not sent yet' }
  return { kind: 'waiting', title: `Waiting for ${ai('Rosa')}` }
}

function ReviewScreen({
  attempt,
  mission,
  onChange,
}: {
  attempt: Attempt
  mission: Mission | null
  onChange: (attempt: Attempt) => void
}) {
  const review = attempt.reviews[0]
  const { kind, title } = verdict(attempt, review)
  const design = attempt.follow_ups_left != null || mission?.kind === 'design_review'
  usePageTitle(`${title}: ${mission?.ticket || mission?.title || attempt.mission_key}`)
  const workspace = `/courses/${attempt.course_id}/missions/${attempt.mission_key}`
  const following = next[attempt.mission_key]
  const passed = review?.passed === true
  // The missions as the dashboard shows them, read once the review has passed: undefined until
  // they are read, null if they could not be.
  const [missions, setMissions] = useState<DashboardMission[] | null | undefined>(undefined)

  useEffect(() => {
    if (!passed) return
    let cancelled = false
    getDashboard(attempt.course_id).then(
      (dashboard) => !cancelled && setMissions(dashboard.missions),
      () => !cancelled && setMissions(null),
    )
    return () => {
      cancelled = true
    }
  }, [attempt.course_id, passed])
  // After a passed review: the next mission, once the dashboard is read (Start if it could not
  // be), so no button offers to start a mission that is already under way or done; and the
  // performance review after the last mission, or once every mission has passed.
  const nextStatus = missions?.find((m) => m.key === following)?.status
  const verb = !following || missions === undefined ? undefined : nextStatus ? nextVerb[nextStatus] : 'Start'
  const allPassed = !following || missions?.every((m) => m.status === 'passed') === true

  return (
    <div className="wrap app-page review-page">
      <p className="review-ids">
        <span className="tag">{attempt.mission_key}</span>
        {mission?.ticket && <span className="mono">{mission.ticket}</span>}
        <span>{design ? 'Design review' : 'Pull request'}</span>
      </p>
      <h1>
        <Status kind={kind}>{title}</Status>
      </h1>
      {/* An attempt in progress may hold the last pull request's text to start from; it is not sent
          yet. A design review has no title of its own: the server stores "Design review" there. */}
      {attempt.pr_title && attempt.status !== 'in_progress' && !design && (
        <p className="review-pr-title">{attempt.pr_title}</p>
      )}

      <div className="grid review-grid">
        <div className="col-text">
          {review ? (
            <Scores review={review} mission={mission} design={design} />
          ) : attempt.status === 'needs_human_review' ? (
            <p className="review-lead">
              {ai('Rosa')} could not produce a review that passed the checks, so your instructor will score this{' '}
              {design ? 'design review' : 'pull request'} by hand. The scores will appear here.
            </p>
          ) : attempt.status === 'in_progress' ? (
            <>
              <p className="review-lead">
                This {design ? 'design review' : 'pull request'} did not reach the server, so {ai('Rosa')} has not seen
                it. Your saved work is in the mission; send it again from there.
              </p>
              <p className="form-actions">
                <Link className="button" to={workspace}>
                  Back to the mission
                </Link>
              </p>
            </>
          ) : (
            <NotReviewed attempt={attempt} design={design} onReviewed={onChange} />
          )}
        </div>

        <aside className="col-exhibit review-side" aria-label="Next steps and details">
          <section aria-labelledby="next-title">
            <h2 className="small-heading" id="next-title">
              What next
            </h2>
            <p className="form-actions">
              {passed && verb ? (
                <Link className="button" to={`/courses/${attempt.course_id}/missions/${following}`}>
                  {verb} {following}
                </Link>
              ) : passed && allPassed ? (
                // After the last mission, the next thing to see is the promotion rule checked.
                <Link className="button" to={`/courses/${attempt.course_id}/promotion`}>
                  See your performance review
                </Link>
              ) : review && !review.passed ? (
                <Link className="button" to={workspace}>
                  Improve and resubmit
                </Link>
              ) : null}
              <Link className="text-link" to={`/courses/${attempt.course_id}`}>
                Back to your missions
              </Link>
            </p>
            {review && !review.passed && (
              // What a new attempt starts from (start_attempt): M3 starts a new conversation.
              <p className="note">
                {design
                  ? 'Resubmitting starts a new design review.'
                  : 'Resubmitting starts from the files and the text of your latest pull request.'}{' '}
                Your best attempt is the one that counts.
              </p>
            )}
          </section>
          {review && <Flagging review={review} onFlagged={(flag) => onChange(withFlag(attempt, flag))} />}
          {attempt.test_results.hidden && <HiddenTests run={attempt.test_results.hidden} />}
          {review && review.revisit.length > 0 && <Revisit review={review} />}
        </aside>
      </div>
    </div>
  )
}

function withFlag(attempt: Attempt, flag: ReviewFlag): Attempt {
  const [latest, ...older] = attempt.reviews
  return { ...attempt, reviews: [{ ...latest, flag }, ...older] }
}

function Scores({ review, mission, design }: { review: Review; mission: Mission | null; design: boolean }) {
  const rubric = new Map((mission?.rubric ?? []).map((item) => [item.key, item]))
  const rosa = people.rosa
  return (
    <section aria-labelledby="scores-title">
      {review.model === 'instructor' ? (
        <p className="review-by">Scored by your instructor.</p>
      ) : (
        <div className="byline">
          <Avatar initials={rosa.initials} />
          <p className="byline-who">
            <strong>{rosa.name.replace(' ', nb)}</strong>
            <span>{ai(rosa.role)}</span>
          </p>
        </div>
      )}
      <p className="review-lead">
        Scored against the {mission?.key ?? ''} rubric. CourseQuest computes pass or fail from these scores: an average
        of at least 3{nb}out{nb}of{nb}5, and for M1 and M2 every hidden test passing.
      </p>
      <h2 className="visually-hidden" id="scores-title">
        Scores
      </h2>
      <Ledger
        large
        caption="Rubric scores out of 5, each followed by its evidence"
        columns={['Rubric item', 'Score']}
        evidenceLabel="Evidence: "
        rows={review.items.map((item) => {
          const rubricItem = rubric.get(item.key)
          const label = rubricItem?.label ?? item.key
          return {
            label: rubricItem?.source === 'hidden_tests' ? `${label} (hidden${nb}tests)` : label,
            value: <span className="tabular">{item.score}</span>,
            evidence: (
              <>
                {item.evidence && (
                  <span className="review-quote">
                    <StudentQuote>{item.evidence}</StudentQuote>
                  </span>
                )}
                <span className="review-comment">{item.comment}</span>
                {item.override && (
                  <span className="review-override">
                    Changed by your instructor from {item.override.old_score} to {item.score}. Reason:{' '}
                    {item.override.reason}
                  </span>
                )}
              </>
            ),
          }
        })}
        total={{
          label: 'Score',
          value: (
            <>
              {score(review.average)} <span className="unit">out{nb}of{nb}5</span>
            </>
          ),
        }}
      />
      <p className="note">
        Every quote is checked by code: it appears word for word in your {design ? 'design review' : 'pull request or its test results'}.
        Chat with Maya and Dev is never used as evidence.
      </p>
    </section>
  )
}

function NotReviewed({
  attempt,
  design,
  onReviewed,
}: {
  attempt: Attempt
  design: boolean
  onReviewed: (attempt: Attempt) => void
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null)

  async function again() {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      onReviewed(
        design
          ? await finishDesignReview(attempt.id)
          : await submitAttempt(attempt.id, { pr_title: attempt.pr_title ?? '', pr_description: attempt.pr_description ?? '' }),
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // 409: the first request finished meanwhile. Show the attempt as it is now, with its
        // review, instead of "already submitted".
        const now = await getAttempt(attempt.id).catch(() => null)
        if (now && now.status !== 'submitted') return onReviewed(now)
      }
      if (modelDidNotAnswer(error) && !(error instanceof ApiError && error.status === 503)) {
        // No answer in time (nginx's 504 or the browser's deadline): the server may still be
        // reviewing, and asking again now would start a second review beside it.
        setProblem({
          title: 'Rosa did not answer in time',
          text: 'The review may still come. Reload this page in a minute before you ask again.',
        })
        return
      }
      const own = error instanceof ApiError && error.status === 409 ? error.detail : ''
      setProblem({
        title: 'Rosa did not review it',
        text: modelDidNotAnswer(error) ? busyText(error, design ? ROSA_BUSY_FINISH : ROSA_BUSY) : own || problemText(error),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="waiting-title">
      <h2 className="visually-hidden" id="waiting-title">
        No review yet
      </h2>
      <p className="review-lead">
        There is no review from {ai('Rosa')} yet. Your {design ? 'design review' : 'pull request'} is saved. Reload this
        page in a minute, and if there is still no review, ask Rosa again.
      </p>
      {problem && <FormAlert title={problem.title}>{problem.text}</FormAlert>}
      <p className="form-actions">
        <button type="button" className="button" aria-disabled={busy} onClick={again}>
          Ask Rosa again
        </button>
      </p>
      <p className="form-busy" role="status">
        {busy && <Waiting>Waiting for Rosa. This can take a minute…</Waiting>}
      </p>
    </section>
  )
}

function Flagging({ review, onFlagged }: { review: Review; onFlagged: (flag: ReviewFlag) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const fieldId = useId()

  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!reason.trim()) {
      setMissing(true)
      return
    }
    setMissing(false)
    setBusy(true)
    setProblem(null)
    try {
      onFlagged(await flagReview(review.id, reason.trim()))
    } catch (error) {
      const own = error instanceof ApiError && error.status === 409 ? error.detail : ''
      setProblem(own || problemText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="flag-title" className="review-flag">
      <h2 className="small-heading" id="flag-title">
        Does a score look wrong?
      </h2>
      {review.flag ? (
        <p role="status">
          {review.flag.status === 'resolved' ? (
            <Status kind="ok">Your instructor checked your flag.</Status>
          ) : (
            <Status kind="waiting">Flagged. Your instructor will check this review.</Status>
          )}
        </p>
      ) : !open ? (
        <>
          <p className="note">Flag the review and it goes to your instructor, who can change a score.</p>
          <p className="form-actions">
            <button type="button" className="button button-outline" onClick={() => setOpen(true)}>
              Flag this review
            </button>
          </p>
        </>
      ) : (
        <form className="form" onSubmit={send} noValidate>
          {problem && <FormAlert title="The flag was not sent">{problem}</FormAlert>}
          <div className="field">
            <label className="field-label" htmlFor={fieldId}>
              What should your instructor look at?
            </label>
            {missing && (
              <p className="field-error" id={`${fieldId}-error`}>
                <span className="visually-hidden">Error:</span> Say which score and why.
              </p>
            )}
            <textarea
              id={fieldId}
              className="input review-flag-reason"
              rows={4}
              maxLength={400}
              value={reason}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? `${fieldId}-error` : undefined}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <p className="form-actions">
            <button type="submit" className="button button-outline" aria-disabled={busy}>
              Send the flag
            </button>
            <button type="button" className="text-link review-cancel" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </p>
        </form>
      )}
    </section>
  )
}

function HiddenTests({ run }: { run: TestRun }) {
  const passed = run.tests.filter((test) => test.outcome === 'passed').length
  return (
    <section aria-labelledby="hidden-title">
      <h2 className="small-heading" id="hidden-title">
        Hidden tests
      </h2>
      <p className="review-hidden-summary">
        {passed} of {run.tests.length} passed
        {run.status === 'timeout' ? '. They ran out of time.' : '.'}
      </p>
      <ul role="list" className="review-tests">
        {run.tests.map((test) => (
          <li key={test.name}>
            <Status kind={test.outcome === 'passed' ? 'ok' : 'bad'}>{test.outcome === 'passed' ? 'Passed' : 'Failed'}</Status>
            <span className="review-test-name">{test.name.split('::').pop()?.replace(/^test_/, '').replace(/_/g, ' ')}</span>
          </li>
        ))}
      </ul>
      <p className="note">Only their names and results are shown, never their code.</p>
    </section>
  )
}

function Revisit({ review }: { review: Review }) {
  return (
    <section aria-labelledby="revisit-title">
      <h2 className="small-heading" id="revisit-title">
        What to revisit in your course
      </h2>
      <ul role="list" className="review-revisit">
        {review.revisit.map((item) => (
          <li key={item.chunk_id}>
            <p className="source">
              {item.filename}
              {item.locator ? `, ${item.locator}` : ''}
            </p>
            <p>{item.why}</p>
            <p className="review-excerpt">{item.excerpt}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
