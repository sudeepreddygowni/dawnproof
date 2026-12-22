import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { POST as login } from "../app/api/auth/synthetic/route.ts";
import { GET as callback } from "../app/api/auth/callback/route.ts";
import { GET as start } from "../app/api/auth/start/route.ts";
import { POST as logout } from "../app/api/logout/route.ts";
import { transaction } from "../lib/database.ts";
import {
  authorization,
  discover,
  exchange,
  identify,
  loginMode,
  signInFailure,
  verifyTarget,
} from "../lib/identity.ts";

const local = "http://127.0.0.1:3123";
const hosted = "https://control.example.invalid";
const target = {
  repository: "acme/widgets",
  repositoryId: 42,
  branch: "main",
  workflowId: 123,
  project: "acme_widgets",
  organization: "acme",
};
const repo = {
  full_name: target.repository,
  id: 42,
  default_branch: "main",
  visibility: "public",
  private: false,
  owner: { id: 8 },
  permissions: { admin: true },
};

function environment(t: TestContext, mode: "local" | "mock") {
  // Only synthetic SQLite and in-memory HTTP fixtures. No inherited credentials or service URLs.
  const prior = process.env;
  t.after(() => {
    process.env = prior;
  });
  process.env = {
    NODE_ENV: "test",
    DAWNPROOF_SYNTHETIC: "1",
    DAWNPROOF_ORIGIN: local,
  };
  if (mode === "local") {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "identity-"));
    process.env.DAWNPROOF_TEST_DB = join(dir, "control.sqlite");
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    t.mock.method(globalThis, "fetch", () =>
      assert.fail("No external requests in local mode"),
    );
  } else {
    Object.assign(process.env, {
      NODE_ENV: "production",
      DAWNPROOF_ORIGIN: hosted,
      DATABASE_URL:
        "postgres://dawnproof_app:fixture@ep-test-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
      DAWNPROOF_GITHUB_CLIENT_ID: "fixture",
      DAWNPROOF_GITHUB_CLIENT_SECRET: "fixture-only",
      DAWNPROOF_GITHUB_APP_ID: "101",
      DAWNPROOF_GITHUB_APP_SLUG: "fixture",
    });
  }
}

function post(path: string, cookie = "", origin = local, body = "{}") {
  return new Request(`${local}${path}`, {
    method: "POST",
    headers: {
      host: new URL(local).host,
      origin,
      cookie,
      "content-type": "application/json",
    },
    body,
  });
}
const signIn = (name: string, cookie = "", origin = local) =>
  login(post(`/api/auth/synthetic?user=${name}`, cookie, origin));
const session = (response: Response) =>
  response.headers.get("set-cookie")!.split(";")[0];

test("opaque, short-lived sessions rotate across users, reject replay and expose no stored key", async (t) => {
  environment(t, "local");
  const response = await signIn("alice");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `${local}/console`);
  assert.match(
    response.headers.get("set-cookie")!,
    /^__Host-dawnproof=[\w-]{43}; Path=\/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax$/,
  );
  const cookie = session(response);
  const key = cookie.split("=")[1];
  const [row] = await transaction((db) => db("SELECT * FROM sessions"));
  assert.equal(row.digest, createHash("sha256").update(key).digest("hex"));
  assert.ok(!JSON.stringify(row).includes(key));
  const alice = await identify(`unrelated=1; ${cookie}`);
  assert.equal(alice.user, "alice");
  await verifyTarget(alice, target);
  for (const patch of [
    { repositoryId: 43 },
    { repository: "acme/other" },
    { branch: "other" },
    { workflowId: 124 },
    { project: "other" },
    { organization: "other" },
  ]) {
    await assert.rejects(verifyTarget(alice, { ...target, ...patch }), {
      status: 403,
    });
  }
  await assert.rejects(identify(`${cookie}; ${cookie}`), { status: 401 });
  const next = session(await signIn("bob", cookie));
  assert.notEqual((await identify(next)).owner, alice.owner);
  await assert.rejects(identify(cookie), { status: 401 });
  await transaction((db) => db("UPDATE sessions SET expires=$1", [Date.now()]));
  await assert.rejects(identify(next), { status: 401 });
});

test("a new login revokes prior access snapshots, retaining only stable account identity", async (t) => {
  environment(t, "local");
  const first = session(await signIn("alice"));
  const second = session(await signIn("alice"));
  await assert.rejects(identify(first), { status: 401 });
  assert.equal((await identify(second)).owner, "synthetic:alice");
  const rows = await transaction((db) =>
    db("SELECT owner,login FROM identities"),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].login, "alice");
});

