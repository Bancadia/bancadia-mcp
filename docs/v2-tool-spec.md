# Bancadia MCP v2 tool spec (token-efficiency project)

Normative for Phase 2B. The DB contract is `bancadia-db/plans/mcp-db-contract.md` (migrations 072-076); this file
says what the Worker does on top of it. Tests that encode this file live in `src/__tests__/v2-*.test.ts` and
`src/__tests__/integration/v2-*.integration.test.ts`. The v2 tool manifest (names, schemas, descriptions) is
`docs/v2-tool-manifest.json`: **the v2 `tools/list` result must deep-equal it** (a test enforces this).

## 1. Tool surface

The MCP tools are `list_business_checking`, `search_facts`, `fees_by_type` and `get_listing`; REST serves the same four. The earlier `legacy` profile (`query_business_checking`, `get_business_checking_listing`), the `MCP_PROFILE` env var and the session-stored profile are retired. `X-Bancadia-Profile` and `?profile=` are ignored, so a client that asks for `legacy` is served these tools; the old tool names are the unknown-tool error (`-32601`, HTTP 404). `GET /.well-known/mcp` and `tools/list` list the four tools. `query_events.profile` is always written as `v2`.

## 2. Arguments

The exact JSON Schemas are in `docs/v2-tool-manifest.json`. No JSON-Schema `enum`s are used (they would break case-insensitivity and cost tokens); valid values are in descriptions and in the DB error text.

### list_business_checking -> `rpc('list_business_checking', { p_filters, p_fields, p_limit, p_offset })`
- `p_filters` gets only the keys the caller sent. Mapping: same name for `monthly_fee_max, minimum_opening_deposit_max, entity_types_accepted, available_states, insurance_type, rtp_network, cash_deposit_available, sub_accounts_supported, savings_buckets_supported, multiple_user_logins_supported, role_based_permissions_supported, rtp_supported, accounting_integration_available, tax_integration_available, expense_integration_available, interest_bearing, has_active_promotion, remote_deposit_capture, check_writing_available, multicurrency_support, bill_pay_available, virtual_cards_available, corporate_card_available, physical_debit_card_available, min_insured_usd, free_transactions_min, apy_min, expected_balance_usd (`balance_usd` is the old name, still accepted and passed through unchanged; not in `tools/list`), integrations_any, integrations_all, min_limits, sort`; **`rank_industries` -> `target_industries`, `rank_profiles` -> `target_business_profiles`** (rank only; the DB never excludes on them). `fields` -> `p_fields`; `limit` -> `p_limit`; `offset` -> `p_offset`. Omit `p_fields`/`p_limit`/`p_offset` when not sent (DB defaults: default fields, 7, 0).
- `has_active_promotion` (boolean; DB migration 078): true = at least one active promotion (`expiry_date` null or >= today), false = none; rows then include `promotions` (active only) even when `fields` omits it; counts in `excluded_by`. A non-boolean is `invalid_args` (Worker type check, or DB 22023). When it is sent (true or false) the list `notes` gets the extra sentence `Promotions are recorded for only some banks; no promotion listed may mean not recorded.` (absence of promotions means not recorded, not none exist).
- Definitions: `sub_accounts_supported` = separate sub-accounts that carry their own spend controls or permissions, cards or account numbers; `savings_buckets_supported` = earmark-only savings buckets (e.g. taxes, payroll) with no extra cards, controls or permissions; `multiple_user_logins_supported` = a second person, such as an employee or bookkeeper, can have their own login; `role_based_permissions_supported` = what a user can do can be limited (preset or custom roles, or a separate credential required to move money). The last two are nullable (DB migration 136): unknown is excluded by a `true` filter and counted in `excluded_by`. The limit key `user_logins` (`min_limits`) is the most people who can have their own login, the owner included.
- DB migration 079: the 7 new booleans behave like `cash_deposit_available`; `min_insured_usd` (USD) matches on the best of standard and extended limit and adds the three insurance fields to rows. A non-boolean/non-number is `invalid_args` (Worker type check, or DB 22023). Keys named in `fields`, plus columns of boolean filters in use, keep `false`/`null` (rows stay slim otherwise); `outgoing_domestic_wire_fee_note` is not selectable and appears next to its parent value.
- Clamping is the DB's: limit < 1 -> 1, limit > 20 -> 20, response `limit` is the effective one. The Worker never clamps or post-filters. REST list only (`p_full`, bancadia-db 135): default and max 200, every column plus `fees`, plan `limits` inside `plan_tiers`.
- `rank_*` have no exclusion semantics; `available_states: ["ALL"]` is accepted (matches listings that are nationwide).

