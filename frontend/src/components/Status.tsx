import type { ReactNode } from 'react'

// A status is always a shape plus a word, never colour alone. The shapes are drawn in
// currentColor, so they keep working in forced colours.
//   ok: filled circle (passed, fine)     bad: square (failed)
//   waiting: diamond (waits for a person) checking: hollow circle
//   later: dashed circle (opens later)
export type StatusKind = 'ok' | 'bad' | 'waiting' | 'checking' | 'later'

const shapes: Record<StatusKind, ReactNode> = {
  ok: <circle cx="6" cy="6" r="5.5" fill="currentColor" />,
  bad: <rect x="1" y="1" width="10" height="10" fill="currentColor" />,
  waiting: <path d="M6 0 12 6 6 12 0 6Z" fill="currentColor" />,
  checking: <circle cx="6" cy="6" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  later: (
    <circle
      cx="6"
      cy="6"
      r="4.75"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeDasharray="2.49 2.49"
    />
  ),
}

export default function Status({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  return (
    <span className={`status status-${kind}`}>
      <svg className="status-shape" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        {shapes[kind]}
      </svg>
      {children}
    </span>
  )
}
