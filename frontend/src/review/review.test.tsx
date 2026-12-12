import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import App from '../App'
import type { Attempt, Mission, Review } from '../api'
import { nb } from '../home/content'
import {
  course,
  fakeServer,
  gatewayTimeout,
  later,
  lostConnection,
  never,
  student,
  timedOut,
  type Reply,
} from '../testing/fakeServer'

// Screen 4, the code review, and the pull-request form that leads to it, against a fake backend.

// App loads both screens lazily. Load them once here, so the first test's waits do not include
// transforming them (and CodeMirror), which takes several seconds on a slow CI runner.
beforeAll(() => Promise.all([import('./ReviewPage'), import('../workspace/WorkspacePage')]), 60_000)

const m2: Mission = {
  key: 'M2',
  ticket: 'SHELF-142',
  title: 'Search page 2 is weird',
  kind: 'bug',
  expected_minutes: 60,
  rubric: [
    { key: 'fix_correct', label: 'Fix is correct', source: 'hidden_tests', skill: null },
    { key: 'failing_test_first', label: 'Failing test first', source: 'review', skill: 'Testing' },
    { key: 'alternatives', label: 'Alternatives considered', source: 'review', skill: null },
  ],
}

const passedReview: Review = {
  id: 12,
  model: 'gemini-2.5-flash',
  average: 4.3,
  passed: true,
  created_at: '2026-11-30T18:03:11Z',
  items: [
    { key: 'fix_correct', score: 5, evidence: null, comment: '4 of 4 hidden tests pass.', override: null },
    {
      key: 'failing_test_first',
      score: 5,
      evidence: 'added two tests that failed before the fix',
      comment: 'Confirmed: both tests fail on the original code.',
      override: null,
    },
    { key: 'alternatives', score: 3, evidence: null, comment: 'Name another approach and why you chose this one.', override: null },
  ],
  revisit: [{ chunk_id: 4, why: 'How paging starts.', filename: 'week-8-notes.pdf', locator: 'p.3', excerpt: 'Paging walks through rows.' }],
  flag: null,
}

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 31,
    course_id: course.id,
    mission_key: 'M2',
    status: 'passed',
    brief: '# SHELF-142 · Search page 2 is weird\n',
    files: [{ path: 'backend/routes/search.py', editable: true, changed: true }],
    test_results: {
      visible: null,
      hidden: {
        status: 'passed',
        duration_ms: 4000,
        ran_at: '2026-11-30T18:02:00Z',
        tests: [
          { name: 'test_hidden_search.py::test_pages_cover_every_result_once', outcome: 'passed' },
          { name: 'test_hidden_search.py::test_empty_search', outcome: 'passed' },
        ],
        output: null,
      },
      starting_code: null,
    },
    pr_title: 'Start search pages at the first result',
    pr_description: 'Fixes page 1.',
    reviews: [passedReview],
    created_at: '2026-11-30T17:00:00Z',
    submitted_at: '2026-11-30T18:00:00Z',
    ...overrides,
  }
}

function Where() {
  const location = useLocation()
  return <output data-testid="where">{location.pathname}</output>
}

