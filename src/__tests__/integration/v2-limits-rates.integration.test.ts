import { describe, it, expect, vi } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})
// No vi.mock('../../lib/supabase'): real database, like the sibling suites.

import { mcpOk, rest, K } from './v2-helpers'

const list = (args: Record<string, unknown>) => mcpOk('list_business_checking', { ...args, limit: 20 }).then((r) => r.data)
const listing = (args: Record<string, unknown>) => mcpOk('get_listing', args).then((r) => r.data)

// Proves (bancadia-db migration 127): the limits field and section, rates trimmed by apy_min and expected_balance_usd,
// and the balance_usd alias. Assertions hold on shapes and on bluevine's stored 7,500 cash-deposit limit, not on totals.
describe('v2 limits and rates on real listings', () => {
  it('fields=[limits] returns a flat limit-key object for a listing with stored limits', async () => {
    const d = await list({ fields: ['limits'] })
    const bv = d.rows.find((r: any) => r.listing_slug === K.bluevine)
    expect(bv.limits).toMatchObject({ monthly_cash_deposit_limit_usd: 7500 })
    for (const v of Object.values(bv.limits)) expect(typeof v === 'number' || v === 'unlimited').toBe(true)
    for (const r of d.rows) expect(r.limits === undefined || Object.keys(r.limits).length > 0).toBe(true)
  })

  it('get_listing sections=[limits] returns {plan, limits} scopes and detail_has counts them', async () => {
    const d = await listing({ slugs: [K.bluevine], sections: ['limits'] })
    const l = d.listings[0]
    expect(Array.isArray(l.limits)).toBe(true)
    for (const s of l.limits) expect(s).toMatchObject({ plan: expect.any(String), limits: expect.any(Object) })
    expect(l.limits.some((s: any) => s.limits.monthly_cash_deposit_limit_usd === 7500)).toBe(true)
    expect((await listing({ slugs: [K.bluevine] })).listings[0].detail_has.some((h: string) => h.startsWith('limits:'))).toBe(true)
  })

  it('apy_min + expected_balance_usd keeps only qualifying rates and counts the rest in rates_not_matched', async () => {
    const apyMin = 0.02
    const balance = 5000
    const d = await list({ apy_min: apyMin, expected_balance_usd: balance })
    expect(d.rows.length).toBeGreaterThan(0)
    for (const r of d.rows) {
      for (const x of r.rates ?? []) {
        expect(x.apy).toBeGreaterThanOrEqual(apyMin)
        expect(x.min_balance ?? 0).toBeLessThanOrEqual(balance)
      }
      const mp = r.matched_plan
      if (mp?.apy !== undefined) expect(mp.apy).toBeGreaterThanOrEqual(apyMin)
      if (mp?.min_balance !== undefined) expect(mp.min_balance).toBeLessThanOrEqual(balance)
      const all = (await listing({ slugs: [r.listing_slug], sections: ['rates'] })).listings[0].rates ?? []
      expect((r.rates ?? []).length + (r.rates_not_matched ?? 0)).toBe(all.length)
      if (r.rates_not_matched !== undefined) expect(r.rates_not_matched).toBeGreaterThan(0)
    }
  })

  // runs on dev in CI too, so it asserts the ordering rule on whatever listings are there
  it('with apy_min, every account-native rate match ranks before every linked one, also under apy_max_desc', async () => {
    for (const sort of [undefined, 'apy_max_desc']) {
      const d = await list({ apy_min: 0.001, sort })
      const native = d.rows.map((r: any) => ['checking', 'sub_account'].includes(r.matched_plan.earned_in))
      expect(native).toContain(true)
      expect(native).toContain(false) // both kinds present, or the order proves nothing
      expect(native.lastIndexOf(true)).toBeLessThan(native.indexOf(false))
    }
  })

  it('REST balance_usd is the old name of expected_balance_usd', async () => {
    const a = await rest('/business-checking-listings?apy_min=0.02&balance_usd=5000&limit=20')
    const b = await rest('/business-checking-listings?apy_min=0.02&expected_balance_usd=5000&limit=20')
    expect(a.status).toBe(200)
    expect(a.body.meta.total_matches).toBe(b.body.meta.total_matches)
    const bad = await rest('/business-checking-listings?nope=1')
    expect(bad.status).toBe(400)
    expect(JSON.stringify(bad.body)).not.toMatch(/(^|[ ,:'"])balance_usd/)
  })
})
