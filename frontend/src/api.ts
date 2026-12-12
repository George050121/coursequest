export type Health = { ok: true } | { ok: false; reason: string }

// A DOMException is not always an Error instance (for example in jsdom), so check the name.
const isTimeout = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'TimeoutError'

/**
 * Asks the backend whether it is up (GET /api/health).
 * It never throws: a slow, failing or missing backend becomes `{ ok: false }`,
 * so the page can show a useful message instead of crashing.
 */
export async function checkHealth(timeoutMs = 5000): Promise<Health> {
  try {
    const response = await fetch('/api/health', { signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) {
      return { ok: false, reason: `HTTP ${response.status}` }
    }
    return { ok: true }
  } catch (error) {
    // AbortSignal.timeout rejects with a DOMException named "TimeoutError".
    return { ok: false, reason: isTimeout(error) ? 'timed out' : 'no response' }
  }
}

// ---------- The API: types as the backend sends them (backend/app/schemas.py) ----------

export type Role = 'student' | 'instructor'
export type Level = 'new_grad' | 'software_engineer'

export type User = {
  id: number
  email: string
  display_name: string
  role: Role
}

export type Course = {
  id: number
  title: string
  instructor_name: string
  created_at: string
  // Only the course's instructor gets the join code, and only a student gets a level.
  join_code: string | null
  level: Level | null
}

/**
 * A request that did not succeed. `status` is the HTTP status, or 0 when no answer came (the
 * server is down or too slow). `detail` is the backend's own message, or '' when the answer had
 * none, such as nginx's 429 page. Screens choose their own words from the status.
 */
export class ApiError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(detail || `HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

// FastAPI sends { detail: "message" }, or for a body it rejects (422) { detail: [{ msg }, ...] }.
function detailOf(data: unknown): string {
  if (typeof data !== 'object' || data === null || !('detail' in data)) return ''
  const { detail } = data
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((item: unknown) => (typeof item === 'object' && item !== null && 'msg' in item ? String(item.msg) : ''))
      .filter(Boolean)
      .join(' ')
  }
  return ''
}

function parseJson(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * Calls the CourseQuest API at `/api${path}` and returns the JSON answer.
 * The session is an HttpOnly cookie on /api, which the browser sends because the request is
 * same-origin (written out below so a later change cannot drop it). Throws ApiError.
 */
export async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  timeoutMs = 15000,
): Promise<T> {
  // A FormData body (a file upload) goes as it is: the browser sets its multipart Content-Type.
  const form = body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers:
        body === undefined || form
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new ApiError(0, isTimeout(error) ? 'timed out' : 'no response')
  }
  const data = parseJson(await response.text().catch(() => ''))
  if (!response.ok) throw new ApiError(response.status, detailOf(data))
  return data as T
}

export type SignUpBody = {
  email: string
  display_name: string
  password: string
  role: Role
  invite_code?: string
}

export const getMe = () => apiRequest<User>('GET', '/auth/me')
export const signUp = (body: SignUpBody) => apiRequest<User>('POST', '/auth/signup', body)
export const signIn = (body: { email: string; password: string }) => apiRequest<User>('POST', '/auth/login', body)
export const signOut = () => apiRequest<null>('POST', '/auth/logout')
export const listCourses = () => apiRequest<Course[]>('GET', '/courses')
export const joinCourse = (joinCode: string) => apiRequest<Course>('POST', '/courses/join', { join_code: joinCode })
export const createCourse = (title: string) => apiRequest<Course>('POST', '/courses', { title })
export const getCourse = (courseId: number) => apiRequest<Course>('GET', `/courses/${courseId}`)

// ---------- The student's dashboard (docs/spec.md, "The dashboard response") ----------

/** A mission's status on the dashboard: the latest attempt's, or passed once any attempt passed. */
export type DashboardMissionStatus = 'not_started' | AttemptStatus

export type DashboardMission = {
  key: MissionKey
  title: string
  expected_minutes: number
  status: DashboardMissionStatus
  /** The mean item score of the mission's best attempt, after overrides; null before a review. */
  best_score: number | null
  /** True until the mission it starts from has passed (M3 waits for M2). */
  locked: boolean
  /** The attempt best_score comes from, whose review the dashboard links to; null before a review. */
  review_attempt_id?: number | null
}

/** A skill the instructor confirmed. `level` is the rounded mean of its rubric items' scores, 1 to
 * 5, or null while none is scored. */
export type DashboardSkill = { name: string; rubric_skill: string | null; level: number | null }

export type PromotionProgress = {
  passed_missions: number
  total_missions: number
  average_score: number | null
  average_required: number
  rubric_items_scored: number
  rubric_items_total: number
  lowest_item_score: number | null
  item_score_floor: number
  eligible: boolean
}

export type Dashboard = {
  missions: DashboardMission[]
  skills: DashboardSkill[]
  current_level: Level
  promotion_progress: PromotionProgress
}

export const getDashboard = (courseId: number) => apiRequest<Dashboard>('GET', `/courses/${courseId}/dashboard`)

// ---------- The performance review (screen 6) ----------

/** One rubric score that counts toward a skill: from the best attempt at a mission, after any
 * instructor change. `quote` is the student's own words, checked word for word, or null. */
export type PromotionEvidence = { mission_key: MissionKey; item: string; score: number; quote: string | null; comment: string }

export type PromotionSkill = DashboardSkill & { evidence: PromotionEvidence[] }

export type Promotion = PromotionProgress & {
  current_level: Level
  /** The level the rule gives, once it is met; null before. */
  next_level: Level | null
  skills: PromotionSkill[]
}

export const getPromotion = (courseId: number) => apiRequest<Promotion>('GET', `/courses/${courseId}/promotion`)

// ---------- The instructor's review (screen 8) ----------

/** One attempt in the instructor's list, newest first. `flagged` means an open flag. */
export type InstructorAttempt = {
  id: number
  student_name: string
  student_email: string
  mission_key: MissionKey
  status: AttemptStatus
  submitted_at: string | null
  review_average: number | null
  needs_human_review: boolean
  flagged: boolean
}

export const listCourseAttempts = (courseId: number) =>
  apiRequest<InstructorAttempt[]>('GET', `/courses/${courseId}/attempts`)

export const resolveFlag = (flagId: number) =>
  apiRequest<ReviewFlag>('PATCH', `/flags/${flagId}`, { status: 'resolved' })

/** Changes one score with a reason the student sees. Pass or fail and promotion run again. */
export const overrideScore = (reviewId: number, body: { item: string; score: number; reason: string }) =>
  apiRequest<Review>('POST', `/reviews/${reviewId}/overrides`, body).then(fillReview)

/** Scores a `needs_human_review` attempt by hand: every rubric item once. */
export const scoreByHand = (attemptId: number, items: { key: string; score: number; comment: string }[]) =>
  apiRequest<Review>('POST', `/attempts/${attemptId}/instructor-review`, { items }).then(fillReview)

// ---------- Course setup (screen 7): materials and skills ----------

/** An uploaded course file, split into passages ("chunks") and embedded for the mentor. */
export type Material = {
  id: number
  filename: string
  content_type: string
  characters: number
  chunks: number
  uploaded_at: string
}

export type SkillStatus = 'suggested' | 'confirmed' | 'rejected'

/** The passage a suggested skill was found in. */
export type SkillSource = { chunk_id: number; material_id: number; filename: string; locator: string | null; excerpt: string }

export type Skill = {
  id: number
  name: string
  description: string
  status: SkillStatus
  /** The rubric skill tag that scores it (from the missions' rubrics), or null. */
  rubric_skill: string | null
  /** Null for a skill the instructor added by hand. */
  source: SkillSource | null
}

export type SuggestResult = { skills: Skill[]; dropped: number; chunks_read: number }

export const listMaterials = (courseId: number) => apiRequest<Material[]>('GET', `/courses/${courseId}/materials`)

// Reading, splitting and embedding a file can take up to 90 s on the backend, under nginx's 120 s.
export function uploadMaterial(courseId: number, file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiRequest<Material>('POST', `/courses/${courseId}/materials`, form, 115_000)
}

export const listSkills = (courseId: number) => apiRequest<Skill[]>('GET', `/courses/${courseId}/skills`)

/** Replaces the unchecked suggestions with new ones; confirmed and rejected skills stay. */
export const suggestSkills = (courseId: number) =>
  apiRequest<SuggestResult>('POST', `/courses/${courseId}/skills/suggest`, undefined, 115_000)

export const addSkill = (courseId: number, body: { name: string; rubric_skill: string | null }) =>
  apiRequest<Skill>('POST', `/courses/${courseId}/skills`, body)

/** Only the fields sent change; `rubric_skill: null` removes the tag. */
export const updateSkill = (
  courseId: number,
  skillId: number,
  body: Partial<Pick<Skill, 'name' | 'description' | 'status' | 'rubric_skill'>>,
) => apiRequest<Skill>('PATCH', `/courses/${courseId}/skills/${skillId}`, body)

// ---------- Missions and attempts (docs/spec.md, "Attempt request and response shapes") ----------

export type MissionKey = 'M1' | 'M2' | 'M3'

export type RubricItem = {
  key: string
  label: string
  source: 'hidden_tests' | 'review'
  skill: string | null
}

export type Mission = {
  key: MissionKey
  ticket: string
  title: string
  kind: 'feature' | 'bug' | 'design_review'
  expected_minutes: number
  rubric: RubricItem[]
}

export type AttemptStatus = 'in_progress' | 'submitted' | 'passed' | 'changes_requested' | 'needs_human_review'

export type AttemptFile = { path: string; editable: boolean; changed: boolean }

export type TestOutcome = 'passed' | 'failed' | 'error' | 'skipped'

/** One run of the tests in the test runner. A hidden run has no output. */
export type TestRun = {
  status: 'passed' | 'failed' | 'error' | 'timeout'
  duration_ms: number
  ran_at: string
  tests: { name: string; outcome: TestOutcome }[]
  output: string | null
}

/** One rubric item of a review. `score` is after any instructor override; `evidence` is the
 * student's own words, checked word for word by the server, or null (the hidden-tests item, or a
 * score of 1 with nothing to quote). */
export type ReviewItem = {
  key: string
  score: number
  evidence: string | null
  comment: string
  override: { old_score: number; reason: string; created_at: string } | null
}

/** A part of the course materials to read again, from the review. */
export type Revisit = { chunk_id: number; why: string; filename: string; locator: string | null; excerpt: string }

/** The student's latest flag on a review. The instructor resolves it by its `id`. */
export type ReviewFlag = { id: number; reason: string; status: 'open' | 'resolved'; created_at: string }

/** Rosa's review of one submitted attempt (or the instructor's, when `model` is "instructor"). */
export type Review = {
  id: number
  model: string
  average: number
  passed: boolean
  created_at: string
  items: ReviewItem[]
  revisit: Revisit[]
  flag: ReviewFlag | null
}

export type Attempt = {
  id: number
  course_id: number
  mission_key: MissionKey
  status: AttemptStatus
  brief: string
  files: AttemptFile[]
  test_results: { visible: TestRun | null; hidden: TestRun | null; starting_code: TestRun | null }
  pr_title: string | null
  pr_description: string | null
  reviews: Review[] // newest first
  created_at: string
  submitted_at: string | null
  /** The M3 design review so far: the student's messages and Rosa's questions. Empty for M1 and
   * M2. Optional, as in older answers; `fillAttempt` sets it. */
  conversation?: DesignTurn[]
  /** How many more follow-up questions Rosa can ask (M3); null for a mission without them. */
  follow_ups_left?: number | null
}

export type DesignTurn = { role: 'student' | 'rosa'; content: string }

/** Rosa's answer to a design-review message: her next question, or done once every follow-up is asked. */
export type DesignReply = { question: string | null; done: boolean; follow_ups_left: number }

export type FileContent = AttemptFile & { content: string }

export type ChatAgent = 'maya' | 'dev'
export type ChatTurn = { role: 'student' | 'agent'; content: string }
export type ChatSource = { chunk_id: number; filename: string; locator: string | null; excerpt: string }
/** replaced: the guard replaced the model's answer with the standard hint. */
export type ChatReply = { reply: string; sources: ChatSource[]; replaced?: boolean }

/** Fills in the review fields a backend may leave out (`model`, `override`, `revisit`, `flag`),
 * so the screens never read undefined. An empty quote counts as no quote. */
function fillReview(review: Review): Review {
  return {
    ...review,
    model: review.model ?? '',
    items: (review.items ?? []).map((item) => ({
      ...item,
      evidence: item.evidence || null,
      comment: item.comment ?? '',
      override: item.override ?? null,
    })),
    revisit: review.revisit ?? [],
    flag: review.flag ?? null,
  }
}

const fillAttempt = (attempt: Attempt): Attempt => ({
  ...attempt,
  reviews: (attempt.reviews ?? []).map(fillReview),
  conversation: attempt.conversation ?? [],
  follow_ups_left: attempt.follow_ups_left ?? null,
})

export const listMissions = () => apiRequest<Mission[]>('GET', '/missions')

/** My attempt in progress at this mission, or a new one (it keeps the files of my last one). */
export const startAttempt = (courseId: number, key: string) =>
  apiRequest<Attempt>('POST', `/courses/${courseId}/missions/${encodeURIComponent(key)}/attempts`).then(fillAttempt)

export const readFile = (attemptId: number, path: string) =>
  apiRequest<FileContent>('GET', `/attempts/${attemptId}/files?path=${encodeURIComponent(path)}`)

export const saveFile = (attemptId: number, path: string, content: string) =>
  apiRequest<FileContent>('PUT', `/attempts/${attemptId}/files`, { path, content })

// The backend waits up to 30 s for a free runner slot, then up to 45 s for the run, all under
// nginx's 120 s.
export const runTests = (attemptId: number) =>
  apiRequest<TestRun>('POST', `/attempts/${attemptId}/run-tests`, undefined, 110_000)

// One message can take several model calls; the backend answers within nginx's 120 s.
export const sendChat = (attemptId: number, body: { agent: ChatAgent; message: string; history: ChatTurn[] }) =>
  apiRequest<ChatReply>('POST', `/attempts/${attemptId}/chat`, body, 110_000)

export const getAttempt = (attemptId: number) => apiRequest<Attempt>('GET', `/attempts/${attemptId}`).then(fillAttempt)

// Submit runs the hidden tests and the student's tests on the starting code, then Rosa's review:
// it can take most of nginx's 120 s.
export const submitAttempt = (attemptId: number, body: { pr_title: string; pr_description: string }) =>
  apiRequest<Attempt>('POST', `/attempts/${attemptId}/submit`, body, 115_000).then(fillAttempt)

// One design-review turn waits for Rosa's next question (one model call, up to about a minute).
export const sendDesignMessage = (attemptId: number, message: string) =>
  apiRequest<DesignReply>('POST', `/attempts/${attemptId}/design-review`, { message }, 90_000)

// Finishing sends the whole conversation to Rosa for the review: most of nginx's 120 s.
export const finishDesignReview = (attemptId: number) =>
  apiRequest<Attempt>('POST', `/attempts/${attemptId}/design-review/finish`, undefined, 115_000).then(fillAttempt)

export const flagReview = (reviewId: number, reason: string) =>
  apiRequest<ReviewFlag>('POST', `/reviews/${reviewId}/flags`, { reason })
