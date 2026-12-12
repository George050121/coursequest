# CourseQuest design

How the CourseQuest web app looks, why, and the rules for its 8 app screens (sign-up, dashboard,
mission workspace, code review, design review, promotion, instructor setup, instructor review).
The code is in `frontend/src/`: the shared parts in `styles/` and `components/`, the home page in
`home/`, and the app screens in folders such as `dashboard/` and `workspace/`.

## Direction

CourseQuest v2 is a quiet handbook: ink on white (light on near-black in dark mode), held together
by thin rules and tables. The product's own artefacts carry the page: a ticket, a test run, a code
review with its scores and the written promotion rule, each an excerpt of an app screen. The one
signature is the highlighter, which only ever marks a student's own words quoted as evidence.
Everything else stays quiet, as Anthropic's skill advises: "Spend your boldness in one place."

Why: round 1 stacked nearly every common default of AI-generated design, and it was rejected
twice, the second time with "remove the AI flavour". The research found that the stack, more than
any one choice, made it read as generated, so v2 removes all of it. The direction came out of a
research round and a contest of four directions, and all three judges picked it.

## What we avoid and why

| Round 1 | Named as a tell by | v2 |
|---|---|---|
| A purple-to-pink gradient on one headline phrase | Anthropic's skill: accenting one phrase is among "the commonest tells of a generated page". The Claude blog: unguided models reach for "purple gradients on white backgrounds" | One headline in solid ink, left-aligned, nothing accented |
| A sparkle pill badge above the H1 | Krebs's study: "Badge right above the hero H1". NN/g: the sparkle icon "suffers from ambiguity" | No badge and no eyebrows. AI characters are labelled "(AI)" in words |
| Aurora glows behind the hero | Krebs's study: "Large colored glows". IBM Carbon keeps glow and gradients for marking AI content | A flat page: no glows, blur or gradients |
| A floating glass nav capsule | Krebs's study and the avoid-ai-design catalogue list glassmorphism | A plain header on the page colour with a 1 px rule |
| A centred hero, an indigo pill button with an arrow, a row of check marks | febbhav's guide: "The full hero formula". Anthropic's skill lists arrows added to button text as template chrome | Left-aligned text beside an excerpt, on a 12-column grid. One ink button and one text link |
| A fake macOS window with a floating score card | febbhav's guide: "the fake terminal hero". OpenAI: no "floating badges" on hero media | A `Sheet` with an excerpt of the review screen. The score sits in its ledger |
| Rows of three identical cards with icons on tinted tiles | Krebs's study: "Identical feature cards, each with an icon on top". OpenAI: if a card loses nothing without its border, shadow, background or radius, "it should not be a card" | Tables, ruled lists and steps: the missions table, `.steps`, the people list |
| Gradient initials avatars | The avoid-ai-design catalogue: placeholder identities | One neutral `Avatar`, with the name always written beside it |
| Radii up to 28 px, capsule buttons, soft and coloured shadows | Anthropic's skill: "one border-radius on everything" and "the same soft grey shadow" | Radii of 4, 6 and 8 px by role, 1 px rules, no shadows |
| The system font at weight 700 with -0.035em tracking | Anthropic's December 2025 skill lists system fonts among overused families | Schibsted Grotesk at 600 and -0.006em, with Source Serif 4 and Commit Mono, one job each |
| Emoji, triads and "not X but Y" in the copy | Wikipedia: "LLMs overuse the rule of three". It also lists negative parallelism and emoji | Plain facts, with none of these |
| Fade-up motion on every card | Anthropic's skill: fade-and-slide-up entrances "read as AI-generated" | Nothing moves at rest, on load or on scroll |
| A purple-pink gradient logo tile with a glow | febbhav's guide: "The gradient orb" and "Fails the favicon test" | An ink wordmark, and a flat lemon tile with a Q for tabs |

In Krebs's scan of 1,590 Show HN pages, 22% showed 4 or more of his patterns. Glass and aurora
rank low on their own in the vibecoded-design-tells study: round 1 gave itself away by having
nearly all of them. Anthropic's skill also lists a second set of defaults, such as a cream page
with a serif display and terracotta, and mono for small labels. v2 avoids those too.

