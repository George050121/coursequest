# CourseQuest frontend

React + TypeScript, built with Vite.

```bash
npm ci               # install exactly what package-lock.json lists
npm run dev          # dev server on http://localhost:5173, forwards /api to a backend on :8000
npm test             # unit tests (Vitest + Testing Library); the backend is mocked
npm run lint         # ESLint, then the design check
npm run check:design # only the design check: contrast and the house rules
npm run typecheck    # TypeScript, no output files
npm run build        # production build into dist/
```

In Docker, `nginx/Dockerfile` (at the repository root) builds this app and serves it with nginx,
which also forwards `/api/` to the backend.

## Screens

`src/App.tsx` lists the paths; React Router 7 maps them to screens (version 8 needs Node 22, and
the Dockerfile and `.gitlab-ci.yml` use Node 20). The home page (`/`, `src/home/`) is public and never asks who
is signed in. Every other path is inside `AppLayout` (`src/app/`), which asks the server once who
is signed in (`GET /api/auth/me`, through `AuthProvider` and `useMe()` in `src/auth/`). Sign-in and
sign-up draw their own page with `SplitPage` (the form, and an excerpt of the product beside it);
the other screens sit in `AppShell`, under the header with the user's name and Sign out.
Beside the student forms is a demo video of one mission (`src/demo/`). To record it again after a
change, run `npm run dev` and then `python3 scripts/record-demo.py` (it needs Playwright, Chrome and
ffmpeg); docs/design.md says how it works.

| Path | Screen | Who |
|---|---|---|
| `/signin`, `/signup` | Sign in; create an account (an instructor also needs the invite code) | Anyone |
| `/join` | Join a course with its code; `/join?code=...` fills the code in | Students |
| `/courses` | The courses you take or teach; a course title opens its dashboard (students) or its setup (instructors), and an instructor's course also links to its students' attempts | Signed in |
| `/courses/new` | Create a course; its setup opens next | Instructors |
| `/courses/:id/setup` | Course setup (screen 7): the join code, the materials (upload, passages), the suggested skills with their cited passage (confirm, reject, rename, map to a rubric skill) and skills added by hand | Instructors |
| `/courses/:id` | The office dashboard (screen 2): the missions with time, status and best score, the next step, the promotion rule against the student's scores, their skills and the AI team | Students |
| `/courses/:id/promotion` | The performance review (screen 6): the promotion rule checked against the student's best attempts, and each confirmed skill with its level and the student's own words as evidence | Students |
| `/courses/:id/attempts` | The instructor's review (screen 8): the course's attempts, newest first, filtered to what waits for the instructor (flagged, needs human review) or all | Instructors |
| `/courses/:id/attempts/:attemptId` | One attempt for the instructor: the scores with their evidence, the pull request or design-review conversation, the student's flag (resolve it), and changing a score with a reason or scoring a needs-human-review attempt by hand | Instructors |
| `/courses/:id/missions/:key` | The mission workspace (screen 3): ticket, files, editor, tests, Maya and Dev, the rubric, and the pull-request form | Students |
| `/attempts/:id` | The code review of a pull request (screen 4): scores with quoted evidence, hidden tests, what to revisit, resubmit, continue or flag | Students |

The workspace (`src/workspace/`) starts the mission or returns the attempt in progress, so a
reload comes back to the same work. In M3 its tab beside the ticket is the design review with Rosa
(screen 5, `DesignReview.tsx`) instead of the pull-request form; the conversation comes back
with the attempt. Edits save by themselves a second after typing stops, on
Ctrl or Cmd and S, and before the tests run. The editor is CodeMirror 6; its syntax colours are
the `--syntax-*` tokens, through CodeMirror's `tok-*` classes in `workspace.css`. Chat history is
kept in the tab's session storage, because the server keeps none.

`RequireAuth` sends a signed-out user to `/signin?next=<path>`, and sign-in goes back there.
Every API call goes through `apiRequest` in `src/api.ts`, which sends the session cookie and
throws `ApiError` with the HTTP status; each screen chooses its own words for each status
(`src/auth/messages.ts`). Tests replace the backend with `src/testing/fakeServer.ts`.

## Design

[docs/design.md](../docs/design.md) describes the design: the direction, type, colour, the logo,
the building blocks and the rules for new screens. Colours, type sizes, space, radii and motion are
tokens in `src/styles/tokens.css`; shared styles are in `src/styles/` and shared components in
`src/components/`.

The design check, `npm run check:design` (`scripts/check-design.mjs`), checks the contrast of the
colour tokens in light, dark and Increase Contrast, that the theme colours in `index.html` and
`public/manifest.json` are the page colour, and the house rules a script can check (docs/design.md
lists them). It also runs in `npm run lint`, after ESLint, which lints the scripts too, so the
`frontend-lint` job in `.gitlab-ci.yml` fails on a design problem.
