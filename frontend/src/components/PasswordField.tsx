import { useEffect, useId, useRef, useState } from 'react'
import Field, { type FieldProps } from './Field'

// A password field with a Show button, as in the GOV.UK Design System's password input: people
// check what they typed instead of typing it twice. The button's words and name change together
// ("Show password", then "Hide password"), and a hidden status says what happened. The password
// is hidden again when the form is sent, so the browser never keeps it as plain text.
export default function PasswordField({ id, ...props }: Omit<FieldProps, 'type' | 'trailing'>) {
  const ownId = useId()
  const inputId = id ?? ownId
  const [shown, setShown] = useState(false)
  const [toggled, setToggled] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const form = button.current?.form
    if (!form) return
    const hide = () => setShown(false)
    form.addEventListener('submit', hide)
    return () => form.removeEventListener('submit', hide)
  }, [])

  return (
    <Field
      {...props}
      id={inputId}
      type={shown ? 'text' : 'password'}
      trailing={
        <>
          <button
            ref={button}
            type="button"
            className="input-action"
            aria-controls={inputId}
            aria-label={shown ? 'Hide password' : 'Show password'}
            onClick={() => {
              setShown((value) => !value)
              setToggled(true)
            }}
          >
            {shown ? 'Hide' : 'Show'}
          </button>
          <span className="visually-hidden" aria-live="polite">
            {toggled ? (shown ? 'Your password is visible.' : 'Your password is hidden.') : ''}
          </span>
        </>
      }
    />
  )
}
