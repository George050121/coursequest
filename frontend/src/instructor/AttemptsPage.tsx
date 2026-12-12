import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { getCourse, listCourseAttempts, listMissions, type Course, type InstructorAttempt, type Mission } from '../api'
import { usePageTitle } from '../app/usePageTitle'
import Status from '../components/Status'
import { ai } from '../home/content'
import { outOf5, score } from '../promotion/rule'
import { attemptState, shortDate, type Loaded } from './attempts'
import CourseProblem from './CourseProblem'
import './instructor.css'

// Screen 8, first part: every attempt in one of the instructor's courses, newest first, with the
// ones waiting for them (an open flag, or a review the AI could not produce) shown first. The
// filter is in the address (?show=flagged), so a reload or a link keeps it.

const filters = [
  { key: 'waiting', label: 'Waiting for you', test: (a: InstructorAttempt) => a.flagged || a.needs_human_review },
  { key: 'flagged', label: 'Flagged', test: (a: InstructorAttempt) => a.flagged },
  { key: 'human', label: 'Needs human review', test: (a: InstructorAttempt) => a.needs_human_review },
  { key: 'all', label: 'All attempts', test: () => true },
] as const

type Filter = (typeof filters)[number]

const empty: Record<Filter['key'], string> = {
  waiting: 'Nothing is waiting for you. Flagged reviews and attempts the AI could not score appear here.',
  flagged: 'No student has an open flag.',
  human: 'No attempt is waiting for you to score it by hand.',
  all: 'No student has started a mission yet.',
}

type Data = { course: Course; attempts: InstructorAttempt[]; missions: Mission[] }

export default function AttemptsPage() {
  const { courseId = '' } = useParams()
  const id = /^\d+$/.test(courseId) ? Number(courseId) : null
  const [loaded, setLoaded] = useState<Loaded<Data>>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  usePageTitle(loaded.status === 'done' ? `Attempts: ${loaded.data.course.title}` : 'Attempts')

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    Promise.all([getCourse(id), listCourseAttempts(id), listMissions().catch(() => [] as Mission[])]).then(
      ([course, attempts, missions]) => !cancelled && setLoaded({ status: 'done', data: { course, attempts, missions } }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [id, tries])

  if (id === null) return <CourseProblem notFound />
  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Loading the attempts…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    return (
      <CourseProblem
        error={loaded.error}
        onRetry={() => {
          setLoaded({ status: 'loading' })
          setTries((n) => n + 1)
        }}
      />
    )
  }
  return <Attempts {...loaded.data} />
}

function Attempts({ course, attempts, missions }: Data) {
  const [params] = useSearchParams()
  const filter = filters.find((f) => f.key === params.get('show')) ?? filters[0]
  const shown = attempts.filter(filter.test)
  const waiting = attempts.filter(filters[0].test).length
  const students = new Set(attempts.map((a) => a.student_email)).size

  return (
    <div className="wrap app-page instructor">
      <h1>{course.title}</h1>
      <dl className="course-facts">
        <div>
          <dt>Waiting for you</dt>
          <dd>{waiting}</dd>
        </div>
        <div>
          <dt>Students with an attempt</dt>
          <dd>{students}</dd>
        </div>
        <div>
          <dt>Attempts</dt>
          <dd>{attempts.length}</dd>
        </div>
      </dl>
      <p className="lead">
        {ai('Rosa')} scores every pull request, and code decides pass or fail. Students see those scores at once. You can
        change any score with a reason: the student sees your reason, and the change is logged.
      </p>
      <p className="form-actions">
        <Link className="text-link" to={`/courses/${course.id}/setup`}>
          Course setup
        </Link>
      </p>

      <section className="instructor-attempts" aria-labelledby="attempts-title">
        <h2 className="subhead" id="attempts-title">
          Students’ attempts
        </h2>
        <nav aria-label="Which attempts">
          <ul className="attempt-filters" role="list">
            {filters.map((f) => (
              <li key={f.key}>
                <Link
                  to={`?show=${f.key}`}
                  aria-current={f.key === filter.key ? 'page' : undefined}
                >
                  {f.label} ({attempts.filter(f.test).length})
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {shown.length === 0 ? (
          <p className="instructor-empty">{empty[filter.key]}</p>
        ) : (
          <AttemptTable courseId={course.id} attempts={shown} missions={missions} caption={filter.label} />
        )}
      </section>
    </div>
  )
}

function AttemptTable({
  courseId,
  attempts,
  missions,
  caption,
}: {
  courseId: number
  attempts: InstructorAttempt[]
  missions: Mission[]
  caption: string
}) {
  return (
    // Explicit roles keep it a table for screen readers when a phone shows each row as a block.
    <table className="data-table attempt-table" role="table">
      <caption className="visually-hidden">{caption}</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            Student
          </th>
          <th role="columnheader" scope="col">
            Mission
          </th>
          <th role="columnheader" scope="col" className="attempt-date">
            Submitted
          </th>
          <th role="columnheader" scope="col">
            Score
          </th>
          <th role="columnheader" scope="col">
            Status
          </th>
          <th role="columnheader" scope="col">
            <span className="visually-hidden">Open</span>
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {attempts.map((a) => {
          const mission = missions.find((m) => m.key === a.mission_key)
          const state = attemptState(a.status)
          return (
            <tr role="row" key={a.id}>
              <th role="rowheader" scope="row" className="attempt-who">
                <span className="attempt-student">{a.student_name}</span>
                <span className="attempt-email">{a.student_email}</span>
              </th>
              <td role="cell" className="attempt-what">
                <span className="attempt-mission">{a.mission_key}</span> {mission?.title}
              </td>
              <td role="cell" className="attempt-date">
                {a.submitted_at ? shortDate(a.submitted_at) : 'Not yet'}
              </td>
              <td role="cell" className="attempt-score">
                {a.review_average === null ? (
                  <span className="instructor-none">No score</span>
                ) : (
                  <>
                    <strong>{score(a.review_average)}</strong> <span className="unit">{outOf5}</span>
                  </>
                )}
              </td>
              <td role="cell" className="attempt-status">
                <Status kind={state.kind}>{state.text}</Status>
                {a.flagged && <Status kind="waiting">Flagged by the student</Status>}
              </td>
              <td role="cell" className="attempt-open">
                <Link to={`/courses/${courseId}/attempts/${a.id}`} aria-label={`Open ${a.student_name}’s ${a.mission_key} attempt`}>
                  Open
                </Link>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
