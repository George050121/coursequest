import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from '../App'
import type { Dashboard } from '../api'
import { course, fakeServer, instructor, never, student, type Reply } from '../testing/fakeServer'

// Screen 2, the office dashboard, against a fake backend.

const nb = ' '

const promotion = {
  passed_missions: 1,
  total_missions: 3,
  average_score: 4.2,
  average_required: 3.5,
  rubric_items_scored: 5,
  rubric_items_total: 16,
  lowest_item_score: 3,
  item_score_floor: 2,
  eligible: false,
}

function dashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    missions: [
      { key: 'M1', title: 'Let people save listings', expected_minutes: 45, status: 'passed', best_score: 4.2, locked: false, review_attempt_id: 12 },
      { key: 'M2', title: 'Search page 2 is weird', expected_minutes: 60, status: 'in_progress', best_score: null, locked: false, review_attempt_id: null },
      { key: 'M3', title: 'Search is slow', expected_minutes: 45, status: 'not_started', best_score: null, locked: true, review_attempt_id: null },
    ],
    skills: [
      { name: 'REST API design', rubric_skill: 'REST API design', level: 4 },
      { name: 'Testing', rubric_skill: 'Testing', level: null },
      { name: 'Reading other people’s code', rubric_skill: null, level: null },
    ],
    current_level: 'new_grad',
    promotion_progress: promotion,
    ...overrides,
  }
}

function server(routes: Record<string, Reply | (() => Reply)> = {}, me: Reply = { status: 200, body: student }) {
  return fakeServer({
    'GET /api/auth/me': me,
    [`GET /api/courses/${course.id}`]: { status: 200, body: course },
    [`GET /api/courses/${course.id}/dashboard`]: { status: 200, body: dashboard() },
    ...routes,
  })
}

