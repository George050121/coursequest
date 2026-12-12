import { useState } from 'react'
import { ApiError, runTests, type TestOutcome, type TestRun } from '../api'
import { problemText } from '../auth/messages'
import FormAlert from '../components/FormAlert'
import Status, { type StatusKind } from '../components/Status'
import { nb } from '../home/content'

// Run tests: saves what the student typed, runs the mission's visible tests in the test runner
// (POST /api/attempts/{id}/run-tests) and shows the run. The last run comes with the attempt,
// so it is still there after a reload.

const outcomeKind: Record<TestOutcome, StatusKind> = { passed: 'ok', failed: 'bad', error: 'bad', skipped: 'later' }
const outcomeWord: Record<TestOutcome, string> = { passed: 'Passed', failed: 'Failed', error: 'Error', skipped: 'Skipped' }

const plural = (count: number, word: string) => `${count}${nb}${word}${count === 1 ? '' : 's'}`

function summary(run: TestRun): { kind: StatusKind; text: string } {
  const total = run.tests.length
  const notPassed = run.tests.filter((test) => test.outcome === 'failed' || test.outcome === 'error').length
  switch (run.status) {
    case 'passed':
      return { kind: 'ok', text: total === 1 ? 'The test passed' : `All ${plural(total, 'test')} passed` }
    case 'failed':
      return { kind: 'bad', text: `${notPassed} of ${plural(total, 'test')} did not pass` }
    case 'timeout':
      return { kind: 'bad', text: 'The tests ran out of time and were stopped' }
    case 'error':
      return { kind: 'bad', text: 'The tests could not run' }
  }
}

function when(run: TestRun): string {
  const time = new Date(run.ran_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return `Ran at ${time}, in ${(run.duration_ms / 1000).toFixed(1)}${nb}s.`
}

// "backend/tests/test_search.py::test_first_page" reads as the test, then its file.
function splitName(name: string): { test: string; file: string } {
  const [file, ...rest] = name.split('::')
  return rest.length ? { test: rest.join(' '), file } : { test: name, file: '' }
}

type Props = {
  attemptId: number
  initial: TestRun | null
  /** Saves every change first; false if something could not be saved. */
  beforeRun: () => Promise<boolean>
  canRun: boolean
}

export default function TestsPanel({ attemptId, initial, beforeRun, canRun }: Props) {
  const [run, setRun] = useState<TestRun | null>(initial)
  const [running, setRunning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function start() {
    if (running) return
    setRunning(true)
    setProblem(null)
    try {
      if (!(await beforeRun())) {
        setProblem('Some changes could not be saved, so the tests did not run. See the message above the editor.')
        return
      }
      setRun(await runTests(attemptId))
    } catch (error) {
      // 409 (a run is already going) and 503 (runner busy or down) come with the backend's own
      // words, which say what to do.
      const own = error instanceof ApiError && [409, 503].includes(error.status) ? error.detail : ''
      setProblem(own || problemText(error))
    } finally {
      setRunning(false)
    }
  }

  const result = run && summary(run)
  return (
    <section className="ws-tests" aria-labelledby="tests-title">
      <div className="ws-tests-head">
        <h2 className="ws-heading" id="tests-title">
          Tests
        </h2>
        {canRun && (
          <button type="button" className="button button-outline" aria-disabled={running} onClick={start}>
            Run tests
          </button>
        )}
      </div>
      <div className="ws-tests-body">
        {!canRun && <p className="ws-note">This mission has no tests to run.</p>}
        <p role="status" className="ws-tests-status">
          {running ? (
            <Status kind="checking">Running the tests…</Status>
          ) : result ? (
            <>
              <Status kind={result.kind}>{result.text}</Status> <span className="ws-when">{when(run!)}</span>
            </>
          ) : (
            canRun && <span className="ws-note">The tests run in a separate container with no network.</span>
          )}
        </p>
        {problem && <FormAlert title="The tests did not run">{problem}</FormAlert>}
        {run && !running && (
          <>
            {run.tests.length > 0 && (
              <ul role="list" className="test-list">
                {run.tests.map((test, index) => {
                  const { test: name, file } = splitName(test.name)
                  return (
                    <li key={`${test.name}-${index}`}>
                      <Status kind={outcomeKind[test.outcome]}>{outcomeWord[test.outcome]}</Status>
                      <span className="test-name mono">{name}</span>
                      {file && <span className="test-file mono">{file}</span>}
                    </li>
                  )
                })}
              </ul>
            )}
            {run.output && (
              <details className="test-output" open={run.status !== 'passed'}>
                <summary>Output</summary>
                <pre className="terminal">
                  <code>{run.output}</code>
                </pre>
              </details>
            )}
          </>
        )}
      </div>
    </section>
  )
}
