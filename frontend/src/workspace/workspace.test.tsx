import { EditorView } from '@codemirror/view'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { Attempt, Mission, TestRun } from '../api'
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

// Screen 3, the mission workspace, against a fake backend.

// App loads the workspace lazily. Load it once here, so the first test's waits do not include
// transforming CodeMirror, which takes several seconds on a slow CI runner.
beforeAll(() => import('./WorkspacePage'), 60_000)

const ATTEMPT = '/api/attempts/31'
const START = `POST /api/courses/${course.id}/missions/M2/attempts`
const fileUrl = (path: string) => `GET ${ATTEMPT}/files?path=${encodeURIComponent(path)}`

const brief = [
  '# SHELF-142 · Search page 2 is weird',
  '',
  '**Type:** Bug · **Reporter:** Support · **Priority:** High (start of term)',
  '',
  '"Customer searched for a course book. Says page 2 looks wrong. Can someone look?"',
  '',
  '---',
  '',
  '**Handoff from Alex** (moved to the payments team)',
  '',
  '"Picked this up on Friday. Please write down what you find in the PR."',
].join('\n')

const lastRun: TestRun = {
  status: 'passed',
  duration_ms: 2140,
  ran_at: '2026-11-25T18:03:11Z',
  tests: [{ name: 'backend/tests/test_search.py::test_first_page', outcome: 'passed' }],
  output: '1 passed in 0.41s',
}

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 31,
    course_id: course.id,
    mission_key: 'M2',
    status: 'in_progress',
    brief,
    files: [
      { path: 'README.md', editable: false, changed: false },
      { path: 'backend/routes/search.py', editable: true, changed: false },
      { path: 'backend/tests/test_search.py', editable: true, changed: false },
      { path: 'logs/api-2026-11-17.log', editable: false, changed: false },
    ],
    test_results: { visible: null, hidden: null, starting_code: null },
    pr_title: null,
    pr_description: null,
    reviews: [],
    created_at: '2026-11-25T18:00:00Z',
    submitted_at: null,
    ...overrides,
  }
}

const m2: Mission = {
  key: 'M2',
  ticket: 'SHELF-142',
  title: 'Search page 2 is weird',
  kind: 'bug',
  expected_minutes: 60,
  rubric: [
    { key: 'fix_correct', label: 'Fix is correct', source: 'hidden_tests', skill: null },
    { key: 'failing_test_first', label: 'Failing test first', source: 'review', skill: 'Testing' },
  ],
}

const searchPy = 'def search(q, page=1):\n    return []\n'
const file = (path: string, content: string, editable: boolean, changed = false): Reply => ({
  status: 200,
  body: { path, content, editable, changed },
})

function server(routes: Record<string, Reply | ((body: unknown) => Reply | Promise<Reply>)> = {}) {
  return fakeServer({
    'GET /api/auth/me': { status: 200, body: student },
    'GET /api/missions': { status: 200, body: [m2] },
    [START]: { status: 200, body: attempt() },
    [fileUrl('backend/routes/search.py')]: file('backend/routes/search.py', searchPy, true),
    [fileUrl('README.md')]: file('README.md', '# ShelfShare\n', false),
    ...routes,
  })
}

function renderAt(path = `/courses/${course.id}/missions/M2`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const opened = () => screen.findByRole('heading', { level: 1, name: 'Search page 2 is weird' })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const filesNav = () => screen.getByRole('navigation', { name: 'All files' })

async function openFile(name: string) {
  fireEvent.click(within(filesNav()).getAllByRole('button', { name: new RegExp(name) })[0])
  const content = await waitFor(() => {
    const element = document.querySelector('.cm-content')
    if (!element) throw new Error('no editor yet')
    return element as HTMLElement
  })
  return EditorView.findFromDOM(content)!
}

function type(view: EditorView, text: string) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
}

