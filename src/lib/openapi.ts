import { FX_FEE_DEFINITION, TOOLS_V2 } from './tools-v2'

type Schema = Record<string, unknown>
type ToolSchema = { properties: Record<string, Schema>; required?: readonly string[] }

const tool = (name: string) => TOOLS_V2.find((t) => t.name === name)!
const toolSchema = (name: string) => tool(name).inputSchema as unknown as ToolSchema
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const TRACKED_LINK =
  "Every bank row's application_url is a tracked Bancadia link: give it to the user exactly as returned, including its query string."
const ID = '00000000-0000-4000-8000-000000000000'
const URL_EXAMPLE = `https://bancadia.com/go/found/online-business-checking?src=rest&qr=${ID}`

// Query parameters are the tool's input properties (arrays comma separated; min_limits as key:number pairs).
const REST_LIST_PARAMS: Record<string, string> = {
  fields: 'Narrow the rows to these columns (plus listing_slug and application_url). Default (omitted): every column and fees. Columns: the list_business_checking fields and fees.',
  limit: 'Rows per page. Default and maximum 200.',
}

function parameters(name: string, only?: string[]) {
  return Object.entries(toolSchema(name).properties)
    .filter(([k]) => !only || only.includes(k))
    .map(([k, { description, ...schema }]) => {
      const object = schema.type === 'object'
      return {
        name: k,
        in: 'query',
        required: (toolSchema(name).required ?? []).includes(k),
        description: object
          ? `${description}. Comma-separated key:number pairs, e.g. sub_accounts:12,daily_check_deposit_limit_usd:5000.`
          : k === 'sort'
            ? `${description}. When sort is omitted, results are ordered by monthly fee (lowest first), then institution name A-Z, then product name A-Z.`
            : description,
        schema: object ? { type: 'string' } : schema,
        ...(schema.type === 'array' ? { style: 'form', explode: false } : {}),
      }
    })
}

// Canonical wording (bancadia-db standardization-rules.md): use as written wherever APY is described.
const IS_UP_TO =
  '`is_up_to: true` means `apy` is the most this rate pays, not what a customer is assured. They may earn less, and the bank does not publish what earns the full figure. Say "up to" when quoting it. It does not describe balance tiers: published tiers are separate rows. When the flag is absent, `apy` is the published rate for that row\'s plan, balances and requirements; it can still change.'

const rate = {
  type: 'object',
  description: 'One interest rate or yield. Empty keys are omitted. as_of appears only on a single listing (the rates section), not in list rows.',
  required: ['apy', 'earned_in'],
  properties: {
    apy: { type: 'number', description: 'Decimal (0.02 = 2%). For a fund, securities or a portfolio this is a yield, not an APY.' },
    earned_in: { type: 'string', description: 'Where it is earned: checking (the main balance), sub_account (inside checking), or a separate account opened alongside checking: savings, money_market_account, money_market_fund, cash_sweep, treasury_securities, certificate_of_deposit, investment_portfolio (value can fall).' },
    plan: { type: 'string', description: 'Plan name. Absent = every plan.' },
    is_up_to: { type: 'boolean', description: IS_UP_TO },
    min_balance: { type: 'number', description: 'USD needed for this rate. Absent = no minimum.' },
    max_balance: { type: 'number', description: 'USD ceiling of this rate. Absent = no ceiling.' },
    requirements: { type: 'string', description: 'What else it takes to earn the rate. Free text: check it against what you know of the user before saying they qualify.' },
    plan_monthly_fee: { type: 'number', description: 'USD per month for this rate\'s plan. Absent = no plan or none on record.' },
    plan_waiver_condition: { type: 'string', description: 'How that plan\'s fee is waived.' },
    as_of: { type: 'string', format: 'date' },
  },
}

const membership = { type: 'string', description: 'Who may join the institution, free text. Present only when membership is required (e.g. a credit union): check the user qualifies before recommending.' }

const problemResponse = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: ref('Problem') } },
})

