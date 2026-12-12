import { useEffect, useState, type ReactNode } from 'react'
import Status from './Status'

// A wait for an AI answer: the hollow circle and what is happening, then the seconds since the
// wait began, so a long wait visibly moves on (nothing may animate, docs/design.md rule 7). The
// seconds follow the words on their line, and are hidden from screen readers: in a status region
// they would be read every second.
export default function Waiting({ children }: { children: ReactNode }) {
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <Status kind="checking">
      <span>
        {children}{' '}
        <span className="waiting-seconds" aria-hidden="true">
          {`${seconds} s`}
        </span>
      </span>
    </Status>
  )
}