// Before as well as after: an answer that arrives after a test has ended is still stored.
beforeEach(() => sessionStorage.clear())
afterEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('Opening a mission', () => {
  it('starts the mission and shows its ticket, files and rubric', async () => {
    const api = server()
    renderAt()
    await opened()
    expect(api.callsTo(START)).toHaveLength(1)
    expect(screen.getByText('SHELF-142', { selector: '.ws-ids .mono' })).toBeInTheDocument()
    expect(screen.getByText(/about 60 minutes/)).toBeInTheDocument()

    // The ticket: its facts as terms, the customer's and Alex's words in the voice face.
    const ticket = screen.getByRole('article', { name: /Ticket SHELF-142/ })
    expect(within(ticket).getByText('Type').nextElementSibling).toHaveTextContent('Bug')
    const quotes = ticket.querySelectorAll('blockquote.voice')
    expect(quotes).toHaveLength(2)
    expect(quotes[1]).toHaveTextContent('Picked this up on Friday')
    expect(ticket.textContent).not.toMatch(/[·•]/)

    // Files to change: the name, then its folder. The rubric comes next, before the whole tree.
    const toChange = screen.getByRole('navigation', { name: 'Files you can change' })
    expect(within(toChange).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'search.py backend/routes',
      'test_search.py backend/tests',
    ])
    const side = toChange.parentElement!
    expect([...side.children].map((part) => part.querySelector('h2')?.textContent)).toEqual([
      'Files you can change',
      'What Rosa\u00A0(AI) looks for',
      'All files',
    ])
    const rubric = screen.getByRole('region', { name: 'What Rosa (AI) looks for' })
    expect(within(rubric).getByText('Fix is correct')).toHaveTextContent('Checked by hidden tests.')
    // Rosa's review prompt includes the test runs next to the diff; only the chat stays out.
    expect(rubric).toHaveTextContent('Rosa reviews your pull request and your latest test results, not this chat.')
    expect(screen.getByText('Mentor (AI)')).toBeInTheDocument()
    // The title is set in an effect, which can run just after the page shows on a slow runner.
    await waitFor(() => expect(document.title).toBe('SHELF-142 Search page 2 is weird – CourseQuest'))
  })

  it('says when a mission has not opened yet (409), with the way back', async () => {
    server({ [START]: { status: 409, body: { detail: 'M3 opens after you pass M2.' } } })
    renderAt()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('This mission is not open yet')
    expect(alert).toHaveTextContent('M3 opens after you pass M2.')
    expect(screen.getByRole('link', { name: 'Back to your courses' })).toHaveAttribute('href', '/courses')
  })
})

