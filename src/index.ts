import { Hono, type Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { Env } from './types'
import { TOOLS_V2 } from './lib/tools-v2'
import { logUnknown } from './lib/surface'
import { authenticate } from './lib/auth'
import { rateLimit } from './lib/rate-limit'
import { validateOrigin } from './lib/origin'
import { createSession, validateSession, deleteSession, SESSION_HEADER } from './lib/session'
import { newQueryMeta } from './lib/analytics'
import { runTool, isKnownTool, failureMessage } from './lib/run-tool'
import { SUPPORTED_PROTOCOL_VERSIONS, negotiateProtocolVersion } from './lib/mcp-protocol'
import { etag, RETAINED_304_HEADERS } from 'hono/etag'
import serverJson from '../server.json'
import rest from './rest/router'
import adminListings from './admin/app'
import adminReviews from './admin/reviews'
import chatgpt from './chatgpt/route'
import claude from './claude/route'
import muse from './muse/route'
import { FAVICON_ICO, ICON_PNG_192 } from './lib/icons'
import { requestEvents } from './lib/request-events'

const app = new Hono<{ Bindings: Env }>()

const SERVER_NAME = 'Bancadia MCP'
const SERVER_VERSION = '2.0.0'

const PROTOCOL_VERSION_HEADER = 'MCP-Protocol-Version'

// A standalone GET SSE stream that never had server-initiated messages to
// send is kept alive with periodic pings and self-closed after this long,
// so a spec-compliant client just reconnects rather than the Worker holding
// the connection open indefinitely.
const GET_STREAM_MAX_DURATION_MS = 60_000
const GET_STREAM_PING_INTERVAL_MS = 15_000

type JsonRpcStatus = 200 | 400 | 401 | 404 | 429
type JsonRpcPayload = { result: unknown } | { error: { code: number; message: string } }

// Picks plain-JSON vs SSE response mode based on the request's Accept
// header. Only 200 responses are eligible for SSE mode — HTTP-level errors
// (bad session, auth failure, rate limit) are always plain JSON, since
// there's nothing to stream for those.
function sendJsonRpc(
  c: Context<{ Bindings: Env }>,
  id: unknown,
  payload: JsonRpcPayload,
  status: JsonRpcStatus = 200
): Response | Promise<Response> {
  const body = { jsonrpc: '2.0', id, ...payload }
  if ('error' in payload) c.set('eventRpcError', payload.error.code)

  if (status === 200 && (c.req.header('Accept') ?? '').includes('text/event-stream')) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'message', data: JSON.stringify(body) })
      await stream.close()
    })
  }

  return c.json(body, status)
}

// Before every route, so refusals and unknown endpoints are logged too.
app.use('*', requestEvents)

// Admin listing API (admin credentials only; own CORS, no-store). Mounted before /v1 so the public router's
// catch-all and wildcard CORS never see /v1/listings.
app.route('/v1/listings', adminListings)
app.route('/v1/reviews', adminReviews)

// Public REST API (no session, optional bearer token)
app.route('/v1', rest)

// ChatGPT App (stateless MCP + widget resource); own tool surface, see src/chatgpt/
app.route('/chatgpt', chatgpt)
// Claude connector: same tools plus data in the text block and an optional Mcp-Session-Id; see src/claude/
app.route('/claude', claude)
// Meta Muse connector: same tools with text-only wording and no widget; see src/muse/
app.route('/muse', muse)

// Site icon for favicon fetchers (the directory and Claude show the icon fetched from this host)
const iconRoute = (body: Uint8Array, type: string) => () =>
  new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } })
app.get('/favicon.ico', iconRoute(FAVICON_ICO, 'image/x-icon'))
app.get('/icon.png', iconRoute(ICON_PNG_192, 'image/png'))

// Health check
app.get('/health', (c) => c.json({ status: 'ok' }))

// OpenAI apps domain verification (public challenge token, not a secret)
app.get('/.well-known/openai-apps-challenge', (c) =>
  c.text('DBkimlGN4cK9KTi9FyNmbqd1EmM1QaP5OMK0UbVg5Dc'),
)

