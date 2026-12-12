import Sheet from '../components/Sheet'
import { instructors, scoreChange } from './content'

// The page's only band. Nothing on it is highlighted: the highlighter stays on white sheets.
export default function Instructors() {
  return (
    <section className="section band" id="instructors" aria-labelledby="instructors-title">
      <div className="wrap">
        <div className="section-grid grid">
          <div className="col-text">
            <h2 id="instructors-title">{instructors.title}</h2>
            <p className="lead">{instructors.lead}</p>
          </div>

          <div className="col-text row-2">
            <ul className="points" role="list">
              {instructors.points.map((point) => (
                <li key={point.title}>
                  <h3>{point.title}</h3>
                  <p>{point.text}</p>
                </li>
              ))}
            </ul>
            <p className="note">{instructors.note}</p>
          </div>

          <ScoreChange />
        </div>
      </div>
    </section>
  )
}

// Also beside the instructor sign-up form (auth/exhibits.tsx), where it takes the whole aside.
export function ScoreChange({ className = 'col-exhibit row-2' }: { className?: string }) {
  const { student, mission, flag, item, score, reason } = scoreChange
  return (
    <Sheet
      className={className}
      bar={<strong>{scoreChange.name}</strong>}
      barEnd={scoreChange.label}
      caption={scoreChange.caption}
    >
      <dl className="record">
        {[student, mission, flag, item].map((field) => (
          <div key={field.term}>
            <dt>{field.term}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
        <div>
          <dt>{score.term}</dt>
          <dd className="score-change">
            <span className="score-was">
              {score.fromLabel} <del>{score.from}</del>
              {score.toLabel}
            </span>{' '}
            <ins>{score.to}</ins> {score.unit}
          </dd>
        </div>
        <div>
          <dt>{reason.term}</dt>
          <dd>
            <p className="voice reason">{reason.text}</p>
            <span className="source">{reason.source}</span>
          </dd>
        </div>
      </dl>
      <p className="sheet-note">{scoreChange.note}</p>
    </Sheet>
  )
}
