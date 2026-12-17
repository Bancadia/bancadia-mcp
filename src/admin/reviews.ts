import { z } from 'zod'
import type { Json } from '../lib/database.types'
import { problem, type ProblemStatus } from '../rest/problem'
import { DB_STATUS, UUID, adminApp, body, db, detailsExpectSchema, mutate, ok, updateDetails, type C } from './base'
import { verifierProblem, type VerifierRun } from './verifier-health'
import { RESOURCES, createSchema, detailsSchema, updateSchema, type ResourceName } from './resources'

// Verifier review queue, mounted at /v1/reviews (src/index.ts): same middleware as /v1/listings (./base.ts).
// Decisions are the only writes here; listing data changes go through admin_mutate like the listings routes, so
// they are audited in listing_audits. Design: bancadia-app-admin docs/plans/verifier-agent-architecture.md 2.3b/2.4.
const reviews = adminApp()

const BUCKET = 'verification-snapshots'
const SIGNED_URL_SECONDS = 600
const BULK_CAP = 500
const STATES = ['open', 'applied', 'accepted', 'accepted_unsourced', 'rejected_extraction', 'source_fixed', 'dismissed', 'superseded']
const KINDS = [
  'value_changed', 'unsupported', 'absence_unsourced', 'statement_contradicted', 'slot_order', 'conflict', 'new_item',
  'missing_item', 'better_source', 'source_superseded', 'source_gone', 'source_moved', 'manual_check',
  'proof_lost', 'proof_missing', 'consistency', 'fee_appeared', 'source_unreadable',
] as const
const REVIEW_COLUMNS =
  'id, listing_id, fact_check_id, run_id, kind, resource, row_id, proposed_call, before_values, evidence, reason, state, ' +
  'decision_note, decided_by, decided_at, created_at, updated_at'
const EMBEDS =
  'listing:business_deposit_accounts(listing_slug, product_name), fact_check:fact_checks(stored_value, found_value, quote, source_url, last_checked_at)'

type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
type Fail = { ok: false; status: ProblemStatus; detail: string }
const fail = (status: ProblemStatus, detail: string): Fail => ({ ok: false, status, detail })
const fromDb = (e: { message: string; code?: string }): Fail => {
  const status = DB_STATUS[e.code ?? '']
  if (status) return fail(status, e.message)
  console.error(`admin reviews db error (code=${e.code})`, e.message)
  return fail(500, 'Internal error while processing the request. Please retry.')
}

const flatten = ({ listing, fact_check, ...r }: Row): Row => ({
  ...r, listing_slug: listing?.listing_slug ?? null, product_name: listing?.product_name ?? null, fact_check: fact_check ?? null,
})

// The stored row a review is about, so the admin card can show its full text. One query per resource table for the
// whole page (never per review); a failed lookup only drops the decoration, the review itself still loads.
const ROW_COLUMNS = {
  fees: { text: 'description', category: 'fee_type' },
  features: { text: 'description', category: 'category', page: 'source_page' },
  promotions: { text: 'condition_description' },
  'plan-tiers': { text: 'plan_name' },
  rates: { text: 'requirements', category: 'earned_in' },
} as const satisfies Partial<Record<ResourceName, { text: string; category?: string; page?: string }>>

