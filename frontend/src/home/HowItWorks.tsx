import Sheet from '../components/Sheet'
import Status from '../components/Status'
import { howItWorks, missions, ticket } from './content'

export default function HowItWorks() {
  return (
    <section className="section" id="how" aria-labelledby="how-title">
      <div className="wrap">
        <div className="section-grid grid">
          <div className="col-text">
            <h2 id="how-title">{howItWorks.title}</h2>
            <p className="lead">{howItWorks.lead}</p>
          </div>

          <div className="col-text row-2">
            <ol className="steps">
              {howItWorks.steps.map((step) => (
                <li key={step.title}>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
            <p className="note">
              <strong>{howItWorks.note.start}</strong>
              {howItWorks.note.rest}
            </p>
          </div>

          <TicketSheet />
        </div>

        <h3 className="subhead" id="missions">
          {missions.title}
        </h3>
        <MissionsTable />
      </div>
    </section>
  )
}

function TicketSheet() {
  return (
    <Sheet
      className="col-exhibit row-2"
      bar={
        <>
          {ticket.project}
          {ticket.separator}
          <span className="mono">{ticket.id}</span>
        </>
      }
      barEnd={
        <span className="tags">
          {ticket.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </span>
      }
      caption={ticket.caption}
    >
      <p className="sheet-title">{ticket.title}</p>
      <blockquote className="voice ticket-quote">{ticket.customer}</blockquote>
      <p className="sheet-label">{ticket.handoffLabel}</p>
      <blockquote className="voice ticket-quote">
        {ticket.handoff.before}
        <code>{ticket.handoff.code}</code>
        {ticket.handoff.after}
      </blockquote>
      <p className="sheet-label">{ticket.chatLabel}</p>
      <ol className="chat" role="list">
        {ticket.chat.map((message, index) => (
          <li key={index}>
            <span className="chat-who">
              {message.speaker}
              <span className="visually-hidden">:</span>
            </span>
            <p className={message.student ? 'chat-line voice' : 'chat-line'}>{message.line}</p>
          </li>
        ))}
      </ol>
      {/* After the chat, so "failing test first" reads in order: the red run is the new test. */}
      <p className="sheet-label">{ticket.runLabel}</p>
      <pre className="terminal">
        <code>
          <span className="prompt">{ticket.run.command}</span>
          {'\n'}
          <span className="fail">{ticket.run.failed}</span>
          {ticket.run.separator}
          <span className="pass">{ticket.run.passed}</span>
          {ticket.run.time}
        </code>
      </pre>
    </Sheet>
  )
}

// A real table. Under 760 px each row becomes a stacked block; the explicit roles keep the
// table semantics that some browsers drop once a table is no longer display: table.
function MissionsTable() {
  const { columns } = missions
  return (
    <table className="missions-table" role="table">
      <caption>{missions.caption}</caption>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            {columns.mission}
          </th>
          <th role="columnheader" scope="col">
            {columns.ticket}
          </th>
          <th role="columnheader" scope="col">
            {columns.type}
          </th>
          <th role="columnheader" scope="col">
            {columns.what}
          </th>
          <th role="columnheader" scope="col" className="time">
            {columns.time}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {missions.rows.map((mission) => (
          <tr role="row" key={mission.id}>
            <th role="rowheader" scope="row" className="mission-id">
              {mission.id}
            </th>
            <td role="cell" className={'ticket' in mission ? 'mission-ticket' : 'mission-ticket mission-ticket-none'}>
              {'ticket' in mission ? (
                <span className="mono">{mission.ticket}</span>
              ) : (
                <span className="visually-hidden">{missions.noTicket}</span>
              )}
            </td>
            <td role="cell" className="mission-type">
              {mission.type}
            </td>
            <td role="cell" className="mission-what">
              <strong>{mission.title}</strong>
              <span>{mission.text}</span>
            </td>
            <td role="cell" className="time">
              {mission.time}
              {'opens' in mission && <Status kind="later">{mission.opens}</Status>}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row">
          <th role="rowheader" scope="row" colSpan={4}>
            {missions.total.label}
          </th>
          <td role="cell" className="time">
            {missions.total.time}
          </td>
        </tr>
      </tfoot>
    </table>
  )
}
