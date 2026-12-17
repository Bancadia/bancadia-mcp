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
import { docKey } from '../admin/reviews'
import { createSupabaseClient } from '../lib/supabase'

const LISTING = '11111111-1111-4111-8111-111111111111'
const REVIEW = '22222222-2222-4222-8222-222222222222'
const FEE = '33333333-3333-4333-8333-333333333333'
const SNAP = '44444444-4444-4444-8444-444444444444'
const ADMIN = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'admin@example.com' }
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const JWT = `${b64({ alg: 'ES256' })}.${b64({ aal: 'aal2' })}.sig`

type Result = { data: unknown; error: { message: string; code?: string } | null }
const done = (data: unknown = null, error: Result['error'] = null): Result => ({ data, error })
type Call = { table: string; op: string; args: unknown[] }

// Per-table queue of results (the last one repeats). Every builder call is recorded in `calls`.
function setup(tables: Record<string, Result[]> = {}, rpc: Result = done({}), signed: Result = done({ signedUrl: 'https://signed' })) {
  const calls: Call[] = []
  const from = vi.fn((table: string) => {
    if (table === 'admin_users') return one(done({ user_id: ADMIN.id }))
    const q = tables[table] ?? [done(null)]
    const result = q.length > 1 ? q.shift()! : q[0]!
    return one(result, (op, args) => calls.push({ table, op, args }))
  })
  const rpcFn = vi.fn().mockResolvedValue(rpc)
  const createSignedUrl = vi.fn().mockResolvedValue(signed)
  vi.mocked(createSupabaseClient).mockReturnValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: ADMIN }, error: null }) },
    from, rpc: rpcFn, storage: { from: () => ({ createSignedUrl }) },
  } as never)
  return { calls, rpc: rpcFn, createSignedUrl }
}
function one(result: Result, rec: (op: string, args: unknown[]) => void = () => {}) {
  const c: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'update', 'insert', 'limit', 'range', 'or', 'in']) c[m] = vi.fn((...a: unknown[]) => (rec(m, a), c))
  c.maybeSingle = vi.fn().mockResolvedValue(result)
  c.then = (res: (v: Result) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej)
  return c
}

