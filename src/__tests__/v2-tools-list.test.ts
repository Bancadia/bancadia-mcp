import { describe, it, expect, vi, beforeEach } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'

vi.mock('../lib/supabase', () => ({ createSupabaseClient: vi.fn() })) // no real request_events insert
vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))

import app from '../index'
import { mockRedis, withSession } from './helpers'
import v2Manifest from '../../docs/v2-tool-manifest.json'
import { FX_FEE_DEFINITION } from '../lib/tools-v2'

const V2_NAMES = ['list_business_checking', 'search_facts', 'fees_by_type', 'get_listing']

async function rpc(body: object, opts: { headers?: Record<string, string>; url?: string; env?: Record<string, string> } = {}) {
  const ctx = createExecutionContext()
  const res = await app.fetch(
    new Request(opts.url ?? 'http://localhost/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      body: JSON.stringify(body),
    }),
    { ...env, ...(opts.env ?? {}) },
    ctx
  )
  await waitOnExecutionContext(ctx)
  return res
}
const toolsList = (sessionProfile?: string) => {
  mockRedis({ sessionProfile })
  return rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { headers: withSession() })
}
const initialize = (opts: Parameters<typeof rpc>[1] = {}) =>
  rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, opts)

beforeEach(() => vi.clearAllMocks())

// Proves: the v2 manifest is the checked-in docs/v2-tool-manifest.json, and fits the
// token budget (real tokens ~= chars / 2.16; measured 3,197 real tokens before the limits and rates work; the ceiling is the estimate + ~10%).
describe('v2 tools/list', () => {
  it('a session lists exactly the four v2 tools, deep-equal to docs/v2-tool-manifest.json', async () => {
    const res = await toolsList()
    const body = await res.json<{ result: { tools: Array<{ name: string }> } }>()
    expect(body.result.tools.map((t) => t.name)).toEqual(V2_NAMES)
    expect(body.result).toEqual(v2Manifest)
  })

  it('the fee-bearing tools carry the foreign_transaction definition', () => {
    for (const name of ['fees_by_type', 'get_listing'])
      expect(v2Manifest.tools.find((t) => t.name === name)!.description).toContain(FX_FEE_DEFINITION)
  })

  it('schema budget: JSON.stringify(tools) <= 5,300 tokens (chars / 2.16)', async () => {
    const body = await (await toolsList()).json<{ result: { tools: unknown[] } }>()
    expect(Math.ceil(JSON.stringify(body.result.tools).length / 2.16)).toBeLessThanOrEqual(5300)
  })

  it('v2 list schema uses rank_industries/rank_profiles (RANK ONLY) and no target_* names', async () => {
    const body = await (await toolsList()).json<{ result: { tools: Array<{ name: string; inputSchema: { properties: Record<string, { description?: string }> } }> } }>()
    const props = body.result.tools[0]!.inputSchema.properties
    expect(props.rank_industries?.description).toMatch(/^RANK ONLY, never excludes/)
    expect(props.rank_profiles?.description).toMatch(/^RANK ONLY, never excludes/)
    expect(props.target_industries).toBeUndefined()
    expect(props.target_business_profiles).toBeUndefined()
  })

  it('keeps the apy_min unit hint (decimal) and never mentions affiliates', async () => {
    const result = (await (await toolsList()).json<any>()).result
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(V2_NAMES)
    const text = JSON.stringify(result)
    expect(text).toMatch(/decimal/)
    expect(text).not.toMatch(/affiliate|tracker/i)
  })

  // bancadia-db migration 124: every rate is a row in `rates`; expected_balance_usd qualifies them with apy_min.
  it('describes expected_balance_usd, the rates field and section, and what is_up_to means', async () => {
    const tools = (await (await toolsList()).json<any>()).result.tools
    const [list, , , get] = tools
    expect(list.inputSchema.properties.expected_balance_usd.type).toBe('number')
    expect(list.inputSchema.properties.expected_balance_usd.description).toBe('The balance the customer expects to keep in this account, in USD (e.g. 50000). Rates that need a higher minimum balance are not counted and not returned.')
    expect(list.inputSchema.properties.balance_usd).toBeUndefined() // old name: accepted, not advertised
    expect(list.inputSchema.properties.fields.description).toMatch(/\blimits\b/)
    expect(list.description).toMatch(/rates_not_matched[^.]*[.;]/)
    expect(list.description).toMatch(/apy_max_earned_in/)
    expect(list.description).not.toMatch(/not filtered/i)
    expect(list.inputSchema.properties.fields.description).toMatch(/\brates\b/)
    expect(list.description).toContain("is_up_to = apy is a ceiling, the customer may earn less; quote as 'up to'. Absent = published rate.")
    expect(list.description).toMatch(/apy_min and apy sorts count it at its ceiling/)
    expect(get.inputSchema.properties.sections.description).toBe('summary, tiers, rates, fees, features, promotions, limits (per plan). Default summary, tiers, rates')
  })
})

// Proves: the legacy profile is retired. Whatever selects it (stored on an old session, the header, ?profile=) gets
// the v2 tools, and the server stores no profile on new sessions.
describe('retired legacy profile', () => {
  const names = async (res: Response) => (await res.json<{ result: { tools: Array<{ name: string }> } }>()).result.tools.map((t) => t.name)

  it('an old session that stored profile=legacy lists the v2 tools', async () => {
    expect(await names(await toolsList('legacy'))).toEqual(V2_NAMES)
  })

  it('initialize with X-Bancadia-Profile: legacy or ?profile=legacy succeeds and stores no profile', async () => {
    const r1 = mockRedis()
    expect((await initialize({ headers: { 'X-Bancadia-Profile': 'legacy' } })).status).toBe(200)
    const r2 = mockRedis()
    expect((await initialize({ url: 'http://localhost/?profile=legacy' })).status).toBe(200)
    for (const r of [r1, r2]) expect(r.set.mock.calls[0]![1]).not.toHaveProperty('profile')
  })

  it('the initialize response carries no profile', async () => {
    mockRedis()
    const body = await (await initialize({ headers: { 'X-Bancadia-Profile': 'legacy' } })).json<{ result: Record<string, unknown> }>()
    expect(Object.keys(body.result).sort()).toEqual(['capabilities', 'protocolVersion', 'serverInfo'])
  })

  it('/.well-known/mcp lists the v2 tools', async () => {
    const res = await app.fetch(new Request('http://localhost/.well-known/mcp'), env, createExecutionContext())
    expect((await res.json<{ tools: Array<{ name: string }> }>()).tools.map((t) => t.name)).toEqual(V2_NAMES)
  })
})
