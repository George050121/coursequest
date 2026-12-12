import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import {
  addSkill,
  ApiError,
  getCourse,
  listMaterials,
  listMissions,
  listSkills,
  suggestSkills,
  updateSkill,
  uploadMaterial,
  type Course,
  type Material,
  type Mission,
  type Skill,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { busyText, modelDidNotAnswer } from '../modelFailure'
import { problemText, statusOf } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Status, { type StatusKind } from '../components/Status'
import './setup.css'

// Screen 7, course setup: the join code to share, the course materials (uploaded, split into
// passages and embedded for the mentor), and the skills CourseQuest suggests from them, each
// with the passage it cites. The instructor checks every suggestion: confirms, rejects or
// renames it, and says which rubric skill scores it. Students see only confirmed skills.

const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_FILES = 10
const ALLOWED_FILE = /\.(pdf|md|markdown|txt)$/i
const BUSY = 'The AI is busy right now. Try again in a minute.'
const UPLOAD_BUSY = 'The AI is busy right now. Upload the file again in a minute.'

type Loaded =
  | { status: 'loading' }
  | { status: 'done'; course: Course; materials: Material[]; skills: Skill[]; tags: Tag[] }
  | { status: 'error'; error: unknown }

/** A rubric skill tag, and the missions whose rubric scores it. */
type Tag = { name: string; missions: string[] }

function rubricTags(missions: Mission[]): Tag[] {
  const tags = new Map<string, string[]>()
  for (const mission of missions) {
    for (const item of mission.rubric) {
      if (!item.skill) continue
      const keys = tags.get(item.skill) ?? []
      if (!keys.includes(mission.key)) keys.push(mission.key)
      tags.set(item.skill, keys)
    }
  }
  return [...tags].map(([name, keys]) => ({ name, missions: keys }))
}

const backendDetail = (error: unknown) => (error instanceof ApiError ? error.detail : '')

export default function SetupPage() {
  const { courseId = '' } = useParams()
  const id = /^\d+$/.test(courseId) ? Number(courseId) : null
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  usePageTitle(loaded.status === 'done' ? `Set up ${loaded.course.title}` : 'Set up your course')

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    Promise.all([getCourse(id), listMaterials(id), listSkills(id), listMissions()]).then(
      ([course, materials, skills, missions]) =>
        !cancelled && setLoaded({ status: 'done', course, materials, skills, tags: rubricTags(missions) }),
      (error: unknown) => !cancelled && setLoaded({ status: 'error', error }),
    )
    return () => {
      cancelled = true
    }
  }, [id, tries])

  if (id === null || loaded.status === 'error') {
    const status = loaded.status === 'error' ? statusOf(loaded.error) : 404
    const notFound = status === 404 || status === 403
    return (
      <div className="wrap app-page">
        <div className="page-block page-problem">
          {notFound ? (
            <FormAlert title="This course is not yours to set up">
              The link may be wrong, or another instructor teaches this course. Open it from your courses.
            </FormAlert>
          ) : (
            <FormAlert title="Could not load the course">
              {problemText(loaded.status === 'error' ? loaded.error : null)}
            </FormAlert>
          )}
          <p className="form-actions">
            {!notFound && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setLoaded({ status: 'loading' })
                  setTries((n) => n + 1)
                }}
              >
                Try again
              </button>
            )}
            <Link className="text-link" to="/courses">
              Back to your courses
            </Link>
          </p>
        </div>
      </div>
    )
  }
  if (loaded.status === 'loading') {
    return (
      <div className="wrap app-page" role="status">
        <Status kind="checking">Loading the course…</Status>
      </div>
    )
  }
  return <Setup {...loaded} />
}

