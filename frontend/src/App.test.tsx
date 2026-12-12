import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import indexHtml from '../index.html?raw'
import manifestJson from '../public/manifest.json?raw'
import App from './App'
import * as content from './home/content'
import { heroReview, scoreChange, team, ticket } from './home/content'
import { bannedCharacters, spoilers } from './testing/spoilers'

const pending = () => new Promise<never>(() => {})

// Text as a reader sees it: no-break spaces and line breaks count as ordinary spaces.
const plain = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim()

function renderApp(fetch: ReturnType<typeof vi.fn> = vi.fn(pending), { strict = false } = {}) {
  vi.stubGlobal('fetch', fetch)
  const app = (
    <MemoryRouter initialEntries={['/']}>
      <App />
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{app}</StrictMode> : app)
}

const footer = () => within(screen.getByRole('contentinfo'))

// What a reader or a screen reader meets: the text glued together as textContent gives it (catches
// a word split across inline elements), the text nodes joined with spaces (catches a word at the
// start of a block), and every attribute that is read out or shown.
function readableTexts(root: HTMLElement) {
  const nodes: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node.nodeValue ?? '')
  const attributes = [...root.querySelectorAll('*')].flatMap((element) =>
    ['aria-label', 'aria-description', 'title', 'alt', 'placeholder'].map((name) => element.getAttribute(name) ?? ''),
  )
  return [plain(root.textContent), plain(nodes.join(' ')), ...attributes.filter(Boolean).map(plain)]
}

// Every string a module exports, functions skipped.
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

// The words of index.html (its title, its description and the message shown without JavaScript)
// and of the manifest. Never the raw markup: <div id="root"> is code.
function headTexts() {
  const head = new DOMParser().parseFromString(indexHtml, 'text/html')
  const manifest = JSON.parse(manifestJson) as Record<string, unknown>
  return [
    head.title,
    ...[...head.querySelectorAll('meta[name="description"]')].map((meta) => meta.getAttribute('content') ?? ''),
    ...[...head.querySelectorAll('noscript')].map((noscript) => noscript.textContent ?? ''),
    ...strings([manifest.name, manifest.short_name, manifest.description]),
  ]
}

// A failure names the word it found, not the whole page.
function expectNoSpoilers(text: string) {
  for (const spoiler of spoilers) expect(text.match(spoiler)?.[0], String(spoiler)).toBeUndefined()
}

