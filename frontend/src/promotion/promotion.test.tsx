import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from '../App'
import type { Mission, Promotion } from '../api'
import { course, fakeServer, instructor, student, type Reply } from '../testing/fakeServer'

// Screen 6, the performance review, against a fake backend.

const nb = '\u00a0'

const missions: Mission[] = [
  {
    key: 'M1',
    ticket: 'SHELF-137',
    title: 'Let people save listings',
    kind: 'feature',
    expected_minutes: 45,
    rubric: [
      { key: 'feature_works', label: 'Feature works', source: 'hidden_tests', skill: null },
      { key: 'right_place', label: 'Code in the right place', source: 'review', skill: 'REST API design' },
    ],
  },
  {
    key: 'M3',
    ticket: 'SHELF-150',
    title: 'Search is slow',
    kind: 'design_review',
    expected_minutes: 45,
    rubric: [{ key: 'measured', label: 'Measured before proposing', source: 'review', skill: 'REST API design' }],
  },
]

function promotion(overrides: Partial<Promotion> = {}): Promotion {
  return {
    current_level: 'new_grad',
    next_level: null,
    eligible: false,
    passed_missions: 2,
    total_missions: 3,
    average_score: 4.2,
    average_required: 3.5,
    rubric_items_scored: 11,
    rubric_items_total: 16,
    lowest_item_score: 3,
    item_score_floor: 2,
    skills: [
      {
        name: 'REST API design',
        rubric_skill: 'REST API design',
        level: 4,
        evidence: [
          { mission_key: 'M1', item: 'right_place', score: 4, quote: 'return 409 if the listing is already saved', comment: 'Good.' },
          { mission_key: 'M3', item: 'measured', score: 5, quote: null, comment: 'Clear numbers.' },
        ],
      },
      { name: 'Testing', rubric_skill: 'Testing', level: null, evidence: [] },
      { name: 'Reading other people’s code', rubric_skill: null, level: null, evidence: [] },
    ],
    ...overrides,
  }
}

function server(routes: Record<string, Reply> = {}, me: Reply = { status: 200, body: student }) {
  return fakeServer({
    'GET /api/auth/me': me,
    [`GET /api/courses/${course.id}`]: { status: 200, body: course },
    [`GET /api/courses/${course.id}/promotion`]: { status: 200, body: promotion() },
    'GET /api/missions': { status: 200, body: missions },
    ...routes,
  })
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function renderAt(path = `/courses/${course.id}/promotion`) {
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

describe('The performance review', () => {
  it('says the student is not promoted yet, checks the rule and leads back to the missions', async () => {
    server()
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Not promoted yet' })
    // The title is set in an effect, which can run just after the heading shows on a slow runner.
    await waitFor(() => expect(document.title).toContain(`Performance review: ${course.title}`))
    expect(screen.getByText(course.title)).toBeInTheDocument()
    expect(screen.getByText('New grad')).toBeInTheDocument()
    expect(screen.getByText('2 of 3')).toBeInTheDocument()

    const rule = screen.getByRole('table', { name: 'The rule, checked against your scores' })
    expect(rule).toHaveTextContent('2 of 3 passed')
    expect(rule).toHaveTextContent('Average so far 4.2, from 11 of 16 rubric items')
    expect(rule.querySelector('tfoot')).toHaveTextContent('PromotionNot yet')

    expect(inks()).toEqual(['Go to your missions'])
    expect(screen.getByRole('link', { name: 'Go to your missions' })).toHaveAttribute('href', `/courses/${course.id}`)
  })

  it('shows each skill’s level and the student’s own words as evidence', async () => {
    server()
    renderAt()
    const skills = await screen.findByRole('table', { name: 'Your level in each skill, with the evidence' })
    const rest = within(skills).getByRole('rowheader', { name: 'REST API design' }).closest('tr')!
    expect(rest.textContent).toContain(`4 out${nb}of${nb}5`)

    // The quote passed the server's check when Rosa scored it, so it is marked; the line says where it is from.
    const marks = skills.querySelectorAll('mark')
    expect([...marks].map((mark) => mark.textContent)).toEqual(['return 409 if the listing is already saved'])
    expect(skills.textContent).toContain(`M1 pull request, Code in the right place: 4${nb}out${nb}of${nb}5`)
    // An item with nothing to quote still says where its score comes from, and Rosa's comment is not evidence.
    expect(skills.textContent).toContain(`M3 design review, Measured before proposing: 5${nb}out${nb}of${nb}5`)
    expect(skills).not.toHaveTextContent('Clear numbers.')

    expect(within(skills).getByRole('rowheader', { name: 'Testing' }).closest('tr')).toHaveTextContent('Not started')
    expect(skills).toHaveTextContent('Not scored yet.')
    expect(skills).toHaveTextContent('No rubric item scores this skill.')
  })

  it('says the student is promoted once the rule is met', async () => {
    server({
      [`GET /api/courses/${course.id}/promotion`]: {
        status: 200,
        body: promotion({
          eligible: true,
          next_level: 'software_engineer',
          passed_missions: 3,
          rubric_items_scored: 16,
          average_score: 4,
          lowest_item_score: 2,
        }),
      },
    })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Promoted to Software engineer' })
    expect(screen.getByText('Software engineer')).toBeInTheDocument()
    const rule = screen.getByRole('table', { name: 'The rule, checked against your scores' })
    expect(within(rule).getAllByText('Met')).toHaveLength(3)
    expect(rule.querySelector('tfoot')).toHaveTextContent('PromotionEligible')
    // Nothing more to do here: no ink button, a link back.
    expect(inks()).toEqual([])
    expect(screen.getByRole('link', { name: 'Back to your missions' })).toHaveAttribute('href', `/courses/${course.id}`)
  })

  it('says when the instructor has not confirmed any skill yet', async () => {
    server({ [`GET /api/courses/${course.id}/promotion`]: { status: 200, body: promotion({ skills: [] }) } })
    renderAt()
    expect(await screen.findByText(/has not confirmed this course’s skills yet/)).toBeInTheDocument()
    expect(document.querySelector('mark')).toBeNull()
  })

  it('opens from the dashboard', async () => {
    server({
      [`GET /api/courses/${course.id}/dashboard`]: {
        status: 200,
        body: {
          missions: [],
          skills: [],
          current_level: 'new_grad',
          promotion_progress: { ...promotion(), skills: undefined },
        },
      },
    })
    renderAt(`/courses/${course.id}`)
    expect(await screen.findByRole('link', { name: 'See your performance review' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/promotion`,
    )
  })

  it('says when the course is not open to the student', async () => {
    server({ [`GET /api/courses/${course.id}/promotion`]: { status: 404, body: { detail: 'Promotion not found.' } } })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('This course is not open to you')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('offers to try again when the server does not answer', async () => {
    server({ [`GET /api/courses/${course.id}/promotion`]: { status: 500, body: { detail: 'boom' } } })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your performance review')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('sends an instructor to their courses', async () => {
    server({ 'GET /api/courses': { status: 200, body: [] } }, { status: 200, body: instructor })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Your courses' })
    expect(screen.getByTestId('where')).toHaveTextContent('/courses')
  })
})
