import { useId, type ReactNode } from 'react'

// A real screen fragment shown as an exhibit: a white frame with a grey bar on top and a
// caption below. aria-labelledby names the figure by its caption: Chrome does not take a
// figure's name from its figcaption, and without a name the caption is heard only after the sheet.
export default function Sheet({
  bar,
  barEnd,
  caption,
  className,
  children,
}: {
  bar: ReactNode
  barEnd?: ReactNode
  caption: string
  className?: string
  children: ReactNode
}) {
  const captionId = useId()
  return (
    <figure className={className ? `exhibit ${className}` : 'exhibit'} aria-labelledby={captionId}>
      <div className="sheet">
        <div className="sheet-bar">
          <p>{bar}</p>
          {barEnd != null && <p>{barEnd}</p>}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
      <figcaption id={captionId}>{caption}</figcaption>
    </figure>
  )
}
