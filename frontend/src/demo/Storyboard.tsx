import type { ReactNode } from 'react'
import Avatar from '../components/Avatar'
import Evidence from '../components/Evidence'
import Status from '../components/Status'
import { ai } from '../home/content'
import { demo, scenes } from './script'

// The demo video, drawn for one moment `t` (seconds from the start). Nothing here runs on a
// timer: scripts/record-demo.py sets t once per frame and takes a screenshot, so every frame is
// exact and the video is the same each time it is recorded. Only demo.html shows this; the app
// plays the recorded video (DemoVideo).

/** The part of `text` typed by time t, starting at `from`, at `perSecond` characters a second. */
function typed(text: string, t: number, from: number, perSecond: number) {
  const count = Math.max(0, Math.floor((t - from) * perSecond))
  return text.slice(0, count)
}

const after = (t: number, at: number) => t >= at

// Fades a scene in over its first 0.35 s and out over its last 0.35 s.
function fade(t: number, start: number, end: number) {
  return Math.max(0, Math.min(1, (t - start) / 0.35, (end - t) / 0.35))
}

// A caret that blinks twice a second while a field has focus.
const Caret = ({ t }: { t: number }) => (t % 1 < 0.5 ? <span className="story-caret" aria-hidden="true" /> : null)

export default function Storyboard({ t }: { t: number }) {
  const index = demo.chapters.findIndex((chapter) => t >= chapter.start && t < chapter.end)
  const chapter = demo.chapters[index === -1 ? demo.chapters.length - 1 : index]
  const local = t - chapter.start
  const scene: Record<string, ReactNode> = {
    join: <Join t={local} />,
    ticket: <Ticket t={local} />,
    mentor: <Mentor t={local} />,
    tests: <Tests t={local} />,
    'pull-request': <PullRequest t={local} />,
    review: <Review t={local} />,
    promotion: <Promotion t={local} />,
  }
  return (
    <div className="storyboard" style={{ width: demo.width, height: demo.height }}>
      <div className="story" style={{ opacity: fade(t, chapter.start, chapter.end) }}>
        <header className="story-head">
          <p className="story-step">
            Step {demo.chapters.indexOf(chapter) + 1} of {demo.chapters.length}
          </p>
          <h1 className="story-title">{chapter.title}</h1>
          <p className="story-text">{chapter.text}</p>
        </header>
        <div className="story-stage">{scene[chapter.id]}</div>
      </div>
    </div>
  )
}