### search_facts -> `rpc('search_listing_facts', { p_query, p_slugs, p_topic, p_per_bank, p_max_banks, p_max_chars })`
`query` required (empty string passes the Worker and is rejected by the DB: `p_query must not be empty`), `slugs`, `topic`, `per_bank` (1-5, default 2), `max_banks` (1-20, default 10), `max_chars` (40-600, default 220). Omit unsent params.

### fees_by_type -> `rpc('fees_by_type', { p_fee_types, p_slugs, p_plan })`
`fee_types` required (1-5), `slugs`, `plan` (default `default`). The DB returns `{results, returned_ids}`; at most 6 rows per bank, per-bank `fees_omitted: n` when capped; `description` is dropped when `amount_note` exists.

### get_listing -> `rpc('get_listing_sections', { p_slugs, p_sections, p_query })`
`slugs` required (1-4), `sections` (default `summary, tiers, rates`, i.e. omit `p_sections`), `query` (passed as `p_query`, never case-folded: only matching features). Features are capped (8, 200 chars each): per listing `features_shown`, and `features_truncated: true` when rows or text were cut.

### Normalization (module `src/lib/normalize-args.ts`, `normalizeArgs(toolName, args)`)
Pure, returns a new args object, run after `validateArgs` and before the DB call:
- `integrations_any/all` resolve against `integration_vocab` (slug, label or alias). Besides third-party products it holds `in_house` kinds (`native-ar` invoicing/AR, `native-ap` bill management/AP, `native-tax-planning`, `native-bookkeeping`) for software the bank ships itself; those never set `accounting_integration_available` (third-party sync only) and carry no `connection_method`. `tap-to-pay` (kind `payments`) is accepting card payments on the business's own phone with no reader, usually Stripe/Square-powered.
- lower-cased (and trimmed): `insurance_type, rtp_network, sort, entity_types_accepted[], integrations_any[], integrations_all[], rank_industries[], rank_profiles[], fields[], min_limits` keys, `topic`, `fee_types[]`, `sections[]`, `slugs[]` (all tools).
- upper-cased (and trimmed): `available_states[]`.
- `plan` is passed trimmed, not case-changed (the DB compares case-insensitively).
- `query` (both tools), numbers and booleans untouched.
- Worker-side state validation: each `available_states` item must be `ALL` or one of the 50 states, DC, PR, VI, GU, AS, MP; otherwise `invalid_args` with message `Unknown state: ZZ. Valid states: AL, AK, ...` (DB gap: the DB accepts any string).

### Type checks (`validateArgs`, extend for the new schema types)
Add `integer` (finite whole number) and `object` (plain object; `additionalProperties.type` checked per value) to `src/lib/validate-args.ts`. `limit: "abc"`, `limit: 2.5`, `min_limits: {"sub_accounts": "x"}` -> `invalid_args` naming the argument.

## 3. Responses (MCP: `result.content[0].text` is `JSON.stringify` of the object below)

Rows are JSON objects. Slim: null/false/`[]`/`{}`/`""` are omitted by the DB; absence means false or unknown, `0` is kept. The Worker adds nothing but `notes`, `hint` and the tagged `application_url`, and removes `returned_ids`. **Affiliate status is never exposed**: no key anywhere in any response may be or start with `is_affiliate`, `tracker_url`, `affiliate_` (promo prose containing the word "affiliates" is fine).

