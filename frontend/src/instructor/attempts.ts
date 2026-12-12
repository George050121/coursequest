import type { AttemptStatus } from '../api'
import type { StatusKind } from '../components/Status'
import { ai } from '../home/content'

// What the two instructor review screens share (screen 8): the list of attempts and one attempt.
export type Loaded<T> = { status: 'loading' } | { status: 'done'; data: T } | { status: 'error'; error: unknown }

/** "Dec 2, 2:05 PM", in the reader's time zone. */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** An attempt's state for the instructor, as a shape and words. */
export function attemptState(status: AttemptStatus): { kind: StatusKind; text: string } {
  switch (status) {
    case 'passed':
      return { kind: 'ok', text: 'Passed' }
    case 'changes_requested':
      return { kind: 'bad', text: 'Changes requested' }
    case 'needs_human_review':
      return { kind: 'waiting', text: 'Needs human review' }
    case 'submitted':
      return { kind: 'checking', text: `Waiting for ${ai('Rosa')}` }
    default:
      return { kind: 'later', text: 'In progress, not submitted' }
  }
}
