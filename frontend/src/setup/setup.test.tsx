import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from '../App'
import type { Material, Mission, Skill } from '../api'
import { fakeServer, gatewayTimeout, instructor, student, timedOut, type Reply } from '../testing/fakeServer'

// Screen 7, course setup, against a fake backend.

const course = {
  id: 9,
  title: 'CS 639 Full-Stack Web Development (sample)',
  instructor_name: 'Pat Kim',
  created_at: '2026-11-20T15:00:00Z',
  join_code: 'FSW7Q4KX',
  level: null,
}

const missions: Mission[] = [
  {
    key: 'M1',
    ticket: 'SHELF-131',
    title: 'Let people save listings',
    kind: 'feature',
    expected_minutes: 45,
    rubric: [
      { key: 'api', label: 'API', source: 'review', skill: 'REST API design' },
      { key: 'tests', label: 'Tests', source: 'review', skill: 'Testing' },
    ],
  },
  {
    key: 'M2',
    ticket: 'SHELF-142',
    title: 'Search page 2 is weird',
    kind: 'bug',
    expected_minutes: 60,
    rubric: [{ key: 'failing_test_first', label: 'Failing test first', source: 'review', skill: 'Testing' }],
  },
]

const syllabus: Material = {
  id: 1,
  filename: 'syllabus.pdf',
  content_type: 'application/pdf',
  characters: 12345,
  chunks: 14,
  uploaded_at: '2026-11-21T10:00:00Z',
}

const rest: Skill = {
  id: 5,
  name: 'REST API design',
  description: 'Designing endpoints and status codes.',
  status: 'suggested',
  rubric_skill: 'REST API design',
  source: { chunk_id: 3, material_id: 1, filename: 'syllabus.pdf', locator: 'p. 1', excerpt: 'Week 3: REST APIs.' },
}
const lateDays: Skill = { ...rest, id: 6, name: 'Late-day policy', description: '', rubric_skill: null, status: 'rejected' }

type Routes = Record<string, Reply | ((body: unknown) => Reply)>

function server(routes: Routes = {}, me: object = instructor) {
  return fakeServer({
    'GET /api/auth/me': { status: 200, body: me },
    'GET /api/missions': { status: 200, body: missions },
    [`GET /api/courses/${course.id}`]: { status: 200, body: course },
    [`GET /api/courses/${course.id}/materials`]: { status: 200, body: [syllabus] },
    [`GET /api/courses/${course.id}/skills`]: { status: 200, body: [rest, lateDays] },
    ...routes,
  })
}

function renderAt(path = `/courses/${course.id}/setup`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const inks = () => [...document.querySelectorAll('.button:not(.button-outline)')].map((ink) => ink.textContent)
const skillItem = (name: string) => screen.getByRole('listitem', { name })

function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Add a file'), { target: { files: [file] } })
}

describe('Creating a course', () => {
  it('names the course, then opens its setup with the join code', async () => {
    const api = server({
      'POST /api/courses': { status: 201, body: course },
      [`GET /api/courses/${course.id}/materials`]: { status: 200, body: [] },
      [`GET /api/courses/${course.id}/skills`]: { status: 200, body: [] },
    })
    renderAt('/courses/new')
    await screen.findByRole('heading', { level: 1, name: 'Create a course' })
    fireEvent.click(screen.getByRole('button', { name: 'Create course' }))
    expect(screen.getByText('Enter the course title.')).toBeInTheDocument()
    expect(api.callsTo('POST /api/courses')).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Course title'), { target: { value: `  ${course.title} ` } })
    fireEvent.click(screen.getByRole('button', { name: 'Create course' }))
    await screen.findByRole('heading', { level: 1, name: course.title })
    expect(api.callsTo('POST /api/courses')[0].body).toEqual({ title: course.title })
    expect(screen.getByText(/Course created/)).toBeInTheDocument()
    expect(screen.getByText('FSW7Q4KX')).toBeInTheDocument()
    expect(screen.getByText(/\/join\?code=FSW7Q4KX$/)).toBeInTheDocument()
    // No file yet: uploading is the one ink button, and there is nothing to suggest from.
    expect(inks()).toEqual(['Upload'])
    expect(screen.getByText(/Add a file first/)).toBeInTheDocument()
  })

  it('starts from Your courses, where each course opens its setup', async () => {
    server({ 'GET /api/courses': { status: 200, body: [course] } })
    renderAt('/courses')
    const link = await screen.findByRole('link', { name: course.title })
    expect(link).toHaveAttribute('href', `/courses/${course.id}/setup`)
    expect(screen.getByRole('link', { name: 'Create a course' })).toHaveAttribute('href', '/courses/new')
    expect(inks()).toEqual(['Create a course'])
  })

  it('offers to create the first course when there is none', async () => {
    server({ 'GET /api/courses': { status: 200, body: [] } })
    renderAt('/courses')
    expect(await screen.findByRole('link', { name: 'Create a course' })).toHaveClass('button')
  })
})

