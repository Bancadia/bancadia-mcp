// Pre-formatted display strings added next to the raw v2 values. Raw fields keep their v2 units
// (monthly_fee in dollars, apy_* as fractions: 0.033 = 3.3%), which models and the widget misread
// without a unit, so both are told to quote the *_display strings instead.
type Row = Record<string, unknown>

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const usd = (n: number) => `$${Number(n.toFixed(2)).toLocaleString('en-US')}`
const pct = (frac: number) => `${Number((frac * 100).toFixed(2))}%`

const compactUsd = (n: number) => (n >= 1e6 ? `$${Number((n / 1e6).toFixed(1))}M` : usd(n))

// Always one of: extended coverage (with limit when published), "FDIC insured", "NCUA insured" or
// "Uninsured". insurance_type is NOT NULL (fdic|ncua|uninsured), so a missing value is not a real
// bank state; it falls to "Uninsured" per product decision rather than hiding the line.
export function insuranceDisplay(type: unknown, extended: unknown, extendedLimit: unknown): string {
  if (extended === true) {
    const lim = num(extendedLimit)
    return lim ? `Extended FDIC coverage up to ${compactUsd(lim)}` : 'Extended FDIC coverage'
  }
  const t = typeof type === 'string' ? type.toLowerCase() : ''
  return t === 'fdic' ? 'FDIC insured' : t === 'ncua' ? 'NCUA insured' : 'Uninsured'
}

// Securities pay a yield, not an APY.
const YIELD: Record<string, string> = {
  money_market_fund: 'money market fund', treasury_securities: 'treasury securities', investment_portfolio: 'investment portfolio',
}

// apy_max_earned_in says where apy_max is earned; rates may no longer hold that row (filters trim it).
export function apyDisplay(max: unknown, dflt: unknown, rates?: unknown, earnedIn?: unknown): string | undefined {
  const m = num(max)
  if (!m || m <= 0) return undefined // 0/absent: not offered or not published, so say nothing
  const d = num(dflt)
  const top = (Array.isArray(rates) ? (rates as Row[]) : []).filter((r) => r.apy === m)
  const e = typeof earnedIn === 'string' ? earnedIn : undefined
  const fund = e ? YIELD[e] : top.length && top.every((r) => YIELD[String(r.earned_in)]) ? YIELD[String(top[0]?.earned_in)] : undefined
  const linked = e && e !== 'checking' && e !== 'sub_account' && !fund ? `not a checking rate, earned in ${e.replace(/_/g, ' ')}` : undefined
  const unit = fund ? 'yield' : 'APY'
  if (d === m) return `${top.length && top.every((r) => r.is_up_to) ? 'Up to ' : ''}${pct(m)} ${unit}`
  // max above the default means a condition (balance tier, plan, activity) unlocks it; the detail is in rates.
  const notes = [fund, linked, d === null ? undefined : 'conditions apply'].filter(Boolean).join(', ')
  return `Up to ${pct(m)} ${unit}${notes ? ` (${notes})` : ''}`
}

// A row sent with apy_min or expected_balance_usd carries matched_plan.apy, the rate the caller qualifies for.
// The card quotes that one. With no matched rate and some rates left out (rates_not_matched), apy_max may be a
// rate the filters ruled out, so the card shows none; with nothing left out every rate qualifies and apy_max stays.
function matchedApyDisplay(mp: Row): string | undefined {
  const a = num(mp.apy)
  if (!a || a <= 0) return undefined
  const e = typeof mp.earned_in === 'string' ? mp.earned_in : undefined
  const fund = e ? YIELD[e] : undefined
  const linked = e && e !== 'checking' && e !== 'sub_account' && !fund ? `not a checking rate, earned in ${e.replace(/_/g, ' ')}` : undefined
  const min = num(mp.min_balance)
  const notes = [fund, linked, min ? `${usd(min)} minimum balance` : undefined, mp.requirements ? 'conditions apply' : undefined].filter(Boolean).join(', ')
  return `${mp.is_up_to ? 'Up to ' : ''}${pct(a)} ${fund ? 'yield' : 'APY'}${notes ? ` (${notes})` : ''}`
}

export function presentRow(r: Row): Row {
  const fee = num(r.monthly_fee)
  const dep = num(r.minimum_opening_deposit)
  const mp = r.matched_plan as Row | undefined
  const apy = (mp && matchedApyDisplay(mp)) ?? (num(r.rates_not_matched) ? undefined : apyDisplay(r.apy_max, r.apy_default, r.rates, r.apy_max_earned_in))
  return {
    ...r,
    ...(fee !== null ? { monthly_fee_display: `${usd(fee)}/month` } : {}),
    ...(dep !== null ? { minimum_opening_deposit_display: `${usd(dep)} minimum deposit to open` } : {}),
    ...(apy ? { apy_display: apy } : {}),
    insurance_display: insuranceDisplay(r.insurance_type, r.deposit_insurance_extended, r.deposit_insurance_extended_limit),
  }
}