async function call(path: string, init: RequestInit & { auth?: string | null } = {}) {
  const { auth = `Bearer ${JWT}`, headers, ...rest } = init
  const h = new Headers(headers)
  if (auth) h.set('Authorization', auth)
  h.set('CF-Connecting-IP', '1.2.3.4')
  if (rest.body) h.set('Content-Type', 'application/json')
  const ctx = createExecutionContext()
  const res = await app.fetch(new Request(`http://localhost/v1/reviews${path}`, { ...rest, headers: h }), env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}
const decide = (action: string, extra: Record<string, unknown> = {}, id = REVIEW) =>
  call(`/${id}/decision`, { method: 'POST', body: JSON.stringify({ action, ...extra }) })
const updates = (calls: Call[], table: string) => calls.filter((c) => c.table === table && c.op === 'update').map((c) => c.args[0] as Record<string, unknown>)

const FACT = { entity: 'fee', entity_id: FEE, slot: 'amount', fingerprint: 'fp1' }
const review = (o: Record<string, unknown> = {}) => ({
  id: REVIEW, listing_id: LISTING, kind: 'value_changed', resource: 'fees', row_id: FEE, state: 'open', proposed_call: null,
  evidence: { facts: [FACT] }, ...o,
})
const FEE_CALL = { method: 'PUT', path: `/v1/listings/${LISTING}/fees/${FEE}`, body: { amount: 12 }, expect: { amount: 10 } }
const decided = done([{ id: REVIEW, state: 'x' }])

beforeEach(() => {
  vi.clearAllMocks()
  limitMock.mockResolvedValue({ success: true, limit: 60, remaining: 59, reset: Date.now() + 30_000 })
})

describe('reads', () => {
  it('list flattens listing and fact_check, paginates with a cursor', async () => {
    const rows = [1, 2, 3].map((i) => ({
      ...review({ id: `2222222${i}-2222-4222-8222-222222222222`, created_at: `2026-01-0${i}T00:00:00+00:00` }),
      listing: { listing_slug: 'a-b', product_name: 'A' }, fact_check: { stored_value: '10', found_value: '12', quote: 'q', source_url: 'u', last_checked_at: 't' },
    }))
    const m = setup({ verification_reviews: [done(rows)] })
    const res = await call('?limit=2&kind=value_changed')
    const b = await res.json<{ data: Record<string, unknown>[]; meta: { next_cursor: string } }>()
    expect(res.status).toBe(200)
    expect(b.data).toHaveLength(2)
    expect(b.data[0]).toMatchObject({ listing_slug: 'a-b', product_name: 'A', fact_check: { found_value: '12' } })
    expect(b.data[0]).not.toHaveProperty('listing')
    expect(b.meta.next_cursor).toBe(btoa(`${rows[1]!.created_at}|${rows[1]!.id}`))
    expect(m.calls).toContainEqual({ table: 'verification_reviews', op: 'eq', args: ['state', 'open'] })
    expect(m.calls).toContainEqual({ table: 'verification_reviews', op: 'limit', args: [3] })
  })

  it('list adds the stored row: one query per table, plan name resolved, null when the row is gone', async () => {
    const PLAN = '55555555-5555-4555-8555-555555555555'
    const rows = [
      { ...review({ resource: 'features', row_id: FEE }), listing: null, fact_check: null },
      { ...review({ id: '2222222b-2222-4222-8222-222222222222', resource: 'features', row_id: '66666666-6666-4666-8666-666666666666' }), listing: null, fact_check: null },
      { ...review({ id: '2222222c-2222-4222-8222-222222222222', resource: 'sources', row_id: SNAP }), listing: null, fact_check: null },
    ]
    const m = setup({
      verification_reviews: [done(rows)],
      business_deposit_account_features: [done([{ id: FEE, description: 'RTP: $0; 24/7/365', category: 'payment rails', source_page: 'Help', plan_tier_id: PLAN }])],
      business_deposit_plan_tiers: [done([{ id: PLAN, plan_name: 'Standard' }])],
    })
    const b = await (await call('')).json<{ data: Record<string, unknown>[] }>()
    expect(b.data[0]!.row).toEqual({ text: 'RTP: $0; 24/7/365', source_page: 'Help', category: 'payment rails', plan_name: 'Standard' })
    expect(b.data[1]!.row).toBeNull()
    expect(b.data[2]!.row).toBeNull()
    expect(m.calls.filter((c) => c.table === 'business_deposit_account_features' && c.op === 'in')).toHaveLength(1)
  })

  it('a plan-tier review shows the plan name as its text; a failed lookup only drops the row', async () => {
    const plan = { ...review({ resource: 'plan-tiers', row_id: FEE }), listing: null, fact_check: null }
    setup({ verification_reviews: [done([plan])], business_deposit_plan_tiers: [done([{ id: FEE, plan_name: 'Plus' }])] })
    expect((await (await call('')).json<{ data: Record<string, unknown>[] }>()).data[0]!.row).toEqual({ text: 'Plus', source_page: null, category: null, plan_name: 'Plus' })
    setup({ verification_reviews: [done([plan])], business_deposit_plan_tiers: [done(null, { message: 'boom' })] })
    const res = await call('')
    expect(res.status).toBe(200)
    expect((await res.json<{ data: Record<string, unknown>[] }>()).data[0]!.row).toBeNull()
  })

  it('a rate review shows its requirements, where it is earned and its plan', async () => {
    const PLAN = '55555555-5555-4555-8555-555555555555'
    setup({
      verification_reviews: [done([{ ...review({ resource: 'rates', row_id: FEE }), listing: null, fact_check: null }])],
      business_deposit_rates: [done([{ id: FEE, requirements: 'Spend $500/month', earned_in: 'checking', plan_tier_id: PLAN }])],
      business_deposit_plan_tiers: [done([{ id: PLAN, plan_name: 'Standard' }])],
    })
    expect((await (await call('')).json<{ data: Record<string, unknown>[] }>()).data[0]!.row)
      .toEqual({ text: 'Spend $500/month', source_page: null, category: 'checking', plan_name: 'Standard' })
  })

  it('a decision on a rate fact is written to its fact_checks row', async () => {
    const fact = { ...FACT, entity: 'rate', slot: 'apy' }
    const m = setup({ verification_reviews: [done(review({ resource: 'rates', evidence: { facts: [fact] } })), decided], fact_checks: [done([{ id: 'fc' }])] })
    expect((await decide('accept')).status).toBe(200)
    expect(m.calls).toContainEqual({ table: 'fact_checks', op: 'eq', args: ['entity', 'rate'] })
  })

  it.each(['?state=bogus', '?kind=nope', '?listing_id=x', '?limit=0', '?limit=500', '?cursor=@@'])('400 for %s', async (qs) => {
    setup()
    expect((await call(qs)).status).toBe(400)
  })

  it('counts: totals, per listing (largest first) and per kind', async () => {
    setup({ verification_reviews: [done([
      { id: 'a', listing_id: LISTING, kind: 'unsupported', listing: { listing_slug: 'a-b' } },
      { id: 'b', listing_id: LISTING, kind: 'unsupported', listing: { listing_slug: 'a-b' } },
      { id: 'c', listing_id: 'other', kind: 'conflict', listing: { listing_slug: 'c-d' } },
    ])] })
    const b = await (await call('/counts')).json<{ data: unknown }>()
    expect(b.data).toEqual({
      open_total: 3,
      by_listing: [{ listing_id: LISTING, listing_slug: 'a-b', open: 2 }, { listing_id: 'other', listing_slug: 'c-d', open: 1 }],
      by_kind: { unsupported: 2, conflict: 1 },
    })
  })

  it('health: ok with the newest run and cards opened; failed run gives a reason; no auth is 401', async () => {
    const t = new Date().toISOString()
    setup({ verifier_runs: [done([{ id: 'r', status: 'done', started_at: t, finished_at: t, cost_usd: 1.5, error: null, counts: { reviews_by_kind: { unsupported: 2, conflict: 1 } } }])] })
    const b = await (await call('/health')).json<{ data: unknown }>()
    expect(b.data).toEqual({ ok: true, last_done_at: t, last_run: { status: 'done', started_at: t, finished_at: t, cost_usd: 1.5, reviews_opened: 3 } })
    setup({ verifier_runs: [done([{ id: 'r', status: 'failed', started_at: t, finished_at: t, cost_usd: null, error: 'boom', counts: {} }])] })
    const f = await (await call('/health')).json<{ data: { ok: boolean; reason: string } }>()
    expect([f.data.ok, f.data.reason]).toEqual([false, 'last run failed: boom'])
    setup({ verifier_runs: [done([])] })
    expect(((await (await call('/health')).json()) as { data: { last_run: unknown } }).data.last_run).toBeNull()
    expect((await call('/health', { auth: null })).status).toBe(401)
  })

  it('detail adds a 10 minute signed URL for the snapshot text', async () => {
    const m = setup({
      verification_reviews: [done({ ...review({ evidence: { snapshot_id: SNAP } }), listing: null, fact_check: null })],
      source_snapshots: [done({ storage_path: 'verifier/s/h.txt' })],
    })
    const b = await (await call(`/${REVIEW}`)).json<{ data: { source_text_url: string } }>()
    expect(b.data.source_text_url).toBe('https://signed')
    expect(m.createSignedUrl).toHaveBeenCalledWith('verifier/s/h.txt', 600)
  })

  it('detail has source_text_url null without a snapshot, 404 for an unknown review', async () => {
    setup({ verification_reviews: [done({ ...review(), listing: null, fact_check: null })] })
    expect((await (await call(`/${REVIEW}`)).json<{ data: { source_text_url: null } }>()).data.source_text_url).toBeNull()
    setup({ verification_reviews: [done(null)] })
    expect((await call(`/${REVIEW}`)).status).toBe(404)
  })
})

describe('decisions', () => {
  it('apply runs the proposed call through admin_mutate with expect as p_expected, and marks it applied', async () => {
    const m = setup({ verification_reviews: [done(review({ proposed_call: FEE_CALL })), decided] }, done({ id: FEE }))
    const res = await decide('apply', { note: 'ok' })
    expect(res.status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', {
      p_op: 'update', p_table: 'business_deposit_fees', p_listing_id: LISTING, p_row_id: FEE, p_payload: { amount: 12 },
      p_expected: { amount: 10 }, p_actor_id: ADMIN.id, p_actor_label: ADMIN.email,
    })
    expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state: 'applied', decision_note: 'ok', decided_by: ADMIN.email })
  })

  it('apply: a details proposed call goes through admin_update_details with expect keyed by table', async () => {
    const call = { method: 'PUT', path: `/v1/listings/${LISTING}/details`, body: { account: { product_name: 'New' } }, expect: { account: { product_name: 'Old' } } }
    const m = setup({ verification_reviews: [done(review({ kind: 'consistency', resource: null, row_id: null, proposed_call: call })), decided] }, done({}))
    expect((await decide('apply')).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_update_details', {
      p_listing_id: LISTING, p_accounts: { product_name: 'New' }, p_details: {},
      p_expected: { business_deposit_accounts: { product_name: 'Old' }, business_checking_details: undefined },
      p_actor_id: ADMIN.id, p_actor_label: ADMIN.email,
    })
    expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state: 'applied' })
  })

  it('apply: details P0409 is a 409 (review stays open), a bad body or expect is a 422', async () => {
    const call = { method: 'PUT', path: `/v1/listings/${LISTING}/details`, body: { account: { product_name: 'New' } }, expect: { account: { product_name: 'Old' } } }
    setup({ verification_reviews: [done(review({ proposed_call: call }))] }, done(null, { message: 'row changed: column x', code: 'P0409' }))
    expect((await decide('apply')).status).toBe(409)
    setup({ verification_reviews: [done(review({ proposed_call: { ...call, body: { account: { listing_status: 'active' } } } }))] })
    expect((await decide('apply')).status).toBe(422)
    setup({ verification_reviews: [done(review({ proposed_call: { ...call, expect: { account: 5 } } }))] })
    expect((await decide('apply')).status).toBe(422)
  })

  it.each(['proof_lost', 'proof_missing', 'consistency', 'fee_appeared', 'source_unreadable'])('%s is listable and dismissable', async (kind) => {
    setup({ verification_reviews: [done([review({ kind })])] })
    expect((await call(`?kind=${kind}`)).status).toBe(200)
    setup({ verification_reviews: [done(review({ kind, evidence: {} })), decided] })
    expect((await decide('dismiss')).status).toBe(200)
  })

  it('apply: P0409 is a 409 and the review stays open', async () => {
    const m = setup({ verification_reviews: [done(review({ proposed_call: FEE_CALL }))] }, done(null, { message: 'stale', code: 'P0409' }))
    expect((await decide('apply')).status).toBe(409)
    expect(updates(m.calls, 'verification_reviews')).toHaveLength(0)
  })

  it('apply: 422 without a proposed call, for an unknown column, and for a path to another listing', async () => {
    setup({ verification_reviews: [done(review())] })
    expect((await decide('apply')).status).toBe(422)
    setup({ verification_reviews: [done(review({ proposed_call: { ...FEE_CALL, body: { tsv: 'x' } } }))] })
    expect((await decide('apply')).status).toBe(422)
    setup({ verification_reviews: [done(review({ proposed_call: { ...FEE_CALL, path: FEE_CALL.path.replace(LISTING, FEE) } }))] })
    expect((await decide('apply')).status).toBe(422)
  })

  it.each([['accept', 'accepted'], ['accept_unsourced', 'accepted_unsourced'], ['reject_extraction', 'rejected_extraction']])(
    '%s writes the fact decision with the evidence fingerprint',
    async (action, state) => {
      const m = setup({ fact_checks: [done([{ id: 'f' }])], verification_reviews: [done(review()), decided] })
      expect((await decide(action, { note: 'n' })).status).toBe(200)
      expect(updates(m.calls, 'fact_checks')[0]).toMatchObject({ decision: state, decision_fingerprint: 'fp1', decision_note: 'n', decided_by: ADMIN.email })
      expect(m.calls).toContainEqual({ table: 'fact_checks', op: 'eq', args: ['slot', 'amount'] })
      expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state })
    }
  )

  it('a fact action without evidence.facts is a 409 asking for a verifier re-run', async () => {
    const m = setup({ verification_reviews: [done(review({ evidence: {} }))] })
    const res = await decide('accept')
    expect(res.status).toBe(409)
    expect((await res.json<{ detail: string }>()).detail).toMatch(/re-run the verifier/)
    expect(updates(m.calls, 'verification_reviews')).toHaveLength(0)
  })

  it('a review that is not open is a 409', async () => {
    setup({ verification_reviews: [done(review({ state: 'dismissed' }))] })
    expect((await decide('dismiss')).status).toBe(409)
  })

  it('a decision lost to a concurrent one is a 409', async () => {
    setup({ verification_reviews: [done(review()), done([])] })
    expect((await decide('dismiss')).status).toBe(409)
  })

  it('fix_source updates the fact row source_url with expect and adds the missing listing source', async () => {
    const m = setup(
      { business_deposit_fees: [done({ source_url: 'https://old.example/p' })], listing_sources: [done([])], verification_reviews: [done(review()), decided] },
      done({ id: FEE })
    )
    expect((await decide('fix_source', { source_url: 'https://bank.example/fees.pdf' })).status).toBe(200)
    expect(m.rpc).toHaveBeenNthCalledWith(1, 'admin_mutate', expect.objectContaining({
      p_op: 'update', p_table: 'business_deposit_fees', p_row_id: FEE, p_payload: { source_url: 'https://bank.example/fees.pdf' }, p_expected: { source_url: 'https://old.example/p' },
    }))
    expect(m.rpc).toHaveBeenNthCalledWith(2, 'admin_mutate', expect.objectContaining({
      p_op: 'create', p_table: 'listing_sources',
      p_payload: { source_type: 'disclosure', url: 'https://bank.example/fees.pdf', format: 'pdf', fetch_mode: 'http' },
    }))
    expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state: 'source_fixed' })
  })

  it('fix_source uses promo_url for promotions and skips creating a source that exists', async () => {
    const m = setup(
      { business_deposit_promotions: [done({ promo_url: null })], listing_sources: [done([{ id: 's', url: 'https://bank.example/promo' }])], verification_reviews: [done(review({ resource: 'promotions' })), decided] },
      done({ id: FEE })
    )
    expect((await decide('fix_source', { source_url: 'https://bank.example/promo' })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledTimes(1)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_payload: { promo_url: 'https://bank.example/promo' }, p_expected: { promo_url: null } }))
  })

  it('fix_source reuses an existing source that differs only cosmetically', async () => {
    const m = setup(
      { business_deposit_fees: [done({ source_url: 'https://old.example/p' })], listing_sources: [done([{ id: 's', url: 'https://bank.com/fees/' }])], verification_reviews: [done(review()), decided] },
      done({ id: FEE })
    )
    expect((await decide('fix_source', { source_url: 'https://bank.com/fees#x' })).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledTimes(1)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({ p_table: 'business_deposit_fees', p_payload: { source_url: 'https://bank.com/fees/' } }))
  })

  it('fix_source on a source_moved review defaults to the proposed url and updates the source row', async () => {
    const SRC = '55555555-5555-4555-8555-555555555555'
    const m = setup(
      { listing_sources: [done({ url: 'https://old.example' })], verification_reviews: [done(review({
        kind: 'source_moved', resource: 'sources', row_id: SRC, evidence: {},
        proposed_call: { method: 'PUT', path: `/v1/listings/${LISTING}/sources/${SRC}`, body: { url: 'https://new.example/' }, expect: { url: 'https://old.example' } },
      })), decided] },
      done({ id: SRC })
    )
    expect((await decide('fix_source')).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({
      p_table: 'listing_sources', p_row_id: SRC, p_payload: { url: 'https://new.example/' }, p_expected: { url: 'https://old.example' },
    }))
  })

  it('fix_source: 422 without a valid http(s) url', async () => {
    setup({ verification_reviews: [done(review())] })
    expect((await decide('fix_source')).status).toBe(422)
    expect((await decide('fix_source', { source_url: 'ftp://x.example' })).status).toBe(422) // schema rejects it
  })

  it('mark_checked sets last_manual_check_at on the source and dismisses; wrong kind is 422', async () => {
    const SRC = '55555555-5555-4555-8555-555555555555'
    const m = setup({ verification_reviews: [done(review({ kind: 'manual_check', resource: null, row_id: null, evidence: { source_id: SRC } })), decided] }, done({ id: SRC }))
    expect((await decide('mark_checked')).status).toBe(200)
    expect(m.rpc).toHaveBeenCalledWith('admin_mutate', expect.objectContaining({
      p_table: 'listing_sources', p_row_id: SRC, p_payload: { last_manual_check_at: expect.stringMatching(/^\d{4}-/) },
    }))
    expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state: 'dismissed' })
    setup({ verification_reviews: [done(review())] })
    expect((await decide('mark_checked')).status).toBe(422)
  })

  it('dismiss works for any kind without evidence.facts', async () => {
    const m = setup({ verification_reviews: [done(review({ evidence: {} })), decided] })
    expect((await decide('dismiss')).status).toBe(200)
    expect(updates(m.calls, 'verification_reviews')[0]).toMatchObject({ state: 'dismissed', decision_note: null })
  })

  it('the strict body rejects unknown keys and unknown actions', async () => {
    setup()
    expect((await decide('dismiss', { extra: 1 })).status).toBe(422)
    expect((await decide('explode')).status).toBe(422)
  })

  it('a read-scope token cannot decide', async () => {
    const m = setup()
    vi.mocked(createSupabaseClient).mockReturnValue({
      from: vi.fn((t: string) => one(t === 'admin_api_tokens' ? done({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'v', scope: 'read', expires_at: null, revoked_at: null }) : done(null))),
      rpc: m.rpc,
    } as never)
    const res = await call(`/${REVIEW}/decision`, { method: 'POST', auth: 'Bearer sk_admin_abc', body: JSON.stringify({ action: 'dismiss' }) })
    expect(res.status).toBe(403)
  })
})

