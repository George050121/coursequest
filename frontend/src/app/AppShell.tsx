import { Outlet, useLocation } from 'react-router'
import AppHeader from './AppHeader'
import PageError from './PageError'

// The pages a user sees once signed in (and the 404 page): the header, then the page. A page that
// fails to draw shows PageError; going to another page tries again.
export default function AppShell() {
  const { pathname } = useLocation()
  return (
    <>
      <AppHeader />
      <main id="main">
        <PageError key={pathname}>
          <Outlet />
        </PageError>
      </main>
    </>
  )
}