// A button that is clicked at `at`: pressed for a fifth of a second.
function Press({ t, at, children, outline = false }: { t: number; at: number; children: ReactNode; outline?: boolean }) {
  const pressed = t >= at && t < at + 0.2
  return (
    <span
      className={[
        'button',
        outline ? 'button-outline' : '',
        'story-button',
        pressed ? 'story-pressed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </span>
  )
}

function Join({ t }: { t: number }) {
  const { label, code, button, joined } = scenes.join
  const value = typed(code, t, 0.8, 4.5)
  return (
    <div className="story-form">
      <p className="field-label">{label}</p>
      <p className={after(t, 3) ? 'input input-code story-input' : 'input input-code story-input story-focus'}>
        {value}
        {!after(t, 3) && <Caret t={t} />}
      </p>
      <p className="story-actions">
        <Press t={t} at={3}>
          {button}
        </Press>
      </p>
      {after(t, 3.6) && (
        <p className="story-result">
          <Status kind="ok">{joined}</Status>
        </p>
      )}
    </div>
  )
}

function Ticket({ t }: { t: number }) {
  const { ticket } = scenes
  return (
    <div className="sheet">
      <div className="sheet-bar">
        <p>
          {ticket.project}
          {ticket.separator}
          <span className="mono">{ticket.id}</span>
        </p>
        <p className="tags">
          {ticket.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </p>
      </div>
      <div className="sheet-body">
        <p className="sheet-title">{ticket.title}</p>
        <p className="voice story-quote">{ticket.customer}</p>
        {after(t, 2.2) && (
          <>
            <p className="sheet-label">{ticket.handoffLabel}</p>
            <p className="voice story-quote">
              {ticket.handoff.before}
              <code>{ticket.handoff.code}</code>
              {ticket.handoff.after}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function Mentor({ t }: { t: number }) {
  const { mentor } = scenes
  const sent = after(t, 2.6)
  const draft = sent ? '' : typed(mentor.question, t, 0.6, 18)
  return (
    <div className="sheet story-chat">
      <div className="sheet-bar">
        <p>{mentor.with}</p>
      </div>
      <div className="sheet-body">
        <ol className="chat" role="list">
          {sent && (
            <li>
              <span className="chat-who">You</span>
              <p className="chat-line voice">{mentor.question}</p>
            </li>
          )}
          {after(t, 4) && (
            <li>
              <span className="chat-who">Maya</span>
              <p className="chat-line">{mentor.answer}</p>
            </li>
          )}
        </ol>
        {sent && !after(t, 4) && <p className="story-typing">{mentor.typing}</p>}
        <div className="story-composer">
          <p className={sent ? 'input story-input' : 'input story-input story-focus'}>
            {draft || <span className="story-placeholder">{mentor.placeholder}</span>}
            {!sent && draft && <Caret t={t} />}
          </p>
          <Press t={t} at={2.4} outline>
            {mentor.send}
          </Press>
        </div>
      </div>
    </div>
  )
}

function Tests({ t }: { t: number }) {
  const { label, run, running, result } = scenes.tests
  const command = typed(run.command, t, 0.5, 14)
  return (
    <div className="story-tests">
      <p className="sheet-label">{label}</p>
      <pre className="terminal story-terminal">
        <code>
          <span className="prompt">{command}</span>
          {!after(t, 2.2) && <Caret t={t} />}
          {after(t, 2.2) && !after(t, 3.4) && `\n${running}`}
          {after(t, 3.4) && (
            <>
              {'\n'}
              <span className="fail">{run.failed}</span>
              {run.separator}
              <span className="pass">{run.passed}</span>
              {run.time}
            </>
          )}
        </code>
      </pre>
      {after(t, 3.4) && (
        <p className="story-result">
          <Status kind="bad">{result}</Status>
        </p>
      )}
    </div>
  )
}

function PullRequest({ t }: { t: number }) {
  const pr = scenes.pullRequest
  const title = typed(pr.title, t, 0.4, 30)
  const description = typed(pr.description, t, 1.6, 26)
  const typingDescription = after(t, 1.6) && description.length < pr.description.length
  return (
    <div className="sheet">
      <div className="sheet-bar">
        <p>
          <strong>{pr.bar}</strong>
        </p>
        <p>{pr.project}</p>
      </div>
      <div className="sheet-body story-pr">
        <p className="field-label">{pr.titleLabel}</p>
        <p className="input story-input">{title}</p>
        <p className="field-label story-gap">{pr.descriptionLabel}</p>
        <p className={typingDescription ? 'input story-input story-area story-focus' : 'input story-input story-area'}>
          <span className="voice">{description}</span>
          {typingDescription && <Caret t={t} />}
        </p>
        <p className="story-actions story-row">
          <Press t={t} at={5.4}>
            {pr.button}
          </Press>
          {after(t, 5.8) && <Status kind="waiting">{pr.sent}</Status>}
        </p>
      </div>
    </div>
  )
}

function Review({ t }: { t: number }) {
  const { review } = scenes
  const rows = review.items.slice(0, 2)
  return (
    <div className="sheet">
      <div className="sheet-bar">
        <p>
          <span className="mono">{review.ticket}</span>
          {' '}
          {review.title}
        </p>
        <p>
          <strong>{review.kind}</strong>
        </p>
      </div>
      <div className="sheet-body story-review">
        <div className="byline">
          <Avatar initials={review.reviewer.initials} />
          <p className="byline-who">
            <strong>{review.reviewer.name}</strong>
            <span>{ai(review.reviewer.role)}</span>
          </p>
          {after(t, 0.6) && (
            <p>
              <Status kind="ok">{review.verdict}</Status>
            </p>
          )}
        </div>
        {rows.map(
          (row, i) =>
            after(t, 1.2 + i * 1.4) && (
              <div key={row.label} className="story-score">
                <p className="story-score-head">
                  <span>{row.label}</span>
                  <span className="tabular">{row.score}</span>
                </p>
                <p className="story-evidence">
                  <Evidence value={row.evidence} />
                </p>
              </div>
            ),
        )}
        {after(t, 4) && (
          <p className="story-total">
            <span>{review.total.label}</span>
            <span>
              <span className="story-total-value">{review.total.value}</span> {review.total.unit}
            </span>
          </p>
        )}
      </div>
    </div>
  )
}

function Promotion({ t }: { t: number }) {
  const { promotion } = scenes
  return (
    <div className="sheet">
      <div className="sheet-bar">
        <p>
          <strong>{promotion.name}</strong>
        </p>
        <p>{promotion.student}</p>
      </div>
      <div className="sheet-body">
        <p className="sheet-title">{promotion.title}</p>
        <p className="sheet-label">{promotion.rule.caption}</p>
        <ul className="story-rules" role="list">
          {promotion.rule.rows.map(
            (row, i) =>
              after(t, 0.8 + i * 0.6) && (
                <li key={row.label}>
                  <span>
                    {row.label}
                    {'evidence' in row && <span className="story-rule-note">{row.evidence}</span>}
                  </span>
                  <Status kind="ok">{promotion.rule.met}</Status>
                </li>
              ),
          )}
        </ul>
      </div>
    </div>
  )
}
