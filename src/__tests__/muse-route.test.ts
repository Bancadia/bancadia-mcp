import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
const limit = vi.hoisted(() => vi.fn())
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
import { setupDb, listPayload, listingPayload, type Json } from './v2-unit-helpers'
import { mockRedis } from './helpers'
import { TOOL_LIST } from '../chatgpt/tools'
import { WIDGET_URI } from '../chatgpt/widget'

beforeEach(() => {
  vi.clearAllMocks()
  limit.mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 })
})

const SESSION = '22222222-2222-4222-8222-222222222222'

async function rpc(method: string, params: Json = {}, headers: Record<string, string> = {}) {
  const ctx = createExecutionContext()
  const res = await app.fetch(
    new Request('http://localhost/muse/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    env,
    ctx
  )
  await waitOnExecutionContext(ctx)
  return { res, body: (await res.json()) as Json }
}

describe('muse MCP surface', () => {
  it('initialize issues a session and advertises no resources', async () => {
    mockRedis({})
    const { res, body } = await rpc('initialize', { protocolVersion: '2025-06-18' })
    expect(res.headers.get('Mcp-Session-Id')).toMatch(/^[0-9a-f-]{36}$/)
    expect(body.result.capabilities).toEqual({ tools: {} })
  })

  it('serves no widget', async () => {
    mockRedis({})
    expect((await rpc('resources/list')).body.result).toEqual({ resources: [] })
    expect((await rpc('resources/read', { uri: WIDGET_URI })).body.error.code).toBe(-32002)
  })

  it('tools/list: same tools and schemas, no _meta, no wording that assumes cards or bans the application link', async () => {
    mockRedis({})
    const tools = (await rpc('tools/list')).body.result.tools as Json[]
    expect(tools.map((t) => t.name)).toEqual(TOOL_LIST.map((t) => t.name))
    for (const [i, t] of tools.entries()) {
      expect(t).not.toHaveProperty('_meta')
      expect(t.inputSchema).toEqual(TOOL_LIST[i]!.inputSchema)
      expect(t.annotations).toEqual(TOOL_LIST[i]!.annotations)
      expect(t.description).not.toMatch(/\bthe cards\b|card widget|Learn More|never write any link|never write or repeat/)
      expect(t.description).toContain('application_url')
    }
  })

  it('list call: rows and src=muse links are in the text, the model is told to show them, channel=muse', async () => {
    mockRedis({})
    const db = setupDb({ list_business_checking: { data: listPayload() } })
    const { body } = await rpc('tools/call', { name: 'list_business_checking', arguments: {} }, { 'Mcp-Session-Id': SESSION })
    const text = body.result.content[0].text as string
    const json = JSON.parse(text.slice(text.indexOf('\n') + 1))
    expect(json).toEqual(body.result.structuredContent)
    expect(json.rows).toHaveLength(2)
    expect(json.rows[0].application_url).toMatch(/[?&]src=muse&/)
    expect(text.split('\n')[0]).not.toMatch(/card|Do not list/i)
    expect(db.eventInsert.mock.calls[0]![0]).toMatchObject({ channel: 'muse', session_id: SESSION })
    expect(limit).toHaveBeenCalledWith('muse:ip:unknown')
  })

  it('without a session the call still succeeds and logs session_id NULL', async () => {
    mockRedis({ sessionValid: false })
    const db = setupDb({ list_business_checking: { data: listPayload() } })
    const { res } = await rpc('tools/call', { name: 'list_business_checking', arguments: {} })
    expect(res.status).toBe(200)
    expect(db.eventInsert.mock.calls[0]![0]).toMatchObject({ channel: 'muse', session_id: null })
  })

  it('data tool call: data and its src=muse link are in the text block', async () => {
    mockRedis({})
    setupDb({ get_listing_sections: { data: listingPayload() } })
    const { body } = await rpc('tools/call', { name: 'get_listing', arguments: { slugs: ['a-bank'] } })
    expect(JSON.parse(body.result.content[0].text.split('\n').slice(1).join('\n'))).toEqual(body.result.structuredContent)
    expect(body.result.content[0].text).toMatch(/"application_url":"[^"]*[?&]src=muse&/)
  })
})