function server(routes: Record<string, Reply | ((body: unknown) => Reply | Promise<Reply>)> = {}) {
  return fakeServer({
    'GET /api/auth/me': { status: 200, body: student },
    'GET /api/missions': { status: 200, body: [m2] },
    'GET /api/attempts/31': { status: 200, body: attempt() },
    ...routes,
  })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent
const waitingForRosa = `Waiting for Rosa${nb}(AI)`

afterEach(() => sessionStorage.clear())

describe('The review', () => {
  it('shows a passed review: the scores, the student’s own words marked, the hidden tests and what to revisit', async () => {
    server()
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(screen.getByText('Start search pages at the first result')).toBeInTheDocument()
    expect(screen.getByText('Senior engineer (AI)')).toBeInTheDocument()

    const scores = screen.getByRole('table', { name: /Rubric scores/ })
    expect(within(scores).getByRole('rowheader', { name: 'Fix is correct (hidden tests)' })).toBeInTheDocument()
    // Only the checked quote is marked; the comment and the AI's words are not.
    const marks = scores.querySelectorAll('mark')
    expect([...marks].map((mark) => mark.textContent)).toEqual(['added two tests that failed before the fix'])
    expect(within(scores).getByText('Confirmed: both tests fail on the original code.')).toBeInTheDocument()
    expect(scores.querySelector('tfoot')).toHaveTextContent('4.3 out of 5')

    const side = screen.getByRole('complementary', { name: 'Next steps and details' })
    expect(within(side).getByText('2 of 2 passed.')).toBeInTheDocument()
    expect(within(side).getByText('pages cover every result once')).toBeInTheDocument()
    expect(within(side).getByText('week-8-notes.pdf, p.3')).toBeInTheDocument()
    // No dashboard here (404), so the next mission is offered as Start.
    expect(await within(side).findByRole('link', { name: 'Start M3' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/missions/M3`,
    )
  })

  it('still shows a review that leaves out model, override, revisit and flag, with an empty quote', async () => {
    const bare = {
      id: 12,
      average: 4.3,
      passed: true,
      created_at: '2026-11-30T18:03:11Z',
      items: passedReview.items.map(({ key, score, evidence, comment }) => ({ key, score, evidence: evidence ?? '', comment })),
    }
    server({ 'GET /api/attempts/31': { status: 200, body: attempt({ reviews: [bare as unknown as Review] }) } })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    const scores = screen.getByRole('table', { name: /Rubric scores/ })
    expect([...scores.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'added two tests that failed before the fix',
    ])
    expect(screen.queryByText('week-8-notes.pdf, p.3')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Flag this review/ })).toBeInTheDocument()
  })

  it('leads to the performance review after the last mission, and back to the missions', async () => {
    server({ 'GET /api/attempts/31': { status: 200, body: attempt({ mission_key: 'M3' }) } })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    const side = screen.getByRole('complementary', { name: 'Next steps and details' })
    expect(within(side).getByRole('link', { name: 'See your performance review' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/promotion`,
    )
    expect(within(side).getByRole('link', { name: 'Back to your missions' })).toHaveAttribute('href', `/courses/${course.id}`)
    expect(within(side).queryByRole('link', { name: /^Start/ })).not.toBeInTheDocument()
  })

  // The next mission as the dashboard shows it: just passed M2 (the demo), or a review opened later
  // from the dashboard, when M3 may be under way or done. Until the dashboard answers, there is no
  // button, so none offers to start a mission that has moved on.
  it.each([
    ['not started', 'not_started', 'not_started', 'Start M3'],
    ['in progress', 'passed', 'in_progress', 'Continue M3'],
    ['to resubmit', 'passed', 'changes_requested', 'Resubmit M3'],
    ['waiting for Rosa', 'passed', 'submitted', null],
    ['passed, as is every mission', 'passed', 'passed', 'See your performance review'],
    ['passed, but M1 is not', 'not_started', 'passed', null],
  ])('offers the next step as the dashboard does when M3 is %s', async (_case, m1, m3, button) => {
    const missions = [
      { key: 'M1', status: m1 },
      { key: 'M2', status: 'passed' },
      { key: 'M3', status: m3 },
    ]
    const dashboard = later()
    const api = server({ [`GET /api/courses/${course.id}/dashboard`]: dashboard.route })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    const side = screen.getByRole('complementary', { name: 'Next steps and details' })
    const inks = () => [...side.querySelectorAll('.button:not(.button-outline)')].map((link) => link.textContent)
    await waitFor(() => expect(api.callsTo(`GET /api/courses/${course.id}/dashboard`)).toHaveLength(1))
    expect(inks()).toEqual([])

    await act(async () => {
      dashboard.answer({ status: 200, body: { missions } })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(inks()).toEqual(button ? [button] : [])
    expect(within(side).getByRole('link', { name: 'Back to your missions' })).toBeInTheDocument()
  })

  it('shows a whole-number score as the dashboard does', async () => {
    server({ 'GET /api/attempts/31': { status: 200, body: attempt({ reviews: [{ ...passedReview, average: 4 }] }) } })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(screen.getByRole('table', { name: /Rubric scores/ }).querySelector('tfoot')).toHaveTextContent('4 out of 5')
  })

  it('offers to improve and resubmit when changes are requested', async () => {
    server({
      'GET /api/attempts/31': {
        status: 200,
        body: attempt({ status: 'changes_requested', reviews: [{ ...passedReview, passed: false, average: 2.7 }] }),
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Changes requested' })
    expect(screen.getByRole('link', { name: 'Improve and resubmit' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/missions/M2`,
    )
    expect(screen.queryByRole('link', { name: /Start M3/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Resubmitting starts from the files and the text of your latest pull request\./)).toBeInTheDocument()
  })

  it('names a design review once, and says a resubmit starts a new one (M3)', async () => {
    server({
      'GET /api/attempts/31': {
        status: 200,
        body: attempt({
          mission_key: 'M3',
          follow_ups_left: 0,
          status: 'changes_requested',
          pr_title: 'Design review',
          pr_description: 'Rosa: Where does the time go?',
          test_results: { visible: null, hidden: null, starting_code: null },
          reviews: [{ ...passedReview, passed: false, average: 2.7 }],
        }),
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Changes requested' })
    expect(screen.getAllByText('Design review')).toHaveLength(1)
    expect(screen.getByText(/Resubmitting starts a new design review\./)).toBeInTheDocument()
    expect(screen.queryByText(/text of your latest pull request/)).toBeNull()
  })

  it('shows a score the instructor changed, with the reason', async () => {
    const changed = {
      ...passedReview,
      items: [
        passedReview.items[0],
        { ...passedReview.items[1], score: 4, override: { old_score: 5, reason: 'Only one test fails first.', created_at: '' } },
        passedReview.items[2],
      ],
    }
    server({ 'GET /api/attempts/31': { status: 200, body: attempt({ reviews: [changed] }) } })
    renderAt('/attempts/31')
    expect(await screen.findByText(/Changed by your instructor from 5 to 4\. Reason: Only one test fails first\./)).toBeInTheDocument()
  })

  it('flags the review with a reason, and says it went to the instructor', async () => {
    const api = server({
      'POST /api/reviews/12/flags': { status: 201, body: { reason: 'Item 3', status: 'open', created_at: '' } },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    fireEvent.click(screen.getByRole('button', { name: 'Flag this review' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send the flag' }))
    expect(screen.getByText('Say which score and why.')).toBeInTheDocument()
    expect(api.callsTo('POST /api/reviews/12/flags')).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('What should your instructor look at?'), {
      target: { value: 'Alternatives: I named one in the second paragraph.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send the flag' }))
    await screen.findByText('Flagged. Your instructor will check this review.')
    expect(api.callsTo('POST /api/reviews/12/flags')[0].body).toEqual({
      reason: 'Alternatives: I named one in the second paragraph.',
    })
  })

  it('says when the instructor will score it by hand (needs human review)', async () => {
    server({ 'GET /api/attempts/31': { status: 200, body: attempt({ status: 'needs_human_review', reviews: [] }) } })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Waiting for your instructor' })
    expect(screen.getByText(/your instructor will score this pull request by hand/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Flag this review' })).not.toBeInTheDocument()
  })

  it('asks Rosa again when she was busy, and shows the review she then gives', async () => {
    const api = server({
      'GET /api/attempts/31': { status: 200, body: attempt({ status: 'submitted', reviews: [] }) },
      'POST /api/attempts/31/submit': { status: 200, body: attempt() },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
    expect(screen.getByText(/Your pull request is saved\. Reload this page in a minute/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ask Rosa again' }))
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(api.callsTo('POST /api/attempts/31/submit')[0].body).toEqual({
      pr_title: 'Start search pages at the first result',
      pr_description: 'Fixes page 1.',
    })
    // The review passed only now, and the next step follows it.
    expect(await screen.findByRole('link', { name: 'Start M3' })).toBeInTheDocument()
  })
})

describe('The review when Rosa did not answer', () => {
  // The server may still be reviewing after a timeout, so asking again at once would start a
  // second review; the alert says the same as the text above it.
  it.each([
    ['the server gives up waiting (504)', gatewayTimeout],
    ['the browser stops waiting', timedOut],
  ])('says the review may still come when asking again ends because %s', async (_case, reply) => {
    server({
      'GET /api/attempts/31': { status: 200, body: attempt({ status: 'submitted', reviews: [] }) },
      'POST /api/attempts/31/submit': reply,
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Rosa again' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Rosa did not answer in time')
    expect(alert).toHaveTextContent('The review may still come. Reload this page in a minute before you ask again.')
    expect(alert).not.toHaveTextContent('when you retry')
  })

  it('passes on the backend’s words when asking again finds Rosa busy (503)', async () => {
    server({
      'GET /api/attempts/31': { status: 200, body: attempt({ status: 'submitted', reviews: [] }) },
      'POST /api/attempts/31/submit': {
        status: 503,
        body: { detail: 'Rosa is busy; your pull request is saved and will be reviewed when you retry.' },
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Rosa again' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Rosa did not review it')
    expect(alert).toHaveTextContent('Rosa is busy; your pull request is saved and will be reviewed when you retry.')
    expect(screen.getByRole('button', { name: 'Ask Rosa again' })).toBeInTheDocument()
  })

  it('shows the review when asking again finds that the first request finished meanwhile (409)', async () => {
    let reads = 0
    server({
      'GET /api/attempts/31': () => ({
        status: 200,
        body: ++reads === 1 ? attempt({ status: 'submitted', reviews: [] }) : attempt(),
      }),
      'POST /api/attempts/31/submit': {
        status: 409,
        body: { detail: 'This attempt was already submitted. Start the mission again to keep working.' },
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
    fireEvent.click(screen.getByRole('button', { name: 'Ask Rosa again' }))
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(screen.queryByText(/already submitted/)).toBeNull()
  })

  it('does not show the last pull request’s title on an attempt that is not sent yet', async () => {
    server({
      'GET /api/attempts/31': {
        status: 200,
        body: attempt({ status: 'in_progress', reviews: [], pr_title: 'Start search pages at the first result' }),
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Not sent yet' })
    expect(screen.queryByText('Start search pages at the first result')).toBeNull()
  })

  it('says a pull request that never reached the server is not sent yet, and leads back to the mission', async () => {
    server({
      'GET /api/attempts/31': {
        status: 200,
        body: attempt({ status: 'in_progress', reviews: [], pr_title: null, pr_description: null }),
      },
    })
    renderAt('/attempts/31')
    await screen.findByRole('heading', { level: 1, name: 'Not sent yet' })
    expect(screen.getByText(/did not reach the server/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to the mission' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/missions/M2`,
    )
    expect(screen.queryByRole('button', { name: 'Ask Rosa again' })).toBeNull()
    expect(document.querySelectorAll('.button:not(.button-outline)')).toHaveLength(1)
  })
})

describe('Opening a pull request from the workspace', () => {
  const inProgress = attempt({ status: 'in_progress', reviews: [], pr_title: null, pr_description: null })
  const start = `POST /api/courses/${course.id}/missions/M2/attempts`

  it('checks the title, saves the work, sends the pull request and opens the review', async () => {
    const api = server({
      [start]: { status: 200, body: inProgress },
      'POST /api/attempts/31/submit': { status: 200, body: attempt() },
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    expect(screen.getByText('Give the pull request a title.')).toBeInTheDocument()
    expect(api.callsTo('POST /api/attempts/31/submit')).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Start search pages at the first result' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Fixes page 1.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await waitFor(() => expect(where()).toBe('/attempts/31'))
    expect(api.callsTo('POST /api/attempts/31/submit')[0].body).toEqual({
      pr_title: 'Start search pages at the first result',
      pr_description: 'Fixes page 1.',
    })
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    // The demo goes on from here.
    expect(await screen.findByRole('link', { name: 'Start M3' })).toBeInTheDocument()
  })

  it('starts a resubmit from the text of the last pull request', async () => {
    const carried = { ...inProgress, pr_title: 'Start search pages at the first result', pr_description: 'Page 2 skipped a row.' }
    server({ [start]: { status: 200, body: carried } })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Start search pages at the first result')
    expect(screen.getByLabelText('Description')).toHaveValue('Page 2 skipped a row.')
  })

  it('keeps the typed pull request when it never reached the server', async () => {
    const carried = { ...inProgress, pr_title: 'Start search pages at the first result', pr_description: 'Page 2 skipped a row.' }
    server({
      [start]: { status: 200, body: carried },
      'POST /api/attempts/31/submit': timedOut,
      'GET /api/attempts/31': { status: 200, body: carried },
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Count pages from the first row' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByRole('heading', { level: 1, name: 'Not sent yet' })

    fireEvent.click(screen.getByRole('link', { name: 'Back to the mission' }))
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Count pages from the first row')
  })

  it('moves from the title to the description on Enter, instead of sending', async () => {
    const api = server({ [start]: { status: 200, body: inProgress } })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    const title = screen.getByLabelText('Title')
    fireEvent.change(title, { target: { value: 'Start search pages at the first result' } })
    // jsdom does not submit a form on Enter by itself, so check that the key is cancelled.
    expect(fireEvent.keyDown(title, { key: 'Enter' })).toBe(false)
    expect(screen.getByLabelText('Description')).toHaveFocus()
    expect(api.callsTo('POST /api/attempts/31/submit')).toHaveLength(0)
    expect(where()).toBe(`/courses/${course.id}/missions/M2`)
  })

  it('keeps waiting for Rosa after a look at another tab, and does not send the pull request twice', async () => {
    const api = server({
      [start]: { status: 200, body: inProgress },
      'POST /api/attempts/31/submit': never,
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Start search pages at the first result' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Fixes page 1.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByText(/Running the hidden tests and waiting for Rosa/)

    fireEvent.click(screen.getByRole('button', { name: 'Ticket' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    expect(screen.getByText(/Running the hidden tests and waiting for Rosa/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    expect(api.callsTo('POST /api/attempts/31/submit')).toHaveLength(1)
  })

  it('keeps one ink button: Run tests is outlined beside the pull request', async () => {
    server({ [start]: { status: 200, body: inProgress } })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    expect(screen.getByRole('button', { name: 'Run tests' })).toHaveClass('button-outline')
    expect(document.querySelectorAll('.button:not(.button-outline)')).toHaveLength(1)
  })

  it('goes to the review screen when Rosa is busy (503), where the pull request is saved', async () => {
    server({
      [start]: { status: 200, body: inProgress },
      'POST /api/attempts/31/submit': { status: 503, body: { detail: 'Rosa is busy; your pull request is saved and will be reviewed when you retry.' } },
      'GET /api/attempts/31': { status: 200, body: attempt({ status: 'submitted', reviews: [] }) },
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
  })

  it('goes to the review screen when the server gives up waiting for Rosa (504)', async () => {
    server({
      [start]: { status: 200, body: inProgress },
      'POST /api/attempts/31/submit': gatewayTimeout,
      'GET /api/attempts/31': { status: 200, body: attempt({ status: 'submitted', reviews: [] }) },
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByRole('heading', { level: 1, name: waitingForRosa })
  })

  it('shows the review on the review screen if it came after the browser stopped waiting', async () => {
    server({
      [start]: { status: 200, body: inProgress },
      'POST /api/attempts/31/submit': timedOut,
      'GET /api/attempts/31': { status: 200, body: attempt() },
    })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
  })

  it('stays on the pull request, with its text, when the connection drops', async () => {
    server({ [start]: { status: 200, body: inProgress }, 'POST /api/attempts/31/submit': lostConnection })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    expect(await screen.findByText('The CourseQuest server is not responding. Try again in a minute.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('A title')
    expect(where()).toBe(`/courses/${course.id}/missions/M2`)
  })

  it('says it is waiting for Rosa while the review runs', async () => {
    server({ [start]: { status: 200, body: inProgress }, 'POST /api/attempts/31/submit': never })
    renderAt(`/courses/${course.id}/missions/M2`)
    await screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
    fireEvent.click(screen.getByRole('button', { name: 'Pull request' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Request a review from Rosa' }))
    await screen.findByText(/Running the hidden tests and waiting for Rosa/)
    expect(screen.getByRole('button', { name: 'Request a review from Rosa' })).toHaveAttribute('aria-disabled', 'true')
  })
})
