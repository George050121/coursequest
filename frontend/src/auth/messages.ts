import { ApiError } from '../api'

// The words a screen shows when a request fails. Each screen passes its own words for the
// statuses it expects (409 email taken, 401 wrong password, ...); these cover the rest.
export const problems = {
  noAnswer: 'The CourseQuest server is not responding. Try again in a minute.',
  tooMany: 'This network made too many attempts in a short time. Wait a minute, then try again.',
  server: 'Something went wrong on the CourseQuest server. Try again in a minute.',
  other: 'Something went wrong. Reload the page and try again.',
} as const

export function problemText(error: unknown, known: Partial<Record<number, string>> = {}): string {
  const status = error instanceof ApiError ? error.status : -1
  const own = known[status]
  if (own) return own
  if (status === 0) return problems.noAnswer
  if (status === 429) return problems.tooMany
  if (status >= 500) return problems.server
  return problems.other
}

export function statusOf(error: unknown): number {
  return error instanceof ApiError ? error.status : -1
}
