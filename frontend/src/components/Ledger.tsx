import { Fragment, type ReactNode } from 'react'

// Rows of a label and a right-aligned value, each optionally followed by its evidence on the
// line below, and a total under a double rule (the bookkeeping sign for a computed result).
// Used for rubric scores, rule checks and skill evidence. With very large text on a phone, each
// value goes under its label (components.css); the explicit roles keep the table semantics that
// some browsers drop once a table is no longer display: table.
export type LedgerRow = { label: string; value: ReactNode; evidence?: ReactNode }

export default function Ledger({
  caption,
  columns,
  rows,
  evidenceLabel,
  more,
  total,
  large = false,
}: {
  caption: string
  columns: readonly [string, string]
  rows: ReadonlyArray<LedgerRow>
  /** Read out before each evidence line, for example "Evidence: ". Not shown. */
  evidenceLabel?: string
  /** A last row that says what is left out, for example "2 more items". */
  more?: string
  total?: { label: string; value: ReactNode }
  /** The large version hides its caption and column headings from sight (not from screen readers). */
  large?: boolean
}) {
  const hidden = large ? 'visually-hidden' : undefined
  return (
    <table className={large ? 'ledger ledger-large' : 'ledger'} role="table">
      <caption className={hidden}>{caption}</caption>
      <thead className={hidden} role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            {columns[0]}
          </th>
          <th role="columnheader" scope="col" className="num">
            {columns[1]}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => (
          <Fragment key={row.label}>
            <tr role="row" className={row.evidence != null ? 'ledger-item has-evidence' : 'ledger-item'}>
              <th role="rowheader" scope="row">
                {row.label}
              </th>
              <td role="cell" className="num">
                {row.value}
              </td>
            </tr>
            {row.evidence != null && (
              <tr role="row" className="ledger-evidence">
                <td role="cell" colSpan={2}>
                  {evidenceLabel && <span className="visually-hidden">{evidenceLabel}</span>}
                  {row.evidence}
                </td>
              </tr>
            )}
          </Fragment>
        ))}
        {more && (
          <tr role="row" className="ledger-more">
            <td role="cell" colSpan={2}>
              {more}
            </td>
          </tr>
        )}
      </tbody>
      {total && (
        <tfoot role="rowgroup">
          <tr role="row">
            <th role="rowheader" scope="row">
              {total.label}
            </th>
            <td role="cell" className="num">
              {total.value}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  )
}
