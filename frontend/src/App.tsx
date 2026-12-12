import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import AppLayout from './app/AppLayout'
import AppShell from './app/AppShell'
import NotFoundPage from './app/NotFoundPage'
import JoinPage from './auth/JoinPage'
import RequireAuth from './auth/RequireAuth'
import SignInPage from './auth/SignInPage'
import SignUpPage from './auth/SignUpPage'
import CoursesPage from './courses/CoursesPage'
import DashboardPage from './dashboard/DashboardPage'
import AttemptPage from './instructor/AttemptPage'
import AttemptsPage from './instructor/AttemptsPage'
import PromotionPage from './promotion/PromotionPage'
import NewCoursePage from './setup/NewCoursePage'
import SetupPage from './setup/SetupPage'
import Status from './components/Status'
import HomePage from './home/HomePage'

// The mission workspace brings the code editor (CodeMirror), most of the app's code, so it loads
// only when a student opens a mission.
const WorkspacePage = lazy(() => import('./workspace/WorkspacePage'))
const ReviewPage = lazy(() => import('./review/ReviewPage'))

// What shows while the code of a lazy page loads.
const opening = (what: string) => (
  <div className="wrap app-page" role="status">
    <Status kind="checking">Opening the {what}…</Status>
  </div>
)

// The screens and their paths. main.tsx puts this inside a BrowserRouter; tests use a
// MemoryRouter. nginx and the Vite dev server answer every other path with index.html, so a
// reload on /courses works.
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route element={<AppLayout />}>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route element={<AppShell />}>
          <Route
            path="/join"
            element={
              <RequireAuth role="student">
                <JoinPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses"
            element={
              <RequireAuth>
                <CoursesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/new"
            element={
              <RequireAuth role="instructor">
                <NewCoursePage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId/setup"
            element={
              <RequireAuth role="instructor">
                <SetupPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId"
            element={
              <RequireAuth role="student">
                <DashboardPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId/promotion"
            element={
              <RequireAuth role="student">
                <PromotionPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId/attempts"
            element={
              <RequireAuth role="instructor">
                <AttemptsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId/attempts/:attemptId"
            element={
              <RequireAuth role="instructor">
                <AttemptPage />
              </RequireAuth>
            }
          />
          <Route
            path="/courses/:courseId/missions/:key"
            element={
              <RequireAuth role="student">
                <Suspense fallback={opening('mission')}>
                  <WorkspacePage />
                </Suspense>
              </RequireAuth>
            }
          />
          <Route
            path="/attempts/:attemptId"
            element={
              <RequireAuth role="student">
                <Suspense fallback={opening('review')}>
                  <ReviewPage />
                </Suspense>
              </RequireAuth>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
