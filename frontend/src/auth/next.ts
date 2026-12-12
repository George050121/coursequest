// Where to go after signing in: the page that sent the user to sign in, passed as ?next=.
// Only a path on this site is followed, so a link cannot send someone elsewhere after they sign
// in ("//example.com" and "/\example.com" are other sites to a browser).
export function safeNext(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null
  return value
}

/** A link to a sign-in or sign-up page that keeps the ?next= it was given. */
export function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path
}
