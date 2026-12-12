// Design checks for the CourseQuest frontend. `npm run lint` runs them after ESLint.
//
// 1. Contrast. Reads the colours in src/styles/tokens.css for the four appearances (light, dark,
//    and Increase Contrast in light and dark) and checks every pair the screens use:
//    text 4.5:1; the focus ring, button fills and the borders of form controls 3:1; and frame
//    edges 2:1 (our own rule, so that panels stay visible on a laptop seen from an angle). Colour
//    tokens are #RRGGBB in every layer, and the head's theme colours (index.html,
//    public/manifest.json) are the page colour.
// 2. House rules from docs/design.md that a script can check. In CSS: no gradients, glass, blur,
//    shadows (box-shadow, text-shadow, drop-shadow), animation, uppercase labels; radii are 0, 50%
//    or a radius token (4, 6 or 8 px); colours and fonts come from tokens.css (no hex, colour
//    functions or named colours; system colours only for forced colours); the only transition is
//    the button's; the highlighter colours are only for <mark>. In .ts and .tsx: no hex colours,
//    and no colours in style, fill or stroke; in the interface text (strings and JSX text): no
//    emoji, arrows, middle dots or em dashes.
//
// Prints every problem and exits with 1 if there is one. Needs only Node and the TypeScript
// compiler from devDependencies.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const srcDir = join(root, 'src')
const tokensFile = join(srcDir, 'styles', 'tokens.css')
const problems = []

// Comments become spaces, so offsets and line numbers still match the file.
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length

// Splits CSS into its top-level rules: { prelude, body, start }, where start is the offset of the
// body in the text that was passed in, plus base.
function rules(text, base = 0) {
  const out = []
  let i = 0
  while (i < text.length) {
    const open = text.indexOf('{', i)
    if (open === -1) break
    let depth = 1
    let j = open + 1
    while (j < text.length && depth > 0) {
      if (text[j] === '{') depth++
      else if (text[j] === '}') depth--
      j++
    }
    out.push({ prelude: text.slice(i, open).trim().replace(/\s+/g, ' '), body: text.slice(open + 1, j - 1), start: base + open + 1 })
    i = j
  }
  return out
}

// Calls visit(rule, mediaPreludes) for every style rule, inside @media and @supports too.
function walk(text, visit, media = [], base = 0) {
  for (const rule of rules(text, base)) {
    if (/^@(?:media|supports)\b/.test(rule.prelude)) walk(rule.body, visit, [...media, rule.prelude], rule.start)
    else visit(rule, media)
  }
}

// The declarations in a rule body: { prop, value, offset }.
function declarations(rule) {
  const out = []
  let offset = rule.start
  for (const part of rule.body.split(';')) {
    const colon = part.indexOf(':')
    if (colon !== -1) {
      const lead = part.length - part.trimStart().length
      out.push({ prop: part.slice(0, colon).trim().toLowerCase(), value: part.slice(colon + 1).trim(), offset: offset + lead })
    }
    offset += part.length + 1
  }
  return out
}

// ---------- 1. Contrast ----------

const isHex = (value) => /^#[0-9a-fA-F]{6}$/.test(value)

function hexDeclarations(body) {
  const out = {}
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2]
  return out
}

const tokensText = stripComments(readFileSync(tokensFile, 'utf8'))
const layers = { base: {}, dark: {}, more: {}, moreDark: {} }
for (const rule of rules(tokensText)) {
  if (rule.prelude === ':root') {
    Object.assign(layers.base, hexDeclarations(rule.body))
  } else if (rule.prelude.startsWith('@media')) {
    const dark = /prefers-color-scheme: ?dark/.test(rule.prelude)
    const more = /prefers-contrast: ?more/.test(rule.prelude)
    const roots = rules(rule.body).filter((r) => r.prelude === ':root')
    // A colour token must stay #RRGGBB in every layer: anything else would be skipped below, and
    // the pair would be checked with the colour of another appearance.
    for (const r of roots) {
      for (const m of r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        if (m[1] in layers.base && !isHex(m[2].trim())) {
          problems.push(`tokens.css (${rule.prelude}): ${m[1]} is "${m[2].trim()}"; write colour tokens as #RRGGBB`)
        }
      }
    }
    const vars = Object.assign({}, ...roots.map((r) => hexDeclarations(r.body)))
    if (dark && more) Object.assign(layers.moreDark, vars)
    else if (dark) Object.assign(layers.dark, vars)
    else if (more) Object.assign(layers.more, vars)
  }
}

