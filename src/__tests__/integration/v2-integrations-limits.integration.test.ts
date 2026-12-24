import { describe, it, expect, vi } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})
// No vi.mock('../../lib/supabase'): real local Supabase, like the sibling suites.

import { mcpOk, mcpErr, rpc, db, activeListings, expectTaggedUrl, K, planAware } from './v2-helpers'


const list = (args: Record<string, unknown> = {}) => mcpOk('list_business_checking', { limit: 20, ...args }).then((r) => r.data)
const slugs = (d: any) => d.rows.map((r: any) => r.listing_slug) as string[]

// The join table is the oracle: listing slugs (active checking) that have a feature row tagged with `integration`.
async function slugsWith(integration: string): Promise<Set<string>> {
  const act = new Map((await activeListings()).map((l) => [l.id, l.listing_slug]))
  const { data: joins } = await db.from('business_deposit_feature_integrations').select('feature_id, integration_slug').eq('integration_slug', integration)
  const ids = (joins ?? []).map((j) => j.feature_id)
  const { data: feats } = await db.from('business_deposit_account_features').select('id, listing_id').in('id', ids)
  return new Set((feats ?? []).map((f) => act.get(f.listing_id)).filter((s): s is string => !!s))
}

// Proves: integrations_any / integrations_all filter by the tagged join table (not by flags or text), aliases
// resolve, and results explain themselves with matched[] and possible_matches.
describe('v2 integrations filters', () => {
  it('integrations_any [quickbooks] equals the join-table cross-check', async () => {
    const expected = [...(await slugsWith('quickbooks'))].sort()
    expect(expected.length).toBeGreaterThan(5)
    const d = await list({ integrations_any: ['quickbooks'] })
    expect(slugs(d).sort()).toEqual(expected)
    expect(d.total_matches).toBe(expected.length)
  })

  it('integrations_any [quickbooks, gusto] is the union; integrations_all is the intersection', async () => {
    const [qb, gusto] = [await slugsWith('quickbooks'), await slugsWith('gusto')]
    const union = [...new Set([...qb, ...gusto])].sort()
    const inter = [...qb].filter((s) => gusto.has(s)).sort()
    expect(slugs(await list({ integrations_any: ['quickbooks', 'gusto'] })).sort()).toEqual(union)
    expect(slugs(await list({ integrations_all: ['quickbooks', 'gusto'] })).sort()).toEqual(inter)
    expect(inter.length).toBeGreaterThan(0)
    expect(inter.length).toBeLessThan(union.length)
  })

  it('alias qbo (any case) resolves to quickbooks', async () => {
    const qb = slugs(await list({ integrations_any: ['quickbooks'] })).sort()
    expect(slugs(await list({ integrations_any: ['qbo'] })).sort()).toEqual(qb)
    expect(slugs(await list({ integrations_any: ['QBO'] })).sort()).toEqual(qb)
    expect(slugs(await list({ integrations_any: ['QuickBooks Online'] })).sort()).toEqual(qb)
  })

  it('rows carry matched[] with integration, plan, note (<=100 chars) and an optional connection_method', async () => {
    const d = await list({ integrations_any: ['qbo'] })
    for (const row of d.rows) {
      expect(row.matched.length).toBeGreaterThan(0)
      for (const m of row.matched) {
        expect(m.integration).toBe('quickbooks')
        expect(typeof m.plan).toBe('string')
        expect(typeof m.note).toBe('string')
        expect(m.note.length).toBeLessThanOrEqual(100)
        if (m.connection_method !== undefined) expect(['native', 'third_party', 'file_export', 'none']).toContain(m.connection_method)
      }
    }
  })

  it('pinned facts: Relay QuickBooks is native on all plans; Found QuickBooks has no stated method', async () => {
    const d = await list({ integrations_any: ['quickbooks'] })
    const relay = d.rows.find((r: any) => r.listing_slug === K.relay).matched.find((m: any) => m.integration === 'quickbooks')
    expect(relay).toMatchObject({ connection_method: 'native', plan: 'all plans' })
    const found = d.rows.find((r: any) => r.listing_slug === K.found).matched.find((m: any) => m.integration === 'quickbooks')
    expect(found.plan).toBe('all plans')
    expect(found.connection_method).toBeUndefined()
  })

  it('possible_matches is present only with an integrations filter, equals the DB result, and lists banks not in rows', async () => {
    const plain = await list()
    expect('possible_matches' in plain).toBe(false)
    const d = await list({ integrations_any: ['wise'] })
    const direct = await rpc('list_business_checking', { p_filters: { integrations_any: ['wise'] }, p_limit: 20, p_offset: 0 })
    expect(Array.isArray(d.possible_matches)).toBe(true)
    expect(d.possible_matches.map(({ application_url, ...p }: any) => p)).toEqual(direct.possible_matches.map(({ application_url, ...p }: any) => p))
    expect(d.possible_matches.length).toBeGreaterThan(0) // banks mention Wise in untagged text
    for (const p of d.possible_matches) {
      expect(Object.keys(p).sort()).toEqual(['application_url', 'name', 'slug', 'snippet'])
      expect(slugs(d)).not.toContain(p.slug)
      expectTaggedUrl(p.application_url, 'mcp')
    }
    expect(d.possible_matches.length).toBeLessThanOrEqual(3)
  })

  it('integrations filter combines with a price cap on one plan (table cross-check)', async (ctx) => {
    if (!(await planAware())) ctx.skip()
    const { data: joins } = await db.from('business_deposit_feature_integrations').select('feature_id').eq('integration_slug', 'quickbooks')
    const { data: feats } = await db.from('business_deposit_account_features').select('listing_id, plan_tier_id').in('id', (joins ?? []).map((j) => j.feature_id))
    const { data: plans } = await db.from('business_deposit_plan_tiers').select('id, listing_id, monthly_fee, monthly_fee_waiver_condition')
    const { data: fees } = await db.from('business_deposit_fees').select('listing_id, waiver_condition').eq('fee_type', 'monthly_maintenance').is('plan_tier_id', null)
    // a plan passes a $0 cap when free or waivable; it has quickbooks when a feature on it, or on no plan, does
    const passes = (fee: number, waiver?: string | null) => Number(fee) <= 0 || !!waiver?.trim()
    const expected = (await activeListings()).filter((l) => {
      const hasQb = (plan: string | null) => (feats ?? []).some((f) => f.listing_id === l.id && (f.plan_tier_id === null || f.plan_tier_id === plan))
      const own = (plans ?? []).filter((p) => p.listing_id === l.id)
      if (own.length === 0) {
        const waiver = (fees ?? []).find((f) => f.listing_id === l.id && f.waiver_condition?.trim())?.waiver_condition
        return hasQb(null) && passes(l.monthly_fee, waiver)
      }
      return own.some((p) => hasQb(p.id) && passes(p.monthly_fee, p.monthly_fee_waiver_condition))
    }).map((l) => l.listing_slug).sort()
    expect(expected.length).toBeGreaterThan(0)
    expect(slugs(await list({ integrations_any: ['quickbooks'], monthly_fee_max: 0 })).sort()).toEqual(expected)
  })
})

