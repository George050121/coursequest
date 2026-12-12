import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from '../App'
import {
  course,
  fakeServer,
  instructor,
  never,
  signedOut,
  student,
  tooManyRequests,
  type Reply,
} from '../testing/fakeServer'

// Shows the current path and query, so a test can see where the app went.
function Where() {
  const location = useLocation()
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>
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
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const failure = (status: number, detail: string): Reply => ({ status, body: { detail } })
const offline = () => {
  throw new TypeError('Failed to fetch')
}

function fillSignUp({ role = 'student', invite = '' }: { role?: 'student' | 'instructor'; invite?: string } = {}) {
  if (role === 'instructor') fireEvent.click(screen.getByRole('radio', { name: 'Instructor' }))
  fill('Your name', role === 'student' ? 'Jordan Lee' : 'Pat Kim')
  fill('Email address', role === 'student' ? 'jordan.lee@example.edu' : 'pat.kim@example.edu')
  fill('Password', 'a long test password')
  if (role === 'instructor') fill('Instructor invite code', invite)
}

function fillSignIn() {
  fill('Email address', 'jordan.lee@example.edu')
  fill('Password', 'a long test password')
}

describe('Sign-up', () => {
  it('signs a student up, joins a course with a code and lands on their courses', async () => {
    let courses: unknown[] = []
    const server = fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/signup': { status: 201, body: student },
      'POST /api/courses/join': () => {
        courses = [course]
        return { status: 200, body: course }
      },
      'GET /api/courses': () => ({ status: 200, body: courses }),
    })
    renderAt('/signup')

    await heading('Create an account')
    fillSignUp()
    press('Create account')

    await heading('Join your course')
    expect(server.callsTo('POST /api/auth/signup')[0].body).toEqual({
      role: 'student',
      display_name: 'Jordan Lee',
      email: 'jordan.lee@example.edu',
      password: 'a long test password',
    })
    // Codes are read out or copied with spaces and hyphens, in any case.
    fill('Join code', ' fsw7-q4kx ')
    press('Join course')

    await heading('Your courses')
    expect(server.callsTo('POST /api/courses/join')[0].body).toEqual({ join_code: 'FSW7Q4KX' })
    expect(screen.getByText('You joined Full-Stack Web Development (sample).').closest('[role="status"]')).not.toBeNull()
    const entry = (await screen.findByRole('heading', { level: 2, name: course.title })).closest('li')!
    expect(entry).toHaveTextContent('InstructorPat Kim')
    expect(entry).toHaveTextContent('Your levelNew grad')
    expect(screen.getByRole('navigation', { name: 'Account' })).toHaveTextContent('Signed in as Jordan Lee')
    // The session is a cookie: every request is same-origin, so the browser sends it.
    for (const call of server.calls) expect(call.init.credentials, call.path).toBe('same-origin')
  })

  it('asks for the invite code only when signing up as an instructor, and sends it', async () => {
    const server = fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/signup': { status: 201, body: instructor },
      'GET /api/courses': { status: 200, body: [] },
    })
    renderAt('/signup')

    await heading('Create an account')
    expect(screen.queryByLabelText('Instructor invite code')).toBeNull()
    fillSignUp({ role: 'instructor', invite: ' test-invite ' })
    press('Create account')

    await heading('Your courses')
    expect(server.callsTo('POST /api/auth/signup')[0].body).toEqual({
      role: 'instructor',
      display_name: 'Pat Kim',
      email: 'pat.kim@example.edu',
      password: 'a long test password',
      invite_code: 'test-invite',
    })
    expect(await screen.findByText('You have no courses yet.')).toBeInTheDocument()
  })

  it('checks the form before sending it, and moves focus to the first problem', async () => {
    const server = fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/signup')

    await heading('Create an account')
    fill('Email address', 'jordan.lee')
    fill('Password', 'short')
    press('Create account')

    const name = screen.getByLabelText('Your name')
    expect(name).toHaveFocus()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveAccessibleDescription('Your instructor sees this name. Error: Enter your name.')
    expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription(
      'Error: Enter an email address in the right format, like jordan.lee@example.edu.',
    )
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      'At least 8 characters. Error: Use at least 8 characters.',
    )
    expect(server.callsTo('POST /api/auth/signup')).toHaveLength(0)

    fireEvent.click(screen.getByRole('radio', { name: 'Instructor' }))
    fill('Your name', 'Pat Kim')
    fill('Email address', 'pat.kim@example.edu')
    fill('Password', 'a long test password')
    press('Create account')
    expect(screen.getByLabelText('Instructor invite code')).toHaveFocus()
    expect(screen.getByText('Enter the instructor invite code.')).toBeInTheDocument()
    expect(server.callsTo('POST /api/auth/signup')).toHaveLength(0)
  })

  it('says plainly that the email address is taken (409), with a way to sign in', async () => {
    fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/signup': failure(409, 'An account with this email already exists.'),
    })
    renderAt('/signup?next=%2Fjoin')

    await heading('Create an account')
    fillSignUp()
    press('Create account')

    const email = screen.getByLabelText('Email address')
    expect(await screen.findByText(/An account with this email address already exists\./)).toBeInTheDocument()
    expect(email).toHaveFocus()
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute('href', '/signin?next=%2Fjoin')
  })

  it('says plainly that the invite code is wrong (403)', async () => {
    fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/signup': failure(403, 'Instructor sign-up needs a valid invite code.'),
    })
    renderAt('/signup')

    await heading('Create an account')
    fillSignUp({ role: 'instructor', invite: 'wrong' })
    press('Create account')

    expect(await screen.findByText('This invite code is not right. Check it and try again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Instructor invite code')).toHaveFocus()
    expect(where()).toBe('/signup')
  })

  it('opens with Instructor chosen from ?role=instructor', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/signup?role=instructor')

    await heading('Create an account')
    expect(screen.getByRole('radio', { name: 'Instructor' })).toBeChecked()
    expect(screen.getByLabelText('Instructor invite code')).toBeInTheDocument()
  })

  it('says what each role means, and shows the screens that role will use', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/signup')

    await heading('Create an account')
    expect(screen.getByRole('radio', { name: 'Student' })).toHaveAccessibleDescription(
      'Join with a code from your instructor.',
    )
    expect(screen.getByRole('radio', { name: 'Instructor' })).toHaveAccessibleDescription(
      'Needs the instructor invite code.',
    )
    const students = screen.getByRole('complementary', { name: 'What students do in CourseQuest' })
    expect(within(students).getByRole('figure')).toHaveAccessibleName('Demo with sample data')

    fireEvent.click(screen.getByRole('radio', { name: 'Instructor' }))
    const instructors = screen.getByRole('complementary', { name: 'What instructors do in CourseQuest' })
    expect(within(instructors).getByRole('figure')).toHaveAccessibleName('One entry from the instructor review screen.')
  })

  it('shows the password on request, and hides it again when the form is sent', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut, 'POST /api/auth/signup': never })
    renderAt('/signup')

    await heading('Create an account')
    const password = screen.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    press('Show password')
    expect(password).toHaveAttribute('type', 'text')
    expect(screen.getByText('Your password is visible.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveTextContent('Hide')
    press('Hide password')
    expect(password).toHaveAttribute('type', 'password')
    expect(screen.getByText('Your password is hidden.')).toBeInTheDocument()

    press('Show password')
    fillSignUp()
    press('Create account')
    expect(password).toHaveAttribute('type', 'password')
  })
})

