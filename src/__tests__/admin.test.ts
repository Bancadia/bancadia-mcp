import { describe, it, expect, vi, beforeEach } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))

const limitMock = vi.hoisted(() => vi.fn())
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: limitMock }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

vi.mock('../lib/supabase', () => ({ createSupabaseClient: vi.fn() }))

import app from '../index'
import { createSupabaseClient } from '../lib/supabase'

const LISTING = '11111111-1111-4111-8111-111111111111'
const ROW = '22222222-2222-4222-8222-222222222222'
const FEATURE = '33333333-3333-4333-8333-333333333333'
const ADMIN_USER = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'admin@example.com' }
// A decodable (unsigned) JWT: auth.getUser is mocked, and the Worker only reads the aal claim from the payload.
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const jwt = (claims: Record<string, unknown> = { aal: 'aal2' }) => `${b64({ alg: 'ES256' })}.${b64(claims)}.sig`
const TOKEN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

type Result = { data: unknown; error: { message: string; code?: string } | null }
const done = (data: unknown = null, error: Result['error'] = null): Result => ({ data, error })

// A thenable query-builder stub: every call returns itself; awaiting or maybeSingle() yields the table's result.
function chain(result: Result) {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'update', 'is', 'insert']) c[m] = vi.fn(() => c)
  c.maybeSingle = vi.fn().mockResolvedValue(result)
  c.single = vi.fn().mockResolvedValue(result)
  c.then = (res: (v: Result) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej)
  return c
}

type Setup = {
  user?: { id: string; email: string } | null // what auth.getUser resolves to (null = invalid JWT)
  isAdmin?: boolean
  token?: Record<string, unknown> | null // admin_api_tokens row
  tables?: Record<string, Result>
  rpc?: Result
}
function setup(o: Setup = {}) {
  const { user = ADMIN_USER, isAdmin = true, token = null, tables = {}, rpc = done({}) } = o
  const getUser = vi.fn().mockResolvedValue(user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } })
  const rpcFn = vi.fn().mockResolvedValue(rpc)
  const from = vi.fn((table: string) => {
    if (table === 'admin_users') return chain(done(isAdmin ? { user_id: ADMIN_USER.id } : null))
    if (table === 'admin_api_tokens') return chain(done(token))
    return chain(tables[table] ?? done(null))
  })
  vi.mocked(createSupabaseClient).mockReturnValue({ auth: { getUser }, from, rpc: rpcFn } as never)
  return { getUser, rpc: rpcFn, from }
}

async function call(path: string, init: RequestInit & { auth?: string | null } = {}) {
  const { auth = `Bearer ${jwt()}`, headers, ...rest } = init
  const h = new Headers(headers)
  if (auth) h.set('Authorization', auth)
  h.set('CF-Connecting-IP', '1.2.3.4')
  if (rest.body) h.set('Content-Type', 'application/json')
  const ctx = createExecutionContext()
  const res = await app.fetch(new Request(`http://localhost/v1/listings${path}`, { ...rest, headers: h }), env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}
const json = (v: unknown) => JSON.stringify(v)

beforeEach(() => {
  vi.clearAllMocks()
  limitMock.mockResolvedValue({ success: true, limit: 60, remaining: 59, reset: Date.now() + 30_000 })
})

describe('authentication', () => {
  it('401 problem+json, no-store, when there is no credential (and no DB call)', async () => {
    const m = setup()
    const res = await call('', { auth: null })
    expect(res.status).toBe(401)
    expect(res.headers.get('Content-Type')).toContain('application/problem+json')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(m.getUser).not.toHaveBeenCalled()
  })

  it('401 for an invalid Supabase JWT', async () => {
    setup({ user: null })
    expect((await call('')).status).toBe(401)
  })

  it('403 for a valid Supabase user that is not an admin', async () => {
    setup({ isAdmin: false })
    expect((await call('')).status).toBe(403)
  })

  it.each([
    ['aal1', { aal: 'aal1' }],
    ['no aal claim', {}],
    ['an unknown aal value', { aal: 'aal3' }],
  ])('403 "MFA required" for an admin whose session is %s (a password alone is not enough)', async (_name, claims) => {
    const m = setup()
    const res = await call('', { auth: `Bearer ${jwt(claims)}` })
    expect(res.status).toBe(403)
    expect((await res.json()).detail).toMatch(/MFA required/)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('403 "MFA required" for a token that is not decodable as a JWT', async () => {
    setup()
    expect((await call('', { auth: 'Bearer not-a-jwt' })).status).toBe(403)
  })

  it('a non-admin never learns about MFA: same generic 403 at aal1', async () => {
    setup({ isAdmin: false })
    const res = await call('', { auth: `Bearer ${jwt({ aal: 'aal1' })}` })
    expect(res.status).toBe(403)
    expect((await res.json()).detail).not.toMatch(/MFA/)
  })

  it('200 for an admin user', async () => {
    setup({
      tables: {
        business_deposit_accounts: done([
          { id: LISTING, listing_slug: 'a-b', product_name: 'A', listing_status: 'active', last_modified: 'x', institutions: { name: 'A', display_name: null } },
        ]),
      },
    })
    const res = await call('')
    expect(res.status).toBe(200)
    const body = await res.json<{ data: Record<string, unknown>[] }>()
    expect(body.data[0]).toMatchObject({ id: LISTING, product_name: 'A', institution: { name: 'A' } })
    expect(body.data[0]).not.toHaveProperty('institutions')
  })

  it.each([
    ['revoked', { id: TOKEN_ID, name: 'v', scope: 'write', expires_at: null, revoked_at: '2026-01-01T00:00:00Z' }],
    ['expired', { id: TOKEN_ID, name: 'v', scope: 'write', expires_at: '2020-01-01T00:00:00Z', revoked_at: null }],
    ['unknown', null],
  ])('401 for a %s admin token', async (_n, token) => {
    setup({ token })
    expect((await call('', { auth: 'Bearer sk_admin_abc' })).status).toBe(401)
  })

  it('a read-scope token can GET but cannot write', async () => {
    setup({ token: { id: TOKEN_ID, name: 'v', scope: 'read', expires_at: null, revoked_at: null }, tables: { business_deposit_accounts: done([]) } })
    expect((await call('', { auth: 'Bearer sk_admin_abc' })).status).toBe(200)
    const w = await call(`/${LISTING}/pause`, { method: 'POST', auth: 'Bearer sk_admin_abc' })
    expect(w.status).toBe(403)
  })

  it('a write-scope token acts as token:<name> in the audit trail', async () => {
    const m = setup({ token: { id: TOKEN_ID, name: 'validator', scope: 'write', expires_at: null, revoked_at: null }, rpc: done({ id: ROW, description: 'd', tsv: "'x'" }) })
    const res = await call(`/${LISTING}/fees`, { method: 'POST', auth: 'Bearer sk_admin_abc', body: json({ fee_type: 'other', description: 'd' }) })
    expect(res.status).toBe(201)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_actor_id: TOKEN_ID, p_actor_label: 'token:validator', p_op: 'create', p_table: 'business_deposit_fees', p_listing_id: LISTING }))
    const body = await res.json<{ data: Record<string, unknown> }>()
    expect(body.data).toEqual({ id: ROW, description: 'd' }) // tsv never leaves the API
  })

  it('429 before authenticating when the IP bucket is exhausted', async () => {
    const m = setup()
    limitMock.mockResolvedValueOnce({ success: false, limit: 60, remaining: 0, reset: Date.now() + 12_000 })
    const res = await call('')
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(m.getUser).not.toHaveBeenCalled()
  })
})