describe('App', () => {
  it('shows the headline and checks the server', () => {
    renderApp()

    const title = screen.getByRole('heading', { level: 1 })
    expect(plain(title.textContent)).toBe('Spend an afternoon as a new grad engineer at a made-up company.')
    expect(footer().getByText('Checking…')).toBeInTheDocument()
  })

  it('says the server is connected when it answers', async () => {
    renderApp(vi.fn().mockResolvedValue({ ok: true, status: 200 }))

    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('explains what to do when the server is not responding', async () => {
    renderApp(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    expect(await screen.findByText('Not responding')).toBeInTheDocument()
    expect(
      screen.getByText('The CourseQuest server is not responding. Try again in a minute.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Reason: no response')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('checks again when asked, without a second check while one is running', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementationOnce(pending)
    renderApp(fetch)

    const button = await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(button)
    expect(await screen.findByText('Checking…')).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-disabled', 'true')

    fireEvent.click(button)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('links every navigation item, and every other in-page link, to an element that exists', () => {
    const { container } = renderApp()

    const nav = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link')
    expect(nav.map((link) => link.textContent)).toEqual(['Missions', 'Promotion', 'For instructors', 'Sign in'])
    expect(nav.at(-1)).toHaveAttribute('href', '/signin')

    const inPage = container.querySelectorAll('a[href^="#"]')
    expect(inPage.length).toBeGreaterThan(nav.length - 1)
    for (const link of inPage) {
      const target = link.getAttribute('href') ?? ''
      expect(container.querySelector(target), `${target} exists`).not.toBeNull()
    }
  })

  it('focuses the main content from the skip link, and only then makes it focusable', () => {
    renderApp()

    const main = screen.getByRole('main')
    expect(main).not.toHaveAttribute('tabindex')
    fireEvent.click(screen.getByRole('link', { name: 'Skip to main content' }))
    expect(main).toHaveFocus()
    expect(main).toHaveAttribute('tabindex', '-1')
    act(() => main.blur())
    expect(main).not.toHaveAttribute('tabindex')
  })
})

describe('Server status', () => {
  it('can check again once connected', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: true, status: 200 }).mockImplementationOnce(pending)
    renderApp(fetch)

    await footer().findByText('Connected')
    const button = footer().getByRole('button', { name: 'Check again' })
    expect(button).toHaveAttribute('aria-disabled', 'false')
    fireEvent.click(button)
    expect(footer().getByText('Checking…')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('shows the answer to a check the user asked for', async () => {
    renderApp(
      vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce({ ok: true, status: 200 }),
    )

    fireEvent.click(await footer().findByRole('button', { name: 'Try again' }))
    expect(await footer().findByText('Connected', {}, { timeout: 2000 })).toBeInTheDocument()
  })

  it('ignores the answer to a check that was cancelled', async () => {
    let answerFirst: (value: unknown) => void = () => {}
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerFirst = resolve
          }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    // StrictMode runs the effect, cleans it up and runs it again: the first check is cancelled.
    renderApp(fetch, { strict: true })

    expect(await footer().findByText('Not responding')).toBeInTheDocument()
    await act(async () => answerFirst({ ok: true, status: 200 }))
    expect(footer().queryByText('Connected')).toBeNull()
  })

  it('announces each state whole, starting with its subject', async () => {
    renderApp(vi.fn().mockResolvedValue({ ok: true, status: 200 }))

    // role="status" is a polite live region.
    const region = footer().getByRole('status')
    expect(region).toHaveAttribute('aria-atomic', 'true')
    expect(plain(region.textContent)).toBe('Server status: Checking…')
    await waitFor(() => expect(plain(region.textContent)).toBe('Server status: Connected'))
  })

  it('keeps the button name while a check it started runs, and shows the check for a moment', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    renderApp(fetch)

    const button = await footer().findByRole('button', { name: 'Try again' })
    fireEvent.click(button)
    expect(footer().getByText('Checking…')).toBeInTheDocument()
    expect(button).toHaveAccessibleName('Try again')
    expect(button).toHaveAttribute('aria-disabled', 'true')

    // The answer is immediate, but "Checking…" stays up for half a second. Checked as soon as the
    // failed fetch has settled, not after a fixed sleep, which a busy CI runner can stretch past
    // the half second.
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(footer().getByText('Checking…')).toBeInTheDocument()
    expect(await footer().findByText('Not responding')).toBeInTheDocument()
    expect(button).toHaveAccessibleName('Try again')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('Page content', () => {
  it('highlights only the two safe student quotes, and only on white', () => {
    const { container } = renderApp()
    const safeQuotes = [
      'added two tests that failed before the fix and pass now',
      'return 409 if the listing is already saved',
    ]

    const marks = [...container.querySelectorAll('mark')]
    expect(new Set(marks.map((mark) => plain(mark.textContent)))).toEqual(new Set(safeQuotes))
    for (const mark of marks) {
      expect(mark.closest('q.voice'), 'rendered by StudentQuote').not.toBeNull()
    }
    // The instructors band and the sheet bars are grey: the highlighter only ever sits on white.
    expect(container.querySelector('#instructors mark, .band mark, .sheet-bar mark')).toBeNull()
  })

  it('sets words people wrote in the serif, and the AI characters in the grotesk', () => {
    renderApp()

    for (const member of team.members) {
      expect(screen.getByText(plain(member.says)).closest('.voice'), member.name).toBeNull()
    }
    // In the chat, a character (Maya) speaks in the grotesk and the student in the serif.
    for (const message of ticket.chat) {
      const line = screen.getByText(plain(message.line))
      const character = team.members.some((member) => member.name.split(' ')[0] === message.speaker)
      expect(line.closest('.voice') === null, message.speaker).toBe(character)
    }
    expect(screen.getByText(plain(ticket.customer)).closest('.voice'), 'the customer').not.toBeNull()
    expect(screen.getByText(plain(scoreChange.reason.text)).closest('.voice'), 'the instructor').not.toBeNull()
  })

  it('says that the characters are AI, starting with their first mention', () => {
    const { container } = renderApp()

    const blocks = [...container.querySelectorAll('p, li, dt, dd, td, th, h1, h2, h3, figcaption, blockquote')]
    for (const name of ['Maya Okafor', 'Dev Kapoor', 'Rosa Lindqvist']) {
      const first = blocks.find((block) => plain(block.textContent).includes(name))
      expect(first, `${name} is on the page`).toBeDefined()
      expect(plain(first?.textContent ?? null), `first mention of ${name}`).toContain('(AI)')
    }
    expect(plain(container.textContent)).toContain('Everyone you talk to at Lumen Labs is an AI character.')
    // A reader who arrives at "For instructors" from the navigation meets Maya labelled there.
    expect(plain(container.querySelector('#instructors')?.textContent ?? null)).toContain('Maya (AI)')
  })

  it('totals the review as "Score 4.2 out of 5"', () => {
    renderApp()

    const review = screen.getByRole('table', { name: heroReview.caption })
    const total = within(review).getByRole('rowheader', { name: 'Score' }).closest('tr')
    expect(plain(total?.querySelector('td')?.textContent ?? null)).toBe('4.2 out of 5')
  })

  it('keeps "out of 5", "page 2" and "follow-up 2" whole wherever a reader sees them', () => {
    const { container } = renderApp()

    const texts: string[] = []
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest('.visually-hidden')) texts.push(node.nodeValue ?? '')
    }
    for (const phrase of [/\bout\s+of\s+5\b/g, /\bpage\s+2\b/g, /\bfollow[-\u2011]up\s+2\b/g]) {
      const found = texts.flatMap((text) => text.match(phrase) ?? [])
      expect(found.length, String(phrase)).toBeGreaterThan(0)
      // A line never ends with "out", "page" or "follow-up": the words are joined by no-break
      // spaces, so a line never starts with "2 counts", and the hyphen is a no-break hyphen, so
      // a line never ends with "follow-".
      for (const words of found) {
        expect(words, String(phrase)).toMatch(/^[^\s]+(?:\u00A0[^\s]+)+$/)
        expect(words, String(phrase)).not.toContain('-')
      }
    }
  })

  it('binds no phrase in a sheet title that a phone cannot fit at 200% text size', () => {
    const { container } = renderApp()

    // At 200% text size, a 320 px phone's sheet has room for about 8 characters of a title on a
    // line, its padding included, and cuts off the rest: it once showed "Software Engi".
    const titles = [...container.querySelectorAll('.sheet-title')]
    expect(titles.length).toBeGreaterThan(0)
    for (const title of titles) {
      for (const run of (title.textContent ?? '').split(/[ \t\n]+/)) {
        if (run.includes('\u00A0')) expect(run.length, plain(run)).toBeLessThanOrEqual(8)
      }
    }
  })

  it('names each exhibit by its caption', () => {
    renderApp()

    expect(screen.getByRole('figure', { name: heroReview.figcaption })).toBeInTheDocument()
    const figures = screen.getAllByRole('figure')
    expect(figures).toHaveLength(4)
    for (const figure of figures) {
      expect(figure).toHaveAccessibleName(plain(figure.querySelector('figcaption')?.textContent ?? null))
    }
  })

  it.each([
    ['checking', () => vi.fn(pending), null],
    ['connected', () => vi.fn().mockResolvedValue({ ok: true, status: 200 }), 'Connected'],
    ['not responding', () => vi.fn().mockRejectedValue(new TypeError('Failed to fetch')), 'Not responding'],
  ] as const)(
    'gives nothing away about how a mission is solved, and uses no banned characters (server %s)',
    async (_state, fetch, settled) => {
      const { container } = renderApp(fetch())
      if (settled) await footer().findByText(settled)

      for (const text of readableTexts(container)) {
        expectNoSpoilers(text)
        expect(text.match(bannedCharacters)?.[0]).toBeUndefined()
      }
    },
  )

  it('gives nothing away in its copy, its page title or its manifest', () => {
    for (const text of [...strings(content), ...headTexts()]) expectNoSpoilers(plain(text))
    expect(headTexts()).toContain('CourseQuest')
  })

  it('finds a spoiler in an attribute, at the start of a block and split across elements', () => {
    const root = document.createElement('div')
    for (const html of [
      '<figure aria-label="Hint: add an index">Missions</figure>',
      '<h3>Search is slow</h3><p>Indexes are one option.</p>',
      '<p>Add an <strong>in</strong>dex.</p>',
    ]) {
      root.innerHTML = html
      const found = readableTexts(root).some((text) => spoilers.some((spoiler) => spoiler.test(text)))
      expect(found, html).toBe(true)
    }
  })
})