describe('Sign-in', () => {
  it('signs in and lands on the courses', async () => {
    const server = fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/login': { status: 200, body: student },
      'GET /api/courses': { status: 200, body: [course] },
    })
    renderAt('/signin')

    await heading('Sign in')
    fillSignIn()
    press('Sign in')

    await heading('Your courses')
    expect(server.callsTo('POST /api/auth/login')[0].body).toEqual({
      email: 'jordan.lee@example.edu',
      password: 'a long test password',
    })
    expect(where()).toBe('/courses')
  })

  it('shows the demo beside the form', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/signin')

    await heading('Sign in')
    const aside = screen.getByRole('complementary', { name: 'What students do in CourseQuest' })
    expect(within(aside).getByRole('figure')).toHaveAccessibleName('Demo with sample data')
    expect(within(within(aside).getByRole('list', { name: 'Steps in the demo' })).getAllByRole('button')).toHaveLength(7)
    // The page has no app header: the wordmark above the form goes to the home page.
    expect(screen.queryByRole('navigation', { name: 'Account' })).toBeNull()
    expect(screen.getByRole('link', { name: 'CourseQuest' })).toHaveAttribute('href', '/')
  })

  it('says plainly that the email or password is wrong (401)', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut, 'POST /api/auth/login': failure(401, 'Wrong email or password.') })
    renderAt('/signin')

    await heading('Sign in')
    fillSignIn()
    press('Sign in')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Wrong email or password')
    expect(alert).toHaveTextContent('Check both and try again.')
    expect(where()).toBe('/signin')
  })

  it('checks that both fields are filled in', async () => {
    const server = fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/signin')

    await heading('Sign in')
    press('Sign in')

    expect(screen.getByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email address')).toHaveFocus()
    expect(server.callsTo('POST /api/auth/login')).toHaveLength(0)
  })

  it.each([
    ['too many tries (429)', () => tooManyRequests, 'Too many tries', 'Wait a minute, then try again.'],
    ['the server does not answer', offline, 'Could not sign in', 'The CourseQuest server is not responding.'],
    ['the server fails (502)', () => ({ status: 502, body: '<html>Bad Gateway</html>' }), 'Could not sign in', 'Something went wrong on the CourseQuest server.'],
  ])('says plainly when %s', async (_case, login, title, text) => {
    fakeServer({ 'GET /api/auth/me': signedOut, 'POST /api/auth/login': login })
    renderAt('/signin')

    await heading('Sign in')
    fillSignIn()
    press('Sign in')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(title)
    expect(alert).toHaveTextContent(text)
  })

  it('says plainly when sign-up meets the rate limit (429)', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut, 'POST /api/auth/signup': tooManyRequests })
    renderAt('/signup')

    await heading('Create an account')
    fillSignUp()
    press('Create account')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Too many tries')
    expect(alert).toHaveTextContent('This network made too many attempts in a short time. Wait a minute, then try again.')
  })

  it('sends one request at a time and says it is signing in', async () => {
    const server = fakeServer({ 'GET /api/auth/me': signedOut, 'POST /api/auth/login': never })
    renderAt('/signin')

    await heading('Sign in')
    fillSignIn()
    press('Sign in')
    const button = screen.getByRole('button', { name: 'Sign in' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Signing in…')).toBeInTheDocument()
    press('Sign in')
    expect(server.callsTo('POST /api/auth/login')).toHaveLength(1)
  })

  it('goes on to a page on this site only', async () => {
    fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/login': { status: 200, body: student },
      'GET /api/courses': { status: 200, body: [] },
    })
    renderAt('/signin?next=%2F%2Fexample.com')

    await heading('Sign in')
    fillSignIn()
    press('Sign in')

    await heading('Your courses')
    expect(where()).toBe('/courses')
  })

  it('sends a user who is already signed in on to their courses', async () => {
    fakeServer({ 'GET /api/auth/me': { status: 200, body: student }, 'GET /api/courses': { status: 200, body: [] } })
    renderAt('/signin')

    await heading('Your courses')
    expect(where()).toBe('/courses')
  })
})

