import { useEffect, useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, finishDesignReview, sendDesignMessage, type Attempt, type DesignTurn } from '../api'
import { modelDidNotAnswer } from '../modelFailure'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Status from '../components/Status'
import Waiting from '../components/Waiting'
import { ai, nb, nbh } from '../home/content'

// Screen 5, the M3 design review, as a tab beside the ticket: the student writes a proposal
// (POST /api/attempts/{id}/design-review), Rosa asks up to three follow-up questions, one per
// answer, and Finish sends the whole conversation for the review (.../design-review/finish).
// The conversation comes back with the attempt, so a reload shows it. The text being written is
// kept in this tab's session storage until it is sent. Only the student's lines are in the voice
// face; nothing is marked until the review has checked the quotes.

const MAX_MESSAGE = 2000

const storageKey = (attemptId: number) => `coursequest.design.${attemptId}`

const followUp = (n: number) => `follow${nbh}up${nb}${n}`

type Busy = 'send' | 'finish' | null

export default function DesignReview({ attempt }: { attempt: Attempt }) {
  const navigate = useNavigate()
  const fieldId = useId()
  const [turns, setTurns] = useState<DesignTurn[]>(attempt.conversation ?? [])
  const [left, setLeft] = useState(attempt.follow_ups_left ?? 0)
  // Rosa has no more questions once every follow-up is asked and answered. The server says done
  // only then, so this agrees with reply.done after a reload.
  const [done, setDone] = useState(
    (attempt.follow_ups_left ?? 0) === 0 && attempt.conversation?.at(-1)?.role === 'student',
  )
  const [draft, setDraft] = useState(() => sessionStorage.getItem(storageKey(attempt.id)) ?? '')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null)

  useEffect(() => {
    sessionStorage.setItem(storageKey(attempt.id), draft)
  }, [attempt.id, draft])

  const wrote = turns.some((turn) => turn.role === 'student')
  const asked = turns.filter((turn) => turn.role === 'rosa').length
  const waitingForAnswer = turns.at(-1)?.role === 'rosa'
  const label = !wrote
    ? 'Your proposal'
    : waitingForAnswer
      ? `Your answer to ${followUp(asked)}`
      : 'Anything to add'

  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const message = draft.trim()
    if (!message) {
      setMissing(true)
      document.getElementById(fieldId)?.focus()
      return
    }
    setMissing(false)
    setProblem(null)
    setBusy('send')
    try {
      const reply = await sendDesignMessage(attempt.id, message)
      setTurns((list) => [
        ...list,
        { role: 'student', content: message },
        ...(reply.question ? [{ role: 'rosa' as const, content: reply.question }] : []),
      ])
      setLeft(reply.follow_ups_left)
      setDone(reply.done)
      setDraft('')
    } catch (error) {
      if (modelDidNotAnswer(error) && !(error instanceof ApiError && error.status === 503)) {
        // No answer in time: the server may still have saved the message and Rosa's question.
        setProblem({
          title: 'Rosa did not answer in time',
          text: 'Your message may have arrived. Reload the page to see the conversation before you send it again.',
        })
        return
      }
      const own = error instanceof ApiError && [409, 422, 503].includes(error.status) ? error.detail : ''
      setProblem({ title: 'Rosa did not get your message', text: own || problemText(error) })
    } finally {
      setBusy(null)
    }
  }

  async function finish() {
    if (busy) return
    setProblem(null)
    setBusy('finish')
    try {
      await finishDesignReview(attempt.id)
      sessionStorage.removeItem(storageKey(attempt.id))
      navigate(`/attempts/${attempt.id}`)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1
      if (modelDidNotAnswer(error)) {
        // The server saved the conversation before asking Rosa. The review screen shows the
        // review if it came after all, or offers to ask Rosa again.
        navigate(`/attempts/${attempt.id}`)
        return
      }
      const own = error instanceof ApiError && status === 409 ? error.detail : ''
      setProblem({ title: 'The design review was not sent', text: own || problemText(error) })
      setBusy(null)
    }
  }

  return (
    <article className="ws-design" aria-labelledby="design-title">
      <h2 className="ws-heading" id="design-title">
        Design review with {ai('Rosa')}
      </h2>
      <p className="ws-note">
        Write your proposal, then answer Rosa’s follow-up questions, up to three. Rosa reviews the whole conversation,
        so answer them as you would in a real review. Chat with Maya and Dev is not part of it.
      </p>

      {turns.length > 0 && (
        <ol className="chat ws-design-chat" aria-label="The design review so far">
          {turns.map((turn, index) => {
            const number = turns.slice(0, index + 1).filter((t) => t.role === 'rosa').length
            return (
              <li key={index}>
                <span className="chat-who">{turn.role === 'student' ? 'You' : `Rosa, ${followUp(number)}`}</span>
                <p className={turn.role === 'student' ? 'chat-line voice ws-design-line' : 'chat-line ws-design-line'}>
                  {turn.content}
                </p>
              </li>
            )
          })}
        </ol>
      )}

      {problem && <FormAlert title={problem.title}>{problem.text}</FormAlert>}

      {done ? (
        <div className="ws-design-done">
          <p>
            <Status kind="ok">Rosa has no more questions.</Status>
          </p>
          <p className="form-actions">
            <button type="button" className="button" aria-disabled={busy !== null} onClick={finish}>
              Finish and get the review
            </button>
          </p>
        </div>
      ) : (
        <form className="form ws-design-form" onSubmit={send} noValidate>
          <div className="field">
            <label className="field-label" htmlFor={fieldId}>
              {label}
            </label>
            <p className="field-hint" id={`${fieldId}-hint`}>
              {!wrote
                ? 'The problem, with numbers and where they come from; what you would change; what else you considered, and why you chose this.'
                : `Rosa can ask ${left} more follow-up ${left === 1 ? 'question' : 'questions'}.`}
            </p>
            {missing && (
              <p className="field-error" id={`${fieldId}-error`}>
                <span className="visually-hidden">Error:</span> {!wrote ? 'Write your proposal first.' : 'Write your answer first.'}
              </p>
            )}
            <textarea
              id={fieldId}
              className="input ws-design-text"
              rows={wrote ? 5 : 10}
              maxLength={MAX_MESSAGE}
              value={draft}
              aria-invalid={missing || undefined}
              aria-describedby={`${fieldId}-hint${missing ? ` ${fieldId}-error` : ''}`}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          <p className="form-actions">
            <button type="submit" className="button" aria-disabled={busy !== null}>
              {!wrote ? 'Send your proposal' : 'Send your answer'}
            </button>
            {wrote && (
              <button type="button" className="button button-outline" aria-disabled={busy !== null} onClick={finish}>
                Finish and get the review
              </button>
            )}
          </p>
        </form>
      )}

      <p className="form-busy" role="status">
        {busy === 'send' && <Waiting>Waiting for Rosa’s question…</Waiting>}
        {busy === 'finish' && <Waiting>Rosa is reviewing the whole conversation. This can take a minute…</Waiting>}
      </p>
      {wrote && !done && (
        <p className="ws-note ws-design-finish-note">
          You can finish at any time. Once you finish, the conversation is fixed and Rosa reviews it.
        </p>
      )}
    </article>
  )
}
