import type { Context, MiddlewareHandler } from 'hono'
import type { Env } from '../types'
import { createSupabaseClient } from './supabase'
import { isInternalUserAgent } from './analytics'
import { SESSION_HEADER } from './session'
import type { AuthResult } from './auth'

// One request_events row per POST to an MCP endpoint and per public /v1 request (bancadia-db 140): who connects and
// what gets refused, including requests that never reach a tool. Best-effort, after the handler, and it never reads
// either body: a request body the handler left alone is client-paced, the response may be an SSE stream. No IP,
// Authorization header, tool arguments or query string; Bancadia tokens pasted into stored text are redacted.

// The facts only a handler knows.
declare module 'hono' {
  interface ContextVariableMap {
    eventAuth: AuthResult['kind']
    eventRpcError: number
    eventRequestId: string // query_events.request_id, set only when a query_events row is written
    eventBody: unknown // the parsed JSON-RPC body, if the handler read it
  }
}

type Channel = 'mcp' | 'chatgpt' | 'claude' | 'rest'
const MCP_PATHS: Record<string, Channel> = { '/': 'mcp', '/chatgpt/mcp': 'chatgpt', '/claude/mcp': 'claude' }

function channelOf(method: string, path: string): Channel | undefined {
  if (method === 'POST' && Object.hasOwn(MCP_PATHS, path)) return MCP_PATHS[path]
  // Admin routes are never public traffic; OPTIONS on /v1 is the CORS preflight.
  if (method === 'OPTIONS' || /^\/v1\/(listings|reviews)(\/|$)/.test(path)) return
  return /^\/v1(\/|$)/.test(path) ? 'rest' : undefined
}

// shortcut: initialize and tools/list are not rate limited, so this caps inserts at 300 a minute per isolate (not
// globally) and drops the rest; Cloudflare analytics still counts them. Move to a queue or sampling if that bites.
const MAX_ROWS_PER_MINUTE = 300
let windowStart = 0
let rows = 0
let warned = false
function underCap(): boolean {
  const now = Date.now()
  if (now - windowStart >= 60_000) {
    windowStart = now
    rows = 0
    warned = false
  }
  return ++rows <= MAX_ROWS_PER_MINUTE
}

// Once per cap window, so a missing table or grant shows in Worker logs without flooding them. No row contents.
function warnInsertFailed(e: unknown): void {
  if (warned) return
  warned = true
  const { code, message } = (e ?? {}) as { code?: string; message?: string }
  console.warn('request_events insert failed', code, message)
}

// Every client string is untrusted. Postgres rejects NUL and unpaired surrogates, which would lose the whole row.
// Credentials are redacted before truncating, so a cut can't leave part of one.
const text = (v: unknown, max = 200): string | null =>
  typeof v === 'string'
    ? v
        .replace(/\0/g, '')
        .replace(/sk_(?:bancadia|admin)_[\w-]+/gi, '[redacted]')
        .slice(0, max)
        .replace(/\p{Surrogate}/gu, '') || null
    : null

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Obj = Record<string, unknown> | null | undefined

async function record(c: Context<{ Bindings: Env }>, channel: Channel): Promise<void> {
  const userAgent = c.req.header('User-Agent')
  if (isInternalUserAgent(userAgent) || !underCap()) return

  const body = c.get('eventBody') as Obj // unset on REST, and when the handler refused without reading
  const method = text(body?.method, 100)
  const params = body?.params as Obj
  const init = method === 'initialize' ? params : null
  const client = init?.clientInfo as Obj
  const session = c.res.headers.get(SESSION_HEADER) ?? c.req.header(SESSION_HEADER)
  const cf = c.req.raw.cf as Obj

  const row = {
    request_id: c.get('eventRequestId') ?? null,
    channel,
    http_method: c.req.raw.method.slice(0, 16),
    path: text(c.req.path.split(/[;&]|%3f/i)[0]) ?? '/', // an encoded query string lands in the path
    status: c.res.status,
    rpc_method: method,
    rpc_error_code: c.get('eventRpcError') ?? null,
    tool_name: method === 'tools/call' ? text(params?.name, 100) : null,
    session_id: session && UUID.test(session) ? session : null,
    client_name: text(client?.name),
    client_version: text(client?.version, 100),
    protocol_version: text(init?.protocolVersion, 100),
    user_agent: text(userAgent, 512),
    auth: c.get('eventAuth') ?? null,
    asn: typeof cf?.asn === 'number' ? cf.asn : null,
    as_org: text(cf?.asOrganization),
    country: text(cf?.country, 2),
    verified_bot_category: text(cf?.verifiedBotCategory, 100),
  }

  c.executionCtx.waitUntil(
    (async () => {
      try {
        const { error } = await createSupabaseClient(c.env).from('request_events').insert(row)
        if (error) warnInsertFailed(error)
      } catch (e) {
        warnInsertFailed(e) // best-effort, as recordQueryEvent
      }
    })()
  )
}

export const requestEvents: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  await next()
  const channel = channelOf(c.req.raw.method, c.req.path)
  if (!channel) return
  try {
    await record(c, channel)
  } catch {
    // never let analytics change the response
  }
}