// Later layers win, in the same order as the cascade in tokens.css.
const appearances = {
  light: { ...layers.base },
  dark: { ...layers.base, ...layers.dark },
  'Increase Contrast, light': { ...layers.base, ...layers.more },
  'Increase Contrast, dark': { ...layers.base, ...layers.dark, ...layers.more, ...layers.moreDark },
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const grounds = ['--page', '--surface', '--raised']
const pairs = [
  // Text, on every surface it can sit on.
  ...['--text', '--text-2', '--link', '--success', '--warning', '--danger'].flatMap((fg) =>
    grounds.map((bg) => [fg, bg, 4.5]),
  ),
  ['--text', '--code-bg', 4.5],
  ['--text-2', '--code-bg', 4.5],
  ['--success', '--code-bg', 4.5],
  ['--danger', '--code-bg', 4.5],
  ['--on-ink', '--ink-fill', 4.5],
  ['--on-marker', '--marker', 4.5],
  // Syntax colours, on code and on both diff tints.
  ...[
    '--syntax-keyword',
    '--syntax-string',
    '--syntax-number',
    '--syntax-function',
    '--syntax-type',
    '--syntax-property',
    '--syntax-comment',
    '--syntax-meta',
  ].flatMap((fg) => ['--code-bg', '--diff-add-bg', '--diff-del-bg'].map((bg) => [fg, bg, 4.5])),
  ['--text', '--diff-add-bg', 4.5],
  ['--text', '--diff-del-bg', 4.5],
  // Things that are not text.
  ...grounds.map((bg) => ['--focus', bg, 3]),
  ['--ink-fill', '--page', 3],
  ['--rule-frame', '--page', 2],
  ['--rule-frame', '--surface', 2],
  // The border of a text field or radio button (forms.css): WCAG 1.4.11 asks 3:1.
  ['--rule-strong', '--page', 3],
  ['--rule-strong', '--raised', 3],
]

let checked = 0
let lowest = { ratio: Infinity }
for (const [name, colours] of Object.entries(appearances)) {
  for (const [fg, bg, min] of pairs) {
    if (!colours[fg] || !colours[bg]) {
      problems.push(`tokens.css (${name}): ${!colours[fg] ? fg : bg} is not defined as a hex colour`)
      continue
    }
    const ratio = contrast(colours[fg], colours[bg])
    checked++
    if (min === 4.5 && ratio < lowest.ratio) lowest = { ratio, fg, bg, name }
    if (ratio < min) {
      problems.push(
        `tokens.css (${name}): ${fg} ${colours[fg]} on ${bg} ${colours[bg]} is ${ratio.toFixed(2)}:1, needs ${min}:1`,
      )
    }
  }
}

// The browser's own colours (the address bar, the home-screen splash) are the page colour.
{
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  for (const scheme of ['light', 'dark']) {
    const meta = html.match(
      new RegExp(`<meta name="theme-color" content="(#[0-9a-fA-F]{6})" media="\\(prefers-color-scheme: ${scheme}\\)">`),
    )
    const page = appearances[scheme]['--page']
    if (!meta) problems.push(`index.html: no theme-color for ${scheme} mode`)
    else if (page && meta[1].toUpperCase() !== page.toUpperCase())
      problems.push(`index.html: theme-color for ${scheme} mode is ${meta[1]}, but --page is ${page}`)
  }
  const manifest = JSON.parse(readFileSync(join(root, 'public', 'manifest.json'), 'utf8'))
  for (const key of ['background_color', 'theme_color']) {
    const page = appearances.light['--page']
    if (page && String(manifest[key]).toUpperCase() !== page.toUpperCase())
      problems.push(`public/manifest.json: ${key} is ${manifest[key]}, but --page (light) is ${page}`)
  }
}

// ---------- 2. House rules ----------

function files(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const cssRules = [
  [/(?:linear|radial|conic)-gradient\(/, 'no gradients'],
  [/backdrop-filter/, 'no glass (backdrop-filter)'],
  [/(?:^|[\s;{])filter\s*:[^;]*blur\(/, 'no blur'],
  [/box-shadow\s*:(?!\s*none\b)/, 'no shadows; use a 1 px rule'],
  [/drop-shadow\(/, 'no shadows; use a 1 px rule'],
  [/text-shadow\s*:/, 'no text shadows'],
  [/@keyframes/, 'no keyframe animation; only transitions on state changes'],
  [/animation-timeline/, 'no scroll-driven animation'],
  [/text-transform\s*:\s*uppercase/, 'no uppercase labels'],
  [/font-family\s*:(?!\s*(?:var\(--font-|inherit\b))/, 'fonts come from the --font-* tokens'],
]
const colourFunction = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|color-mix|light-dark)\(/
const allowedColourWords = new Set(['transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'revert', 'none'])
// The CSS named colours, and the system colours, which belong in forced colours only.
const namedColours = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood ' +
    'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray ' +
    'darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue ' +
    'firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew ' +
    'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue ' +
    'mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred ' +
    'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
    'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue ' +
    'slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke ' +
    'yellow yellowgreen ' +
    'accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field fieldtext ' +
    'graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext visitedtext'
  ).split(' '),
)
const colourProperty =
  /(?:^|-)color$|^(?:background|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|outline|fill|stroke|text-decoration|column-rule)$/
const radiusValue = /^(?:0|50%|var\(--radius-(?:tag|control|frame)\))(?:\s+(?:0|50%|var\(--radius-(?:tag|control|frame)\)))*$/
const radiusTokens = { '--radius-tag': '4px', '--radius-control': '6px', '--radius-frame': '8px' }

// Every :root block in tokens.css, also inside @media, keeps the radii at 4, 6 and 8 px.
walk(tokensText, (rule) => {
  if (rule.prelude !== ':root') return
  for (const { prop, value, offset } of declarations(rule)) {
    if (prop in radiusTokens && value !== radiusTokens[prop])
      problems.push(`src/styles/tokens.css:${lineAt(tokensText, offset)}: ${prop} is ${value}; radii are 4, 6 and 8 px`)
  }
})

function checkCss(path, name) {
  const text = stripComments(readFileSync(path, 'utf8'))
  text.split('\n').forEach((line, index) => {
    const where = `${name}:${index + 1}`
    for (const [pattern, rule] of cssRules) if (pattern.test(line)) problems.push(`${where}: ${rule}`)
    if (path !== tokensFile && colourFunction.test(line)) problems.push(`${where}: colours come from tokens.css`)
  })
  walk(text, (rule, media) => {
    const forced = media.some((m) => /forced-colors/.test(m))
    const buttonOnly = rule.prelude.split(',').every((selector) => /^\.button\b/.test(selector.trim()))
    for (const { prop, value, offset } of declarations(rule)) {
      if (prop.startsWith('--')) continue
      const where = `${name}:${lineAt(text, offset)}`
      if (/(?:^|-)radius$/.test(prop) && !radiusValue.test(value))
        problems.push(`${where}: a radius is 0, 50% or var(--radius-tag|control|frame)`)
      if (path !== tokensFile && colourProperty.test(prop)) {
        const words = value.replace(/var\([^)]*\)/g, ' ').toLowerCase().match(/[a-z]+/g) ?? []
        const named = words.find((word) => namedColours.has(word) && !allowedColourWords.has(word))
        if (named && !forced) problems.push(`${where}: colours come from tokens.css (named colour "${named}")`)
      }
      if (/^(?:transition|animation)(?:-|$)/.test(prop) && !/^none\b/.test(value) && !(prop.startsWith('transition') && buttonOnly))
        problems.push(`${where}: nothing moves but the button press (one 150 ms transition on .button)`)
      if (prop === 'font' && !/^(?:inherit|var\(--font-[\w-]+\))$/.test(value))
        problems.push(`${where}: fonts come from the --font-* tokens (font: is inherit or a token)`)
      if (/var\(--(?:on-)?marker\)/.test(value) && rule.prelude !== 'mark')
        problems.push(`${where}: only mark uses the highlighter colours (${rule.prelude})`)
    }
  })
}

const interfaceText = [
  [/(?![©®™])\p{Extended_Pictographic}/u, 'no emoji'],
  [/[←-⇿➔-➿⟰-⟿⤀-⥿⬀-⯿\u{1F800}-\u{1F8FF}]/u, 'no arrows; name the action instead'],
  [/[·•‧∙⋅・]/u, 'no middle dots or bullets; write a sentence or use a table'],
  [/[—―⸺⸻]/u, 'no em dashes; use a full stop, a comma or a colon'],
]

// Words a reader sees: string literals, template text and JSX text, with escapes resolved.
// Comments and code (such as => in an arrow function) are not interface text.
function interfaceStrings(path, text) {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind)
  const out = []
  const visit = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      out.push({ text: node.text, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out
}

// Colours in TSX: style={{ ... }} and the fill and stroke of SVG shapes.
function inlineColours(text) {
  const out = []
  const spans = [
    ...text.matchAll(/style=\{\{[\s\S]*?\}\}/g),
    ...text.matchAll(/\b(?:fill|stroke)=(?:"[^"]*"|'[^']*'|\{[^}]*\})/g),
  ]
  for (const m of spans) {
    const value = m[0]
    const words = value.replace(/\b(?:fill|stroke|style)=/g, ' ').toLowerCase().match(/[a-z]+/g) ?? []
    const named = words.find((word) => namedColours.has(word) && !allowedColourWords.has(word))
    if (colourFunction.test(value) || named) out.push(lineAt(text, m.index))
  }
  return out
}

function checkScript(path, name) {
  const raw = readFileSync(path, 'utf8')
  for (const { text, line } of interfaceStrings(path, raw)) {
    for (const [pattern, rule] of interfaceText) if (pattern.test(text)) problems.push(`${name}:${line}: ${rule}`)
  }
  for (const line of inlineColours(raw)) problems.push(`${name}:${line}: colours come from tokens.css (inline colour)`)
  const text = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
  text.split('\n').forEach((line, index) => {
    if (/^\s*\/\//.test(line)) return
    const where = `${name}:${index + 1}`
    if (/(?:linear|radial|conic)-gradient\(/.test(line)) problems.push(`${where}: no gradients`)
    if (/#[0-9a-fA-F]{6}\b/.test(line)) problems.push(`${where}: colours come from tokens.css`)
  })
}

const sourceFiles = files(srcDir).filter((path) => !/\.test\.tsx?$/.test(path))
for (const path of sourceFiles) {
  const name = relative(root, path)
  const ext = extname(path)
  if (ext === '.css') checkCss(path, name)
  else if (ext === '.ts' || ext === '.tsx') checkScript(path, name)
}

// ---------- Report ----------

if (problems.length > 0) {
  console.error(`Design check failed with ${problems.length} problem(s):`)
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}
console.log(
  `Design check passed. Contrast: ${checked} pairs in 4 appearances; lowest text pair ` +
    `${lowest.ratio.toFixed(2)}:1 (${lowest.fg} on ${lowest.bg}, ${lowest.name}). ` +
    `House rules: ${sourceFiles.length} files.`,
)
