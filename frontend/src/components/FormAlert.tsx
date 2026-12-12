import type { ReactNode } from 'react'
import Status from './Status'

// A problem with the whole form, such as a wrong password or a server that does not answer:
// a square and a short title, then what to do. role="alert" reads it out when it appears.
export default function FormAlert({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="form-alert" role="alert">
      <p>
        <Status kind="bad">{title}</Status>
      </p>
      {children && <p>{children}</p>}
    </div>
  )
}
