import Avatar from '../components/Avatar'
import Evidence from '../components/Evidence'
import Ledger from '../components/Ledger'
import Sheet from '../components/Sheet'
import Status from '../components/Status'
import { ai, cast, hero, heroReview, team } from './content'

// Separates a ticket ID from its title in a sheet bar.
const enSpace = '\u2002'

// The headline beside an excerpt of a real code review, then the cast. Grid areas in home.css
// put the cast under the actions on wide screens and after the review on narrow ones.
export default function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero-grid">
        <div className="hero-text">
          <h1 id="hero-title">
            {hero.title.start}
            <span className="nowrap">{hero.title.unbroken}</span>
            {hero.title.end}
          </h1>
          <p className="lead">{hero.lead}</p>
          <p className="hero-actions">
            <a className="button" href={hero.primary.href}>
              {hero.primary.label}
            </a>
            <a className="text-link" href={hero.secondary.href}>
              {hero.secondary.label}
            </a>
          </p>
        </div>

        <HeroReview />

        <div className="hero-cast">
          <div className="cast">
            <h2 className="small-heading">{cast.title}</h2>
            <dl className="cast-list">
              {team.members.map((member) => (
                <div key={member.name}>
                  <dt>{member.role}</dt>
                  <dd>{ai(member.name)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="cast-note">{cast.note}</p>
        </div>
      </div>
    </section>
  )
}

function HeroReview() {
  const { reviewer, total } = heroReview
  return (
    <Sheet
      className="hero-review"
      bar={
        <>
          <span className="mono">{heroReview.ticket}</span>
          {enSpace}
          {heroReview.title}
        </>
      }
      barEnd={<strong>{heroReview.kind}</strong>}
      caption={heroReview.figcaption}
    >
      <div className="byline">
        <Avatar initials={reviewer.initials} />
        <p className="byline-who">
          <strong>{reviewer.name}</strong>
          <span>{ai(reviewer.role)}</span>
        </p>
        <p>
          <Status kind="ok">{heroReview.verdict}</Status>
        </p>
      </div>
      <Ledger
        large
        caption={heroReview.caption}
        columns={heroReview.columns}
        evidenceLabel={heroReview.evidenceLabel}
        rows={heroReview.items.map((item) => ({
          label: item.label,
          value: <span className="tabular">{item.score}</span>,
          evidence: <Evidence value={item.evidence} />,
        }))}
        more={heroReview.more}
        total={{
          label: total.label,
          value: (
            <>
              {total.value} <span className="unit">{total.unit}</span>
            </>
          ),
        }}
      />
    </Sheet>
  )
}