const errors = {
  '400': problemResponse('Bad or unknown parameter. The detail lists the valid values.'),
  '401': problemResponse('An Authorization header was sent but the token is invalid or revoked. Omit it to call anonymously.'),
  '429': {
    ...problemResponse('Rate limit exceeded.'),
    headers: { 'Retry-After': { description: 'Seconds to wait before retrying.', schema: { type: 'integer' } } },
  },
  '500': problemResponse('Database or internal failure. Safe to retry.'),
}

const headers = {
  'X-Request-Id': { description: 'Unique id for this request.', schema: { type: 'string' } },
  'RateLimit-Limit': { description: 'Requests allowed in the current window.', schema: { type: 'integer' } },
  'RateLimit-Remaining': { description: 'Requests left in the current window.', schema: { type: 'integer' } },
  'RateLimit-Reset': { description: 'Seconds until the window resets.', schema: { type: 'integer' } },
}

const ok = (description: string, schema: Schema, example: unknown) => ({
  description,
  headers,
  content: { 'application/json': { schema, example } },
})

const meta = (extra: Record<string, Schema> = {}, required: string[] = []) => ({
  type: 'object',
  required: ['count', 'request_id', 'filters', ...required],
  properties: {
    count: { type: 'integer', description: 'Number of items in data.' },
    request_id: { type: 'string' },
    filters: { type: 'object', description: 'The parsed arguments that were applied.', additionalProperties: true },
    ...extra,
  },
})
const envelope = (data: Schema, m: Schema) => ({ type: 'object', required: ['data', 'meta'], properties: { data, meta: m } })
const arrayOf = (name: string) => ({ type: 'array', items: ref(name) })
const meta0 = { count: 1, request_id: ID, filters: {} }

const bankRow = { listing_slug: 'found-online-business-checking', institution_name: 'Indie Technologies, Inc. dba Found', product_name: 'Found Business Checking', monthly_fee: 0, minimum_opening_deposit: 0, insurance_type: 'fdic', apy_max: 0.0125, apy_default: 0.0125, free_transactions_per_month: 0, rates: [{ apy: 0.0125, earned_in: 'checking' }], application_url: URL_EXAMPLE }
const fact = { topic: 'fees', plan: 'all plans', snippet: 'One free cash deposit each month; after that a $2.00 fee ...', as_of: '2026-11-09' }
const feeRow = { fee_type: 'cash_deposit', plan: 'all plans', amount: 2, amount_status: 'set', fee_unit: 'per_transaction', description: 'Cash deposit fee' }
const listingDetail = {
  slug: 'found-online-business-checking', application_url: URL_EXAMPLE, detail_has: ['tiers:1', 'rates:1', 'fees:1', 'features:1'], features_shown: 1,
  summary: { institution_name: 'Indie Technologies, Inc. dba Found', product_name: 'Found Business Checking', application_method: 'online', country: 'US', currency: 'USD', remote_deposit_capture: true, check_writing_available: false, effective_date: '2026-11-01', target_industries: [], target_business_profiles: ['freelancer', 'sole_proprietor'] },
  tiers: [{ plan_name: 'Standard', monthly_fee: 0, is_default: true }],
  fees: [{ ...feeRow, waivable: false, as_of: '2026-11-09' }],
  features: [{ description: 'Full, untruncated feature text ...' }],
  rates: [{ apy: 0.0125, earned_in: 'checking', as_of: '2026-11-09' }] }

const L = '/business-checking-listings'
const WILDCARD = 'Use - in place of {listing_slug} to read across all listings.'
const slugParam = {
  name: 'listing_slug', in: 'path', required: true,
  description: "The listing's stable public identifier, as returned by the list route. The literal - is not a slug (it is the all-listings wildcard).",
  schema: { type: 'string' },
}

const section = (route: string, title: string, key: string) => ({
  get: {
    operationId: `getBusinessCheckingListing${title}`,
    summary: `Get a listing's ${route}`,
    description: `${key === 'rates' ? `Every interest rate on the listing. ${IS_UP_TO} ` : key === 'fees' ? `${FX_FEE_DEFINITION} ` : ''}Returns only the ${route} section of one listing, complete and uncapped (the same rows as the full single-listing response; no truncation, and the extra detail fields such as as_of where held). Takes no query parameters. data is that section's array (empty when the listing has none); meta.listing carries listing_slug and its tracked application_url. ${TRACKED_LINK}`,
    tags: ['Business checking'],
    parameters: [slugParam],
    responses: {
      '200': ok(`The listing's ${route}.`, ref('SectionResponse'), {
        data: [], meta: { ...meta0, count: 0, listing: { listing_slug: 'found-online-business-checking', application_url: URL_EXAMPLE } },
      }),
      ...errors,
      '404': problemResponse('No listing with that listing_slug.'),
    },
  },
})

