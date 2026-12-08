import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { env } from 'cloudflare:test'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

import { mcpOk, rest, db } from './v2-helpers'

// Writes active throwaway listings, so local only (CI points at the shared dev project, which may not have
// bancadia-db migration 121 yet).
const LOCAL = ['127.0.0.1', 'localhost'].includes(new URL(env.SUPABASE_URL).hostname)

// No real listing's numeric limit comes near BIG; real "unlimited" ones can still match.
const BIG = 900_000_000
const DAILY = 'daily_check_deposit_limit_usd'
const WEEKLY = 'weekly_check_deposit_limit_usd'

// Proves: price, limits, integrations and APY are judged on one plan; a fee waivable to $0 passes a cap with its
// condition; waivable matches order after outright ones unless a sort is given; a matched rate carries its condition
// (bancadia-db migration 122).
describe.runIf(LOCAL)('plan-aware list_business_checking (local database, throwaway listings)', () => {
  const tag = crypto.randomUUID().slice(0, 8)
  // P: plans Free $0, Mid $30 (waivable), Top $90 (no waiver). Q: no plans, $25, waivable. R: no plans, $25, fixed.
  const P = `it-plans-${tag}`
  const Q = `it-waivable-${tag}`
  const R = `it-fixed-${tag}`
  const T = `it-treasury-${tag}` // no plans; the rate is on a treasury row
  const ids: string[] = []

  const list = async (args: Record<string, unknown>) => (await mcpOk('list_business_checking', { ...args, limit: 20 })).data
  const row = (d: any, slug: string) => d.rows.find((r: any) => r.listing_slug === slug)
  const notOnRecord = (d: any, slug: string) => (d.limits_not_on_record ?? []).find((x: any) => x.slug === slug)

  beforeAll(async () => {
    const { data: inst } = await db.from('institutions').select('id').limit(1).single()
    const account = async (slug: string, monthly_fee: number) => {
      const { data, error } = await db
        .from('business_deposit_accounts')
        .insert({
          institution_id: inst!.id, product_name: `IT ${slug}`, product_type: 'checking', application_url: `/go/it/${slug}`,
          insurance_type: 'fdic', entity_types_accepted: ['llc'], listing_slug: slug, listing_status: 'active', monthly_fee,
        })
        .select('id')
        .single()
      if (error) throw error
      ids.push(data.id)
      return data.id as string
    }
    const p = await account(P, 0)
    const q = await account(Q, 25)
    const r = await account(R, 25)
    const t = await account(T, 0)

    const plans = await db
      .from('business_deposit_plan_tiers')
      .insert([
        { listing_id: p, plan_name: 'Free', sort_order: 1, monthly_fee: 0, is_default: true },
        { listing_id: p, plan_name: 'Mid', sort_order: 2, monthly_fee: 30, monthly_fee_waiver_condition: 'Keep $10,000 on deposit', is_default: false, apy: 0.92 },
        { listing_id: p, plan_name: 'Top', sort_order: 3, monthly_fee: 90, is_default: false, apy: 0.95,
          apy_condition: 'Keep $1M on deposit', apy_max_balance_eligible: 5_000_000 },
      ])
      .select('id, plan_name')
    if (plans.error) throw plans.error
    const plan = Object.fromEntries(plans.data.map((x) => [x.plan_name, x.id]))

    const row = { listing_id: p, category: 'cash_handling' as const }
    const features = await db.from('business_deposit_account_features').insert([
      { ...row, description: 'it daily on Free', plan_tier_id: plan.Free, limits: { [DAILY]: 5 } },
      { ...row, description: 'it daily on Mid', plan_tier_id: plan.Mid, limits: { [DAILY]: BIG - 1 } },
      { ...row, description: 'it daily and weekly on Top', plan_tier_id: plan.Top, limits: { [DAILY]: BIG, [WEEKLY]: BIG } },
    ])
    if (features.error) throw features.error
    const ns = await db.from('business_deposit_account_features')
      .insert({ ...row, description: 'it netsuite on Mid', plan_tier_id: plan.Mid }).select('id').single()
    if (ns.error) throw ns.error
    const link = await db.from('business_deposit_feature_integrations').insert({ feature_id: ns.data.id, integration_slug: 'netsuite' })
    if (link.error) throw link.error

    const fees = await db.from('business_deposit_fees').insert([
      { listing_id: q, fee_type: 'monthly_maintenance', description: 'it maintenance', amount: 25, waivable: true, waiver_condition: 'Keep $2,000 daily' },
      { listing_id: r, fee_type: 'monthly_maintenance', description: 'it maintenance', amount: 25, waivable: false },
    ])
    if (fees.error) throw fees.error
    // rates no real listing reaches
    const details = await db.from('business_checking_details').insert([
      { listing_id: p, apy_default: 0, apy_max: 0.95 },
      { listing_id: t, apy_default: 0, apy_max: 0.96 },
    ])
    if (details.error) throw details.error
    const treasury = await db.from('business_deposit_account_features').insert({
      listing_id: t, category: 'treasury_services', value: 0.96, value_unit: 'percent',
      description: 'it treasury for customers with $250K+ balance: yield up to 96%',
    })
    if (treasury.error) throw treasury.error
  })

  afterAll(async () => {
    if (ids.length) await db.from('business_deposit_accounts').delete().in('id', ids) // cascades
  })

  it('outright: a $0 plan passes a $0 cap and is named, with no condition', async () => {
    expect(row(await list({ monthly_fee_max: 0 }), P).matched_plan).toEqual({ plan: 'Free', monthly_fee: 0 })
  })

  it('conditional: a paid plan with a waiver passes, with its full condition; limits come from that plan', async () => {
    const r = row(await list({ monthly_fee_max: 0, min_limits: { [DAILY]: BIG - 1 } }), P)
    expect(r.matched_plan).toEqual({ plan: 'Mid', monthly_fee: 30, waiver_condition: 'Keep $10,000 on deposit' })
    expect(r.matched_limits).toEqual([{ key: DAILY, value: BIG - 1, unit: 'usd', plan: 'Mid' }])
  })

  it('no waiver: the only plan with the limit costs $90, so a $0 cap excludes the listing and it is not "unknown"', async () => {
    const d = await list({ monthly_fee_max: 0, min_limits: { [DAILY]: BIG } })
    expect(row(d, P)).toBeUndefined()
    expect(notOnRecord(d, P)).toBeUndefined()
    expect(row(await list({ min_limits: { [DAILY]: BIG } }), P).matched_plan).toEqual({ plan: 'Top', monthly_fee: 90 })
  })

  it('apy_min is judged on the same plan as the price cap', async () => {
    expect(row(await list({ monthly_fee_max: 0, apy_min: 0.95 }), P)).toBeUndefined()
    expect(row(await list({ monthly_fee_max: 0, apy_min: 0.92 }), P).matched_plan)
      .toEqual({ plan: 'Mid', monthly_fee: 30, waiver_condition: 'Keep $10,000 on deposit', apy: 0.92, apy_condition: 'not on record' })
  })

  it('the rate comes with the condition stored for that rate, and "not on record" when none is', async () => {
    // Mid's 0.92 has no condition stored (above). Top's comes from its plan tier, the balance cap included.
    expect(row(await list({ apy_min: 0.95 }), P).matched_plan)
      .toEqual({ plan: 'Top', monthly_fee: 90, apy: 0.95, apy_condition: 'Keep $1M on deposit; on balances up to $5,000,000' })
    // a paired treasury rate: the row that carries it states its terms
    expect(row(await list({ apy_min: 0.96 }), T).matched_plan).toEqual({
      plan: 'all plans', monthly_fee: 0, apy: 0.96, apy_condition: 'it treasury for customers with $250K+ balance: yield up to 96%',
    })
    // without apy_min there is no rate in matched_plan, so no condition
    expect(row(await list({ monthly_fee_max: 0 }), T).matched_plan).toEqual({ plan: 'all plans', monthly_fee: 0 })
  })

  it('a listing without plans: waivable through its maintenance fee row passes, a fixed fee does not', async () => {
    const d = await list({ monthly_fee_max: 0 })
    const q = row(d, Q)
    expect(q.matched_plan).toEqual({ plan: 'all plans', monthly_fee: 25, waiver_condition: 'Keep $2,000 daily' })
    expect(q.monthly_fee).toBe(25) // the row's own monthly_fee keeps its meaning
    expect(row(d, R)).toBeUndefined()
    expect(row(await list({ monthly_fee_max: -1 }), Q)).toBeUndefined() // a waived fee is $0, still above a negative cap
  })

  it('limit and integration on different plans do not combine', async () => {
    expect(row(await list({ integrations_any: ['netsuite'], min_limits: { [DAILY]: BIG } }), P)).toBeUndefined()
    const r = row(await list({ integrations_all: ['netsuite'] }), P)
    expect(r.matched_plan.plan).toBe('Mid')
    expect(r.matched.map((m: any) => m.plan)).toEqual(['Mid'])
  })

  it('ordering: without a sort, every outright match comes before every waivable one', async () => {
    const d = await list({ monthly_fee_max: 0 })
    const waivable = d.rows.map((r: any) => 'waiver_condition' in r.matched_plan)
    expect(waivable).toContain(true)
    expect(waivable.indexOf(true)).toBeGreaterThan(waivable.lastIndexOf(false))
  })

  it('an explicit sort wins over outright-first', async () => {
    const d = await list({ monthly_fee_max: 0, sort: 'monthly_fee_desc' })
    expect(d.rows[0].listing_slug).toBe(Q) // $25, the highest fee, though it only passes once waived
  })

  it('not on record with a price cap: only plans within the cap count', async () => {
    // Top stores the weekly limit but fails the cap, so the answer is "unknown" on Free, not a match or a no.
    const d = await list({ monthly_fee_max: 0, min_limits: { [WEEKLY]: 1 } })
    expect(row(d, P)).toBeUndefined()
    expect(notOnRecord(d, P)).toEqual({ slug: P, name: expect.any(String), plan: 'Free', missing: [WEEKLY] })
  })

  it('REST gives the same rows, plans and conditions as MCP', async () => {
    const m = await list({ monthly_fee_max: 0, min_limits: { [DAILY]: BIG - 1 } })
    const r = await rest(`/business-checking-listings?monthly_fee_max=0&min_limits=${DAILY}:${BIG - 1}&limit=20`)
    expect(r.status).toBe(200)
    const pick = (rows: any[]) => rows.map((x) => [x.listing_slug, x.matched_plan, x.matched_limits])
    expect(pick(r.body.data)).toEqual(pick(m.rows))
    expect(r.body.data.map((x: any) => x.listing_slug)).toContain(P)
    const ma = await list({ apy_min: 0.95 })
    const ra = await rest('/business-checking-listings?apy_min=0.95&limit=20')
    expect(pick(ra.body.data)).toEqual(pick(ma.rows))
    expect(ra.body.data.map((x: any) => x.matched_plan.apy_condition)).toContain('Keep $1M on deposit; on balances up to $5,000,000')
  })
})
