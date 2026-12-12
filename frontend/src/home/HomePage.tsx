import { useEffect, useState } from 'react'
import { checkHealth, type Health } from '../api'
import SkipLink from '../components/SkipLink'
import Hero from './Hero'
import HowItWorks from './HowItWorks'
import Instructors from './Instructors'
import Promotion from './Promotion'
import SiteFooter from './SiteFooter'
import SiteHeader from './SiteHeader'
import Team from './Team'
import './home.css'

export default function HomePage() {
  const [health, setHealth] = useState<Health | null>(null)
  const [checking, setChecking] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    // A check the user asked for shows "Checking…" for at least half a second, so the same answer
    // twice in a row still reads as a new answer.
    let timer: ReturnType<typeof setTimeout> | undefined
    const minimum =
      attempt > 0
        ? new Promise((resolve) => {
            timer = setTimeout(resolve, 500)
          })
        : null
    Promise.all([checkHealth(), minimum]).then(([result]) => {
      if (cancelled) return
      setHealth(result)
      setChecking(false)
    })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [attempt])

  // Keeps the last answer, so the button keeps its name while the new check runs.
  function checkAgain() {
    setChecking(true)
    setAttempt((n) => n + 1)
  }

  // .home scopes the page's own styles (home/home.css).
  return (
    <div className="home">
      <SkipLink />
      <SiteHeader />
      <main id="main">
        <Hero />
        <HowItWorks />
        <Team />
        <Promotion />
        <Instructors />
      </main>
      <SiteFooter health={health} checking={checking} onCheckAgain={checkAgain} />
    </div>
  )
}