describe('CORS', () => {
  it('answers the preflight for an allowed origin with PUT/DELETE and Authorization', async () => {
    setup()
    const origin = env.ALLOWED_ORIGINS!.split(',')[0]!.trim()
    const res = await call(`/${LISTING}/fees/${ROW}`, {
      method: 'OPTIONS', auth: null,
      headers: { Origin: origin, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('DELETE')
    expect(res.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('authorization')
  })

  it('sends no CORS grant to an unlisted origin and never a wildcard', async () => {
    setup()
    const res = await call('', { headers: { Origin: 'https://evil.example' } })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('validation', () => {
  it('400 for a non-UUID listing id, 400 for malformed JSON', async () => {
    setup()
    expect((await call('/not-a-uuid')).status).toBe(400)
    expect((await call(`/${LISTING}/fees`, { method: 'POST', body: '{nope' })).status).toBe(400)
  })

  it.each([
    ['unknown key', { fee_type: 'other', description: 'd', bogus: 1 }],
    ['listing_id in the body', { fee_type: 'other', description: 'd', listing_id: ROW }],
    ['tsv in the body', { fee_type: 'other', description: 'd', tsv: 'x' }],
    ['missing required field', { fee_type: 'other' }],
    ['wrong type', { fee_type: 'other', description: 'd', amount: 'ten' }],
    ['bad check value', { fee_type: 'other', description: 'd', free_allowance_unit: 'eur' }],
  ])('422 for %s, and nothing is written', async (_n, payload) => {
    const m = setup()
    const res = await call(`/${LISTING}/fees`, { method: 'POST', body: json(payload) })
    expect(res.status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('PUT is a partial update: an empty object is accepted, unknown keys are not', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await call(`/${LISTING}/fees/${ROW}`, { method: 'PUT', body: json({}) })).status).toBe(200)
    expect((await call(`/${LISTING}/fees/${ROW}`, { method: 'PUT', body: json({ id: ROW }) })).status).toBe(422)
    expect(m.rpc).toHaveBeenCalledTimes(1)
  })

  it('details: protected columns are rejected before the database', async () => {
    const m = setup()
    for (const account of [{ listing_status: 'draft' }, { listing_slug: 'x' }, { tracker_url: 'https://t' }, { is_affiliate_tracked: true }]) {
      expect((await call(`/${LISTING}/details`, { method: 'PUT', body: json({ account }) })).status).toBe(422)
    }
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('details: both tables go to admin_update_details, and affiliate columns are stripped from the reply', async () => {
    const m = setup({
      rpc: done({
        business_deposit_accounts: { id: LISTING, product_name: 'N', tracker_url: 'https://secret', is_affiliate_tracked: true },
        business_checking_details: { listing_id: LISTING, rtp_supported: true },
      }),
    })
    const res = await call(`/${LISTING}/details`, { method: 'PUT', body: json({ account: { product_name: 'N' }, checking: { rtp_supported: true } }) })
    expect(res.status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_update_details', expect.objectContaining({ p_accounts: { product_name: 'N' }, p_details: { rtp_supported: true } }))
    const text = await res.text()
    expect(text).not.toContain('tracker_url')
    expect(text).not.toContain('is_affiliate_tracked')
  })
})

describe('details compare-and-set (expect)', () => {
  const put = (b: unknown) => call(`/${LISTING}/details`, { method: 'PUT', body: json(b) })
  const EXPECT = { account: { product_name: 'Old' }, checking: { rtp_supported: false } }

  it('expect is keyed by table for p_expected and stays out of the payloads', async () => {
    const m = setup({ rpc: done({ business_deposit_accounts: { id: LISTING }, business_checking_details: null }) })
    expect((await put({ account: { product_name: 'N' }, checking: { rtp_supported: true }, expect: EXPECT })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_update_details', expect.objectContaining({
      p_accounts: { product_name: 'N' }, p_details: { rtp_supported: true },
      p_expected: { business_deposit_accounts: { product_name: 'Old' }, business_checking_details: { rtp_supported: false } },
    }))
  })

  it('null (unknown) reaches the RPC, in the payload and in expect', async () => {
    const m = setup({ rpc: done({ business_deposit_accounts: null, business_checking_details: { listing_id: LISTING } }) })
    const checking = { cash_deposit_available: null, rtp_supported: null }
    expect((await put({ checking, expect: { checking } })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_update_details', expect.objectContaining({
      p_details: checking, p_expected: { business_checking_details: checking },
    }))
  })

  it('mismatch is a 409 naming the column', async () => {
    setup({ rpc: done(null, { message: 'row changed: column business_deposit_accounts.product_name no longer matches the expected value', code: 'P0409' }) })
    const res = await put({ account: { product_name: 'N' }, expect: EXPECT })
    expect(res.status).toBe(409)
    expect((await res.json<{ detail: string }>()).detail).toContain('product_name')
  })

  it.each([{ expect: 'x' }, { expect: { nope: {} } }, { expect: { account: 1 } }])('bad expect %j is a 422 before the database', async (b) => {
    const m = setup()
    expect((await put({ account: { product_name: 'N' }, ...b })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('unknown field keys are still rejected, and no expect sends no p_expected', async () => {
    const m = setup({ rpc: done({}) })
    expect((await put({ account: { product_name: 'N' }, bogus: 1, expect: EXPECT })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
    expect((await put({ account: { product_name: 'N' } })).status).toBe(200)
    expect(m.rpc.mock.calls[0][1]).not.toHaveProperty('p_expected')
  })
})

describe('compare-and-set (expect)', () => {
  const put = (b: unknown) => call(`/${LISTING}/fees/${ROW}`, { method: 'PUT', body: json(b) })

  it('PUT passes expect through as p_expected and keeps it out of the payload', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await put({ amount: 2, expect: { amount: 1 } })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_payload: { amount: 2 }, p_expected: { amount: 1 } }))
  })

  it('P0409 is a 409 carrying the database message', async () => {
    setup({ rpc: done(null, { message: 'row changed: column amount no longer matches the expected value', code: 'P0409' }) })
    const res = await put({ amount: 2, expect: { amount: 1 } })
    expect(res.status).toBe(409)
    expect((await res.json<{ detail: string }>()).detail).toContain('row changed')
  })

  it('rejects an expect that is not an object, and unknown field keys next to expect', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await put({ amount: 2, expect: 5 })).status).toBe(422)
    expect((await put({ amount: 2, expect: [1] })).status).toBe(422)
    expect((await put({ id: ROW, expect: { amount: 1 } })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('never sends p_expected without expect', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    await put({ amount: 2 })
    await call(`/${LISTING}/fees/${ROW}`, { method: 'DELETE' })
    for (const [, args] of m.rpc.mock.calls) expect(args).not.toHaveProperty('p_expected')
  })

  it('DELETE reads expect from an optional JSON body', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await call(`/${LISTING}/fees/${ROW}`, { method: 'DELETE', body: json({ expect: { amount: 1 } }) })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_op: 'delete', p_expected: { amount: 1 } }))
  })
})

describe('database errors', () => {
  it.each([
    ['P0002', 404], ['P0409', 409], ['22P02', 422], ['22023', 422], ['23505', 409], ['23503', 422], ['23502', 422], ['22008', 422],
  ])('maps SQLSTATE %s to %i', async (code, status) => {
    setup({ rpc: done(null, { message: 'db says no', code }) })
    const res = await call(`/${LISTING}/fees/${ROW}`, { method: 'PUT', body: json({ amount: 1 }) })
    expect(res.status).toBe(status)
    expect((await res.json<{ detail: string }>()).detail).toBe('db says no')
  })

  it('an unexpected error becomes a fixed 500 that leaks nothing', async () => {
    setup({ rpc: done(null, { message: 'relation "secret_table" does not exist', code: '42P01' }) })
    const res = await call(`/${LISTING}/fees/${ROW}`, { method: 'DELETE' })
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })
})

describe('reads', () => {
  it('GET one row of another listing is a 404', async () => {
    setup({ tables: { business_deposit_fees: done(null) } })
    expect((await call(`/${LISTING}/fees/${ROW}`)).status).toBe(404)
  })

  it('GET /{id} for a missing listing is a 404', async () => {
    setup({ tables: { business_deposit_accounts: done(null) } })
    expect((await call(`/${LISTING}`)).status).toBe(404)
  })

  it('GET /{id} assembles every section and drops affiliate columns', async () => {
    setup({
      tables: {
        business_deposit_accounts: done({
          id: LISTING, listing_slug: 's', product_name: 'P', tracker_url: 'https://secret', is_affiliate_tracked: true,
          institutions: { name: 'I', display_name: null },
          business_checking_details: { listing_id: LISTING, rtp_supported: true },
          business_deposit_fees: [{ id: 'f2', created_at: '2' }, { id: 'f1', created_at: '1' }],
          business_deposit_account_features: [{ id: 'x', sort_order: null, created_at: '1', business_deposit_feature_integrations: [] }],
          business_deposit_plan_tiers: [], business_deposit_promotions: [], business_deposit_account_target_segments: [],
          listing_sources: [{ id: 's1', created_at: '1' }],
          business_deposit_rates: [{ id: 'r2', sort_order: 2, created_at: '1' }, { id: 'r1', sort_order: 1, created_at: '2' }],
        }),
      },
    })
    const res = await call(`/${LISTING}`)
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(text).not.toContain('tracker_url')
    expect(text).not.toContain('is_affiliate_tracked')
    const { data } = JSON.parse(text) as { data: Record<string, any> }
    expect(Object.keys(data).sort()).toEqual(['account', 'checking', 'features', 'fees', 'plan_tiers', 'promotions', 'rates', 'sources', 'target_segments'])
    expect(data.rates.map((r: { id: string }) => r.id)).toEqual(['r1', 'r2'])
    expect(data.fees.map((f: { id: string }) => f.id)).toEqual(['f1', 'f2'])
    expect(data.account.institution).toEqual({ name: 'I', display_name: null })
  })

  it('an unknown path stays inside the admin app (no public caching headers)', async () => {
    setup()
    const res = await call(`/${LISTING}/nope`)
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('sources', () => {
  const body = { source_type: 'fee_schedule', url: 'https://example.com/fees.pdf', format: 'pdf', fetch_mode: 'manual' }

  it('create, update and delete go through admin_mutate on listing_sources', async () => {
    const m = setup({ rpc: done({ id: ROW, listing_id: LISTING, ...body }) })
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json(body) })).status).toBe(201)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'create', p_table: 'listing_sources', p_payload: body }))
    expect((await call(`/${LISTING}/sources/${ROW}`, { method: 'PUT', body: json({ is_active: false }) })).status).toBe(200)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'update', p_row_id: ROW, p_payload: { is_active: false } }))
    expect((await call(`/${LISTING}/sources/${ROW}`, { method: 'DELETE' })).status).toBe(200)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'delete', p_table: 'listing_sources' }))
  })

  it('rejects an unknown fetch_mode or format, and keys the API must not accept', async () => {
    const m = setup()
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json({ ...body, fetch_mode: 'curl' }) })).status).toBe(422)
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json({ ...body, format: 'docx' }) })).status).toBe(422)
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json({ ...body, listing_id: ROW }) })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('accepts the freshness fields, and rejects a bad strategy, a non-object recipe or an unknown key', async () => {
    const fresh = {
      ...body, found_on_url: 'https://example.com/fees', link_text: 'Fee schedule', freshness_strategy: 'parent_link',
      browser_recipe: { steps: [{ click: 'button' }] }, last_manual_check_at: '2026-12-01T10:00:00Z',
    }
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json(fresh) })).status).toBe(201)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_payload: fresh }))
    expect((await call(`/${LISTING}/sources/${ROW}`, { method: 'PUT', body: json({ freshness_strategy: null, browser_recipe: null }) })).status).toBe(200)
    m.rpc.mockClear()
    for (const bad of [{ freshness_strategy: 'weekly' }, { browser_recipe: [] }, { browser_recipe: 'x' }, { last_manual_check_at: 'yesterday' }, { extra: 1 }]) {
      expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json({ ...body, ...bad }) })).status).toBe(422)
    }
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('parent_link without found_on_url (DB check 23514) is a 422', async () => {
    setup({ rpc: done(null, { message: 'violates check constraint', code: '23514' }) })
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json({ ...body, freshness_strategy: 'parent_link' }) })).status).toBe(422)
  })

  it('a duplicate (listing, url) is a 409', async () => {
    setup({ rpc: done(null, { message: 'duplicate key value', code: '23505' }) })
    expect((await call(`/${LISTING}/sources`, { method: 'POST', body: json(body) })).status).toBe(409)
  })

  it('enums for sources resolve through admin_field_enums', async () => {
    const m = setup({ rpc: done({ source_type: ['product_page'] }) })
    expect((await call('/enums/sources')).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_field_enums', { p_resource: 'sources' })
  })
})

