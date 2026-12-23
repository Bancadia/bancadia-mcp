import { z } from 'zod'
import type { TablesInsert, TablesUpdate } from '../lib/database.types'

// One entry per listing sub-resource. The table, the strict body schema and the readable columns live in one
// place, so adding a column means touching one line here. `satisfies` ties every key to the generated DB types,
// so a typo or a dropped column fails the compile.
//
// Enum-typed columns are plain strings here on purpose: the database is the authority, so a value added through
// POST /enums/... works immediately with no redeploy (a bad value comes back as 22P02 -> 422).
// Never listed, so never writable or readable through this API: tsv, tracker_url, is_affiliate_tracked.

const s = z.string().trim().min(1)
const sn = z.string().nullable().optional()
const num = z.number().finite()
const numN = num.nullable().optional()
const int = z.number().int()
const intN = int.nullable().optional()
const bool = z.boolean()
const boolN = bool.nullable() // null = unknown
const uuidN = z.uuid().nullable().optional()
const json = z.json().nullable().optional()
// Keys are checked by the database against limit_key_vocab (22023 -> 422). A write replaces the whole object.
const limits = z.record(z.string(), z.union([num.nonnegative(), z.literal('unlimited')])).nullable().optional()
type Shape<T> = Partial<Record<keyof T, z.ZodType>>

// standardization-rules.md rule 21: outgoing wire tiers carry one of these channels (domestic has no FX leg). Other fee
// types keep their own channel names, so this is a guard in the API (the column is free-form JSON), not a schema change.
export const WIRE_INTL_OUTGOING = 'wire_international_outgoing'
export const WIRE_DOMESTIC_OUTGOING = 'wire_domestic_outgoing'
export const WIRE_CHANNELS = ['online_usd', 'online_fx', 'branch'] as const
export const WIRE_DOMESTIC_CHANNELS = ['online_usd', 'branch'] as const
const WIRE_CHANNELS_BY_FEE: Record<string, readonly string[]> = {
  [WIRE_INTL_OUTGOING]: WIRE_CHANNELS,
  [WIRE_DOMESTIC_OUTGOING]: WIRE_DOMESTIC_CHANNELS,
}
export const isGuardedWire = (feeType: unknown): boolean => typeof feeType === 'string' && feeType in WIRE_CHANNELS_BY_FEE

/** Error text for a bad tiers value on a wire_international_outgoing or wire_domestic_outgoing fee, else null. */
export function wireTiersError(feeType: unknown, tiers: unknown): string | null {
  if (!isGuardedWire(feeType) || tiers == null) return null
  const ft = feeType as string
  const channels = WIRE_CHANNELS_BY_FEE[ft] ?? []
  const list = channels.join(', ')
  const allowed = `use one of: ${list}`
  if (!Array.isArray(tiers)) return `tiers must be an array for ${ft}; each entry's channel must be one of: ${list}`
  const bad = tiers.flatMap((t, i) => {
    const ch = t && typeof t === 'object' ? (t as Record<string, unknown>).channel : undefined
    if ((channels as readonly unknown[]).includes(ch)) return []
    return [ch === undefined ? `tiers[${i}].channel is required for ${ft}; ${allowed}` : `tiers[${i}].channel ${JSON.stringify(ch)} is not allowed for ${ft}; ${allowed}`]
  })
  return bad.length ? bad.join('; ') : null
}

const feeShape = {
  fee_type: s,
  description: s,
  amount: numN,
  amount_description: sn,
  eligibility_criteria: sn,
  waiver_condition: sn,
  waivable: bool.optional(),
  tiers: json, // for the outgoing wire fee types each entry's channel is checked by wireTiersError
  plan_tier_id: uuidN,
  source_url: sn,
  as_of: sn,
  fee_unit: sn,
  free_allowance_amount: numN,
  free_allowance_unit: z.enum(['usd', 'count']).nullable().optional(),
  allowance_period: z.enum(['month', 'year', 'once']).nullable().optional(),
  fee_min_amount: numN,
  fee_max_amount: numN,
  amount_status: sn,
} satisfies Shape<TablesInsert<'business_deposit_fees'>>

const featureShape = {
  category: s,
  description: s,
  sort_order: intN,
  plan_tier_id: uuidN,
  value: numN,
  source_url: sn,
  source_page: sn,
  as_of: sn,
  source: s.optional(),
  limit_key: sn,
  value_unit: sn,
  limits,
} satisfies Shape<TablesInsert<'business_deposit_account_features'>>

const promotionShape = {
  bonus_amount: int,
  condition_description: s,
  minimum_deposit: intN,
  expiry_date: sn,
  promo_url: sn,
} satisfies Shape<TablesInsert<'business_deposit_promotions'>>