test("reject wrong roles, direct endpoints and connection overrides before OAuth or database access", async (t) => {
  environment(t, "mock");
  const valid = process.env.DATABASE_URL!;
  assert.equal(loginMode(), "github");
  const cell = valid.replace(".us-east-1.", ".c-12.us-east-1.");
  process.env.DATABASE_URL = cell;
  assert.equal(loginMode(), "github");
  for (const url of [
    cell.replace("dawnproof_app", "neondb_owner"),
    cell.replace("-pooler", ""),
    cell.replace(".c-12.", ".c-12.c-3."),
    cell.replace(".c-12.", ".c-test."),
    cell.replace(".c-12.", ".other."),
    cell.replace(".tech/", ".tech.invalid/"),
    valid.replace("dawnproof_app", "neondb_owner"),
    valid.replace("-pooler", ""),
    valid.replace("neondb", "postgres"),
    valid.replace(".tech/", ".tech.invalid/"),
    valid.replace("fixture", "%ff"),
    valid.replace("require", "disable"),
    ...[
      "user=neondb_owner",
      "%75ser=owner",
      "host=elsewhere",
      "options=role",
      "sslmode=require",
    ].map((q) => `${valid}&${q}`),
    "postgres://db.invalid/test",
    "postgres://%",
    "postgres://dawnproof_app:fixture@127.0.0.1/postgres",
  ]) {
    process.env.DATABASE_URL = url;
    assert.equal(loginMode(), "unavailable");
    await assert.rejects(
      transaction(async () => assert.fail()),
      /^Error: Hosted storage unavailable$/,
    );
    assert.equal(
      (await start(new Request(hosted + "/api/auth/start"))).status,
      503,
    );
  }
});

test("auth start diagnostics never reflect credentials, SQL or request details", async (t) => {
  environment(t, "mock");
  const privateText = "fixture-sensitive-detail";
  for (const [code, category] of [
    ["28000", "storage_authentication"],
    ["28P01", "storage_authentication"],
    ["42501", "storage_privileges"],
    ["42P01", "storage_schema"],
    ["ENOTFOUND", "storage_connectivity"],
    [privateText, "challenge_unavailable"],
  ]) {
    assert.equal(
      signInFailure(Object.assign(new Error(privateText), { code })),
      category,
    );
  }
  assert.equal(
    signInFailure(new Error("Unsupported control schema or runtime role")),
    "storage_policy",
  );
  const logs: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => logs.push(args));
  process.env.VERCEL = "1";
  delete process.env.DAWNPROOF_GITHUB_CLIENT_ID;
  const request = new Request(`${hosted}/api/auth/start?code=${privateText}`);
  const first = await start(request);
  process.env.DATABASE_URL = privateText;
  const second = await start(request);
  assert.deepEqual(logs, [
    ["auth.start.failed", "github_or_origin_configuration"],
    ["auth.start.failed", "storage_configuration"],
  ]);
  assert.equal(first.status, 503);
  assert.equal(second.status, 503);
  assert.equal(second.headers.get("cache-control"), "no-store");
  const text = await first.text();
  assert.equal(await second.text(), text);
  assert.ok(
    !text.includes(privateText) && !text.includes("storage_configuration"),
  );
});

test("each missing production setting independently disables auth, with no fallback or callback reflection", async (t) => {
  environment(t, "mock");
  for (const setting of [
    "DATABASE_URL",
    "DAWNPROOF_ORIGIN",
    "DAWNPROOF_GITHUB_CLIENT_ID",
    "DAWNPROOF_GITHUB_CLIENT_SECRET",
    "DAWNPROOF_GITHUB_APP_ID",
    "DAWNPROOF_GITHUB_APP_SLUG",
  ]) {
    const before = process.env[setting];
    delete process.env[setting];
    assert.equal(loginMode(), "unavailable");
    assert.equal(
      (await start(new Request(hosted + "/api/auth/start"))).status,
      503,
    );
    const result = await callback(
      new Request(
        hosted + "/api/auth/callback?code=example&next=https://other.invalid",
      ),
    );
    assert.equal(result.headers.get("location"), "/login?error=auth");
    process.env[setting] = before;
  }
});