## Type

Three families, one job each, imported in `src/main.tsx` (Source Serif 4 from `opsz.css`, for its
optical sizes). The type research ranked this pairing first and found none on an AI-default list.

| Family | Token, and where it is set | Its one job |
|---|---|---|
| Schibsted Grotesk | `--font-ui`, on `body` | The interface and headings. The AI characters speak in it too |
| Source Serif 4 | `--font-voice`, with `.voice` | Only words a person wrote: a customer, a teammate's handoff, the student, an instructor |
| Commit Mono | `--font-mono`, on `code`, `pre` and `.mono` | Only code, IDs such as SHELF-142, file paths and terminal output. Ligatures are off |

| Token | Size | Use |
|---|---|---|
| `--text-h1` | 36 to 48 px; below 410 px wide, 10vw minus 5 px, but never below 1.75rem | Page title |
| `--text-h2` | 26 to 32 px | Section titles, and the titles of app screens (sign-in and after), which are tools and short |
| `--text-score` | 28 px | The total of a review |
| `--text-subhead` | 24 px | Sub-sections, the promotion rule |
| `--text-title` | 21 px | Sheet titles, single scores |
| `--text-h3`, `--text-lead` | 19 px (the lead is 18 px on phones) | Item titles, the lead under a section title |
| `--text-quote` | 18 px (17 px on phones) | Quoted words, the large review |
| `--text-body` | 17 px (16 px at 360 px and narrower) | Body text |
| `--text-compact` | 16 px | Buttons, navigation, ledgers |
| `--text-small` | 15 px | Captions and notes |
| `--text-label` | 14 px | Labels, sheet bars, tags |
| `--text-code` | 13.5 px, and at least 0.88em of the text around it | Code |

Sizes are in rem, so the browser's text size setting scales them, and nothing is below 13 px.
The H1 and H2 also follow the window width, so at 200% zoom they grow 1.5 to 1.65 times; from 300%
zoom they are more than twice their size, with nothing lost. WCAG 1.4.4 asks only that text can
reach 200% (failure F94), so this is deliberate. The H1's floor of 1.75rem keeps it growing when the
text size setting goes up. Headings are weight 600 with -0.006em tracking. Body line height is 1.55 (1.5 on phones, up to
640 px). Use `.tabular` only on a column of whole numbers, such as rubric scores: in Schibsted
Grotesk, tabular figures also widen the full stop and the comma, so 4.2 stays proportional.

## Colour

Colour has three jobs: the highlighter marks a student's own words, success, warning and danger
mark status, and syntax colours mark code (GOV.UK keeps its yellow for focus alone in the same
way). Everything else is ink, grey and rules: buttons and selection are ink, and links are in the
text colour, underlined (the navigation links underline on hover). The dark highlighter is a toned
lemon, as the light one glares on dark.

The rule above each section heading is grey (`--rule-frame`), not ink. The contest's AI-tell judge
found that full-width 1 px ink rules over every H2 put a page in the "broadsheet hairline" cluster
that generated editorial pages share; grey rules keep the structure without that look.