// Story 6.1: public MCP discovery
app.get('/.well-known/mcp', (c) =>
  c.json({
    name: SERVER_NAME,
    version: SERVER_VERSION,
    endpoint: 'https://mcp.bancadia.com',
    tools_list: 'https://mcp.bancadia.com/',
    rest_api: 'https://api.bancadia.com/v1',
    openapi: 'https://api.bancadia.com/v1/openapi.json',
    tools: TOOLS_V2.map((t) => ({ name: t.name, description: t.description })),
  })
)

// MCP Server Card (SEP-2127): <streamable-http-url>/server-card. Identity and the remote come from
// server.json; no tools (the SEP leaves them out); the token is optional (server.json header isRequired false).
const SERVER_CARD_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
}
app.options('/server-card', (c) => c.body(null, 204, SERVER_CARD_CORS))
// A 304 keeps only etag's default headers; retain the CORS ones so browsers can revalidate cross-origin.
app.get('/server-card', etag({ retainedHeaders: [...RETAINED_304_HEADERS, ...Object.keys(SERVER_CARD_CORS)] }), (c) => {
  const remote = serverJson.remotes[0]!
  const card = {
    $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: serverJson.name,
    title: serverJson.title,
    description: serverJson.description,
    version: SERVER_VERSION,
    websiteUrl: 'https://bancadia.com',
    repository: serverJson.repository,
    remotes: [{ ...remote, supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS }],
  }
  return c.body(JSON.stringify(card), 200, {
    ...SERVER_CARD_CORS,
    'Content-Type': 'application/mcp-server-card+json',
    'Cache-Control': 'public, max-age=3600',
  })
})

