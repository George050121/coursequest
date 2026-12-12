import { describe, expect, it, vi } from 'vitest'
import { ApiError, apiRequest, checkHealth, joinCourse } from './api'

describe('checkHealth', () => {
  it('is ok when /api/health answers 200', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    vi.stubGlobal('fetch', fetchMock)

    await expect(checkHealth()).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.objectContaining({ signal: expect.anything() }))
  })

  it('reports the status code when the backend answers with an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502 }))

    await expect(checkHealth()).resolves.toEqual({ ok: false, reason: 'HTTP 502' })
  })

  it('does not throw when the backend cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(checkHealth()).resolves.toEqual({ ok: false, reason: 'no response' })
  })

  it('says it timed out when the backend is too slow', async () => {
    const timeout = new DOMException('The operation timed out.', 'TimeoutError')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeout))

    await expect(checkHealth()).resolves.toEqual({ ok: false, reason: 'timed out' })
  })
})

const reply = (status: number, text: string) => ({ ok: status >= 200 && status < 300, status, text: async () => text })

describe('apiRequest', () => {
  it('sends JSON on the same origin, so the session cookie goes with it, and returns the answer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, '{"id":7,"title":"Sample"}'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(joinCourse('FSW7Q4KX')).resolves.toEqual({ id: 7, title: 'Sample' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/courses/join')
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{"join_code":"FSW7Q4KX"}',
    })
  })

  it('returns null for an empty answer, such as 204 No Content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(204, '')))

    await expect(apiRequest('POST', '/auth/logout')).resolves.toBeNull()
  })

  it('throws the status and the server message when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(404, '{"detail":"No course has this join code."}')))

    const error = await apiRequest('POST', '/courses/join', {}).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 404, detail: 'No course has this join code.' })
  })

  it('joins the messages of a body FastAPI rejected (422)', async () => {
    const body = JSON.stringify({ detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address' }] })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(422, body)))

    await expect(apiRequest('POST', '/auth/login', {})).rejects.toMatchObject({
      status: 422,
      detail: 'value is not a valid email address',
    })
  })

  it('keeps the status of an answer that is not JSON, such as the nginx 429 page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(429, '<html>429 Too Many Requests</html>')))

    await expect(apiRequest('POST', '/auth/login', {})).rejects.toMatchObject({ status: 429, detail: '' })
  })

  it('uses status 0 when no answer comes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(apiRequest('GET', '/auth/me')).rejects.toMatchObject({ status: 0, detail: 'no response' })

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError')))
    await expect(apiRequest('GET', '/auth/me')).rejects.toMatchObject({ status: 0, detail: 'timed out' })
  })
})
