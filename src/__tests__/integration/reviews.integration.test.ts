import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

// Same split as admin.integration.test.ts: reads run everywhere (read token, random secret, deleted afterwards);
// decisions write, so they run only against a local database, on a throwaway listing this file creates and deletes.
import app from '../../index'
import { sha256hex } from '../../lib/auth'
import { realSupabase } from './db-helpers'

const LOCAL = ['127.0.0.1', 'localhost'].includes(new URL(env.SUPABASE_URL).hostname)
const db = realSupabase()
const rand = () => crypto.randomUUID().replaceAll('-', '')
const READ_TOKEN = `sk_admin_it_${rand()}`
const WRITE_TOKEN = `sk_admin_it_${rand()}`
const tokens: string[] = []

async function addToken(raw: string, scope: 'read' | 'write') {
  const { data, error } = await db.from('admin_api_tokens')
    .insert({
      name: `integration-test-reviews-${scope}`, token_prefix: raw.slice(0, 16), token_hash: await sha256hex(raw), scope,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })
    .select('id').single()
  if (error) throw error
  tokens.push(data.id)
}

async function api(path: string, init: RequestInit & { token?: string } = {}) {
  const { token = READ_TOKEN, ...rest } = init
  const headers = new Headers(rest.headers)
  headers.set('Authorization', `Bearer ${token}`)
  if (rest.body) headers.set('Content-Type', 'application/json')
  const ctx = createExecutionContext()
  const res = await app.fetch(new Request(`http://localhost/v1/reviews${path}`, { ...rest, headers }), env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}
const j = <T = any>(res: Response) => res.json<T>() // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
  await addToken(READ_TOKEN, 'read')
  if (LOCAL) await addToken(WRITE_TOKEN, 'write')
})
afterAll(async () => {
  if (tokens.length) await db.from('admin_api_tokens').delete().in('id', tokens)
})

describe('review queue reads (real schema: every selected column and embed must exist)', () => {
  it('lists, counts and 404s', async () => {
    const list = await api('?state=all&limit=5')
    expect(list.status, await list.clone().text()).toBe(200)
    expect(Array.isArray((await j(list)).data)).toBe(true)
    const counts = await api('/counts')
    expect(counts.status, await counts.clone().text()).toBe(200)
    expect(await j(counts)).toMatchObject({ data: { open_total: expect.any(Number), by_listing: expect.any(Array), by_kind: expect.any(Object) } })
    expect((await api(`/${crypto.randomUUID()}`)).status).toBe(404)
  })

  it.each(['proof_lost', 'proof_missing', 'consistency', 'fee_appeared'])('filters by the %s kind', async (kind) => {
    const res = await api(`?state=all&limit=1&kind=${kind}`)
    expect(res.status, await res.clone().text()).toBe(200)
  })

  it('a read token cannot decide', async () => {
    const res = await api(`/${crypto.randomUUID()}/decision`, { method: 'POST', body: JSON.stringify({ action: 'dismiss' }) })
    expect(res.status).toBe(403)
  })
})

