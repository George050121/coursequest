import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { demo } from './script'

// The student demo beside the sign-in, sign-up and join forms: the recorded video (no sound),
// a Pause button and the steps, each of which jumps to its part. The step being shown is
// marked as the video plays.
//
// Motion: the video plays by itself, muted and looping, only when the system does not ask for
// reduced motion; otherwise it waits on its first step until Play is pressed. Pause stops it
// at any time (WCAG 2.2.2). The steps, with one sentence each for screen readers, are the text
// version of the video (WCAG 1.2.1). The light or dark recording follows the system appearance.

const media = (query: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null)
const darkQuery = '(prefers-color-scheme: dark)'

function subscribeToAppearance(onChange: () => void) {
  const list = media(darkQuery)
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

const isDark = () => media(darkQuery)?.matches ?? false

// A jump lands just after a step's fade-in, so the frame shows the step, not a blank page.
const settle = 0.5

export default function DemoVideo() {
  const dark = useSyncExternalStore(subscribeToAppearance, isDark, () => false)
  const files = dark ? demo.files.dark : demo.files.light
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const labelId = useId()
  const descriptionId = useId()
  const stepsId = useId()

  useEffect(() => {
    const element = video.current
    if (!element || media('(prefers-reduced-motion: reduce)')?.matches) return
    // Below 900 px the aside is not shown: nothing is downloaded or played for nobody.
    if (element.checkVisibility && !element.checkVisibility()) return
    element.play()?.catch(() => {
      // A browser that blocks autoplay leaves the video on its poster; Play still works.
    })
  }, [files.video])

  const current = demo.chapters.findIndex((chapter) => time >= chapter.start && time < chapter.end)

  function toggle() {
    const element = video.current
    if (!element) return
    if (element.paused) element.play()?.catch(() => {})
    else element.pause()
  }

  function jump(start: number) {
    const element = video.current
    if (!element) return
    element.currentTime = start + settle
    setTime(start + settle)
  }

  return (
    <figure className="exhibit demo" aria-labelledby={labelId} aria-describedby={descriptionId}>
      <div className="sheet demo-sheet">
        <div className="sheet-bar">
          <p>
            <strong id={labelId}>{demo.label}</strong>
          </p>
          <p>{demo.length}</p>
        </div>
        <video
          ref={video}
          className="demo-video"
          src={files.video}
          poster={files.poster}
          width={demo.width}
          height={demo.height}
          muted
          loop
          playsInline
          preload="none"
          aria-labelledby={labelId}
          aria-describedby={`${descriptionId} ${stepsId}`}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        />
      </div>
      <p id={descriptionId} className="visually-hidden">
        {demo.description}
      </p>
      <div className="demo-controls">
        <button type="button" className="button button-outline demo-toggle" onClick={toggle}>
          {playing ? 'Pause' : 'Play'}{' '}
          <span className="visually-hidden">demo</span>
        </button>
      </div>
      <ol id={stepsId} className="demo-steps" role="list" aria-label="Steps in the demo">
        {demo.chapters.map((chapter, index) => (
          <li key={chapter.id}>
            <button
              type="button"
              className="demo-step"
              aria-current={index === current ? 'step' : undefined}
              aria-describedby={`${stepsId}-${chapter.id}`}
              onClick={() => jump(chapter.start)}
            >
              {/* The list numbers the steps for screen readers; the button is named by its title. */}
              <span className="demo-step-number" aria-hidden="true">
                {index + 1}
              </span>
              <span>{chapter.title}</span>
            </button>
            <span id={`${stepsId}-${chapter.id}`} className="visually-hidden">
              {chapter.text}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  )
}
