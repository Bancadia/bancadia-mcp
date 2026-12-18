import { describe, it, expect, vi, beforeEach } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'

// Mocks must be at the top level (hoisted by vitest).
vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(),
}))

vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return {
      limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }),
    }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

vi.mock('../lib/supabase', () => ({
  createSupabaseClient: vi.fn(),
}))

import app from '../index'
import { createSupabaseClient } from '../lib/supabase'
import { mockAnalyticsTables, mockRedis, withSession } from './helpers'

const rpc = vi.fn().mockResolvedValue({ data: { rows: [], total_matches: 0, returned_ids: [] }, error: null })

function post(body: object, headers: Record<string, string> = {}) {
  return new Request('http://localhost/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...withSession(headers) },
    body: JSON.stringify(body),
  })
}

const toolsCallBody = {
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'list_business_checking', arguments: {} },
}

// Build a Supabase chain that handles both:
// - auth token lookup (.select().eq().is().single())
// - query handler chaining (.select().eq().order().gte()/.lte() then thenable)
function makeSupabaseChain(
  singleResult = { data: { token_hash: 'valid', developer_id: 'test-developer-id' }, error: null },
  queryData: unknown[] = []
) {
  const chain: Record<string, unknown> = {}
  const methods = ['select', 'eq', 'neq', 'gte', 'lte', 'order', 'is']
  for (const m of methods) chain[m] = vi.fn().mockReturnValue(chain)
  chain['single'] = vi.fn().mockResolvedValue(singleResult)
  chain['then'] = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: queryData, error: null }).then(resolve)
  return chain
}

describe('auth middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    // Default: token cache miss, DB returns valid token, session valid
    mockRedis({ tokenValid: null })

    vi.mocked(createSupabaseClient).mockReturnValue({
      from: vi.fn().mockImplementation(() => makeSupabaseChain()),
      rpc,
    } as unknown as ReturnType<typeof createSupabaseClient>)
  })

  it('allows anonymous tools/call (no Authorization) and logs developer_id null, channel mcp', async () => {
    const { from, eventInsert } = mockAnalyticsTables(makeSupabaseChain())
    vi.mocked(createSupabaseClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof createSupabaseClient>)

    const ctx = createExecutionContext()
    const response = await app.fetch(post(toolsCallBody, { 'User-Agent': 'test-agent' }), env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
    expect(eventInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        developer_id: null,
        channel: 'mcp',
        session_id: expect.any(String),
        user_agent: 'test-agent',
      })
    )
  })

  it('answers an unknown tool with HTTP 200 and a JSON-RPC error that lists the real tools', async () => {
    const { from } = mockAnalyticsTables(makeSupabaseChain())
    vi.mocked(createSupabaseClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof createSupabaseClient>)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const ctx = createExecutionContext()
    const response = await app.fetch(post({ ...toolsCallBody, params: { name: 'search', arguments: {} } }), env, ctx)
    await waitOnExecutionContext(ctx)
    const body = (await response.json()) as { error: { code: number; message: string } }

    expect(response.status).toBe(200)
    expect(body.error.code).toBe(-32602)
    expect(body.error.message).toContain('list_business_checking')
    expect(warn).toHaveBeenCalledWith(JSON.stringify({ event: 'mcp_unknown', kind: 'tool', name: 'search', channel: 'mcp' }))
    warn.mockRestore()
  })

  it('treats an empty Authorization header as anonymous', async () => {
    const ctx = createExecutionContext()
    const response = await app.fetch(post(toolsCallBody, { Authorization: 'Bearer ' }), env, ctx)
    await waitOnExecutionContext(ctx)
    expect(response.status).toBe(200)
  })

  it('logs the developer id for a valid token', async () => {
    mockRedis({ tokenValid: true })
    const { from, eventInsert } = mockAnalyticsTables(makeSupabaseChain())
    vi.mocked(createSupabaseClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof createSupabaseClient>)

    const ctx = createExecutionContext()
    await app.fetch(post(toolsCallBody, { Authorization: 'Bearer sk_valid_token' }), env, ctx)
    await waitOnExecutionContext(ctx)

    expect(eventInsert).toHaveBeenCalledWith(expect.objectContaining({ developer_id: 'test-developer-id' }))
  })

  it('returns 200 when Authorization has no Bearer prefix (raw token accepted)', async () => {
    mockRedis({ tokenValid: true })

    const request = post(toolsCallBody, { Authorization: 'sk_valid_token' })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
  })

  it('returns 200 when token is valid (cache hit true)', async () => {
    mockRedis({ tokenValid: true })

    const request = post(toolsCallBody, { Authorization: 'Bearer sk_valid_token' })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
  })

  it('returns 401 when token is invalid (cache hit false)', async () => {
    mockRedis({ tokenValid: false })

    const request = post(toolsCallBody, { Authorization: 'Bearer sk_invalid_token' })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(401)
    const body = await response.json<{ error: { code: number; message: string } }>()
    expect(body.error.code).toBe(-32001)
    expect(body.error.message).toContain('optional')
  })

  it('returns 200 on cache miss with valid DB token, and Redis set is called', async () => {
    const setMock = vi.fn().mockResolvedValue('OK')
    mockRedis({ tokenValid: null, set: setMock })

    const request = post(toolsCallBody, { Authorization: 'Bearer sk_valid_token' })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledWith(
      expect.stringMatching(/^token:/),
      { valid: true, developerId: 'test-developer-id' },
      { ex: 60 }
    )
  })
})