// Story 6.1 + 6.2 + 6.3 + 6.4: JSON-RPC 2.0 / MCP Streamable HTTP endpoint
app.post('/', async (c) => {
  if (!validateOrigin(c.req.raw, c.env)) {
    return c.text('Forbidden', 403)
  }

  const body = await c.req.json<{
    jsonrpc: string
    id?: unknown
    method: string
    params?: unknown
  }>()
  c.set('eventBody', body)
  const { id, method, params } = body
  const isNotification = id === undefined

  // Every method except `initialize` requires a previously-issued session.
  // Hoisted so `tools/call` below can attach it to query_events rows.
  let sessionId: string | undefined
  if (method !== 'initialize') {
    const session = await validateSession(c.req.raw, c.env, c.executionCtx)
    if (!session.ok) {
      if (isNotification) {
        return c.body(null, session.status)
      }
      return sendJsonRpc(
        c,
        id,
        {
          error: {
            code: -32600,
            message:
              session.status === 400
                ? `Missing ${SESSION_HEADER} header.`
                : 'Session not found or expired. Re-initialize.',
          },
        },
        session.status
      )
    }
    sessionId = session.sessionId

    const protocolHeader = c.req.header(PROTOCOL_VERSION_HEADER)
    if (protocolHeader && !SUPPORTED_PROTOCOL_VERSIONS.includes(protocolHeader)) {
      if (isNotification) {
        return c.body(null, 400)
      }
      return sendJsonRpc(
        c,
        id,
        { error: { code: -32600, message: `Unsupported ${PROTOCOL_VERSION_HEADER}: ${protocolHeader}` } },
        400
      )
    }
  }

  // JSON-RPC notifications omit `id` entirely and MUST NOT receive a response
  // body (e.g. the client's `notifications/initialized` after our `initialize`
  // response). Acknowledge with an empty 202 rather than falling through to
  // the "method not found" branch below.
  if (isNotification) {
    return c.body(null, 202)
  }

  // initialize — first call in the MCP lifecycle, no auth required
  if (method === 'initialize') {
    const requested = (params as { protocolVersion?: string } | undefined)?.protocolVersion
    const protocolVersion = negotiateProtocolVersion(requested)

    const sessionId = await createSession(c.env, protocolVersion)
    c.header(SESSION_HEADER, sessionId)

    return sendJsonRpc(c, id, {
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      },
    })
  }

  // tools/list — session required (checked above), no bearer auth required
  if (method === 'tools/list') {
    return sendJsonRpc(c, id, { result: { tools: TOOLS_V2 } })
  }

  // tools/call — session required (checked above), bearer token optional
  if (method === 'tools/call') {
    const auth = await authenticate(c.req.raw, c.env, c.executionCtx)
    c.set('eventAuth', auth.kind)
    if (auth.kind === 'invalid') {
      return sendJsonRpc(
        c,
        id,
        {
          error: {
            code: -32001,
            message:
              'Unauthorized. The API token is optional, but the one provided is invalid or revoked. Omit the Authorization header to call anonymously, or get a token at bancadia.com/developer/signup.',
          },
        },
        401
      )
    }
    const developerId = auth.kind === 'developer' ? auth.developerId : null

    // Per-token limit for developers, per-IP (ANON_* defaults) for anonymous calls
    const { success, limit: rlLimit, remaining, reset } = await rateLimit(
      c.env,
      auth.kind === 'developer' ? `token:${auth.tokenHash}` : `ip:${c.req.header('CF-Connecting-IP') ?? 'unknown'}`,
      auth.kind
    )

    c.header('X-RateLimit-Limit', String(rlLimit))
    c.header('X-RateLimit-Remaining', String(remaining))
    c.header('X-RateLimit-Reset', String(Math.floor(reset / 1000)))

    if (!success) {
      return sendJsonRpc(c, id, { error: { code: -32029, message: 'Rate limit exceeded.' } }, 429)
    }

    const { name, arguments: args = {} } = params as {
      name: string
      arguments?: Record<string, unknown>
    }

    if (isKnownTool(name)) {
      // `requestId` is generated once per tools/call so the same id is both
      // logged as query_events.request_id (via meta) and appended as `qr` to
      // every returned application_url. `sessionId` is always set here:
      // tools/call only runs after the session check above.
      const meta = newQueryMeta(c.req.raw, { toolName: name, developerId, channel: 'mcp', sessionId: sessionId as string })
      const r = await runTool(name, args, meta, c.env, c.executionCtx)
      c.set('eventRequestId', meta.requestId) // only now: a throw above writes no query_events row
      if (r.status !== 'ok') {
        return sendJsonRpc(c, id, { error: { code: r.status === 'invalid_args' ? -32602 : -32603, message: failureMessage(r) } })
      }
      return sendJsonRpc(c, id, {
        result: {
          content: [{ type: 'text', text: JSON.stringify(r.results) }],
        },
      })
    }

    logUnknown('tool', name, 'mcp')
    return sendJsonRpc(c, id, {
      error: { code: -32602, message: `Unknown tool: ${String(name).slice(0, 100)}. Available tools: ${TOOLS_V2.map((t) => t.name).join(', ')}.` },
    })
  }

  logUnknown('method', method, 'mcp')
  return sendJsonRpc(c, id, { error: { code: -32601, message: `Method not found: ${String(method).slice(0, 100)}` } })
})

// Standalone SSE stream for server-initiated messages. No tool emits any
// today, so this is a minimal spec-compliant stream (keep-alives, bounded
// lifetime) rather than a real push channel.
app.get('/', async (c) => {
  if (!validateOrigin(c.req.raw, c.env)) {
    return c.text('Forbidden', 403)
  }

  if (!(c.req.header('Accept') ?? '').includes('text/event-stream')) {
    return c.text('Method Not Allowed', 405)
  }

  const session = await validateSession(c.req.raw, c.env, c.executionCtx)
  if (!session.ok) {
    return c.body(null, session.status)
  }

  return streamSSE(c, async (stream) => {
    const deadline = Date.now() + GET_STREAM_MAX_DURATION_MS
    while (!stream.aborted && !stream.closed && Date.now() < deadline) {
      await stream.writeSSE({ event: 'ping', data: '' })
      await stream.sleep(GET_STREAM_PING_INTERVAL_MS)
    }
    await stream.close()
  })
})

// Client-initiated session termination
app.delete('/', async (c) => {
  if (!validateOrigin(c.req.raw, c.env)) {
    return c.text('Forbidden', 403)
  }

  const session = await validateSession(c.req.raw, c.env, c.executionCtx)
  if (!session.ok) {
    return c.body(null, session.status)
  }

  await deleteSession(c.env, session.sessionId)
  return c.body(null, 204)
})

export default app
