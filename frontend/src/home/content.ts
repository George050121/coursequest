// Copy for the home page. It describes the product planned in docs/proposal.md and its
// fictional world (Lumen Labs, ShelfShare, the AI characters). Students read this page before
// they play, so nothing here may give away how a mission is solved: no causes, no fixes and no
// M3 answers. App.test.tsx fails if the page's text, attributes, copy or head use a word from
// its list.

// A no-break space. It keeps short phrases on one line, so no line ends up with one word, and
// keeps "out of 5", "page 2" and "follow-up 2" whole wherever they are shown (App.test.tsx checks
// all three). Bind only short phrases: a sheet cuts off a bound phrase wider than itself, and at
// 200% text size a phone's sheet holds about 8 characters of a title on a line.
export const nb = '\u00A0'
// A no-break hyphen, for a hyphenated word inside a bound phrase ("follow-up 2").
/** A no-break hyphen, for "follow-up" next to its number. */
export const nbh = '\u2011'

/** Labels an AI character, from their first mention on. The no-break space keeps "(AI)" on the name's line. */
export const ai = (nameOrRole: string) => `${nameOrRole}${nb}(AI)`

// The student's own words. These are the only words the page highlights, and both are on the
// safe list: they say what the student did, not how a mission is solved.
const studentWords = {
  tests: `added two tests that failed before the fix and pass${nb}now`,
  conflict: `return 409 if the listing is already${nb}saved`,
} as const

export const nav = [
  { href: '#missions', label: 'Missions' },
  { href: '#promotion', label: 'Promotion' },
  { href: '#instructors', label: 'For instructors' },
] as const

// The way into the app, at the end of the navigation. A path, not an in-page link.
export const signInLink = { to: '/signin', label: 'Sign in' } as const

export const hero = {
  // Three even lines at 1440 px: no-break spaces hold "new grad" and "a made-up" together, and
  // Hero keeps "made-up" from breaking at its hyphen.
  title: { start: `Spend an afternoon as a new${nb}grad engineer at a${nb}`, unbroken: 'made-up', end: ' company.' },
  lead: `The company is Lumen Labs. You join the team behind ShelfShare, a campus textbook-exchange app, and work through 3 missions in its codebase. Plan for about 2.5${nb}hours.`,
  primary: { href: '#missions', label: 'See the missions' },
  secondary: { href: '#instructors', label: 'For instructors' },
} as const

export const cast = {
  title: 'Your team at Lumen Labs',
  note: 'CourseQuest is built on the course you’re taking. You join with a code from your instructor, who adds the lecture notes, and when you get stuck, the hints point you back to them. Everyone you talk to at Lumen Labs is an AI character.',
} as const

// The AI characters, by key, so the review below names its reviewer rather than a place in a list.
export const people = {
  maya: {
    initials: 'MO',
    name: 'Maya Okafor',
    role: 'Mentor',
    says: 'What did you expect to happen, and what happened instead?',
    does: 'Ask Maya when you’re stuck. Maya links the part of your lecture notes that covers it, or explains the idea on a different example. Maya never sees the fix, and every hint is checked against it before you read it. Chats with Maya are never graded.',
  },
  dev: {
    initials: 'DK',
    name: 'Dev Kapoor',
    role: 'Teammate',
    says: `If you can’t find it, tell me what it does and we’ll search for it${nb}together.`,
    does: `Dev knows where things are in the ShelfShare code. Dev can open and search files with you but cannot change${nb}them.`,
  },
  rosa: {
    initials: 'RL',
    name: 'Rosa Lindqvist',
    role: 'Senior engineer',
    says: `You measure before you optimize and you write the failing test first. Keep doing${nb}both.`,
    does: 'Rosa reviews your pull requests in M1 and M2 and your design in M3, quoting what you wrote as evidence. Every quote is checked word for word against your work. If a quote does not match, Rosa gets one more try; if that fails too, your instructor scores your work by hand.',
  },
} as const

export const team = {
  title: 'Who you’ll work with',
  lead: 'Maya, Dev and Rosa are AI characters, played by a language model. They answer the way colleagues do, with questions and pointers, and they will not write your code for you.',
  members: [people.maya, people.dev, people.rosa],
} as const

// An excerpt of Rosa's review of a pull request for M2.
export const heroReview = {
  ticket: 'SHELF-142',
  title: 'Pull request #7',
  kind: 'Code review',
  reviewer: people.rosa,
  verdict: 'Approved with comments',
  caption: 'Rubric scores out of 5, each followed by its evidence',
  columns: ['Rubric item', 'Score'],
  evidenceLabel: 'Evidence: ',
  items: [
    { label: `Fix is correct (hidden${nb}tests)`, score: 5, evidence: '4 of 4 hidden tests pass.' },
    {
      label: 'Failing test first',
      score: 5,
      evidence: {
        before: 'You wrote that you ',
        quote: studentWords.tests,
        after: `. Confirmed: both tests fail on the original${nb}code.`,
      },
    },
    // Level 3 of this M2 item is "Mentions an alternative without a reason" (missions/m2/mission.json).
    {
      label: 'Alternatives considered',
      score: 3,
      evidence: `You name another approach but not why you chose this fix over it. Next time, give the${nb}reason.`,
    },
  ],
  // The M2 rubric has six items (docs/mockups/html/04-review.html on main). The three not shown
  // here score 4 each, so the total is 25 / 6, shown as 4.2.
  more: '3 more items',
  total: { label: 'Score', value: '4.2', unit: `out${nb}of${nb}5` },
  figcaption: 'Rosa reviews every pull request against a rubric. Expect to see your own words quoted back to you.',
} as const

