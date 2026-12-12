import { useId, type InputHTMLAttributes, type ReactNode } from 'react'

// One form field: the label, an optional hint, the error, then the input. The error comes before
// the input, as in the GOV.UK Design System, so a screen reader reads it before the field. The
// input names the hint and the error with aria-describedby and is aria-invalid while it has an
// error. The error is words; the red border only repeats it. `trailing` is a control that sits
// inside the input's right end, such as PasswordField's Show button.
export type FieldProps = {
  label: string
  hint?: ReactNode
  error?: ReactNode
  trailing?: ReactNode
} & InputHTMLAttributes<HTMLInputElement>

export default function Field({ label, hint, error, trailing, className, id, ...input }: FieldProps) {
  const ownId = useId()
  const inputId = id ?? ownId
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ')
  const control = (
    <input
      id={inputId}
      className={className ? `input ${className}` : 'input'}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined}
      {...input}
    />
  )
  return (
    <div className="field">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId}>
          <span className="visually-hidden">Error:</span> {error}
        </p>
      )}
      {trailing ? (
        <div className="input-with-action">
          {control}
          {trailing}
        </div>
      ) : (
        control
      )}
    </div>
  )
}