### list_business_checking
```json
{
  "total_matches": 13, "returned": 2, "limit": 2, "next_offset": 2,
  "rows": [
    {"listing_slug": "novo-business-checking", "institution_name": "Novo Platform Inc.", "product_name": "Novo Business Checking",
     "monthly_fee": 0.00, "minimum_opening_deposit": 0, "insurance_type": "fdic",
     "application_url": "https://bancadia.com/go/novo/business-checking?src=mcp&qr=7d0c0e1e-2b8f-4f0a-9a43-0f6f3c1f9a11"}
  ],
  "excluded_by": {},
  "matches_overview": [{"slug": "novo-business-checking", "name": "Novo Platform Inc."}, "... all 13 matches, unpaginated order ..."],
  "notes": "Absent field = not offered or not published; true with no amount = offered, amount not published. Use fields to select more columns.",
  "hint": "Free-text fee and feature details are searchable: call search_facts(query, slugs) or get_listing(slugs, sections)."
}
```
- `next_offset` is `null` on the last page. `excluded_by` (per filter, how many listings it fails on its own; only non-zero keys; may be `{}`), `matches_overview` (**only when `total_matches > returned`**, `{slug,name}` only, no `application_url`, same order as the unpaginated result), `possible_matches` (`[{slug,name,application_url,snippet}]`, when an integrations filter or `min_insured_usd` was used; insurance entries mean extended coverage offered, amount not published) are passed through from the DB. Rows with an integrations filter carry `matched[]` (`{integration, connection_method?, plan, note}`), with `min_limits` `matched_limits[]` (`{key, value, plan}`).
- **Plan-level filters** (`monthly_fee_max`, `integrations_any`, `integrations_all`, `min_limits`, `apy_min`; DB migration 121): a listing matches when **one plan** meets every one given. A listing without plans is one plan (`"all plans"`) priced at its `monthly_fee`, with the waiver of its `monthly_maintenance` fee row; feature rows with no plan apply to every plan. A plan passes `monthly_fee_max` outright (`monthly_fee <=` cap) or, when its fee is over the cap, conditionally if it has a waiver condition and the cap is `>= 0` (the waived fee is $0). A plan's APY is its best qualifying rate among those on that plan or on every plan: a rate on the account itself (`checking`, `sub_account`) first, then the highest; with `expected_balance_usd`, a rate whose `min_balance` is above it does not count (`max_balance` is never filtered, and `expected_balance_usd` alone excludes no listing). An `is_up_to` rate counts at its ceiling, in `apy_min` and in the APY sorts. Rows then carry `matched_plan: {plan, monthly_fee, waiver_condition?, apy?, earned_in?, min_balance?, max_balance?, is_up_to?, requirements?}` (list price; `waiver_condition` only when conditional; the rate fields are the best qualifying rate on that plan, with `apy_min` or `expected_balance_usd`). The plan is chosen per listing: fewest unmet filters first (a plan short only of unstored limits before other near-misses), then fewer unstored requested limit keys, then outright before waivable, then one with a qualifying rate on the account itself, then cheapest `monthly_fee`, then `sort_order`. Across listings, when `apy_min` or `expected_balance_usd` is sent, listings whose qualifying rate is on the account itself (`checking`, `sub_account`) rank before those with only a linked rate (ranking is separate from the plan choice above); `matched` and `matched_limits` come from the matched plan. The row's `monthly_fee` stays the listing's own. `excluded_by` counts a non-matching listing under the plan-level keys its closest plan misses (fewest misses; a plan short only of unstored limits first). `limits_not_on_record` considers only plans that pass the other plan-level filters.
- **Membership** (DB migration 138). `membership_eligibility` (free text, who may join the institution) is on every listing object of all four tools (`rows`, `matches_overview`, `possible_matches`, `limits_not_on_record`, `hits`, `no_match`, `fees_by_type` results, `listings`) and on REST sub-resource `meta.listing`. Always returned, never requested; the key is absent when no membership is needed. No filter or enum: the caller judges the user against the text.
- **Rates** (DB migrations 123, 124). Default rows carry `rates`: the rates that qualify, highest first, empty keys omitted: rates below `apy_min` or with `min_balance` above `expected_balance_usd` are left out and counted in `rates_not_matched` (omitted when 0). `apy_max_earned_in` says where `apy_max` is earned (not selectable). A row is `apy`, `earned_in`, and only when set `plan` (absent = every plan), `is_up_to` (only when true), `min_balance`, `max_balance`, `requirements` (free text: check it against what is known of the user), `plan_monthly_fee`, `plan_waiver_condition` (that plan's price). `limits` is a `fields` value (not a default): one flat object of limit key to number or `"unlimited"` for the matched plan, else the default plan. `get_listing` has a `limits` section (per plan scope; not a DB default, but the ChatGPT and Claude surfaces request it by default). The `get_listing` `rates` section is unfiltered. `source_url` and `as_of` appear only in `get_listing`'s `rates` section. `earned_in`: `checking`, `sub_account` (inside checking), `savings`, `money_market_account`, `money_market_fund`, `cash_sweep`, `treasury_securities`, `certificate_of_deposit`, `investment_portfolio`. `apy_max` (highest rate), `apy_default` (highest `checking` rate with no minimum, on the default plan or every plan) and `interest_bearing` (a `checking` rate exists) are calculated from these rows.
- **`is_up_to`**: `is_up_to: true` means `apy` is the most this rate pays, not what a customer is assured. They may earn less, and the bank does not publish what earns the full figure. Say "up to" when quoting it. It does not describe balance tiers: published tiers are separate rows. When the flag is absent, `apy` is the published rate for that row's plan, balances and requirements; it can still change.
- `notes`: always present, a single-line string (no `\n`, <= 300 chars) containing the words "Absent" and "not published". `hint`: present iff `returned > 0`; one line containing `search_facts`.
- Sort (DB): hard filters exclude, then client `sort`, then outright before waivable (`matched_plan.waiver_condition`) matches, then target-segment rank score, then monthly fee ascending, then institution name A-Z, then product name A-Z (both lowercased), then id. Affiliate status plays no part in ordering (migration 129).

### search_facts
```json
{"hits": [{"slug": "found-online-business-checking", "name": "Indie Technologies, Inc. dba Found",
           "application_url": "https://bancadia.com/go/found/online-business-checking?src=mcp&qr=...",
           "facts": [{"topic": "fees", "plan": "all plans", "snippet": "One free cash deposit each month; after that a $2.00 fee ...",
                      "source_url": "https://found.com/help/funding-your-found-account/can-i-deposit-cash", "as_of": "2026-11-09"}]}],
 "scanned": 2, "banks_matched": 2,
 "no_match": [{"slug": "...", "name": "...", "application_url": "...tagged..."}],
 "unknown_slugs": ["nope"]}
```
`relaxed: true` appears when a zero-hit multi-term AND query was retried as OR. `no_match` only when `slugs` was sent; `unknown_slugs` only when some slug is not an active checking listing. Each bank appears once in `hits` (link once per bank, however many facts). `application_url` on every hit and every `no_match` entry.

### fees_by_type
MCP result text is the **bare array** (`.results` of the DB value; `returned_ids` removed):
```json
[{"slug": "citibank-streamlined-checking", "name": "Citibank, N.A.", "application_url": "https://bancadia.com/go/citibank/streamlined-checking?src=mcp&qr=...",
  "fees": [{"fee_type": "cash_deposit", "plan": "all plans", "amount": 0.35, "amount_status": "set", "fee_unit": "per_100",
            "free_allowance": {"amount": 5000, "unit": "usd", "period": "month"},
            "amount_note": "$0 for first $5,000 per month; $0.35 per $100 on amounts above $5,000 (New York)", "description": "..."}]}]
```

### get_listing
```json
{"listings": [{"slug": "relay-business-checking", "application_url": "https://bancadia.com/go/relay/business-checking?src=mcp&qr=...",
               "detail_has": ["tiers:3", "fees:17", "features:55"],
               "tiers": [{"plan_name": "Starter", "monthly_fee": 0.00, "is_default": true}],
               "fees": [{"fee_type": "monthly_maintenance", "plan": "all plans", "amount": 0.00, "description": "..."}]}],
 "not_found": ["nope"]}
```
Only requested sections are present (`summary`, `tiers`, `rates`, `fees`, `features`, `promotions`); `rates` is the list rows' shape plus `source_url` and `as_of`; `detail_has` is always present and counts every non-empty section. Expired promotions (`expiry_date < current_date`) are never emitted, and `promotions:N` in `detail_has` agrees. `not_found` only when non-empty. Order = input order.

## 4. application_url tagging (`src/lib/tag-response.ts`)

After the DB returns (and after `returned_ids` is removed) `runTool` runs the post-projection step:

`tagResponse(toolName, payload, { src, qr }): payload` — for every bank-bearing row, turns the stored relative path (`/go/x/y`) into `https://bancadia.com/go/x/y` and appends `src` (`mcp` | `rest`) and `qr` (= the call's `query_events.request_id`) via `tagApplicationUrl` (never overwriting an existing param). Bank-bearing rows per tool:

| tool | paths |
|---|---|
| list_business_checking | `rows[]`, `possible_matches[]` (NOT `matches_overview[]`: link-free by design) |
| search_facts | `hits[]`, `no_match[]` |
| fees_by_type | each element of the (unwrapped) array |
| get_listing | `listings[]` |

Then `assertAllTagged(toolName, payload): void` throws `Error` (message starts `untagged application_url`) if any bank-bearing row lacks a string `application_url` that starts with `https://bancadia.com/`, has no `src`, or has no `qr`. `runTool` treats the throw as a server error (`status: 'error'`, logged as `error`; the client gets the generic internal error, never an untagged payload). `application_url` is always present on those rows, including under `fields` selection, paging and multi-slug; `possible_matches` entries are tagged and asserted like rows; `matches_overview` never carries one (by design).

## 5. Errors

- Argument errors from `validateArgs`/state validation: MCP `-32602` with the message; REST 400 problem+json.
- DB exception with SQLSTATE `22023` (PostgREST `error.code === '22023'`): pass `error.message` through verbatim as `invalid_args` (it lists the valid values, e.g. `Unknown insurance type: bogus. Valid insurance types: fdic, ncua, uninsured`). MCP `-32602`, REST **400** (never 500), logged `status='invalid_args'`.
- Any other DB error or a tagging-assert failure: MCP `-32603` generic message, REST 500 generic, logged `status='error'`; the raw error stays in Worker logs.
- `src/lib/db-errors.ts`: `mapDbError(error: { message: string; code?: string }): { kind: 'invalid_args'; message: string } | { kind: 'error' }`.
- REST single-listing route: `not_found` -> 404 problem.

## 6. Logging (`query_events`, `query_match_events`)

One `query_events` row per call (also for `invalid_args` and `error`):

| column | value |
|---|---|
| request_id, tool_name, session_id, channel, user_agent, developer_id | as today (tool_name = the v2 tool name) |
| query_filters | the args as received (before normalization) |
| status | `ok` / `invalid_args` / `error` |
| profile | always `v2` |
| result_count | rows returned: list `returned`; search_facts `hits.length`; fees_by_type `results.length`; get_listing `listings.length` |
| total_matches | list `total_matches`; search_facts `banks_matched`; fees_by_type `results.length`; get_listing `listings.length`. null on errors |
| offset | list: the effective offset (`max(args.offset ?? 0, 0)`); other tools null |
| fields | list: normalized `fields` array if sent, else null; other tools null |

`query_match_events`: only for banks in the DB function's `returned_ids` (`listing_id = id`, `listing_slug = slug`, `result_rank = rank` (global rank incl. offset), `institution_id = null`). Never for matches beyond the page, `matches_overview`, `possible_matches`, `no_match` or `not_found`. `returned_ids` (and any other key the DB marks internal) is removed from every client response (MCP and REST).

## 7. REST (always v2)

All routes: same auth/rate-limit/CORS/headers as today; query params are exactly the tool schema properties (arrays comma separated; `limit`/`offset` integers; `min_limits=sub_accounts:12,daily_check_deposit_limit_usd:2`, i.e. `key:number` pairs); unknown params 400; `parseQueryParams` gains `integer` and `object` types. Envelope `{ data, meta }`; `meta` always has `count` (= number of items in `data`), `request_id`, `filters` (parsed args).

| route | tool | data | extra meta |
|---|---|---|---|
| `GET /v1/business-checking-listings` | list_business_checking | **array of listing rows** (every column and fee row; default and max 200) | `total_matches, returned, limit, next_offset, notes, hint?, excluded_by?, matches_overview?, possible_matches?` |
| `GET /v1/business-checking-listings/{listing_slug}` | get_listing (one slug; optional `?sections=`; internal `full`) | the one listing object: by default ALL seven sections, uncapped (see below) | none (`count: 1`) |
| `GET /v1/business-checking-listings/{listing_slug}/fees` \| `/features` \| `/promotions` \| `/plans` \| `/rates` | get_listing (one slug, `sections` fixed: fees, features, promotions, tiers, rates) | that section's array, complete and uncapped (`[]` if none); **no query params allowed** (unknown -> 400) | `listing: {listing_slug, application_url}` (tagged) |
| `GET /v1/business-checking-listings/-/fees` | fees_by_type | array of banks | none |
| `GET /v1/business-checking-listings/-/facts` | search_facts | `hits` array | `scanned, banks_matched, no_match?, unknown_slugs?` |
| `GET /v1/business-checking` and `/v1/business-checking/{listing_slug}` | **deprecated aliases**: same handlers as the first two rows | same | same; responses carry `Deprecation: true` and `Link: </v1/business-checking-listings[/{slug}]>; rel="successor-version"` |

REST has no token budget, so the single-listing and sub-resource routes call `get_listing_sections` with `p_max_features: 0, p_feature_chars: 0, p_full: true` (bancadia-db 130, 131), via an internal `runTool` option `{ full: true }` that is never a tool argument, never in the manifest and never in the logged `filters`. Without `?sections=` the single route requests `summary, tiers, rates, fees, features, promotions, limits` (the MCP `get_listing` tool's default stays `summary, tiers, rates`); `?sections=` narrows it. Features are never capped or truncated (no `features_truncated`). `p_full` adds summary keys (`application_method`, `product_disclosure_overview_url`, `minimum_balance_to_waive_fee`, `time_in_business_required_months`, `minimum_annual_revenue`, `us_based_business_required`, `multiple_accounts_allowed`, `deposit_insurance_extended`, `verification_source`, `effective_date`, `expiry_date`, `country`, `currency`, every non-null checking boolean with `false` kept, and always `target_industries` / `target_business_profiles`, empty arrays when untagged), fees `waivable`, `as_of`. The Worker then drops these keys at any depth on every REST data route, including `/-/facts` and `/-/fees` (`source_url`, `source_page`, `source`, `institution_logo_url`, `institution_support_email`, `is_verified`, `affiliate_disclosure`; `as_of` and `verification_source` stay), to save agent tokens. `listing_sources`, tracker URLs and affiliate flags are never returned. MCP is unchanged.

`-` is the wildcard path segment meaning "across all listings" (use `-` in place of `{listing_slug}`); it is never a slug: `.../-`, `.../-/features|promotions|plans|rates` and any other `-/x` are 404. `/-/fees` and `/-/facts` are registered before the `{listing_slug}` routes. Unknown slug on the single or a sub-route (the DB's `not_found`) -> 404. There is no `/compare` and no top-level `/facts` or `/fees` (never deployed, no aliases; under the deprecated `/business-checking/{listing_slug}` alias those words are just unknown slugs -> 404). Sub-route logging is `tool_name = get_listing` with `query_filters = {slugs:[slug], sections:[section]}`. `application_url` tagging uses `src=rest`, `qr` = `X-Request-Id`. `src/lib/openapi.ts` generates the document for all 11 operations (the two aliases are `deprecated: true`); the generated document is checked in as `docs/openapi-rest.json` (printed by `scripts/print-openapi.ts`) and a test fails on drift. `openapi.yaml` (the hand-written MCP transport document) must list the 4 v2 tool names alongside the 2 legacy ones. `npm run lint:openapi` (Redocly) must pass in CI.

## 8. Token budgets

Guard: `tokens ~= chars / 2.16` (a fixed ratio measured on the real tokenizer for this JSON; the old chars/2.6 under-counted by about 20%). Do not use chars/4. For real counts run `cd go-to-market/demo-benchmark && npm run -s exp:tokcount -- /abs/path/file.json` (it uses that project's own key and prints only the count).
- v2 `tools/list` payload `JSON.stringify(tools)` <= **5,300** tokens (raised from 4,900 on 2026-12-30 to carry the `foreign_transaction` definition on `fees_by_type` and `get_listing`, 5,149 measured; before that raised from 3,800 on 2026-12-09 with Scott's approval for the limits and rates work: `expected_balance_usd`, the `limits` field and section, the earned_in, matched_plan, rates_not_matched and ranking guidance, and the 35 `min_limits` keys; 4,440 measured, ceiling = measured + ~10%; before that from 3,630 on 2026-12-08 with Scott's approval for `balance_usd`, `rates` and the `is_up_to` wording, 3,789 measured; before that from 3,625 on 2026-12-07 for headroom after `monthly_fee_max` and `apy_min` gained plan wording, 3,625 measured; earlier that day from 3,600 with Scott's explicit approval: when new wording does not fit, a small, deliberate raise is preferred to trimming existing descriptions. Before that, raised from 3,400 to carry the full `rank_industries` / `rank_profiles` vocabularies, ~160 tokens; this is a project guard from the benchmark, where the tool schema was ~37% of input billed every turn, not a protocol limit. Errors do list valid values but a failed call costs a whole turn, ~5k tokens in the benchmark, so naming the values is cheaper than guessing wrong. Earlier: manifest 7,134 chars; 3,197 real tokens, up from 2,649 for 5,718 chars before the 079 filters, the full `fields` list and `query`). Do not shorten unit hints (e.g. the `apy_min` decimal note).
- Default list response (no args, 7 rows, fully tagged, as the MCP text) <= **7,000** tokens (raised from 5,000 on 2026-12-30: every rate earned in an account linked to checking is returned, 6,037 measured with Axos), and a 20-row response <= **14,000** (11,131 measured). Expect to revisit as listings and rates grow.
- `scripts/measure-tokens.mjs` prints both numbers for a running Worker or the local DB; the tests assert the same bounds.

## 9. Files 2B is expected to change or add

New: `src/lib/tools-v2.ts` (manifest, must equal `docs/v2-tool-manifest.json`), `src/lib/normalize-args.ts`, `src/lib/tag-response.ts`, `src/lib/db-errors.ts`, `src/handlers/v2.ts` (4 rpc handlers), `scripts/measure-tokens.mjs`, `docs/openapi-rest.json`.
Changed: `src/index.ts` (v2 result wrapping), `src/lib/session.ts`, `src/lib/run-tool.ts` (v2 pipeline: validate, normalize, rpc, map errors, strip internals, tag, assert, log), `src/lib/analytics.ts` (new columns, `returned_ids`-based match rows), `src/lib/validate-args.ts`, `src/rest/router.ts` and `params.ts`, `src/lib/openapi.ts`, `openapi.yaml`, `README.md`, `CLAUDE.md`, `package.json` (`measure:tokens`).
Existing tests that encode the old REST/`query_business_checking`-over-REST behavior and must be migrated by 2B (they are not edited in phase 2A): `rest-router.test.ts`, `openapi.test.ts` (mapper contract), `rate-limit.test.ts` / `auth.test.ts` REST cases that assert the legacy REST body, and `integration/rest-business-checking.integration.test.ts`.

## 10. Known DB gaps / ambiguities

1. `available_states` values are not validated by the DB (see state validation above; Worker-side).
2. `fees_by_type` and `get_listing_sections` have no `matches_overview`/paging; `search_facts` has no offset.
3. `no_match: []` is returned (empty) when `slugs` was sent and every bank hit; tests accept empty arrays.
