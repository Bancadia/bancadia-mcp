import { describe, it, expect, vi, beforeEach } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'

vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(),
}))

vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return {
      limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }),
    }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})

vi.mock('../lib/supabase', () => ({
  createSupabaseClient: vi.fn(),
}))

import app from '../index'
import { createSupabaseClient } from '../lib/supabase'
import { mockRedis, mockAnalyticsTables, withSession, TEST_SESSION_ID, TEST_DEVELOPER_ID } from './helpers'

function post(body: object) {
  return new Request('http://localhost/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk_test_token',
      ...withSession(),
    },
    body: JSON.stringify(body),
  })
}

function mockQueryChain(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {}
  const methods = ['select', 'eq', 'neq', 'gte', 'lte', 'order', 'is', 'limit']
  for (const m of methods) chain[m] = vi.fn().mockReturnValue(chain)
  chain['then'] = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return chain
}

const sampleListing = {
  id: 'listing-uuid-2',
  institution_id: 'institution-uuid-2',
  listing_slug: 'found-business-checking',
  product_name: 'Found Business Checking',
  monthly_fee: 0,
  monthly_fee_waiver_condition: null,
  minimum_opening_deposit: 0,
  entity_types_accepted: ['llc', 'sole_prop'],
  available_states: ['ALL'],
  insurance_type: 'fdic',
  deposit_insurance_limit: 250000,
  deposit_insurance_extended: true,
  deposit_insurance_extended_limit: 3000000,
  application_url: '/go/found/business-checking',
  last_modified: '2026-01-01',
  last_verified: '2026-01-02T00:00:00Z',
  is_verified: true,
  listing_status: 'active',
  institutions: {
    name: 'Found',
    display_name: 'Found',
    website_url: 'https://found.com',
    logo_url: 'https://found.com/logo.png',
    institution_type: 'fintech',
    support_email: 'support@found.com',
  },
  business_checking_details: {
    free_transactions_per_month: 100,
    cash_deposit_available: false,
    cash_deposit_fee_per_100: null,
    monthly_cash_deposit_limit: null,
    sub_accounts_supported: false,
    rtp_supported: false,
    rtp_network: 'none',
    accounting_integration_available: true,
    tax_integration_available: true,
    expense_integration_available: false,
    interest_bearing: false,
    apy_max: null,
    apy_default: null,
    apy_tiers: null,
    outgoing_domestic_wire_fee: 20,
    incoming_domestic_wire_fee: 0,
    outgoing_international_wire_fee: null,
    incoming_international_wire_fee: null,
    multicurrency_support: false,
    free_domestic_wires_per_month: 0,
    per_transaction_fee_after_limit: null,
    atm_fee_reimbursement: false,
    atm_fee_reimbursement_limit: null,
    atm_network: null,
    overdraft_protection_available: false,
    overdraft_line_of_credit_available: false,
    daily_debit_limit: null,
    ach_debit_block_available: false,
    positive_pay_available: false,
    remote_deposit_capture: false,
    bill_pay_available: false,
    check_writing_available: false,
    corporate_card_available: false,
    virtual_cards_available: false,
    physical_debit_card_available: true,
  },
  business_deposit_plan_tiers: [
    {
      id: 'tier-standard',
      plan_name: 'Standard',
      monthly_fee: 0,
      monthly_fee_waiver_condition: null,
      apy: 0.013,
      apy_max_balance_eligible: 250000,
      apy_condition: null,
      is_default: true,
      sort_order: 0,
    },
    {
      id: 'tier-premier',
      plan_name: 'Premier',
      monthly_fee: 95,
      monthly_fee_waiver_condition: 'Waived with $100,000 average daily balance',
      apy: 0.03,
      apy_max_balance_eligible: null,
      apy_condition: null,
      is_default: false,
      sort_order: 1,
    },
  ],
  business_deposit_promotions: [
    {
      bonus_amount: 300,
      condition_description: 'Receive $2,500+ in deposits within 90 days of account opening',
      minimum_deposit: 2500,
      expiry_date: null,
      promo_url: 'https://found.com/promo',
    },
  ],
  business_deposit_fees: [
    {
      fee_type: 'overdraft',
      amount: 35,
      fee_unit: 'per_transaction',
      fee_min_amount: null,
      fee_max_amount: null,
      amount_description: null,
      eligibility_criteria: null,
      tiers: null,
      waivable: false,
      waiver_condition: null,
      plan_tier_id: null,
    },
    {
      fee_type: 'wire_domestic_outgoing',
      amount: 20,
      amount_description: null,
      eligibility_criteria: null,
      tiers: null,
      waivable: true,
      waiver_condition: 'Waived with Pro plan',
      plan_tier_id: null,
    },
    {
      fee_type: 'excess_transaction',
      amount: 25,
      fee_unit: 'percent',
      fee_min_amount: 1,
      fee_max_amount: 50,
      amount_description: null,
      eligibility_criteria: null,
      tiers: null,
      waivable: true,
      waiver_condition: null,
      plan_tier_id: 'tier-premier',
    },
  ],
  business_deposit_account_features: [
    {
      category: 'fraud_protection',
      description: 'Instant card freeze',
      value: null,
      sort_order: 2,
      plan_tier_id: null,
    },
    {
      category: 'cash_handling',
      description: 'Free cash deposits up to $2,000/mo',
      value: 2000,
      value_unit: 'usd',
      sort_order: 1,
      plan_tier_id: null,
    },
    {
      category: 'account_management',
      description: 'Maximum number of sub-accounts included with this plan.',
      value: 3,
      value_unit: 'count',
      sort_order: 3,
      plan_tier_id: 'tier-standard',
    },
    {
      category: 'account_management',
      description: 'Maximum number of sub-accounts included with this plan.',
      value: 10,
      value_unit: 'count',
      sort_order: 3,
      plan_tier_id: 'tier-premier',
    },
  ],
}

