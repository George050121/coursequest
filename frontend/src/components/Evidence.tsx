import StudentQuote from './StudentQuote'

// Evidence for a score: plain text, or a sentence around the student's own words.
export type EvidenceText =
  | string
  | { before?: string; quote: string; after?: string; source?: string }

export default function Evidence({ value }: { value: EvidenceText }) {
  if (typeof value === 'string') return value
  return (
    <>
      {value.before}
      <StudentQuote>{value.quote}</StudentQuote>
      {value.after}
      {value.source && <span className="source">{value.source}</span>}
    </>
  )
}
