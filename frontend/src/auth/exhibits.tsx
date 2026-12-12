import Ledger from '../components/Ledger'
import Sheet from '../components/Sheet'
import { ScoreChange } from '../home/Instructors'
import { missions, promotion } from '../home/content'

// Excerpts beside the instructor sign-up form (app/SplitPage.tsx) and on Your courses, built from
// the home page's content, so both always say the same thing. Students see the demo video
// (demo/DemoVideo.tsx) beside their forms instead.

// Separates a mission's ID from its title.
const enSpace = ' '

/** Instructor sign-up: one logged score change from the instructor review screen. */
export function InstructorExhibit() {
  return <ScoreChange className="" />
}

/** Your courses: the missions every course starts with. */
export function MissionsExhibit({ caption, className }: { caption: string; className?: string }) {
  return (
    <Sheet className={className} bar={<strong>Lumen Labs</strong>} barEnd="Full-stack track" caption={caption}>
      <Ledger
        caption={missions.title}
        columns={[missions.columns.mission, missions.columns.time]}
        rows={missions.rows.map((row) => ({
          label: `${row.id}${enSpace}${row.title}`,
          value: row.time,
          evidence: 'opens' in row ? `${row.type}. ${row.opens}.` : row.type,
        }))}
        total={{ label: missions.total.label, value: missions.total.time }}
      />
      <p className="sheet-note">{promotion.rule}</p>
    </Sheet>
  )
}
