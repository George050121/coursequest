import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { listCourses, type Course } from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { MissionsExhibit } from '../auth/exhibits'
import { problemText } from '../auth/messages'
import { useMe } from '../auth/session'
import FormAlert from '../components/FormAlert'
import Status from '../components/Status'
import { levelNames } from './levels'

type Loaded = { status: 'loading' } | { status: 'done'; courses: Course[] } | { status: 'error'; error: unknown }

// Where a user lands after signing in or joining: the courses they take or teach. A student's
// course opens its office dashboard (screen 2); an instructor's opens its setup (screen 7).
export default function CoursesPage() {
  usePageTitle('Your courses')
  const { state } = useMe()
  const location = useLocation()
  const joined = (location.state as { joined?: string } | null)?.joined
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    listCourses().then(
      (courses) => !cancelled && setLoaded({ status: 'done', courses }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  // RequireAuth only shows this page to a signed-in user.
  if (state.status !== 'signedIn') return null
  const { user } = state

  const student = user.role === 'student'
  const courses = loaded.status === 'done' ? loaded.courses : []

  return (
    <div className="wrap app-page">
      <div className="page-head">
        <h1>Your courses</h1>
        {student && courses.length > 0 && (
          <Link className="button button-outline" to="/join">
            Join another course
          </Link>
        )}
        {!student && courses.length > 0 && (
          <Link className="button" to="/courses/new">
            Create a course
          </Link>
        )}
      </div>
      {joined && (
        <p className="page-message" role="status">
          <Status kind="ok">You joined {joined}.</Status>
        </p>
      )}
      {loaded.status === 'loading' && (
        <p className="page-message" role="status">
          <Status kind="checking">Loading your courses…</Status>
        </p>
      )}
      {loaded.status === 'error' && (
        <div className="page-block page-problem">
          <FormAlert title="Could not load your courses">{problemText(loaded.error)}</FormAlert>
          <p className="form-actions">
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setLoaded({ status: 'loading' })
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </button>
          </p>
        </div>
      )}
      {loaded.status === 'done' &&
        (courses.length === 0 ? (
          <NoCourses student={student} />
        ) : (
          <CourseTable student={student} courses={courses} />
        ))}
    </div>
  )
}

// No course yet: what to do, beside the missions a student is about to start.
function NoCourses({ student }: { student: boolean }) {
  return (
    <div className="grid page-grid">
      <div className="col-text">
        <p className="empty-title">{student ? 'You have not joined a course yet.' : 'You have no courses yet.'}</p>
        <p className="empty-text">
          {student
            ? 'Your instructor gives you a join code. Enter it to join the course and start your first mission.'
            : 'Courses you set up appear here, each with the join code for your students.'}
        </p>
        <p className="form-actions">
          {student ? (
            <Link className="button" to="/join">
              Join a course
            </Link>
          ) : (
            <Link className="button" to="/courses/new">
              Create a course
            </Link>
          )}
        </p>
      </div>
      {student && <MissionsExhibit className="col-exhibit" caption="Every course starts with these three missions." />}
    </div>
  )
}

function CourseTable({ student, courses }: { student: boolean; courses: Course[] }) {
  if (!student) {
    return (
      <div className="page-block">
        <table className="data-table courses">
          <thead>
            <tr>
              <th scope="col">Course</th>
              <th scope="col">Join code</th>
              <th scope="col">
                <span className="visually-hidden">Attempts</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {courses.map((course) => (
              <tr key={course.id}>
                <th scope="row">
                  <Link to={`/courses/${course.id}/setup`}>{course.title}</Link>
                </th>
                <td className="mono join-code">{course.join_code}</td>
                <td className="course-attempts">
                  <Link to={`/courses/${course.id}/attempts`} aria-label={`Students’ attempts in ${course.title}`}>
                    Students’ attempts
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="page-note">
          Share a course’s join code with your students. They enter it after they sign up. Open a course to add its
          materials and check its skills, and its students’ attempts to check flagged reviews and change scores.
        </p>
      </div>
    )
  }
  // A student's courses, each with its instructor and the student's level, and its title a link to
  // the course's dashboard, beside the missions every course starts with.
  return (
    <div className="grid page-grid">
      <ul className="col-text course-list" role="list">
        {courses.map((course) => (
          <li key={course.id}>
            <h2 className="course-title">
              <Link to={`/courses/${course.id}`}>{course.title}</Link>
            </h2>
            <dl className="course-facts">
              <div>
                <dt>Instructor</dt>
                <dd>{course.instructor_name}</dd>
              </div>
              {course.level && (
                <div>
                  <dt>Your level</dt>
                  <dd>{levelNames[course.level]}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ul>
      <MissionsExhibit className="col-exhibit" caption="Every course starts with these three missions." />
    </div>
  )
}