async function attachRows(c: C, reviews: Row[]): Promise<Row[]> {
  const rowOf = new Map<string, Row>()
  const planNames = new Map<string, string>()
  const wanted = (name: string) => [...new Set(reviews.filter((r) => r.resource === name && UUID.test(r.row_id ?? '')).map((r) => r.row_id as string))]
  for (const name of Object.keys(ROW_COLUMNS) as (keyof typeof ROW_COLUMNS)[]) {
    const ids = wanted(name)
    if (!ids.length) continue
    const cols = ROW_COLUMNS[name] as { text: string; category?: string; page?: string }
    const hasPlan = name === 'fees' || name === 'features' || name === 'rates'
    const select = ['id', cols.text, cols.category, cols.page, hasPlan ? 'plan_tier_id' : undefined].filter(Boolean).join(', ')
    const { data, error } = await db(c).from(RESOURCES[name].table).select(select).in('id', ids)
    if (error) { console.error(`admin reviews row lookup failed (table=${RESOURCES[name].table})`, error.message); continue }
    for (const row of (data ?? []) as unknown as Row[]) rowOf.set(`${name}:${row.id}`, { name, row, cols })
  }
  const planIds = new Set<string>()
  for (const { row } of rowOf.values()) if (row.plan_tier_id) planIds.add(row.plan_tier_id)
  if (planIds.size) {
    const { data, error } = await db(c).from(RESOURCES['plan-tiers'].table).select('id, plan_name').in('id', [...planIds])
    if (error) console.error('admin reviews plan lookup failed', error.message)
    for (const p of (data ?? []) as unknown as Row[]) planNames.set(p.id, p.plan_name)
  }
  return reviews.map((r) => {
    const hit = rowOf.get(`${r.resource}:${r.row_id}`)
    if (!hit) return { ...r, row: null }
    const { name, row, cols } = hit
    return {
      ...r,
      row: {
        text: row[cols.text] ?? null, source_page: cols.page ? row[cols.page] ?? null : null, category: cols.category ? row[cols.category] ?? null : null,
        plan_name: name === 'plan-tiers' ? row.plan_name : planNames.get(row.plan_tier_id) ?? null,
      },
    }
  })
}

const httpUrl = z.url({ protocol: /^https?$/ })
const decisionSchema = z.strictObject({
  action: z.enum(['apply', 'accept', 'accept_unsourced', 'reject_extraction', 'fix_source', 'mark_checked', 'dismiss']),
  note: z.string().trim().max(2000).optional(),
  source_url: httpUrl.optional(),
})
const bulkSchema = z.strictObject({
  listing_id: z.uuid(),
  kind: z.enum(KINDS),
  action: z.enum(['accept_unsourced', 'accept', 'dismiss']),
  note: z.string().trim().max(2000).optional(),
})
type Decision = z.infer<typeof decisionSchema>

// ── reads ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Newest first; the cursor is base64("created_at|id") of the last row of the previous page.
reviews.get('/', async (c) => {
  const q = c.req.query()
  const state = q.state ?? 'open'
  if (state !== 'all' && !STATES.includes(state)) return problem(c, 400, 'state must be one of: all, ' + STATES.join(', ') + '.')
  if (q.kind && !(KINDS as readonly string[]).includes(q.kind)) return problem(c, 400, 'Unknown kind.')
  if (q.listing_id && !UUID.test(q.listing_id)) return problem(c, 400, 'listing_id must be a UUID.')
  const limit = q.limit === undefined ? 50 : Number(q.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) return problem(c, 400, 'limit must be an integer from 1 to 200.')

  let query = db(c).from('verification_reviews').select(`${REVIEW_COLUMNS}, ${EMBEDS}`)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1)
  if (state !== 'all') query = query.eq('state', state)
  if (q.kind) query = query.eq('kind', q.kind)
  if (q.listing_id) query = query.eq('listing_id', q.listing_id)
  if (q.cursor) {
    let at: string | undefined, id: string | undefined
    try { [at, id] = atob(q.cursor).split('|') } catch { /* falls through to the check below */ }
    if (!at || !id || !UUID.test(id) || !/^[0-9T:.+\-Z ]+$/.test(at) || Number.isNaN(Date.parse(at))) return problem(c, 400, 'Invalid cursor.')
    query = query.or(`created_at.lt."${at}",and(created_at.eq."${at}",id.lt.${id})`)
  }
  const { data, error } = await query
  if (error) return fail2(c, error)
  const rows = (data ?? []) as Row[]
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  const next_cursor = rows.length > limit && last ? btoa(`${last.created_at}|${last.id}`) : null
  return c.json({ data: await attachRows(c, page.map(flatten)), meta: { request_id: c.get('requestId'), next_cursor } })
})

const fail2 = (c: C, e: { message: string; code?: string }) => {
  const f = fromDb(e)
  return problem(c, f.status, f.detail)
}

