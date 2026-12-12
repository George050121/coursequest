import Evidence from '../components/Evidence'
import Ledger from '../components/Ledger'
import LevelMeter from '../components/LevelMeter'
import Sheet from '../components/Sheet'
import Status from '../components/Status'
import { performanceReview, promotion } from './content'

export default function Promotion() {
  return (
    <section className="section section-before-band" id="promotion" aria-labelledby="promotion-title">
      <div className="wrap">
        <div className="section-grid grid">
          <div className="col-text">
            <h2 id="promotion-title">{promotion.title}</h2>
            <p className="lead">{promotion.lead}</p>
            <p className="rule-statement">{promotion.rule}</p>
            <ul className="notes" role="list">
              {promotion.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </div>
          <PerformanceReview />
        </div>
      </div>
    </section>
  )
}

function PerformanceReview() {
  const { rule, skills } = performanceReview
  return (
    <Sheet
      className="col-exhibit promotion-sheet"
      bar={<strong>{performanceReview.name}</strong>}
      barEnd={performanceReview.label}
      caption={performanceReview.caption}
    >
      <p className="sheet-title">{performanceReview.title}</p>
      <Ledger
        caption={rule.caption}
        columns={rule.columns}
        rows={rule.rows.map((row) => ({
          label: row.label,
          value: <Status kind="ok">{rule.met}</Status>,
          evidence: 'evidence' in row ? row.evidence : undefined,
        }))}
      />
      <Ledger
        caption={skills.caption}
        columns={skills.columns}
        evidenceLabel={skills.evidenceLabel}
        rows={skills.rows.map((row) => ({
          label: row.label,
          value: <LevelMeter level={row.level} />,
          evidence: <Evidence value={row.evidence} />,
        }))}
        more={skills.more}
      />
      <p className="sheet-note">{performanceReview.note}</p>
    </Sheet>
  )
}