describe('Course setup', () => {
  it('lists the materials and the skills, each with the passage it cites', async () => {
    server()
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    const materials = screen.getByRole('table', { name: 'Uploaded course materials' })
    expect(within(materials).getByRole('rowheader', { name: 'syllabus.pdf' }).closest('tr')).toHaveTextContent(
      'syllabus.pdf1412,345Nov 21',
    )

    const item = skillItem('REST API design')
    expect(item).toHaveTextContent('Suggested, not checked yet')
    expect(item).toHaveTextContent('Week 3: REST APIs.')
    expect(item).toHaveTextContent('Found in syllabus.pdf, p. 1')
    expect(within(item).getByLabelText('Scored by')).toHaveValue('REST API design')
    expect(within(item).getByRole('option', { name: 'Testing (M1, M2)' })).toBeInTheDocument()
    // Unchecked suggestions come first; a rejected one can be confirmed again.
    const names = within(screen.getByRole('list', { name: 'Skills' }))
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent)
    expect(names).toEqual(['REST API design', 'Late-day policy'])
    expect(within(skillItem('Late-day policy')).getByRole('button', { name: 'Confirm Late-day policy' })).toBeInTheDocument()
    // With a file in, asking for skills is the one ink button.
    expect(inks()).toEqual(['Suggest skills from the materials'])
  })

  it('checks a file before sending it', async () => {
    const api = server()
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(screen.getByText('Choose a file to upload.')).toBeInTheDocument()

    choose(new File(['x'], 'notes.docx'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(screen.getByText('Upload a PDF, Markdown (.md) or text (.txt) file.')).toBeInTheDocument()

    const big = new File(['x'], 'big.pdf')
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 })
    choose(big)
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(screen.getByText('This file is 6.0 MB. Files can be at most 5 MB.')).toBeInTheDocument()
    expect(api.callsTo(`POST /api/courses/${course.id}/materials`)).toHaveLength(0)
  })

  it('uploads a file and adds it to the table', async () => {
    const notes: Material = { ...syllabus, id: 2, filename: 'week-8-notes.md', chunks: 6, characters: 4200 }
    const api = server({ [`POST /api/courses/${course.id}/materials`]: { status: 201, body: notes } })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    choose(new File(['# Week 8'], 'week-8-notes.md', { type: 'text/markdown' }))
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(await screen.findByRole('rowheader', { name: 'week-8-notes.md' })).toBeInTheDocument()
    const sent = api.callsTo(`POST /api/courses/${course.id}/materials`)[0].init.body
    expect(sent).toBeInstanceOf(FormData)
    expect(((sent as FormData).get('file') as File).name).toBe('week-8-notes.md')
  })

  it('shows the backend’s words for a file it refuses, and says when the AI is busy', async () => {
    let answers = 0
    server({
      [`POST /api/courses/${course.id}/materials`]: () =>
        answers++ === 0
          ? { status: 422, body: { detail: 'This PDF has no text to read.' } }
          : { status: 503, body: { detail: 'The AI is busy right now. Upload the file again in a minute.' } },
    })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    choose(new File(['%PDF'], 'scan.pdf'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(await screen.findByText('This PDF has no text to read.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The file was not added')
    expect(alert).toHaveTextContent('The AI is busy right now. Upload the file again in a minute.')
  })

  it('says the AI is busy when the server gives up waiting for an upload (504)', async () => {
    server({ [`POST /api/courses/${course.id}/materials`]: gatewayTimeout })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    choose(new File(['# Notes'], 'notes.md'))
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The file was not added')
    expect(alert).toHaveTextContent('The AI is busy right now. Upload the file again in a minute.')
  })

  it('asks for suggestions, then shows the whole list again', async () => {
    const testing: Skill = { ...rest, id: 7, name: 'Testing', rubric_skill: 'Testing' }
    let lists = 0
    const api = server({
      [`POST /api/courses/${course.id}/skills/suggest`]: { status: 200, body: { skills: [testing], dropped: 1, chunks_read: 12 } },
      [`GET /api/courses/${course.id}/skills`]: () => ({
        status: 200,
        body: lists++ === 0 ? [rest, lateDays] : [testing, lateDays],
      }),
    })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest skills from the materials' }))
    expect(await screen.findByText(/Found 1 skill in 12 passages\. 1 more was left out/)).toBeInTheDocument()
    expect(skillItem('Testing')).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'REST API design' })).toBeNull()
    expect(api.callsTo(`POST /api/courses/${course.id}/skills/suggest`)).toHaveLength(1)
  })

  it('says when the AI is busy instead of suggesting', async () => {
    server({
      [`POST /api/courses/${course.id}/skills/suggest`]: {
        status: 503,
        body: { detail: 'The AI is busy right now. Your files are saved; try again in a minute.' },
      },
    })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest skills from the materials' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your files are saved; try again in a minute.')
  })

  it('says the AI is busy when suggestions come too late', async () => {
    server({ [`POST /api/courses/${course.id}/skills/suggest`]: timedOut })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest skills from the materials' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI is busy right now. Try again in a minute.')
  })

  it('confirms, rejects, renames and maps a skill to a rubric skill', async () => {
    const api = server({
      [`PATCH /api/courses/${course.id}/skills/${rest.id}`]: (body) => ({
        status: 200,
        body: { ...rest, ...(body as Partial<Skill>) },
      }),
    })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    const patches = () => api.callsTo(`PATCH /api/courses/${course.id}/skills/${rest.id}`).map((call) => call.body)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm REST API design' }))
    expect(await within(skillItem('REST API design')).findByText('Confirmed')).toBeInTheDocument()

    fireEvent.change(within(skillItem('REST API design')).getByLabelText('Scored by'), { target: { value: 'Testing' } })
    await within(skillItem('REST API design')).findByDisplayValue('Testing (M1, M2)')

    fireEvent.click(screen.getByRole('button', { name: 'Rename REST API design' }))
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Designing REST APIs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByRole('heading', { level: 3, name: 'Designing REST APIs' })).toBeInTheDocument()

    expect(patches()).toEqual([{ status: 'confirmed' }, { rubric_skill: 'Testing' }, { name: 'Designing REST APIs' }])
  })

  it('adds a skill by hand', async () => {
    const added: Skill = { id: 8, name: 'Code review', description: '', status: 'confirmed', rubric_skill: null, source: null }
    const api = server({ [`POST /api/courses/${course.id}/skills`]: { status: 201, body: added } })
    renderAt()
    await screen.findByRole('heading', { level: 1, name: course.title })
    const form = screen.getByRole('form', { name: 'Add a skill by hand' })
    fireEvent.click(within(form).getByRole('button', { name: 'Add skill' }))
    expect(within(form).getByText('Enter the skill’s name.')).toBeInTheDocument()

    fireEvent.change(within(form).getByLabelText('Skill name'), { target: { value: 'Code review' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Add skill' }))
    expect(await screen.findByRole('listitem', { name: 'Code review' })).toHaveTextContent('Added by you.')
    expect(api.callsTo(`POST /api/courses/${course.id}/skills`)[0].body).toEqual({ name: 'Code review', rubric_skill: null })
  })

  it('says when the course is not the instructor’s (404)', async () => {
    server({ [`GET /api/courses/${course.id}`]: { status: 404, body: { detail: 'Course not found.' } } })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('This course is not yours to set up')
    expect(screen.getByRole('link', { name: 'Back to your courses' })).toHaveAttribute('href', '/courses')
  })

  it('is for instructors: a student goes to their courses', async () => {
    server({ 'GET /api/courses': { status: 200, body: [] } }, student)
    renderAt()
    expect(await screen.findByRole('heading', { level: 1, name: 'Your courses' })).toBeInTheDocument()
  })
})
