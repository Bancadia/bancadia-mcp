import { describe, it, expect } from 'vitest'
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import app from '../index'
import serverJson from '../../server.json'

async function get(headers: Record<string, string> = {}) {
  const ctx = createExecutionContext()
  const res = await app.fetch(new Request('http://localhost/server-card', { headers }), env, ctx)
  await waitOnExecutionContext(ctx)
  return res
}

describe('GET /server-card (SEP-2127)', () => {
  it('serves a card derived from server.json, with optional auth and no tools', async () => {
    const res = await get({ Accept: 'application/mcp-server-card+json' })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/mcp-server-card+json')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('ETag')).toBeTruthy()
    const card = await res.json<Record<string, any>>()
    expect(card.$schema).toBe('https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json')
    expect(card.name).toBe(serverJson.name)
    expect(card.version).toBe(serverJson.version)
    expect(card.description).toBe(serverJson.description)
    expect(card.remotes).toHaveLength(1)
    expect(card.remotes[0].type).toBe('streamable-http')
    expect(card.remotes[0].url).toBe('https://mcp.bancadia.com/')
    expect(card.remotes[0].supportedProtocolVersions).toContain('2025-03-26')
    expect(card.remotes[0].headers[0]).toMatchObject({ name: 'Authorization', isRequired: false, isSecret: true })
    expect(card).not.toHaveProperty('tools')
  })

  it('answers If-None-Match with 304', async () => {
    const etag = (await get()).headers.get('ETag')!
    const res = await get({ 'If-None-Match': etag })
    expect(res.status).toBe(304)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})