const planTierShape = {
  plan_name: s,
  sort_order: int.optional(),
  monthly_fee: num.optional(),
  monthly_fee_waiver_condition: sn,
  source_url: sn,
  is_default: bool.optional(),
} satisfies Shape<TablesInsert<'business_deposit_plan_tiers'>>

// One interest rate (bancadia-db 123). apy is a fraction (0.013 = 1.3%); a null plan_tier_id means every plan.
const rateShape = {
  plan_tier_id: uuidN,
  earned_in: s,
  apy: num.multipleOf(0.000001), // numeric(8,6) would round a finer value silently
  is_up_to: bool.optional(),
  min_balance: numN,
  max_balance: numN,
  requirements: sn,
  source_url: sn,
  as_of: sn,
  sort_order: intN,
} satisfies Shape<TablesInsert<'business_deposit_rates'>>

const targetSegmentShape = {
  category: s,
  segment: s,
} satisfies Shape<TablesInsert<'business_deposit_account_target_segments'>>

const sourceShape = {
  source_type: s,
  url: s,
  format: z.enum(['html', 'pdf']).optional(),
  fetch_mode: z.enum(['http', 'browser', 'pdf_vision', 'manual']).optional(),
  is_active: bool.optional(),
  found_on_url: sn,
  link_text: sn,
  freshness_strategy: z.enum(['parent_link', 'in_place', 'manual_weekly']).nullable().optional(),
  browser_recipe: z.record(z.string(), z.json()).nullable().optional(),
  last_manual_check_at: z.iso.datetime({ offset: true }).nullable().optional(),
} satisfies Shape<TablesInsert<'listing_sources'>>

export type Resource = {
  table: string
  shape: Record<string, z.ZodType>
  readonly: string[]
  order: string[]
}

export const RESOURCES = {
  fees: { table: 'business_deposit_fees', shape: feeShape, readonly: ['created_at'], order: ['created_at'] },
  features: {
    table: 'business_deposit_account_features', shape: featureShape, readonly: ['created_at'],
    order: ['sort_order', 'created_at'],
  },
  promotions: { table: 'business_deposit_promotions', shape: promotionShape, readonly: ['created_at'], order: ['created_at'] },
  'plan-tiers': {
    table: 'business_deposit_plan_tiers', shape: planTierShape, readonly: ['created_at', 'updated_at'],
    order: ['sort_order', 'created_at'],
  },
  rates: { table: 'business_deposit_rates', shape: rateShape, readonly: ['created_at'], order: ['sort_order', 'created_at'] },
  'target-segments': {
    table: 'business_deposit_account_target_segments', shape: targetSegmentShape, readonly: ['created_at'],
    order: ['created_at'],
  },
  // Watch list for the weekly verifier (bancadia-db 084). Not part of the 096 last_modified triggers.
  sources: { table: 'listing_sources', shape: sourceShape, readonly: ['created_at'], order: ['created_at'] },
} satisfies Record<string, Resource>

export type ResourceName = keyof typeof RESOURCES

export const columnsOf = (r: Resource) => ['id', 'listing_id', ...Object.keys(r.shape), ...r.readonly]
export const createSchema = (r: Resource) => z.strictObject(r.shape)
export const updateSchema = (r: Resource) => z.strictObject(r.shape).partial()

// ── /details: business_deposit_accounts + business_checking_details ──────────────────────────────────────────
// Mirrors the column allowlist inside admin_update_details (098). Anything outside it is rejected by the DB too.
const accountShape = {
  product_name: s,
  application_url: s,
  application_method: sn,
  product_disclosure_overview_url: sn,
  minimum_opening_deposit: int,
  minimum_balance_to_waive_fee: intN,
  monthly_fee: num,
  monthly_fee_waiver_condition: sn,
  insurance_type: s,
  deposit_insurance_limit: int,
  deposit_insurance_extended: bool,
  deposit_insurance_extended_limit: intN,
  available_states: z.array(s),
  entity_types_accepted: z.array(s).min(1),
  time_in_business_required_months: intN,
  minimum_annual_revenue: intN,
  us_based_business_required: bool,
  multiple_accounts_allowed: bool,
  affiliate_disclosure: sn,
  verification_source: sn,
  effective_date: sn,
  expiry_date: sn,
  country: s,
  currency: s,
  custom_fields: json,
} satisfies Shape<TablesUpdate<'business_deposit_accounts'>>