describe('rates', () => {
  const body = { earned_in: 'checking', apy: 0.013, is_up_to: false, max_balance: 250000, requirements: 'r', plan_tier_id: FEATURE }

  it('create, update and delete go through admin_mutate on business_deposit_rates', async () => {
    const m = setup({ rpc: done({ id: ROW, listing_id: LISTING, ...body }) })
    expect((await call(`/${LISTING}/rates`, { method: 'POST', body: json(body) })).status).toBe(201)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'create', p_table: 'business_deposit_rates', p_payload: body }))
    expect((await call(`/${LISTING}/rates/${ROW}`, { method: 'PUT', body: json({ min_balance: null, expect: { apy: 0.013 } }) })).status).toBe(200)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'update', p_row_id: ROW, p_payload: { min_balance: null }, p_expected: { apy: 0.013 } }))
    expect((await call(`/${LISTING}/rates/${ROW}`, { method: 'DELETE' })).status).toBe(200)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_mutate', expect.objectContaining({ p_op: 'delete', p_table: 'business_deposit_rates' }))
  })

  it('needs earned_in and apy, and refuses unknown keys and wrong types', async () => {
    const m = setup()
    for (const bad of [{ apy: 0.01 }, { earned_in: 'checking' }, { ...body, apy: '1%' }, { ...body, apy: null }, { ...body, listing_id: ROW }, { ...body, value: 1 }]) {
      expect((await call(`/${LISTING}/rates`, { method: 'POST', body: json(bad) })).status).toBe(422)
    }
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('refuses an apy with more than 6 decimal places on create and update (the column would round it)', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    for (const apy of [0.0175, 0.0321, 0.0436, 0.0001, 0.00005, 0.041234, 0.9999]) {
      expect((await call(`/${LISTING}/rates`, { method: 'POST', body: json({ ...body, apy }) })).status, String(apy)).toBe(201)
    }
    m.rpc.mockClear()
    expect((await call(`/${LISTING}/rates`, { method: 'POST', body: json({ ...body, apy: 0.0000015 }) })).status).toBe(422)
    expect((await call(`/${LISTING}/rates/${ROW}`, { method: 'PUT', body: json({ apy: 0.0000001 }) })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('enums for rates resolve through admin_field_enums', async () => {
    const m = setup({ rpc: done({ earned_in: ['checking'] }) })
    expect((await call('/enums/rates')).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_field_enums', { p_resource: 'rates' })
  })
})

describe('integrations, status and enums', () => {
  it('integration delete addresses the row as <feature_id>/<slug>; an encoded slash is refused', async () => {
    const m = setup({ rpc: done({ feature_id: FEATURE, integration_slug: 'quickbooks' }) })
    expect((await call(`/${LISTING}/features/${FEATURE}/integrations/quickbooks`, { method: 'DELETE' })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_op: 'delete', p_row_id: `${FEATURE}/quickbooks`, p_table: 'business_deposit_feature_integrations' }))
    expect((await call(`/${LISTING}/features/${FEATURE}/integrations/a%2Fb`, { method: 'DELETE' })).status).toBe(400)
  })

  it('a feature takes limits as numbers or "unlimited" and refuses anything else', async () => {
    const m = setup({ rpc: done({ id: FEATURE }) })
    const post = (limits: unknown) => call(`/${LISTING}/features`, { method: 'POST', body: json({ category: 'cash_handling', description: 'd', limits }) })
    const good = { daily_check_deposit_limit_usd: 100000, monthly_check_deposit_limit_usd: 'unlimited' }
    expect((await post(good)).status).toBe(201)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_payload: expect.objectContaining({ limits: good }) }))
    for (const bad of [{ daily_check_deposit_limit_usd: -1 }, { daily_check_deposit_limit_usd: '100' }, [1]]) {
      expect((await post(bad)).status).toBe(422)
    }
    expect((await post(null)).status).toBe(201)
  })

  it('integration create takes feature_id from the path, never the body', async () => {
    const m = setup({ rpc: done({ feature_id: FEATURE, integration_slug: 'xero' }) })
    expect((await call(`/${LISTING}/features/${FEATURE}/integrations`, { method: 'POST', body: json({ integration_slug: 'xero', feature_id: ROW }) })).status).toBe(422)
    expect((await call(`/${LISTING}/features/${FEATURE}/integrations`, { method: 'POST', body: json({ integration_slug: 'xero' }) })).status).toBe(201)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_payload: { integration_slug: 'xero', feature_id: FEATURE } }))
  })

  it('pause and resume call admin_set_status with the matching status', async () => {
    const m = setup({ rpc: done({ id: LISTING, listing_status: 'paused' }) })
    expect((await call(`/${LISTING}/pause`, { method: 'POST' })).status).toBe(200)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_set_status', expect.objectContaining({ p_status: 'paused', p_actor_label: ADMIN_USER.email }))
    await call(`/${LISTING}/resume`, { method: 'POST' })
    expect(m.rpc).toHaveBeenLastCalledWith('admin_set_status', expect.objectContaining({ p_status: 'active' }))
  })

  it('enums: unknown resource 404, bad value 422, good value 201', async () => {
    const m = setup({ rpc: done(['a', 'zz']) })
    expect((await call('/enums/nope')).status).toBe(404)
    expect((await call('/enums/fees/fee_type', { method: 'POST', body: json({ value: 'Bad Value' }) })).status).toBe(422)
    const ok = await call('/enums/fees/fee_type', { method: 'POST', body: json({ value: 'wire_swift' }) })
    expect(ok.status).toBe(201)
    expect(m.rpc).toHaveBeenLastCalledWith('admin_add_enum_value', { p_resource: 'fees', p_field: 'fee_type', p_value: 'wire_swift' })
  })

  it('enums are read per resource, so the fees form never sees every enum', async () => {
    const m = setup({ rpc: done({ fee_type: ['other'], fee_unit: ['flat'], amount_status: ['set'] }) })
    const res = await call('/enums/fees')
    expect(res.status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_field_enums', { p_resource: 'fees' })
  })
})

