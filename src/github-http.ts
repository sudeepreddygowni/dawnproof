import { setTimeout as delay } from 'node:timers/promises';

export const repository = 'sudeepreddygowni/dawnproof';
export const repositoryId = 1500331709;
const base = `https://api.github.com/repos/${repository}`;
const maxLog = 128 * 1024;

export class GitHubError extends Error {
  constructor(readonly kind: 'rate_limited' | 'not_found' | 'denied' | 'unavailable' | 'timeout' | 'invalid' | 'budget',
    readonly retryAt?: number) { super(kind); }
}

async function read(response: Response, cap: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new GitHubError('invalid');
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value.length + size > cap) {
      chunks.push(value.subarray(0, cap - size));
      await reader.cancel();
      return { text: Buffer.concat(chunks).toString('utf8'), truncated: true };
    }
    chunks.push(value);
    size += value.length;
  }
  return { text: Buffer.concat(chunks).toString('utf8'), truncated: false };
}

// A per-pass transport: GET only, no arbitrary origins or automatic redirects.
export class GitHubHttp {
  private requests = 0;
  constructor(private readonly token?: string, private readonly send = fetch,
    private readonly timeoutMs = 8_000, private readonly now = Date.now) {}

  private async request(url: string, signed: boolean, signal: AbortSignal) {
    if (++this.requests > 40) throw new GitHubError('budget');
    const headers = new Headers();
    if (!signed) {
      headers.set('Accept', 'application/vnd.github+json');
      if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    }
    const response = await this.send(url, { method: 'GET', headers, signal, redirect: 'manual' });
    const retry = response.headers.get('retry-after');
    if (response.status === 429 || (response.status === 503 && retry) || (response.status === 403 &&
        (retry || response.headers.get('x-ratelimit-remaining') === '0'))) {
      const now = this.now();
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
      const wait = retry && /^\d{1,8}$/.test(retry) ? Number(retry) * 1000 : 60_000;
      await response.body?.cancel();
      throw new GitHubError('rate_limited', Math.max(now + wait, Number.isSafeInteger(reset) ? reset : 0));
    }
    return response;
  }

  async get(path: string, log = false) {
    if (!/^\/(?:actions\/(?:runs|jobs)|branches\/)[\w/?=&.-]*$/.test(path) || path.includes('..')) {
      throw new GitHubError('denied');
    }
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      let res = await this.request(base + path, false, signal);
      if ([502, 503, 504].includes(res.status)) {
        await res.body?.cancel();
        await delay(200, undefined, { signal });
        res = await this.request(base + path, false, signal);
      }
      if (log && res.status === 302) {
        await res.body?.cancel();
        const target = new URL(res.headers.get('location') ?? '');
        if (target.protocol !== 'https:' || target.username || target.password || target.port ||
            !/^[a-z0-9-]+\.(?:blob\.core\.windows\.net|actions\.githubusercontent\.com)$/.test(target.hostname)) {
          throw new GitHubError('denied');
        }
        res = await this.request(target.href, true, signal);
      }
      if (!res.ok) {
        await res.body?.cancel();
        if (log && [403, 404, 410].includes(res.status)) return null;
        if (res.status === 404) throw new GitHubError('not_found');
        throw new GitHubError(res.status === 403 || res.status === 401 ? 'denied' : 'unavailable');
      }
      const result = await read(res, log ? maxLog : 2_000_000);
      if (!log && result.truncated) throw new GitHubError('budget');
      return result;
    } catch (error) {
      if (error instanceof GitHubError) throw error;
      throw new GitHubError(signal.aborted ? 'timeout' : 'unavailable');
    }
  }

  async json(path: string): Promise<unknown> {
    const result = await this.get(path);
    if (!result) throw new GitHubError('invalid');
    try { return JSON.parse(result.text); } catch { throw new GitHubError('invalid'); }
  }
}
