import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import App from '../App'
import type { Attempt, Mission, Review } from '../api'
import {
  course,
  fakeServer,
  gatewayTimeout,
  never,
  student,
  timedOut,
  type Reply,
} from '../testing/fakeServer'

// Screen 5, the M3 design review: a tab in the workspace, then the review screen, against a fake
// backend.

beforeAll(() => Promise.all([import('./WorkspacePage'), import('../review/ReviewPage')]), 60_000)

const nb = ' '
const nbh = '‑'
const ATTEMPT = '/api/attempts/31'
const START = `POST /api/courses/${course.id}/missions/M3/attempts`
const TURN = `POST ${ATTEMPT}/design-review`
const FINISH = `POST ${ATTEMPT}/design-review/finish`

const m3: Mission = {
  key: 'M3',
  ticket: '',
  title: 'Design review: Search is slow',
  kind: 'design_review',
  expected_minutes: 45,
  rubric: [
    { key: 'measured', label: 'Measured the problem before solving it', source: 'review', skill: null },
    { key: 'follow_ups', label: 'Answered follow-ups with evidence', source: 'review', skill: null },
  ],
}

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 31,
    course_id: course.id,
    mission_key: 'M3',
    status: 'in_progress',
    brief: '# Design review\n\nWrite a short design proposal.\n',
    files: [{ path: 'dashboards/search-latency.txt', editable: false, changed: false }],
    test_results: { visible: null, hidden: null, starting_code: null },
    pr_title: null,
    pr_description: null,
    reviews: [],
    created_at: '2026-12-02T18:00:00Z',
    submitted_at: null,
    conversation: [],
    follow_ups_left: 3,
    ...overrides,
  }
}

const review: Review = {
  id: 50,
  model: 'gemini-2.5-flash',
  average: 4,
  passed: true,
  created_at: '2026-12-02T18:30:00Z',
  items: [
    { key: 'measured', score: 4, evidence: 'p95 is 1.8 s', comment: 'Numbers with their source.', override: null },
    { key: 'follow_ups', score: 4, evidence: 'the dashboard shows it', comment: 'Direct answers.', override: null },
  ],
  revisit: [],
  flag: null,
}

function server(routes: Record<string, Reply | ((body: unknown) => Reply | Promise<Reply>)> = {}) {
  return fakeServer({
    'GET /api/auth/me': { status: 200, body: student },
    'GET /api/missions': { status: 200, body: [m3] },
    [START]: { status: 200, body: attempt() },
    ...routes,
  })
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function renderAt(path = `/courses/${course.id}/missions/M3`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  )
}

// The chat panel beside it has its own text box, so look inside the design review.
const designTab = () => within(document.querySelector<HTMLElement>('.ws-design')!)

const inks = () =>
  [...document.querySelectorAll('.ws-design button.button:not(.button-outline)')].map((ink) => ink.textContent)

async function openDesignTab() {
  await screen.findByRole('heading', { level: 1, name: m3.title })
  fireEvent.click(screen.getByRole('button', { name: 'Design review' }))
  return screen.findByRole('heading', { name: /Design review with Rosa/ })
}

afterEach(() => sessionStorage.clear())

