// Twin of bancadia-app src/lib/verifier-health.ts (same thresholds); keep the two in step.
// The verifier runs Mon/Thu; its longest gap is 4 days.
const MAX_AGE_MS = 4.5 * 86_400_000
const STUCK_MS = 2 * 3_600_000

export type VerifierRun = { id: string; status: string; started_at: string; error: string | null }

// runs: newest first. `reason` is null when healthy.
export function verifierProblem(runs: VerifierRun[], now: number): { reason: string | null; lastDoneAt: string | null } {
  const done = runs.find((r) => r.status === 'done')
  const lastDoneAt = done?.started_at ?? null
  const latest = runs.find((r) => r.status !== 'running' || now - Date.parse(r.started_at) > STUCK_MS) // a fresh running row is in progress, not a verdict
  if (latest?.status === 'running') return { reason: `run ${latest.id} stuck in running since ${latest.started_at}`, lastDoneAt }
  if (latest?.status === 'failed') return { reason: `last run failed: ${latest.error ?? 'no error recorded'}`, lastDoneAt }
  if (!done || now - Date.parse(done.started_at) > MAX_AGE_MS) return { reason: `no successful run since ${done?.started_at ?? 'ever'}`, lastDoneAt }
  return { reason: null, lastDoneAt: done.started_at }
}
