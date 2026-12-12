import { Outlet } from 'react-router'
import AuthProvider from '../auth/AuthProvider'
import SkipLink from '../components/SkipLink'

// Every screen after the home page: sign-in, sign-up and everything behind them. They share the
// auth state (one GET /api/auth/me). .app scopes their layout (styles/app.css). Sign-in and
// sign-up draw their own page (app/SplitPage.tsx); the rest sit in AppShell, under the header.
export default function AppLayout() {
  return (
    <AuthProvider>
      <div className="app">
        <SkipLink />
        <Outlet />
      </div>
    </AuthProvider>
  )
}