describe('The design review tab', () => {
  it('sits beside the ticket instead of a pull request, and starts with the proposal', async () => {
    server()
    renderAt()
    await screen.findByRole('heading', { level: 1, name: m3.title })
    const tabs = screen.getByRole('list', { name: 'Open' })
    expect(within(tabs).getAllByRole('button').map((tab) => tab.textContent)).toEqual(['Ticket', 'Design review'])
    expect(screen.getByText(/Rosa reviews your design review/)).toBeInTheDocument()
    // No tests in a design review, so no tests panel either.
    expect(screen.queryByRole('heading', { name: 'Tests' })).toBeNull()

    const heading = await openDesignTab()
    expect(heading.textContent).toContain(`Rosa${nb}(AI)`)
    expect(screen.getByLabelText('Your proposal')).toBeInTheDocument()
    expect(inks()).toEqual(['Send your proposal'])
    // Nothing to finish before the proposal is written.
    expect(screen.queryByRole('button', { name: 'Finish and get the review' })).toBeNull()
  })

  it('asks for the proposal before sending anything', async () => {
    const api = server()
    renderAt()
    await openDesignTab()
    fireEvent.click(screen.getByRole('button', { name: 'Send your proposal' }))
    expect(screen.getByText('Write your proposal first.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your proposal')).toHaveFocus()
    expect(api.callsTo(TURN)).toHaveLength(0)
  })

  it('sends the proposal, shows Rosa’s question and asks for the answer', async () => {
    const api = server({
      [TURN]: { status: 200, body: { question: 'Where does the 1.8 s come from?', done: false, follow_ups_left: 2 } },
    })
    renderAt()
    await openDesignTab()
    fireEvent.change(screen.getByLabelText('Your proposal'), { target: { value: 'Search is slow: p95 is 1.8 s.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send your proposal' }))

    const chat = await screen.findByRole('list', { name: 'The design review so far' })
    expect(api.callsTo(TURN)[0].body).toEqual({ message: 'Search is slow: p95 is 1.8 s.' })
    const lines = within(chat).getAllByRole('listitem')
    expect(lines[0]).toHaveTextContent('YouSearch is slow: p95 is 1.8 s.')
    expect(lines[0].querySelector('.chat-line')).toHaveClass('voice')
    // Rosa speaks in the interface face; nothing in the conversation is marked.
    expect(lines[1].querySelector('.chat-line')).not.toHaveClass('voice')
    expect(lines[1].textContent).toContain(`Rosa, follow${nbh}up${nb}1`)
    expect(chat.querySelector('mark')).toBeNull()

    // The answer, with the follow-up bound to its number.
    const label = document.querySelector('.ws-design-form label')!
    expect(label.textContent).toBe(`Your answer to follow${nbh}up${nb}1`)
    expect(screen.getByText('Rosa can ask 2 more follow-up questions.')).toBeInTheDocument()
    expect(inks()).toEqual(['Send your answer'])
    expect(screen.getByRole('button', { name: 'Finish and get the review' })).toHaveClass('button-outline')
    expect(designTab().getByRole('textbox')).toHaveValue('')
  })

  it('keeps the conversation after a look at a file', async () => {
    server({
      [TURN]: { status: 200, body: { question: 'Where does the 1.8 s come from?', done: false, follow_ups_left: 2 } },
      [`GET ${ATTEMPT}/files?path=${encodeURIComponent('dashboards/search-latency.txt')}`]: {
        status: 200,
        body: { path: 'dashboards/search-latency.txt', content: 'p95 1.8 s\n', editable: false, changed: false },
      },
    })
    renderAt()
    await openDesignTab()
    fireEvent.change(screen.getByLabelText('Your proposal'), { target: { value: 'Search is slow: p95 is 1.8 s.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send your proposal' }))
    await screen.findByRole('list', { name: 'The design review so far' })

    fireEvent.click(screen.getByRole('button', { name: /search-latency\.txt/ }))
    await waitFor(() => expect(document.querySelector('.cm-content')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Design review' }))

    const chat = await screen.findByRole('list', { name: 'The design review so far' }, { timeout: 2000 })
    expect(within(chat).getAllByRole('listitem')).toHaveLength(2)
    expect(document.querySelector('.ws-design-form label')!.textContent).toBe(`Your answer to follow${nbh}up${nb}1`)
  })

  it('keeps the message when Rosa is busy, so it can be sent again', async () => {
    const api = server({
      [TURN]: { status: 503, body: { detail: 'Rosa is busy. Your message was not sent; send it again in a minute.' } },
    })
    renderAt()
    await openDesignTab()
    fireEvent.change(screen.getByLabelText('Your proposal'), { target: { value: 'My proposal.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send your proposal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('send it again in a minute')
    expect(screen.getByLabelText('Your proposal')).toHaveValue('My proposal.')
    expect(screen.queryByRole('list', { name: 'The design review so far' })).toBeNull()
    expect(api.callsTo(TURN)).toHaveLength(1)
  })

  it('says Rosa did not answer in time, keeps the message and asks for a reload before sending again', async () => {
    const api = server({ [TURN]: timedOut })
    renderAt()
    await openDesignTab()
    fireEvent.change(screen.getByLabelText('Your proposal'), { target: { value: 'My proposal.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send your proposal' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Rosa did not answer in time')
    expect(alert).toHaveTextContent('Reload the page to see the conversation before you send it again.')
    expect(screen.getByLabelText('Your proposal')).toHaveValue('My proposal.')
    expect(api.callsTo(TURN)).toHaveLength(1)
  })

  it('shows the conversation again after a reload, and finishes once Rosa has no more questions', async () => {
    const api = server({
      [START]: {
        status: 200,
        body: attempt({
          follow_ups_left: 0,
          conversation: [
            { role: 'student', content: 'My proposal.' },
            { role: 'rosa', content: 'Question one?' },
            { role: 'student', content: 'Answer one.' },
            { role: 'rosa', content: 'Question two?' },
            { role: 'student', content: 'Answer two.' },
            { role: 'rosa', content: 'Question three?' },
            { role: 'student', content: 'Answer three.' },
          ],
        }),
      },
      [FINISH]: { status: 200, body: attempt({ status: 'passed', reviews: [review], follow_ups_left: 0 }) },
      [`GET ${ATTEMPT}`]: { status: 200, body: attempt({ status: 'passed', reviews: [review], follow_ups_left: 0 }) },
    })
    renderAt()
    await openDesignTab()
    const chat = screen.getByRole('list', { name: 'The design review so far' })
    expect(within(chat).getAllByRole('listitem')).toHaveLength(7)
    expect(chat.textContent).toContain(`Rosa, follow${nbh}up${nb}3`)
    expect(screen.getByText('Rosa has no more questions.')).toBeInTheDocument()
    expect(designTab().queryByRole('textbox')).toBeNull()
    expect(inks()).toEqual(['Finish and get the review'])

    fireEvent.click(screen.getByRole('button', { name: 'Finish and get the review' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(`/attempts/31`))
    expect(api.callsTo(FINISH)).toHaveLength(1)
    // The review screen calls it a design review, and the quotes come from the conversation.
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(screen.getByText('Design review', { selector: '.review-ids span' })).toBeInTheDocument()
    expect(screen.getByText(/appears word for word in your design review/)).toBeInTheDocument()
  })

  it('says it is waiting for Rosa while she reads the whole conversation', async () => {
    server({
      [START]: {
        status: 200,
        body: attempt({ follow_ups_left: 2, conversation: [{ role: 'student', content: 'My proposal.' }, { role: 'rosa', content: 'Why?' }] }),
      },
      [FINISH]: never,
    })
    renderAt()
    await openDesignTab()
    fireEvent.click(screen.getByRole('button', { name: 'Finish and get the review' }))
    expect(await screen.findByText(/Rosa is reviewing the whole conversation/)).toBeInTheDocument()
  })
})

describe('A design review Rosa could not review yet', () => {
  it('goes to the review screen when the server gives up waiting for the review (504)', async () => {
    server({
      [START]: { status: 200, body: attempt({ conversation: [{ role: 'student', content: 'My proposal.' }], follow_ups_left: 3 }) },
      [FINISH]: gatewayTimeout,
      [`GET ${ATTEMPT}`]: {
        status: 200,
        body: attempt({ status: 'submitted', reviews: [], follow_ups_left: 3, pr_title: 'Design review' }),
      },
    })
    renderAt()
    await openDesignTab()
    fireEvent.click(screen.getByRole('button', { name: 'Finish and get the review' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/attempts/31'))
    expect(await screen.findByText(/Your design review is saved/)).toBeInTheDocument()
  })

  it('goes to the review screen, which asks Rosa again through the design review', async () => {
    const waiting = attempt({
      status: 'submitted',
      follow_ups_left: 3,
      conversation: [{ role: 'student', content: 'My proposal.' }],
      pr_title: 'Design review',
      pr_description: 'Student: My proposal.',
    })
    let finished = 0
    const api = server({
      [START]: { status: 200, body: attempt({ conversation: [{ role: 'student', content: 'My proposal.' }], follow_ups_left: 3 }) },
      [FINISH]: () => {
        finished += 1
        return finished === 1
          ? { status: 503, body: { detail: 'Rosa is busy; your design review is saved and will be reviewed when you retry.' } }
          : { status: 200, body: attempt({ status: 'passed', reviews: [review] }) }
      },
      [`GET ${ATTEMPT}`]: { status: 200, body: waiting },
    })
    renderAt()
    await openDesignTab()
    fireEvent.click(screen.getByRole('button', { name: 'Finish and get the review' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/attempts/31'))
    expect(await screen.findByText(/Your design review is saved/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Ask Rosa again' }))
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(api.callsTo(FINISH)).toHaveLength(2)
    expect(api.callsTo(`POST ${ATTEMPT}/submit`)).toHaveLength(0)
  })
})
