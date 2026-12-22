import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, GitBranch, Monitor } from 'lucide-react';
import type { Access, Discovery, Target } from '../../lib/control';
import { Empty, Facts } from '../ui';
import { Theme } from './Theme';
import { Budget, LimitsFields, Name, Status, limits, text, when, type View } from './shared';

function Lookup({
  access,
  branch,
  choose,
  selectBranch,
}: {
  access: Access;
  selectBranch: (ref: string) => void;
  branch: string;
  choose: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [result, set] = useState<Discovery>();
  async function lookup() {
    setBusy(true);
    fail('');
    set(undefined);
    try {
      const response = await fetch('/api/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        mode: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ action: 'discover', repositoryId: access.repositoryId, branch }),
      });
      const value = await response.json();
      if (!response.ok) return fail(value.error ?? 'Discovery unavailable.');
      set(value.discovery);
    } catch {
      fail('Could not check GitHub. Try again later.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <button type="button" disabled={busy || !branch} className="btn" onClick={lookup}>
        {busy ? 'Checking workflows…' : 'Find workflows & recent runs'}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="stack" role="status">
          <p>
            Observed head · <code className="hashText">{result.revision}</code>
          </p>
          <label>
            Available branches (first 50 checked)
            <select value={branch} onChange={(e) => selectBranch(e.target.value)}>
              {result.branches.map((ref) => (
                <option key={ref} value={ref}>
                  {ref}
                </option>
              ))}
            </select>
          </label>
          <p>Active workflows (first 50 checked) · select to fill the ID</p>
          {result.workflows.map((w) => (
            <button key={w.id} className="btn" type="button" onClick={() => choose(String(w.id))}>
              {w.name} · {w.id}
            </button>
          ))}
          {!result.workflows.length && <p>No active workflow found on this page.</p>}
          <p>Latest branch runs (up to five) · historical, not verification</p>
          {!result.runs.length && <p>No runs found.</p>}
          {result.runs.map((r) => (
            <a
              key={r.id}
              rel="noreferrer"
              target="_blank"
              href={`https://github.com/${access.repository}/actions/runs/${r.id}`}
            >
              Workflow {r.workflow_id} · {r.head_sha.slice(0, 12)} · {r.conclusion ?? r.status} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Connect({ data, review, current }: View & { current?: Target }) {
  const [branch, editBranch] = useState<string>();
  const [workflow, choose] = useState<string>();
  const [selected, select] = useState<number>();
  const available = data.access.filter(
    (a) => !data.repositories.some((r) => r.repositoryId === a.repositoryId),
  );
  const access = current
    ? data.access.find((a) => a.repositoryId === current.repositoryId)
    : (available.find((a) => a.repositoryId === selected) ?? available[0]);
  const title = current ? 'Save & test connection' : 'Connect repository';
  const sample = data.synthetic && access?.repository === 'acme/widgets';
  function selectBranch(ref: string) {
    editBranch(ref);
    choose('');
  }
  return (
    <div className={current ? 'stack' : 'box pad stack'}>
      {!current && (
        <div className="row">
          <h2 className="inline">
            <GitBranch size={18} /> Connect repository
          </h2>
          {data.installUrl && (
            <a href={data.installUrl} rel="noreferrer">
              Manage GitHub access <ArrowUpRight size={15} />
            </a>
          )}
        </div>
      )}
      {!current && data.installUrl && (
        <p className="sub">
          Grant access to selected public repositories you own or administer.{' '}
          <a href="/api/auth/installed">Refresh GitHub authorization →</a>
        </p>
      )}
      {!access ? (
        <Empty>
          {!current && data.access.length
            ? 'All available repositories are connected.'
            : 'Repository access unavailable. Check your GitHub App installation and sign in again.'}
        </Empty>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const target = {
              repository: access.repository,
              repositoryId: access.repositoryId,
              branch: text(form, 'branch'),
              workflowId: Number(form.get('workflowId')),
              organization: text(form, 'organization'),
              project: text(form, 'project'),
            };
            review(
              { action: 'connect', target },
              title,
              <p>
                Test and save {target.repository} on {target.branch} using GitHub workflow{' '}
                {target.workflowId}
                {target.project
                  ? ` and SonarQube project ${target.organization} / ${target.project}`
                  : ' without SonarQube'}
                ? This does not start a shift.
              </p>,
            );
          }}
        >
          {!current && (
            <label>
              GitHub repository
              <select
                value={access.repositoryId}
                onChange={(e) => {
                  select(Number(e.target.value));
                  editBranch(undefined);
                  choose(undefined);
                }}
              >
                {available.map((a) => (
                  <option key={a.repositoryId} value={a.repositoryId}>
                    {a.repository}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="controlFields" key={access.repositoryId}>
            <label>
              Branch
              <input
                name="branch"
                required
                value={branch ?? current?.branch ?? access.branch}
                onChange={(e) => selectBranch(e.target.value)}
              />
            </label>
            <label>
              Workflow ID
              <input
                name="workflowId"
                type="number"
                required
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                value={workflow ?? current?.workflowId ?? (sample ? 123 : '')}
                onChange={(e) => choose(e.target.value)}
              />
            </label>
            <label>
              SonarQube project key
              <input
                name="project"
                required={sample}
                defaultValue={current?.project ?? (sample ? 'acme_widgets' : '')}
              />
            </label>
            <label>
              SonarQube organization
              <input
                name="organization"
                required={sample}
                defaultValue={current?.organization ?? (sample ? 'acme' : '')}
              />
            </label>
          </div>
          <Lookup
            key={`${access.repositoryId}:${access.repository}:${branch ?? current?.branch ?? access.branch}`}
            access={access}
            branch={branch ?? current?.branch ?? access.branch}
            choose={choose}
            selectBranch={selectBranch}
          />
          <p className="sub">
            Default branch: {access.branch}. Use a numeric Actions workflow ID, not a run ID. Enter
            identifiers only, never tokens.{' '}
            {!sample &&
              'For optional SonarQube Cloud checks, enter both public project and organization or leave both blank.'}
          </p>
          <button type="submit" className="btn primary">
            {title}
          </button>
        </form>
      )}
    </div>
  );
}

export function Connections({ data, review }: View) {
  return (
    <>
      <div className="pair">
        <Connect data={data} review={review} />
        <form
          className="box pad stack"
          onSubmit={(e) => {
            e.preventDefault();
            const name = text(new FormData(e.currentTarget), 'name');
            review(
              { action: 'pair', name },
              'Pair runner',
              <p>
                Create a single-use code for {name}? Anyone with the code can register a runner in
                this workspace for the next five minutes.
              </p>,
            );
          }}
        >
          <h2 className="inline">
            <Monitor size={18} /> Pair runner
          </h2>
          <p>
            Your runner checks GitHub Actions and SonarQube. Keep it online for the full shift.
            Closing this tab does not stop it. Live provider connectivity is only confirmed by a
            completed collection. Repair is disabled.
          </p>
          {!data.pairingEnabled && (
            <p className="notice">
              Pairing is disabled until the operator enables runner registration.
            </p>
          )}
          <Name label="Runner name" />
          <p className="sub">
            Use the code on a trusted host.{' '}
            <Link href="/setup" prefetch={false}>
              Runner setup guide →
            </Link>
          </p>
          <button type="submit" disabled={!data.pairingEnabled} className="btn">
            Generate pairing code
          </button>
        </form>
      </div>
      <section className="stack">
        <h2>Connected repositories</h2>
        {!data.repositories.length && <Empty>No connected repositories.</Empty>}
        {data.repositories.map((target) => (
          <article className="box pad stack" key={target.repositoryId}>
            <div className="row">
              <div>
                <h3>
                  {target.repository} · {target.branch}
                </h3>
                <p className="sub">
                  Workflow {target.workflowId} · SonarQube{' '}
                  {target.project
                    ? `${target.organization} / ${target.project}`
                    : 'unavailable · not configured'}
                </p>
                <p className="sub">
                  Repository ID {target.repositoryId} ·{' '}
                  {data.access.some(
                    (a) =>
                      a.repositoryId === target.repositoryId && a.repository === target.repository,
                  )
                    ? 'Selected · read only (metadata, contents, Actions)'
                    : 'Access unavailable · sign in again'}
                </p>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  review(
                    { action: 'disconnect', repositoryId: target.repositoryId },
                    'Disconnect repository',
                    <p>
                      Remove {target.repository} from shift setup? This does not uninstall the
                      GitHub App.
                    </p>,
                  )
                }
              >
                Disconnect
              </button>
            </div>
            <details>
              <summary>Edit & test connection</summary>
              <Connect data={data} review={review} current={target} />
              {!data.synthetic && (
                <>
                  <p className="sub">
                    Runner target · verify these identifiers locally before pairing.
                  </p>
                  <code className="hashText">{JSON.stringify(target)}</code>
                </>
              )}
            </details>
          </article>
        ))}
      </section>
      <section className="stack">
        <h2>Runners</h2>
        {!data.runners.length && <Empty>No paired runners. Generate a code to get started.</Empty>}
        {data.runners.map((runner) => (
          <article key={runner.id} className="box pad">
            <div className="row">
              <h3 className="inline">
                {runner.name} <Status value={runner.status} />
              </h3>
              {data.pairingEnabled && runner.status !== 'revoked' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    review(
                      { action: 'rotate', runner: runner.id },
                      'Rotate credential',
                      <p>
                        Invalidate the current credential for {runner.name} immediately and pair it
                        again within five minutes. Finish or cancel its shifts first.
                      </p>,
                    )
                  }
                >
                  Rotate credential
                </button>
              )}
              {runner.status !== 'revoked' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    review(
                      { action: 'revoke', runner: runner.id },
                      'Revoke runner',
                      <p>
                        Revoke {runner.name} ({runner.id})? Work may be interrupted. A new pairing
                        will be required to reconnect.
                      </p>,
                    )
                  }
                >
                  Revoke runner
                </button>
              )}
            </div>
            <Facts
              rows={[
                ['Runner ID', runner.id],
                ['Version', runner.version],
                ['Last heartbeat', when(runner.lastSeen)],
                ['Access expires', when(runner.expires)],
                [
                  'Capabilities',
                  Object.entries(runner.capabilities)
                    .map(([key, enabled]) => `${key}: ${enabled ? 'yes' : 'no'}`)
                    .join(' · ') || 'Not reported',
                ],
              ]}
            />
          </article>
        ))}
      </section>
    </>
  );
}

export function Settings({ data, review }: View) {
  const [invalid, warn] = useState(false);
  return (
    <div className="pair">
      <form
        className="box pad stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const defaults = limits(form);
          warn(!defaults);
          if (!defaults) return;
          const name = text(form, 'name');
          review(
            { action: 'settings', name, defaults },
            'Save settings',
            <>
              <p>Save defaults for new shifts in {name}? Existing shifts won’t change.</p>
              <Budget value={defaults} />
            </>,
          );
        }}
      >
        <h2>Workspace defaults</h2>
        <Name label="Workspace name" value={data.name} />
        <LimitsFields defaults={data.defaults} />
        {invalid && (
          <p className="bad" role="alert">
            Enter a valid IANA time zone, such as Europe/Paris.
          </p>
        )}
        <button type="submit" className="btn primary">
          Save settings
        </button>
      </form>
      <section className="box pad stack">
        <h2>Account & appearance</h2>
        <Facts
          rows={[
            ['Signed in as', data.user],
            ['Workspace ID', data.workspace],
            ['Policy', 'Monitor only'],
          ]}
        />
        <div className="row">
          Theme <Theme />
        </div>
        <p className="sub">Your theme applies to the demo and private workspace on this browser.</p>
        <a href="#/connections">Manage repositories and runners →</a>
      </section>
    </div>
  );
}
