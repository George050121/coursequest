import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { demo } from './script'
import Storyboard from './Storyboard'

declare global {
  interface Window {
    demo?: { length: number; seek: (t: number) => void }
  }
}

// demo.html: the storyboard at ?t=<seconds>, and window.demo.seek(t) for the recorder, which
// draws the frame before it returns.
export default function DemoPage() {
  const [t, setT] = useState(() => Number(new URLSearchParams(location.search).get('t') ?? 0))
  useEffect(() => {
    window.demo = {
      length: demo.chapters[demo.chapters.length - 1].end,
      seek: (next) => flushSync(() => setT(next)),
    }
  }, [])
  return <Storyboard t={t} />
}
