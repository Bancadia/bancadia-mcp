import { describe, it, expect } from 'vitest'
import { apyDisplay, insuranceDisplay, presentRow } from '../chatgpt/present'
import { unknownFieldNames, shapeData } from '../chatgpt/tools'

// Cases are real production rows (APY is stored as a fraction: 0.033 = 3.3%).
describe('apyDisplay', () => {
  it.each([
    ['Ramp: max equals default, unconditional', 0.02, 0.02, '2% APY'],
    ['Grasshopper: balance-tiered', 0.0135, 0.01, 'Up to 1.35% APY (conditions apply)'],
    ['Bluevine: plan/activity condition', 0.033, 0.013, 'Up to 3.3% APY (conditions apply)'],
    ['Found: free plan pays 0, paid plan pays more', 0.025, 0, 'Up to 2.5% APY (conditions apply)'],
    ['default unknown', 0.0132, null, 'Up to 1.32% APY'],
  ])('%s', (_n, max, dflt, want) => expect(apyDisplay(max, dflt)).toBe(want))

  it.each([[null, null], [0, 0], [undefined, 0.01], ['0.03', 0.03]])('says nothing for max=%s (not offered or not published)', (max, dflt) =>
    expect(apyDisplay(max, dflt)).toBeUndefined())
})

describe('apyDisplay with rates', () => {
  it('never rounds a small published rate', () => expect(apyDisplay(0.00005, 0.00005)).toBe('0.005% APY'))

  const row = (earned_in: string, apy: number, extra = {}) => ({ apy, earned_in, ...extra })

  it.each([
    ['money_market_fund', 'money market fund'],
    ['treasury_securities', 'treasury securities'],
    ['investment_portfolio', 'investment portfolio'],
  ])('a %s top rate is a yield, never APY', (earned_in, words) => {
    expect(apyDisplay(0.0436, 0, [row(earned_in, 0.0436, { is_up_to: true })])).toBe(`Up to 4.36% yield (${words}, conditions apply)`)
  })
  it('a deposit rate at the top stays APY, even when a fund pays the same', () => {
    expect(apyDisplay(0.04, 0, [row('money_market_fund', 0.04), row('savings', 0.04)])).toBe('Up to 4% APY (conditions apply)')
  })
  it('a lower fund yield does not relabel the top deposit rate', () => {
    expect(apyDisplay(0.033, 0.013, [row('checking', 0.033), row('money_market_fund', 0.01)])).toBe('Up to 3.3% APY (conditions apply)')
  })
  it('an is_up_to rate is quoted as up to, also when it is the default', () => {
    expect(apyDisplay(0.02, 0.02, [row('checking', 0.02, { is_up_to: true })])).toBe('Up to 2% APY')
  })
  it('a linked apy_max (apy_max_earned_in) is not called a checking rate, also when the rate was trimmed from rates', () => {
    expect(apyDisplay(0.04, 0, [], 'savings')).toBe('Up to 4% APY (not a checking rate, earned in savings, conditions apply)')
    expect(apyDisplay(0.04, 0.01, [row('checking', 0.01)], 'money_market_fund')).toBe('Up to 4% yield (money market fund, conditions apply)')
    expect(apyDisplay(0.04, 0.04, [], 'checking')).toBe('4% APY')
    expect(apyDisplay(0.04, 0.01, [], 'sub_account')).toBe('Up to 4% APY (conditions apply)')
  })
  it('presentRow passes apy_max_earned_in through', () => {
    expect(presentRow({ apy_max: 0.04, apy_default: 0, apy_max_earned_in: 'savings' }).apy_display).toBe('Up to 4% APY (not a checking rate, earned in savings, conditions apply)')
  })
  it('presentRow quotes the matched plan rate, not the apy_max the balance ruled out', () => {
    const base = { apy_max: 0.0483, apy_default: 0.01, apy_max_earned_in: 'checking' }
    expect(presentRow({ ...base, matched_plan: { plan: 'Plus', apy: 0.0225, earned_in: 'checking', min_balance: 10000 } }).apy_display).toBe('2.25% APY ($10,000 minimum balance)')
    expect(presentRow({ ...base, matched_plan: { plan: 'Plus', apy: 0.04, earned_in: 'savings', is_up_to: true } }).apy_display).toBe('Up to 4% APY (not a checking rate, earned in savings)')
    expect(presentRow({ ...base, matched_plan: { plan: 'Plus' } }).apy_display).toBe('Up to 4.83% APY (conditions apply)')
    expect(presentRow(base).apy_display).toBe('Up to 4.83% APY (conditions apply)')
  })
  it('presentRow shows no apy_max when rates were left out and no matched rate remains', () => {
    const base = { apy_max: 0.0483, apy_default: 0.01, matched_plan: { plan: 'all plans', monthly_fee: 0 } }
    expect(presentRow({ ...base, rates_not_matched: 3 }).apy_display).toBeUndefined()
    expect(presentRow({ ...base, rates: [], rates_not_matched: 3 }).apy_display).toBeUndefined()
    expect(presentRow(base).apy_display).toBe('Up to 4.83% APY (conditions apply)')
  })
  it('presentRow flags a matched rate that has requirements', () => {
    expect(presentRow({ apy_max: 0.02, matched_plan: { plan: 'Plus', apy: 0.02, earned_in: 'checking', requirements: '10 debit purchases' } }).apy_display).toBe('2% APY (conditions apply)')
  })
  it('presentRow reads the rates on the row', () => {
    expect(presentRow({ apy_max: 0.0436, apy_default: 0, rates: [row('money_market_fund', 0.0436)] }).apy_display).toBe('Up to 4.36% yield (money market fund, conditions apply)')
  })
})

