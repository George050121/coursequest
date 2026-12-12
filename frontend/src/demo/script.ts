import { ai, heroReview, performanceReview, ticket } from '../home/content'

// The student demo beside the sign-in, sign-up and join forms: one mission from joining the
// course to promotion, with sample data. Storyboard.tsx draws it frame by frame from this script,
// scripts/record-demo.py records it to public/demo/, and DemoVideo plays it with these chapters.
// One script, so the chapters always match the video. Change a time here, then record again.
//
// The demo was recorded before the screens after joining were built: it shows them as the mock-ups
// and the home page describe them, so it is labelled as a demo with sample data. Like the home page, it
// shows the M2 symptom and Alex's handoff, never the cause or the fix (App.test.tsx checks the
// words).

const nb = ' '

export type Chapter = { id: string; title: string; text: string; start: number; end: number }

export const demo = {
  label: 'Demo with sample data',
  length: `47 seconds, no${nb}sound`,
  // What a screen reader hears for the video, before the chapters.
  description: 'A demo of one mission, from joining a course to promotion. The steps are listed under it.',
  files: {
    light: { video: '/demo/student-light.mp4', poster: '/demo/student-light.jpg' },
    dark: { video: '/demo/student-dark.mp4', poster: '/demo/student-dark.jpg' },
  },
  width: 640,
  height: 480,
  chapters: [
    { id: 'join', title: 'Join your course', text: 'Enter the join code from your instructor.', start: 0, end: 6 },
    { id: 'ticket', title: 'Read the ticket', text: 'Tickets are short and a little vague, like at work.', start: 6, end: 13 },
    {
      id: 'mentor',
      title: 'Ask your mentor',
      text: `${ai('Maya')} answers with questions and pointers, not the fix.`,
      start: 13,
      end: 20,
    },
    { id: 'tests', title: 'Run the tests', text: 'Your new test fails before the fix, as it should.', start: 20, end: 26 },
    {
      id: 'pull-request',
      title: 'Open a pull request',
      text: 'Say what you changed and how you checked it.',
      start: 26,
      end: 33,
    },
    {
      id: 'review',
      title: 'Read the review',
      text: `${ai('Rosa')} scores each rubric item and quotes your own words.`,
      start: 33,
      end: 41,
    },
    {
      id: 'promotion',
      title: 'Get promoted',
      text: 'Pass all three missions to become a Software Engineer.',
      start: 41,
      end: 47,
    },
  ] satisfies Chapter[],
} as const

// What each scene shows. Everything here is sample data, and most of it is the home page's.
export const scenes = {
  join: {
    label: 'Join code',
    code: 'FSW7Q4KX',
    button: 'Join course',
    joined: 'You joined Full-Stack Web Development (sample).',
  },
  ticket,
  mentor: {
    with: ticket.chatLabel,
    question: ticket.chat[0].line,
    answer: ticket.chat[1].line,
    typing: `Maya${nb}(AI) is typing…`,
    placeholder: 'Message',
    send: 'Send',
  },
  tests: {
    label: ticket.runLabel,
    run: ticket.run,
    running: 'Running 10 tests…',
    result: 'One test fails: the one you just wrote.',
  },
  pullRequest: {
    bar: 'New pull request',
    project: 'ShelfShare',
    titleLabel: 'Title',
    title: `SHELF-142 Search page${nb}2 is weird`,
    descriptionLabel: 'What you changed and how you checked it',
    description: 'I added two tests that failed before the fix and pass now. Then I fixed the search.',
    button: `Request review from ${ai('Rosa')}`,
    sent: `Waiting for ${ai('Rosa')}`,
  },
  review: heroReview,
  promotion: { ...performanceReview, student: 'Jordan Lee' },
} as const
