import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const limit = vi.hoisted(() => vi.fn())
vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})
vi.mock('../lib/supabase', () => ({ createSupabaseClient: vi.fn() }))

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import app from '../index'
import { mockRedis } from './helpers'
import { setupDb, listPayload, type Json } from './v2-unit-helpers'

const SESSION = '22222222-2222-4222-8222-222222222222'
const allow = (success = true) => limit.mockResolvedValue({ success, limit: 100, remaining: 0, reset: Date.now() + 60000 })

let db: ReturnType<typeof setupDb>
beforeEach(() => {
  vi.clearAllMocks()
  allow()
  db = setupDb({ list_business_checking: { data: listPayload() } })
  mockRedis()
})

type Init = { method?: string; headers?: Record<string, string>; body?: unknown; cf?: Record<string, unknown> }
async function send(path: string, { method = 'POST', headers = {}, body, cf }: Init = {}) {
  const ctx = createExecutionContext()
  const res = await app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      cf,
    }),
    env,
    ctx
  )
  const text = await res.text()
  await waitOnExecutionContext(ctx)
  return { res, text }
}
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params })
const withSession = { 'Mcp-Session-Id': SESSION }
const rows = () => db.requestInsert.mock.calls.map((c) => c[0] as Json)
const only = () => {
  expect(rows()).toHaveLength(1)
  return rows()[0]!
}

