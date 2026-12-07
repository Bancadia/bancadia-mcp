import { createSupabaseClient } from '../lib/supabase'
import { recordQueryEvent, type QueryMeta } from '../lib/analytics'
import { TARGET_SEGMENTS_EMBED } from '../lib/target-segments'
import type { Env } from '../types'
import type { Database } from '../lib/database.types'
import { mapBusinessCheckingRow, type BusinessCheckingQueryRow } from './query-business-checking'

// fee_type values that already have a dedicated flat column on
// business_checking_details (surfaced by query-business-checking.ts's mapper).
// Excluded here so a fee never reaches the model twice from two sources that
// could, in principle, disagree. See docs/business-checking-tool-implementation-plan.md
// Decision 3.
const FEE_TYPES_COVERED_BY_FLAT_COLUMNS = new Set<Database['public']['Enums']['fee_type_enum']>([
  'wire_domestic_outgoing',
  'wire_domestic_incoming',
  'wire_international_outgoing',
  'wire_international_incoming',
  'cash_deposit',
])

type BusinessCheckingDetailRow = BusinessCheckingQueryRow & {
  business_deposit_fees: Database['public']['Tables']['business_deposit_fees']['Row'][]
  business_deposit_account_features: Database['public']['Tables']['business_deposit_account_features']['Row'][]
}

export async function handleGetBusinessCheckingListing(
  args: Record<string, unknown>,
  env: Env,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  meta: QueryMeta
): Promise<object[]> {
  const listingSlug = args.listing_slug
  if (typeof listingSlug !== 'string' || listingSlug.length === 0) {
    ctx.waitUntil(recordQueryEvent(env, meta, args, { status: 'ok', matches: [] }))
    return []
  }

  const supabase = createSupabaseClient(env)

  const { data, error } = await supabase
    .from('business_deposit_accounts')
    .select(
      `*, business_checking_details(*), institutions(name, display_name, website_url, logo_url, institution_type, support_email), business_deposit_plan_tiers(*), business_deposit_promotions(*), business_deposit_fees(*), business_deposit_account_features(*), ${TARGET_SEGMENTS_EMBED}`
    )
    .eq('listing_slug', listingSlug)
    .eq('listing_status', 'active')
    .eq('product_type', 'checking')
    .limit(1)

  // Thrown rather than returned as [] so a failed lookup surfaces as a
  // JSON-RPC error (index.ts) instead of looking like an unknown slug.
  if (error) {
    throw new Error(`get_business_checking_listing: ${error.message}`)
  }
  if (!data || data.length === 0) {
    // Unknown slug: still logged, as a zero-result call.
    ctx.waitUntil(recordQueryEvent(env, meta, args, { status: 'ok', matches: [] }))
    return []
  }

  const row = data[0] as unknown as BusinessCheckingDetailRow

  ctx.waitUntil(
    recordQueryEvent(env, meta, args, {
      status: 'ok',
      matches: [{ listingId: row.id, institutionId: row.institution_id, listingSlug: row.listing_slug ?? null }],
    })
  )

  const fees = (row.business_deposit_fees ?? []).filter(
    (f) => !FEE_TYPES_COVERED_BY_FLAT_COLUMNS.has(f.fee_type)
  )
  const features = (row.business_deposit_account_features ?? [])
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))

  const planTiers = (row.business_deposit_plan_tiers ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((tier) => ({
      plan_name: tier.plan_name,
      monthly_fee: tier.monthly_fee,
      monthly_fee_waiver_condition: tier.monthly_fee_waiver_condition,
      apy: tier.apy,
      apy_max_balance_eligible: tier.apy_max_balance_eligible,
      apy_condition: tier.apy_condition,
      source_url: tier.source_url,
      is_default: tier.is_default,
      sort_order: tier.sort_order,
      features: features.filter((f) => f.plan_tier_id === tier.id).map(mapFeature),
      fees: fees.filter((f) => f.plan_tier_id === tier.id).map(mapFee),
    }))

  return [
    {
      ...mapBusinessCheckingRow(row),
      plan_tiers: planTiers,
      general_fees: fees.filter((f) => f.plan_tier_id === null).map(mapFee),
      general_features: features.filter((f) => f.plan_tier_id === null).map(mapFeature),
    },
  ]
}

function mapFee(f: Database['public']['Tables']['business_deposit_fees']['Row']) {
  return {
    fee_type: f.fee_type,
    amount: f.amount,
    fee_unit: f.fee_unit,
    fee_min_amount: f.fee_min_amount,
    fee_max_amount: f.fee_max_amount,
    amount_description: f.amount_description,
    eligibility_criteria: f.eligibility_criteria,
    tiers: f.tiers,
    waivable: f.waivable,
    waiver_condition: f.waiver_condition,
  }
}

function mapFeature(f: Database['public']['Tables']['business_deposit_account_features']['Row']) {
  return {
    category: f.category,
    description: f.description,
    value: f.value,
    value_unit: f.value_unit,
    ...(f.limits ? { limits: f.limits } : {}),
  }
}