test("same-origin login and logout only; no production or hosted synthetic bypass", async (t) => {
  environment(t, "local");
  assert.equal((await signIn("alice", "", hosted)).status, 403);
  assert.equal((await signIn("admin")).status, 403);
  assert.equal(
    (await start(new Request(`${local}/api/auth/start`))).status,
    503,
  );
  const cookie = session(await signIn("alice"));
  assert.equal((await logout(post("/api/logout", cookie, hosted))).status, 403);
  assert.equal(
    (await logout(post("/api/logout", cookie, local, '{"who":"bob"}'))).status,
    400,
  );
  assert.equal((await identify(cookie)).user, "alice");
  const result = await logout(post("/api/logout", cookie));
  assert.deepEqual(await result.json(), { ok: true });
  assert.ok(
    result.headers
      .getSetCookie()
      .every((header) => header.includes("Max-Age=0")),
  );
  await assert.rejects(identify(cookie), { status: 401 });
  for (const patch of [{ VERCEL: "1" }, { NODE_ENV: "production" }]) {
    Object.assign(process.env, { VERCEL: "", NODE_ENV: "test" }, patch);
    assert.equal(loginMode(), "unavailable");
    assert.notEqual((await signIn("alice")).status, 303);
    await assert.rejects(identify(cookie), { status: 401 });
  }
  const failed = await callback(
    new Request(`${hosted}/api/auth/callback?code=do-not-reflect`),
  );
  assert.equal(failed.headers.get("location"), "/login?error=auth");
  assert.equal(failed.headers.get("referrer-policy"), "no-referrer");
});

test("mock GitHub App code exchange binds state, verifier and callback; only selected public admin/owner access survives", async (t) => {
  environment(t, "mock");
  assert.equal(loginMode(), "github");
  const attempt = await login(
    new Request(`${hosted}/api/auth/synthetic?user=alice`, {
      method: "POST",
      headers: { host: new URL(hosted).host, origin: hosted },
    }),
  );
  assert.equal(attempt.status, 403);
  const { url, challenge: expected } = await authorization();
  assert.equal(
    url.origin + url.pathname,
    "https://github.com/login/oauth/authorize",
  );
  assert.equal(url.searchParams.get("state"), expected.state);
  assert.equal(
    url.searchParams.get("redirect_uri"),
    `${hosted}/api/auth/callback`,
  );
  assert.equal(url.searchParams.has("scope"), false);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(
    url.searchParams.get("code_challenge"),
    createHash("sha256").update(expected.verifier).digest("base64url"),
  );
  assert.ok(
    !url.href.includes(expected.verifier) && !url.href.includes("fixture-only"),
  );
  const params = new URLSearchParams({
    state: expected.state,
    code: "fixture-code",
  });
  const calls: string[] = [];
  const install = {
    id: 23,
    app_id: 101,
    suspended_at: null,
    repository_selection: "selected",
  };
  let scope = "";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal);
    if (url === "https://github.com/login/oauth/access_token") {
      assert.equal(init.method, "POST");
      assert.ok(init.body instanceof URLSearchParams);
      assert.equal(init.body.get("code_verifier"), expected.verifier);
      assert.equal(
        init.body.get("redirect_uri"),
        `${hosted}/api/auth/callback`,
      );
      assert.equal(init.body.get("code"), "fixture-code");
      assert.equal(init.body.has("scope"), false);
      return Response.json({
        access_token: "fixture-token",
        token_type: "bearer",
        scope,
      });
    }
    assert.equal(init.method, "GET");
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer fixture-token",
    );
    switch (url) {
      case "https://api.github.com/user":
        return Response.json({ id: 7, login: "alice" });
      case "https://api.github.com/user/installations?per_page=100":
        return Response.json({
          installations: [
            { ...install, app_id: 8 },
            { ...install, suspended_at: "now" },
            { ...install, repository_selection: "all" },
            { ...install, id: "../other" },
            install,
          ],
        });
      case "https://api.github.com/user/installations/23/repositories?per_page=100":
        return Response.json({
          repositories: [
            repo,
            { ...repo, private: true },
            { ...repo, visibility: "internal" },
            { ...repo, permissions: { admin: false } },
            { ...repo, full_name: "acme/.." },
            {
              ...repo,
              id: 43,
              full_name: "alice/owned",
              owner: { id: 7 },
              permissions: undefined,
            },
          ],
        });
      default:
        assert.fail("Unexpected request");
    }
  });
  await assert.rejects(exchange(params, { ...expected, state: "wrong-state" }));
  for (const key of ["code", "state"]) {
    const ambiguous = new URLSearchParams(params);
    ambiguous.append(key, "second");
    await assert.rejects(exchange(ambiguous, expected), { status: 403 });
    ambiguous.delete(key);
    await assert.rejects(exchange(ambiguous, expected), { status: 403 });
  }
  assert.equal(calls.length, 0);
  const profile = await exchange(params, expected);
  assert.equal(calls.length, 4);
  assert.deepEqual(profile, {
    owner: "github:7",
    user: "alice",
    access: [
      {
        repository: "acme/widgets",
        repositoryId: 42,
        installation: 23,
        branch: "main",
      },
      {
        repository: "alice/owned",
        repositoryId: 43,
        installation: 23,
        branch: "main",
      },
    ],
  });
  scope = "repo";
  await assert.rejects(exchange(params, expected), { status: 403 });
  assert.equal(calls.length, 5);
});

