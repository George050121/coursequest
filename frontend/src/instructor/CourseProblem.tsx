import { Link } from 'react-router'
import { ApiError } from '../api'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'

// A course or attempt the instructor cannot open (404), or a request that failed (try again).
export default function CourseProblem({
  notFound = false,
  error,
  onRetry,
  what = 'the attempts',
}: {
  notFound?: boolean
  error?: unknown
  onRetry?: () => void
  what?: string
}) {
  const missing = notFound || (error instanceof ApiError && error.status === 404)
  return (
    <div className="wrap app-page">
      <div className="page-block page-problem">
        {missing ? (
          <FormAlert title="There is nothing here for you">
            The link may be wrong, or this is not one of your courses. Open the course from your courses.
          </FormAlert>
        ) : (
          <FormAlert title={`Could not load ${what}`}>{problemText(error)}</FormAlert>
        )}
        <p className="form-actions">
          {!missing && onRetry && (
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
