import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { monitoringEnabled, pairingEnabled, synthetic } from './database.ts';
import { Problem } from './errors.ts';
import { bounded, discover, verifyTarget, type Identity } from './identity.ts';
import { parseAction } from './policy.ts';
import {
  audit,
  digest,
  missing,
  owned,
  pending,
  secret,
  transition,
  type Space,
  type Ticket,
} from './store.ts';
import type { Target } from './control.ts';

type Action = ReturnType<typeof parseAction>;
function conflict(message: string): never {
  throw new Problem(409, message);
}
async function enqueue(
  space: Space,
  action: Extract<Action, { action: 'start' | 'schedule' }>,
  identity: Identity,
) {
  const { db, id, commands, runners, settings, now } = space;
  const { runner, repositoryId, limits, end, key, name } = action;
  const fingerprint = digest(JSON.stringify(action));
  const [existing] = await db(
    'SELECT id,fingerprint FROM commands WHERE workspace=$1 AND request=$2',
    [id, key],
  );
  if (existing) {
    if (existing.fingerprint !== fingerprint)
      conflict('Request key already used for a different shift.');
    return { ok: true, id: existing.id };
  }
  if (!monitoringEnabled())
    throw new Problem(403, 'Live monitoring is disabled pending operator approval.');
  if (commands.length >= 30)
    conflict('Workspace history limit reached. Export reports before requesting more capacity.');
  const target = settings.repositories.find((t) => t.repositoryId === repositoryId) ?? missing();
  const grant = identity.access.find(
    (a) => a.repositoryId === repositoryId && a.repository === target.repository,
  );
  if (!grant) throw new Problem(403, 'Refresh GitHub authorization.');
  if (!isDeepStrictEqual(target, action.target))
    conflict('Connection changed. Refresh the workspace and review the target again.');
  if (commands.filter(pending).length >= 10) conflict('Workspace pending shift limit reached.');
  const agent = runners.find((r) => r.id === runner) ?? missing();
  const start = action.action === 'start' ? now : action.start;
  if (agent.status !== 'online' || agent.expires <= end)
    conflict('An online runner authorized through the end of this shift is required.');
  if (
    start < now ||
    start > now + 604800000 ||
    end <= start ||
    end - start > 21600000 ||
    (action.action === 'start' && Math.abs(now - action.start) > 120000)
  )
    throw new Problem(400, 'Choose a future end within six hours and start within seven days.');
  if (
    commands.some(
      (c) =>
        pending(c) &&
        (c.runner === runner || c.target.repositoryId === repositoryId) &&
        start < c.end &&
        end > c.start,
    )
  )
    conflict('An existing shift overlaps this runner or repository.');
  const command: Ticket = {
    id: `s-${randomUUID().replaceAll('-', '')}`,
    name,
    runner,
    installation: grant.installation,
    target,
    start,
    end,
    limits,
    state: 'queued',
    attempts: 0,
    events: [{ at: now, kind: action.action }],
    lease: null,
    until: null,
  };
  await db(
    'INSERT INTO commands(id,workspace,runner,request,fingerprint,created,payload) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [command.id, id, runner, key, fingerprint, now, JSON.stringify(command)],
  );
  await audit(space, identity.owner, action.action, command.id);
  return { ok: true, id: command.id };
}
async function pair(
  space: Space,
  owner: string,
  action: Extract<Action, { name: string; action: 'pair' }> | { action: 'rotate'; runner: string },
) {
  const { db, id, now, runners, commands } = space;
  if (!pairingEnabled())
    throw new Problem(403, 'Runner pairing is disabled pending operator approval.');
  const code = secret();
  const runner = action.action === 'rotate' ? action.runner : randomUUID();
  const expires = now + 300000;
  if (action.action === 'rotate') {
    const existing = runners.find((r) => r.id === runner && r.status !== 'revoked') ?? missing();
    if (commands.some((c) => c.runner === runner && pending(c)))
      conflict('Cancel or finish pending shifts before rotating.');
    await db(
      'UPDATE runners SET pairing=$1,credential=NULL,seen=NULL,expires=$2,details=$3 WHERE workspace=$4 AND id=$5',
      [
        digest(code),
        expires,
        JSON.stringify({ name: existing.name, version: null, capabilities: {} }),
        id,
        runner,
      ],
    );
  } else {
    if (runners.filter((r) => r.status !== 'revoked').length >= 5 || runners.length >= 40)
      conflict('Runner registration limit reached.');
    await db('INSERT INTO runners(id,workspace,pairing,expires,details) VALUES($1,$2,$3,$4,$5)', [
      runner,
      id,
      digest(code),
      expires,
      JSON.stringify({ name: action.name, version: null, capabilities: {} }),
    ]);
  }
  await audit(space, owner, action.action, runner);
  return { ok: true, code };
}
async function change(space: Space, action: Action, identity: Identity) {
  const { db, id, now, commands, settings } = space;
  switch (action.action) {
    case 'settings':
      Object.assign(settings, { name: action.name, defaults: action.defaults });
      break;
    case 'pair':
      return pair(space, identity.owner, action);
    case 'rotate':
      return pair(space, identity.owner, { action: 'rotate', runner: action.runner });
    case 'revoke': {
      if (!space.runners.some((r) => r.id === action.runner)) missing();
      await db(
        'UPDATE runners SET expires=$1,pairing=NULL,credential=NULL WHERE workspace=$2 AND id=$3',
        [now, id, action.runner],
      );
      for (const c of commands)
        if (c.runner === action.runner && pending(c))
          transition(c, c.state === 'queued' ? 'cancelled' : 'interrupted', now, 'runner_revoked');
      break;
    }
    case 'disconnect':
    case 'connect': {
      const repo = action.action === 'connect' ? action.target.repositoryId : action.repositoryId;
      if (commands.some((c) => pending(c) && c.target.repositoryId === repo))
        conflict('Stop or cancel this repository’s shifts first.');
      const keep = settings.repositories.filter((t) => t.repositoryId !== repo);
      if (action.action === 'connect') {
        if (keep.length >= 10) conflict('Maximum ten repositories per workspace.');
        keep.push(action.target);
      } else if (keep.length === settings.repositories.length) missing();
      settings.repositories = keep;
      break;
    }
    case 'start':
    case 'schedule':
      return enqueue(space, action, identity);
    case 'cancel': {
      const cmd = commands.find((c) => c.id === action.shift) ?? missing();
      if (!pending(cmd)) conflict('Shift already terminal.');
      if (cmd.state !== 'stopping')
        transition(cmd, cmd.state === 'running' ? 'stopping' : 'cancelled', now);
      break;
    }
    case 'acknowledge': {
      const [row] = await db('SELECT body FROM incidents WHERE workspace=$1 AND id=$2', [
        id,
        action.incident,
      ]);
      if (!row) missing();
      const issue = JSON.parse(String(row.body));
      issue.acknowledged ??= now;
      await db('UPDATE incidents SET body=$1 WHERE workspace=$2 AND id=$3', [
        JSON.stringify(issue),
        id,
        action.incident,
      ]);
    }
  }
  await audit(space, identity.owner, action.action, subject(action, id));
  return { ok: true };
}
function subject(action: Action, id: string) {
  if ('runner' in action) return action.runner;
  if ('shift' in action) return action.shift;
  if ('incident' in action) return action.incident;
  if ('target' in action) return String(action.target.repositoryId);
  if ('repositoryId' in action) return String(action.repositoryId);
  return id;
}
async function checkProject(t: Target) {
  if (synthetic()) {
    if (t.project !== 'acme_widgets' || t.organization !== 'acme')
      throw new Problem(400, 'Unknown synthetic project.');
    return;
  }
  if (!t.project && !t.organization) return;
  const url = new URL('https://sonarcloud.io/api/components/show');
  url.search = new URLSearchParams({ component: t.project, branch: t.branch }).toString();
  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok)
    throw new Problem(503, 'Public SonarCloud connection unavailable or rate limited.');
  const project = JSON.parse(await bounded(response, 64_000, 'SonarCloud')).component;
  if (
    project?.key !== t.project ||
    project.organization !== t.organization ||
    project.qualifier !== 'TRK' ||
    (project.branch !== undefined && project.branch !== t.branch) ||
    project.visibility !== 'public'
  )
    throw new Problem(400, 'Public project and organization could not be verified.');
}
export async function act(identity: Identity, input: unknown) {
  const action = parseAction(input);
  if (action.action === 'discover' || action.action === 'connect') {
    if (!synthetic())
      await owned(identity, async ({ settings, now }) => {
        const field = action.action === 'discover' ? 'discoveredAt' : 'checkedAt';
        if ((settings[field] ?? 0) > now - 15000)
          throw new Problem(429, 'Wait 15 seconds before checking another connection.');
        settings[field] = now;
      });
    if (action.action === 'discover') {
      const discovery = await discover(identity, action.repositoryId, action.branch);
      return owned(identity, async () => ({ ok: true, discovery }));
    }
    await verifyTarget(identity, action.target);
    await checkProject(action.target);
  }
  return owned(identity, (space) => change(space, action, identity));
}
