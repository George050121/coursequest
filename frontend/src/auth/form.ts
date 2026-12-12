// Helpers shared by the sign-up, sign-in and join forms.

/** A text field of a submitted form, '' when it is missing. */
export function field(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

// The server checks email addresses properly; this only catches a typo before the request.
const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const emailFormat = 'Enter an email address in the right format, like jordan.lee@example.edu.'

export const checks = {
  email(value: string): string | undefined {
    if (!value) return 'Enter your email address.'
    if (!emailShape.test(value)) return emailFormat
    return undefined
  },
  newPassword(value: string): string | undefined {
    if (!value) return 'Enter a password.'
    if (value.length < 8) return 'Use at least 8 characters.'
    if (value.length > 128) return 'Use at most 128 characters.'
    return undefined
  },
}

/** Moves focus to the field with this name, so a keyboard or screen reader user lands on the error. */
export function focusField(form: HTMLFormElement | null, name: string) {
  const element = form?.elements.namedItem(name)
  if (element instanceof HTMLElement) element.focus()
}

/** The first key whose value is set, in the order of `order`. */
export function firstError<K extends string>(errors: Partial<Record<K, unknown>>, order: readonly K[]): K | undefined {
  return order.find((key) => errors[key])
}

// Join codes are 8 characters from A to Z and 2 to 9 (backend/app/security.py). The server
// accepts 4 to 16, trims and upper-cases; spaces and hyphens are dropped here too, so a code
// read out as "FSW7 Q4KX" or written as "FSW7-Q4KX" still works.
export const normaliseCode = (value: string) => value.replace(/[\s-]/g, '').toUpperCase()