// Real-DB coverage for "does the handler talk to Supabase correctly" now
// lives in
// src/__tests__/integration/get-business-checking-listing.integration.test.ts
// (slug lookup, unknown-slug empty array, listing_id as a real FK target,
// target-segment embed presence, query_match_events). What stays mocked
// here is the plan-tier-scoped fees/features splitting logic
// (general_fees/general_features vs. per-tier, sort_order, the flat-column
// fee-type exclusion) — genuine handler transformation logic, not Supabase
// call fidelity, and more precisely verifiable with a fully-controlled
// fixture than by asserting against whichever real institutions happen to
// have multi-tier plans in the seeded onboarding-script data.
describe('get_business_checking_listing handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRedis()
  })

  it('returns the matching listing with general fees/features, tier-scoped fees/features, and promotions', async () => {
    const chain = mockQueryChain({ data: [sampleListing], error: null })
    vi.mocked(createSupabaseClient).mockReturnValue({
      from: vi.fn().mockReturnValue(chain),
    } as unknown as ReturnType<typeof createSupabaseClient>)

    const request = post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_business_checking_listing', arguments: { listing_slug: 'found-business-checking' } },
    })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
    const body = await response.json<{ result: { content: Array<{ text: string }> } }>()
    const results = JSON.parse(body.result.content[0].text)
    expect(results.length).toBe(1)

    const item = results[0]
    expect(item.listing_slug).toBe('found-business-checking')
    expect(item.institution_name).toBe('Found')
    expect(item.application_url).toMatch(
      /^https:\/\/bancadia\.com\/go\/found\/business-checking\?src=mcp&qr=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )

    // wire_domestic_outgoing is covered by the flat outgoing_domestic_wire_fee
    // column and must not also appear in general_fees (Decision 3).
    expect(item.general_fees).toHaveLength(1)
    expect(item.general_fees[0].fee_type).toBe('overdraft')
    expect(item.general_fees[0].amount).toBe(35)
    expect(item.general_fees[0].fee_unit).toBe('per_transaction')
    expect(item.general_features[0].value_unit).toBe('usd')
    expect(item.general_fees.some((f: { fee_type: string }) => f.fee_type === 'wire_domestic_outgoing')).toBe(false)

    // sorted by sort_order, tier-scoped features excluded
    expect(item.general_features).toHaveLength(2)
    expect(item.general_features[0].description).toBe('Free cash deposits up to $2,000/mo')
    expect(item.general_features[1].description).toBe('Instant card freeze')

    // plan tiers, in sort order, each carrying only its own fees/features
    expect(item.plan_tiers).toHaveLength(2)
    expect(item.plan_tiers[0].plan_name).toBe('Standard')
    expect(item.plan_tiers[0].id).toBeUndefined()
    expect(item.plan_tiers[0].features).toEqual([
      { category: 'account_management', description: 'Maximum number of sub-accounts included with this plan.', value: 3, value_unit: 'count' },
    ])
    expect(item.plan_tiers[0].fees).toEqual([])

    expect(item.plan_tiers[1].plan_name).toBe('Premier')
    expect(item.plan_tiers[1].features).toEqual([
      { category: 'account_management', description: 'Maximum number of sub-accounts included with this plan.', value: 10, value_unit: 'count' },
    ])
    expect(item.plan_tiers[1].fees).toHaveLength(1)
    expect(item.plan_tiers[1].fees[0].fee_type).toBe('excess_transaction')
    expect(item.plan_tiers[1].fees[0]).toMatchObject({ amount: 25, fee_unit: 'percent', fee_min_amount: 1, fee_max_amount: 50 })

    // promotions returned and mapped
    expect(item.promotions).toHaveLength(1)
    expect(item.promotions[0].bonus_amount).toBe(300)
    expect(item.promotions[0].condition_description).toBe(
      'Receive $2,500+ in deposits within 90 days of account opening'
    )
  })

  // "returns [] for an unknown slug" is now covered against a real local
  // Supabase instance by
  // src/__tests__/integration/get-business-checking-listing.integration.test.ts.

  it('rejects a missing listing_slug with -32602 before querying listings, logging it as invalid_args', async () => {
    const chain = mockQueryChain({ data: [sampleListing], error: null })
    const { from, eventInsert } = mockAnalyticsTables(chain)
    vi.mocked(createSupabaseClient).mockReturnValue({ from } as unknown as ReturnType<typeof createSupabaseClient>)

    const request = post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_business_checking_listing', arguments: {} },
    })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    const body = await response.json<{ error: { code: number; message: string } }>()
    expect(body.error.code).toBe(-32602)
    expect(body.error.message).toContain('listing_slug')
    expect(from).not.toHaveBeenCalledWith('business_deposit_accounts')
    expect(eventInsert).toHaveBeenCalledWith(
      expect.objectContaining({ tool_name: 'get_business_checking_listing', status: 'invalid_args', query_filters: {} })
    )
  })

  it('returns JSON-RPC -32603 (not an empty result) when the database query fails', async () => {
    const chain = mockQueryChain({ data: null, error: { message: 'relation "x" does not exist' } })
    vi.mocked(createSupabaseClient).mockReturnValue({
      from: vi.fn().mockReturnValue(chain),
    } as unknown as ReturnType<typeof createSupabaseClient>)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const request = post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_business_checking_listing', arguments: { listing_slug: 'found-business-checking' } },
    })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    const body = await response.json<{ result?: unknown; error: { code: number; message: string } }>()
    expect(body.result).toBeUndefined()
    expect(body.error.code).toBe(-32603)
    // Database internals stay in the logs, never in the response.
    expect(body.error.message).not.toContain('relation')
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('fire-and-forget records a query_events row and a single query_match_events row for a detail lookup', async () => {
    const queryChain = mockQueryChain({ data: [sampleListing], error: null })
    const { from, eventInsert, matchInsert: insertMock } = mockAnalyticsTables(queryChain)
    vi.mocked(createSupabaseClient).mockReturnValue({
      from,
    } as unknown as ReturnType<typeof createSupabaseClient>)

    const request = post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_business_checking_listing', arguments: { listing_slug: 'found-business-checking' } },
    })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
    const body = await response.json<{ result: { content: Array<{ text: string }> } }>()
    const results = JSON.parse(body.result.content[0].text)
    expect(results[0]).not.toHaveProperty('id')
    expect(results[0]).not.toHaveProperty('institution_id')

    expect(eventInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        tool_name: 'get_business_checking_listing',
        developer_id: TEST_DEVELOPER_ID,
        session_id: TEST_SESSION_ID,
        status: 'ok',
        result_count: 1,
        query_filters: { listing_slug: 'found-business-checking' },
      })
    )
    const requestId = eventInsert.mock.calls[0][0].request_id as string
    expect(insertMock).toHaveBeenCalledWith([
      {
        request_id: requestId,
        listing_id: 'listing-uuid-2',
        institution_id: 'institution-uuid-2',
        listing_slug: 'found-business-checking',
        result_rank: 1,
      },
    ])

    // qr on the returned application_url is the logged request_id.
    expect(results[0].application_url).toBe(`https://bancadia.com/go/found/business-checking?src=mcp&qr=${requestId}`)
  })

  it('logs an unknown slug as a zero-result query_events row, with no match rows', async () => {
    const queryChain = mockQueryChain({ data: [], error: null })
    const { from, eventInsert, matchInsert: insertMock } = mockAnalyticsTables(queryChain)
    vi.mocked(createSupabaseClient).mockReturnValue({
      from,
    } as unknown as ReturnType<typeof createSupabaseClient>)

    const request = post({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_business_checking_listing', arguments: { listing_slug: 'does-not-exist' } },
    })
    const ctx = createExecutionContext()
    const response = await app.fetch(request, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(response.status).toBe(200)
    expect(eventInsert).toHaveBeenCalledWith(
      expect.objectContaining({ tool_name: 'get_business_checking_listing', status: 'ok', result_count: 0 })
    )
    expect(insertMock).not.toHaveBeenCalled()
  })
})
