import { createHash, randomBytes } from 'node:crypto';
import * as oauth from 'oauth4webapi';
import { z } from 'zod';
import type { Access, Discovery, Target } from './control.ts';
import { origin, runtimeConfigured, synthetic, transaction } from './database.ts';
import { Problem } from './errors.ts';
import { synchronizeAccess } from './store.ts';
import { target as targetPolicy } from './policy.ts';

export type Identity = {
  owner: string;
  user: string;
  access: Access[];
  installUrl: string | null;
  sessionDigest?: string;
};

const github = {
  issuer: 'https://github.com',
  authorization_endpoint: 'https://github.com/login/oauth/authorize',
  token_endpoint: 'https://github.com/login/oauth/access_token',
};
const session = '__Host-dawnproof';
const pending = '__Host-dawnproof-oauth';
// No access or refresh token survives the callback. Sign in again after changing installations
// or permissions; a previously granted admin selection can remain visible for this lifetime.
const lifetime = 30 * 60;
const challengeLifetime = 10 * 60;
const id = z.int().positive();
const login = z.string().regex(/^[a-z\d][a-z\d-]{0,38}$/i);
const repository = z
  .string()
  .regex(/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i)
  .refine((value) => !['.', '..'].includes(value.split('/')[1]));
const branch = z
  .string()
  .regex(/^[a-z\d_][a-z\d_./-]{0,254}$/i)
  .refine(
    (value) =>
      !value.includes('..') &&
      !value.endsWith('.') &&
      value
        .split('/')
        .every((part) => part.length > 0 && !part.startsWith('.') && !part.endsWith('.lock')),
  );
const access = z.object({
  repository,
  repositoryId: id,
  installation: id,
  branch,
});
const snapshot = z.object({ user: login, access: z.array(access).max(100) });
const fixture = {
  repository: 'acme/widgets',
  repositoryId: 42,
  installation: 1,
  branch: 'main',
};

function config() {
  const client_id = process.env.DAWNPROOF_GITHUB_CLIENT_ID;
  const secret = process.env.DAWNPROOF_GITHUB_CLIENT_SECRET;
  const slug = process.env.DAWNPROOF_GITHUB_APP_SLUG;
  const appId = Number(process.env.DAWNPROOF_GITHUB_APP_ID);
  if (
    synthetic() ||
    !client_id ||
    !secret ||
    !slug ||
    !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug) ||
    !id.safeParse(appId).success ||
    !runtimeConfigured()
  ) {
    throw new Problem(503, 'GitHub sign-in is not configured.');
  }
  return {
    client: { client_id },
    secret,
    appId,
    callback: `${origin()}/api/auth/callback`,
    installUrl: `https://github.com/apps/${slug}/installations/new`,
  };
}

// Operator-only categories. Never return a driver message, OAuth parameters,
// connection string, request headers or a provider-controlled error code.
export function signInFailure(error: unknown) {
  if (!runtimeConfigured()) return 'storage_configuration';
  if (loginMode() !== 'github') return 'github_or_origin_configuration';
  if (error instanceof Error && error.message === 'Unsupported control schema or runtime role')
    return 'storage_policy';
  const code = error instanceof Error && 'code' in error ? error.code : null;
  switch (code) {
    case '28P01':
    case '28000':
      return 'storage_authentication';
    case '42501':
      return 'storage_privileges';
    case '42P01':
    case '3D000':
      return 'storage_schema';
    case 'CONNECTION_CLOSED':
    case 'CONNECT_TIMEOUT':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ENOTFOUND':
    case 'ETIMEDOUT':
    case 'EAI_AGAIN':
      return 'storage_connectivity';
    default:
      return 'challenge_unavailable';
  }
}

export function loginMode() {
  try {
    if (synthetic()) return 'synthetic';
    config();
    return 'github';
  } catch {
    return 'unavailable';
  }
}

function cookie(name: string, value = '', maxAge = 0) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function digest(header: string, name: string) {
  const entries = header
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`${name}=`));
  const value = entries[0]?.slice(name.length + 1);
  if (entries.length !== 1 || !/^[\w-]{43}$/.test(value)) return null;
  return createHash('sha256').update(value).digest('hex');
}

