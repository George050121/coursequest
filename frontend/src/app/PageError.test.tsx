import { render, screen } from '@testing-library/react'
import { lazy, Suspense } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import PageError from './PageError'

// React reports an error a boundary caught with console.error; these tests expect one.
afterEach(() => {
  vi.restoreAllMocks()
})

function Broken(): never {
  throw new Error('A page that cannot be drawn')
}

it('shows the page when nothing fails', () => {
  render(
    <PageError>
      <p>The page</p>
    </PageError>,
  )
  expect(screen.getByText('The page')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('offers a reload instead of an empty window when a page fails to draw', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <PageError>
      <Broken />
    </PageError>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('This page could not be shown')
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument()
})

it('offers a reload when the code of a page is gone after a deploy', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Gone = lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')))
  render(
    <PageError>
      <Suspense fallback={null}>
        <Gone />
      </Suspense>
    </PageError>,
  )
  expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be shown')
})
