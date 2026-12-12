import { Link } from 'react-router'
import { usePageTitle } from './usePageTitle'

export default function NotFoundPage() {
  usePageTitle('Page not found')
  return (
    <div className="wrap app-page">
      <h1>Page not found</h1>
      <p className="lead">
        Check the address, or go to the <Link to="/">home page</Link>.
      </p>
    </div>
  )
}
