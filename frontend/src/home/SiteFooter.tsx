import type { Health } from '../api'
import { footer } from './content'
import ServerStatus from './ServerStatus'

export default function SiteFooter({
  health,
  checking,
  onCheckAgain,
}: {
  health: Health | null
  checking: boolean
  onCheckAgain: () => void
}) {
  return (
    <footer className="site-footer">
      <div className="wrap grid footer-grid">
        <div className="col-text">
          {footer.about.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div className="col-exhibit">
          <ServerStatus health={health} checking={checking} onCheckAgain={onCheckAgain} />
          <p className="legend">{footer.legend}</p>
        </div>
      </div>
    </footer>
  )
}