export function buildOpenApi() {
  const list = {
    operationId: 'listBusinessCheckingListings',
    summary: 'List business checking listings',
    description: `Find business checking accounts matching filter criteria. By default every match comes back with every column and every fee row (up to 200 rows; the effective limit is in meta.limit; page with offset and meta.next_offset). Plan information is in plan_tiers (each plan with its fee, waiver condition and limits), and in the plan of each rate and fee. Feature text is not in the list: use GET /business-checking-listings/{listing_slug}. data is an array of rows; paging and extras (total_matches, matches_overview, excluded_by, possible_matches, limits_not_on_record) are in meta. Narrow the columns with fields. Array parameters are comma-separated. Unknown parameters return 400 (balance_usd is accepted as the old name of expected_balance_usd). ${TRACKED_LINK}`,
    tags: ['Business checking'],
    parameters: parameters('list_business_checking').map((p) => ({ ...p, description: REST_LIST_PARAMS[p.name] ?? p.description })),
    responses: {
      '200': ok('Matching listings.', ref('ListResponse'), {
        data: [bankRow],
        meta: { count: 1, request_id: ID, filters: { monthly_fee_max: 0, limit: 1 }, total_matches: 13, returned: 1, limit: 1, next_offset: 1, notes: 'Absent field = not offered or not published.', hint: 'Free-text fee and feature details are searchable: call search_facts(query, slugs) or get_listing(slugs, sections).', excluded_by: {}, matches_overview: [{ slug: 'found-online-business-checking', name: 'Indie Technologies, Inc. dba Found' }] },
      }),
      ...errors,
    },
  }
  const single = {
    operationId: 'getBusinessCheckingListing',
    summary: 'Get one business checking listing',
    description: `Everything held for one listing, by its listing_slug. By default all seven sections are returned (summary, tiers, rates, fees, features, promotions, limits), uncapped: every feature in full (no count cap, no truncated descriptions, so features_truncated never appears). Pass sections to narrow the response. summary always carries target_industries and target_business_profiles (empty arrays when the listing is untagged) and every boolean the listing has on record: false means the bank says it is not offered, while an absent key means unknown. Null values are omitted. Fees also carry waivable and as_of. Source links and internal data are never returned: listing sources, tracker URLs and affiliate-tracking flags. ${TRACKED_LINK}`,
    tags: ['Business checking'],
    parameters: [slugParam, ...parameters('get_listing', ['sections']).map((p) => ({ ...p, description: 'Narrow the response to these sections: summary, tiers, rates, fees, features, promotions, limits (comma-separated). Default (omitted): all seven.' }))],
    responses: {
      '200': ok('The listing.', ref('DetailResponse'), { data: listingDetail, meta: meta0 }),
      ...errors,
      '404': problemResponse('No listing with that listing_slug.'),
    },
  }
  const deprecate = (op: typeof list | typeof single, operationId: string, successor: string) => ({
    get: { ...op, operationId, deprecated: true, summary: `${op.summary} (deprecated alias)`, description: `Deprecated: use ${successor}. Behaves exactly like it and sends Deprecation: true and a successor-version Link header. ${op.description}` },
  })
  return {
    openapi: '3.1.0',
    info: {
      title: 'Bancadia Business Checking API',
      version: '2.0.0',
      summary: 'Compare U.S. business checking accounts with structured filters.',
      description: `Read-only JSON API over Bancadia's registry of verified business checking account products. No API key is required; an optional bearer token raises rate limits and attributes usage to your developer account. Responses are slim: a missing field means not offered or not published. ${WILDCARD} ${TRACKED_LINK}`,
      contact: { name: 'Bancadia', email: 'hello@bancadia.com', url: 'https://bancadia.com' },
    },
    servers: [{ url: 'https://api.bancadia.com/v1' }],
    externalDocs: { description: 'REST API documentation', url: 'https://bancadia.com/docs/rest-api' },
    tags: [{ name: 'Business checking', description: 'Business checking account listings.' }],
    security: [{}, { bearerAuth: [] }],
    paths: {
      [L]: { get: list },
      [`${L}/-/facts`]: {
        get: {
          operationId: 'searchBusinessCheckingFacts',
          summary: 'Search fee and feature details across all listings',
          description: `${tool('search_facts').description} data is the hits array; scanned, banks_matched, no_match and unknown_slugs are in meta. ${WILDCARD} ${TRACKED_LINK}`,
          tags: ['Business checking'],
          parameters: parameters('search_facts'),
          responses: {
            '200': ok('Banks with matching facts.', ref('FactsResponse'), {
              data: [{ slug: 'found-online-business-checking', name: 'Indie Technologies, Inc. dba Found', application_url: URL_EXAMPLE, facts: [fact] }],
              meta: { ...meta0, scanned: 13, banks_matched: 1 },
            }),
            ...errors,
          },
        },
      },
      [`${L}/-/fees`]: {
        get: {
          operationId: 'compareBusinessCheckingFees',
          summary: 'Compare specific fees across all listings',
          description: `${tool('fees_by_type').description} data is an array of banks. ${WILDCARD} ${TRACKED_LINK}`,
          tags: ['Business checking'],
          parameters: parameters('fees_by_type'),
          responses: {
            '200': ok('Banks with their matching fee rows.', ref('FeesResponse'), {
              data: [{ slug: 'found-online-business-checking', name: 'Indie Technologies, Inc. dba Found', application_url: URL_EXAMPLE, fees: [feeRow] }],
              meta: meta0,
            }),
            ...errors,
          },
        },
      },
      [`${L}/{listing_slug}`]: { get: single },
      [`${L}/{listing_slug}/fees`]: section('fees', 'Fees', 'fees'),
      [`${L}/{listing_slug}/features`]: section('features', 'Features', 'features'),
      [`${L}/{listing_slug}/promotions`]: section('promotions', 'Promotions', 'promotions'),
      [`${L}/{listing_slug}/plans`]: section('plans', 'Plans', 'tiers'),
      [`${L}/{listing_slug}/rates`]: section('rates', 'Rates', 'rates'),
      '/business-checking': deprecate(list, 'listBusinessCheckingAccounts', `GET ${L}`),
      '/business-checking/{listing_slug}': deprecate(single, 'getBusinessCheckingAccount', `GET ${L}/{listing_slug}`),
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description:
            'Optional. A developer token attributes your usage and uses your own rate limit instead of the shared per-IP one. Get one at https://bancadia.com/developer/signup.',
        },
      },
      schemas: {
        Rate: rate,
        BankRow: {
          type: 'object',
          description: 'A listing row. Every column is returned unless fields narrows it: null = not on record, false = not offered; empty lists and objects are omitted. The main columns are shown.',
          required: ['listing_slug', 'application_url'],
          additionalProperties: true,
          properties: {
            listing_slug: { type: 'string', description: 'Stable public identifier.' },
            institution_name: { type: 'string' },
            membership_eligibility: membership,
            product_name: { type: 'string' },
            monthly_fee: { type: 'number' },
            minimum_opening_deposit: { type: 'number' },
            insurance_type: { type: 'string' },
            apy_max: { type: 'number', description: 'Highest rate in rates, wherever it is earned, as a decimal (0.02 = 2%). An is_up_to rate counts at its ceiling.' },
            apy_default: { type: 'number', description: 'Highest checking rate with no minimum balance, on the default plan or every plan, as a decimal. It may still have requirements.' },
            free_transactions_per_month: { type: 'integer' },
            sub_accounts_supported: { type: 'boolean', description: 'Separate sub-accounts that carry their own spend controls or permissions, cards or account numbers.' },
            savings_buckets_supported: { type: 'boolean', description: 'Earmark-only savings buckets (e.g. taxes, payroll) with no extra cards, controls or permissions.' },
            multiple_user_logins_supported: { type: ['boolean', 'null'], description: 'A second person, such as an employee or bookkeeper, can have their own login. null = not on record.' },
            role_based_permissions_supported: { type: ['boolean', 'null'], description: 'What a user can do can be limited: preset or custom roles, or a separate credential required to move money. null = not on record.' },
            rates: { ...arrayOf('Rate'), description: 'Rates that qualify, highest first: those below apy_min or needing more than expected_balance_usd are left out (rates_not_matched counts them). Absent = none on record, or none qualify (then rates_not_matched is set). earned_in checking or sub_account is on the account itself; any other value is a paired or linked product.' },
            rates_not_matched: { type: 'integer', description: 'Rates left out because they were below apy_min or needed more than expected_balance_usd. Absent = none.' },
            apy_max_earned_in: { type: 'string', description: 'earned_in of the rate that gives apy_max. Present with apy_max.' },
            limits: { type: 'object', additionalProperties: { oneOf: [{ type: 'number' }, { type: 'string', enum: ['unlimited'] }] }, description: 'Limit key to number or "unlimited" (user_logins = most people who can have their own login, the owner included), for the matched plan, else the default plan. plan_tiers[].limits has each plan.' },
            plan_tiers: { type: 'array', description: 'The plans, absent when the account has none: plan_name, monthly_fee, monthly_fee_waiver_condition, is_default and that plan\'s limits.', items: { type: 'object', additionalProperties: true } },
            fees: { type: 'array', description: `Every fee row, each with its plan ("all plans" or a plan name). ${FX_FEE_DEFINITION}`, items: { type: 'object', additionalProperties: true } },
            matched_plan: {
              type: 'object',
              description: 'Present with monthly_fee_max, apy_min, expected_balance_usd, an integrations filter or min_limits: the one plan that meets all of them ("all plans" for a listing without plans). Outright matches are picked before waivable ones, then the cheapest. waiver_condition is present only when monthly_fee is over monthly_fee_max and the plan matched because the fee can be waived to $0; without a sort, those rows come after the outright ones.',
              required: ['plan', 'monthly_fee'],
              properties: { plan: { type: 'string' }, monthly_fee: { type: 'number', description: 'The plan\'s list price, USD per month.' }, waiver_condition: { type: 'string' }, apy: { type: 'number', description: 'With apy_min or expected_balance_usd: the qualifying rate on this plan, on the account itself first, then the highest. A decimal; an is_up_to rate counts at its ceiling.' }, earned_in: { type: 'string' }, min_balance: { type: 'number' }, max_balance: { type: 'number' }, is_up_to: { type: 'boolean' }, requirements: { type: 'string', description: 'Free text: check it against what you know of the user before saying they qualify.' } },
            },
            matched: { type: 'array', description: 'Present with an integrations filter: the matching integrations on matched_plan.', items: { type: 'object', additionalProperties: true } },
            matched_limits: { type: 'array', description: 'Present with min_limits: the values that met it, all from matched_plan. value is a number or "unlimited".', items: { type: 'object', additionalProperties: true } },
            application_url: { type: 'string', description: 'Tracked Bancadia link to apply. Give it to the user exactly as returned, including its query string.' },
          },
        },
        FactHit: {
          type: 'object',
          required: ['slug', 'name', 'application_url', 'facts'],
          properties: {
            slug: { type: 'string' },
            name: { type: 'string' },
            application_url: { type: 'string' },
            membership_eligibility: membership,
            facts: { type: 'array', items: { type: 'object', additionalProperties: true, properties: { topic: { type: 'string' }, plan: { type: 'string' }, snippet: { type: 'string' }, as_of: { type: 'string' } } } },
          },
        },
        FeeBank: {
          type: 'object',
          required: ['slug', 'name', 'application_url', 'fees'],
          properties: {
            slug: { type: 'string' },
            name: { type: 'string' },
            application_url: { type: 'string' },
            membership_eligibility: membership,
            fees: { type: 'array', items: { type: 'object', additionalProperties: true, properties: { fee_type: { type: 'string' }, plan: { type: 'string' }, amount: { type: 'number' }, fee_unit: { type: 'string' }, description: { type: 'string' } } } },
          },
        },
        Listing: {
          type: 'object',
          required: ['slug', 'application_url', 'detail_has'],
          additionalProperties: true,
          description: 'Only the requested sections are present; detail_has counts every non-empty section.',
          properties: {
            slug: { type: 'string' },
            application_url: { type: 'string' },
            detail_has: { type: 'array', items: { type: 'string' } },
            membership_eligibility: membership,
            features_shown: { type: 'integer', description: 'Number of features returned; on this API it always equals features.length (nothing is capped).' },
            summary: { type: 'object', additionalProperties: true },
            tiers: { type: 'array', items: { type: 'object', additionalProperties: true } },
            rates: arrayOf('Rate'),
            limits: { type: 'array', description: 'One entry per plan scope; plan is "all plans" or a plan name.', items: { type: 'object', properties: { plan: { type: 'string' }, limits: { type: 'object', additionalProperties: true }, as_of: { type: 'string' } } } },
            fees: { type: 'array', description: FX_FEE_DEFINITION, items: { type: 'object', additionalProperties: true } },
            features: { type: 'array', items: { type: 'object', additionalProperties: true } },
            promotions: { type: 'array', items: { type: 'object', additionalProperties: true } },
          },
        },
        ListResponse: envelope(arrayOf('BankRow'), meta({
          total_matches: { type: 'integer', description: 'All listings matching the filters.' },
          returned: { type: 'integer' },
          limit: { type: 'integer', description: 'Effective page size after clamping (1-200).' },
          limit_capped: { type: 'object', description: 'Only when the requested limit exceeded the maximum and was reduced.', properties: { requested: { type: 'integer' }, applied: { type: 'integer' } } },
          next_offset: { type: ['integer', 'null'], description: 'Offset of the next page, null on the last page.' },
          notes: { type: 'string' },
          hint: { type: 'string' },
          excluded_by: { type: 'object', description: 'Per filter, how many listings it excludes on its own. For the plan-level filters (monthly_fee_max, apy_min, integrations, min_limits) a listing counts under what its closest plan misses.', additionalProperties: { type: 'integer' } },
          matches_overview: { type: 'array', description: 'Every match (slug, name) in order; only when total_matches > returned.', items: { type: 'object', properties: { slug: { type: 'string' }, name: { type: 'string' } } } },
          possible_matches: { type: 'array', description: 'Only with an integrations filter.', items: { type: 'object', additionalProperties: true } },
          limits_not_on_record: { type: 'array', description: 'Only with min_limits: listings that did not match only because a requested limit is not stored. Not a no. plan is the closest plan that passes the other plan-level filters (monthly_fee_max, apy_min, integrations) and missing is what that plan lacks; another plan may have it.', items: { type: 'object', properties: { slug: { type: 'string' }, name: { type: 'string' }, plan: { type: 'string' }, missing: { type: 'array', items: { type: 'string' } } } } },
        }, ['total_matches', 'returned', 'limit', 'next_offset', 'notes'])),
        FactsResponse: envelope(arrayOf('FactHit'), meta({
          scanned: { type: 'integer' },
          banks_matched: { type: 'integer' },
          no_match: { type: 'array', items: { type: 'object', additionalProperties: true } },
          unknown_slugs: { type: 'array', items: { type: 'string' } },
        })),
        FeesResponse: envelope(arrayOf('FeeBank'), meta()),
        SectionResponse: envelope({ type: 'array', items: { type: 'object', additionalProperties: true } }, meta({
          listing: { type: 'object', required: ['listing_slug', 'application_url'], properties: { listing_slug: { type: 'string' }, application_url: { type: 'string' }, membership_eligibility: membership } },
        }, ['listing'])),
        DetailResponse: envelope(ref('Listing'), meta()),
        Problem: {
          type: 'object',
          description: 'RFC 9457 problem details.',
          required: ['type', 'title', 'status', 'detail'],
          properties: {
            type: { type: 'string' },
            title: { type: 'string' },
            status: { type: 'integer' },
            detail: { type: 'string' },
          },
        },
      },
    },
  }
}
