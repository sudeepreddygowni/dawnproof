import { repository } from './github-http.js';
import type { Window } from './night-state.js';
import type { Morning } from './reporter.js';
import type { readStatus } from './status.js';

// Stage 8 wire design only. Intents are not executable authorizations. Never
// serialize an approval signature, a LiveGrant, an access token or a local path.
export type RepositoryConfig = { repository: typeof repository; monitoringBranch: 'main'; publication: 'review_only' };
export type ShiftIntent = { schema: 'dawnproof.intent.v1'; request: string } & (
  | { action: 'create'; repository: RepositoryConfig; shift: Window }
  | { action: 'authorize'; shiftId: string; policyDigest: string; expiresAt: number }
  | { action: 'start' | 'stop'; shiftId: string; expectedGeneration: number }
  | { action: 'review'; shiftId: string; candidateId: string; digest: string; decision: 'reject' | 'request_publication_review' }
);
export type ShiftStatus = NonNullable<ReturnType<typeof readStatus>>;
export type WorkerReadiness = { state: 'blocked' | 'awaiting_approval' | 'admitted'; expiresAt: number | null;
  blockers: ('storage' | 'containment' | 'authorization' | 'entitlement' | 'expired' | 'reconciliation')[] };
export type AgentRole = 'watchtower' | 'diagnostician' | 'repair_engineer' | 'independent_verifier' | 'reporter';
export type AgentActivity = { role: AgentRole; shift: string; observedAt: string;
  state: 'waiting' | 'active' | 'blocked' | 'completed' | 'ambiguous'; evidenceRef: string | null };
export type DecisionReceipt = { request: string; policyDigest: string; decision: 'denied' | 'pending' | 'approved' | 'expired' };
export type IncidentDetail = Morning['incidents'][number];
export type CandidateDiff = Pick<Morning['candidates'][number], 'candidateId' | 'files' | 'digest' | 'patch' | 'simulated' | 'publication'>;
export type VerificationResult = Morning['observations'][number]['verification'];
export type ReportAvailability = { state: 'unavailable' } | { state: 'ready'; shiftId: string;
  schema: 'dawnproof.morning.v2' | 'dawnproof.morning.v3'; artifacts: Record<
    'morning-report.md' | 'morning-report.json' | 'dashboard.json' | 'timeline.json' | 'operations.jsonl', string> };

// A terminal heartbeat alone is not proof of a complete report set. Call only
// with a trusted export manifest; expose digests, never host filesystem paths.
export function reportAvailability(status: ShiftStatus | undefined, manifest: ReportAvailability): ReportAvailability {
  if (!status || status.state !== 'terminal' || manifest.state !== 'ready' || manifest.shiftId !== status.run ||
      !['dawnproof.morning.v2', 'dawnproof.morning.v3'].includes(manifest.schema)) return { state: 'unavailable' };
  const artifacts = manifest.artifacts;
  const names = ['morning-report.md', 'morning-report.json', 'dashboard.json', 'timeline.json', 'operations.jsonl'] as const;
  if (!artifacts || Object.keys(artifacts).length !== names.length || !names.every(name => Object.hasOwn(artifacts, name) &&
      typeof artifacts[name] === 'string' && /^[0-9a-f]{64}$/.test(artifacts[name]))) return { state: 'unavailable' };
  return { state: 'ready', shiftId: status.run, schema: manifest.schema, artifacts: { ...artifacts } };
}
