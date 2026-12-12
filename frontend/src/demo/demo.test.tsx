import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { bannedCharacters, spoilers } from '../testing/spoilers'
import DemoVideo from './DemoVideo'
import { demo, scenes } from './script'
import Storyboard from './Storyboard'

// Every string the demo shows or says: its chapters, labels and scenes.
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

// matchMedia for one test: which of the queries match.
function system({ reducedMotion = false, dark = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: (query.includes('reduce') && reducedMotion) || (query.includes('dark') && dark),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

const video = (container: HTMLElement) => container.querySelector('video')!

describe('Demo script', () => {
  it('has steps that follow each other from 0 to the end, and says how long it is', () => {
    let end = 0
    for (const chapter of demo.chapters) {
      expect(chapter.start, chapter.id).toBe(end)
      expect(chapter.end, chapter.id).toBeGreaterThan(chapter.start)
      end = chapter.end
    }
    expect(demo.length).toContain(`${end} seconds`)
  })

  it('gives nothing away and keeps to the copy rules', () => {
    const text = strings([demo, scenes]).join('\n')
    for (const spoiler of spoilers) expect(text.match(spoiler)?.[0], String(spoiler)).toBeUndefined()
    expect(text.match(bannedCharacters)?.[0]).toBeUndefined()
  })

  it.each(demo.chapters.map((chapter) => [chapter.id, chapter] as const))(
    'draws the %s step, its AI characters labelled',
    (_id, chapter) => {
      const { container } = render(<Storyboard t={chapter.end - 0.5} />)
      const nodes: string[] = []
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node.nodeValue ?? '')
      const text = nodes.join(' ').replace(/\s+/g, ' ')
      expect(text).toContain(chapter.title)
      for (const spoiler of spoilers) expect(text.match(spoiler)?.[0], String(spoiler)).toBeUndefined()
      for (const name of ['Maya', 'Rosa']) {
        const first = text.search(new RegExp(`\\b${name}\\b`))
        if (first !== -1) expect(text.slice(first, first + name.length + 5), name).toBe(`${name} (AI)`)
      }
    },
  )
})

describe('Demo video', () => {
  it('plays by itself, muted, and can be paused', () => {
    system()
    const { container } = render(<DemoVideo />)

    expect(video(container).muted).toBe(true)
    expect(video(container)).toHaveAttribute('src', demo.files.light.video)
    fireEvent.click(screen.getByRole('button', { name: 'Pause demo' }))
    expect(screen.getByRole('button', { name: 'Play demo' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Play demo' }))
    expect(screen.getByRole('button', { name: 'Pause demo' })).toBeInTheDocument()
  })

  it('waits for Play when the system asks for reduced motion', () => {
    system({ reducedMotion: true })
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
    const { container } = render(<DemoVideo />)

    expect(play).not.toHaveBeenCalled()
    expect(video(container)).toHaveAttribute('poster', demo.files.light.poster)
    expect(screen.getByRole('button', { name: 'Play demo' })).toBeInTheDocument()
  })

  it('uses the dark recording in dark mode', () => {
    system({ dark: true })
    const { container } = render(<DemoVideo />)

    expect(video(container)).toHaveAttribute('src', demo.files.dark.video)
  })

  it('lists the steps, jumps to one, and marks the one on screen', () => {
    system({ reducedMotion: true })
    const { container } = render(<DemoVideo />)
    const steps = within(screen.getByRole('list', { name: 'Steps in the demo' })).getAllByRole('button')

    expect(steps).toHaveLength(demo.chapters.length)
    steps.forEach((step, i) => expect(step).toHaveAccessibleName(demo.chapters[i].title))
    expect(steps[2]).toHaveAccessibleDescription(demo.chapters[2].text)
    fireEvent.click(steps[2])
    expect(video(container).currentTime).toBeGreaterThan(demo.chapters[2].start)
    expect(steps[2]).toHaveAttribute('aria-current', 'step')

    act(() => {
      video(container).currentTime = demo.chapters[5].start + 1
      fireEvent.timeUpdate(video(container))
    })
    expect(steps[5]).toHaveAttribute('aria-current', 'step')
    expect(steps[2]).not.toHaveAttribute('aria-current')
  })
})
