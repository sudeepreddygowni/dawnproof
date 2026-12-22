// Public DTOs only. No session, pairing, lease or runner secrets in snapshots.
import type { Binding, Briefing } from './nightfall.ts';
import type { Poll } from './evidence.ts';
export type Target = {
  repository: string;
  repositoryId: number;
  branch: string;
  workflowId: number;
  project: string;
  organization: string;
};
export type Access = {
  repository: string;
  repositoryId: number;
  installation: number;
  branch: string;
};
export type Discovery = {
  revision: string;
  branches: string[];
  workflows: { id: number; name: string }[];
  runs: {
    id: number;
    workflow_id: number;
    head_sha: string;
    status: string;
    conclusion: string | null;
  }[];
};
export type Limits = { intervalMs: number; incidents: number; apiRequests: number; zone: string };
export type Runner = {
  id: string;
  name: string;
  version: string | null;
  lastSeen: number | null;
  expires: number;
  status: 'connecting' | 'online' | 'stale' | 'offline' | 'revoked' | 'degraded';
  capabilities: Record<string, boolean>;
};
export type Incident = {
  id: string;
  sourceId?: string;
  priority?: number;
  lastSeenRevision?: string | null;
  resolution?: { at: string; reference: string } | null;
  source: 'github' | 'sonar';
  title: string;
  severity: string | null;
  reference: string | null;
  originalRevision: string;
  discovered: string;
  lastSeen: string;
  final: string;
  action: string;
  diagnosis: string | null;
  prior: boolean;
  noLongerObserved: boolean;
  acknowledged: number | null;
  shift: string;
  repository: string;
  branch: string;
};
export type Observation = Pick<Poll, 'head' | 'completed' | 'ci'> & {
  binding?: Binding;
  epoch?: string | null;
  started?: string;
  sonar:
    | (Omit<NonNullable<Poll['sonar']>, 'metrics'> & { metrics: Record<string, number | null> })
    | null;
};
export type Summary = {
  handover?: Briefing;
  incidents?: Pick<Incident, 'id' | 'title' | 'final' | 'action'>[];
  run: {
    id: string;
    started: string;
    finished: string;
    status: string;
    stoppedBy: string;
    elapsedMs: number;
  };
  timing: {
    observedActiveMs: number | null;
    longestSegmentMs: number | null;
    samples: number;
    interruptionCount?: number;
    interruptions: { at: string; reason: string }[];
  };
  activity: Record<string, number>;
  omega: { workflows: string[]; checkpoints: number; resumes: number; recovered: number };
  observations: Observation[];
  timeline: { at: string; kind: string; ref: string | null }[];
};
export type Shift = {
  id: string;
  name: string;
  runner: string;
  target: Target;
  start: number;
  end: number;
  limits: Limits;
  state:
    | 'queued'
    | 'leased'
    | 'running'
    | 'stopping'
    | 'cancelled'
    | 'expired'
    | 'interrupted'
    | 'completed'
    | 'stopped'
    | 'failed';
  events: { at: number; kind: string }[];
  report: Summary | null;
};
export type Snapshot = {
  workspace: string;
  name: string;
  user: string;
  synthetic: boolean;
  pairingEnabled: boolean;
  monitoringEnabled: boolean;
  defaults: Limits;
  access: Access[];
  repositories: Target[];
  runners: Runner[];
  shifts: Shift[];
  incidents: Incident[];
  incidentPage: number;
  incidentPages: number;
  pendingIncidents: number;
  reviewPreview: Incident[];
  installUrl: string | null;
  refreshed: number;
};
export type Action =
  | { action: 'settings'; name: string; defaults: Limits }
  | { action: 'connect'; target: Target }
  | { action: 'disconnect'; repositoryId: number }
  | { action: 'pair'; name: string }
  | { action: 'rotate' | 'revoke'; runner: string }
  | {
      action: 'start' | 'schedule';
      target: Target;
      repositoryId: number;
      runner: string;
      name: string;
      start: number;
      end: number;
      limits: Limits;
      policy: 'monitor';
      key: string;
    }
  | { action: 'cancel'; shift: string }
  | { action: 'acknowledge'; incident: string };
