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

// Writes an active throwaway listing, so local only (CI points at the shared dev project).
const LOCAL = ['127.0.0.1', 'localhost'].includes(new URL(env.SUPABASE_URL).hostname)

// No real listing comes near BIG, so only the throwaway listing can match.
const BIG = 900_000_000
const DAILY = 'daily_check_deposit_limit_usd'
const MONTHLY = 'monthly_check_deposit_limit_usd'
const ACH = 'daily_ach_send_limit_usd'
const WIRES = 'monthly_free_domestic_wire_count'

describe.runIf(LOCAL)('min_limits across plans (local database, throwaway listing)', () => {
  const slug = `it-limits-${crypto.randomUUID().slice(0, 12)}`
  let id: string

  const list = async (min_limits: Record<string, number>) => (await mcpOk('list_business_checking', { min_limits, limit: 20 })).data
  const mine = (d: any) => d.rows.find((r: any) => r.listing_slug === slug)
  const notOnRecord = (d: any) => (d.limits_not_on_record ?? []).find((x: any) => x.slug === slug)
  const values = (row: any) => Object.fromEntries(row.matched_limits.map((m: any) => [m.key, [m.value, m.plan]]))

  beforeAll(async () => {
    const { data: inst } = await db.from('institutions').select('id').limit(1).single()
    const account = await db
      .from('business_deposit_accounts')
      .insert({
        institution_id: inst!.id, product_name: 'IT Limits', product_type: 'checking', application_url: `/go/it/${slug}`,
        insurance_type: 'fdic', entity_types_accepted: ['llc'], listing_slug: slug, listing_status: 'active',
      })
      .select('id')
      .single()
    if (account.error) throw account.error
    id = account.data.id

    const plans = await db
      .from('business_deposit_plan_tiers')
      .insert([{ listing_id: id, plan_name: 'A', sort_order: 1, is_default: true }, { listing_id: id, plan_name: 'B', sort_order: 2, is_default: false }])
      .select('id, plan_name')
    if (plans.error) throw plans.error
    const plan = Object.fromEntries(plans.data.map((p) => [p.plan_name, p.id]))

    const row = { listing_id: id, category: 'cash_handling' as const }
    const features = await db.from('business_deposit_account_features').insert([
      { ...row, description: 'it daily on A', plan_tier_id: plan.A, limits: { [DAILY]: BIG } },
      { ...row, description: 'it monthly on B', plan_tier_id: plan.B, limits: { [MONTHLY]: BIG } },
      { ...row, description: 'it logins on A', plan_tier_id: plan.A, limits: { user_logins: 'unlimited' } },
      { ...row, description: 'it logins on B', plan_tier_id: plan.B, limits: { user_logins: 1 } },
      { ...row, description: 'it ach on every plan', limits: { [ACH]: 'unlimited', per_transaction_rtp_send_limit_usd: 5 } },
    ])
    if (features.error) throw features.error
    // one flag true, the other left unknown (NULL)
    const details = await db.from('business_checking_details').insert({ listing_id: id, multiple_user_logins_supported: true })
    if (details.error) throw details.error
    // separate insert: an old-style writer sends no limits column at all
    const old = await db.from('business_deposit_account_features')
      .insert({ ...row, description: 'it old-style wires', plan_tier_id: plan.B, limit_key: WIRES, value: BIG })
    if (old.error) throw old.error
  })

  afterAll(async () => {
    if (id) await db.from('business_deposit_accounts').delete().eq('id', id) // cascades
  })

  it('every requested limit must be met by one plan', async () => {
    expect(values(mine(await list({ [DAILY]: BIG })))).toEqual({ [DAILY]: [BIG, 'A'] })
    expect(values(mine(await list({ [MONTHLY]: BIG })))).toEqual({ [MONTHLY]: [BIG, 'B'] })
    const split = await list({ [DAILY]: BIG, [MONTHLY]: BIG })
    expect(mine(split)).toBeUndefined()
    // neither plan has both on record, so the answer is "unknown", not "no"
    expect(notOnRecord(split)).toMatchObject({ plan: 'A', missing: [MONTHLY] })
  })

  it('a row with no plan counts for every plan, and "unlimited" meets any number', async () => {
    const row = mine(await list({ [DAILY]: BIG, [ACH]: BIG }))
    expect(values(row)).toEqual({ [DAILY]: [BIG, 'A'], [ACH]: ['unlimited', 'all plans'] })
  })

  it('a stored value that falls short on every plan is a plain no', async () => {
    const d = await list({ per_transaction_rtp_send_limit_usd: BIG })
    expect(mine(d)).toBeUndefined()
    expect(notOnRecord(d)).toBeUndefined()
  })

  it('a limit nobody stored is reported with the missing key', async () => {
    const d = await list({ [DAILY]: BIG, weekly_check_deposit_limit_usd: 1 })
    expect(mine(d)).toBeUndefined()
    // daily is stored on plan A, so it is not reported as missing
    expect(notOnRecord(d)).toMatchObject({ plan: 'A', missing: ['weekly_check_deposit_limit_usd'] })
  })

  it('a row written the old way (value + limit_key) is searchable', async () => {
    expect(values(mine(await list({ [WIRES]: BIG })))).toEqual({ [WIRES]: [BIG, 'B'] })
  })

  it('REST gives the same match, "unlimited" and not-on-record answers', async () => {
    const hit = await rest(`/business-checking-listings?min_limits=${DAILY}:${BIG},${ACH}:${BIG}`)
    expect(hit.status).toBe(200)
    expect(hit.body.data.map((r: any) => r.listing_slug)).toEqual([slug])
    expect(hit.body.data[0].matched_limits.find((m: any) => m.key === ACH).value).toBe('unlimited')
    const miss = await rest(`/business-checking-listings?min_limits=${DAILY}:${BIG},weekly_check_deposit_limit_usd:1`)
    expect(miss.body.data).toEqual([])
    expect(miss.body.meta.limits_not_on_record.map((x: any) => x.slug)).toContain(slug)
  })

  it('user_logins: "unlimited" meets 5, a plan with 1 login does not meet 2', async () => {
    expect(values(mine(await list({ user_logins: 5 })))).toEqual({ user_logins: ['unlimited', 'A'] })
    expect(values(mine(await list({ [MONTHLY]: BIG, user_logins: 1 })))).toEqual({ [MONTHLY]: [BIG, 'B'], user_logins: [1, 'B'] })
    expect(mine(await list({ [MONTHLY]: BIG, user_logins: 2 }))).toBeUndefined()
    const hit = await rest(`/business-checking-listings?min_limits=user_logins:5,${DAILY}:${BIG}`)
    expect(hit.body.data.map((r: any) => r.listing_slug)).toEqual([slug])
    const miss = await rest(`/business-checking-listings?min_limits=user_logins:2,${MONTHLY}:${BIG}`)
    expect(miss.body.data).toEqual([])
  })

  it('a true login filter matches true and excludes unknown, the same on MCP and REST', async () => {
    for (const [filter, found] of [['multiple_user_logins_supported', true], ['role_based_permissions_supported', false]] as const) {
      const args = { [filter]: true, min_limits: { [DAILY]: BIG } }
      const d = (await mcpOk('list_business_checking', args)).data
      expect(Boolean(mine(d))).toBe(found)
      const r = await rest(`/business-checking-listings?${filter}=true&min_limits=${DAILY}:${BIG}`)
      expect(r.body.data.map((x: any) => x.listing_slug).includes(slug)).toBe(found) // real listings may match too
      if (!found) expect(d.excluded_by[filter]).toBeGreaterThan(0)
    }
  })

  it('get_listing returns the stored limits, "unlimited" included', async () => {
    const text = JSON.stringify((await mcpOk('get_listing', { slugs: [slug], sections: ['features'] })).data)
    expect(text).toContain(`"${ACH}":"unlimited"`)
    expect(text).toContain(`"${DAILY}":${BIG}`)
  })
})
