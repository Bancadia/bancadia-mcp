import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

import { env } from 'cloudflare:test'
import { db, mcpOk, rest, type Json } from './v2-helpers'

// Local only: writes a throwaway credit union (bancadia-db 138) and removes it.
const LOCAL = ['127.0.0.1', 'localhost'].includes(new URL(env.SUPABASE_URL).hostname)
const slug = `it-membership-${crypto.randomUUID().slice(0, 8)}`
const TEXT = 'Open to IT fixtures only.'
const name = `IT Credit Union ${slug}`

describe.runIf(LOCAL)('membership_eligibility is returned wherever a listing is', () => {
  let institutionId = ''
  const expected = new Map<string, string | undefined>()
  beforeAll(async () => {
    const inst = await db.from('institutions').insert({ name, institution_type: 'credit_union', membership_eligibility: TEXT }).select('id').single()
    if (inst.error) throw inst.error
    institutionId = inst.data.id
    const acct = await db.from('business_deposit_accounts').insert({
      institution_id: institutionId, product_name: 'IT Membership', product_type: 'checking', listing_status: 'active',
      listing_slug: slug, application_url: `/go/it/${slug}`, insurance_type: 'ncua', entity_types_accepted: ['llc'], monthly_fee: 0,
    }).select('id').single()
    if (acct.error) throw acct.error
    const fee = await db.from('business_deposit_fees').insert({ listing_id: acct.data.id, fee_type: 'other', description: 'zzmembership fee', amount: 1 })
    if (fee.error) throw fee.error
    const all = await db.from('business_deposit_accounts').select('listing_slug, institutions(membership_eligibility)')
    if (all.error) throw all.error
    for (const r of all.data as Json[]) expected.set(r.listing_slug, r.institutions.membership_eligibility ?? undefined)
  })
  afterAll(async () => {
    await db.from('business_deposit_accounts').delete().eq('listing_slug', slug)
    await db.from('institutions').delete().eq('id', institutionId)
  })

  // every object for the throwaway slug, at any depth, carries the text; every other listing matches its institution
  const check = (payload: Json) => {
    const found: Json[] = []
    const walk = (v: Json) => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') {
        const s = v.listing_slug ?? v.slug
        if (s) found.push(v)
        Object.values(v).forEach(walk)
      }
    }
    walk(payload)
    expect(found.some((o) => (o.listing_slug ?? o.slug) === slug)).toBe(true)
    for (const o of found) expect(o.membership_eligibility).toBe(expected.get(o.listing_slug ?? o.slug))
  }

  it('MCP tools', async () => {
    check((await mcpOk('list_business_checking', { limit: 20 })).data.rows)
    check((await mcpOk('list_business_checking', { limit: 20, fields: ['monthly_fee'] })).data.rows)
    check((await mcpOk('list_business_checking', { fields: ['membership_eligibility'], limit: 20 })).data.rows)
    check((await mcpOk('list_business_checking', { limit: 1, entity_types_accepted: ['llc'] })).data.matches_overview)
    check((await mcpOk('get_listing', { slugs: [slug] })).data.listings)
    for (const s of ['summary', 'tiers', 'rates', 'fees', 'features', 'promotions', 'limits'])
      check((await mcpOk('get_listing', { slugs: [slug], sections: [s] })).data.listings)
    check((await mcpOk('search_facts', { query: 'zzmembership' })).data.hits)
    check((await mcpOk('search_facts', { query: 'nothingmatchesthis', slugs: [slug] })).data.no_match)
    check((await mcpOk('fees_by_type', { fee_types: ['other'], slugs: [slug] })).data)
  })

  it('REST', async () => {
    const L = '/business-checking-listings'
    check((await rest(L)).body.data)
    check((await rest(`${L}/${slug}`)).body.data)
    check((await rest(`${L}/-/facts?query=zzmembership`)).body.data)
    check((await rest(`${L}/-/fees?fee_types=other&slugs=${slug}`)).body.data)
    for (const s of ['fees', 'features', 'promotions', 'plans', 'rates'])
      check((await rest(`${L}/${slug}/${s}`)).body.meta.listing)
  })

  it('the database requires it for credit unions and rejects blank text', async () => {
    for (const bad of [{ institution_type: 'credit_union' as const }, { institution_type: 'neobank' as const, membership_eligibility: ' \n' }]) {
      const r = await db.from('institutions').insert({ name: `${name} bad`, ...bad })
      expect(r.error?.code).toBe('23514')
    }
  })
})
