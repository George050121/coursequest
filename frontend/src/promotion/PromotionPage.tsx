import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  ApiError,
  getCourse,
  getPromotion,
  listMissions,
  type Course,
  type Mission,
  type Promotion,
  type PromotionEvidence,
  type PromotionSkill,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Ledger from '../components/Ledger'
import Status from '../components/Status'
import StudentQuote from '../components/StudentQuote'
import { levelNames } from '../courses/levels'
import { nb } from '../home/content'
import PromotionRule from './PromotionRule'
import { outOf5 } from './rule'
import './promotion.css'

// Screen 6, the performance review: whether the promotion rule is met, checked line by line
// against the student's best attempt at each mission, and the evidence for each confirmed skill
// in the student's own words. Everything comes from GET /api/courses/{id}/promotion; the quotes
// passed the server's word-for-word check when Rosa scored them, so they may be marked.

type Loaded =
  | { status: 'loading' }
  | { status: 'done'; course: Course; promotion: Promotion; missions: Mission[] }
  | { status: 'error'; error: unknown }

export default function PromotionPage() {
  const { courseId = '' } = useParams()
  const id = /^\d+$/.test(courseId) ? Number(courseId) : null
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  usePageTitle(loaded.status === 'done' ? `Performance review: ${loaded.course.title}` : 'Performance review')

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    Promise.all([getCourse(id), getPromotion(id), listMissions().catch(() => [] as Mission[])]).then(
      ([course, promotion, missions]) => !cancelled && setLoaded({ status: 'done', course, promotion, missions }),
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
        <Status kind="checking">Loading your performance review…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    const notFound = loaded.error instanceof ApiError && loaded.error.status === 404
    return (
      <Problem
        notFound={notFound}
        error={loaded.error}
        onRetry={() => {
          setLoaded({ status: 'loading' })
          setTries((n) => n + 1)
        }}
      />
    )
  }
  return <Review course={loaded.course} promotion={loaded.promotion} missions={loaded.missions} />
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
          <FormAlert title="Could not load your performance review">{problemText(error)}</FormAlert>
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

function Review({ course, promotion: p, missions }: { course: Course; promotion: Promotion; missions: Mission[] }) {
  const promoted = p.eligible && p.next_level !== null
  const level = promoted && p.next_level ? p.next_level : p.current_level
  const keys = missions.length > 0 ? missions.map((m) => m.key) : ['M1', 'M2', 'M3']
  const dashboard = `/courses/${course.id}`
  return (
    <div className="wrap app-page promotion">
      <h1>
        {promoted ? (
          <Status kind="ok">Promoted to {levelNames[level]}</Status>
        ) : (
          <Status kind="later">Not promoted yet</Status>
        )}
      </h1>
      <dl className="course-facts">
        <div>
          <dt>Course</dt>
          <dd>{course.title}</dd>
        </div>
        <div>
          <dt>Your level</dt>
          <dd>{levelNames[level]}</dd>
        </div>
        <div>
          <dt>Missions passed</dt>
          <dd>
            {p.passed_missions} of {p.total_missions}
          </dd>
        </div>
      </dl>
      <p className="lead">
        {promoted
          ? 'You met the rule. CourseQuest applied it to your best attempt at each mission. Your instructor can still review or change any score, and the rule then runs again.'
          : 'CourseQuest checks the rule against your best attempt at each mission, after any change your instructor made. When every line is met, you are promoted.'}
      </p>
      <p className="form-actions">
        {promoted ? (
          <Link className="text-link" to={dashboard}>
            Back to your missions
          </Link>
        ) : (
          <Link className="button" to={dashboard}>
            Go to your missions
          </Link>
        )}
      </p>

      <div className="grid page-grid">
        <section className="col-text" aria-labelledby="rule-title">
          <h2 className="subhead" id="rule-title">
            The rule, applied
          </h2>
          <PromotionRule progress={p} keys={keys} />
          <p className="note">
            A fixed rule in CourseQuest’s code decides promotion, the same for everyone. If you think a score is wrong,
            flag the review from its page.
          </p>
        </section>
        <section className="col-exhibit" aria-labelledby="skills-title">
          <h2 className="subhead" id="skills-title">
            Skill evidence
          </h2>
          <Skills skills={p.skills} missions={missions} />
        </section>
      </div>
    </div>
  )
}

function Skills({ skills, missions }: { skills: PromotionSkill[]; missions: Mission[] }) {
  if (skills.length === 0) {
    return (
      <p className="promotion-text">
        Your instructor has not confirmed this course’s skills yet. Once they do, each appears here with what you wrote
        for it.
      </p>
    )
  }
  return (
    <>
      <p className="promotion-text">
        Use these on your resume or in interviews. Each quote passed a word-for-word check against your work.
      </p>
      <Ledger
        caption="Your level in each skill, with the evidence"
        columns={['Skill', 'Level']}
        evidenceLabel="Evidence: "
        rows={skills.map((skill) => ({
          label: skill.name,
          value:
            skill.level === null ? (
              <span className="promotion-none">Not started</span>
            ) : (
              <>
                <span className="tabular">{skill.level}</span> <span className="unit">{outOf5}</span>
              </>
            ),
          evidence:
            skill.rubric_skill === null ? (
              'No rubric item scores this skill.'
            ) : skill.evidence.length === 0 ? (
              'Not scored yet.'
            ) : (
              <ul className="promotion-evidence" role="list">
                {skill.evidence.map((line) => (
                  <EvidenceLine key={`${line.mission_key}-${line.item}`} line={line} missions={missions} />
                ))}
              </ul>
            ),
        }))}
      />
    </>
  )
}

function EvidenceLine({ line, missions }: { line: PromotionEvidence; missions: Mission[] }) {
  const mission = missions.find((m) => m.key === line.mission_key)
  const label = mission?.rubric.find((item) => item.key === line.item)?.label ?? line.item.replace(/_/g, ' ')
  const where = mission?.kind === 'design_review' ? 'design review' : 'pull request'
  return (
    <li>
      {line.quote && (
        <span className="promotion-quote">
          <StudentQuote>{line.quote}</StudentQuote>
        </span>
      )}
      <span className="source">
        {line.mission_key} {where}, {label}: {line.score}
        {nb}
        {outOf5}
      </span>
    </li>
  )
}