describe('limit key vocabulary', () => {
  const row = { slug: 'wire_limit', label: 'Wire limit', unit: 'usd', description: null }
  const post = (b: unknown) => call('/vocab/limit-keys', { method: 'POST', body: json(b) })

  it('GET lists the rows', async () => {
    setup({ tables: { limit_key_vocab: done([row]) } })
    const res = await call('/vocab/limit-keys')
    expect(res.status).toBe(200)
    expect((await res.json<{ data: unknown }>()).data).toEqual([row])
  })

  it('POST inserts and returns 201 with the row', async () => {
    const m = setup({ tables: { limit_key_vocab: done(row) } })
    const res = await post({ slug: 'wire_limit', label: ' Wire limit ', unit: 'usd' })
    expect(res.status).toBe(201)
    expect((await res.json<{ data: unknown }>()).data).toEqual(row)
    expect(m.from).toHaveBeenCalledWith('limit_key_vocab')
  })

  it('rejects a bad slug and an unknown key with 422, and a duplicate with 409', async () => {
    setup()
    expect((await post({ slug: 'Bad Slug', label: 'x', unit: 'usd' })).status).toBe(422)
    expect((await post({ slug: 'ok', label: 'x', unit: 'usd', extra: 1 })).status).toBe(422)
    setup({ tables: { limit_key_vocab: done(null, { message: 'duplicate key', code: '23505' }) } })
    expect((await post({ slug: 'wire_limit', label: 'x', unit: 'usd' })).status).toBe(409)
  })
})

