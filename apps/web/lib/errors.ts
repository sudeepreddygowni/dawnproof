import { origin } from './database.ts';

export class Problem extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function checkOrigin(req: Request) {
  if (
    req.headers.get('origin') !== origin() ||
    req.headers.get('host') !== new URL(origin()).host
  ) {
    throw new Problem(403, 'Cross-site request denied.');
  }
}
export async function readBytes(req: Request, max: number) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json' || !req.body)
    throw new Problem(415, 'JSON required.');
  const reader = req.body.getReader();
  const bytes: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Problem(413, 'Request too large.');
    }
    bytes.push(part.value);
  }
  return Buffer.concat(bytes);
}
export async function readBody(req: Request, max = 8192): Promise<unknown> {
  const body = await readBytes(req, max);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new Problem(400, 'Malformed JSON.');
  }
}
export async function respond(run: () => Promise<unknown>) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    const value = await run();
    return value instanceof Response ? value : Response.json(value, { headers });
  } catch (error) {
    const failure =
      error instanceof Problem
        ? error
        : new Problem(503, 'Control service unavailable. Check server configuration or retry.');
    return Response.json({ error: failure.message }, { status: failure.status, headers });
  }
}