// insurance_type is NOT NULL (fdic|ncua|uninsured). Active listings today: 9 extended ($3M-$125M), 4 plain FDIC.
describe('insuranceDisplay', () => {
  it.each([
    ['plain FDIC', 'fdic', false, null, 'FDIC insured'],
    ['FDIC, extended unknown', 'fdic', null, null, 'FDIC insured'],
    ['extended with limit', 'fdic', true, 3000000, 'Extended FDIC coverage up to $3M'],
    ['extended, large limit', 'fdic', true, 125000000, 'Extended FDIC coverage up to $125M'],
    ['extended, limit unpublished', 'fdic', true, null, 'Extended FDIC coverage'],
    ['NCUA', 'ncua', false, null, 'NCUA insured'],
    ['uninsured', 'uninsured', false, null, 'Uninsured'],
    ['missing value falls to Uninsured', null, false, null, 'Uninsured'],
    ['undefined falls to Uninsured', undefined, undefined, undefined, 'Uninsured'],
  ])('%s', (_n, type, ext, lim, want) => expect(insuranceDisplay(type, ext, lim)).toBe(want))
})

describe('presentRow', () => {
  it('formats dollars so a $0 fee can never read as 0%, and keeps raw values', () => {
    const r = presentRow({ monthly_fee: 0, minimum_opening_deposit: 0, apy_max: null })
    expect(r.monthly_fee_display).toBe('$0/month')
    expect(r.minimum_opening_deposit_display).toBe('$0 minimum deposit to open')
    expect(r.apy_display).toBeUndefined()
    expect(r.monthly_fee).toBe(0)
  })
  it('formats cents and thousands', () => {
    const r = presentRow({ monthly_fee: 14.5, minimum_opening_deposit: 1500 })
    expect(r.monthly_fee_display).toBe('$14.5/month')
    expect(r.minimum_opening_deposit_display).toBe('$1,500 minimum deposit to open')
  })
  it('omits fee/deposit/APY strings for unpublished values instead of inventing them', () => {
    const r = presentRow({ product_name: 'X' })
    expect(Object.keys(r).sort()).toEqual(['insurance_display', 'product_name'])
  })
})

describe('unknownFieldNames', () => {
  it('reads the offenders from the v2 error text (as logged in prod)', () => {
    expect(unknownFieldNames('Unknown field: monthly_fee_display, minimum_opening_deposit_display, apy_display, integrations. Valid fields: institution_name, product_name')).toEqual(
      ['monthly_fee_display', 'minimum_opening_deposit_display', 'apy_display', 'integrations'])
    expect(unknownFieldNames('Unknown field: integrations_any, integrations_all. Valid fields: a')).toEqual(['integrations_any', 'integrations_all'])
  })
  it('ignores other messages', () => {
    expect(unknownFieldNames('Unknown sort: bogus')).toEqual([])
    expect(unknownFieldNames('Missing required argument: slugs')).toEqual([])
  })
})

describe('shapeData', () => {
  it('wraps a bare array and removes application_url at any depth', () => {
    expect(shapeData([{ slug: 'a', application_url: 'https://x', fees: [{ amount: 1 }] }])).toEqual({ results: [{ slug: 'a', fees: [{ amount: 1 }] }] })
    expect(shapeData({ hits: [{ application_url: 'u', no: { application_url: 'v', keep: 1 } }] })).toEqual({ hits: [{ no: { keep: 1 } }] })
  })
})