function renderAt(path = `/courses/${course.id}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const row = (name: RegExp) => screen.getByRole('rowheader', { name }).closest('tr')!

describe('The office dashboard', () => {
  it('shows the course, the missions with time, status and best score, and one ink button for the next step', async () => {
    server()
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    // The title is set in an effect, which can run just after the heading shows on a slow runner.
    await waitFor(() => expect(document.title).toContain(course.title))
    expect(screen.getByText('Pat Kim')).toBeInTheDocument()
    expect(screen.getByText('New grad')).toBeInTheDocument()
    expect(screen.getByText('1 of 3')).toBeInTheDocument()

    const missions = screen.getByRole('table', { name: /Your missions/ })
    expect(within(missions).getAllByRole('row')).toHaveLength(4)
    const m1 = row(/^M1$/)
    expect(m1).toHaveTextContent('Passed')
    expect(m1.textContent).toContain(`4.2 out${nb}of${nb}5`)
    expect(m1.textContent).toContain(`About 45${nb}min`)
    expect(within(m1).getByRole('link', { name: 'Let people save listings' })).toHaveAttribute(
      'href',
      `/courses/${course.id}/missions/M1`,
    )
    // The score links to the review it comes from; a mission without one has no link.
    expect(within(m1).getByRole('link', { name: 'See the review of M1' })).toHaveAttribute('href', '/attempts/12')
    expect(row(/^M2$/)).toHaveTextContent('In progress')
    expect(row(/^M2$/)).toHaveTextContent('No score yet')
    expect(within(row(/^M2$/)).queryByRole('link', { name: /See the review/ })).toBeNull()
    // M3 waits for M2: no link, and it says when it opens.
    const m3 = row(/^M3$/)
    expect(m3.textContent).toContain(`Opens after${nb}M2`)
    expect(within(m3).queryByRole('link')).toBeNull()
    expect(m3.textContent).toContain(`Rosa${nb}(AI) will ask`)

    // One ink button: carry on with M2.
    const inks = document.querySelectorAll('a.button:not(.button-outline), button.button:not(.button-outline)')
    expect([...inks].map((ink) => ink.textContent)).toEqual(['Continue M2'])
    expect(screen.getByRole('link', { name: 'Continue M2' })).toHaveAttribute('href', `/courses/${course.id}/missions/M2`)
  })

  it('checks the promotion rule against the scores so far', async () => {
    server()
    renderAt()
    await screen.findByRole('heading', { level: 2, name: 'Next promotion: Software engineer' })
    expect(screen.getByText(/Pass M1, M2 and M3 with an average of at least 3.5/)).toBeInTheDocument()
    const rule = screen.getByRole('table', { name: 'The rule, checked against your scores' })
    expect(rule).toHaveTextContent('1 of 3 passed')
    expect(rule).toHaveTextContent('Average so far 4.2, from 5 of 16 rubric items')
    expect(rule).toHaveTextContent('Lowest so far 3')
    // Nothing is met until every mission passed and every item is scored.
    expect(within(rule).queryByText('Met')).toBeNull()
    expect(rule.querySelector('tfoot')).toHaveTextContent('PromotionNot yet')
  })

  it('says the rule is met when the student is eligible', async () => {
    server({
      [`GET /api/courses/${course.id}/dashboard`]: {
        status: 200,
        body: dashboard({
          promotion_progress: {
            ...promotion,
            passed_missions: 3,
            average_score: 4,
            rubric_items_scored: 16,
            lowest_item_score: 2,
            eligible: true,
          },
        }),
      },
    })
    renderAt()
    const rule = await screen.findByRole('table', { name: 'The rule, checked against your scores' })
    expect(within(rule).getAllByText('Met')).toHaveLength(3)
    expect(rule).toHaveTextContent('Average 4, from 16 of 16 rubric items')
    expect(rule.querySelector('tfoot')).toHaveTextContent('PromotionEligible')
    // The stored level stays new_grad; like screen 6, the dashboard shows the level the rule gives.
    expect(screen.getByRole('heading', { level: 2, name: 'Promoted to Software engineer' })).toBeInTheDocument()
    expect(screen.getByText('Your level').closest('dl')).toHaveTextContent('Your levelSoftware engineer')
    expect(screen.queryByText('New grad')).toBeNull()
  })

  it('lists the confirmed skills with their level, and the AI team', async () => {
    server()
    renderAt()
    const skills = await screen.findByRole('table', { name: 'Your level in each skill' })
    expect(within(skills).getByRole('rowheader', { name: 'REST API design' }).closest('tr')!.textContent).toContain(
      `4 out${nb}of${nb}5`,
    )
    expect(within(skills).getByRole('rowheader', { name: 'Testing' }).closest('tr')).toHaveTextContent('Not started')
    expect(skills).toHaveTextContent('No rubric item scores this skill.')

    const team = screen.getByRole('region', { name: 'Your team' })
    expect(within(team).getAllByRole('listitem')).toHaveLength(3)
    expect(team.textContent).toContain(`Maya Okafor Mentor${nb}(AI)`)
    expect(team.textContent).toContain(`Rosa Lindqvist Senior engineer${nb}(AI)`)
  })

  it('says when the instructor has not confirmed any skill yet', async () => {
    server({ [`GET /api/courses/${course.id}/dashboard`]: { status: 200, body: dashboard({ skills: [] }) } })
    renderAt()
    expect(await screen.findByText(/has not confirmed this course’s skills yet/)).toBeInTheDocument()
  })

  it('offers to resubmit a mission with changes requested, and no ink button while every open mission waits', async () => {
    const waiting = dashboard({
      missions: [
        { key: 'M1', title: 'Let people save listings', expected_minutes: 45, status: 'needs_human_review', best_score: null, locked: false },
        { key: 'M2', title: 'Search page 2 is weird', expected_minutes: 60, status: 'submitted', best_score: null, locked: false },
        { key: 'M3', title: 'Search is slow', expected_minutes: 45, status: 'not_started', best_score: null, locked: true },
      ],
    })
    server({ [`GET /api/courses/${course.id}/dashboard`]: { status: 200, body: waiting } })
    const view = renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    expect(row(/^M1$/)).toHaveTextContent('Waiting for your instructor')
    expect(row(/^M2$/).textContent).toContain(`Waiting for Rosa${nb}(AI)`)
    expect(document.querySelector('a.button')).toBeNull()
    view.unmount()

    const changes = dashboard()
    changes.missions[1] = { ...changes.missions[1], status: 'changes_requested', best_score: 2.6 }
    server({ [`GET /api/courses/${course.id}/dashboard`]: { status: 200, body: changes } })
    renderAt()
    expect(await screen.findByRole('link', { name: 'Resubmit M2' })).toHaveClass('button')
    expect(row(/^M2$/)).toHaveTextContent('Changes requested')
  })

  it('says when the course is not open to the student (404), with the way back', async () => {
    server({ [`GET /api/courses/${course.id}/dashboard`]: { status: 404, body: { detail: 'Course not found.' } } })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('This course is not open to you')
    expect(screen.getByRole('link', { name: 'Back to your courses' })).toHaveAttribute('href', '/courses')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('offers to try again when the server does not answer', async () => {
    let answers = 0
    server({
      [`GET /api/courses/${course.id}/dashboard`]: () =>
        answers++ === 0 ? { status: 500, body: {} } : { status: 200, body: dashboard() },
    })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your missions')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: course.title })).toBeInTheDocument()
  })

  it('shows "Loading your missions" while it waits', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 200, body: student },
      [`GET /api/courses/${course.id}`]: never,
      [`GET /api/courses/${course.id}/dashboard`]: never,
    })
    renderAt()
    expect(await screen.findByText('Loading your missions…')).toBeInTheDocument()
  })

  it('is for students: an instructor does not get it', async () => {
    server({}, { status: 200, body: instructor })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: 'Your courses' })
    expect(screen.queryByRole('table', { name: /Your missions/ })).toBeNull()
  })
})

describe('Your courses', () => {
  it('links each of a student’s courses to its dashboard', async () => {
    server({ 'GET /api/courses': { status: 200, body: [course] } })
    renderAt('/courses')
    const link = await screen.findByRole('link', { name: course.title })
    expect(link).toHaveAttribute('href', `/courses/${course.id}`)
  })
})