describe.runIf(LOCAL)('review decisions (local database, throwaway listing)', () => {
  let listingId: string
  let runId: string
  const slug = `it-reviews-${rand().slice(0, 12)}`
  const w = (path: string, payload: unknown) => api(path, { method: 'POST', token: WRITE_TOKEN, body: JSON.stringify(payload) })

  beforeAll(async () => {
    const { data: inst } = await db.from('institutions').select('id').limit(1).single()
    const { data, error } = await db.from('business_deposit_accounts')
      .insert({
        institution_id: inst!.id, product_name: 'IT Reviews', product_type: 'checking', application_url: `/go/it/${slug}`,
        insurance_type: 'fdic', entity_types_accepted: ['llc'], listing_slug: slug,
      })
      .select('id').single()
    if (error) throw error
    listingId = data.id
    const run = await db.from('verifier_runs').insert({ mode: 'report_only', status: 'done' }).select('id').single()
    if (run.error) throw run.error
    runId = run.data.id
  })
  afterAll(async () => {
    await db.from('business_deposit_accounts').delete().eq('id', listingId) // cascades to fact_checks and reviews
    await db.from('verifier_runs').delete().eq('id', runId)
  })

  async function seed(opts: { amount: number; proposed: boolean }) {
    const { data: fee, error } = await db.from('business_deposit_fees')
      .insert({ listing_id: listingId, fee_type: 'other', description: 'it fee', amount: opts.amount }).select('id').single()
    if (error) throw error
    const fc = await db.from('fact_checks').insert({
      listing_id: listingId, entity: 'fee', entity_id: fee.id, slot: 'amount', state: 'changed', stored_value: String(opts.amount),
      found_value: '12', quote: '$12', last_run_id: runId,
    }).select('id').single()
    if (fc.error) throw fc.error
    const rv = await db.from('verification_reviews').insert({
      listing_id: listingId, fact_check_id: fc.data.id, run_id: runId, kind: 'value_changed', resource: 'fees', row_id: fee.id,
      reason: 'it', fingerprint: `it-${rand()}`,
      proposed_call: opts.proposed
        ? { method: 'PUT', path: `/v1/listings/${listingId}/fees/${fee.id}`, body: { amount: 12 }, expect: { amount: opts.amount } }
        : null,
      evidence: { facts: [{ entity: 'fee', entity_id: fee.id, slot: 'amount', fingerprint: 'fp-it' }] },
    }).select('id').single()
    if (rv.error) throw rv.error
    return { feeId: fee.id as string, reviewId: rv.data.id as string }
  }

  it('accept stores the sticky fact decision, and the review leaves the open queue', async () => {
    const { feeId, reviewId } = await seed({ amount: 10, proposed: false })
    const open = await j(await api(`?listing_id=${listingId}`))
    expect(open.data.map((r: any) => r.id)).toContain(reviewId)
    expect(open.data[0]).toMatchObject({ listing_slug: slug, product_name: 'IT Reviews' })
    expect(open.data.find((r: any) => r.id === reviewId).fact_check).toMatchObject({ stored_value: '10', found_value: '12' })

    const res = await w(`/${reviewId}/decision`, { action: 'accept', note: 'branch price' })
    expect(res.status, await res.clone().text()).toBe(200)
    const fc = (await db.from('fact_checks').select('decision, decision_fingerprint, decision_note, decided_by, decided_at').eq('entity_id', feeId).single()).data!
    expect(fc).toMatchObject({ decision: 'accepted', decision_fingerprint: 'fp-it', decision_note: 'branch price', decided_by: 'token:integration-test-reviews-write' })
    expect(fc.decided_at).toBeTruthy()
    expect((await db.from('verification_reviews').select('state').eq('id', reviewId).single()).data!.state).toBe('accepted')
    expect((await w(`/${reviewId}/decision`, { action: 'accept' })).status).toBe(409)
    expect((await j(await api(`?listing_id=${listingId}&state=accepted`))).data.map((r: any) => r.id)).toContain(reviewId)
  })

  it('apply changes the fee with its expect and is audited; a stale expect is a 409 that leaves the review open', async () => {
    const ok = await seed({ amount: 10, proposed: true })
    const res = await w(`/${ok.reviewId}/decision`, { action: 'apply' })
    expect(res.status, await res.clone().text()).toBe(200)
    expect((await db.from('business_deposit_fees').select('amount').eq('id', ok.feeId).single()).data!.amount).toBe(12)
    expect((await db.from('verification_reviews').select('state').eq('id', ok.reviewId).single()).data!.state).toBe('applied')
    const audit = (await db.from('listing_audits').select('action, actor_email, after_values').eq('listing_id', listingId).eq('action', 'updated')).data!
    expect(audit.some((a) => a.actor_email === 'token:integration-test-reviews-write' && (a.after_values as any).fields?.amount === 12)).toBe(true)

    const stale = await seed({ amount: 10, proposed: true })
    await db.from('business_deposit_fees').update({ amount: 11 }).eq('id', stale.feeId)
    expect((await w(`/${stale.reviewId}/decision`, { action: 'apply' })).status).toBe(409)
    expect((await db.from('verification_reviews').select('state').eq('id', stale.reviewId).single()).data!.state).toBe('open')
    expect((await db.from('business_deposit_fees').select('amount').eq('id', stale.feeId).single()).data!.amount).toBe(11)
  })

  it('bulk dismisses the open reviews of one listing and kind', async () => {
    await seed({ amount: 20, proposed: false })
    const res = await w('/bulk', { listing_id: listingId, kind: 'value_changed', action: 'dismiss', note: 'bulk' })
    expect(res.status, await res.clone().text()).toBe(200)
    expect((await j(res)).data).toMatchObject({ decided: expect.any(Number), skipped: [] })
    const left = await db.from('verification_reviews').select('id').eq('listing_id', listingId).eq('state', 'open')
    expect(left.data).toHaveLength(0)
  })
})
