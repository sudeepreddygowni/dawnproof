import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Access, Incident, Limits, Runner, Shift, Snapshot, Target } from './control.ts';
import {
  monitoringEnabled,
  pairingEnabled,
  synthetic,
  transaction,
  type Query,
} from './database.ts';
import { Problem } from './errors.ts';
import type { Identity } from './identity.ts';

export const digest = (str: string) => createHash('sha256').update(str).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export type Ticket = Omit<Shift, 'report'> & {
  lease: string | null;
  until: number | null;
  attempts: number;
  installation?: number;
};
export type Settings = {
  name: string;
  defaults: Limits;
  repositories: Target[];
  checkedAt?: number;
  discoveredAt?: number;
  revocations?: string[];
};
export type Space = {
  id: string;
  db: Query;
  now: number;
  settings: Settings;
  commands: Ticket[];
  runners: Runner[];
};
// Never serialize request bodies, credential material or provider responses to the audit trail.
export async function audit(space: Space, actor: string, kind: string, subject: string) {
  await space.db(
    'INSERT INTO audit_events(id,workspace,occurred,actor,kind,subject) VALUES($1,$2,$3,$4,$5,$6)',
    [randomUUID(), space.id, space.now, actor, kind, subject],
  );
}
export function transition(
  ticket: Ticket,
  state: Shift['state'],
  at: number,
  kind: string = state,
) {
  ticket.state = state;
  ticket.events.push({ at, kind });
  if (!leased(ticket)) {
    ticket.lease = null;
    ticket.until = null;
  }
}
export const leased = (cmd: Ticket) => ['leased', 'running', 'stopping'].includes(cmd.state);
export const pending = (cmd: Ticket) => cmd.state === 'queued' || leased(cmd);
export function missing(): never {
  throw new Problem(404, 'Not found in this workspace.');
}
function runnerView(row: Record<string, unknown>, now: number): Runner {
  const data: Runner = JSON.parse(String(row.details));
  const lastSeen = row.seen ? Number(row.seen) : null,
    expires = Number(row.expires);
  const age = lastSeen === null ? 0 : now - lastSeen;
  const ready =
    data.capabilities.monitoring && data.capabilities.scheduling && data.capabilities.omega;
  const status =
    expires <= now
      ? 'revoked'
      : !lastSeen
        ? 'connecting'
        : age > 120000
          ? 'offline'
          : age > 45000
            ? 'stale'
            : ready
              ? 'online'
              : 'degraded';
  return { ...data, id: String(row.id), lastSeen, expires, status };
}
function expire(cmd: Ticket, now: number) {
  if (leased(cmd) && (cmd.until ?? 0) <= now) {
    // Only an unacknowledged lease may be delivered again; never relaunch an ambiguous execution.
    if (cmd.state === 'leased' && cmd.attempts < 2 && now < cmd.end)
      transition(cmd, 'queued', now, 'lease_expired');
    else transition(cmd, 'interrupted', now, 'lease_lost');
  }
  if (cmd.state === 'queued' && now >= cmd.end) transition(cmd, 'expired', now);
}
export async function saveTicket(space: Space, cmd: Ticket) {
  const { lease, until, ...payload } = cmd;
  await space.db(
    'UPDATE commands SET payload=$1,lease=$2,until_ms=$3 WHERE workspace=$4 AND id=$5',
    [JSON.stringify(payload), lease, until, space.id, cmd.id],
  );
}
export async function locked<T>(db: Query, id: string, fn: (space: Space) => Promise<T>) {
  // Row lock before all reads (BEGIN IMMEDIATE locally); no network I/O in a transaction.
  const [row] = await db(
    synthetic()
      ? 'SELECT settings FROM workspaces WHERE id=$1'
      : 'SELECT settings FROM workspaces WHERE id=$1 FOR UPDATE',
    [id],
  );
  if (!row) missing();
  const now = Date.now();
  const runners = (
    await db('SELECT id,expires,seen,details FROM runners WHERE workspace=$1', [id])
  ).map((r) => runnerView(r, now));
  const rows = await db(
    'SELECT payload,lease,until_ms FROM commands WHERE workspace=$1 ORDER BY created DESC,id',
    [id],
  );
  const commands: Ticket[] = rows.map((r) => ({
    ...JSON.parse(String(r.payload)),
    lease: r.lease,
    until: r.until_ms === null ? null : Number(r.until_ms),
  }));
  const space: Space = {
    db,
    id,
    now,
    runners,
    commands,
    settings: JSON.parse(String(row.settings)),
  };
  const before = commands.map((cmd) => JSON.stringify(cmd));
  for (const cmd of commands) {
    const previous = cmd.state;
    expire(cmd, now);
    if (cmd.state !== previous) await audit(space, 'system', cmd.events.at(-1)!.kind, cmd.id);
  }
  const value = await fn(space);
  for (const [i, cmd] of commands.entries())
    if (before[i] !== JSON.stringify(cmd)) await saveTicket(space, cmd);
  if (JSON.stringify(space.settings) !== row.settings)
    await db('UPDATE workspaces SET settings=$1 WHERE id=$2', [JSON.stringify(space.settings), id]);
  return value;
}
async function workspace(db: Query, identity: Pick<Identity, 'user' | 'owner'>) {
  const initial: Settings = {
    name: `${identity.user} workspace`,
    defaults: { zone: 'UTC', intervalMs: 300000, apiRequests: 60, incidents: 10 },
    repositories: [],
  };
  await db(
    'INSERT INTO workspaces(id,owner,settings) VALUES($1,$2,$3) ON CONFLICT(owner) DO NOTHING',
    [randomUUID(), identity.owner, JSON.stringify(initial)],
  );
  const [row] = await db('SELECT id FROM workspaces WHERE owner=$1', [identity.owner]);
  if (!row) missing();
  return String(row.id);
}

