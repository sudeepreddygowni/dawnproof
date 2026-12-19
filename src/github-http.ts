import { setTimeout as delay } from 'node:timers/promises';

export const repository = 'sudeepreddygowni/dawnproof';
export const repositoryId = 1500331709;
const base = `https://api.github.com/repos/${repository}`;
const maxLog = 128 * 1024;

export function publicRepositoryName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[\w.-]{1,100}$/i.test(value) &&
    !/\/(?:\.|\.\.)$/.test(value);
}

export class GitHubError extends Error {
  constructor(readonly kind: 'rate_limited' | 'not_found' | 'denied' | 'unavailable' | 'timeout' | 'invalid' | 'budget',
    readonly retryAt?: number) { super(kind); }
}

const fallbackMs = 60_000;
const maxTime = 8_640_000_000_000_000;

// Do not let Date.parse reinterpret bad delta-seconds as a month or year.
function httpDate(raw: string | null) {
  if (!raw || raw.length !== 29) return undefined;
  const time = Date.parse(raw);
  return Number.isFinite(time) && new Date(time).toUTCString() === raw ? time : undefined;
}
function seconds(raw: string | null) {
  return raw && /^\d+$/.test(raw) ? Math.min(maxTime, Number(raw) * 1000) : undefined;
}

// Used by both the transport and the durable meter, including the final
// successful response that consumes a quota. A reset is routinely present on
// *denials* too; it is not by itself evidence of exhaustion.
export function githubRetryAt(response: Response, now: number, confirmedByMessage = false): number | undefined {
  const { status, headers } = response;
  const remaining = headers.get('x-ratelimit-remaining');
  const exhausted = remaining !== null && /^0+$/.test(remaining);
  const retry = headers.get('retry-after');
  const delta = seconds(retry);
  const date = httpDate(retry);
  const gateway = [502, 503, 504].includes(status);
  const forbiddenLimit = status === 403 && (confirmedByMessage || exhausted || delta !== undefined || date !== undefined);
  const lastAllowed = exhausted && (response.ok || status === 304 || status === 302 || gateway);
  if (!forbiddenLimit && status !== 429 && !(gateway && retry !== null) && !lastAllowed) return undefined;

  // A relative delay starts on receipt. For absolute deadlines account for a
  // slow server clock without shortening a provider's advertised wait.
  const server = httpDate(headers.get('date')) ?? now;
  const origin = now - server >= 1000 ? server : now; // Date has whole-second precision.
  const quotaLeft = remaining !== null && /^\d+$/.test(remaining) && !exhausted;
  const reset = quotaLeft ? undefined : seconds(headers.get('x-ratelimit-reset'));
  const wait = Math.max(delta ?? 0, (date ?? 0) - origin, (reset ?? 0) - origin);
  return Math.min(maxTime, now + (wait > 0 ? wait : fallbackMs));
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

// GitHub can return a secondary-limit 403 without quota or delay headers.
// Inspect only a bounded JSON message, never propagate it or match arbitrary
// text/URLs echoed elsewhere in a permission error.
async function throttleMessage(response: Response) {
  if (!response.body) return false;
  const result = await read(response, 8192);
  if (result.truncated) return false;
  try {
    const message: unknown = JSON.parse(result.text)?.message;
    return typeof message === 'string' &&
      /^(?:API rate limit exceeded|You have (?:exceeded a secondary rate limit|triggered an abuse detection mechanism))\b/i.test(message);
  } catch { return false; }
}

function logTarget(response: Response) {
  const target = new URL(response.headers.get('location') ?? '');
  if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !/^[a-z0-9-]+\.(?:blob\.core\.windows\.net|actions\.githubusercontent\.com)$/.test(target.hostname)) {
    throw new GitHubError('denied');
  }
  return target.href;
}

async function rejectResponse(response: Response, log: boolean) {
  if (!response.bodyUsed) await response.body?.cancel();
  if (log && [403, 404, 410].includes(response.status)) return null;
  if (response.status === 404) throw new GitHubError('not_found');
  throw new GitHubError(response.status === 403 || response.status === 401 ? 'denied' : 'unavailable');
}

type Validator = { etag: string; text: string };
function entityTag(response: Response) {
  const tag = response.headers.get('etag');
  return tag && /^(?:W\/)?"[!#-~]{1,200}"$/.test(tag) ? tag : undefined;
}

// A per-pass transport: GET only, no arbitrary origins or automatic redirects.
export class GitHubHttp {
  // The ordinary constructor remains pinned, including every credentialed call.
  // Only an anonymous, JSON-only monitor can choose a different public repo.
  #publicBase?: string;
  static publicRepository(name: string, send: typeof fetch): Pick<GitHubHttp, 'json'> {
    if (!publicRepositoryName(name)) throw new GitHubError('denied');
    const client = new GitHubHttp(undefined, send);
    client.#publicBase = `https://api.github.com/repos/${name}`;
    return { json: client.json.bind(client) };
  }

