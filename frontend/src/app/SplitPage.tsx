import type { ReactNode } from 'react'
import { Link } from 'react-router'
import Logo from '../components/Logo'

// Two halves, like the home page's words and exhibits: the form on the page colour, and an
// excerpt of the product on the grey surface beside it. The form starts on the same edge as the
// wordmark on every other page. Below 900 px the excerpt is left out and the form fills the
// screen (styles/app.css).
//
// `standalone` is for the signed-out pages (sign-in, sign-up), which have no app header: the
// wordmark sits above the form and the page has its own <main>. Inside the app header's page
// (join), the halves sit in that page's <main>.
export default function SplitPage({
  standalone = false,
  aside,
  asideLabel,
  children,
}: {
  standalone?: boolean
  aside: ReactNode
  asideLabel: string
  children: ReactNode
}) {
  const content = <div className="split-content">{children}</div>
  return (
    <div className={standalone ? 'split split-standalone' : 'split'}>
      <div className="split-pane">
        {standalone ? (
          <>
            <header className="split-top">
              <Link className="brand" to="/">
                <Logo />
              </Link>
            </header>
            <main id="main" className="split-main">
              {content}
            </main>
          </>
        ) : (
          <div className="split-main">{content}</div>
        )}
      </div>
      <aside className="split-aside" aria-label={asideLabel}>
        {aside}
      </aside>
    </div>
  )
}