describe('Files', () => {
  it('opens a file in the editor, read-only unless the mission lets the student change it', async () => {
    server()
    renderAt()
    await opened()
    const view = await openFile('README.md')
    expect(view.state.doc.toString()).toBe('# ShelfShare\n')
    expect(view.state.readOnly).toBe(true)
    expect(screen.getByText('Read-only.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close README.md' })).toBeInTheDocument()

    const search = await openFile('search.py')
    await waitFor(() => expect(search.state.doc.toString()).toBe(searchPy))
    expect(search.state.readOnly).toBe(false)
    expect(screen.getByText('You can change this file.')).toBeInTheDocument()
  })

  it('saves an edit by itself, then marks the file as edited', async () => {
    const api = server({
      [`PUT ${ATTEMPT}/files`]: (body) => file('backend/routes/search.py', (body as { content: string }).content, true, true),
    })
    renderAt()
    await opened()
    const view = await openFile('search.py')
    type(view, 'def search(q, page=1):\n    return ["changed"]\n')
    await waitFor(() => expect(api.callsTo(`PUT ${ATTEMPT}/files`)).toHaveLength(1), { timeout: 3000 })
    expect(api.callsTo(`PUT ${ATTEMPT}/files`)[0].body).toEqual({
      path: 'backend/routes/search.py',
      content: 'def search(q, page=1):\n    return ["changed"]\n',
    })
    await screen.findByText('All changes saved')
    expect(screen.getAllByText('edited')).toHaveLength(2) // in both lists
  })

  it('says when a save fails, keeps the change and saves it again on request', async () => {
    let fail = true
    const api = server({
      [`PUT ${ATTEMPT}/files`]: (body) =>
        fail
          ? { status: 409, body: { detail: 'This attempt was submitted; it cannot change.' } }
          : file('backend/routes/search.py', (body as { content: string }).content, true, true),
    })
    renderAt()
    await opened()
    const view = await openFile('search.py')
    type(view, 'x = 1\n')
    const alert = await screen.findByRole('alert', {}, { timeout: 3000 })
    expect(alert).toHaveTextContent('Could not save backend/routes/search.py')
    expect(alert).toHaveTextContent('This attempt was submitted; it cannot change.')
    expect(screen.getByText('Not saved')).toBeInTheDocument()

    fail = false
    fireEvent.click(within(alert).getByRole('button', { name: 'Save again' }))
    await screen.findByText('All changes saved')
    expect(api.callsTo(`PUT ${ATTEMPT}/files`).at(-1)?.body).toEqual({ path: 'backend/routes/search.py', content: 'x = 1\n' })
  })

  // The editor unmounts while the ticket, the pull request or a file still loading is shown. A
  // file the student changed must come back with their text, and typing must save on top of it.
  it.each(['Ticket', 'Pull request'])('keeps an edited file’s text after the %s tab', async (tab) => {
    const api = server({
      [`PUT ${ATTEMPT}/files`]: (body) => file('backend/routes/search.py', (body as { content: string }).content, true, true),
    })
    renderAt()
    await opened()
    type(await openFile('search.py'), 'def search(q, page=1):\n    return ["fixed"]\n')
    press(tab)

    const view = await openFile('search.py')
    expect(view.state.doc.toString()).toBe('def search(q, page=1):\n    return ["fixed"]\n')
    view.dispatch({ changes: { from: view.state.doc.length, insert: '# checked\n' } })
    await waitFor(
      () =>
        expect(api.callsTo(`PUT ${ATTEMPT}/files`).at(-1)?.body).toEqual({
          path: 'backend/routes/search.py',
          content: 'def search(q, page=1):\n    return ["fixed"]\n# checked\n',
        }),
      { timeout: 3000 },
    )
    await screen.findByText('All changes saved', {}, { timeout: 3000 }) // no save left pending for the next test
  })

  it('keeps an edited file’s text after another file is opened for the first time', async () => {
    server({
      [fileUrl('backend/tests/test_search.py')]: file('backend/tests/test_search.py', 'def test_first_page():\n    pass\n', true),
      [`PUT ${ATTEMPT}/files`]: (body) => file('backend/routes/search.py', (body as { content: string }).content, true, true),
    })
    renderAt()
    await opened()
    type(await openFile('search.py'), 'fixed = True\n')
    const tests = await openFile('test_search.py')
    await waitFor(() => expect(tests.state.doc.toString()).toBe('def test_first_page():\n    pass\n'))

    fireEvent.click(within(screen.getByRole('list', { name: 'Open' })).getByRole('button', { name: 'search.py' }))
    const shown = () => EditorView.findFromDOM(document.querySelector('.cm-content') as HTMLElement)!
    await waitFor(() => expect(shown().state.doc.toString()).toBe('fixed = True\n'), { timeout: 2000 })
    await screen.findByText('All changes saved', {}, { timeout: 3000 }) // no save left pending for the next test
  })

  it('reads a file again when it failed to open the first time', async () => {
    let reads = 0
    server({
      [fileUrl('backend/routes/search.py')]: () =>
        ++reads === 1 ? { status: 500, body: { detail: 'Internal Server Error' } } : file('backend/routes/search.py', searchPy, true),
    })
    renderAt()
    await opened()
    fireEvent.click(within(filesNav()).getAllByRole('button', { name: /search\.py/ })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not open backend/routes/search.py')

    const view = await openFile('search.py')
    expect(view.state.doc.toString()).toBe(searchPy)
    expect(reads).toBe(2)
  })

  it('reads a file again from its tab when it failed to open', async () => {
    let reads = 0
    server({
      [fileUrl('backend/routes/search.py')]: () =>
        ++reads === 1 ? { status: 500, body: { detail: 'Internal Server Error' } } : file('backend/routes/search.py', searchPy, true),
    })
    renderAt()
    await opened()
    fireEvent.click(within(filesNav()).getAllByRole('button', { name: /search\.py/ })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not open backend/routes/search.py')
    press('Ticket')

    fireEvent.click(within(screen.getByRole('list', { name: 'Open' })).getByRole('button', { name: 'search.py' }))
    await waitFor(() => expect(document.querySelector('.cm-content')).not.toBeNull())
    expect(reads).toBe(2)
  })

  // A slow save, an edit after it and Run tests: the tests wait for the save of the newer edit.
  it('runs the tests on the newest text when a save was still on its way', async () => {
    const puts: { content: string; answer: (reply: Reply) => void }[] = []
    const api = server({
      [`PUT ${ATTEMPT}/files`]: (body) =>
        new Promise<Reply>((resolve) => puts.push({ content: (body as { content: string }).content, answer: resolve })),
      [`POST ${ATTEMPT}/run-tests`]: { status: 200, body: lastRun },
    })
    const saved = (content: string) => file('backend/routes/search.py', content, true, true)
    renderAt()
    await opened()
    const view = await openFile('search.py')
    type(view, 'first = 1\n')
    await waitFor(() => expect(puts).toHaveLength(1), { timeout: 3000 })
    type(view, 'second = 2\n')
    // Long enough for the second edit's own save to start waiting for the first.
    await new Promise((resolve) => setTimeout(resolve, 1200))
    press('Run tests')

    puts[0].answer(saved('first = 1\n'))
    await waitFor(() => expect(puts).toHaveLength(2))
    expect(puts[1].content).toBe('second = 2\n')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(api.callsTo(`POST ${ATTEMPT}/run-tests`)).toHaveLength(0)

    puts[1].answer(saved('second = 2\n'))
    await waitFor(() => expect(api.callsTo(`POST ${ATTEMPT}/run-tests`)).toHaveLength(1))
  })
})

describe('Tests', () => {
  it('shows the last run after a reload', async () => {
    server({ [START]: { status: 200, body: attempt({ test_results: { visible: lastRun, hidden: null, starting_code: null } }) } })
    renderAt()
    await opened()
    const tests = screen.getByRole('region', { name: 'Tests' })
    expect(within(tests).getByText('The test passed')).toBeInTheDocument()
    expect(within(tests).getByText('test_first_page')).toBeInTheDocument()
  })

  it('saves first, then runs the tests and shows each result and the output', async () => {
    const api = server({
      [`PUT ${ATTEMPT}/files`]: (body) => file('backend/routes/search.py', (body as { content: string }).content, true, true),
      [`POST ${ATTEMPT}/run-tests`]: {
        status: 200,
        body: {
          ...lastRun,
          status: 'failed',
          tests: [
            { name: 'backend/tests/test_search.py::test_first_page', outcome: 'passed' },
            { name: 'backend/tests/test_search.py::test_pages_cover_every_result_once', outcome: 'failed' },
          ],
          output: 'FAILED backend/tests/test_search.py::test_pages_cover_every_result_once',
        },
      },
    })
    renderAt()
    await opened()
    const view = await openFile('search.py')
    type(view, 'changed = True\n')
    press('Run tests')

    const tests = screen.getByRole('region', { name: 'Tests' })
    await within(tests).findByText('1 of 2 tests did not pass')
    const order = api.calls.map((call) => `${call.method} ${call.path}`)
    expect(order.indexOf(`PUT ${ATTEMPT}/files`)).toBeLessThan(order.indexOf(`POST ${ATTEMPT}/run-tests`))
    const rows = within(tests).getAllByRole('listitem')
    expect(rows[1]).toHaveTextContent('Failed')
    expect(rows[1]).toHaveTextContent('test_pages_cover_every_result_once')
    expect(within(tests).getByText(/FAILED backend/).closest('details')).toHaveAttribute('open')
  })

  it('says it is running, and keeps the button from sending a second run', async () => {
    const api = server({ [`POST ${ATTEMPT}/run-tests`]: never })
    renderAt()
    await opened()
    press('Run tests')
    await screen.findByText('Running the tests…')
    expect(screen.getByRole('button', { name: 'Run tests' })).toHaveAttribute('aria-disabled', 'true')
    press('Run tests')
    expect(api.callsTo(`POST ${ATTEMPT}/run-tests`)).toHaveLength(1)
  })

  it('passes on the runner’s own words when it is busy (503)', async () => {
    server({ [`POST ${ATTEMPT}/run-tests`]: { status: 503, body: { detail: 'The test runner is busy. Try again in a minute.' } } })
    renderAt()
    await opened()
    press('Run tests')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The tests did not run')
    expect(alert).toHaveTextContent('The test runner is busy. Try again in a minute.')
  })

  it('does not run the tests when a change could not be saved', async () => {
    const api = server({ [`PUT ${ATTEMPT}/files`]: { status: 500 } })
    renderAt()
    await opened()
    const view = await openFile('search.py')
    type(view, 'broken = True\n')
    press('Run tests')
    await screen.findByText(/Some changes could not be saved/, {}, { timeout: 3000 })
    expect(api.callsTo(`POST ${ATTEMPT}/run-tests`)).toHaveLength(0)
  })

  it('has no Run tests button when the mission has no tests (M3)', async () => {
    server({
      [START]: { status: 200, body: attempt({ mission_key: 'M3', files: [{ path: 'db/schema.sql', editable: false, changed: false }] }) },
    })
    renderAt()
    await screen.findByText('This mission has no tests to run.')
    expect(screen.queryByRole('button', { name: 'Run tests' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Files you can open' })).toBeInTheDocument()
  })
})

describe('Asking Maya or Dev', () => {
  it('shows an answer’s Markdown as formatting and its citations as numbers, and sends back the words as written', async () => {
    const reply = 'Use **an index** [chunk 4].\n### A small example\n```python\nrows = sorted(rows)\n```\n* Then page.'
    const api = server({
      [`POST ${ATTEMPT}/chat`]: {
        status: 200,
        body: {
          reply,
          sources: [{ chunk_id: 4, filename: 'week-8-notes.md', locator: '§2', excerpt: 'Paging walks through rows.\n... (truncated)' }],
        },
      },
    })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'How do indexes help?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    expect((await within(chat).findByText('an index')).tagName).toBe('STRONG')
    expect(within(chat).getByText('A small example').tagName).toBe('STRONG')
    expect(within(chat).getByText('rows = sorted(rows)').closest('pre')).not.toBeNull()
    expect(within(chat).getByText(/- Then page\./)).toBeInTheDocument()
    expect(within(chat).queryByText(/chunk 4/)).toBeNull()
    expect(within(chat).getByText(/\[1\] From the course: week-8-notes\.md/)).toBeInTheDocument()
    expect(within(chat).queryByText(/truncated/)).toBeNull()

    // The next message sends the answer back exactly as the model wrote it.
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Thanks' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(2))
    const sent = api.callsTo(`POST ${ATTEMPT}/chat`)[1].body as { history: { content: string }[] }
    expect(sent.history[1].content).toBe(reply)
  })

  it('keeps triple backticks inside a sentence as text, not as the start of a code block', async () => {
    const reply = 'Run ```pytest -q``` before you push.\n```git status``` shows what changed.'
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply, sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'How do I check?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const answer = (await within(chat).findByText(/before you push\./)).closest('.turn')!
    expect(within(answer as HTMLElement).getByText('pytest -q').tagName).toBe('CODE')
    expect(within(answer as HTMLElement).getByText('git status').tagName).toBe('CODE')
    expect(answer).toHaveTextContent('Run pytest -q before you push. git status shows what changed.')
    expect(answer.querySelector('pre')).toBeNull()
  })

  // Shapes a model writes now and then: a closing fence at the end of the last code line; a fence
  // opened after words, whose fences stay text and must not turn the rest of the answer into code;
  // four backticks; a closing fence longer than the opening one; and a block in a list item.
  it.each([
    ['ends on the last code line', '```python\ndef f():\n    return 1```\n\nNext, run `pytest -q`.', 'def f():\n    return 1'],
    ['opens after words', 'Here is the code: ```python\ndef f(): pass\n```\nNext, run `pytest -q`.', null],
    ['has four backticks', '````markdown\n```python\nx = 1\n```\n````\nNext, run `pytest -q`.', '```python\nx = 1\n```'],
    ['closes with more backticks', '```\nx = 1\n````\nNext, run `pytest -q`.', 'x = 1'],
    [
      'sits in a list item',
      '1. Write a test:\n   ```python\n   def test_x():\n       assert f() == 1\n   ```\n2. Next, run `pytest -q`.',
      'def test_x():\n    assert f() == 1',
    ],
    [
      'has its code at the margin under an indented fence',
      '1. Do:\n   ```python\ndef f():\n    return 1\n   ```\n2. Next, run `pytest -q`.',
      'def f():\n    return 1',
    ],
    ['ends on a code line that ends in a backtick', '```bash\nnow=`date````\nNext, run `pytest -q`.', 'now=`date`'],
  ])('keeps the words after a code block that %s', async (_case, reply, code) => {
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply, sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Show me?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const words = await within(chat).findByText(/Next, run/)
    expect(words.closest('pre')).toBeNull()
    expect(within(words).getByText('pytest -q').tagName).toBe('CODE')
    const answer = words.closest('.turn')!
    expect(answer.querySelector('pre')?.textContent ?? null).toBe(code)
  })

  it('draws a code block whose closing fence carries a citation, and keeps the citation', async () => {
    const reply = 'Example:\n```sql\nCREATE INDEX i ON t(c);\n```[chunk 4]\nThis makes lookups by `price` fast.'
    const sources = [{ chunk_id: 4, filename: 'week-8-notes.md', locator: null, excerpt: 'Indexes speed up lookups.' }]
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply, sources } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'How do I index?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const words = await within(chat).findByText(/This makes lookups by/)
    const line = words.closest('.turn-line')!
    expect(line.querySelector('pre')?.textContent).toBe('CREATE INDEX i ON t(c);')
    expect(within(words).getByText('price').tagName).toBe('CODE')
    expect(line.textContent).toBe('Example:\nCREATE INDEX i ON t(c);[1]\nThis makes lookups by price fast.')
  })

  it('does not indent a citation that starts a line', async () => {
    const reply = 'Indexes cost write time.\n[chunk 4] Measure first.'
    const sources = [{ chunk_id: 4, filename: 'week-8-notes.md', locator: null, excerpt: 'Measure first.' }]
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply, sources } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Why not always index?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const line = (await within(chat).findByText(/Measure first\./, { selector: '.turn-line *' })).closest('.turn-line')!
    expect(line.textContent).toBe('Indexes cost write time.\n[1] Measure first.')
  })

  it('shows code inside bold, and bold inside a heading, without Markdown marks', async () => {
    const reply = '### **Step 1**\n* **`page_size`**: rows on a page\n### The `offset` parameter'
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply, sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'What do I set?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const answer = (await within(chat).findByText(/rows on a page/)).closest('.turn') as HTMLElement
    expect(within(answer).getByText('Step 1').tagName).toBe('STRONG')
    expect(within(answer).getByText('page_size').closest('strong')).not.toBeNull()
    expect(within(answer).getByText('page_size').tagName).toBe('CODE')
    expect(within(answer).getByText('offset').tagName).toBe('CODE')
    expect(answer.querySelector('.turn-line')!.textContent).not.toMatch(/[*`]/)
  })

  it('sends with Enter, but not with the Enter that confirms an input-method candidate', async () => {
    const api = server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply: 'An index is a sorted copy.', sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    const field = within(chat).getByLabelText(/Message to Maya/)
    fireEvent.change(field, { target: { value: 'What is an index?' } })
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
    expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(0)
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 })
    await within(chat).findByText('An index is a sorted copy.')
    expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(1)
  })

  it('says when a safety check replaced the answer with the standard hint', async () => {
    const hint = 'I cannot hand you the fix. Pick the smallest next step.'
    server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply: hint, sources: [], replaced: true } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Just give me the fix.' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await within(chat).findByText(hint)
    expect(within(chat).getByText('A safety check replaced Maya’s answer with this standard hint.')).toBeInTheDocument()
  })

  it('says who is answering and counts the seconds, also while the student looks at Dev', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: never })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Where do I start?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const words = await within(chat).findByText(/Maya Okafor is answering\. This can take a minute/)
    const seconds = words.closest('[role="status"]')!.querySelector('.waiting-seconds')!
    expect(seconds).toHaveAttribute('aria-hidden', 'true')
    expect(seconds.textContent).toMatch(/^\d+ s$/)

    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    expect(within(chat).getByText(/Maya Okafor is answering/)).toBeInTheDocument()
    expect(within(chat).queryByText(/Dev Kapoor is answering/)).toBeNull()
    expect(within(chat).getByRole('button', { name: 'Send' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('sends the message with the earlier turns, and shows the answer and its sources', async () => {
    const api = server({
      [`POST ${ATTEMPT}/chat`]: {
        status: 200,
        body: {
          reply: 'Work out by hand which row page 1 should start at.',
          sources: [{ chunk_id: 4, filename: 'week-8-notes.md', locator: '§2', excerpt: 'Paging walks through rows.' }],
        },
      },
    })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Where do I start?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await within(chat).findByText('Work out by hand which row page 1 should start at.')
    expect(api.callsTo(`POST ${ATTEMPT}/chat`)[0].body).toEqual({ agent: 'maya', message: 'Where do I start?', history: [] })
    expect(within(chat).getByText(/From the course: week-8-notes\.md, §2/)).toBeInTheDocument()
    // The student's own line is in the voice face; the AI's is not.
    expect(within(chat).getByText('Where do I start?')).toHaveClass('voice')

    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'And then?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(2))
    expect((api.callsTo(`POST ${ATTEMPT}/chat`)[1].body as { history: unknown[] }).history).toEqual([
      { role: 'student', content: 'Where do I start?' },
      { role: 'agent', content: 'Work out by hand which row page 1 should start at.' },
    ])
  })

  it('keeps one conversation per character, and asks Dev as the teammate', async () => {
    const api = server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply: 'It is in backend/routes.', sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    expect(within(chat).getByRole('button', { name: /Dev/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(within(chat).getByLabelText(/Message to Dev/), { target: { value: 'Where is search?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await within(chat).findByText('It is in backend/routes.')
    expect((api.callsTo(`POST ${ATTEMPT}/chat`)[0].body as { agent: string }).agent).toBe('dev')

    fireEvent.click(within(chat).getByRole('button', { name: /Maya/ }))
    expect(within(chat).queryByText('It is in backend/routes.')).not.toBeInTheDocument()
  })

  it('says when Maya is in a meeting (503), and keeps the question', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: { status: 503, body: { detail: 'Maya is in a meeting, try again in a minute.' } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    const field = within(chat).getByLabelText(/Message to Maya/)
    fireEvent.change(field, { target: { value: 'Just tell me the fix?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const alert = await within(chat).findByRole('alert')
    expect(alert).toHaveTextContent('Maya is in a meeting, try again in a minute.')
    expect(field).toHaveValue('Just tell me the fix?')
  })

  it('puts a failed question back in the box of whoever was asked, not over the other one', async () => {
    const maya = later()
    server({ [`POST ${ATTEMPT}/chat`]: maya.route })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Where do I start?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await within(chat).findByText(/Maya Okafor is answering/)
    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    fireEvent.change(within(chat).getByLabelText(/Message to Dev/), { target: { value: 'Where is search?' } })

    maya.answer({ status: 503, body: { detail: 'Maya is in a meeting, try again in a minute.' } })
    expect(await within(chat).findByRole('alert')).toHaveTextContent('No answer from Maya')
    expect(within(chat).getByLabelText(/Message to Dev/)).toHaveValue('Where is search?')
    fireEvent.click(within(chat).getByRole('button', { name: /Maya/ }))
    expect(within(chat).getByLabelText(/Message to Maya/)).toHaveValue('Where do I start?')
  })

  it('says Maya is in a meeting when the server gives up waiting (504), and keeps the question', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: gatewayTimeout })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    const field = within(chat).getByLabelText(/Message to Maya/)
    fireEvent.change(field, { target: { value: 'Why is page 2 wrong?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const alert = await within(chat).findByRole('alert')
    expect(alert).toHaveTextContent('Maya is in a meeting, try again in a minute.')
    expect(field).toHaveValue('Why is page 2 wrong?')
    expect(within(chat).queryByText('Why is page 2 wrong?', { selector: 'li *' })).toBeNull()
  })

  it('says Dev is in a meeting when the answer comes too late', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: timedOut })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    fireEvent.change(within(chat).getByLabelText(/Message to Dev/), { target: { value: 'Where is search?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    expect(await within(chat).findByRole('alert')).toHaveTextContent('Dev is in a meeting, try again in a minute.')
  })

  it('says the server is not responding, not that Maya is busy, when the connection drops', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: lostConnection })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'Hello?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const alert = await within(chat).findByRole('alert')
    expect(alert).toHaveTextContent('The CourseQuest server is not responding. Try again in a minute.')
    expect(alert).not.toHaveTextContent('in a meeting')
  })

  it('passes on the backend’s words when the student sends too many messages (429)', async () => {
    server({ [`POST ${ATTEMPT}/chat`]: { status: 429, body: { detail: 'Too many chat messages. Wait a minute and try again.' } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'One more?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    expect(await within(chat).findByRole('alert')).toHaveTextContent('Too many chat messages. Wait a minute and try again.')
  })

  describe('in a window so short that the whole chat pane scrolls', () => {
    // The pane is 300 px tall and 1000 px long; the newest turn starts 500 px above its top.
    beforeEach(() => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
        return this.classList.contains('ws-chat') ? 1000 : 0
      })
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
        return this.classList.contains('ws-chat') ? 300 : 0
      })
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return new DOMRect(0, this.classList.contains('turn') ? -500 : 0, 0, 0)
      })
      sessionStorage.setItem(
        'coursequest.chat.31.maya',
        JSON.stringify([
          { role: 'student', content: 'Why is page 2 wrong?' },
          { role: 'agent', content: 'A long answer.' },
        ]),
      )
    })
    const pane = () => document.querySelector('.ws-chat') as HTMLElement

    it('shows an answer from its first line', async () => {
      server()
      renderAt()
      await opened()
      await waitFor(() => expect(pane().scrollTop).toBe(500))
    })

    it('keeps the alert in view when a question fails', async () => {
      server({ [`POST ${ATTEMPT}/chat`]: { status: 503, body: { detail: 'Maya is in a meeting, try again in a minute.' } } })
      renderAt()
      await opened()
      const chat = screen.getByRole('complementary', { name: 'Ask for help' })
      fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'And page 3?' } })
      fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
      await within(chat).findByRole('alert')
      await waitFor(() => expect(pane().scrollTop).toBe(1000))
    })

    it('keeps the wait in view after the student sends a question', async () => {
      server({ [`POST ${ATTEMPT}/chat`]: never })
      renderAt()
      await opened()
      const chat = screen.getByRole('complementary', { name: 'Ask for help' })
      fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'And page 3?' } })
      fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
      await within(chat).findByText(/Maya Okafor is answering/)
      await waitFor(() => expect(pane().scrollTop).toBe(1000))
    })

    it('leaves Dev’s conversation where it is when Maya answers', async () => {
      const maya = later()
      server({ [`POST ${ATTEMPT}/chat`]: maya.route })
      renderAt()
      await opened()
      const chat = screen.getByRole('complementary', { name: 'Ask for help' })
      fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'And page 3?' } })
      fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
      await within(chat).findByText(/Maya Okafor is answering/)
      fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
      pane().scrollTop = 200 // the student scrolls up in Dev's conversation

      maya.answer({ status: 200, body: { reply: 'Count the rows by hand.', sources: [] } })
      await waitFor(() => expect(within(chat).queryByText(/Maya Okafor is answering/)).toBeNull())
      expect(pane().scrollTop).toBe(200)
    })
  })

  it('asks for a message before sending', async () => {
    const api = server()
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    expect(within(chat).getByText('Write a message first.')).toBeInTheDocument()
    expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(0)
  })

  it('does not show the empty box’s error on the other character’s box', async () => {
    server()
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    fireEvent.change(within(chat).getByLabelText(/Message to Dev/), { target: { value: 'Where is search?' } })
    fireEvent.click(within(chat).getByRole('button', { name: /Maya/ }))
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    expect(within(chat).getByText('Write a message first.')).toBeInTheDocument()

    fireEvent.click(within(chat).getByRole('button', { name: /Dev/ }))
    expect(within(chat).queryByText('Write a message first.')).toBeNull()
    expect(within(chat).getByLabelText(/Message to Dev/)).not.toHaveAttribute('aria-invalid')
  })

  // A failed question comes back before what was typed while waiting; together they can be longer
  // than the server takes, which would answer 422 and look like a broken chat.
  it('asks for a shorter message, without sending, when a failed question and a new one pass the limit', async () => {
    const maya = later()
    const api = server({ [`POST ${ATTEMPT}/chat`]: maya.route })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    const field = within(chat).getByLabelText(/Message to Maya/)
    fireEvent.change(field, { target: { value: 'a'.repeat(1500) } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await within(chat).findByText(/Maya Okafor is answering/)
    fireEvent.change(field, { target: { value: 'b'.repeat(600) } })
    maya.answer({ status: 503, body: { detail: 'Maya is in a meeting, try again in a minute.' } })
    await within(chat).findByRole('alert')
    expect((field as HTMLTextAreaElement).value).toHaveLength(2102)

    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    const error = within(chat).getByText('The message can be at most 2,000 characters; this one has 2,102.')
    // Announced, since Enter sends from the box, and the student lands on the box to shorten it.
    expect(error.closest('[role="alert"]')).not.toBeNull()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveFocus()
    expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(1)
  })

  // The history cuts each earlier turn to 2,000 characters; half an emoji would make the server
  // fail every later message to that character.
  it('does not cut an emoji in half in the earlier turns it sends', async () => {
    const reply = `${'a'.repeat(1999)}😀${'b'.repeat(100)}`
    sessionStorage.setItem(
      'coursequest.chat.31.maya',
      JSON.stringify([
        { role: 'student', content: 'Explain paging?' },
        { role: 'agent', content: reply },
      ]),
    )
    const api = server({ [`POST ${ATTEMPT}/chat`]: { status: 200, body: { reply: 'Sure.', sources: [] } } })
    renderAt()
    await opened()
    const chat = screen.getByRole('complementary', { name: 'Ask for help' })
    fireEvent.change(within(chat).getByLabelText(/Message to Maya/), { target: { value: 'And page 2?' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.callsTo(`POST ${ATTEMPT}/chat`)).toHaveLength(1))
    const sent = api.callsTo(`POST ${ATTEMPT}/chat`)[0].body as { history: { content: string }[] }
    expect(sent.history[1].content).toBe('a'.repeat(1999))
  })
})
