import { vi } from 'vitest'

// A fake CourseQuest backend for tests: fetch is replaced by a function that answers from a
// table of routes, keyed "METHOD /api/path". A route is a reply, or a function of the JSON body
// that returns one. Unknown routes answer 404, as FastAPI does.

export type Reply = { status: number; body?: unknown }
type Route = Reply | ((body: unknown) => Reply | Promise<Reply>)

export type Call = { method: string; path: string; body: unknown; init: RequestInit }

function answer({ status, body }: Reply) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
  return { ok: status >= 200 && status < 300, status, text: async () => text }
}

export function fakeServer(routes: Record<string, Route>) {
  const calls: Call[] = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const path = String(input)
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body, init })
    const route = routes[`${method} ${path}`]
    if (route === undefined) return answer({ status: 404, body: { detail: 'Not Found' } })
    return answer(typeof route === 'function' ? await route(body) : route)
  })
  vi.stubGlobal('fetch', fetch)
  return {
    fetch,
    calls,
    /** The calls to one route, such as "POST /api/auth/login". */
    callsTo: (key: string) => calls.filter((call) => `${call.method} ${call.path}` === key),
  }
}

/** A request that never answers, for "while waiting" states. */
export const never = () => new Promise<Reply>(() => {})

/** A reply the test sends when it chooses, for what happens while a request is on its way. */
export function later() {
  let answer: (reply: Reply) => void = () => {}
  const reply = new Promise<Reply>((resolve) => {
    answer = resolve
  })
  return { route: () => reply, answer }
}

/** The browser's deadline (AbortSignal.timeout) passing before the answer comes. */
export const timedOut = (): never => {
  throw new DOMException('The operation timed out.', 'TimeoutError')
}

/** No answer at all, as when the connection drops. */
export const lostConnection = (): never => {
  throw new TypeError('Failed to fetch')
}

// nginx's own 504 page, when the backend takes longer than proxy_read_timeout (120 s).
export const gatewayTimeout: Reply = {
  status: 504,
  body: '<html><head><title>504 Gateway Time-out</title></head></html>',
}

export const signedOut: Reply = { status: 401, body: { detail: 'Please sign in.' } }

// nginx's own 429 page is HTML, not JSON.
export const tooManyRequests: Reply = {
  status: 429,
  body: '<html><head><title>429 Too Many Requests</title></head></html>',
}

// Made-up people (docs/design.md, rule 10).
export const student = { id: 1, email: 'jordan.lee@example.edu', display_name: 'Jordan Lee', role: 'student' } as const
export const instructor = { id: 2, email: 'pat.kim@example.edu', display_name: 'Pat Kim', role: 'instructor' } as const

export const course = {
  id: 7,
  title: 'Full-Stack Web Development (sample)',
  instructor_name: 'Pat Kim',
  created_at: '2026-11-20T15:00:00Z',
  join_code: null,
  level: 'new_grad',
} as const
