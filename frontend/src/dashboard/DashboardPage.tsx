import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  ApiError,
  getCourse,
  getDashboard,
  type Course,
  type Dashboard,
  type DashboardMission,
  type DashboardSkill,
  type Level,
  type PromotionProgress,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { problemText } from '../auth/messages'
import Avatar from '../components/Avatar'
import FormAlert from '../components/FormAlert'
import Ledger from '../components/Ledger'
import Status, { type StatusKind } from '../components/Status'
import { levelNames, nextLevel } from '../courses/levels'
import { ai, missions as missionCopy, nb, team } from '../home/content'
import PromotionRule from '../promotion/PromotionRule'
import { outOf5, score } from '../promotion/rule'
import './dashboard.css'

// Screen 2, the office dashboard: a student's missions in one course with the expected time,
// status and best score, the next step as the one ink button, the promotion rule checked
// against their scores, their confirmed skills and the AI team. Everything comes from
// GET /api/courses/{id}/dashboard (and the course's title from GET /api/courses/{id}), so the
// numbers are the database's. No spoilers: only what the home page already says.

type Loaded =
  | { status: 'loading' }
  | { status: 'done'; course: Course; dashboard: Dashboard }
  | { status: 'error'; error: unknown }

export default function DashboardPage() {
  const { courseId = '' } = useParams()
  const id = /^\d+$/.test(courseId) ? Number(courseId) : null
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  usePageTitle(loaded.status === 'done' ? loaded.course.title : 'Your missions')

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    Promise.all([getCourse(id), getDashboard(id)]).then(
      ([course, dashboard]) => !cancelled && setLoaded({ status: 'done', course, dashboard }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [id, tries])

  if (id === null) return <Problem notFound />
  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Loading your missions…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    const status = loaded.error instanceof ApiError ? loaded.error.status : -1
    return (
      <Problem
        notFound={status === 404}
        error={loaded.error}
        onRetry={() => {
          setLoaded({ status: 'loading' })
          setTries((n) => n + 1)
        }}
      />
    )
  }
  return <Office course={loaded.course} dashboard={loaded.dashboard} />
}

function Problem({ notFound = false, error, onRetry }: { notFound?: boolean; error?: unknown; onRetry?: () => void }) {
  return (
    <div className="wrap app-page">
      <div className="page-block page-problem">
        {notFound ? (
          <FormAlert title="This course is not open to you">
            The link may be wrong, or you have not joined this course. Open it from your courses.
          </FormAlert>
        ) : (
          <FormAlert title="Could not load your missions">{problemText(error)}</FormAlert>
        )}
        <p className="form-actions">
          {!notFound && onRetry && (
            <button type="button" className="button button-outline" onClick={onRetry}>
              Try again
            </button>
          )}
          <Link className="text-link" to="/courses">
            Back to your courses
          </Link>
        </p>
      </div>
    </div>
  )
}

function Office({ course, dashboard }: { course: Course; dashboard: Dashboard }) {
  const { missions, skills, current_level: level, promotion_progress: progress } = dashboard
  // The stored level stays new_grad: promotion is computed from the scores on every read
  // (docs/spec.md), so a student who meets the rule sees the level it gives, as on screen 6.
  const shown = progress.eligible ? (nextLevel[level] ?? level) : level
  const next = nextStep(missions)
  return (
    <div className="wrap app-page dashboard">
      <h1>{course.title}</h1>
      <dl className="course-facts">
        <div>
          <dt>Instructor</dt>
          <dd>{course.instructor_name}</dd>
        </div>
        <div>
          <dt>Your level</dt>
          <dd>{levelNames[shown]}</dd>
        </div>
        <div>
          <dt>Missions passed</dt>
          <dd>
            {progress.passed_missions} of {progress.total_missions}
          </dd>
        </div>
      </dl>
      <p className="lead">
        You work at Lumen Labs, a fictional company, on ShelfShare, a campus textbook-exchange app. All three missions
        happen in the same code, so you get to know it as you go.
      </p>
      {next && (
        <p className="form-actions">
          <Link className="button" to={`/courses/${course.id}/missions/${next.key}`}>
            {next.label}
          </Link>
        </p>
      )}

      <section className="dash-missions" aria-labelledby="missions-title">
        <h2 className="subhead" id="missions-title">
          Your missions
        </h2>
        <MissionsTable courseId={course.id} missions={missions} />
        <p className="dash-text dash-pass-rule">
          A mission passes with an average of at least 3{nb}
          {outOf5}, and in M1 and M2 every hidden test must pass. If it does not pass, you get the full review and can
          resubmit; your best attempt is the one that counts.
        </p>
      </section>

      <div className="grid page-grid">
        <Promotion
          className="col-text"
          courseId={course.id}
          level={level}
          progress={progress}
          keys={missions.map((m) => m.key)}
        />
        <div className="col-exhibit dash-side">
          <Skills skills={skills} />
          <Team />
        </div>
      </div>
    </div>
  )
}

/** The one thing to do next: carry on with a mission in progress, then one to resubmit, then the
 * first one not started. Nothing while every open mission waits for a review. */
function nextStep(missions: DashboardMission[]): { key: string; label: string } | null {
  const order = [
    ['in_progress', 'Continue'],
    ['changes_requested', 'Resubmit'],
    ['not_started', 'Start'],
  ] as const
  for (const [status, verb] of order) {
    const mission = missions.find((m) => !m.locked && m.status === status)
    if (mission) return { key: mission.key, label: `${verb} ${mission.key}` }
  }
  return null
}