describe('request_events', () => {
  it('initialize: client, issued session, user agent and Cloudflare network facts', async () => {
    const { res } = await send('/', {
      headers: { 'User-Agent': 'claude-code/2.0' },
      body: rpc('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'claude-code', version: '2.0.1' } }),
      cf: { asn: 4200000001, asOrganization: 'Example Net', country: 'US', verifiedBotCategory: 'AI Crawler' },
    })
    expect(only()).toEqual({
      request_id: null, channel: 'mcp', http_method: 'POST', path: '/', status: 200, rpc_method: 'initialize',
      rpc_error_code: null, tool_name: null, session_id: res.headers.get('Mcp-Session-Id'), client_name: 'claude-code',
      client_version: '2.0.1', protocol_version: '2025-03-26', user_agent: 'claude-code/2.0', auth: null,
      asn: 4200000001, as_org: 'Example Net', country: 'US', verified_bot_category: 'AI Crawler',
    })
  })

  it('tools/list and a notification carry the sent session', async () => {
    await send('/', { headers: withSession, body: rpc('tools/list') })
    await send('/', { headers: withSession, body: { jsonrpc: '2.0', method: 'notifications/initialized' } })
    expect(rows().map((r) => [r.rpc_method, r.status, r.session_id])).toEqual([
      ['tools/list', 200, SESSION],
      ['notifications/initialized', 202, SESSION],
    ])
  })

  it.each([
    ['/', 'mcp'],
    ['/chatgpt/mcp', 'chatgpt'],
    ['/claude/mcp', 'claude'],
    ['/muse/mcp', 'muse'],
  ])('tools/call on %s shares request_id with query_events and keeps no arguments, IP or token', async (path, channel) => {
    const name = 'list_business_checking'
    await send(path, {
      headers: { ...withSession, 'CF-Connecting-IP': '203.0.113.7', Authorization: 'Bearer sk_secret_token' },
      body: rpc('tools/call', { name, arguments: { entity_type: 'llc_secret_arg' } }),
    })
    await send(path, { headers: { ...withSession, 'CF-Connecting-IP': '203.0.113.7' }, body: rpc('tools/call', { name, arguments: {} }) })
    const [rejected, ok] = rows()
    expect(ok).toMatchObject({ channel, path, status: 200, tool_name: name, session_id: SESSION })
    expect(db.eventInsert.mock.calls.map((c) => c[0].request_id)).toEqual([rejected!.request_id, ok!.request_id])
    expect(ok!.request_id).toBeTruthy()
    expect(ok!.auth).toBe(channel === 'mcp' ? 'anonymous' : null)
    expect(JSON.stringify(rows())).not.toMatch(/203\.0\.113\.7|sk_secret|llc_secret_arg|[0-9a-f]{64}/)
  })

  it('REST success joins on X-Request-Id and drops the query string', async () => {
    const { res } = await send('/v1/business-checking-listings?limit=2', { method: 'GET', headers: { 'CF-Connecting-IP': '203.0.113.7' } })
    expect(only()).toMatchObject({
      channel: 'rest', http_method: 'GET', path: '/v1/business-checking-listings', status: 200, rpc_method: null,
      auth: 'anonymous', request_id: res.headers.get('X-Request-Id'),
    })
    expect(db.eventInsert).toHaveBeenCalledWith(expect.objectContaining({ request_id: rows()[0]!.request_id }))
    expect(JSON.stringify(rows())).not.toMatch(/limit=|203\.0\.113/)
  })

  it.each([
    ['unknown endpoint', '/v1/nope?token=sk_oops', 'GET', 404],
    ['POST to REST', '/v1/business-checking-listings', 'POST', 404],
    ['bad parameter', '/v1/business-checking-listings?nope=1', 'GET', 400],
    ['HEAD', '/v1/openapi.json', 'HEAD', 200],
  ])('REST %s', async (_n, path, method, status) => {
    await send(path, { method })
    expect(only()).toMatchObject({ channel: 'rest', status, http_method: method })
    expect(JSON.stringify(rows())).not.toContain('sk_oops')
  })

  it('401 invalid token, on MCP and REST', async () => {
    mockRedis({ tokenValid: false })
    const headers = { ...withSession, Authorization: 'Bearer bad' }
    await send('/', { headers, body: rpc('tools/call', { name: 'list_business_checking' }) })
    await send('/v1/business-checking-listings', { method: 'GET', headers })
    expect(rows().map((r) => [r.status, r.auth, r.rpc_error_code, r.request_id])).toEqual([
      [401, 'invalid', -32001, null],
      [401, 'invalid', null, null],
    ])
  })

  it('429 on MCP, ChatGPT and REST', async () => {
    allow(false)
    for (const path of ['/', '/chatgpt/mcp']) await send(path, { headers: withSession, body: rpc('tools/call', { name: 'list_business_checking' }) })
    await send('/v1/business-checking-listings', { method: 'GET' })
    expect(rows().map((r) => [r.channel, r.status, r.rpc_error_code])).toEqual([
      ['mcp', 429, -32029],
      ['chatgpt', 429, -32029],
      ['rest', 429, null],
    ])
  })

  it('refusals before dispatch: missing session, unknown tool and method, bad origin, malformed JSON', async () => {
    await send('/', { body: rpc('tools/list') })
    await send('/', { headers: withSession, body: rpc('tools/call', { name: 'search' }) })
    await send('/claude/mcp', { body: rpc('prompts/list') })
    await send('/', { headers: { Origin: 'https://evil.example' }, body: rpc('tools/list') })
    await send('/', { body: '{nope' })
    await send('/chatgpt/mcp', { body: '{nope' })
    expect(rows().map((r) => [r.status, r.rpc_method, r.rpc_error_code, r.tool_name])).toEqual([
      [400, 'tools/list', -32600, null],
      [200, 'tools/call', -32602, 'search'],
      [200, 'prompts/list', -32601, null],
      [403, null, null, null], // refused unread
      [500, null, null, null], // POST / has never answered bad JSON with a parse error
      [400, null, -32700, null],
    ])
  })

  it('an SSE response is logged without being consumed', async () => {
    const { res, text } = await send('/', { headers: { ...withSession, Accept: 'text/event-stream' }, body: rpc('nope') })
    expect(res.headers.get('Content-Type')).toContain('text/event-stream')
    expect(text).toContain('Method not found')
    expect(only()).toMatchObject({ status: 200, rpc_error_code: -32601 })
  })

  it('hostile and non-object input still makes a row', async () => {
    const info = (clientInfo: unknown) => send('/', { body: rpc('initialize', { clientInfo, protocolVersion: { a: 1 } }) })
    await info({ name: `a\u0000b\ud800${'x'.repeat(500)}`, version: 7 })
    await info(['x'])
    await info('x')
    await send('/chatgpt/mcp', { body: [rpc('tools/list')] })
    await send('/claude/mcp', { body: '"just a string"' })
    await send('/', { headers: { 'Mcp-Session-Id': 'not-a-uuid', 'User-Agent': 'u'.repeat(900) }, body: rpc('ping') })
    const r = rows()
    expect(r).toHaveLength(6)
    expect(r[0]!.client_name).toBe(`ab${'x'.repeat(197)}`)
    expect(r.slice(0, 3).map((x) => [x.client_version, x.protocol_version])).toEqual([[null, null], [null, null], [null, null]])
    expect(r[1]!.client_name).toBeNull()
    expect(r[5]).toMatchObject({ session_id: null, user_agent: 'u'.repeat(512) })
  })

  it.each([
    ['admin listings', '/v1/listings', 'GET', {}],
    ['admin reviews', '/v1/reviews/counts', 'GET', {}],
    ['REST preflight', '/v1/business-checking-listings', 'OPTIONS', {}],
    ['MCP GET', '/', 'GET', {}],
    ['MCP DELETE', '/', 'DELETE', {}],
    ['ChatGPT GET', '/chatgpt/mcp', 'GET', {}],
    ['health', '/health', 'GET', {}],
    ['server card', '/server-card', 'GET', {}],
    ['internal UA on REST', '/v1/business-checking-listings', 'GET', { 'User-Agent': 'bancadia-internal/ci' }],
    ['internal UA on MCP', '/', 'POST', { 'User-Agent': 'bancadia-internal/ci' }],
  ])('no row for %s', async (_n, path, method, headers) => {
    await send(path, { method, headers: headers as Record<string, string>, body: method === 'POST' ? rpc('initialize') : undefined })
    expect(rows()).toEqual([])
  })

  it('a failing insert leaves the response as it was', async () => {
    db.requestInsert.mockRejectedValue(new Error('relation "request_events" does not exist'))
    const { res, text } = await send('/', { headers: withSession, body: rpc('tools/list') })
    expect(res.status).toBe(200)
    expect(JSON.parse(text).result.tools).toHaveLength(4)
    expect(db.requestInsert).toHaveBeenCalledTimes(1)
  })

  describe('cap', () => {
    afterEach(() => vi.useRealTimers())

    it('drops rows past 300 a minute and starts again the next minute', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 })
      for (let i = 0; i < 305; i++) await send('/v1/nope', { method: 'GET' })
      expect(rows()).toHaveLength(300)
      vi.setSystemTime(Date.now() + 60_000)
      await send('/v1/nope', { method: 'GET' })
      expect(rows()).toHaveLength(301)
    })
  })

  const request = (path: string, init: RequestInit) => {
    const ctx = createExecutionContext()
    const res = app.fetch(new Request(`http://localhost${path}`, init), env, ctx)
    const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('response delayed')), 1000))
    return { ctx, res: Promise.race([res, late]) }
  }

  it.each(['/', '/chatgpt/mcp', '/claude/mcp', '/muse/mcp'])('403 on %s does not wait for a body that never ends', async (path) => {
    const body = new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{')) })
    const { res, ctx } = request(path, { method: 'POST', headers: { Origin: 'https://evil.example' }, body, duplex: 'half' } as RequestInit)
    expect((await res).status).toBe(403)
    await waitOnExecutionContext(ctx)
    expect(only()).toMatchObject({ status: 403, rpc_method: null })
  })

  it('a REST body is never parsed', async () => {
    await send('/v1/business-checking-listings', { body: rpc('initialize', { clientInfo: { name: 'x' } }) })
    expect(only()).toMatchObject({ rpc_method: null, client_name: null })
  })

  it('a never-resolving insert does not delay the response', async () => {
    db.requestInsert.mockReturnValue(new Promise(() => {}))
    expect((await request('/v1/nope', { method: 'GET' }).res).status).toBe(404)
  })

  it('redacts Bancadia tokens pasted into free text, before truncating', async () => {
    const token = 'sk_bancadia_Ab3-_x9'
    const admin = 'SK_ADMIN_zzz'
    await send(`/v1/${'p'.repeat(185)}/${token}`, { method: 'GET', headers: { 'User-Agent': `curl ${admin}` } })
    await send('/', { body: rpc('initialize', { clientInfo: { name: `n ${token}` } }) })
    await send('/', { headers: withSession, body: rpc('tools/call', { name: token }) })
    await send('/', { headers: withSession, body: rpc(admin) })
    expect(JSON.stringify(rows())).not.toMatch(/sk_|zzz|Ab3/i)
    expect(rows()[0]!.user_agent).toBe('curl [redacted]')
    expect(rows()[1]!.client_name).toBe('n [redacted]')
  })

  it.each([';', '&', '%3F', '%3f'])('cuts the stored path at %s', async (sep) => {
    await send(`/v1/nope${sep}token=abc`, { method: 'GET' })
    expect(only().path).toBe('/v1/nope')
  })

  it('a long path with %00 is cleaned and capped', async () => {
    await send(`/v1/%00${'a'.repeat(500)}`, { method: 'GET' })
    expect(only().path).toBe(`/v1/${'a'.repeat(196)}`)
  })

  it('/v1x is not logged', async () => {
    await send('/v1x', { method: 'GET' })
    expect(rows()).toEqual([])
  })

  it('on initialize the issued session id wins over the one sent', async () => {
    const { res } = await send('/', { headers: withSession, body: rpc('initialize') })
    expect(res.headers.get('Mcp-Session-Id')).not.toBe(SESSION)
    expect(only().session_id).toBe(res.headers.get('Mcp-Session-Id'))
  })

  it('tool_name is recorded only for tools/call', async () => {
    await send('/', { headers: withSession, body: rpc('tools/list', { name: 'list_business_checking' }) })
    expect(only().tool_name).toBeNull()
  })

  it('no request_id when the call throws before writing a query_events row', async () => {
    const { res } = await send('/', { headers: withSession, body: rpc('tools/call', { name: 'list_business_checking', arguments: null }) })
    expect(res.status).toBe(500)
    expect(db.eventInsert).not.toHaveBeenCalled()
    expect(only().request_id).toBeNull()
  })

  it('a failed insert warns once per cap window, with code and message only', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7_200_000 }) // past the cap test's window
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.requestInsert.mockResolvedValue({ error: { code: '42P01', message: 'no table', details: 'row contents' } })
    await send('/v1/nope', { method: 'GET' })
    await send('/v1/nope', { method: 'GET' })
    expect(warn.mock.calls).toEqual([['request_events insert failed', '42P01', 'no table']])
    vi.setSystemTime(Date.now() + 60_000)
    db.requestInsert.mockRejectedValue(new Error('offline'))
    await send('/v1/nope', { method: 'GET' })
    expect(warn).toHaveBeenLastCalledWith('request_events insert failed', undefined, 'offline')
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
    vi.useRealTimers()
  })
})
