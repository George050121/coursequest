import type { Health } from '../api'
import Status from '../components/Status'
import { serverStatus as copy } from './content'

// Whether the backend answers GET /api/health. The state is a status region (polite), read whole
// each time it changes and starting with its subject in hidden text ("Server status: Connected"),
// because the heading is not part of the announcement. The button is always rendered, so keyboard
// focus stays on it while a check runs; it ignores clicks until the check is done and keeps its
// name meanwhile, since the last answer stays until the new one arrives.
export default function ServerStatus({
  health,
  checking,
  onCheckAgain,
}: {
  health: Health | null
  checking: boolean
  onCheckAgain: () => void
}) {
  return (
    <div className="server-status">
      <h2 className="small-heading">{copy.title}</h2>
      <div className="server-status-state" role="status" aria-atomic="true">
        <span className="visually-hidden">{copy.title}: </span>
        {checking && <Status kind="checking">{copy.checking}</Status>}
        {!checking && health?.ok === true && <Status kind="ok">{copy.connected}</Status>}
        {!checking && health?.ok === false && (
          <>
            <Status kind="bad">{copy.down}</Status>
            <p className="server-status-help">{copy.downHelp}</p>
            <p className="server-status-reason">
              {copy.reason} {health.reason}
            </p>
          </>
        )}
      </div>
      <button
        type="button"
        className="button button-outline"
        aria-disabled={checking}
        onClick={() => {
          if (!checking) onCheckAgain()
        }}
      >
        {health?.ok === false ? copy.tryAgain : copy.checkAgain}
      </button>
    </div>
  )
}