async function issue(
  request: Request,
  owner: string,
  payload: object,
  to: string,
  refreshSession?: string,
) {
  const name = owner === 'oauth' ? pending : session;
  const seconds = name === session ? lifetime : challengeLifetime;
  const key = randomBytes(32).toString('base64url');
  const old = digest(request.headers.get('cookie') ?? '', name);
  await transaction(async (db) => {
    if (owner !== 'oauth') {
      const { user, access } = snapshot.parse(payload);
      await db(
        `INSERT INTO identities(owner,login,signed_in) VALUES($1,$2,$3)
        ON CONFLICT(owner) DO UPDATE SET login=excluded.login,signed_in=excluded.signed_in`,
        [owner, user, Date.now()],
      );
      await synchronizeAccess(db, owner, user, access);
      if (refreshSession) {
        const [valid] = await db(
          'DELETE FROM sessions WHERE digest=$1 AND owner=$2 AND expires>$3 RETURNING owner',
          [refreshSession, owner, Date.now()],
        );
        if (!valid) throw new Problem(403, 'Sign in again.');
      }
    }
    // A fresh authorization replaces earlier grants for this account, including other tabs/devices.
    if (owner !== 'oauth') await db('DELETE FROM sessions WHERE owner=$1', [owner]);
    await db('DELETE FROM sessions WHERE expires <= $1 OR digest = $2', [Date.now(), old]);
    await db('INSERT INTO sessions (digest, owner, expires, payload) VALUES ($1, $2, $3, $4)', [
      createHash('sha256').update(key).digest('hex'),
      owner,
      Date.now() + seconds * 1000,
      JSON.stringify(payload),
    ]);
  });
  return new Response(null, {
    status: 303,
    headers: {
      Location: to,
      'Set-Cookie': cookie(name, key, seconds),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export async function identify(cookieHeader: string): Promise<Identity> {
  const key = digest(cookieHeader, session);
  const denied = new Problem(401, 'Sign in to continue.');
  const mode = loginMode();
  if (!key || mode === 'unavailable') throw denied;
  const [row] = await transaction((db) =>
    db('SELECT owner, payload FROM sessions WHERE digest = $1 AND expires > $2', [key, Date.now()]),
  );
  if (typeof row?.owner !== 'string' || typeof row.payload !== 'string') throw denied;
  try {
    const { user, access } = snapshot.parse(JSON.parse(row.payload));
    if (
      mode === 'synthetic'
        ? row.owner !== `synthetic:${user}` || !['alice', 'bob'].includes(user)
        : !/^github:[1-9]\d*$/.test(row.owner)
    )
      throw denied;
    return {
      owner: row.owner,
      sessionDigest: key,
      user,
      access,
      installUrl: mode === 'github' ? config().installUrl : null,
    };
  } catch {
    throw denied;
  }
}

export async function signOut(request: Request) {
  const header = request.headers.get('cookie') ?? '';
  await transaction((db) =>
    db('DELETE FROM sessions WHERE digest = $1 OR digest = $2', [
      digest(header, session),
      digest(header, pending),
    ]),
  );
  const response = Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.headers.append('Set-Cookie', cookie(session));
  response.headers.append('Set-Cookie', cookie(pending));
  return response;
}

export async function syntheticLogin(request: Request, user: string) {
  if (!synthetic() || !['alice', 'bob'].includes(user))
    throw new Problem(403, 'Sign-in unavailable.');
  return issue(request, `synthetic:${user}`, { user, access: [fixture] }, `${origin()}/console`);
}

// Limit decompressed bytes even for chunked responses. Never follow API redirects, links or
// pagination URLs; a moved repository requires an explicit new selection.
export async function bounded(response: Response, limit: number, service = 'GitHub') {
  if (!response.body || response.status !== 200) {
    await response.body?.cancel();
    if (
      response.status === 429 ||
      (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' ||
          response.headers.has('retry-after')))
    )
      throw new Problem(429, `${service} rate limit reached. Wait before trying again.`);
    if (response.status === 403 || response.status === 404 || response.status === 401)
      throw new Problem(
        403,
        `${service} denied access. Check permissions and refresh authorization.`,
      );
    throw new Problem(502, `${service} could not confirm access. Check the selection and retry.`);
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    limit -= part.value.byteLength;
    if (limit < 0) {
      await reader.cancel();
      throw new Problem(502, `${service} response exceeded the size limit.`);
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function get(path: string, signal: AbortSignal, token?: string): Promise<unknown> {
  const response = await fetch(`https://api.github.com${path}`, {
    method: 'GET',
    signal,
    redirect: 'error',
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Dawnproof',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  return JSON.parse(await bounded(response, 1_500_000));
}

const installation = z.object({
  id,
  app_id: id,
  repository_selection: z.literal('selected'),
  suspended_at: z.null(),
});
const publicRepo = z.object({
  id,
  full_name: repository,
  private: z.literal(false),
  visibility: z.literal('public'),
});
const candidate = publicRepo.extend({
  owner: z.object({ id }),
  default_branch: branch,
  permissions: z.object({ admin: z.boolean() }).optional(),
});

async function selection(token: string, appId: number, signal: AbortSignal) {
  const user = z.object({ id, login }).parse(await get('/user', signal, token));
  const list = z
    .object({ installations: z.array(z.unknown()).max(100) })
    .parse(await get('/user/installations?per_page=100', signal, token));
  const access: Access[] = [];
  let remaining = 10;
  for (const item of list.installations) {
    const parsed = installation.safeParse(item);
    if (!parsed.success || parsed.data.app_id !== appId) continue;
    if (!remaining-- || access.length >= 100) break;
    const installationId = parsed.data.id;
    const page = await get(
      `/user/installations/${installationId}/repositories?per_page=100`,
      signal,
      token,
    );
    const { repositories } = z.object({ repositories: z.array(z.unknown()).max(100) }).parse(page);
    for (const value of repositories) {
      const repo = candidate.safeParse(value);
      if (!repo.success || (repo.data.owner.id !== user.id && !repo.data.permissions?.admin))
        continue;
      access.push({
        repository: repo.data.full_name,
        repositoryId: repo.data.id,
        installation: installationId,
        branch: repo.data.default_branch,
      });
      if (access.length >= 100) break;
    }
  }
  return { owner: `github:${user.id}`, user: user.login, access };
}

export async function authorization() {
  const { client, callback } = config();
  const state = oauth.generateRandomState();
  const verifier = oauth.generateRandomCodeVerifier();
  const url = new URL(github.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: client.client_id,
    response_type: 'code',
    redirect_uri: callback,
    state,
    code_challenge_method: 'S256',
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
  }).toString();
  return { url, challenge: { state, verifier } };
}

export async function startGitHub(request: Request, refresh = false) {
  const { url, challenge } = await authorization();
  if (!refresh) return issue(request, 'oauth', challenge, url.href);
  // Setup parameters are not proof of installation. Start a fresh PKCE exchange
  // with the account and session that initiated this return, never a supplied ID.
  const identity = await identify(request.headers.get('cookie') ?? '');
  return issue(
    request,
    'oauth',
    {
      ...challenge,
      refresh: { owner: identity.owner, session: identity.sessionDigest },
    },
    url.href,
  );
}

const challenge = z.object({
  state: z.string().min(32),
  verifier: z.string().min(43),
  refresh: z
    .object({
      owner: z.string().regex(/^github:[1-9]\d*$/),
      session: z.string().length(64),
    })
    .optional(),
});

export async function exchange(params: URLSearchParams, expected: z.infer<typeof challenge>) {
  const { client, secret, callback, appId } = config();
  if (
    params.getAll('state').length !== 1 ||
    params.getAll('code').length !== 1 ||
    !params.get('code')
  ) {
    throw new Problem(403, 'Restart GitHub sign-in.');
  }
  const validated = oauth.validateAuthResponse(github, client, params, expected.state);
  const signal = AbortSignal.timeout(15_000);
  const response = await oauth.authorizationCodeGrantRequest(
    github,
    client,
    oauth.ClientSecretPost(secret),
    validated,
    callback,
    expected.verifier,
    {
      signal,
      [oauth.customFetch]: async (url, init) => {
        const result = await fetch(url, {
          ...init,
          redirect: 'error',
          cache: 'no-store',
        });
        return new Response(await bounded(result, 32_768), {
          headers: result.headers,
        });
      },
    },
  );
  const token = await oauth.processAuthorizationCodeResponse(github, client, response);
  if (token.token_type !== 'bearer' || token.scope)
    throw new Problem(403, 'Unexpected token grant.');
  return selection(token.access_token, appId, signal);
}

export async function finishGitHub(request: Request) {
  const key = digest(request.headers.get('cookie') ?? '', pending);
  if (!key || loginMode() !== 'github') throw new Problem(403, 'Start sign-in again.');
  const [row] = await transaction((db) =>
    db(
      "DELETE FROM sessions WHERE digest = $1 AND owner = 'oauth' AND expires > $2 RETURNING payload",
      [key, Date.now()],
    ),
  );
  if (typeof row?.payload !== 'string') throw new Problem(403, 'Start sign-in again.');
  const expected = challenge.parse(JSON.parse(row.payload));
  if (request.headers.get('host') !== new URL(origin()).host)
    throw new Problem(403, 'Invalid callback host.');
  const { owner, ...profile } = await exchange(new URL(request.url).searchParams, expected);
  if (
    expected.refresh &&
    (owner !== expected.refresh.owner ||
      digest(request.headers.get('cookie') ?? '', session) !== expected.refresh.session)
  )
    throw new Problem(403, 'The signed-in account changed.');
  const response = await issue(
    request,
    owner,
    profile,
    `${origin()}/console${expected.refresh ? '#/connections' : ''}`,
    expected.refresh?.session,
  );
  response.headers.append('Set-Cookie', cookie(pending));
  return response;
}

const sha = z.string().regex(/^[a-f0-9]{40}$/);
export async function discover(
  identity: Identity,
  repositoryId: number,
  ref: string,
): Promise<Discovery> {
  const grant = identity.access.find((a) => a.repositoryId === repositoryId);
  const denied = new Problem(
    403,
    'Refresh access or select an authorized public repository and branch.',
  );
  if (!grant || !access.safeParse(grant).success || !branch.safeParse(ref).success) throw denied;
  if (synthetic()) {
    if (grant.repository !== fixture.repository || ref !== fixture.branch) throw denied;
    return {
      revision: 'a'.repeat(40),
      branches: [fixture.branch],
      workflows: [{ id: 123, name: 'Synthetic CI' }],
      runs: [],
    };
  }
  if (loginMode() !== 'github' || !/^github:[1-9]\d*$/.test(identity.owner)) throw denied;
  const signal = AbortSignal.timeout(10000);
  const path = `/repos/${grant.repository}`;
  const repo = publicRepo.parse(await get(path, signal));
  if (repo.id !== repositoryId || repo.full_name !== grant.repository) throw denied;
  const head = z
    .object({ name: z.literal(ref), commit: z.object({ sha }) })
    .parse(await get(`${path}/branches/${encodeURIComponent(ref)}`, signal));
  const workflows = z
    .object({
      workflows: z.array(z.object({ id, name: z.string().max(256), state: z.string() })).max(50),
    })
    .parse(await get(`${path}/actions/workflows?per_page=50`, signal));
  const runs = z
    .object({
      workflow_runs: z
        .array(
          z.object({
            id,
            workflow_id: id,
            head_branch: z.literal(ref),
            head_sha: sha,
            status: z.string().regex(/^[a-z_]{1,40}$/),
            conclusion: z
              .string()
              .regex(/^[a-z_]{1,40}$/)
              .nullable(),
            repository: z.object({ id: z.literal(repositoryId) }),
          }),
        )
        .max(5),
    })
    .parse(await get(`${path}/actions/runs?branch=${encodeURIComponent(ref)}&per_page=5`, signal));
  // A single bounded page is a convenience, not an authorization grant.
  // Preserve the verified branch even when it falls outside the first page.
  const listed = z
    .array(z.object({ name: z.string() }))
    .max(50)
    .parse(await get(`${path}/branches?per_page=50`, signal));
  const branches = [...new Set([ref, ...listed.map((item) => item.name)])].filter(
    (name) => branch.safeParse(name).success && targetPolicy.shape.branch.safeParse(name).success,
  );
  return {
    revision: head.commit.sha,
    branches,
    workflows: workflows.workflows
      .filter((w) => w.state === 'active')
      .map(({ id, name }) => ({ id, name })),
    runs: runs.workflow_runs.map(({ id, workflow_id, head_sha, status, conclusion }) => ({
      id,
      workflow_id,
      head_sha,
      status,
      conclusion,
    })),
  };
}

export async function verifyTarget(identity: Identity, target: Target): Promise<void> {
  const denied = new Problem(
    403,
    'Select an authorized public repository, branch and active workflow.',
  );
  const allowed = identity.access.some(
    (item) =>
      item.repositoryId === target.repositoryId &&
      item.repository === target.repository &&
      access.safeParse(item).success,
  );
  if (
    !allowed ||
    !branch.safeParse(target.branch).success ||
    !id.safeParse(target.workflowId).success
  ) {
    throw denied;
  }
  if (synthetic()) {
    if (
      identity.owner !== `synthetic:${identity.user}` ||
      !['alice', 'bob'].includes(identity.user) ||
      target.repository !== fixture.repository ||
      target.repositoryId !== fixture.repositoryId ||
      target.branch !== fixture.branch ||
      target.workflowId !== 123 ||
      target.project !== 'acme_widgets' ||
      target.organization !== 'acme'
    )
      throw denied;
    return;
  }
  if (loginMode() !== 'github' || !/^github:[1-9]\d*$/.test(identity.owner)) throw denied;
  const path = `/repos/${target.repository}`;
  const signal = AbortSignal.timeout(10_000);
  const repo = publicRepo.safeParse(await get(path, signal));
  if (
    !repo.success ||
    repo.data.id !== target.repositoryId ||
    repo.data.full_name !== target.repository
  ) {
    throw denied;
  }
  const ref = await get(`${path}/branches/${encodeURIComponent(target.branch)}`, signal);
  if (!z.object({ name: z.literal(target.branch) }).safeParse(ref).success) throw denied;
  const workflow = await get(`${path}/actions/workflows/${target.workflowId}`, signal);
  if (
    !z.object({ id: z.literal(target.workflowId), state: z.literal('active') }).safeParse(workflow)
      .success
  ) {
    throw denied;
  }
}
