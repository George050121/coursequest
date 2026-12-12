import type { MouseEvent } from 'react'

// The skip link focuses <main>. The tabindex is there only while <main> has focus, so a click on
// text inside <main> does not send the next Tab back to the top of the page.
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  const main = document.getElementById('main')
  if (!main) return
  event.preventDefault()
  main.setAttribute('tabindex', '-1')
  main.focus()
  main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true })
}

export default function SkipLink() {
  return (
    <a className="skip-link" href="#main" onClick={skipToMain}>
      Skip to main content
    </a>
  )
}