// Is the weekly verifier alive? Before /:id so "health" is never read as a review id.
reviews.get('/health', async (c) => {
  const { data, error } = await db(c).from('verifier_runs')
    .select('id, status, started_at, finished_at, cost_usd, error, counts').order('started_at', { ascending: false }).limit(20)
  if (error) return fail2(c, error)
  const runs = (data ?? []) as (VerifierRun & Row)[]
  const v = verifierProblem(runs, Date.now())
  const r = runs[0]
  const opened = Object.values((r?.counts?.reviews_by_kind ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0)
  return ok(c, {
    ok: v.reason === null, ...(v.reason ? { reason: v.reason } : {}), last_done_at: v.lastDoneAt,
    last_run: r ? { status: r.status, started_at: r.started_at, finished_at: r.finished_at, cost_usd: r.cost_usd, reviews_opened: opened } : null,
  })
})

reviews.get('/counts', async (c) => {
  // PostgREST caps a response at 1000 rows: page through the open queue.
  const open: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db(c).from('verification_reviews')
      .select('id, listing_id, kind, listing:business_deposit_accounts(listing_slug)').eq('state', 'open').order('id').range(from, from + 999)
    if (error) return fail2(c, error)
    open.push(...((data ?? []) as Row[]))
    if (!data || data.length < 1000) break
  }
  const byListing = new Map<string, { listing_id: string; listing_slug: string | null; open: number }>()
  const by_kind: Record<string, number> = {}
  for (const r of open) {
    const l = byListing.get(r.listing_id) ?? { listing_id: r.listing_id, listing_slug: r.listing?.listing_slug ?? null, open: 0 }
    l.open++
    byListing.set(r.listing_id, l)
    by_kind[r.kind] = (by_kind[r.kind] ?? 0) + 1
  }
  const by_listing = [...byListing.values()].sort((a, b) => b.open - a.open || (a.listing_slug ?? '').localeCompare(b.listing_slug ?? ''))
  return c.json({ data: { open_total: open.length, by_listing, by_kind }, meta: { request_id: c.get('requestId') } })
})

reviews.get('/:id', async (c) => {
  const id = c.req.param('id')
  if (!UUID.test(id)) return problem(c, 400, 'review id must be a UUID.')
  const { data, error } = await db(c).from('verification_reviews').select(`${REVIEW_COLUMNS}, ${EMBEDS}`).eq('id', id).maybeSingle()
  if (error) return fail2(c, error)
  if (!data) return problem(c, 404, 'No such review.')
  const [review] = await attachRows(c, [flatten(data as Row)]) as [Row]
  let source_text_url: string | null = null
  const snapshotId = review.evidence?.snapshot_id
  if (typeof snapshotId === 'string' && UUID.test(snapshotId)) {
    const snap = await db(c).from('source_snapshots').select('storage_path').eq('id', snapshotId).maybeSingle()
    const path = (snap.data as Row | null)?.storage_path
    if (path) {
      const signed = await db(c).storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS)
      if (signed.error) console.error(`admin reviews signed url failed (request_id=${c.get('requestId')})`, signed.error.message)
      source_text_url = signed.data?.signedUrl ?? null
    }
  }
  return c.json({ data: { ...review, source_text_url }, meta: { request_id: c.get('requestId') } })
})

// ── decisions ──────────────────────────────────────────────────────────────────────────────────────────────────
const factsSchema = z.array(z.object({
  entity: z.enum(['fee', 'feature', 'plan', 'promotion', 'account', 'details', 'rate']),
  entity_id: z.uuid(),
  slot: z.string().min(1),
  fingerprint: z.string().min(1),
})).min(1)
const FACT_STATE = { accept: 'accepted', accept_unsourced: 'accepted_unsourced', reject_extraction: 'rejected_extraction' } as const

async function decideFacts(c: C, r: Row, action: keyof typeof FACT_STATE, note: string | null): Promise<Fail | null> {
  const facts = factsSchema.safeParse(r.evidence?.facts)
  if (!facts.success) return fail(409, 'This review has no fact fingerprints: re-run the verifier to add fact fingerprints.')
  const actor = c.get('actor').label
  for (const f of facts.data) {
    const { data, error } = await db(c).from('fact_checks')
      .update({ decision: FACT_STATE[action], decision_fingerprint: f.fingerprint, decision_note: note, decided_by: actor, decided_at: new Date().toISOString() })
      .eq('entity', f.entity).eq('entity_id', f.entity_id).eq('slot', f.slot).select('id')
    if (error) return fromDb(error)
    if (!data?.length) return fail(409, `No fact_checks row for ${f.entity}/${f.slot}: re-run the verifier.`)
  }
  return null
}

