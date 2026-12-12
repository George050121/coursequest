import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/ and https://vitest.dev/config/
export default defineConfig(({ mode }) => {
  // `npm run dev` forwards /api to the backend that docker compose publishes on this machine,
  // on BACKEND_PORT from the repository's .env (8000 when unset). Only BACKEND_* variables are
  // read, so no secret in .env reaches this config. In Docker, nginx does this forwarding instead.
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  const { BACKEND_PORT = '8000' } = loadEnv(mode, repoRoot, 'BACKEND_')
  return {
    plugins: [react()],
    server: {
      // 127.0.0.1, not localhost: Node can resolve localhost to ::1, and compose publishes the
      // backend on 127.0.0.1 only.
      proxy: { '/api': `http://127.0.0.1:${BACKEND_PORT}` },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/setupTests.ts'],
      // The shared CI runners can be several times slower than a laptop: the first test of a
      // file that opens the workspace transforms CodeMirror, and the demo's tests play through
      // its steps. 5 s per test was not enough there (see also setupTests.ts).
      testTimeout: 60_000,
      // A CI container reports the host's cores (12 or more) but may get only one or two, so
      // Vitest started a worker per core and they starved each other. GitLab sets CI=true.
      maxWorkers: process.env.CI ? 2 : undefined,
    },
  }
})