| Role | Token | Light | Dark |
|---|---|---|---|
| Page | `--page` | `#FFFFFF` | `#161716` |
| Surface: the grey band, sheet bars, avatars | `--surface` | `#F1F2EF` | `#1E1F1D` |
| Raised: sheets, tags | `--raised` | `#FFFFFF` | `#262725` |
| Text, links, the focus ring | `--text`, `--link`, `--focus` | `#1B1C1A` | `#ECEDE9` |
| Secondary text | `--text-2` | `#575954` | `#B6B8B3` |
| Rule: header and footer | `--rule` | `#D5D8D1` | `#343633` |
| Rule: rows of tables and lists | `--rule-table` | `#C4C8C0` | `#454843` |
| Rule: frames, table heads, totals, section tops | `--rule-frame` | `#A3A79F` | `#5A5D58` |
| Rule: outlined buttons, tags, empty meter segments | `--rule-strong` | `#868982` | `#767973` |
| Ink button and its text | `--ink-fill`, `--on-ink` | `#1B1C1A`, `#FFFFFF` | `#ECEDE9`, `#161716` |
| Highlighter and its text | `--marker`, `--on-marker` | `#F5F575`, `#1B1C1A` | `#D9D45A`, `#161716` |
| Success | `--success` | `#007C45` | `#579F68` |
| Warning | `--warning` | `#995F2C` | `#B5882A` |
| Danger | `--danger` | `#C23F30` | `#E36C61` |
| Code and diffs | `--code-bg`, `--diff-*`, `--syntax-*` | In `tokens.css` | In `tokens.css` |

**Increase Contrast** (`prefers-contrast: more`) has its own light and dark sets: black or white
text, stronger rules and status colours, syntax colours of at least 7:1, a 3 px focus ring and a
2 px underline on marks. **Forced colours:** marks use the system `Mark` and `MarkText` plus the
underline; sheets, tags and avatars get `CanvasText` borders; status shapes and the logo use
`currentColor`; level meters become filled and outlined squares; the ink button's border shows; a
waiting button turns `GrayText`.

**Contrast check.** `frontend/scripts/check-design.mjs` reads `tokens.css` in all four appearances
(light, dark, and Increase Contrast in each) and checks every pair the screens use: text at least
4.5:1, the focus ring, the ink fill and the borders of form controls 3:1, frame edges 2:1. On
29 November 2026 it printed:

```text
Design check passed. Contrast: 232 pairs in 4 appearances; lowest text pair 4.60:1 (--syntax-comment on --diff-del-bg, light). House rules: 65 files.
```

## Logo

**Wordmark.** `Logo` draws "CourseQuest" from outlines of Schibsted Grotesk 800 (SIL OFL 1.1) with
a drawn tail on the Q, all in `currentColor`: ink on light, light on dark, the system link colour in
forced colours. The header has no lemon, because on a page lemon means a student's own words.

**Icon.** The same Q in ink (`#1B1C1A`) on a lemon (`#F5F575`) tile, for browser tabs and home
screens. The tile carries its own background, so one version works on light and dark tabs. Why:
round 1's logo, a white glyph on a purple-pink gradient tile with a glow, read as a search
magnifier at 16 px, and so did the first Q drafts in the logo research. The new Q is the
wordmark's own letter, its tail leaving the bowl where a Q's tail does.

The files in `frontend/public/` are the small set the Evil Martians favicon guide recommends.
`index.html` and `manifest.json` (name, icons, white theme colour; `.json`, so a stock nginx serves
it as JSON) link them, and `index.html` sets `theme-color` to `#FFFFFF` in light mode and `#161716`
in dark mode, the `--page` colours (the design check compares them).

| File | Use |
|---|---|
| `icon.svg` | Vector favicon on a 16-unit grid. The Q is paths, since an SVG icon cannot load web fonts. It sits 2 units from the top and 2.5 from the bottom, moved by a whole unit so its stems stay on the pixel grid |
| `favicon.ico` | 16, 32 and 48 px, rasterised from `icon.svg`, for browsers without SVG favicons |
| `apple-touch-icon.png` | 180 px opaque lemon square, for iOS home screens |
| `icon-192.png`, `icon-512.png` | The rounded tile with transparent corners (manifest purpose `any`) |
| `icon-maskable-512.png` | Full-bleed lemon with the Q inside the safe zone (purpose `maskable`) |

## Building blocks

Space comes from one scale, `--space-4` to `--space-128`, each step named by its size in pixels.
The page is at most 1296 px wide, on a 12-column grid with 24 px gaps. From 900 px, words take
columns 1 to 6 and the artefact they describe takes 7 to 12, like the two pages of a handbook.
Below 900 px the grid is one column, and a column on its own line is at most 40rem (640 px) wide,
so the text, its rules and the sheets end on one edge. With very large text on a small phone
(below 12em, which is 384 px at 200% text size), the page margin and the sheets' padding narrow,
so long bound phrases still fit.

