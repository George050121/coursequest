import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, sendChat, type ChatAgent, type ChatSource, type ChatTurn } from '../api'
import { busyText, inAMeeting, modelDidNotAnswer } from '../modelFailure'
import { problemText } from '../auth/messages'
import Avatar from '../components/Avatar'
import FormAlert from '../components/FormAlert'
import Waiting from '../components/Waiting'
import { ai, nb } from '../home/content'
import { inline } from './inline'

// Ask Maya (mentor) or Dev (teammate): POST /api/attempts/{id}/chat. The server keeps no chat,
// so each conversation is kept in this tab's session storage and its last turns go with every
// message. Chat is never graded (docs/design.md, rule 2), so nothing here is marked.

// replaced: the guard replaced the answer with the standard hint, and the screen says so.
type Line = { role: 'student' | 'agent'; content: string; sources?: ChatSource[]; replaced?: boolean }

const agents: Record<ChatAgent, { first: string; name: string; role: string; initials: string; about: string }> = {
  maya: {
    first: 'Maya',
    name: `Maya${nb}Okafor`,
    role: 'Mentor',
    initials: 'MO',
    // True in every mission: M3 has no fix to check for, but its replies are still checked.
    about: 'Explains ideas with her own examples. Code checks each reply before you see it.',
  },
  dev: {
    first: 'Dev',
    name: `Dev${nb}Kapoor`,
    role: 'Teammate',
    initials: 'DK',
    about: 'Knows where things are in the codebase, the logs and the tests.',
  },
}

const MAX_MESSAGE = 2000
const count = (n: number) => n.toLocaleString('en-US')
const HISTORY_TURNS = 8 // the most the server takes

const storageKey = (attemptId: number, agent: ChatAgent) => `coursequest.chat.${attemptId}.${agent}`

function load(attemptId: number, agent: ChatAgent): Line[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(attemptId, agent)) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function Sources({ sources }: { sources: ChatSource[] }) {
  return (
    <ul role="list" className="chat-sources">
      {sources.map((source, index) => (
        <li key={source.chunk_id}>
          <span className="source">
            [{index + 1}] From the course: {source.filename}
            {source.locator ? `, ${source.locator}` : ''}
          </span>
          {/* The server cuts each passage short for the prompt; on screen that is an ellipsis. */}
          <q>{source.excerpt.replace(/\s*\.\.\. \(truncated\)$/, '…')}</q>
        </li>
      ))}
    </ul>
  )
}

/** A code block's lines without the newline before its closing fence, and without the indent of
 * its opening fence (a block in a list item), as in CommonMark; but never more than the code's
 * own smallest indent, so code written at the margin keeps its indentation. */
function blockCode(code: string, indent: string): string {
  const lines = code.replace(/\n$/, '').split('\n')
  const lead = (line: string) => line.length - line.replace(/^[ \t]+/, '').length
  const strip = Math.min(indent.length, ...lines.filter((line) => line.trim()).map(lead))
  return lines.map((line) => line.slice(Math.min(strip, lead(line)))).join('\n')
}

/** An answer as the model wrote it, made readable: ``` blocks as code, # headings and **bold** as
 * bold, `code` in mono, * items as dashes, and [chunk N] as [n], the number of its source below.
 * Drawn as React elements, never as HTML. The stored line, and the history sent with the next
 * message, stay exactly as the model wrote them. */
