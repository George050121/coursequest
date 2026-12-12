import { inline } from './inline'

// The mission's ticket (missions/*/ticket.md or brief.md), drawn from its Markdown as React
// elements, never as HTML. It covers what the briefs use: headings, paragraphs, lists, rules,
// **bold** and `code`. Two kinds of paragraph get their own form:
// - a line of facts, "**Type:** Bug · **Reporter:** Support", becomes a list of terms;
// - a paragraph in quotation marks is someone's own words (the customer, Alex), so it is set in
//   the voice face (docs/design.md, Type).
// The first heading is left out: the screen shows the ticket and its title itself.

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'rule' }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: ListItem[] }

type ListItem = { text: string; children: ListItem[] }

// The briefs separate facts with a middle dot. It is only read here, never shown: the facts
// become a list of terms.
const FACT_SEPARATOR = / \u00B7 /
const FACT = /^\*\*([^*]+):\*\*\s*(.+)$/

function parseBrief(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let paragraph: string[] = []
  let list: { indent: number; item: ListItem }[] | null = null
  let skippedTitle = false

  const endParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }
  const endList = () => {
    if (list) blocks.push({ kind: 'list', items: list.filter((entry) => entry.indent === 0).map((entry) => entry.item) })
    list = null
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const bullet = /^(\s*)[-*] (.*)$/.exec(line)
    if (bullet) {
      endParagraph()
      const indent = bullet[1].length
      const item: ListItem = { text: bullet[2].trim(), children: [] }
      list ??= []
      const parent = [...list].reverse().find((entry) => entry.indent < indent)
      if (parent && indent > 0) parent.item.children.push(item)
      list.push({ indent: parent && indent > 0 ? indent : 0, item })
      continue
    }
    if (list && trimmed && /^\s/.test(line)) {
      // A list item that wraps onto the next line.
      list[list.length - 1].item.text += ` ${trimmed}`
      continue
    }
    if (!trimmed) {
      endParagraph()
      endList()
      continue
    }
    endList()
    if (/^#{1,6} /.test(trimmed)) {
      endParagraph()
      if (!skippedTitle && trimmed.startsWith('# ')) {
        skippedTitle = true
        continue
      }
      blocks.push({ kind: 'heading', text: trimmed.replace(/^#+ /, '') })
      continue
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      endParagraph()
      blocks.push({ kind: 'rule' })
      continue
    }
    paragraph.push(trimmed)
  }
  endParagraph()
  endList()
  return blocks
}

function facts(text: string): [string, string][] | null {
  const parts = text.split(FACT_SEPARATOR)
  const matched = parts.map((part) => FACT.exec(part.trim()))
  if (!matched.every(Boolean)) return null
  return matched.map((match) => [match![1], match![2]])
}

function List({ items }: { items: ListItem[] }) {
  return (
    <ul>
      {items.map((item, index) => (
        <li key={index}>
          {inline(item.text)}
          {item.children.length > 0 && <List items={item.children} />}
        </li>
      ))}
    </ul>
  )
}

export default function Brief({ markdown }: { markdown: string }) {
  return (
    <div className="brief">
      {parseBrief(markdown).map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return <h3 key={index}>{inline(block.text)}</h3>
          case 'rule':
            return <hr key={index} />
          case 'list':
            return <List key={index} items={block.items} />
          case 'paragraph': {
            const pairs = facts(block.text)
            if (pairs) {
              return (
                <dl key={index} className="brief-facts">
                  {pairs.map(([term, value]) => (
                    <div key={term}>
                      <dt>{term}</dt>
                      <dd>{inline(value)}</dd>
                    </div>
                  ))}
                </dl>
              )
            }
            if (/^["\u201C]/.test(block.text)) {
              return (
                <blockquote key={index} className="voice">
                  <p>{inline(block.text)}</p>
                </blockquote>
              )
            }
            return <p key={index}>{inline(block.text)}</p>
          }
        }
      })}
    </div>
  )
}