| Name | Use it for |
|---|---|
| `Sheet` (`bar`, `barEnd`, `caption`) | A screen fragment as an exhibit: white frame, grey bar, caption below. The caption also names the figure for screen readers. Inside it, use `.sheet-title` (balanced, which evens out the lines of a title that wraps; at very large text a long word can still sit alone), `.sheet-label` (8 px above what it labels) and `.sheet-note`. The sheet cuts off anything wider than itself |
| `Ledger` (`caption`, `columns`, `rows`, `evidenceLabel`, `more`, `total`, `large`) | Label and value rows, each with an optional evidence line, and a total under a double rule: rubric scores, rule checks, skill evidence. `large` is for a review shown on its own. The value column is as wide as its values and the labels take the rest; in the large one, at 376 px and narrower, the total's unit drops under the number. With very large text on a phone (below 17em, which is 408 px at 150% text size), each value goes under its label, and explicit table roles keep it a table for screen readers |
| `Evidence` | The evidence for a score: plain text, or `{ before, quote, after, source }` around the student's own words |
| `StudentQuote` | The only way to render `<mark>`. Pass only words that passed the server's word-for-word quote check |
| `Status` (`kind`) | A state as a shape and a word: `ok` filled circle, `bad` square, `waiting` diamond (waits for a person), `checking` hollow circle, `later` dashed circle |
| `LevelMeter` (`level`, 0 to 3) | A skill level: three segments and the level's name (Not shown yet, Developing, Solid, Strong) |
| `Avatar` (`initials`) | An AI character's initials in one neutral style, 40 px at the default text size and growing with it. It is decorative, so write the name beside it |
| `Icon` (`name`, `size` 16, 20 or 24) | Line icons with the stroke matched to the text. Hidden from screen readers, so pair each with a word. There is no plain arrow icon; upload, external-link, refresh and pull-request contain arrowheads |
| `Logo` (`height`) | The wordmark |
| `.button`, `.button.button-outline` | The one primary action in a view (ink, 48 px tall); every other button (outlined, 44 px). In a `SplitPage` form the ink button runs the width of the fields. A waiting button gets `aria-disabled="true"`, which keeps keyboard focus; its label turns grey, and a waiting ink button turns grey as a whole |
| `.text-link` | An underlined link with a 44 px target, such as the one beside the primary button |
| `Field` (`label`, `hint`, `error`, `trailing`, and the input's own props) | A form field: the label, an optional hint, the error, then the input, 48 px tall like the ink button. This is the GOV.UK order, so a screen reader reads the error before the field. The input points at the hint and the error with `aria-describedby` and is `aria-invalid` while it has an error. The error is words; the 2 px red border only repeats it. `trailing` is a button inside the input's right end. `.input-code` sets a code, such as a join code, larger in the mono face |
| `PasswordField` | A `Field` with a Show button, as in GOV.UK's password input: the button's words and name change together ("Show password", "Hide password"), a hidden status says what happened, and sending the form hides the password again |
| `FormAlert` (`title`) | A problem with the whole form, such as a wrong password, too many tries or a server that does not answer: a `Status` square and a title between two red rules, then what to do. It is `role="alert"` |
| `.form`, `.tiles` with `.tile`, `.form-actions`, `.form-busy` | A column of fields at most 30rem wide; a choice between a few options (Student, Instructor), each a framed tile with its radio, name and one line about it, the whole tile the target, the chosen one framed 2 px in ink; the row with the button; the waiting text by the button ("Signing in…"), always rendered so screen readers hear it change |
| `.form-switch`, `.form-intro`, `.form-note` | Under a form's title: the way to the other form ("New to CourseQuest? Create an account") or one sentence about the form; under the form, an aside under a 1 px rule |
| `SplitPage` (`standalone`, `aside`, `asideLabel`; in `src/app/`) | Sign-in, sign-up and join: the form in the left half, starting on the page's text edge, and an excerpt of the product on the grey surface in the right half, as on the home page. `standalone` pages (sign-in, sign-up) have no app header: the wordmark sits above the form, where the header puts it. Below 900 px the excerpt is left out. Students see `DemoVideo`; the instructor sign-up shows a logged score change (`src/auth/exhibits.tsx`, from the home page's content) |
| Course setup (in `src/setup/`) | Screen 7. `/courses/new` is one `Field` and the ink button. The setup page puts the join code and the join link in a `<dl>` under the title, then two sections on the 12 columns, words left and the record right: the materials (the upload field and the note on the left, the table of files with their passages on the right) and the skills (what to do and the suggest button on the left, the skills as a ruled list on the right, then the form to add one). The ink button is Upload until the first file is in, then Suggest skills. Each skill shows its name and a `Status` (Suggested, not checked yet as `waiting`; Confirmed; Rejected), the cited passage in `blockquote.voice` (the instructor's own words, never marked) with its file and place, the rubric skill that scores it as a select, and outlined Confirm, Reject and Rename buttons whose names include the skill |
| The dashboard (in `src/dashboard/`) | Screen 2, a student's office in one course: the course's facts as a `<dl>`, then the next step as the view's ink button (Continue a mission in progress, then Resubmit one with changes requested, then Start the first one not started; none while every open mission waits for a review). The missions are one table across the page, like the home page's: the key, the title as a link to the workspace (no link while the mission is locked), the ticket and what you do, the time, a `Status` and the best score out of 5. Below 760 px each mission becomes a block. Under it, the promotion rule is checked against the student's own numbers in a `Ledger` (Met or Not yet for each line, "so far" until every rubric item is scored, the result under the double rule); beside it, the confirmed skills with their level out of 5 in a second `Ledger`, and the AI team as a ruled list. Every number comes from `GET /api/courses/{id}/dashboard`. A skill's level is the 1 to 5 rounded mean from the spec, so the dashboard shows it as a number, not with `LevelMeter`'s four names |
| The workspace (in `src/workspace/`) | Screen 3, the one screen that uses the whole window: from 1100 px the page stops scrolling and its three panes (files and rubric, editor and tests, chat) scroll on their own, divided by 1 px rules; narrower, they stack. The header spans the window there too. The open file and the open tab are marked with an ink bar, as `DemoVideo` marks its step. `Files` puts the files to change first (name, then folder), then what Rosa looks for, then the whole tree, which starts closed below 760 px. `Brief` draws a ticket's Markdown as elements, never as HTML: its line of facts becomes a list of terms, and quoted paragraphs (the customer, Alex) are in the voice face. `CodeEditor` is CodeMirror 6 with the `tok-*` classes mapped to `--syntax-*`, one editor state per file. `TestsPanel` shows each test as a `Status` and the output in `pre.terminal`. `ChatPanel` asks Maya or Dev, chosen like a tile (framed 2 px in ink); only the student's lines are in the voice face, and nothing in chat is marked |
| The design review (in `src/workspace/DesignReview.tsx`) | Screen 5. In M3 the workspace's tab beside the ticket is Design review instead of a pull request. The conversation so far is a `.chat` list under 1 px rules: You, then "Rosa, follow‑up 1" and so on, only the student's lines in the voice face and nothing marked. Under it, one field: Your proposal (with a hint for the problem and its numbers, the change and the alternatives), then Your answer to follow‑up N with how many questions are left. Its send button is the view's ink button and Finish and get the review is outlined; once Rosa has no more questions, the field goes and Finish becomes the ink button. When Rosa is busy, the text stays in the field to send again. The review screen calls it a design review and asks Rosa again through it |
| The code review (in `src/review/`) | Screen 4. The verdict is the H1 as a `Status` (Passed, Changes requested, or waiting). Rosa's scores are a large `Ledger`: each item's evidence line is the student's words through `StudentQuote` (the server has checked them word for word), then Rosa's comment, then any instructor change in secondary text. Beside it, under grey rules: what next (at most one ink button: the next mission, named as on the dashboard (Start, Continue or Resubmit, none once it has passed or waits for a review), Improve and resubmit, or See your performance review after M3 or once every mission has passed; beside it the text link Back to your missions), flagging, the hidden tests by name, and what to revisit in the course. In the workspace, the pull request is a tab beside the ticket; its Request a review button is that view's ink button, so Run tests is outlined |
| The performance review (in `src/promotion/`) | Screen 6. The verdict is the H1 as a `Status` (Promoted to Software engineer, or Not promoted yet), then the course's facts as a `<dl>`. The rule, applied, is the same `PromotionRule` the dashboard shows: the written rule, then a `Ledger` of Met or Not yet against the student's best attempts. Beside it, the skill evidence is a second `Ledger`: each confirmed skill with its level out of 5, and under it one line per scored rubric item, the student's words through `StudentQuote` (they passed the quote check when Rosa scored them) and where they come from ("M1 pull request, Tests added: 4 out of 5"). Rosa's comments are not evidence and are left out. While the rule is not met, the ink button leads back to the missions |
| The instructor's review (in `src/instructor/`) | Screen 8. `/courses/:id/attempts` is one `.data-table` across the page: the student (name, then email), the mission, when it was submitted, the score out of 5 and a `Status` (Flagged by the student as a second line). Above it, a filter of links marked with an ink bar, as the workspace marks its tab, with counts; it starts on Waiting for you (flagged or needs human review) and keeps the choice in the address. One attempt puts its record on the left (the scores in a `Ledger` with the student's words marked and any change in secondary text, the pull request or the design-review conversation in `blockquote.voice`, never marked, and the hidden tests' count) and the instructor's actions beside it: the student's flag in `blockquote.voice` with an outlined Mark the flag resolved, then Change a score (item, new score, reason; the view's ink button), or, for an attempt with no review, Score it by hand with every rubric item, the hidden-tests item starting at the score code would give |
| `DemoVideo` (in `src/demo/`) | The demo of one mission, from joining a course to promotion, with sample data: a recorded video in a sheet whose bar says so, Play or Pause, and its seven steps, each of which jumps to its part. The step on screen is marked with an ink bar. The steps, with one sentence each for screen readers, are the video's text version. The light or dark recording follows the system appearance, and nothing is downloaded below 900 px, where the aside is hidden |
| `.data-table`, `.course-list` (in `styles/app.css`) | A table of records, such as an instructor's courses: rows under 1 px rules, column heads in secondary text. A student's courses are a list instead, each a title and its facts as a `<dl>`, which also reads well on a phone |
| `.tag` in `.tags` | Short labels on a ticket, such as Bug |
| `pre.terminal` with `.prompt`, `.fail`, `.pass` | Test output. It wraps at any character instead of scrolling, as a terminal does, so it never needs focus |
| `.record` with `.reason`; `.score-change` with `.score-was`, `del`, `ins` | Logged fields as a `<dl>`; a changed score, said in words, the old score muted. No strike: in Schibsted Grotesk a struck 1 reads as a 4 |
| `.steps`; `.rule-statement` | A real sequence, as an `<ol>` with hanging numbers (above each step below 12em); a written rule between two rules |
| `.note` | An aside under a 1 px rule, in secondary text; `strong` inside it is in the text colour |
| `.chat` with `.chat-who`, `.chat-line` | A conversation. Add `.voice` to the student's lines only. With very large text on a phone (below 12em, which is 384 px at 200% text size), the speaker goes above the line |
| `q.voice`, `blockquote.voice` | Words a person wrote, inline or as a block |
| `.mono`, `.tabular`, `.source`, `.unit` | IDs and paths; a column of whole numbers; where evidence comes from; a unit such as "out of 5" |
| `.wrap`, `.grid`, `.col-text`, `.col-exhibit`, `.col-wide`, `.row-2` | The centred page and its grid (one column below 900 px, 12 from there) |
| `.section`, `.section-grid`, `.lead`, `.small-heading`, `.subhead` | A part of a long screen: its bottom space, a grid under the section's grey rule, the paragraph under a title, a heading that labels a small block, a sub-section heading |
| `.visually-hidden`, `.nowrap`, `.skip-link` | Text for screen readers only, a phrase that must not break, the skip link |
| `ServerStatus` (in `src/home/`) | The pattern for a live state: a `Status` in a `role="status"` region that is read whole and starts with its subject in visually hidden text ("Server status: Connected"). While a check runs, the button keeps its name and is `aria-disabled`, and a check the user asked for shows "Checking…" for at least half a second |

