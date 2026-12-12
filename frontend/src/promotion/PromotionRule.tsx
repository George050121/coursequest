import type { PromotionProgress } from '../api'
import Ledger from '../components/Ledger'
import Status from '../components/Status'
import { nb } from '../home/content'
import { listKeys, outOf5, score } from './rule'

// The promotion rule as one written sentence, then checked line by line against a student's own
// numbers. The dashboard (screen 2) and the performance review (screen 6) both show it, from the
// same fields of the dashboard and promotion responses.

export default function PromotionRule({ progress: p, keys }: { progress: PromotionProgress; keys: readonly string[] }) {
  const allScored = p.rubric_items_total > 0 && p.rubric_items_scored === p.rubric_items_total
  const soFar = allScored ? '' : ' so far'
  const average = `at least ${score(p.average_required)}${nb}${outOf5}`
  const met = (yes: boolean) => (yes ? <Status kind="ok">Met</Status> : <Status kind="later">Not yet</Status>)
  return (
    <>
      <p className="rule-statement">
        Pass {listKeys(keys)} with an average of {average} and no rubric item below{nb}
        {p.item_score_floor}.
      </p>
      <Ledger
        caption="The rule, checked against your scores"
        columns={['Rule', 'Result']}
        rows={[
          {
            label: `Pass ${listKeys(keys)}`,
            value: met(p.passed_missions === p.total_missions),
            evidence: `${p.passed_missions} of ${p.total_missions} passed`,
          },
          {
            label: `Average ${average}`,
            value: met(allScored && p.average_score !== null && p.average_score >= p.average_required),
            evidence:
              p.average_score === null
                ? 'No scores yet'
                : `Average${soFar} ${score(p.average_score)}, from ${p.rubric_items_scored} of ${p.rubric_items_total} rubric items`,
          },
          {
            label: `No rubric item below ${p.item_score_floor}`,
            value: met(allScored && p.lowest_item_score !== null && p.lowest_item_score >= p.item_score_floor),
            evidence: p.lowest_item_score === null ? 'No scores yet' : `Lowest${soFar} ${p.lowest_item_score}`,
          },
        ]}
        total={{
          label: 'Promotion',
          value: p.eligible ? <Status kind="ok">Eligible</Status> : <Status kind="later">Not yet</Status>,
        }}
      />
    </>
  )
}