const checkingShape = {
  free_transactions_per_month: intN,
  per_transaction_fee_after_limit: numN,
  outgoing_domestic_wire_fee: numN,
  free_domestic_wires_per_month: intN,
  outgoing_international_wire_fee: numN,
  incoming_domestic_wire_fee: numN,
  incoming_international_wire_fee: numN,
  cash_deposit_available: boolN,
  cash_deposit_fee_per_100: numN,
  monthly_cash_deposit_limit: intN,
  interest_bearing: bool,
  apy_max: numN,
  apy_default: numN,
  rtp_supported: boolN,
  rtp_network: sn,
  accounting_integration_available: bool,
  tax_integration_available: bool,
  expense_integration_available: bool,
  physical_debit_card_available: bool,
  virtual_cards_available: bool,
  corporate_card_available: bool,
  atm_fee_reimbursement: bool,
  atm_fee_reimbursement_limit: numN,
  atm_network: sn,
  sub_accounts_supported: bool,
  savings_buckets_supported: bool,
  multiple_user_logins_supported: boolN,
  role_based_permissions_supported: boolN,
  check_writing_available: bool,
  bill_pay_available: bool,
  remote_deposit_capture: bool,
  positive_pay_available: bool,
  overdraft_protection_available: bool,
  overdraft_line_of_credit_available: bool,
  ach_debit_block_available: bool,
  multicurrency_support: bool,
  daily_debit_limit: intN,
} satisfies Shape<TablesUpdate<'business_checking_details'>>

export const detailsSchema = z.strictObject({
  account: z.strictObject(accountShape).partial().optional(),
  checking: z.strictObject(checkingShape).partial().optional(),
})

// POST /v1/listings: create a paused business checking listing through admin_create_listing (116, 117), linked to an
// existing institution (institution_id) or a new one (institution). The DB allowlist is the second guard.
export const createListingSchema = z.strictObject({
  institution_id: z.uuid().optional(),
  // The institution's part of listing_slug (e.g. 'brex' of 'brex-business-account'); not stored on its own.
  institution_slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  institution: z.strictObject({
    name: s, institution_type: s, display_name: sn, website_url: sn, support_email: sn, logo_url: sn,
    membership_eligibility: sn, // who may join; NULL = no membership needed. Required by the DB for credit_union (138)
  } satisfies Shape<TablesInsert<'institutions'>>).optional(),
  // application_url is built by the handler (/go/<institution_slug>/<rest of listing_slug>), never sent by the client
  account: z.strictObject(accountShape).omit({ application_url: true }).partial()
    .required({ product_name: true, insurance_type: true, entity_types_accepted: true })
    // tracker_url is write-only: the /go/ redirect target, never selected or returned (117)
    .extend({ listing_slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), tracker_url: z.url({ protocol: /^https$/ }) }),
  // apy_* default to 0 in the DB (118); create takes no null, PUT /details still can
  checking: z.strictObject(checkingShape).partial().extend({ apy_max: num.optional(), apy_default: num.optional() }).optional(),
}).refine((b) => (b.institution_id === undefined) !== (b.institution === undefined), {
  message: 'pass exactly one of institution_id or institution',
}).refine((b) => b.account.listing_slug.startsWith(`${b.institution_slug}-`), {
  path: ['institution_slug'], message: 'listing_slug must be <institution_slug>-<product>',
})
export const INSTITUTION_COLUMNS = ['id', 'name', 'display_name', 'institution_type', 'website_url', 'support_email', 'logo_url', 'membership_eligibility']

// Read-only context shown beside the editable account fields.
const ACCOUNT_READONLY = [
  'id', 'listing_slug', 'institution_id', 'product_type', 'listing_status', 'scheduled_publish_at', 'is_verified',
  'staleness_flag', 'agent_matching_paused', 'schema_version', 'last_modified', 'last_verified', 'created_at',
]
export const ACCOUNT_COLUMNS = [...ACCOUNT_READONLY, ...Object.keys(accountShape)]
export const CHECKING_COLUMNS = ['listing_id', ...Object.keys(checkingShape)]

// ── feature integrations (composite key feature_id + integration_slug) ───────────────────────────────────────
export const INTEGRATION_COLUMNS = ['feature_id', 'integration_slug', 'connection_method', 'note']
const integrationFields = {
  connection_method: z.enum(['native', 'third_party', 'file_export']).nullable().optional(),
  note: sn,
}
export const integrationCreateSchema = z.strictObject({ integration_slug: s, ...integrationFields })
export const integrationUpdateSchema = z.strictObject(integrationFields)

// resources with enum dropdowns: the names admin_field_enums (099) understands
export const ENUM_RESOURCES = ['details', 'fees', 'features', 'promotions', 'plan-tiers', 'rates', 'target-segments', 'integrations', 'sources']
export const enumValueSchema = z.strictObject({ value: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/) })

export const limitKeySchema = z.strictObject({
  slug: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  label: z.string().trim().min(1),
  unit: z.string().trim().min(1),
  description: z.string().nullable().optional(),
})

export const pick = (row: Record<string, unknown> | null | undefined, cols: string[]) =>
  row ? Object.fromEntries(cols.filter((k) => k in row).map((k) => [k, row[k]])) : row
