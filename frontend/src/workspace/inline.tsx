import type { ReactNode } from 'react'

/** `code` (also ```code``` within a line) and **bold** inside a line, also `code` inside bold;
 * everything else is text. A mark pairs only within its line, so one without its pair stays as
 * written and never turns the next lines into code. Drawn as React elements, never as HTML. The
 * ticket (Brief, which joins its lines) and the answers of Maya and Dev (ChatPanel) use it. */
export function inline(text: string): ReactNode[] {
  return text.split(/(```[^`\n]+```|`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    const code = /^(`{1,3})([^`]+)\1$/.exec(part)
    if (code) {
      return (
        <code key={index} className="mono">
          {code[2]}
        </code>
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      // The bold text has no *, so this goes one level deep at most.
      return <strong key={index}>{inline(part.slice(2, -2))}</strong>
    }
    return part
  })
}