function Setup({
  course,
  materials: firstMaterials,
  skills: firstSkills,
  tags,
}: {
  course: Course
  materials: Material[]
  skills: Skill[]
  tags: Tag[]
}) {
  const location = useLocation()
  const created = (location.state as { created?: boolean } | null)?.created
  const [materials, setMaterials] = useState(firstMaterials)
  const [skills, setSkills] = useState(firstSkills)
  // One ink button: uploading the first file, then asking for skills.
  const primary = materials.length === 0 ? 'upload' : 'suggest'
  const code = course.join_code ?? ''
  const link = `${window.location.origin}/join?code=${code}`

  return (
    <div className="wrap app-page setup">
      <h1>{course.title}</h1>
      {created && (
        <p className="page-message" role="status">
          <Status kind="ok">Course created. Share the join code, then add your course materials.</Status>
        </p>
      )}
      <dl className="setup-code">
        <div>
          <dt>Join code</dt>
          <dd className="mono setup-join-code">{code}</dd>
        </div>
        <div>
          <dt>Or send this link</dt>
          <dd className="mono setup-join-link">{link}</dd>
        </div>
      </dl>
      <p className="setup-note">
        Students enter the code after they sign up. They see only this course, and you see only students who joined it.
      </p>
      <p className="setup-links">
        <Link className="text-link" to={`/courses/${course.id}/attempts`}>
          Students’ attempts
        </Link>
      </p>

      <section className="setup-section grid" aria-labelledby="materials-title">
        <div className="col-text">
          <h2 className="subhead" id="materials-title">
            Course materials
          </h2>
          <p className="lead">
            Add your syllabus and lecture notes. The mentor points students back to them, and CourseQuest suggests the
            skills they teach.
          </p>
          {materials.length >= MAX_FILES ? (
            <p className="setup-note">This course has {MAX_FILES} files, the most a course can have.</p>
          ) : (
            <UploadForm
              courseId={course.id}
              primary={primary === 'upload'}
              onUploaded={(material) => setMaterials((list) => [...list, material])}
            />
          )}
          <p className="note">
            Text in these files goes to the AI marked as course content, and only you can confirm a skill.
            Leave out student work and personal data.
          </p>
        </div>
        <div className="col-exhibit">
          {materials.length > 0 ? (
            <MaterialsTable materials={materials} />
          ) : (
            <p className="setup-empty">No files yet.</p>
          )}
        </div>
      </section>

      <section className="setup-section grid" aria-labelledby="skills-title">
        <div className="col-text">
          <h2 className="subhead" id="skills-title">
            Skills
          </h2>
          <p className="lead">
            CourseQuest suggests the skills your materials teach, each with the passage it found it in. Check each one.
            Students see only the skills you confirm, and a skill gets a level only when a rubric item scores it.
          </p>
          <SuggestSkills
            courseId={course.id}
            primary={primary === 'suggest'}
            hasMaterials={materials.length > 0}
            onSuggested={setSkills}
          />
        </div>
        <div className="col-exhibit">
          <SkillList
            courseId={course.id}
            skills={skills}
            tags={tags}
            onChange={(skill) => setSkills((list) => list.map((s) => (s.id === skill.id ? skill : s)))}
          />
          <AddSkill courseId={course.id} tags={tags} onAdded={(skill) => setSkills((list) => [...list, skill])} />
        </div>
      </section>
    </div>
  )
}

