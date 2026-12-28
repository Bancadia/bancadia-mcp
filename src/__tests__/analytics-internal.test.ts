import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})
vi.mock('../lib/supabase', () => ({ createSupabaseClient: vi.fn() }))

import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import app from '../index'
import { mockRedis } from './helpers'
import { setupDb, listPayload, type Json } from './v2-unit-helpers'

beforeEach(() => vi.clearAllMocks())

async function list(userAgent?: string) {
  const db = setupDb({ list_business_checking: { data: listPayload() } })
  mockRedis()
  const ctx = createExecutionContext()
  const res = await app.fetch(
    new Request('http://localhost/v1/business-checking-listings', { headers: userAgent ? { 'User-Agent': userAgent } : {} }),
    env,
    ctx
  )
  await waitOnExecutionContext(ctx)
  return { res, body: (await res.json()) as Json, ...db }
}

describe('internal traffic is not logged', () => {
  it('bancadia-internal/ callers get a normal, tagged response and no analytics rows', async () => {
    const r = await list('bancadia-internal/admin-api')
    expect(r.res.status).toBe(200)
    expect(r.body.data.map((d: Json) => d.listing_slug)).toEqual(['a-bank', 'b-bank'])
    expect(new URL(r.body.data[0].application_url).searchParams.get('qr')).toBe(r.res.headers.get('X-Request-Id'))
    expect(r.eventInsert).not.toHaveBeenCalled()
    expect(r.matchInsert).not.toHaveBeenCalled()
  })

  it.each([
    ['a normal UA', 'curl/8.7.1'],
    ['the prefix later in the string', 'curl/8.7.1 bancadia-internal/x'],
    ['the site chat', 'bancadia-site-chat/1.0'],
    ['no UA', undefined],
  ])('%s is still logged', async (_name, userAgent) => {
    const r = await list(userAgent)
    expect(r.res.status).toBe(200)
    expect(r.eventInsert).toHaveBeenCalledTimes(1)
    expect(r.matchInsert).toHaveBeenCalledTimes(1)
  })
})