Lists styled as rows keep `role="list"`. Page layouts live next to their pages and are scoped
under the page's root class, like `src/home/home.css` under `.home`, so they never reach another
screen; a part two screens need belongs in `src/styles/`. The app screens (sign-in and everything
after it) share `src/styles/app.css`, scoped under `.app`, and the form parts in `src/styles/forms.css`. The home page already shows excerpts of the code review, a mission's ticket,
test run and chat, the promotion screen and the instructor review: build those from the same parts.

## The demo video

The video was recorded before the screens after joining a course were built, so it shows them as
the mock-ups and the home page describe them, drawn with the same components and the home page's
content.
`src/demo/script.ts` holds the steps, their times and every word the video shows; `Storyboard.tsx`
draws any moment of it from a time t; `demo.html` shows it under `npm run dev` (the build leaves it
out). `scripts/record-demo.py` sets t once per frame, takes a screenshot in Chrome and joins the
frames with ffmpeg into `public/demo/student-light.mp4` and `student-dark.mp4` (640 by 480 at
twice the size, about 400 KB each) with a poster each. The same script gives the same video, so
after a change to the script or the storyboard, record again. The storyboard could show the built
screens instead, but that is not built. `demo.test.tsx` checks that the steps follow each other, that
the stated length matches, that the AI characters are labelled, and that no word from the
spoiler list (`src/testing/spoilers.ts`) appears.