describe('bulk', () => {
  const bulk = (o: Record<string, unknown> = {}) =>
    call('/bulk', { method: 'POST', body: JSON.stringify({ listing_id: LISTING, kind: 'absence_unsourced', action: 'accept_unsourced', ...o }) })

  it('decides every open review of the listing and kind, and skips what cannot be decided', async () => {
    const R2 = '66666666-6666-4666-8666-666666666666'
    const m = setup({
      verification_reviews: [done([review({ kind: 'absence_unsourced' }), review({ id: R2, kind: 'absence_unsourced', evidence: {} })]), decided],
      fact_checks: [done([{ id: 'f' }])],
    })
    const res = await bulk()
    expect(await res.json()).toMatchObject({ data: { decided: 1, skipped: [{ id: R2, reason: expect.stringMatching(/re-run the verifier/) }] } })
    expect(m.calls).toContainEqual({ table: 'verification_reviews', op: 'eq', args: ['kind', 'absence_unsourced'] })
    expect(m.calls).toContainEqual({ table: 'verification_reviews', op: 'limit', args: [500] })
  })

  it('rejects apply, unknown kinds and unknown keys', async () => {
    setup()
    expect((await bulk({ action: 'apply' })).status).toBe(422)
    expect((await bulk({ kind: 'bogus' })).status).toBe(422)
    expect((await bulk({ extra: 1 })).status).toBe(422)
  })
})

describe('docKey', () => {
  it.each([
    ['https://bank.com/fees/', 'https://bank.com/fees'],
    ['https://bank.com/fees#x', 'https://bank.com/fees'],
    ['https://www.bank.com/fees', 'https://bank.com/fees'],
    ['HTTPS://BANK.com/Fees', 'https://bank.com/Fees'],
    ['https://bank.com:443/fees', 'https://bank.com/fees'],
    ['https://bank.com/', 'https://bank.com/'],
    ['https://bank.com/fees?a=1', 'https://bank.com/fees?a=1'],
  ])('%s -> %s', (a, b) => expect(docKey(a)).toBe(b))
  it('keeps different queries apart', () => expect(docKey('https://bank.com/f?a=1')).not.toBe(docKey('https://bank.com/f?a=2')))
})
