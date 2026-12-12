import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from '../App'
import type { Attempt, InstructorAttempt, Mission, Review } from '../api'
import { course, fakeServer, instructor, student, type Reply } from '../testing/fakeServer'

// Screen 8, the instructor's review: the list of attempts and one attempt, against a fake backend.

const nb = '\u00a0'
const mine = { ...course, join_code: 'K7PX2Q', level: null }

const missions: Mission[] = [
  {
    key: 'M1',
    ticket: 'SHELF-137',
    title: 'Let people save listings',
    kind: 'feature',
    expected_minutes: 45,
    rubric: [
      { key: 'feature_works', label: 'Feature works', source: 'hidden_tests', skill: null },
      { key: 'tests_added', label: 'Tests added', source: 'review', skill: 'Testing' },
    ],
  },
  {
    key: 'M2',
    ticket: 'SHELF-142',
    title: 'Search page 2 is weird',
    kind: 'bug',
    expected_minutes: 60,
    rubric: [
      { key: 'fix_correct', label: 'Fix is correct', source: 'hidden_tests', skill: null },
      { key: 'root_cause', label: 'Root cause explained', source: 'review', skill: 'Debugging' },
    ],
  },
]

const rows: InstructorAttempt[] = [
  {
    id: 41,
    student_name: 'Jordan Lee',
    student_email: 'jordan.lee@example.edu',
    mission_key: 'M2',
    status: 'changes_requested',
    submitted_at: '2026-12-01T18:00:00Z',
    review_average: 2.5,
    needs_human_review: false,
    flagged: true,
  },
  {
    id: 42,
    student_name: 'Priya Nair',
    student_email: 'priya.nair@example.edu',
    mission_key: 'M1',
    status: 'needs_human_review',
    submitted_at: '2026-12-01T17:00:00Z',
    review_average: null,
    needs_human_review: true,
    flagged: false,
  },
  {
    id: 43,
    student_name: 'Sam Rivera',
    student_email: 'sam.rivera@example.edu',
    mission_key: 'M2',
    status: 'passed',
    submitted_at: '2026-12-01T16:00:00Z',
    review_average: 4.2,
    needs_human_review: false,
    flagged: false,
  },
]

const flaggedReview: Review = {
  id: 77,
  model: 'gemini-2.5-flash',
  average: 2.5,
  passed: false,
  created_at: '2026-12-01T18:01:00Z',
  items: [
    { key: 'fix_correct', score: 5, evidence: null, comment: '4 of 4 hidden tests pass.', override: null },
    {
      key: 'root_cause',
      score: 1,
      evidence: 'page 1 starts at row 21',
      comment: 'Say why the rows are skipped.',
      override: null,
    },
  ],
  revisit: [],
  flag: { id: 5, reason: 'I explained the cause in the second paragraph.', status: 'open', created_at: '2026-12-01T18:30:00Z' },
}

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 41,
    course_id: course.id,
    mission_key: 'M2',
    status: 'changes_requested',
    brief: '',
    files: [],
    test_results: {
      visible: null,
      hidden: {
        status: 'passed',
        duration_ms: 3000,
        ran_at: '2026-12-01T18:00:00Z',
        tests: [1, 2, 3, 4].map((n) => ({ name: `hidden::test_${n}`, outcome: 'passed' as const })),
        output: null,
      },
      starting_code: null,
    },
    pr_title: 'Fix search paging',
    pr_description: 'page 1 starts at row 21\n\nThe rows before it were skipped.',
    reviews: [flaggedReview],
    created_at: '2026-12-01T17:30:00Z',
    submitted_at: '2026-12-01T18:00:00Z',
    ...overrides,
  }
}

function server(routes: Record<string, Reply | ((body: unknown) => Reply)> = {}, me: Reply = { status: 200, body: instructor }) {
  return fakeServer({
    'GET /api/auth/me': me,
    [`GET /api/courses/${course.id}`]: { status: 200, body: mine },
    [`GET /api/courses/${course.id}/attempts`]: { status: 200, body: rows },
    'GET /api/missions': { status: 200, body: missions },
    'GET /api/attempts/41': { status: 200, body: attempt() },
    ...routes,
  })
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  )
}