function missionStatus(mission: DashboardMission, opens: string | undefined): { kind: StatusKind; text: string } {
  if (mission.locked) return { kind: 'later', text: opens ?? 'Not open yet' }
  switch (mission.status) {
    case 'passed':
      return { kind: 'ok', text: 'Passed' }
    case 'changes_requested':
      return { kind: 'bad', text: 'Changes requested' }
    case 'needs_human_review':
      return { kind: 'waiting', text: 'Waiting for your instructor' }
    case 'submitted':
      return { kind: 'waiting', text: `Waiting for ${ai('Rosa')}` }
    case 'in_progress':
      return { kind: 'checking', text: 'In progress' }
    default:
      return { kind: 'later', text: 'Not started' }
  }
}

function MissionsTable({ courseId, missions }: { courseId: number; missions: DashboardMission[] }) {
  return (
    <table className="mission-table" role="table">
      <caption className="visually-hidden">Your missions, with the expected time, status and best score</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            Mission
          </th>
          <th role="columnheader" scope="col">
            What you do
          </th>
          <th role="columnheader" scope="col">
            Time
          </th>
          <th role="columnheader" scope="col">
            Status
          </th>
          <th role="columnheader" scope="col" className="num">
            Best score
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {missions.map((mission) => {
          const copy = missionCopy.rows.find((row) => row.id === mission.key)
          // The home page's titles bind "page 2" with a no-break space; the database's do not.
          const title = copy?.title ?? mission.title
          const { kind, text } = missionStatus(mission, copy && 'opens' in copy ? copy.opens : undefined)
          return (
            <tr role="row" key={mission.key}>
              <th role="rowheader" scope="row" className="mission-key">
                {mission.key}
              </th>
              <td role="cell" className="mission-what">
                {mission.locked ? (
                  <strong>{title}</strong>
                ) : (
                  <Link className="mission-link" to={`/courses/${courseId}/missions/${mission.key}`}>
                    {title}
                  </Link>
                )}
                {copy && (
                  <span className="mission-about">
                    {'ticket' in copy && <span className="mono">{copy.ticket}</span>} {copy.type}.{' '}
                    {/* The first mention of Rosa on this screen, so it carries the (AI) label. */}
                    {copy.text.replace('Rosa', ai('Rosa'))}
                  </span>
                )}
              </td>
              <td role="cell" className="mission-time">
                About {mission.expected_minutes}
                {nb}min
              </td>
              <td role="cell" className="mission-status">
                <Status kind={kind}>{text}</Status>
              </td>
              <td role="cell" className="num mission-score">
                {mission.best_score === null ? (
                  <span className="dash-none">No score yet</span>
                ) : (
                  <>
                    <strong>{score(mission.best_score)}</strong> <span className="unit">{outOf5}</span>
                    {mission.review_attempt_id != null && (
                      <Link className="text-link mission-review" to={`/attempts/${mission.review_attempt_id}`}>
                        See the review <span className="visually-hidden">of {mission.key}</span>
                      </Link>
                    )}
                  </>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Promotion({
  className,
  courseId,
  level,
  progress,
  keys,
}: {
  className: string
  courseId: number
  level: Level
  progress: PromotionProgress
  keys: string[]
}) {
  const target = nextLevel[level]
  const review = (
    <p className="dash-review-link">
      <Link className="text-link" to={`/courses/${courseId}/promotion`}>
        See your performance review
      </Link>
    </p>
  )
  if (target === null) {
    return (
      <section className={className} aria-labelledby="promotion-title">
        <h2 className="subhead" id="promotion-title">
          Promoted to {levelNames[level]}
        </h2>
        <p className="dash-text">This is the top level in this course. Every mission you pass still adds to your skills.</p>
        {review}
      </section>
    )
  }

  return (
    <section className={className} aria-labelledby="promotion-title">
      <h2 className="subhead" id="promotion-title">
        {progress.eligible ? 'Promoted to' : 'Next promotion:'} {levelNames[target]}
      </h2>
      <PromotionRule progress={progress} keys={keys} />
      <p className="note">
        The scores are from your best attempt at each mission, after any change your instructor made.
      </p>
      {review}
    </section>
  )
}

function Skills({ skills }: { skills: DashboardSkill[] }) {
  return (
    <section aria-labelledby="skills-title">
      <h2 className="small-heading" id="skills-title">
        Your skills
      </h2>
      {skills.length === 0 ? (
        <p className="dash-text">
          Your instructor has not confirmed this course’s skills yet. Once they do, each appears here with your level.
        </p>
      ) : (
        <>
          <p className="dash-text">
            Each level is the average of the rubric items that score the skill, rounded, from 1 to 5.
          </p>
          <Ledger
            caption="Your level in each skill"
            columns={['Skill', 'Level']}
            rows={skills.map((skill) => ({
              label: skill.name,
              value:
                skill.level === null ? (
                  <span className="dash-none">Not started</span>
                ) : (
                  <>
                    <span className="tabular">{skill.level}</span> <span className="unit">{outOf5}</span>
                  </>
                ),
              evidence: skill.rubric_skill === null ? 'No rubric item scores this skill.' : undefined,
            }))}
          />
        </>
      )}
    </section>
  )
}

// One line each on when to turn to whom; the home page has the longer version.
const asks: Record<string, string> = {
  MO: 'Ask when you are stuck. Hints point to your lecture notes, and chats are never graded.',
  DK: 'Knows where things are in the ShelfShare code and searches it with you.',
  RL: 'Reviews your pull requests in M1 and M2 and your design in M3.',
}

function Team() {
  return (
    <section aria-labelledby="team-title">
      <h2 className="small-heading" id="team-title">
        Your team
      </h2>
      <ul className="dash-people" role="list">
        {team.members.map((member) => (
          <li key={member.initials}>
            <Avatar initials={member.initials} />
            <div>
              <p className="dash-person">
                <strong>{member.name}</strong> <span>{ai(member.role)}</span>
              </p>
              <p className="dash-text">{asks[member.initials]}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