export const howItWorks = {
  title: 'How a mission works',
  lead: 'All three missions happen in the same codebase: ShelfShare, a React and FastAPI app with a MySQL database. You learn your way around it the way new hires do, starting with the README and the architecture notes.',
  steps: [
    {
      title: 'Read the ticket',
      text: `Tickets here are short and a little vague. The ticket won’t tell you which file to change, because finding that is part of the job. ${ai(`Dev${nb}Kapoor`)} can${nb}help.`,
    },
    {
      title: 'Change the code and run the tests',
      text: 'You edit files in the browser. Tests run in an isolated sandbox with no network access, so you can try things freely.',
    },
    {
      title: 'Open a pull request',
      text: 'Write the description for whoever reads it next, then request a review from Rosa. The description is graded along with the code.',
    },
    {
      title: 'Read the review',
      text: `Rosa reviews your pull request against the mission rubric and quotes your own words as evidence. If a score looks wrong to you, flag the review and it goes to your${nb}instructor.`,
    },
  ],
  note: {
    start: 'M3 is a design review.',
    rest: ' You write a short proposal instead of a pull request, then answer Rosa’s follow-up questions. The whole conversation is what gets graded.',
  },
} as const

// The ticket that opens M2. It shows the symptom and the handoff, never the cause.
export const ticket = {
  project: 'ShelfShare',
  separator: ' / ',
  id: 'SHELF-142',
  tags: ['Bug', 'From Support'],
  title: `Search page${nb}2 is weird`,
  customer: `Customer searched “calculus”. Says page${nb}2 shows books she already saw, and she can’t find a book her friend listed yesterday.`,
  handoffLabel: 'Handoff from Alex, who moved to the payments team',
  handoff: {
    before: 'I can reproduce it with ',
    code: 'q=calculus',
    after: ', but I didn’t get to the cause and there’s no test yet.',
  },
  chatLabel: `Maya${nb}Okafor, ${ai('Mentor')}. This chat is not graded.`,
  // The student's line is in the serif but not highlighted: chat is never graded, so it is
  // never evidence. Maya is an AI character, so she speaks in the grotesk.
  chat: [
    { speaker: 'You', line: 'Can you just tell me the fix?', student: true },
    { speaker: 'Maya', line: `Nice try. Start with a test that fails on page${nb}2. What should it check?`, student: false },
  ],
  // After the chat: the red run is the student's new test, failing as it should before the fix.
  runLabel: `Your first run, after adding a test for page${nb}2`,
  run: { command: '$ pytest backend/tests', failed: '1 failed', separator: ', ', passed: '9 passed', time: ` in${nb}0.41s` },
  caption: 'Mission M2 starts with this ticket. Alex’s notes are on it.',
} as const

export const missions = {
  title: 'The missions',
  caption: 'Full-stack track, about 2.5 hours in total',
  columns: { mission: 'Mission', ticket: 'Ticket', type: 'Type', what: 'What you do', time: 'Time' },
  noTicket: 'No ticket',
  rows: [
    {
      id: 'M1',
      ticket: 'SHELF-131',
      type: 'Feature',
      title: 'Let people save listings',
      text: 'Add a save endpoint to the API and the button in the app that calls it.',
      time: `About 45${nb}min`,
    },
    {
      id: 'M2',
      ticket: 'SHELF-142',
      type: 'Bug, handed over by Alex',
      title: `Search page${nb}2 is weird`,
      text: 'Alex started on this before moving to the payments team. Write a test that fails because of the bug, then fix it.',
      time: `About 60${nb}min`,
    },
    {
      id: 'M3',
      type: 'Design review',
      title: 'Search is slow',
      text: 'Propose a way to make search faster. Rosa will ask follow-up questions about what you wrote.',
      time: `About 45${nb}min`,
      opens: `Opens after${nb}M2`,
    },
  ],
  total: { label: 'In total', time: `About 2.5${nb}hours` },
} as const

