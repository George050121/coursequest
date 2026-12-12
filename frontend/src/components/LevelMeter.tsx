// A skill level as three segments plus the level's name. The word carries the meaning; the
// segments are decorative. In forced colours they become outlined squares (components.css).
export type Level = 0 | 1 | 2 | 3

const names = ['Not shown yet', 'Developing', 'Solid', 'Strong'] as const

export default function LevelMeter({ level }: { level: Level }) {
  return (
    <span className="level">
      <span className="level-meter" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <span key={step} data-on={level >= step} />
        ))}
      </span>
      {names[level]}
    </span>
  )
}