## Rules for new screens

1. **One primary (ink) button per view.** Every other action is a `.button-outline` or a `.text-link`.
2. **Marks only through `StudentQuote`**, only around words that passed the quote check, and only
   on white (`--page` or `--raised`), never on the grey `--surface`. Never mark a paraphrase, AI
   text, a heading or a chat line: chat is not graded, so it is never evidence.
3. **Status is a shape plus a word.** Use `Status`, and never show a state by colour alone.
4. **No colour per mission or per person.** One table for missions, one `Avatar` style for all.
5. **Structure from rules and tables.** Use 1 px rules, `<table>`, `<dl>` and `<ol>`. Frame only a
   screen fragment, with `Sheet`. No floating cards, and no cards inside cards.
6. **Flat surfaces.** No shadows, gradients, glass, blur or glows. Radii are 4 px for tags, 6 px
   for controls and 8 px for frames, and 50% for a circle. Colours and fonts come from the tokens.
7. **No animation** beyond a short transition on a state change (`--duration`, 150 ms, ease-out;
   today only the button press). Reduce Motion turns it off. The one exception is the demo video
   beside the student forms (`DemoVideo`): it is muted, has a Pause button, and plays by itself
   only when the system does not ask for reduced motion.
8. **Check each screen** in light and dark, at 390 px and 1440 px wide, with Increase Contrast and
   with Reduce Motion, and with the WCAG text-spacing bookmarklet at 320 px. Keep the focus ring and
   targets of at least 44 px.
