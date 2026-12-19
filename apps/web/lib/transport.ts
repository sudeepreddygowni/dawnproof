import { monitoringEnabled, origin, pairingEnabled, synthetic, transaction } from './database.ts';
import { loginMode } from './identity.ts';
import { Problem } from './errors.ts';
import { exchange, type Exchange } from './policy.ts';
import { finish } from './reports.ts';
import { audit, digest, leased, locked, secret, transition, type Space } from './store.ts';

const leaseMs = 60_000;
function deny(): never {
  throw new Problem(401, 'Runner authorization expired or invalid.');
}
function lost(): never {
  throw new Problem(409, 'Command lease no longer active.');
}
function current(space: Space, runner: string, claim: { id: string; lease: string }) {
  const cmd = space.commands.find((c) => c.runner === runner && c.id === claim.id);
  if (!cmd || !leased(cmd) || cmd.lease !== digest(claim.lease)) lost();
  return cmd;
}
async function heartbeat(
  space: Space,
  runner: string,
  body: Extract<Exchange, { action: 'heartbeat' }>,
) {
  const { id, db, now, commands } = space;
  const agent = space.runners.find((r) => r.id === runner) ?? deny();
  const { active, capabilities, version } = body;
  const ready = capabilities.omega && capabilities.monitoring && capabilities.scheduling;
  await db('UPDATE runners SET seen=$1,details=$2 WHERE workspace=$3 AND id=$4', [
    now,
    JSON.stringify({ name: agent.name, capabilities, version }),
    id,
    runner,
  ]);
  if (active) {
    const cmd = current(space, runner, active);
    if (cmd.state === 'leased') lost();
    cmd.until = Math.min(now + leaseMs, cmd.end + leaseMs);
    if (cmd.events.at(-1)?.kind !== active.stage && cmd.events.length < 500)
      cmd.events.push({ kind: active.stage, at: now });
    return { stop: !monitoringEnabled() || !ready || cmd.state === 'stopping' || now >= cmd.end };
  }
  if (
    !monitoringEnabled() ||
    !ready ||
    commands.filter(leased).length >= 2 ||
    commands.some((c) => c.runner === runner && leased(c))
  )
    return { command: null };
  const cmd = commands.find(
    (c) =>
      c.runner === runner &&
      c.state === 'queued' &&
      c.start <= now &&
      now < c.end &&
      !commands.some(
        (other) => leased(other) && other.target.repositoryId === c.target.repositoryId,
      ),
  );
  if (!cmd) return { command: null };
  const lease = secret();
  cmd.attempts++;
  cmd.lease = digest(lease);
  cmd.until = Math.min(cmd.end, now + leaseMs);
  transition(cmd, 'leased', now);
  await audit(space, runner, 'leased', cmd.id);
  return {
    command: {
      id: cmd.id,
      workspace: id,
      runner,
      lease,
      policy: 'monitor',
      target: cmd.target,
      start: cmd.start,
      end: cmd.end,
      limits: cmd.limits,
    },
  };
}
async function acceptReport(
  space: Space,
  runner: string,
  body: Extract<Exchange, { action: 'finish' }>,
) {
  // The same authenticated runner may replay the identical delivery after a lost HTTP response.
  // Bind the exact lease and body without retaining either secret or untrusted raw report.
  const fingerprint = digest(JSON.stringify([runner, body.lease, body.report]));
  const [prior] = await space.db(
    'SELECT fingerprint FROM delivery_receipts WHERE workspace=$1 AND command=$2',
    [space.id, body.id],
  );
  if (prior) {
    if (prior.fingerprint !== fingerprint) lost();
    return { ok: true };
  }
  const cmd = current(space, runner, body);
  if (cmd.state === 'leased') lost();
  await finish(space, cmd, body.report);
  await space.db('INSERT INTO delivery_receipts(workspace,command,fingerprint) VALUES($1,$2,$3)', [
    space.id,
    cmd.id,
    fingerprint,
  ]);
  await audit(space, runner, 'finish', cmd.id);
  return { ok: true };
}
async function processMessage(space: Space, runner: string, body: Exchange) {
  const { id, db, now } = space;
  if (body.action === 'pair') {
    const credential = secret();
    await db(
      'UPDATE runners SET pairing=NULL, credential=$1, expires=$2 WHERE workspace=$3 AND id=$4',
      [digest(credential), now + 30 * 86400000, id, runner],
    );
    await audit(space, runner, 'paired', runner);
    return { credential, runner, workspace: id };
  }
  if (body.action === 'heartbeat') return heartbeat(space, runner, body);
  if (body.action === 'finish') return acceptReport(space, runner, body);
  const cmd = current(space, runner, body);
  if (body.action === 'ack') {
    if (!monitoringEnabled() || cmd.state !== 'leased' || now >= cmd.end) lost();
    transition(cmd, 'running', now);
    cmd.until = now + leaseMs;
  } else {
    transition(
      cmd,
      body.reason === 'engine_interrupted' ? 'interrupted' : 'failed',
      now,
      body.reason,
    );
  }
  await audit(space, runner, body.action, cmd.id);
  return { ok: true };
}
export async function dispatch(authorization: string | null, input: unknown) {
  origin();
  if (loginMode() === 'unavailable' || (!pairingEnabled() && !monitoringEnabled()))
    throw new Problem(403, 'Live runner connections disabled.');
  const parsed = exchange.safeParse(input);
  if (!parsed.success) throw new Problem(400, 'Unsupported runner message.');
  const body = parsed.data;
  if (body.action === 'pair' && !pairingEnabled()) deny();
  if ('synthetic' in body && body.synthetic !== synthetic()) deny();
  const binding = body.action === 'pair' ? 'pairing' : 'credential';
  const key =
    body.action === 'pair' ? body.code : authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!key) deny();
  return transaction(async (db) => {
    // Read again under the workspace lock. A paired, revoked or expired secret cannot win a race.
    const hash = digest(key);
    const [row] = await db(`SELECT workspace,id FROM runners WHERE ${binding}=$1`, [hash]);
    if (!row) deny();
    return locked(db, String(row.workspace), async (space) => {
      const [valid] = await db(
        `SELECT id FROM runners WHERE workspace=$1 AND id=$2 AND ${binding}=$3 AND expires>$4`,
        [space.id, String(row.id), hash, space.now],
      );
      if (!valid) deny();
      return processMessage(space, String(valid.id), body);
    });
  });
}
