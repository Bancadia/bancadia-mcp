import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Env } from '../types'
import type { Json } from '../lib/database.types'
import { createSupabaseClient } from '../lib/supabase'
import { rateLimit } from '../lib/rate-limit'
import { problem, type ProblemStatus } from '../rest/problem'
import { authenticateAdmin, type Actor } from './auth'

// Shared by the /v1/listings and /v1/reviews admin apps: middleware (CORS, request id, auth, rate limits, scope)
// and the response/DB-error/body helpers. Auth, rate limiting and validation all live in the Worker.
export type Vars = { requestId: string; actor: Actor }
export type C = Context<{ Bindings: Env; Variables: Vars }>

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FAILED_AUTH_LIMIT_NOTE = 'Retry after the number of seconds in Retry-After.'


// Untyped on purpose: the table name is data (RESOURCES), so the generated per-table types cannot apply.
export const db = (c: C) => createSupabaseClient(c.env) as unknown as SupabaseClient

const allowedOrigin = (origin: string, env: Env) =>
  (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean).includes(origin) ? origin : null

async function limited(c: C, key: string, kind: 'anonymous' | 'developer') {
  const rl = await rateLimit(c.env, key, kind)
  const resetIn = Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000))
  c.header('RateLimit-Limit', String(rl.limit))
  c.header('RateLimit-Remaining', String(Math.max(0, rl.remaining)))
  c.header('RateLimit-Reset', String(resetIn))
  return rl.success ? null : problem(c, 429, `Rate limit exceeded. ${FAILED_AUTH_LIMIT_NOTE}`, { 'Retry-After': String(resetIn) })
}


export function adminApp() {
  const admin = new Hono<{ Bindings: Env; Variables: Vars }>()
  admin.use(
    '*',
    cors({
      origin: (origin, c) => allowedOrigin(origin, c.env as Env),
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      exposeHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'],
      maxAge: 600,
    })
  )

  admin.use('*', async (c, next) => {
    const requestId = crypto.randomUUID()
    c.set('requestId', requestId)
    c.header('X-Request-Id', requestId)
    c.header('Cache-Control', 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    await next()
  })

  admin.onError((err, c) => {
    // Never log request headers: Authorization carries credentials.
    console.error(`admin unhandled error (request_id=${c.get('requestId')})`, err)
    return problem(c, 500, 'Internal error while processing the request. Please retry.')
  })

  // Every request: per-IP bucket (also slows credential guessing), authenticate, per-actor bucket, scope check.
  admin.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS') return next()
    const ipLimited = await limited(c, `admin-ip:${c.req.header('CF-Connecting-IP') ?? 'unknown'}`, 'anonymous')
    if (ipLimited) return ipLimited
    const auth = await authenticateAdmin(c.req.raw, c.env, c.executionCtx)
    if (!auth.ok) return problem(c, auth.status, auth.detail)
    const actorLimited = await limited(c, `admin:${auth.actor.id}`, 'developer')
    if (actorLimited) return actorLimited
    if (c.req.method !== 'GET' && auth.actor.scope !== 'write') {
      return problem(c, 403, 'This token has read scope; it cannot modify listings.')
    }
    c.set('actor', auth.actor)
    await next()
  })
  return admin
}

// ── helpers ────────────────────────────────────────────────────────────────────────────────────────────────
export const ok = (c: C, data: unknown, status: 200 | 201 = 200) =>
  c.json({ data, meta: { request_id: c.get('requestId') } }, status)

export const DB_STATUS: Record<string, ProblemStatus> = {
  P0002: 404, '23505': 409, P0409: 409, '23503': 422, '23502': 422, '23514': 422, '22023': 422, '22P02': 422, '22003': 422, '22007': 422, '22008': 422,
}
// The messages of these SQLSTATEs describe the caller's input (the 22023/P0002 ones are written by us); anything
// else is an internal error and gets a fixed message.
export function dbFail(c: C, error: { message: string; code?: string }) {
  const status = DB_STATUS[error.code ?? '']
  if (status) return problem(c, status, error.message)
  console.error(`admin db error (request_id=${c.get('requestId')}, code=${error.code})`, error.message)
  return problem(c, 500, 'Internal error while processing the request. Please retry.')
}

export async function body<S extends z.ZodType>(c: C, schema: S): Promise<{ data: z.infer<S> } | { res: Response }> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    return { res: problem(c, 400, 'Request body must be valid JSON.') }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')
    return { res: problem(c, 422, detail) }
  }
  return { data: parsed.data }
}

export const mutate = (c: C, op: 'create' | 'update' | 'delete', table: string, listingId: string, rowId: string, payload: Json, expect?: Json) =>
  db(c).rpc('admin_mutate', {
    p_op: op, p_table: table, p_listing_id: listingId, p_row_id: rowId, p_payload: payload,
    ...(expect === undefined ? {} : { p_expected: expect }),
    p_actor_id: c.get('actor').id, p_actor_label: c.get('actor').label,
  })


// PUT /details compare-and-set: {account?: {col: val}, checking?: {col: val}}, the same naming as the body; the
// database function (migration 113) keys it by table name.
export const detailsExpectSchema = z.strictObject({
  account: z.record(z.string(), z.json()).optional(),
  checking: z.record(z.string(), z.json()).optional(),
}).optional()

export const updateDetails = (c: C, listingId: string, data: { account?: object; checking?: object }, expect?: { account?: object; checking?: object }) =>
  db(c).rpc('admin_update_details', {
    p_listing_id: listingId,
    p_accounts: (data.account ?? {}) as Json,
    p_details: (data.checking ?? {}) as Json,
    p_actor_id: c.get('actor').id,
    p_actor_label: c.get('actor').label,
    ...(expect === undefined ? {} : { p_expected: { business_deposit_accounts: expect.account, business_checking_details: expect.checking } as Json }),
  })
