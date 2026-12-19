import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Incident, Limits, Runner, Shift, Snapshot, Target } from './control.ts';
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
};
export type Settings = {
  name: string;
  defaults: Limits;
  repositories: Target[];
  checkedAt?: number;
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
export function owned<T>(identity: Identity, fn: (space: Space) => Promise<T>) {
  return transaction(async (db) => {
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
    return locked(db, String(row.id), fn);
  });
}
export async function snapshot(identity: Identity): Promise<Snapshot> {
  return owned(identity, async ({ db, id, commands, runners, settings, now }) => {
    const reports = await db('SELECT command,body FROM reports WHERE workspace=$1', [id]);
    const lookup = new Map(
      reports.map((r) => {
        const { report, incidents } = JSON.parse(String(r.body));
        report.incidents = incidents
          .slice(0, 50)
          .map(({ id, title, final, action }: Incident) => ({ id, title, final, action }));
        report.timeline = report.timeline.slice(-80);
        report.observations = report.observations.slice(-20);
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
    const rows = await db('SELECT body FROM incidents WHERE workspace=$1', [id]);
    const incidents: Incident[] = rows.map((r) => JSON.parse(String(r.body)));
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
      incidents,
      refreshed: now,
    };
  });
}
