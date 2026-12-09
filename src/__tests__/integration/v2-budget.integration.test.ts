import { describe, it, expect, vi } from 'vitest'

vi.mock('@upstash/redis', () => ({ Redis: vi.fn() }))
vi.mock('@upstash/ratelimit', () => {
  const RatelimitMock = vi.fn(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 100, remaining: 99, reset: Date.now() + 60000 }) }
  }) as unknown as { new (...args: unknown[]): unknown; slidingWindow: ReturnType<typeof vi.fn> }
  RatelimitMock.slidingWindow = vi.fn().mockReturnValue({})
  return { Ratelimit: RatelimitMock }
})
// No vi.mock('../../lib/supabase'): real local Supabase, like the sibling suites.

import { mcpOk } from './v2-helpers'
import v2Manifest from '../../../docs/v2-tool-manifest.json'


const approx = (s: string) => Math.ceil(s.length / 2.16)

// Proves: the token budgets from docs/v2-tool-spec.md section 8 hold on real data (real tokens ~= chars / 2.16).
describe('v2 token budgets', () => {
  it('default list response (7 rows, tagged, as sent over MCP) is <= 5,000 tokens', async () => {
    const r = await mcpOk('list_business_checking', {})
    expect(r.data.rows).toHaveLength(7)
    expect(approx(r.text)).toBeLessThanOrEqual(5000)
  })

  it('the 20-row response is still bounded (<= 2x the default budget)', async () => {
    const r = await mcpOk('list_business_checking', { limit: 20 })
    expect(approx(r.text)).toBeLessThanOrEqual(10000)
  })

  it('the checked-in manifest itself is within the 4,900 token schema budget', () => {
    expect(approx(JSON.stringify(v2Manifest.tools))).toBeLessThanOrEqual(4900)
  })
})