// The OAuth exchange, never an installation query parameter, establishes grants.
export async function synchronizeAccess(db: Query, owner: string, user: string, access: Access[]) {
  const id = await workspace(db, { owner, user });
  return locked(db, id, async (space) => {
    const grants = new Map(access.map((a) => [a.repositoryId, a]));
    if (grants.size !== access.length) throw new Problem(403, 'Ambiguous installation selection.');
    await db(
      'UPDATE repository_access SET revoked_at=$1 WHERE workspace=$2 AND revoked_at IS NULL',
      [space.now, id],
    );
    if (access.length) {
      const args = access.flatMap((a) => [
        id,
        a.repositoryId,
        a.installation,
        a.repository,
        a.branch,
        space.now,
      ]);
      const tuples = access.map(
        (_, i) => `(${Array.from({ length: 6 }, (_, j) => `$${6 * i + j + 1}`).join(',')})`,
      );
      await db(
        `INSERT INTO repository_access(workspace,repository_id,installation,repository,default_branch,synced_at)
        VALUES ${tuples.join(',')} ON CONFLICT(workspace,repository_id) DO UPDATE SET
        installation=excluded.installation,repository=excluded.repository,default_branch=excluded.default_branch,
        synced_at=excluded.synced_at,revoked_at=NULL`,
        args,
      );
    }
    for (const cmd of space.commands) {
      if (!pending(cmd) || cmd.state === 'stopping') continue;
      const grant = grants.get(cmd.target.repositoryId);
      if (
        grant &&
        grant.repository === cmd.target.repository &&
        grant.installation === cmd.installation
      )
        continue;
      transition(
        cmd,
        cmd.state === 'running' ? 'stopping' : 'cancelled',
        space.now,
        'access_revoked',
      );
      await audit(space, 'system', 'access_revoked', cmd.id);
    }
    await audit(space, owner, 'access_synced', String(access.length));
  });
}

export function owned<T>(identity: Identity, fn: (space: Space) => Promise<T>) {
  return transaction(async (db) => {
    const id = await workspace(db, identity);
    return locked(db, id, async (space) => {
      // Session may have expired, rotated or been revoked during provider I/O.
      const [valid] = await db(
        'SELECT owner FROM sessions WHERE digest=$1 AND owner=$2 AND expires>$3',
        [identity.sessionDigest ?? null, identity.owner, space.now],
      );
      if (!valid) throw new Problem(401, 'Sign in to continue.');
      return fn(space);
    });
  });
}
export async function snapshot(identity: Identity, page = 1): Promise<Snapshot> {
  const size = 50;
  if (!Number.isSafeInteger(page) || page < 1 || page > 300)
    throw new Problem(400, 'Invalid incident page.');
  return owned(identity, async ({ db, id, commands, runners, settings, now }) => {
    const reports = await db('SELECT command,body FROM reports WHERE workspace=$1 LIMIT 30', [id]);
    const lookup = new Map(
      reports.map((r) => {
        const { report, incidents } = JSON.parse(String(r.body));
        report.incidents = incidents
          .slice(0, 50)
          .map(({ id, title, final, action }: Incident) => ({ id, title, final, action }));
        report.timing.interruptionCount = report.timing.interruptions.length;
        report.timing.interruptions = report.timing.interruptions.slice(-20);
        report.omega.workflows = report.omega.workflows.slice(-20);
        report.timeline = report.timeline.slice(-80);
        report.observations = report.observations.slice(-20);
        // Pointers describe the full authenticated JSON archive, never these sliced previews.
        if (report.handover) {
          report.handover.actions = report.handover.actions.slice(0, 50);
          report.handover.portfolio.withheld = report.handover.portfolio.withheld.slice(0, 50);
          delete report.queue;
          delete report.revisionChanges;
        }
        return [r.command, report];
      }),
    );
    const shifts = commands.map(
      ({ id, name, runner, target, start, end, limits, state, events }) => ({
        id,
        name,
        runner,
        target,
        start,
        end,
        limits,
        state,
        events,
        report: lookup.get(id) ?? null,
      }),
    );
    const ack = synthetic()
      ? "json_extract(body,'$.acknowledged')"
      : "body::jsonb->>'acknowledged'";
    const [counts] = await db(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${ack} IS NULL) AS pending FROM incidents WHERE workspace=$1`,
      [id],
    );
    const incidentPages = Math.max(1, Math.ceil(Number(counts.total) / size));
    const incidentPage = Math.min(page, incidentPages);
    const rows = await db(
      'SELECT body FROM incidents WHERE workspace=$1 ORDER BY id LIMIT $2 OFFSET $3',
      [id, size, (incidentPage - 1) * size],
    );
    const preview = await db(
      `SELECT body FROM incidents WHERE workspace=$1 AND ${ack} IS NULL ORDER BY id LIMIT 4`,
      [id],
    );
    const parse = (r: Record<string, unknown>) => JSON.parse(String(r.body)) as Incident;
    const { name, defaults, repositories } = settings;
    return {
      workspace: id,
      name,
      defaults,
      repositories,
      user: identity.user,
      access: identity.access,
      installUrl: identity.installUrl,
      synthetic: synthetic(),
      pairingEnabled: pairingEnabled(),
      monitoringEnabled: monitoringEnabled(),
      runners,
      shifts,
      incidents: rows.map(parse),
      incidentPage,
      incidentPages,
      pendingIncidents: Number(counts.pending),
      reviewPreview: preview.map(parse),
      refreshed: now,
    };
  });
}