export const promotion = {
  title: 'How promotion works',
  lead: 'You start as a New Grad. The rule for becoming a Software Engineer is written down, and it’s the same for everyone.',
  rule: `Pass M1 to M3 with an average of at least 3.5 out${nb}of${nb}5 and no rubric item below${nb}2.`,
  notes: [
    `A mission passes with an average of at least 3.0 out${nb}of${nb}5, and in M1 and M2 every hidden test must pass.`,
    'In M1 and M2, hidden tests check whether your code works, and Rosa scores the other rubric items. A fixed rule in CourseQuest’s code then decides pass or fail, and promotion.',
    `Every quote in a review has to appear word for word in what you handed in or in its test${nb}results.`,
    'If you do not pass, you get the full review, and Rosa may point to parts of your course materials to revisit. You can resubmit, and your best attempt is the one that counts.',
    'If you think a review got something wrong, flag it. Your instructor sees every flagged review and can change the score.',
  ],
} as const

// The promotion screen for the sample student. M2 is the 25 / 6 from the review above. M1 and M3
// have five rubric items scored 1 to 5, so their averages are multiples of 0.2 (the mock-up's 4.3
// and 3.9 cannot happen). The average is 4.2 whether it is taken over the three missions or over
// all 16 rubric items.
export const performanceReview = {
  name: 'Performance review',
  label: 'Example',
  // Not bound with a no-break space: at 150% text size and more, "Software Engineer" is wider
  // than a phone's sheet, which cut it off. .sheet-title balances the lines instead.
  title: 'Promoted to Software Engineer',
  rule: {
    caption: 'The rule, applied',
    columns: ['Rule', 'Result'],
    met: 'Met',
    rows: [
      { label: 'Pass M1, M2 and M3' },
      { label: `Average at least 3.5 out${nb}of${nb}5`, evidence: 'Average 4.2, from M1 4.4, M2 4.2 and M3 4.0' },
      { label: 'No rubric item below 2' },
    ],
  },
  skills: {
    caption: 'Skill evidence',
    columns: ['Skill', 'Level'],
    evidenceLabel: 'Evidence, in the student’s own words: ',
    rows: [
      { label: `REST API${nb}design`, level: 3, evidence: { quote: studentWords.conflict, source: 'M1 pull request' } },
      { label: 'Testing', level: 3, evidence: { quote: studentWords.tests, source: 'M2 pull request' } },
    ],
    more: '4 more skills',
  },
  note: 'Use these on your resume or in interviews. Each line is something you did and said.',
  caption: 'The promotion screen for a student who passed all three missions.',
} as const

export const instructors = {
  title: 'For instructors',
  lead: 'Create a course and you get a join code to share with your students. Then upload your syllabus and lecture notes, and check the skills CourseQuest suggests.',
  points: [
    {
      title: 'Your materials set the skills',
      text: `CourseQuest suggests the skills your materials teach and the rubric items that score each one, and shows where it found them. You can edit the list. When a student is stuck, the mentor, ${ai('Maya')}, points them back to the same materials.`,
    },
    {
      title: 'Every score shows its evidence',
      text: `Each rubric score comes with its evidence: a quote from the student’s work or the hidden-test results. A low score also says what was${nb}missing.`,
    },
    {
      title: 'You can change any score',
      text: 'Change any score with a written reason. The student sees your reason, and the promotion rule runs again with the new score. Every change is logged.',
    },
    {
      title: 'Some reviews wait for you',
      text: `If the AI cannot produce a valid review, the attempt is marked “Needs${nb}human review” and is not scored until you look at it. Flagged reviews come to you${nb}too.`,
    },
  ],
  note: 'Use test accounts with made-up names, and do not upload student work or personal data. CourseQuest does not need real student records.',
} as const

// One logged score change from the instructor review mock-up (docs/mockups/html/08). Jordan's
// own words are left out on purpose: they would give away an M3 answer.
export const scoreChange = {
  name: 'Score change',
  label: 'Example',
  student: { term: 'Student', value: 'Jordan Lee' },
  mission: { term: 'Mission', value: 'M3, design review' },
  flag: { term: 'Flagged', value: 'By the student' },
  item: { term: 'Rubric item', value: 'Trade-offs and failure cases' },
  // Said in words, with no strike: a struck 1 reads as a 4 in Schibsted Grotesk.
  score: { term: 'Score', fromLabel: 'AI score', from: '1', toLabel: ', changed to', to: '3', unit: `out${nb}of${nb}5` },
  reason: {
    term: 'Reason',
    text: `In M3 the whole conversation is the submission, so the answer in follow${nbh}up${nb}2 counts. That meets this item at level 3.`,
    source: 'Shown to the student',
  },
  note: 'Logged with who changed it, when, the old score, the new score and the reason. The promotion rule ran again with the new score.',
  caption: 'One entry from the instructor review screen.',
} as const

export const footer = {
  about: [
    'CourseQuest is a CS 639 final project, built by two students.',
    'Lumen Labs and its ShelfShare team are made up. Everyone you can talk to in CourseQuest is an AI character.',
  ],
  legend: 'A highlight always marks a student’s own words.',
} as const

export const serverStatus = {
  title: 'Server status',
  checking: 'Checking…',
  connected: 'Connected',
  down: 'Not responding',
  downHelp: 'The CourseQuest server is not responding. Try again in a minute.',
  reason: 'Reason:',
  tryAgain: 'Try again',
  checkAgain: 'Check again',
} as const
