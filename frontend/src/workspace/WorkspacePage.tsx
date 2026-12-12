import type { EditorState } from '@codemirror/state'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  ApiError,
  listMissions,
  readFile,
  saveFile,
  startAttempt,
  type Attempt,
  type AttemptFile,
  type Mission,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Icon from '../components/Icon'
import Status from '../components/Status'
import { ai, nb } from '../home/content'
import Brief from './Brief'
import ChatPanel from './ChatPanel'
import CodeEditor from './CodeEditor'
import DesignReview from './DesignReview'
import Files from './Files'
import PullRequest from './PullRequest'
import TestsPanel from './TestsPanel'
import './workspace.css'

// Screen 3, the mission workspace (docs/spec.md, Screens): the ticket, the files and logs, the
// editor, the visible tests, Maya and Dev, and what Rosa will look for. Opening the page starts
// the mission or returns the attempt in progress (POST .../attempts), so a reload comes back to
// the same work. Edits save by themselves a second after typing stops, on Ctrl or Cmd and S, and
// before the tests run.

const TICKET = 'ticket' // the tab that shows the ticket; file tabs are paths
const PULL_REQUEST = 'pull-request' // the pull-request form (M1, M2)
const DESIGN_REVIEW = 'design-review' // the design review with Rosa (M3)
const SAVE_DELAY_MS = 1000

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; attempt: Attempt; mission: Mission | null }

export default function WorkspacePage() {
  const { courseId = '', key = '' } = useParams()
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      startAttempt(Number(courseId), key),
      // The rubric is a help, not a need: without it the workspace still works.
      listMissions().catch(() => [] as Mission[]),
    ]).then(
      ([attempt, missions]) =>
        !cancelled &&
        setLoaded({ status: 'ready', attempt, mission: missions.find((m) => m.key === attempt.mission_key) ?? null }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [courseId, key, tries])

  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Opening the mission…</Status>
      </div>
    )
  }
  if (loaded.status === 'error') {
    const status = loaded.error instanceof ApiError ? loaded.error.status : -1
    // 409 is a mission that has not opened yet ("M3 opens after you pass M2.").
    const detail = status === 409 && loaded.error instanceof ApiError ? loaded.error.detail : ''
    return (
      <div className="wrap app-page">
        <FormAlert title={status === 409 ? 'This mission is not open yet' : 'Could not open the mission'}>
          {detail ||
            problemText(loaded.error, { 404: 'There is no such mission in this course, or you have not joined it.' })}
        </FormAlert>
        <p className="form-actions">
          {status !== 409 && status !== 404 && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setLoaded({ status: 'loading' })
                setTries((n) => n + 1)
              }}
            >
              Try again
            </button>
          )}
          <Link className="text-link" to="/courses">
            Back to your courses
          </Link>
        </p>
      </div>
    )
  }
  return <Workspace key={loaded.attempt.id} attempt={loaded.attempt} mission={loaded.mission} />
}

type Doc = { status: 'loading' } | { status: 'ready'; content: string; editable: boolean } | { status: 'error'; message: string }
type Save = { state: 'saving' } | { state: 'saved' } | { state: 'error'; message: string }

function saveProblem(error: unknown): string {
  const status = error instanceof ApiError ? error.status : -1
  if ([403, 409, 422].includes(status) && error instanceof ApiError && error.detail) return error.detail
  return problemText(error)
}

