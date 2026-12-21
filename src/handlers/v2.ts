import { createSupabaseClient } from '../lib/supabase'
import type { Env } from '../types'

export type RpcResult = { data: unknown; error: { message: string; code?: string } | null }
type Args = Record<string, unknown>

const rpc = (env: Env, fn: string, params: Args): Promise<RpcResult> =>
  createSupabaseClient(env).rpc(fn as never, params as never) as unknown as Promise<RpcResult>

// Tool arguments that are not filters, and the two renamed rank args.
const NOT_FILTERS = new Set(['fields', 'limit', 'offset'])
const RENAME: Record<string, string> = { rank_industries: 'target_industries', rank_profiles: 'target_business_profiles' }

// REST (full) drops fields an agent never needs: source links and institution/affiliate noise. Keys only, at any depth.
const REST_DROP = new Set(['source_url', 'source_page', 'source', 'institution_logo_url', 'institution_support_email', 'is_verified', 'affiliate_disclosure'])
const stripKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(stripKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !REST_DROP.has(k)).map(([k, x]) => [k, stripKeys(x)]))
  : v
const forRest = (r: RpcResult, opts?: HandlerOpts): RpcResult => (opts?.full ? { ...r, data: stripKeys(r.data) } : r)

// Undefined params are dropped by JSON serialization, so the DB defaults apply.
export type HandlerOpts = { full?: boolean }
export const V2_HANDLERS: Record<string, (args: Args, env: Env, opts?: HandlerOpts) => Promise<RpcResult>> = {
  list_business_checking: async (a, env, opts) =>
    forRest(await rpc(env, 'list_business_checking', {
      p_filters: Object.fromEntries(Object.entries(a).filter(([k]) => !NOT_FILTERS.has(k)).map(([k, v]) => [RENAME[k] ?? k, v])),
      p_fields: a.fields,
      p_limit: a.limit,
      p_offset: a.offset,
      ...(opts?.full ? { p_full: true } : {}),
    }), opts),
  search_facts: async (a, env, opts) =>
    forRest(await rpc(env, 'search_listing_facts', {
      p_query: a.query, p_slugs: a.slugs, p_topic: a.topic, p_per_bank: a.per_bank, p_max_banks: a.max_banks, p_max_chars: a.max_chars,
    }), opts),
  fees_by_type: async (a, env, opts) =>
    forRest(await rpc(env, 'fees_by_type', { p_fee_types: a.fee_types, p_slugs: a.slugs, p_plan: a.plan }), opts),
  // opts.full is internal (REST only): every handler strips the noise keys; the list returns every field, fees and up to 200 rows;
  // get_listing lifts the feature cap and adds the detail fields.
  get_listing: async (a, env, opts) => {
    const r = await rpc(env, 'get_listing_sections', {
      p_slugs: a.slugs, p_sections: a.sections, p_query: a.query,
      ...(opts?.full ? { p_max_features: 0, p_feature_chars: 0, p_full: true } : {}),
    })
    return forRest(r, opts)
  },
}