test("authorized discovery bounds history, strips untrusted metadata and stops on rate limits", async (t) => {
  environment(t, "mock");
  const identity = {
    owner: "github:7",
    user: "alice",
    installUrl: null,
    access: [{ ...target, installation: 23 }],
  };
  const revision = "a".repeat(40);
  const run = {
    id: 91,
    workflow_id: 123,
    head_sha: revision,
    conclusion: "failure",
    status: "completed",
  };
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      assert.equal(new Headers(init.headers).has("authorization"), false);
      assert.equal(init.redirect, "error");
      calls.push(input);
      switch (calls.length) {
        case 1:
          return Response.json(repo);
        case 2:
          return Response.json({ name: "main", commit: { sha: revision } });
        case 3:
          return Response.json({
            workflows: [
              { id: 123, name: "CI", state: "active", path: "ignore" },
              { id: 99, name: "old", state: "disabled_manually" },
            ],
          });
        case 4:
          return Response.json({
            workflow_runs: [
              {
                ...run,
                head_branch: "main",
                repository: { id: 42 },
                head_commit: { message: "ignore" },
              },
            ],
          });
        case 5:
          return Response.json([
            { name: "main" },
            { name: "feature/safe", ignored: "private" },
            { name: "../invalid" },
            { name: "secret-token" },
            { name: "feature/safe" },
          ]);
        case 6:
          return new Response("private error", {
            status: 403,
            headers: { "retry-after": "60" },
          });
        default:
          return new Response("private error", { status: 429 });
      }
    },
  );
  await assert.rejects(discover(identity, 43, "main"), { status: 403 });
  await assert.rejects(discover(identity, 42, "../other"), { status: 403 });
  assert.deepEqual(await discover(identity, 42, "main"), {
    revision,
    branches: ["main", "feature/safe"],
    workflows: [{ id: 123, name: "CI" }],
    runs: [run],
  });
  assert.match(calls[2], /workflows\?per_page=50$/);
  assert.match(calls[3], /runs\?branch=main&per_page=5$/);
  for (let i = 0; i < 2; i++)
    await assert.rejects(discover(identity, 42, "main"), {
      status: 429,
      message: /^GitHub rate limit/,
    });
  assert.match(calls[4], /branches\?per_page=50$/);
  assert.equal(calls.length, 7);
});

test("mock connect rechecks exact public repo, encoded branch and active workflow with no token", async (t) => {
  environment(t, "mock");
  const identity = {
    owner: "github:7",
    user: "alice",
    installUrl: null,
    access: [
      {
        repository: target.repository,
        repositoryId: 42,
        installation: 23,
        branch: "main",
      },
    ],
  };
  const selection = { ...target, branch: "test/one" };
  let requests = 0;
  let current = repo;
  let branch = selection.branch;
  let workflow = { id: 123, state: "active" };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests++;
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).has("authorization"), false);
    switch (url) {
      case "https://api.github.com/repos/acme/widgets":
        return Response.json(current);
      case "https://api.github.com/repos/acme/widgets/branches/test%2Fone":
        return Response.json({ name: branch });
      case "https://api.github.com/repos/acme/widgets/actions/workflows/123":
        return Response.json(workflow);
      default:
        assert.fail("Unexpected endpoint");
    }
  });
  await assert.rejects(
    verifyTarget(identity, { ...selection, repositoryId: 43 }),
    { status: 403 },
  );
  await assert.rejects(
    verifyTarget(identity, { ...selection, branch: "../other" }),
    {
      status: 403,
    },
  );
  for (const invalid of [
    "a..b",
    "a//b",
    "a/.private",
    "a/../b",
    "a/b.",
    "a/",
    "a.lock/b",
    "a/b.lock",
    "a%2Fb",
    "a\\b",
    "a?ref=main",
    "a#other",
    "main\n",
    "a\u0000b",
    "a".repeat(256),
  ]) {
    await assert.rejects(
      verifyTarget(identity, { ...selection, branch: invalid }),
      {
        status: 403,
      },
    );
  }
  assert.equal(requests, 0);
  await verifyTarget(identity, selection);
  assert.equal(requests, 3);
  for (const patch of [
    { private: true },
    { id: 41 },
    { full_name: "acme/other" },
  ]) {
    current = { ...repo, ...patch };
    await assert.rejects(verifyTarget(identity, selection), { status: 403 });
  }
  current = repo;
  branch = "other";
  await assert.rejects(verifyTarget(identity, selection), { status: 403 });
  branch = selection.branch;
  workflow = { id: 123, state: "disabled_manually" };
  await assert.rejects(verifyTarget(identity, selection), { status: 403 });
  workflow = { id: 124, state: "active" };
  await assert.rejects(verifyTarget(identity, selection), { status: 403 });
});
