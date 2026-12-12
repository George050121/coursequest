import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Waiting from './Waiting'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

it('counts the seconds of the wait, hidden from screen readers', () => {
  render(
    <p role="status">
      <Waiting>Maya Okafor is answering.</Waiting>
    </p>,
  )
  expect(screen.getByText('Maya Okafor is answering.')).toBeInTheDocument()
  const seconds = document.querySelector('.waiting-seconds')!
  expect(seconds).toHaveAttribute('aria-hidden', 'true')
  expect(seconds.textContent).toBe('0 s')
  act(() => {
    vi.advanceTimersByTime(3000)
  })
  expect(seconds.textContent).toBe('3 s')
})

it('stops counting when the wait is over', () => {
  const { unmount } = render(<Waiting>Waiting for Rosa.</Waiting>)
  const clear = vi.spyOn(window, 'clearInterval')
  unmount()
  expect(clear).toHaveBeenCalled()
})
