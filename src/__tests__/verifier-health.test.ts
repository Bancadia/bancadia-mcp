import { describe, it, expect } from 'vitest'
import { verifierProblem, type VerifierRun } from '../admin/verifier-health'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
const run = (id: string, status: string, h: number, error: string | null = null): VerifierRun => ({ id, status, started_at: ago(h), error })

describe('verifierProblem', () => {
  it('is healthy when the newest finished run is done and recent', () => {
    expect(verifierProblem([run('a', 'done', 24), run('b', 'failed', 100)], NOW)).toEqual({ reason: null, lastDoneAt: ago(24) })
  })
  it('ignores a fresh running row', () => {
    expect(verifierProblem([run('a', 'running', 1), run('b', 'done', 24)], NOW).reason).toBeNull()
  })
  it('flags a running row older than 2 hours', () => {
    expect(verifierProblem([run('a', 'running', 3), run('b', 'done', 24)], NOW).reason).toBe(`run a stuck in running since ${ago(3)}`)
  })
  it('flags a failed newest run with its error', () => {
    expect(verifierProblem([run('a', 'failed', 10, 'boom'), run('b', 'done', 24)], NOW).reason).toBe('last run failed: boom')
  })
  it('flags no done run within 4.5 days, and no runs at all', () => {
    expect(verifierProblem([run('a', 'done', 4.6 * 24)], NOW).reason).toBe(`no successful run since ${ago(4.6 * 24)}`)
    expect(verifierProblem([run('a', 'done', 4.4 * 24)], NOW).reason).toBeNull()
    expect(verifierProblem([], NOW).reason).toBe('no successful run since ever')
  })
})