function Workspace({ attempt, mission }: { attempt: Attempt; mission: Mission | null }) {
  const title = mission ? `${mission.ticket} ${mission.title}` : attempt.mission_key
  usePageTitle(title)
  const [files, setFiles] = useState<AttemptFile[]>(attempt.files)
  // A mission with files to change ends in a pull request, and M3 in a design review; that tab
  // stays next to the ticket.
  const design = attempt.follow_ups_left != null || mission?.kind === 'design_review'
  const canOpenPr = !design && attempt.mission_key !== 'M3' && attempt.files.some((file) => file.editable)
  const [tabs, setTabs] = useState<string[]>(
    design ? [TICKET, DESIGN_REVIEW] : canOpenPr ? [TICKET, PULL_REQUEST] : [TICKET],
  )
  const [current, setCurrent] = useState(TICKET)
  const [docs, setDocs] = useState<Record<string, Doc>>({})
  const [saves, setSaves] = useState<Record<string, Save>>({})
  const drafts = useRef(new Map<string, string>())
  const timers = useRef(new Map<string, number>())
  const inFlight = useRef(new Map<string, Promise<boolean>>())
  // Each opened file's editor state: its text, undo history and cursor. The editor unmounts
  // whenever the ticket, the pull request or a file still loading is shown, so the states live
  // here. Otherwise a file came back with the text it had when it was first opened, and typing
  // saved that text over the student's work.
  const editorStates = useRef(new Map<string, EditorState>())

  const open = useCallback(
    (path: string) => {
      setTabs((list) => (list.includes(path) ? list : [...list, path]))
      setCurrent(path)
      if (path === TICKET || path === PULL_REQUEST || path === DESIGN_REVIEW) return
      // A file that is open or loading is not read again; one that failed to open is.
      if (docs[path] && docs[path].status !== 'error') return
      setDocs((all) => ({ ...all, [path]: { status: 'loading' } }))
      readFile(attempt.id, path).then(
        (file) => setDocs((all) => ({ ...all, [path]: { status: 'ready', content: file.content, editable: file.editable } })),
        (error: unknown) => setDocs((all) => ({ ...all, [path]: { status: 'error', message: problemText(error) } })),
      )
    },
    [attempt.id, docs],
  )

  const save = useCallback(
    async (path: string): Promise<boolean> => {
      window.clearTimeout(timers.current.get(path))
      timers.current.delete(path)
      // One save per file at a time; a later edit waits for it, then saves its own text.
      const earlier = inFlight.current.get(path)
      if (earlier) await earlier
      const content = drafts.current.get(path)
      // Nothing left to save: another call took the newer text meanwhile. Wait for its save too,
      // so the tests or the review that come next see the newest text.
      if (content === undefined) return (await inFlight.current.get(path)) ?? true
      drafts.current.delete(path)
      setSaves((all) => ({ ...all, [path]: { state: 'saving' } }))
      const done = saveFile(attempt.id, path, content).then(
        (file) => {
          setFiles((list) => list.map((f) => (f.path === path ? { ...f, changed: file.changed } : f)))
          if (!drafts.current.has(path)) setSaves((all) => ({ ...all, [path]: { state: 'saved' } }))
          return true
        },
        (error: unknown) => {
          if (!drafts.current.has(path)) drafts.current.set(path, content)
          setSaves((all) => ({ ...all, [path]: { state: 'error', message: saveProblem(error) } }))
          return false
        },
      )
      inFlight.current.set(path, done)
      const ok = await done
      inFlight.current.delete(path)
      return ok
    },
    [attempt.id],
  )

  const saveAll = useCallback(async () => {
    const paths = new Set([...drafts.current.keys(), ...inFlight.current.keys()])
    const results = await Promise.all([...paths].map((path) => save(path)))
    return results.every(Boolean)
  }, [save])

  const edited = useCallback(
    (path: string, content: string) => {
      drafts.current.set(path, content)
      window.clearTimeout(timers.current.get(path))
      timers.current.set(
        path,
        window.setTimeout(() => void save(path), SAVE_DELAY_MS),
      )
    },
    [save],
  )

  // Leaving with changes not yet saved: the browser asks first.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (drafts.current.size > 0 || inFlight.current.size > 0) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  function close(path: string) {
    if (drafts.current.has(path)) void save(path)
    const index = tabs.indexOf(path)
    const rest = tabs.filter((tab) => tab !== path)
    setTabs(rest)
    if (current === path) setCurrent(rest[Math.max(0, index - 1)] ?? TICKET)
  }

  const fixedTab = (tab: string) => tab === TICKET || tab === PULL_REQUEST || tab === DESIGN_REVIEW
  const doc = fixedTab(current) ? null : docs[current]
  const failed = Object.entries(saves).filter(([, s]) => s.state === 'error') as [string, Extract<Save, { state: 'error' }>][]
  const saving = Object.values(saves).some((s) => s.state === 'saving')
  const anySaved = Object.values(saves).some((s) => s.state === 'saved')
  const canRun = attempt.mission_key !== 'M3' && files.some((file) => file.editable)
  const minutes = mission?.expected_minutes

  return (
    <div className="workspace">
      <header className="ws-bar">
        <div className="ws-title">
          <p className="ws-ids">
            <span className="tag">{attempt.mission_key}</span>
            {mission?.ticket && <span className="mono">{mission.ticket}</span>}
          </p>
          <h1>{mission?.title ?? 'Mission'}</h1>
        </div>
        {minutes && (
          <p className="ws-time">
            Expected time: about {minutes}
            {nb}minutes
          </p>
        )}
        <p className="ws-save" role="status">
          {saving ? (
            <Status kind="checking">Saving…</Status>
          ) : failed.length > 0 ? (
            <Status kind="bad">Not saved</Status>
          ) : anySaved ? (
            <Status kind="ok">All changes saved</Status>
          ) : (
            <span className="ws-note">Changes save as you type.</span>
          )}
        </p>
      </header>

      <div className="ws-body">
        <div className="ws-side">
          <Files
            files={files}
            current={current}
            onOpen={open}
            between={mission && <Rubric mission={mission} design={design} />}
          />
        </div>

        <section className="ws-main" aria-label="Editor and tests">
          <div className="ws-tabs" role="list" aria-label="Open">
            {tabs.map((tab) => (
              <div role="listitem" key={tab} className="ws-tab" data-current={tab === current || undefined}>
                <button
                  type="button"
                  className="ws-tab-open mono"
                  aria-current={tab === current ? 'true' : undefined}
                  // open() also reads a file again that failed to open.
                  onClick={() => open(tab)}
                >
                  {tab === TICKET
                    ? 'Ticket'
                    : tab === PULL_REQUEST
                      ? 'Pull request'
                      : tab === DESIGN_REVIEW
                        ? 'Design review'
                        : tab.split('/').pop()}
                </button>
                {!fixedTab(tab) && (
                  <button
                    type="button"
                    className="ws-tab-close"
                    aria-label={`Close ${tab}`}
                    onClick={() => close(tab)}
                  >
                    <Icon name="x" size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>

          {failed.map(([path, problem]) => (
            <div key={path} className="ws-save-problem">
              <FormAlert title={`Could not save ${path}`}>
                {problem.message}{' '}
                <button type="button" className="text-link" onClick={() => void save(path)}>
                  Save again
                </button>
              </FormAlert>
            </div>
          ))}

          <div className="ws-doc">
            {/* The pull request and the design review stay mounted while another tab is shown.
                Each starts from the attempt as the page loaded it, so a remount would drop the
                conversation sent since then, or hide a wait for Rosa still in progress and offer
                to send the pull request again. */}
            {canOpenPr && (
              <div hidden={current !== PULL_REQUEST}>
                <PullRequest attempt={attempt} beforeSubmit={saveAll} />
              </div>
            )}
            {design && (
              <div hidden={current !== DESIGN_REVIEW}>
                <DesignReview attempt={attempt} />
              </div>
            )}
            {current === PULL_REQUEST || current === DESIGN_REVIEW ? null : current === TICKET ? (
              <article className="ws-ticket" aria-labelledby="ticket-title">
                <h2 className="ws-heading" id="ticket-title">
                  Ticket {mission?.ticket}
                </h2>
                <Brief markdown={attempt.brief} />
              </article>
            ) : doc?.status === 'ready' ? (
              <>
                <p className="ws-path">
                  <span className="mono">{current}</span>
                  <span className="ws-note">{doc.editable ? 'You can change this file.' : 'Read-only.'}</span>
                </p>
                <CodeEditor
                  path={current}
                  initial={doc.content}
                  readOnly={!doc.editable}
                  statesRef={editorStates}
                  onChange={edited}
                  onSave={() => void saveAll()}
                />
                <p className="ws-note" id="editor-keys">
                  Ctrl or Cmd and F searches. Tab indents; press Escape, then Tab, to leave the editor.
                </p>
              </>
            ) : doc?.status === 'error' ? (
              <FormAlert title={`Could not open ${current}`}>{doc.message}</FormAlert>
            ) : (
              <p role="status">
                <Status kind="checking">Opening {current}…</Status>
              </p>
            )}
          </div>

          {/* The design review has no tests, so its conversation gets the whole pane. */}
          {!design && (
            <TestsPanel
              attemptId={attempt.id}
              initial={attempt.test_results.visible}
              beforeRun={saveAll}
              canRun={canRun}
            />
          )}
        </section>

        <ChatPanel attemptId={attempt.id} />
      </div>
    </div>
  )
}

function Rubric({ mission, design }: { mission: Mission; design: boolean }) {
  return (
    <section className="ws-rubric" aria-labelledby="rubric-title">
      <h2 className="ws-heading" id="rubric-title">
        What {ai('Rosa')} looks for
      </h2>
      <ol className="rubric-list">
        {mission.rubric.map((item) => (
          <li key={item.key}>
            {item.label}
            {item.source === 'hidden_tests' && <span className="ws-note"> Checked by hidden tests.</span>}
          </li>
        ))}
      </ol>
      <p className="ws-note">
        {design
          ? 'Rosa reviews your design review, the proposal and your answers, not this chat.'
          : 'Rosa reviews your pull request and your latest test results, not this chat.'}
      </p>
    </section>
  )
}