function MaterialsTable({ materials }: { materials: Material[] }) {
  return (
    <table className="data-table setup-materials">
      <caption className="visually-hidden">Uploaded course materials</caption>
      <thead>
        <tr>
          <th scope="col">File</th>
          <th scope="col" className="num">
            Passages
          </th>
          <th scope="col" className="num setup-chars">
            Characters
          </th>
          <th scope="col" className="setup-added">
            Added
          </th>
        </tr>
      </thead>
      <tbody>
        {materials.map((material) => (
          <tr key={material.id}>
            <th scope="row" className="mono">
              {material.filename}
            </th>
            <td className="num tabular">{material.chunks}</td>
            <td className="num tabular setup-chars">{material.characters.toLocaleString('en-US')}</td>
            <td className="setup-added">
              {new Date(material.uploaded_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function UploadForm({
  courseId,
  primary,
  onUploaded,
}: {
  courseId: number
  primary: boolean
  onUploaded: (material: Material) => void
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | undefined>()
  const [alert, setAlert] = useState<{ title: string; text: string } | null>(null)
  const [reading, setReading] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (reading) return
    const file = input.current?.files?.[0]
    const found = !file
      ? 'Choose a file to upload.'
      : !ALLOWED_FILE.test(file.name)
        ? 'Upload a PDF, Markdown (.md) or text (.txt) file.'
        : file.size > MAX_FILE_BYTES
          ? `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB. Files can be at most 5 MB.`
          : undefined
    setProblem(found)
    setAlert(null)
    if (found || !file) {
      input.current?.focus()
      return
    }
    setReading(file.name)
    try {
      onUploaded(await uploadMaterial(courseId, file))
      if (input.current) input.current.value = ''
    } catch (error) {
      const status = statusOf(error)
      if ([409, 413, 422].includes(status) && backendDetail(error)) {
        setProblem(backendDetail(error))
        input.current?.focus()
      } else if (modelDidNotAnswer(error)) {
        setAlert({ title: 'The file was not added', text: busyText(error, UPLOAD_BUSY) })
      } else {
        setAlert({ title: 'The file was not added', text: problemText(error) })
      }
    } finally {
      setReading(null)
    }
  }

  return (
    <form className="form setup-upload" noValidate onSubmit={submit}>
      {alert && <FormAlert title={alert.title}>{alert.text}</FormAlert>}
      <div className="field">
        <label className="field-label" htmlFor={id}>
          Add a file
        </label>
        <p className="field-hint" id={`${id}-hint`}>
          PDF, Markdown or text, up to 5 MB each, and at most {MAX_FILES} files.
        </p>
        {problem && (
          <p className="field-error" id={`${id}-error`}>
            <span className="visually-hidden">Error:</span> {problem}
          </p>
        )}
        <input
          ref={input}
          id={id}
          name="file"
          type="file"
          className="input"
          accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-hint${problem ? ` ${id}-error` : ''}`}
        />
      </div>
      <div className="form-actions">
        <button type="submit" className={primary ? 'button' : 'button button-outline'} aria-disabled={!!reading}>
          Upload
        </button>
        <p className="form-busy" role="status">
          {reading && <Status kind="checking">Reading {reading}. A long PDF can take a minute…</Status>}
        </p>
      </div>
    </form>
  )
}

function SuggestSkills({
  courseId,
  primary,
  hasMaterials,
  onSuggested,
}: {
  courseId: number
  primary: boolean
  hasMaterials: boolean
  onSuggested: (skills: Skill[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [alert, setAlert] = useState<string | null>(null)

  if (!hasMaterials) return <p className="setup-note">Add a file first. The suggestions come from your materials.</p>

  async function suggest() {
    if (busy) return
    setBusy(true)
    setAlert(null)
    setResult(null)
    try {
      const found = await suggestSkills(courseId)
      onSuggested(await listSkills(courseId))
      const dropped =
        found.dropped > 0
          ? ` ${found.dropped} more ${found.dropped === 1 ? 'was' : 'were'} left out because ${found.dropped === 1 ? 'it' : 'they'} cited a passage that was not read, or repeated a skill.`
          : ''
      setResult(
        `Found ${found.skills.length} ${found.skills.length === 1 ? 'skill' : 'skills'} in ${found.chunks_read} passages.${dropped}`,
      )
    } catch (error) {
      const status = statusOf(error)
      setAlert(
        modelDidNotAnswer(error) ? busyText(error, BUSY) : status === 409 ? backendDetail(error) : problemText(error),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="setup-suggest">
      {alert && <FormAlert title="No new suggestions">{alert}</FormAlert>}
      <p className="form-actions">
        <button type="button" className={primary ? 'button' : 'button button-outline'} aria-disabled={busy} onClick={suggest}>
          Suggest skills from the materials
        </button>
      </p>
      <p className="form-busy" role="status">
        {busy ? (
          <Status kind="checking">Reading your materials…</Status>
        ) : (
          result && <Status kind="ok">{result}</Status>
        )}
      </p>
      <p className="setup-note">New suggestions replace the ones you have not checked. Confirmed and rejected skills stay.</p>
    </div>
  )
}

const statusOfSkill: Record<Skill['status'], { kind: StatusKind; text: string }> = {
  suggested: { kind: 'waiting', text: 'Suggested, not checked yet' },
  confirmed: { kind: 'ok', text: 'Confirmed' },
  rejected: { kind: 'bad', text: 'Rejected' },
}

const order: Record<Skill['status'], number> = { suggested: 0, confirmed: 1, rejected: 2 }

function SkillList({
  courseId,
  skills,
  tags,
  onChange,
}: {
  courseId: number
  skills: Skill[]
  tags: Tag[]
  onChange: (skill: Skill) => void
}) {
  if (skills.length === 0) return <p className="setup-empty">No skills yet.</p>
  const sorted = [...skills].sort((a, b) => order[a.status] - order[b.status] || a.id - b.id)
  return (
    <ul className="setup-skills" role="list" aria-label="Skills">
      {sorted.map((skill) => (
        <SkillItem key={skill.id} courseId={courseId} skill={skill} tags={tags} onChange={onChange} />
      ))}
    </ul>
  )
}

function SkillItem({
  courseId,
  skill,
  tags,
  onChange,
}: {
  courseId: number
  skill: Skill
  tags: Tag[]
  onChange: (skill: Skill) => void
}) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(skill.name)
  const status = statusOfSkill[skill.status]

  async function change(body: Parameters<typeof updateSkill>[2]): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setProblem(null)
    try {
      onChange(await updateSkill(courseId, skill.id, body))
      return true
    } catch (error) {
      setProblem(statusOf(error) === 422 && backendDetail(error) ? backendDetail(error) : problemText(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setProblem('Enter a name for the skill.')
      return
    }
    if (await change({ name: trimmed })) setRenaming(false)
  }

  return (
    <li className="setup-skill" aria-labelledby={`${id}-name`}>
      <div className="setup-skill-head">
        <h3 className="setup-skill-name" id={`${id}-name`}>
          {skill.name}
        </h3>
        <Status kind={status.kind}>{status.text}</Status>
      </div>
      {skill.description && <p className="setup-skill-description">{skill.description}</p>}
      {skill.source ? (
        <figure className="setup-source">
          <blockquote className="voice">{skill.source.excerpt}</blockquote>
          <figcaption className="source">
            Found in <span className="mono">{skill.source.filename}</span>
            {skill.source.locator ? `, ${skill.source.locator}` : ''}
          </figcaption>
        </figure>
      ) : (
        <p className="setup-skill-description">Added by you.</p>
      )}

      {renaming ? (
        <form className="setup-rename" noValidate onSubmit={rename}>
          <label className="field-label" htmlFor={`${id}-rename`}>
            New name
          </label>
          <input
            id={`${id}-rename`}
            className="input"
            value={name}
            maxLength={200}
            onChange={(event) => setName(event.target.value)}
          />
          <p className="setup-actions">
            <button type="submit" className="button button-outline" aria-disabled={busy}>
              Save name
            </button>
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setRenaming(false)
                setName(skill.name)
                setProblem(null)
              }}
            >
              Cancel
            </button>
          </p>
        </form>
      ) : (
        <div className="setup-skill-controls">
          <div className="setup-scored">
            <label className="field-label" htmlFor={`${id}-tag`}>
              Scored by
            </label>
            <select
              id={`${id}-tag`}
              className="input"
              value={skill.rubric_skill ?? ''}
              aria-disabled={busy}
              onChange={(event) => void change({ rubric_skill: event.target.value || null })}
            >
              <TagOptions tags={tags} current={skill.rubric_skill} />
            </select>
          </div>
          <p className="setup-actions">
            {skill.status !== 'confirmed' && (
              <button
                type="button"
                className="button button-outline"
                aria-disabled={busy}
                aria-label={`Confirm ${skill.name}`}
                onClick={() => void change({ status: 'confirmed' })}
              >
                Confirm
              </button>
            )}
            {skill.status !== 'rejected' && (
              <button
                type="button"
                className="button button-outline"
                aria-disabled={busy}
                aria-label={`Reject ${skill.name}`}
                onClick={() => void change({ status: 'rejected' })}
              >
                Reject
              </button>
            )}
            <button
              type="button"
              className="button button-outline"
              aria-label={`Rename ${skill.name}`}
              onClick={() => setRenaming(true)}
            >
              Rename
            </button>
          </p>
        </div>
      )}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </li>
  )
}

function TagOptions({ tags, current }: { tags: Tag[]; current: string | null }) {
  // A tag no mission uses any more still shows, so the select never hides the current value.
  const all = current && !tags.some((tag) => tag.name === current) ? [...tags, { name: current, missions: [] }] : tags
  return (
    <>
      <option value="">No rubric item (no level)</option>
      {all.map((tag) => (
        <option key={tag.name} value={tag.name}>
          {tag.missions.length > 0 ? `${tag.name} (${tag.missions.join(', ')})` : tag.name}
        </option>
      ))}
    </>
  )
}

function AddSkill({ courseId, tags, onAdded }: { courseId: number; tags: Tag[]; onAdded: (skill: Skill) => void }) {
  const id = useId()
  const [name, setName] = useState('')
  const [tag, setTag] = useState('')
  const [problem, setProblem] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setProblem('Enter the skill’s name.')
      return
    }
    setProblem(undefined)
    setBusy(true)
    try {
      onAdded(await addSkill(courseId, { name: trimmed, rubric_skill: tag || null }))
      setName('')
      setTag('')
    } catch (error) {
      setProblem(statusOf(error) === 422 && backendDetail(error) ? backendDetail(error) : problemText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form setup-add" noValidate onSubmit={submit} aria-labelledby={`${id}-title`}>
      <h3 className="small-heading" id={`${id}-title`}>
        Add a skill by hand
      </h3>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-name`}>
          Skill name
        </label>
        {problem && (
          <p className="field-error" id={`${id}-error`}>
            <span className="visually-hidden">Error:</span> {problem}
          </p>
        )}
        <input
          id={`${id}-name`}
          className="input"
          value={name}
          maxLength={200}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-error` : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-tag`}>
          Scored by
        </label>
        <select id={`${id}-tag`} className="input" value={tag} onChange={(event) => setTag(event.target.value)}>
          <TagOptions tags={tags} current={null} />
        </select>
      </div>
      <p className="form-actions">
        <button type="submit" className="button button-outline" aria-disabled={busy}>
          Add skill
        </button>
      </p>
      <p className="note">A skill you add is confirmed at once.</p>
    </form>
  )
}