describe('POST / creates a listing', () => {
  const INST = '44444444-4444-4444-8444-444444444444'
  const institution = { name: 'Acme Bank', institution_type: 'neobank' }
  const account = {
    listing_slug: 'acme-business-checking', product_name: 'Acme Business Checking',
    insurance_type: 'fdic', entity_types_accepted: ['llc'], tracker_url: 'https://partner.example/acme?ref=bancadia',
  }
  const valid = { institution_slug: 'acme', institution, account, checking: { interest_bearing: true } }
  const created = done({
    institutions: { id: INST, ...institution, is_active: true },
    business_deposit_accounts: { id: LISTING, institution_id: INST, product_type: 'checking', listing_status: 'paused', ...account, tracker_url: 'https://secret', is_affiliate_tracked: true, tsv: 'x' },
    business_checking_details: { listing_id: LISTING, interest_bearing: true },
  })
  const post = (b: unknown, auth?: string) => call('', { method: 'POST', body: json(b), ...(auth ? { auth } : {}) })
  const without = (o: Record<string, unknown>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k))

  it('new institution: 201, Location, ids from the RPC, affiliate columns never returned', async () => {
    const m = setup({ rpc: created })
    const res = await post(valid)
    expect(res.status).toBe(201)
    expect(res.headers.get('Location')).toBe(`/v1/listings/${LISTING}`)
    const text = await res.text()
    for (const k of ['tracker_url', 'is_affiliate_tracked', 'tsv', 'is_active']) expect(text).not.toContain(k)
    const { data } = JSON.parse(text)
    expect(data.account).toMatchObject({ id: LISTING, listing_status: 'paused', listing_slug: account.listing_slug })
    expect(data.institution.id).toBe(INST)
    expect(data.checking).toEqual({ listing_id: LISTING, interest_bearing: true })
    expect(m.rpc).toHaveBeenCalledTimes(1)
    expect(m.rpc).toHaveBeenCalledWith('admin_create_listing', {
      p_institution_id: null, p_institution: institution, p_account: { ...account, application_url: '/go/acme/business-checking' }, p_details: { interest_bearing: true },
      p_actor_id: ADMIN_USER.id, p_actor_label: ADMIN_USER.email,
    })
  })

  it('existing institution: passes the id and no institution payload; no checking sends {}', async () => {
    const m = setup({ rpc: created })
    expect((await post({ institution_slug: 'acme', institution_id: INST, account })).status).toBe(201)
    expect(m.rpc).toHaveBeenCalledWith('admin_create_listing', expect.objectContaining({ p_institution_id: INST, p_institution: null, p_details: {} }))
  })

  it.each([
    ['both institution_id and institution', { ...valid, institution_id: INST }],
    ['neither institution_id nor institution', { institution_slug: 'acme', account }],
    ['a malformed institution_id', { institution_slug: 'acme', institution_id: 'not-a-uuid', account }],
  ])('422 for %s, before any query', async (_n, b) => {
    const m = setup()
    expect((await post(b)).status).toBe(422)
    expect(m.from).not.toHaveBeenCalledWith('business_deposit_accounts')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it.each([
    ...['name', 'institution_type'].map((k) => [`institution.${k}`, { ...valid, institution: without(institution, k) }] as const),
    ...['listing_slug', 'product_name', 'insurance_type', 'entity_types_accepted', 'tracker_url']
      .map((k) => [`account.${k}`, { ...valid, account: without(account, k) }] as const),
  ])('422 naming %s when it is missing', async (path, b) => {
    const m = setup()
    const res = await post(b)
    expect(res.status).toBe(422)
    expect((await res.json<{ detail: string }>()).detail).toContain(path)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it.each([
    ['account.listing_status', { ...valid, account: { ...account, listing_status: 'active' } }],
    ['account.product_type', { ...valid, account: { ...account, product_type: 'savings' } }],
    ['account.institution_id', { ...valid, account: { ...account, institution_id: INST } }],
    ['an http tracker_url', { ...valid, account: { ...account, tracker_url: 'http://partner.example/acme' } }],
    ['a tracker_url that is not a URL', { ...valid, account: { ...account, tracker_url: 'not a url' } }],
    ['account.is_affiliate_tracked', { ...valid, account: { ...account, is_affiliate_tracked: true } }],
    ['account.application_url (built by the API)', { ...valid, account: { ...account, application_url: '/go/x' } }],
    ['account.id', { ...valid, account: { ...account, id: LISTING } }],
    ['checking.listing_id', { ...valid, checking: { listing_id: LISTING } }],
    ['a null checking.apy_max', { ...valid, checking: { apy_max: null } }],
    ['a null checking.apy_default', { ...valid, checking: { apy_default: null } }],
    ['an unknown top-level key', { ...valid, bogus: 1 }],
    ['a bad slug format', { ...valid, account: { ...account, listing_slug: 'Acme_Checking' } }],
    ['a missing institution_slug', { institution, account }],
    ['an institution_slug that does not start listing_slug', { ...valid, institution_slug: 'other' }],
    ['an institution_slug that is the whole listing_slug', { ...valid, institution_slug: account.listing_slug }],
    ['an institution_slug that stops mid-word', { ...valid, institution_slug: 'acm' }],
  ])('422 for %s, and nothing is written', async (_n, b) => {
    const m = setup()
    expect((await post(b)).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('a slug that already exists is a 409 without calling the RPC', async () => {
    const m = setup({ tables: { business_deposit_accounts: done({ id: LISTING }) } })
    const res = await post(valid)
    expect(res.status).toBe(409)
    expect((await res.json<{ detail: string }>()).detail).toBe('Listing already exists.')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('a slug taken between the check and the insert (23505) is the same 409', async () => {
    setup({ rpc: done(null, { message: 'duplicate key value violates unique constraint', code: '23505' }) })
    const res = await post(valid)
    expect(res.status).toBe(409)
    expect((await res.json<{ detail: string }>()).detail).toBe('Listing already exists.')
  })

  it('DB validation errors pass through; unmapped ones are a generic 500', async () => {
    setup({ rpc: done(null, { message: `institution ${INST} not found`, code: '22023' }) })
    const res = await post({ institution_slug: 'acme', institution_id: INST, account })
    expect(res.status).toBe(422)
    expect((await res.json<{ detail: string }>()).detail).toBe(`institution ${INST} not found`)
    setup({ rpc: done(null, { message: 'relation "secret_table" does not exist', code: '42P01' }) })
    const fail = await post(valid)
    expect(fail.status).toBe(500)
    expect(await fail.text()).not.toContain('secret_table')
  })

  it('a read-scope token is a 403 with no query and no RPC', async () => {
    const m = setup({ token: { id: TOKEN_ID, name: 'v', scope: 'read', expires_at: null, revoked_at: null } })
    const res = await post(valid, 'Bearer sk_admin_abc')
    expect(res.status).toBe(403)
    expect(m.from).not.toHaveBeenCalledWith('business_deposit_accounts')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('a write-scope token creates, audited as the token', async () => {
    const m = setup({ token: { id: TOKEN_ID, name: 'v', scope: 'write', expires_at: null, revoked_at: null } })
    await post(valid, 'Bearer sk_admin_abc')
    expect(m.rpc).toHaveBeenCalledWith('admin_create_listing', expect.objectContaining({ p_actor_id: TOKEN_ID, p_actor_label: 'token:v' }))
  })
})

describe('wire_international_outgoing tiers channel guard (standardization rule 21)', () => {
  const WIRE = 'wire_international_outgoing'
  const post = (b: unknown) => call(`/${LISTING}/fees`, { method: 'POST', body: json(b) })
  const put = (b: unknown) => call(`/${LISTING}/fees/${ROW}`, { method: 'PUT', body: json(b) })
  const tiers = (...channels: string[]) => channels.map((channel) => ({ channel, amount: 50 }))
  const stored = (fee_type: string, t: unknown) => ({ tables: { business_deposit_fees: done({ fee_type, tiers: t }) }, rpc: done({ id: ROW }) })

  it('POST accepts each allowed channel', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    for (const ch of ['online_usd', 'online_fx', 'branch']) {
      expect((await post({ fee_type: WIRE, description: 'd', tiers: tiers(ch) })).status).toBe(201)
    }
    expect(m.rpc).toHaveBeenCalledTimes(3)
  })

  it.each(['usd', 'fx', 'online', 'swift', 'usd_wire', 'non_usd', 'local_network'])('POST rejects legacy channel %s with 422 naming the allowed values', async (bad) => {
    const m = setup()
    const res = await post({ fee_type: WIRE, description: 'd', tiers: tiers('online_usd', bad) })
    expect(res.status).toBe(422)
    const text = JSON.stringify(await res.json())
    expect(text).toContain(`tiers[1].channel \\"${bad}\\" is not allowed`)
    expect(text).toContain('online_usd, online_fx, branch')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('POST rejects a tier with no channel, and a non-array tiers', async () => {
    setup()
    expect((await post({ fee_type: WIRE, description: 'd', tiers: [{ amount: 50 }] })).status).toBe(422)
    expect((await post({ fee_type: WIRE, description: 'd', tiers: { channel: 'online_usd' } })).status).toBe(422)
  })

  it('POST allows null or absent tiers, and leaves other fee types alone', async () => {
    const m = setup({ rpc: done({ id: ROW }) })
    expect((await post({ fee_type: WIRE, description: 'd' })).status).toBe(201)
    expect((await post({ fee_type: WIRE, description: 'd', tiers: null })).status).toBe(201)
    expect((await post({ fee_type: 'stop_payment', description: 'd', tiers: tiers('online', 'branch') })).status).toBe(201)
    expect((await post({ fee_type: 'atm_foreign', description: 'd', tiers: tiers('domestic', 'international', 'standard') })).status).toBe(201)
    expect(m.rpc).toHaveBeenCalledTimes(4)
  })

  it('PUT with only tiers is checked against the stored fee_type', async () => {
    const m = setup(stored(WIRE, tiers('online_usd')))
    expect((await put({ tiers: tiers('swift') })).status).toBe(422)
    expect(m.rpc).not.toHaveBeenCalled()
    expect((await put({ tiers: tiers('online_fx', 'branch') })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledTimes(1)
  })

  it('PUT with only tiers on another fee type is not restricted', async () => {
    setup(stored('stop_payment', null))
    expect((await put({ tiers: tiers('online', 'branch') })).status).toBe(200)
  })

  it('PUT with fee_type and tiers together checks the new fee_type', async () => {
    setup(stored('other', null))
    expect((await put({ fee_type: WIRE, tiers: tiers('usd') })).status).toBe(422)
    expect((await put({ fee_type: WIRE, tiers: tiers('online_usd') })).status).toBe(200)
  })

  it('PUT moving a row to wire_international_outgoing checks its stored tiers', async () => {
    setup(stored('other', tiers('swift')))
    expect((await put({ fee_type: WIRE })).status).toBe(422)
    setup(stored('other', tiers('branch')))
    expect((await put({ fee_type: WIRE })).status).toBe(200)
  })

  it('PUT of unrelated fields on a wire row with legacy channels is not blocked', async () => {
    const m = setup(stored(WIRE, tiers('swift', 'usd')))
    expect((await put({ amount: 50, description: 'd2' })).status).toBe(200)
    expect((await put({ fee_type: WIRE, amount: 50 })).status).toBe(200) // fee_type unchanged: stored tiers untouched
    expect(m.rpc).toHaveBeenCalledTimes(2)
  })

  describe('wire_domestic_outgoing (online_usd and branch only)', () => {
    const DOM = 'wire_domestic_outgoing'

    it('POST accepts online_usd and branch', async () => {
      const m = setup({ rpc: done({ id: ROW }) })
      for (const ch of ['online_usd', 'branch']) expect((await post({ fee_type: DOM, description: 'd', tiers: tiers(ch) })).status).toBe(201)
      expect(m.rpc).toHaveBeenCalledTimes(2)
    })

    it.each(['online_fx', 'usd', 'online', 'swift'])('POST rejects %s with 422 naming online_usd, branch', async (bad) => {
      const m = setup()
      const res = await post({ fee_type: DOM, description: 'd', tiers: tiers('online_usd', bad) })
      expect(res.status).toBe(422)
      const text = JSON.stringify(await res.json())
      expect(text).toContain(`tiers[1].channel \\"${bad}\\" is not allowed for ${DOM}`)
      expect(text).toContain('use one of: online_usd, branch')
      expect(m.rpc).not.toHaveBeenCalled()
    })

    it('PUT with only tiers is checked against the stored domestic fee_type', async () => {
      const m = setup(stored(DOM, tiers('online_usd')))
      expect((await put({ tiers: tiers('online_fx') })).status).toBe(422)
      expect(m.rpc).not.toHaveBeenCalled()
      expect((await put({ tiers: tiers('online_usd', 'branch') })).status).toBe(200)
    })

    it('PUT moving a row to wire_domestic_outgoing checks its stored tiers, and unrelated edits are not blocked', async () => {
      setup(stored('other', tiers('online_fx')))
      expect((await put({ fee_type: DOM })).status).toBe(422)
      setup(stored(WIRE, tiers('online_fx')))
      expect((await put({ fee_type: DOM })).status).toBe(422)
      setup(stored(DOM, tiers('online_fx')))
      expect((await put({ amount: 15 })).status).toBe(200)
    })
  })
})
