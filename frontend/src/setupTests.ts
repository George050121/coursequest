import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// findBy and waitFor give up after 1 s by default. On a slow CI runner, opening a lazy-loaded
// screen (the workspace brings CodeMirror) takes longer than that, so the tests failed there
// while passing on a laptop. Waiting longer changes nothing when a test passes: they still
// return as soon as the element shows up.
configure({ asyncUtilTimeout: 10_000 })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// jsdom has no media playback. Play and pause only fire their events, as a browser would.
HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
  Object.defineProperty(this, 'paused', { configurable: true, value: false })
  this.dispatchEvent(new Event('play'))
  return Promise.resolve()
}
HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
  Object.defineProperty(this, 'paused', { configurable: true, value: true })
  this.dispatchEvent(new Event('pause'))
}

// jsdom has no layout. CodeMirror measures text ranges after each update; empty rectangles let it
// run, as a hidden editor would.
Range.prototype.getClientRects = function getClientRects() {
  return [] as unknown as DOMRectList
}
Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
  return new DOMRect()
}