const inks = () =>
  [...document.querySelectorAll('a.button:not(.button-outline), button.button:not(.button-outline)')].map(
    (ink) => ink.textContent,
  )

describe('The attempts of a course', () => {
  it('shows what waits for the instructor first, with counts, and every attempt on request', async () => {
    server()
    renderAt(`/courses/${course.id}/attempts`)
    await screen.findByRole('heading', { level: 1, name: course.title })
    // The title is set in an effect, which can run just after the heading shows on a slow runner.
    await waitFor(() => expect(document.title).toContain('Attempts'))
    expect(document.querySelector('.lead')?.textContent).toContain(`Rosa${nb}(AI) scores every pull request`)

    const filter = screen.getByRole('navigation', { name: 'Which attempts' })
    const current = within(filter).getByRole('link', { name: 'Waiting for you (2)' })
    expect(current).toHaveAttribute('aria-current', 'page')
    expect(within(filter).getByRole('link', { name: 'Flagged (1)' })).toHaveAttribute('href', '/courses/7/attempts?show=flagged')
    expect(within(filter).getByRole('link', { name: 'Needs human review (1)' })).toBeInTheDocument()

    const table = screen.getByRole('table', { name: 'Waiting for you' })
    const names = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent)
    expect(names).toEqual(['Jordan Leejordan.lee@example.edu', 'Priya Nairpriya.nair@example.edu'])
    const jordan = within(table).getByRole('rowheader', { name: /Jordan Lee/ }).closest('tr')!
    expect(jordan.textContent).toContain(`2.5 out${nb}of${nb}5`)
    expect(jordan).toHaveTextContent('Changes requested')
    expect(jordan).toHaveTextContent('Flagged by the student')
    expect(within(jordan).getByRole('link', { name: 'Open Jordan Lee’s M2 attempt' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/attempts/41`,
    )
    const priya = within(table).getByRole('rowheader', { name: /Priya Nair/ }).closest('tr')!
    expect(priya).toHaveTextContent('Needs human review')
    expect(priya).toHaveTextContent('No score')

    fireEvent.click(within(filter).getByRole('link', { name: 'All attempts (3)' }))
    expect(await screen.findByRole('table', { name: 'All attempts' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/courses/7/attempts?show=all')
    expect(screen.getByRole('rowheader', { name: /Sam Rivera/ }).closest('tr')).toHaveTextContent('Passed')
  })

  it('says when nothing is waiting', async () => {
    server({ [`GET /api/courses/${course.id}/attempts`]: { status: 200, body: [rows[2]] } })
    renderAt(`/courses/${course.id}/attempts`)
    expect(await screen.findByText(/Nothing is waiting for you/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('opens from Your courses and from the course setup', async () => {
    server({
      'GET /api/courses': { status: 200, body: [mine] },
      [`GET /api/courses/${course.id}/materials`]: { status: 200, body: [] },
      [`GET /api/courses/${course.id}/skills`]: { status: 200, body: [] },
    })
    const { unmount } = renderAt('/courses')
    expect(await screen.findByRole('link', { name: `Students’ attempts in ${course.title}` })).toHaveAttribute(
      'href',
      `/courses/${course.id}/attempts`,
    )
    unmount()
    renderAt(`/courses/${course.id}/setup`)
    expect(await screen.findByRole('link', { name: 'Students’ attempts' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/attempts`,
    )
  })

  it('sends a student to their courses', async () => {
    server({ 'GET /api/courses': { status: 200, body: [] } }, { status: 200, body: student })
    renderAt(`/courses/${course.id}/attempts`)
    await screen.findByRole('heading', { level: 1, name: 'Your courses' })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/courses$/)
  })

  it('says when the course is not the instructor’s', async () => {
    server({ [`GET /api/courses/${course.id}/attempts`]: { status: 404, body: { detail: 'Course not found.' } } })
    renderAt(`/courses/${course.id}/attempts`)
    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing here for you')
  })
})

