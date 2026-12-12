import { ApiError } from './api'

// When an AI call ends without the model's answer (docs/spec.md, "Behavior when the model is
// slow, wrong or unavailable"), the UI names who is busy and what is saved, instead of a server
// error. Three cases count: the backend's 503, which says it in its own words; nginx's 504, when
// the backend took longer than 120 s; and the browser's own deadline. A 502 or a lost connection
// is the server, not the model, and keeps the usual message.

export function modelDidNotAnswer(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  return error.status === 503 || error.status === 504 || (error.status === 0 && error.detail === 'timed out')
}

/** The backend's words for its 503, which say what is saved and what to do; otherwise `ours`. */
export function busyText(error: unknown, ours: string): string {
  return error instanceof ApiError && error.status === 503 && error.detail ? error.detail : ours
}

// The backend's own wording (backend/app/routers/attempts.py), for when it could not answer.
export const ROSA_BUSY = 'Rosa is busy; your pull request is saved and will be reviewed when you retry.'
export const ROSA_BUSY_FINISH = 'Rosa is busy; your design review is saved and will be reviewed when you retry.'
export const inAMeeting = (name: string) => `${name} is in a meeting, try again in a minute.`
