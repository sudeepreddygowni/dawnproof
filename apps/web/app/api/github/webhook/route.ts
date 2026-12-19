import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { synthetic, transaction } from '../../../../lib/database.ts';
import { Problem, readBytes, respond } from '../../../../lib/errors.ts';
import { audit, digest, locked, pending, transition } from '../../../../lib/store.ts';

const id = z.int().positive();
const event = z.object({
  action: z.string(),
  sender: z.object({ id }).optional(),
  installation: z.object({ id, app_id: id }).optional(),
  repositories_removed: z.array(z.object({ id })).max(1000).optional(),
});

// Signed callbacks only ever reduce access. Never process commands, links, names
// or OAuth grants from a webhook. The unsigned delivery header is not a replay key.
async function revoke(body: z.infer<typeof event>, receipt: string) {
  const owner = body.action === 'revoked' && body.sender ? `github:${body.sender.id}` : null;
  const install = body.installation;
  if (!owner && !['deleted', 'suspend', 'removed'].includes(body.action)) return;
  if (!owner && (!install || install.app_id !== Number(process.env.DAWNPROOF_GITHUB_APP_ID)))
    throw new Problem(403, 'Invalid installation.');
  const removed =
    body.action === 'removed' ? new Set(body.repositories_removed?.map((r) => r.id)) : null;
  if (removed && !removed.size) throw new Problem(400, 'No removed repositories.');
  await transaction(async (db) => {
    const spaces = owner
      ? await db('SELECT id,owner FROM workspaces WHERE owner=$1', [owner])
      : await db(
          `SELECT DISTINCT w.id,w.owner FROM workspaces w JOIN repository_access a ON a.workspace=w.id
        WHERE a.installation=$1 AND a.revoked_at IS NULL ORDER BY w.id LIMIT 101`,
          [install!.id],
        );
    if (spaces.length > 100) throw new Problem(503, 'Revocation requires operator intervention.');
    for (const row of spaces)
      await locked(db, String(row.id), async (space) => {
        const seen = space.settings.revocations ?? [];
        if (seen.includes(receipt)) return;
        const grants = await db(
          'SELECT repository_id,installation FROM repository_access WHERE workspace=$1 AND revoked_at IS NULL',
          [space.id],
        );
        const affected = grants
          .filter(
            (g) =>
              owner ||
              (Number(g.installation) === install!.id &&
                (!removed || removed.has(Number(g.repository_id)))),
          )
          .map((g) => Number(g.repository_id));
        if (!affected.length && !owner) return;
        if (affected.length)
          await db(
            `UPDATE repository_access SET revoked_at=$1 WHERE workspace=$2 AND repository_id IN (${affected.map((_, i) => `$${i + 3}`).join(',')})`,
            [space.now, space.id, ...affected],
          );
        await db('DELETE FROM sessions WHERE owner=$1', [String(row.owner)]);
        for (const cmd of space.commands) {
          if (
            !pending(cmd) ||
            cmd.state === 'stopping' ||
            (!owner && !affected.includes(cmd.target.repositoryId))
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
        space.settings.revocations = [...seen.slice(-99), receipt];
        await audit(space, 'system', 'github_revocation', receipt);
      });
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const secret = process.env.DAWNPROOF_GITHUB_WEBHOOK_SECRET;
    if (synthetic() || !secret || secret.length < 32) throw new Problem(503, 'Webhook disabled.');
    const signature = request.headers.get('x-hub-signature-256') ?? '';
    if (!/^sha256=[a-f0-9]{64}$/.test(signature)) throw new Problem(403, 'Invalid signature.');
    const raw = await readBytes(request, 1_000_000);
    const expected = createHmac('sha256', secret).update(raw).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex')))
      throw new Problem(403, 'Invalid signature.');
    if (request.headers.get('x-github-event') === 'ping') return { ok: true };
    let value: unknown;
    try {
      value = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new Problem(400, 'Invalid delivery.');
    }
    const parsed = event.safeParse(value);
    if (!parsed.success) throw new Problem(400, 'Invalid delivery.');
    await revoke(parsed.data, digest(raw.toString('utf8')));
    return { ok: true };
  });
}
