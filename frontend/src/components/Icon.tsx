import type { ReactNode } from 'react'

// Line icons on a 24 px grid: 2 px padding, corner radius 2, round caps and joins, no fills.
// The stroke is compensated by size, so the drawn line stays close to Schibsted Grotesk 500 stems
// (1.39 px at 14 px text, 1.49 px at 15 px): 16 px -> 2.0 (1.33 px), 20 px -> 1.8 (1.5 px), 24 px -> 1.6 (1.6 px).
// Keep the search handle at 45 degrees and attached.
const paths = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  chevron: <path d="M9.5 6l6 6-6 6" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  flag: <path d="M6 20.5V4M6 4.5h11l-2.2 4 2.2 4H6" />,
  file: (
    <>
      <path d="M13.5 3.5h-6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8.5z" />
      <path d="M13.5 3.5v5h5" />
    </>
  ),
  folder: <path d="M3.5 7a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.5.7L12 7.5h6.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  'run-tests': <path d="M8 5.8v12.4a.8.8 0 0 0 1.2.7l9.6-6.2a.8.8 0 0 0 0-1.4L9.2 5.1A.8.8 0 0 0 8 5.8z" />,
  'pull-request': (
    <>
      <circle cx="6.5" cy="6" r="2.2" />
      <circle cx="6.5" cy="18" r="2.2" />
      <circle cx="17.5" cy="18" r="2.2" />
      <path d="M6.5 8.2v7.6M17.5 15.8V10a3 3 0 0 0-3-3H10.5M13 4.5 10.5 7 13 9.5" />
    </>
  ),
  comment: <path d="M4 6.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7.5L6 20v-3.5a2 2 0 0 1-2-2z" />,
  upload: <path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 5.2a2 2 0 0 1 3.4 0l6.6 11.3a2 2 0 0 1-1.7 3H5.4a2 2 0 0 1-1.7-3z" />
      <path d="M12 10v3.5M12 16.6v.1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.9v.1" />
    </>
  ),
  'external-link': <path d="M13.5 4.5h6v6M19.5 4.5l-8 8M17.5 14v3.5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2H10" />,
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c.8-3.4 3.6-5.5 7-5.5s6.2 2.1 7 5.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </>
  ),
  terminal: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M7.5 9.5l3 2.5-3 2.5M13 15h3.5" />
    </>
  ),
  bug: (
    <>
      <rect x="8" y="8" width="8" height="11" rx="4" />
      <path d="M12 12v7M9.8 8.2a2.5 2.5 0 0 1 4.4 0M4.5 13.5H8M16 13.5h3.5M5.5 8.5l2.8 1.8M18.5 8.5l-2.8 1.8M5.5 18.5l2.8-1.8M18.5 18.5l-2.8-1.8" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
      <path d="M20 4v4.5h-4.5" />
    </>
  ),
} satisfies Record<string, ReactNode>
// Not here on purpose: plain arrows (name the action instead) and the round 1 marketing icons.

export type IconName = keyof typeof paths
const strokeFor = { 16: 2, 20: 1.8, 24: 1.6 } as const

export default function Icon({ name, size = 20 }: { name: IconName; size?: 16 | 20 | 24 }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor[size]}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  )
}