  private requests = 0;
  private cooldown = 0;
  // Never share validators across passes, credentials or repositories. Only
  // revision-scoped, bounded JSON can be revalidated, not raw job logs.
  readonly #validators = new Map<string, Validator>();
  constructor(private readonly token?: string, private readonly send = fetch,
    private readonly timeoutMs = 8_000, private readonly now = Date.now) {}

  private async request(url: string, signed: boolean, signal: AbortSignal, validator?: Validator) {
    if (this.cooldown > this.now()) throw new GitHubError('rate_limited', this.cooldown);
    if (++this.requests > 40) throw new GitHubError('budget');
    const headers = new Headers();
    if (!signed) {
      headers.set('Accept', 'application/vnd.github+json');
      headers.set('Cache-Control', 'no-cache');
      if (validator) headers.set('If-None-Match', validator.etag);
      if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    }
    const response = await this.send(url, { method: 'GET', headers, signal, redirect: 'manual' });
    signal.throwIfAborted();
    let until = githubRetryAt(response, this.now());
    if (!signed && response.status === 403 && until === undefined && await throttleMessage(response)) {
      until = githubRetryAt(response, this.now(), true);
    }
    if (until !== undefined) {
      this.cooldown = Math.max(this.cooldown, until);
      if (!response.ok && response.status !== 304) {
        if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
        throw new GitHubError('rate_limited', this.cooldown);
      }
    }
    return response;
  }

  get(path: string, log = false) {
    return this.fetchPath(path, log);
  }

  private async fetchPath(path: string, log: boolean, key?: string) {
    const allowed = this.#publicBase ? path === '' || /^\/branches\/[\w./-]+$/.test(path) ||
      /^\/actions\/workflows\/[1-9]\d*\/runs\?branch=[\w./-]+&event=push&per_page=25&page=1$/.test(path) ||
      /^\/actions\/runs\/[1-9]\d*(?:\/attempts\/[1-9]\d*\/jobs\?per_page=100&page=1)?$/.test(path)
      : /^\/(?:actions\/(?:runs|jobs)|branches\/)[\w/?=&.-]*$/.test(path);
    if (!allowed || path.includes('..') || log !== /^\/actions\/jobs\/[1-9]\d*\/logs$/.test(path)) {
      throw new GitHubError('denied');
    }
    const url = (this.#publicBase ?? base) + path;
    const signal = AbortSignal.timeout(this.timeoutMs);
    const cached = key ? this.#validators.get(key) : undefined;
    if (key) this.#validators.delete(key); // Errors must not leave behind a fallback.
    try {
      let res = await this.request(url, false, signal, cached);
      if ([502, 503, 504].includes(res.status)) {
        await res.body?.cancel();
        await delay(200, undefined, { signal });
        res = await this.request(url, false, signal, cached);
      }
      if (log && res.status === 302) {
        await res.body?.cancel();
        res = await this.request(logTarget(res), true, signal);
      }
      const storable = !/\bno-store\b/i.test(res.headers.get('cache-control') ?? '') && res.headers.get('vary') !== '*';
      if (res.status === 304) {
        if (!cached || !key || (res.headers.has('etag') && entityTag(res) !== cached.etag)) {
          throw new GitHubError('invalid');
        }
        if (storable) this.#validators.set(key, cached);
        return { text: cached.text, truncated: false };
      }
      if (res.status !== 200 || res.headers.has('content-range')) return await rejectResponse(res, log);
      const result = await read(res, log ? maxLog : 2_000_000);
      signal.throwIfAborted();
      if (!log && result.truncated) throw new GitHubError('budget');
      const etag = entityTag(res);
      if (key && storable && etag && this.#validators.size < 8) {
        this.#validators.set(key, { etag, text: result.text });
      }
      return result;
    } catch (error) {
      if (error instanceof GitHubError) throw error;
      throw new GitHubError(signal.aborted ? 'timeout' : 'unavailable');
    }
  }

  async json(path: string, revision?: string): Promise<unknown> {
    if (revision !== undefined && !/^[0-9a-f]{40}$/.test(revision)) throw new GitHubError('invalid');
    const key = revision ? `${revision}:${path}` : undefined;
    const result = await this.fetchPath(path, false, key);
    if (!result) throw new GitHubError('invalid');
    try { return JSON.parse(result.text); } catch {
      if (key) this.#validators.delete(key);
      throw new GitHubError('invalid');
    }
  }
}