describe('Joining a course', () => {
  it('says plainly that no course has the code (404)', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 200, body: student },
      'POST /api/courses/join': failure(404, 'No course has this join code.'),
    })
    renderAt('/join')

    await heading('Join your course')
    fill('Join code', 'ABCD2345')
    press('Join course')

    expect(await screen.findByText('No course has this join code. Check it with your instructor.')).toBeInTheDocument()
    const code = screen.getByLabelText('Join code')
    expect(code).toHaveFocus()
    expect(code).toHaveAttribute('aria-invalid', 'true')
  })

  it('checks that the code is there and whole before sending it', async () => {
    const server = fakeServer({ 'GET /api/auth/me': { status: 200, body: student } })
    renderAt('/join')

    await heading('Join your course')
    press('Join course')
    expect(screen.getByText('Enter the join code.')).toBeInTheDocument()
    fill('Join code', 'AB')
    press('Join course')
    expect(screen.getByText('Enter the whole join code. It has 8 letters and numbers.')).toBeInTheDocument()
    expect(server.callsTo('POST /api/courses/join')).toHaveLength(0)
  })

  it('shows a student who has no course the way to join one', async () => {
    fakeServer({ 'GET /api/auth/me': { status: 200, body: student }, 'GET /api/courses': { status: 200, body: [] } })
    renderAt('/courses')

    expect(await screen.findByText('You have not joined a course yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Join a course' })).toHaveAttribute('href', '/join')
  })

  it('shows an instructor the join code of each course they teach', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 200, body: instructor },
      'GET /api/courses': { status: 200, body: [{ ...course, join_code: 'FSW7Q4KX', level: null }] },
    })
    renderAt('/courses')

    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Join code' })).toBeInTheDocument()
    expect(within(table).getByRole('cell', { name: 'FSW7Q4KX' })).toBeInTheDocument()
  })
})