9. **No spoilers.** Screens seen before or outside a mission (home page, dashboard, previews) show
   no cause, no fix and no M3 answer; the home page shows the M2 symptom and Alex's handoff, never
   the log line or the diff. `App.test.tsx` fails if a word from its list appears in the page's
   text (in every server state, read both as one run of text and block by block), its attributes,
   any string in `content.ts`, the page title and description, the message `index.html` shows
   without JavaScript, or the manifest. The list covers the M2 fix (offsets, paging arithmetic,
   LIMIT, ORDER BY, stable order, created_at), the M1 answer (unique keys, idempotence) and the M3
   answers (indexes, LIKE and full-text search, EXPLAIN, caching, TTLs, Redis and the like), plus
   log levels and `id=`.
10. **Fictional names only:** Lumen Labs, ShelfShare, Maya, Dev, Rosa, Alex, and sample students
    such as Jordan Lee. Test accounts use made-up names.
11. **AI characters are labelled (AI)** from their first mention on each screen. `ai()` in
    `src/home/content.ts` adds the label with a no-break space. They speak in the grotesk.
12. **Copy.** Plain facts in sentence case. No triads, no "not X but Y", no emoji, arrows, middle
    dots or em dashes. Each button names its action, and the result repeats it ("Check again",
    then "Checking…"). A no-break space keeps a short phrase from leaving one word on a line,
    and keeps "out of 5", "page 2" and "follow-up 2" whole (with a no-break hyphen, U+2011, in
    "follow-up", which Source Serif 4 draws itself). Bind only short phrases, and in a
    sheet title no more than 8 characters: at 200% text size a phone's sheet has room for about
    that many, and it cut "Software Engineer" to "Software Engi".