function Answer({ text, sources = [] }: { text: string; sources?: ChatSource[] }) {
  const cited = text.replace(/[ \t]*\[\s*chunk\s+(\d+)[^\]]*\]/gi, (_match, id: string, at: number) => {
    const n = sources.findIndex((source) => source.chunk_id === Number(id))
    // A space keeps [n] apart from the word before it, but does not indent a line.
    const space = at === 0 || text[at - 1] === '\n' ? '' : ' '
    return n === -1 ? '' : `${space}[${n + 1}]`
  })
  return (
    <>
      {/* A code block opens with a line of its own: three or more backticks and a language name
          without backticks (as in CommonMark), so ```x``` in a sentence stays text, also at the
          start of a line. It ends with a line of at least as many backticks, or with just as many
          at the end of the last code line (more would take a backtick of the code); [n] after
          them stays as text below the block. A fence without its pair stays text, so the rest of
          the answer never turns into code. The split gives text, the opening fence's indent, its
          backticks, the code, text, and so on. */}
      {cited
        .split(/^([ \t]*)(`{3,})[^`\n]*\n([\s\S]*?)(?:^[ \t]*\2`*|\2)(?=(?:[ \t]*\[\d+\])*[ \t]*$)[ \t]*\n?/m)
        .map((part, index, parts) =>
          index % 4 === 1 || index % 4 === 2 ? null : index % 4 === 3 ? (
            <pre key={index} className="terminal">
              <code>{blockCode(part, parts[index - 2])}</code>
            </pre>
          ) : (
            <span key={index}>
              {inline(
                part
                  // A heading is already bold, so bold inside it is not marked twice.
                  .replace(/^#{1,6} +(.+)$/gm, (_line, heading: string) => `**${heading.replace(/\*\*/g, '')}**`)
                  .replace(/^(\s*)\* /gm, '$1- '),
              )}
            </span>
          ),
        )}
    </>
  )
}

export default function ChatPanel({ attemptId }: { attemptId: number }) {
  const [agent, setAgent] = useState<ChatAgent>('maya')
  const [lines, setLines] = useState<Record<ChatAgent, Line[]>>(() => ({
    maya: load(attemptId, 'maya'),
    dev: load(attemptId, 'dev'),
  }))
  // One message box per character, so a question that failed goes back to whoever was asked.
  const [drafts, setDrafts] = useState<Record<ChatAgent, string>>({ maya: '', dev: '' })
  // Who is answering, and who did not answer: the student may look at the other character
  // meanwhile, so neither is always the one on screen.
  const [busy, setBusy] = useState<ChatAgent | null>(null)
  const [problem, setProblem] = useState<{ agent: ChatAgent; text: string } | null>(null)
  // What is wrong with the message in the box on screen, if anything.
  const [fieldError, setFieldError] = useState<string | null>(null)
  const conversation = useRef<HTMLOListElement>(null)
  // What the conversation showed when it last scrolled; see the effect below.
  const shown = useRef<{ agent: ChatAgent; lines: Line[]; waiting: boolean; problem: unknown } | null>(null)
  const fieldId = useId()
  const who = agents[agent]
  const label = `${who.name}, ${ai(who.role)}`
  const draft = drafts[agent]

  useEffect(() => {
    for (const name of ['maya', 'dev'] as const) {
      sessionStorage.setItem(storageKey(attemptId, name), JSON.stringify(lines[name]))
    }
  }, [attemptId, lines])

  useEffect(() => {
    // Show the newest line. What scrolls is the conversation (a tall window) or the chat pane (a
    // short one, workspace.css), never the page: scrollIntoView scrolled the page too, so below
    // 1100 px, where the chat sits under the editor, opening a mission jumped to the chat. An
    // answer from the other character, while this one is shown, scrolls nothing.
    const now = { agent, lines: lines[agent], waiting: busy === agent, problem }
    const before = shown.current
    shown.current = now
    if (
      before &&
      before.agent === now.agent &&
      before.lines === now.lines &&
      before.waiting === now.waiting &&
      before.problem === now.problem
    ) {
      return
    }
    const list = conversation.current
    const box = [list, list?.closest('.ws-chat')].find((b) => b && b.scrollHeight > b.clientHeight)
    if (!list || !box) return
    box.scrollTop = box.scrollHeight
    // An answer taller than the box is shown from its first line, so it can be read from the top.
    // Only an answer: after the student's question, or a failed one, the wait or the alert below
    // stays in view.
    if (problem || now.lines.at(-1)?.role !== 'agent') return
    const last = [...list.querySelectorAll('.turn')].at(-1)
    const above = last ? last.getBoundingClientRect().top - box.getBoundingClientRect().top : 0
    if (above < 0) box.scrollTop += above
  }, [lines, agent, busy, problem])

  async function send(event: FormEvent) {
    event.preventDefault()
    const message = draft.trim()
    if (busy) return
    // A failed question comes back before what was typed meanwhile, so the box can hold more than
    // the server takes (422): say so here instead of sending it.
    const invalid = !message
      ? 'Write a message first.'
      : message.length > MAX_MESSAGE
        ? `The message can be at most ${count(MAX_MESSAGE)} characters; this one has ${count(message.length)}.`
        : null
    setFieldError(invalid)
    if (invalid) {
      // The student lands on the box to fix; the error is also an alert, because Enter sends
      // from the box, where focus already is.
      document.getElementById(fieldId)?.focus()
      return
    }
    setProblem(null)
    const asked = agent
    setBusy(asked)
    // A cut through an emoji would leave half of it, which the server cannot read (500).
    const history: ChatTurn[] = lines[asked]
      .slice(-HISTORY_TURNS)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE).replace(/[\uD800-\uDBFF]$/, '') }))
    setLines((all) => ({ ...all, [asked]: [...all[asked], { role: 'student', content: message }] }))
    setDrafts((all) => ({ ...all, [asked]: '' }))
    try {
      const answer = await sendChat(attemptId, { agent: asked, message, history })
      setLines((all) => ({
        ...all,
        [asked]: [
          ...all[asked],
          { role: 'agent', content: answer.reply, sources: answer.sources, replaced: answer.replaced || undefined },
        ],
      }))
    } catch (error) {
      // When the model did not answer (503, nginx's 504 or our deadline): "Maya is in a meeting,
      // try again in a minute." 429 is the backend's limit of messages a minute, in its words;
      // nginx's own 429 has no words, so it gets ours. The question goes back into the box of
      // whoever was asked, before anything the student typed there while waiting.
      const own = error instanceof ApiError && error.status === 429 ? error.detail : ''
      setProblem({
        agent: asked,
        text: modelDidNotAnswer(error)
          ? busyText(error, inAMeeting(agents[asked].first))
          : own || problemText(error, { 404: 'Chat is not available right now. Try again later.' }),
      })
      setLines((all) => ({ ...all, [asked]: all[asked].slice(0, -1) }))
      setDrafts((all) => ({ ...all, [asked]: all[asked].trim() ? `${message}\n\n${all[asked]}` : message }))
    } finally {
      setBusy(null)
    }
  }

  return (
    <aside className="ws-chat" aria-labelledby="chat-title">
      <h2 className="ws-heading" id="chat-title">
        Ask for help
      </h2>
      <div className="chat-choice" role="group" aria-label="Who to ask">
        {(Object.keys(agents) as ChatAgent[]).map((name) => (
          <button
            key={name}
            type="button"
            className="chat-choice-button"
            aria-pressed={agent === name}
            onClick={() => {
              setAgent(name)
              setProblem(null)
              // Each character has a box of its own, so an error about the other box goes.
              setFieldError(null)
            }}
          >
            <Avatar initials={agents[name].initials} />
            <span>
              <span className="chat-choice-name">{agents[name].name}</span>
              <span className="chat-choice-role">{ai(agents[name].role)}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="ws-note">
        {who.about} Chat is not graded.
      </p>

      <ol ref={conversation} className="ws-conversation" aria-label={`Conversation with ${label}`}>
        {lines[agent].length === 0 && (
          <li className="ws-conversation-empty">
            {agent === 'maya'
              ? 'Ask about an idea you are stuck on, or what to try next.'
              : 'Ask where something is, such as the search route or the tests for it.'}
          </li>
        )}
        {lines[agent].map((line, index) => (
          <li key={index} className={`turn turn-${line.role}`}>
            <p className="turn-who">{line.role === 'student' ? 'You' : label}</p>
            {line.role === 'student' ? (
              <p className="turn-line voice">{line.content}</p>
            ) : (
              <div className="turn-line">
                <Answer text={line.content} sources={line.sources} />
              </div>
            )}
            {line.sources && line.sources.length > 0 && <Sources sources={line.sources} />}
            {line.replaced && (
              <p className="ws-note turn-note">
                A safety check replaced {who.first}’s answer with this standard hint.
              </p>
            )}
          </li>
        ))}
      </ol>

      <form className="chat-form" onSubmit={send} noValidate>
        <p role="status" className="chat-busy">
          {busy && <Waiting>{`${agents[busy].name} is answering. This can take a minute; you can keep working.`}</Waiting>}
        </p>
        {problem && <FormAlert title={`No answer from ${agents[problem.agent].name}`}>{problem.text}</FormAlert>}
        <label className="field-label" htmlFor={fieldId}>
          Message to {who.name}
        </label>
        {fieldError && (
          <p className="field-error" id={`${fieldId}-error`} role="alert">
            <span className="visually-hidden">Error:</span> {fieldError}
          </p>
        )}
        <textarea
          id={fieldId}
          className="input chat-input"
          rows={3}
          maxLength={MAX_MESSAGE}
          value={draft}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${fieldId}-error` : undefined}
          onChange={(event) => {
            const text = event.target.value
            setDrafts((all) => ({ ...all, [agent]: text }))
          }}
          onKeyDown={(event) => {
            // Enter sends; Shift and Enter starts a new line. An Enter that ends an IME composition
            // only confirms the characters (Safari reports it as keyCode 229).
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <p className="form-actions">
          <button type="submit" className="button button-outline" aria-disabled={busy !== null}>
            Send
          </button>
          <span className="ws-note">Enter sends. Shift and Enter starts a new line.</span>
        </p>
      </form>
    </aside>
  )
}