describe('Protected pages', () => {
  it('sends a signed-out user to sign in, then back to the page with its code', async () => {
    fakeServer({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/login': { status: 200, body: student },
    })
    renderAt('/join?code=FSW7Q4KX')

    await heading('Sign in')
    expect(where()).toBe('/signin?next=%2Fjoin%3Fcode%3DFSW7Q4KX')
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/signup?next=%2Fjoin%3Fcode%3DFSW7Q4KX',
    )
    fillSignIn()
    press('Sign in')

    await heading('Join your course')
    expect(screen.getByLabelText('Join code')).toHaveValue('FSW7Q4KX')
  })

  it('keeps an instructor out of the join page', async () => {
    fakeServer({ 'GET /api/auth/me': { status: 200, body: instructor }, 'GET /api/courses': { status: 200, body: [] } })
    renderAt('/join')

    await heading('Your courses')
    expect(where()).toBe('/courses')
  })

  it('says when the server does not answer, and tries again', async () => {
    let up = false
    fakeServer({
      'GET /api/auth/me': () => (up ? { status: 200, body: student } : offline()),
      'GET /api/courses': { status: 200, body: [course] },
    })
    renderAt('/courses')

    expect(await screen.findByRole('alert')).toHaveTextContent('The CourseQuest server is not responding.')
    up = true
    press('Try again')
    await heading('Your courses')
  })

  it('signs out', async () => {
    const server = fakeServer({
      'GET /api/auth/me': { status: 200, body: student },
      'GET /api/courses': { status: 200, body: [course] },
      'POST /api/auth/logout': { status: 204 },
    })
    renderAt('/courses')

    await heading('Your courses')
    press('Sign out')

    await heading('Sign in')
    expect(screen.getByText('You have signed out.')).toBeInTheDocument()
    expect(server.callsTo('POST /api/auth/logout')).toHaveLength(1)
    expect(screen.queryByRole('navigation', { name: 'Account' })).toBeNull()
  })

  it('says so when signing out fails, and stays signed in', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 200, body: student },
      'GET /api/courses': { status: 200, body: [course] },
      'POST /api/auth/logout': offline,
    })
    renderAt('/courses')

    await heading('Your courses')
    press('Sign out')

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out.')
    expect(where()).toBe('/courses')
  })

  it('answers an unknown path with a page that says so', async () => {
    fakeServer({ 'GET /api/auth/me': signedOut })
    renderAt('/nowhere')

    await heading('Page not found')
    // The title is set in an effect, which can run just after the heading shows on a slow runner.
    await waitFor(() => expect(document.title).toBe('Page not found – CourseQuest'))
  })
})

// The copy rules of docs/design.md, rule 12, on these screens too.
const bannedCharacters =
  /(?![©®™])\p{Extended_Pictographic}|[←-⇿➔-➿⟰-⟿⤀-⥿⬀-⯿\u{1F800}-\u{1F8FF}]|->|=>|[·•‧∙⋅・]|[—―⸺⸻]/u

describe('Copy', () => {
  it.each([
    ['/signin', 'Sign in', signedOut],
    ['/signup', 'Create an account', signedOut],
    ['/signup?role=instructor', 'Create an account', signedOut],
    ['/join', 'Join your course', { status: 200, body: student }],
    ['/courses', 'Your courses', { status: 200, body: student }],
    ['/courses', 'Your courses', { status: 200, body: instructor }],
  ] as const)('uses no emoji, arrows, middle dots or em dashes on %s', async (path, title, me) => {
    fakeServer({ 'GET /api/auth/me': me, 'GET /api/courses': { status: 200, body: [course] } })
    const { container } = renderAt(path)

    await heading(title)
    // The error messages too: submit the empty form where there is one.
    const submit = container.querySelector('form button[type="submit"]')
    if (submit) fireEvent.click(submit)
    for (const text of [container.textContent ?? '', document.title]) {
      expect(text.match(bannedCharacters)?.[0]).toBeUndefined()
    }
  })
})