`npm run lint` (ESLint, then the design check; the CI `frontend-lint` job runs it) enforces the
rules a machine can check. It fails on low contrast, on a colour token that is not `#RRGGBB` in
any appearance, and on theme colours in `index.html` or `manifest.json` that differ from `--page`.
In CSS it fails on gradients, `backdrop-filter`, blur, shadows (`drop-shadow` too), `@keyframes`,
scroll-driven animation, any transition other than the button's, uppercase text, radius tokens
other than 4, 6 and 8 px, a radius that is not 0, 50% or a radius token, colours not from the
tokens (hex, colour functions and named colours; system colours only for forced colours), fonts not
from the tokens (`font:` too), and the highlighter colours anywhere but `mark`. In `.ts` and `.tsx`
files (not tests), it fails on hex colours and gradients, on colours in `style`, `fill` and
`stroke`, and on emoji, arrows, middle dots and em dashes in strings and JSX text (escapes
included; comments are not checked). `npm test` checks what renders: no emoji, arrows, middle dots
or em dashes, however they are written; the marks; the voices; the (AI) labels; the review total;
the exhibits' names; the server status; "out of 5", "page 2" and "follow-up 2" bound wherever
they show; no bound phrase over 8 characters in a sheet title; and the spoiler words. The other
rules need a reviewer.

## Sources (all from the round 2 research)

- Anthropic, [frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) (3 Sep 2026), and its [December 2025 version](https://github.com/anthropics/skills/blob/00756142ab/skills/frontend-design/SKILL.md)
- Claude blog, [Improving frontend design through Skills](https://claude.com/blog/improving-frontend-design-through-skills) (12 Nov 2025)
- OpenAI, [Designing delightful frontends with GPT-5.4](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4)
- Adrian Krebs, [Scoring Show HN submissions for AI design patterns](https://adriankrebs.ch/blog/design-slop/) (20 Apr 2026)
- J. Carter Johnson, [vibecoded-design-tells](https://github.com/JCarterJohnson/vibecoded-design-tells), a study of Reddit posts about AI-built sites
- [avoid-ai-design: AI tells catalogue](https://github.com/funboy322/avoid-ai-design/blob/main/references/ai-tells-catalog.md)
- febbhav, [Signs of AI design](https://github.com/febbhav/signs-of-ai-design)
- Kate Kaplan, NN/g, [The AI sparkles icon problem](https://www.nngroup.com/articles/ai-sparkles-icon-problem/) (20 Sep 2024)
- Wikipedia, [Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing)
- IBM, [Carbon for AI](https://carbondesignsystem.com/guidelines/carbon-for-ai/)
- GOV.UK Design System, [Colour](https://design-system.service.gov.uk/styles/colour/)
- Evil Martians, [How to favicon](https://evilmartians.com/chronicles/how-to-favicon-in-2021-six-files-that-fit-most-needs)