const callSchema = z.object({
  method: z.enum(['POST', 'PUT', 'DELETE']),
  path: z.string(),
  body: z.record(z.string(), z.json()).optional(),
  expect: z.record(z.string(), z.json()).optional(),
})
const CALL_PATH = /^\/v1\/listings\/([0-9a-f-]{36})\/([a-z-]+)(?:\/([0-9a-f-]{36}))?$/i
const OPS = { POST: 'create', PUT: 'update', DELETE: 'delete' } as const

// Account-level fields: same strict schemas and compare-and-set as PUT /v1/listings/{id}/details.
async function applyDetails(c: C, r: Row, call: z.infer<typeof callSchema>): Promise<Fail | null> {
  const parsed = detailsSchema.safeParse(call.body ?? {})
  const expect = detailsExpectSchema.safeParse(call.expect)
  if (!parsed.success || !expect.success) {
    return fail(422, [...(parsed.success ? [] : parsed.error.issues), ...(expect.success ? [] : expect.error.issues)].map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
  }
  const { error } = await updateDetails(c, r.listing_id, parsed.data, expect.data)
  return error ? fromDb(error) : null
}

// Same path as the listings routes: strict body schema, then admin_mutate with `expect` as p_expected.
async function applyCall(c: C, r: Row): Promise<Fail | null> {
  const call = callSchema.safeParse(r.proposed_call)
  if (call.success && call.data.method === 'PUT' && call.data.path.toLowerCase() === `/v1/listings/${r.listing_id}/details`.toLowerCase()) return applyDetails(c, r, call.data)
  const m = call.success ? CALL_PATH.exec(call.data.path) : null
  const name = m?.[2] as ResourceName | undefined
  if (!call.success || !m || !name || !(name in RESOURCES) || m[1] !== r.listing_id) return fail(422, 'The proposed call is not a supported listing sub-resource call.')
  const { method, body: payload = {}, expect } = call.data
  const rowId = m[3] ?? ''
  if ((method === 'POST') === !!rowId) return fail(422, 'The proposed call has the wrong path for its method.')
  const schema = method === 'POST' ? createSchema(RESOURCES[name]) : method === 'PUT' ? updateSchema(RESOURCES[name]) : z.strictObject({})
  const parsed = schema.safeParse(payload)
  if (!parsed.success) return fail(422, parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
  const { error } = await mutate(c, OPS[method], RESOURCES[name].table, r.listing_id, rowId, parsed.data as Json, expect as Json | undefined)
  return error ? fromDb(error) : null
}

// Same document despite cosmetic differences. The URL parser already lowercases scheme and host and drops default ports.
// The query stays: it can select a different document.
export function docKey(raw: string): string {
  const u = new URL(raw)
  const path = u.pathname.length > 1 && u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname
  return `${u.protocol}//${u.host.replace(/^www\./, '')}${path}${u.search}`
}

async function fixSource(c: C, r: Row, input: string | undefined): Promise<Fail | null> {
  const ev = r.evidence ?? {}
  const proposed = r.proposed_call?.body ?? {}
  const raw = input ?? proposed.source_url ?? proposed.url ?? ev.better_source_url ?? ev.new_url ?? ev.final_url
  const url = httpUrl.safeParse(raw)
  if (!url.success) return fail(422, 'fix_source needs a valid http(s) source_url.')
  const onSource = r.resource === 'sources'
  const rowId = onSource ? r.row_id ?? ev.source_id : r.row_id
  if (!r.resource || !(r.resource in RESOURCES) || !UUID.test(rowId ?? '')) return fail(422, 'This review is not tied to a row whose source can be changed.')
  const res = RESOURCES[r.resource as ResourceName]
  const col = onSource ? 'url' : r.resource === 'promotions' ? 'promo_url' : 'source_url'
  const cur = await db(c).from(res.table).select(col).eq('id', rowId).eq('listing_id', r.listing_id).maybeSingle()
  if (cur.error) return fromDb(cur.error)
  if (!cur.data) return fail(409, 'The row no longer exists.')
  let target = url.data
  let known = false
  if (!onSource) {
    const have = await db(c).from('listing_sources').select('id, url').eq('listing_id', r.listing_id)
    if (have.error) return fromDb(have.error)
    const key = docKey(url.data)
    const match = (have.data as Row[] | null)?.find((s) => { try { return docKey(s.url) === key } catch { return false } })
    if (match) { target = match.url; known = true }
  }
  const upd = await mutate(c, 'update', res.table, r.listing_id, rowId, { [col]: target }, { [col]: (cur.data as Row)[col] ?? null })
  if (upd.error) return fromDb(upd.error)
  if (onSource || known) return null
  const pdf = /\.pdf$/i.test(new URL(url.data).pathname)
  const created = await mutate(c, 'create', 'listing_sources', r.listing_id, '', {
    source_type: pdf ? 'disclosure' : 'product_page', url: url.data, format: pdf ? 'pdf' : 'html', fetch_mode: 'http',
  })
  return created.error ? fromDb(created.error) : null
}

async function markChecked(c: C, r: Row): Promise<Fail | null> {
  const sourceId = r.row_id ?? r.evidence?.source_id
  if (!UUID.test(sourceId ?? '')) return fail(422, 'This review has no source to mark as checked.')
  const { error } = await mutate(c, 'update', 'listing_sources', r.listing_id, sourceId, { last_manual_check_at: new Date().toISOString() })
  return error ? fromDb(error) : null
}

// Runs one decision. The review row is claimed last, with `state = 'open'` as the guard, so a concurrent decision
// loses with a 409 instead of being overwritten.
async function decide(c: C, r: Row, d: Decision): Promise<{ ok: true; review: Row } | Fail> {
  if (r.state !== 'open') return fail(409, `This review is already ${r.state}.`)
  const note = d.note ?? null
  let step: Fail | null
  let state: string
  switch (d.action) {
    case 'apply':
      if (!r.proposed_call) return fail(422, 'This review has no proposed call to apply.')
      step = await applyCall(c, r)
      state = 'applied'
      break
    case 'accept': case 'accept_unsourced': case 'reject_extraction':
      step = await decideFacts(c, r, d.action, note)
      state = FACT_STATE[d.action]
      break
    case 'fix_source':
      step = await fixSource(c, r, d.source_url)
      state = 'source_fixed'
      break
    case 'mark_checked':
      if (r.kind !== 'manual_check') return fail(422, 'mark_checked only applies to manual_check reviews.')
      step = await markChecked(c, r)
      state = 'dismissed'
      break
    default:
      step = null
      state = 'dismissed'
  }
  if (step) return step
  const now = new Date().toISOString()
  const { data, error } = await db(c).from('verification_reviews')
    .update({ state, decision_note: note, decided_by: c.get('actor').label, decided_at: now, updated_at: now })
    .eq('id', r.id).eq('state', 'open').select(REVIEW_COLUMNS)
  if (error) return fromDb(error)
  if (!data?.length) return fail(409, 'This review was decided in the meantime.')
  return { ok: true, review: data[0] as unknown as Row }
}

// literal path first so "bulk" is never read as a review id
reviews.post('/bulk', async (c) => {
  const parsed = await body(c, bulkSchema)
  if ('res' in parsed) return parsed.res
  const { listing_id, kind, action, note } = parsed.data
  const { data, error } = await db(c).from('verification_reviews').select('*')
    .eq('listing_id', listing_id).eq('kind', kind).eq('state', 'open').order('created_at').limit(BULK_CAP)
  if (error) return fail2(c, error)
  let decided = 0
  const skipped: { id: string; reason: string }[] = []
  for (const r of (data ?? []) as Row[]) {
    const res = await decide(c, r, { action, note })
    if (res.ok) decided++
    else skipped.push({ id: r.id, reason: res.detail })
  }
  return c.json({ data: { decided, skipped }, meta: { request_id: c.get('requestId') } })
})

reviews.post('/:id/decision', async (c) => {
  const id = c.req.param('id')
  if (!UUID.test(id)) return problem(c, 400, 'review id must be a UUID.')
  const parsed = await body(c, decisionSchema)
  if ('res' in parsed) return parsed.res
  const { data, error } = await db(c).from('verification_reviews').select('*').eq('id', id).maybeSingle()
  if (error) return fail2(c, error)
  if (!data) return problem(c, 404, 'No such review.')
  const res = await decide(c, data as Row, parsed.data)
  if (!res.ok) return problem(c, res.status, res.detail)
  console.info(`admin review decided id=${id} action=${parsed.data.action} actor=${c.get('actor').label}`)
  return c.json({ data: res.review, meta: { request_id: c.get('requestId') } })
})

reviews.all('*', (c) => problem(c, 404, 'Unknown endpoint.'))

export default reviews