describe('One attempt', () => {
  it('shows the scores with the student’s words, the pull request and the flag', async () => {
    server()
    renderAt(`/courses/${course.id}/attempts/41`)
    await screen.findByRole('heading', { level: 1, name: 'Changes requested' })
    await waitFor(() => expect(document.title).toContain('Jordan Lee, M2'))
    expect(screen.getByText('jordan.lee@example.edu')).toBeInTheDocument()

    const scores = screen.getByRole('table', { name: /Rubric scores/ })
    expect(within(scores).getByRole('rowheader', { name: `Fix is correct (hidden${nb}tests)` })).toBeInTheDocument()
    expect([...scores.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['page 1 starts at row 21'])
    expect(scores).toHaveTextContent('Say why the rows are skipped.')
    expect(screen.getByText('Does not pass yet')).toBeInTheDocument()

    // The pull request is the student's own text: in the voice face, never marked.
    const pr = screen.getByRole('heading', { name: 'The pull request' }).parentElement!
    expect(pr.querySelector('blockquote.voice')).toHaveTextContent('The rows before it were skipped.')
    expect(pr.querySelector('mark')).toBeNull()
    expect(screen.getByText('4 of 4 passed.')).toBeInTheDocument()

    const flag = screen.getByRole('heading', { name: 'Flagged by the student' }).parentElement!
    expect(flag.querySelector('blockquote.voice')).toHaveTextContent('I explained the cause in the second paragraph.')
    expect(flag.querySelector('mark')).toBeNull()

    // One ink button: saving a changed score. Resolving the flag is outlined.
    expect(inks()).toEqual(['Save the change'])
    expect(screen.getByRole('button', { name: 'Mark the flag resolved' })).toHaveClass('button-outline')
  })

  it('resolves the flag', async () => {
    const api = server({
      'PATCH /api/flags/5': { status: 200, body: { ...flaggedReview.flag, review_id: 77, status: 'resolved' } },
    })
    renderAt(`/courses/${course.id}/attempts/41`)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark the flag resolved' }))
    expect(await screen.findByText('Resolved. The student sees that you checked it.')).toBeInTheDocument()
    expect(api.callsTo('PATCH /api/flags/5')[0].body).toEqual({ status: 'resolved' })
    expect(screen.queryByRole('button', { name: 'Mark the flag resolved' })).toBeNull()
  })

  it('changes a score with a reason, and shows the change', async () => {
    const changed: Review = {
      ...flaggedReview,
      average: 3.5,
      passed: true,
      items: [
        flaggedReview.items[0],
        {
          ...flaggedReview.items[1],
          score: 3,
          override: { old_score: 1, reason: 'The second paragraph explains it.', created_at: '2026-12-02T09:00:00Z' },
        },
      ],
    }
    const api = server({ 'POST /api/reviews/77/overrides': { status: 200, body: changed } })
    renderAt(`/courses/${course.id}/attempts/41`)
    const save = await screen.findByRole('button', { name: 'Save the change' })

    // Nothing chosen: each field says what is missing, and nothing is sent.
    fireEvent.click(save)
    expect(screen.getByText('Choose the rubric item to change.')).toBeInTheDocument()
    expect(screen.getByText('Choose the new score.')).toBeInTheDocument()
    expect(screen.getByText('Write the reason. The student sees it.')).toBeInTheDocument()
    expect(screen.getByLabelText('Rubric item')).toHaveFocus()

    fireEvent.change(screen.getByLabelText('Rubric item'), { target: { value: 'root_cause' } })
    fireEvent.change(screen.getByLabelText('New score'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'The second paragraph explains it.' } })
    fireEvent.click(save)
    expect(screen.getByText('The score is already 1. Choose a different one.')).toBeInTheDocument()
    expect(api.callsTo('POST /api/reviews/77/overrides')).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('New score'), { target: { value: '3' } })
    fireEvent.click(save)
    const saved = await screen.findByText(/^Saved\. Root cause explained is now 3 out of 5/)
    expect(saved.textContent).toContain(`3${nb}out${nb}of${nb}5, and the student sees your reason.`)
    expect(api.callsTo('POST /api/reviews/77/overrides')[0].body).toEqual({
      item: 'root_cause',
      score: 3,
      reason: 'The second paragraph explains it.',
    })
    const scores = screen.getByRole('table', { name: /Rubric scores/ })
    expect(scores).toHaveTextContent(/Changed from 1 to 3 on .*Reason: The second paragraph explains it\./)
    expect(screen.getByRole('heading', { level: 1, name: 'Passed' })).toBeInTheDocument()
    expect(screen.getByText('Passes the mission')).toBeInTheDocument()
  })

  it('shows the backend’s words when it refuses a change', async () => {
    server({ 'POST /api/reviews/77/overrides': { status: 404, body: { detail: 'This review has no such item.' } } })
    renderAt(`/courses/${course.id}/attempts/41`)
    const save = await screen.findByRole('button', { name: 'Save the change' })
    fireEvent.change(screen.getByLabelText('Rubric item'), { target: { value: 'root_cause' } })
    fireEvent.change(screen.getByLabelText('New score'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Clear.' } })
    fireEvent.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent('This review has no such item.')
  })

  it('scores an attempt the AI could not review by hand', async () => {
    const waiting = attempt({ id: 42, mission_key: 'M1', status: 'needs_human_review', reviews: [] })
    const handReview: Review = {
      id: 90,
      model: 'instructor',
      average: 4.5,
      passed: true,
      created_at: '2026-12-02T10:00:00Z',
      items: [
        { key: 'feature_works', score: 5, evidence: null, comment: '', override: null },
        { key: 'tests_added', score: 4, evidence: null, comment: 'Add a test for the 409.', override: null },
      ],
      revisit: [],
      flag: null,
    }
    const api = server({
      'GET /api/attempts/42': { status: 200, body: waiting },
      'POST /api/attempts/42/instructor-review': { status: 200, body: handReview },
    })
    renderAt(`/courses/${course.id}/attempts/42`)
    await screen.findByRole('heading', { level: 1, name: 'Needs human review' })
    expect(screen.getByText(/could not produce a review that passed the checks/)).toBeInTheDocument()
    expect(inks()).toEqual(['Save the scores'])

    // The hidden-tests item starts at the score code would give (every hidden test passed).
    // Testing Library reads a no-break space in a label as a space.
    const hidden = screen.getByLabelText('Feature works (hidden tests)')
    expect(hidden).toHaveValue('5')
    expect(screen.getByText('From the hidden tests, code would give 5.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save the scores' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Score Tests added.')
    expect(screen.getByLabelText('Tests added')).toHaveFocus()
    expect(api.callsTo('POST /api/attempts/42/instructor-review')).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Tests added'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('Comment on Tests added (optional)'), {
      target: { value: ' Add a test for the 409. ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save the scores' }))
    await screen.findByRole('heading', { level: 1, name: 'Passed' })
    expect(api.callsTo('POST /api/attempts/42/instructor-review')[0].body).toEqual({
      items: [
        { key: 'feature_works', score: 5, comment: '' },
        { key: 'tests_added', score: 4, comment: 'Add a test for the 409.' },
      ],
    })
    expect(screen.getByText('You, by hand')).toBeInTheDocument()
    // Now there is a review, so the next action is changing a score.
    await waitFor(() => expect(inks()).toEqual(['Save the change']))
  })

  it('does not show an attempt in progress as a submission, even with the last pull request’s text', async () => {
    server({
      'GET /api/attempts/41': { status: 200, body: attempt({ status: 'in_progress', reviews: [], submitted_at: null }) },
    })
    renderAt(`/courses/${course.id}/attempts/41`)
    await screen.findByRole('heading', { level: 1, name: 'In progress, not submitted' })
    expect(screen.queryByRole('heading', { name: 'The pull request' })).toBeNull()
    expect(screen.queryByText('Fix search paging')).toBeNull()
  })

  it('does not open an attempt from another course', async () => {
    server({ 'GET /api/attempts/41': { status: 200, body: attempt({ course_id: 99 }) } })
    renderAt(`/courses/${course.id}/attempts/41`)
    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing here for you')
  })
})
