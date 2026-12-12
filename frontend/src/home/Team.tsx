import Avatar from '../components/Avatar'
import { ai, team } from './content'

export default function Team() {
  return (
    <section className="section" id="team" aria-labelledby="team-title">
      <div className="wrap">
        <div className="section-grid grid">
          <div className="col-wide">
            <h2 id="team-title">{team.title}</h2>
            <p className="lead">{team.lead}</p>
          </div>
        </div>
        <ul className="people" role="list">
          {team.members.map((member) => (
            <li key={member.name} className="grid">
              <div className="person col-text">
                <div className="person-head">
                  <Avatar initials={member.initials} />
                  <div>
                    <h3>{member.name}</h3>
                    <p className="person-role">{ai(member.role)}</p>
                  </div>
                </div>
                {/* The characters' own lines: AI speech, so the grotesk, never the serif. */}
                <p className="says">
                  <q>{member.says}</q>
                </p>
              </div>
              <p className="person-does col-exhibit">{member.does}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