// Proves: min_limits uses >= on any plan, reports the best qualifying value and its plan, and rejects unknown keys.
describe('v2 min_limits', () => {
  async function bestFor(key: string) {
    const act = new Map((await activeListings()).map((l) => [l.id, l.listing_slug]))
    const { data } = await db.from('business_deposit_account_features').select('listing_id, value, limit_key, limits').not('limits', 'is', null)
    const best = new Map<string, number>()
    for (const f of data ?? []) {
      const s = act.get(f.listing_id)
      const v = (f.limits as Record<string, unknown>)[key]
      if (s && typeof v === 'number') best.set(s, Math.max(best.get(s) ?? 0, v))
    }
    return best
  }
  const bestSubAccounts = () => bestFor('sub_accounts')

  it('sub_accounts >= 12 matches exactly the listings whose best sub_accounts value is >= 12 (table cross-check)', async () => {
    const best = await bestSubAccounts()
    const expected = [...best].filter(([, v]) => v >= 12).map(([s]) => s).sort()
    const d = await list({ min_limits: { sub_accounts: 12 } })
    expect(slugs(d).sort()).toEqual(expected)
    for (const row of d.rows) {
      const ml = row.matched_limits.find((x: any) => x.key === 'sub_accounts')
      expect(ml.value).toBeGreaterThanOrEqual(12)
      expect(ml.value).toBeLessThanOrEqual(best.get(row.listing_slug)!)
      expect(typeof ml.plan).toBe('string')
    }
  })

  it('pinned values: Found 20 (all plans), Bluevine 50 (Premier), Mercury 100', async () => {
    const d = await list({ min_limits: { sub_accounts: 12 } })
    const ml = (s: string) => d.rows.find((r: any) => r.listing_slug === s).matched_limits[0]
    expect(ml(K.found)).toMatchObject({ key: 'sub_accounts', value: 20, unit: 'count', plan: 'all plans' })
    expect(ml(K.bluevine)).toMatchObject({ value: 50, plan: 'Premier' })
    expect(ml(K.mercury).value).toBe(100)
  })

  it('pinned, one plan: Relay reports its cheapest plan with 12 sub-accounts, and its 50 is not free', async (ctx) => {
    if (!(await planAware())) ctx.skip()
    const row = (await list({ min_limits: { sub_accounts: 12 } })).rows.find((r: any) => r.listing_slug === K.relay)
    expect(row.matched_plan).toEqual({ plan: 'Starter', monthly_fee: 0 })
    expect(row.matched_limits[0]).toMatchObject({ value: 20, plan: 'Starter' })
    // only Scale ($90, no waiver) has 50
    expect(slugs(await list({ min_limits: { sub_accounts: 50 } }))).toContain(K.relay)
    expect(slugs(await list({ monthly_fee_max: 0, min_limits: { sub_accounts: 50 } }))).not.toContain(K.relay)
  })

  it('has >= semantics: a threshold equal to a stored value still matches it, one above does not', async () => {
    expect(slugs(await list({ min_limits: { sub_accounts: 50 } }))).toEqual(expect.arrayContaining([K.bluevine, K.relay, K.mercury]))
    const above = slugs(await list({ min_limits: { sub_accounts: 51 } }))
    expect(above).toContain(K.mercury)
    expect(above).not.toContain(K.bluevine)
    expect(above).not.toContain(K.relay)
    // above every stored number only "unlimited" listings match (it satisfies any threshold)
    const act = new Set((await activeListings()).map((l) => l.id))
    const { data: feats } = await db.from('business_deposit_account_features').select('listing_id, limits').not('limits', 'is', null)
    const vals = (feats ?? []).filter((f) => act.has(f.listing_id)).map((f) => ({ id: f.listing_id, v: (f.limits as Record<string, unknown>)?.sub_accounts }))
    const max = Math.max(0, ...vals.map((x) => x.v).filter((v): v is number => typeof v === 'number'))
    const unlimited = new Set(vals.filter((x) => x.v === 'unlimited').map((x) => x.id))
    expect((await list({ min_limits: { sub_accounts: max + 1 } })).total_matches).toBe(unlimited.size)
  })

  it('keys are case-insensitive and all keys must match', async () => {
    const both = await list({ min_limits: { SUB_ACCOUNTS: 12, monthly_free_cash_deposit_usd: 5000 } })
    const subs = slugs(await list({ min_limits: { sub_accounts: 12 } }))
    const cash = slugs(await list({ min_limits: { monthly_free_cash_deposit_usd: 5000 } }))
    expect(slugs(both).sort()).toEqual(subs.filter((s) => cash.includes(s)).sort())
  })

  it('per_transaction_rtp_send_limit_usd matches exactly the listings whose best RTP send cap is >= the threshold (table cross-check)', async () => {
    const best = await bestFor('per_transaction_rtp_send_limit_usd')
    expect(best.size).toBeGreaterThan(0)
    for (const t of [100000, 350000, 350001]) {
      const expected = [...best].filter(([, v]) => v >= t).map(([s]) => s).sort()
      expect(slugs(await list({ min_limits: { per_transaction_rtp_send_limit_usd: t } })).sort()).toEqual(expected)
    }
  })

  it('pinned: Ramp RTP send cap is 1000000 (all plans); one dollar above excludes it', async () => {
    const d = await list({ min_limits: { per_transaction_rtp_send_limit_usd: 1000000 } })
    const ramp = d.rows.find((r: any) => r.listing_slug === 'ramp-business-checking')
    expect(ramp.matched_limits[0]).toMatchObject({ key: 'per_transaction_rtp_send_limit_usd', value: 1000000, unit: 'usd', plan: 'all plans' })
    expect(slugs(await list({ min_limits: { per_transaction_rtp_send_limit_usd: 1000001 } }))).not.toContain('ramp-business-checking')
  })

  it.each([
    ['free_wires', 'monthly_free_domestic_wire_count'],
    ['monthly_cash_limit_usd', 'monthly_cash_deposit_limit_usd'],
    ['rtp_send_limit_usd', 'per_transaction_rtp_send_limit_usd'],
    ['free_cash_deposit_usd', 'monthly_free_cash_deposit_usd'],
  ])('the old key %s answers exactly like %s', async (old, key) => {
    const answer = async (k: string) => {
      const d = await list({ min_limits: { [k]: 1 } })
      return { rows: d.rows.map((r: any) => [r.listing_slug, r.matched_limits]), missing: d.limits_not_on_record }
    }
    expect(await answer(old)).toEqual(await answer(key))
  })

  it('a listing with nothing stored for a key is reported as not on record, not as a match', async () => {
    const d = await list({ min_limits: { per_transaction_rtp_send_limit_usd: 1 } })
    const missing = d.limits_not_on_record.map((x: any) => x.slug)
    expect(missing.length).toBeGreaterThan(0)
    expect(missing).not.toContain('ramp-business-checking')
    for (const s of slugs(d)) expect(missing).not.toContain(s)
  })

  it('an unknown key is an invalid-params error listing the valid keys', async () => {
    const e = await mcpErr('list_business_checking', { min_limits: { nope: 1 } })
    expect(e.code).toBe(-32602)
    expect(e.message).toMatch(/sub_accounts/)
  })
})
