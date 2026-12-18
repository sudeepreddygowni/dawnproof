import { useState } from 'react';
import {
  branch,
  duration,
  human,
  latest,
  stamp,
  type Report,
  type Poll,
  type Finding,
} from '../lib/evidence';
import { Dialog, Empty, Events, Facts, Hash, Metrics, Tag } from './ui';
import type { ViewProps } from './overview';

export function Detail({
  item: i,
  report: r,
  close,
}: {
  item: Finding;
  report: Report;
  close: () => void;
}) {
  return (
    <Dialog title="Incident evidence" close={close} drawer>
      <h2>{i.title}</h2>
      <Tag value={i.final} />
      <div className="notice">
        P{i.priority} · {i.action}
      </div>
      <Facts
        rows={[
          ['Repository', r.repository],
          ['Branch', branch(r)],
          ['Source', i.source],
          ['Discovery', stamp(i.discovered)],
          ['Original revision', <Hash key="original" value={i.originalRevision} />],
          ['Last seen', <Hash key="last" value={i.lastSeenRevision} />],
          ['Location', i.location],
          ['Classification', human(i.impact)],
          ['Severity', i.severity],
          ['Diagnosis', i.diagnosis ?? 'Not performed'],
          ['Eligibility', human(i.decision)],
          ['Repeat sightings', i.repeated],
          ['Origin', i.prior ? 'Carried forward' : 'New this shift'],
          ['Latest scan', i.noLongerObserved ? 'Not observed · confirm disposition' : 'See receipt'],
          ['Epoch', i.epoch],
          ['Reference', i.reference],
          ['Incident ID', <Hash key="incident" label="incident" value={i.id} />],
        ]}
      />
    </Dialog>
  );
}
export function Incidents({ report: r, open }: ViewProps) {
  const [query, search] = useState(''),
    [source, filter] = useState('all'),
    [sort, order] = useState('priority');
  const items = r.incidents
    .filter(
      (i) =>
        (source === 'all' || source === i.source || source === i.final) &&
        [i.id, i.title, i.impact, i.severity, i.location, i.originalRevision, i.final]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'priority'
        ? a.priority - b.priority
        : (b.discovered ?? '').localeCompare(a.discovered ?? ''),
    );
  return (
    <>
      <h1>Incidents</h1>
      <Metrics
        items={[
          ['Discovered', r.activity.discovered],
          ['Carried unresolved', r.activity.carriedUnresolved],
          ['Suppressed duplicates', r.activity.duplicates],
          ['Resolved', r.activity.resolved],
        ]}
      />
      <div className="filters">
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          aria-label="Search incidents"
          placeholder="Rule, path or revision…"
        />
        <select
          aria-label="Filter source or state"
          value={source}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="all">All sources & states</option>
          {[...new Set(r.incidents.flatMap((i) => [i.source, i.final]))].map((x) => (
            <option value={x} key={x}>
              {human(x)}
            </option>
          ))}
        </select>
        <select aria-label="Sort incidents" value={sort} onChange={(e) => order(e.target.value)}>
          <option value="priority">Priority first</option>
          <option value="time">Newest first</option>
        </select>
      </div>
      {items.length ? (
        <div className="tableWrap" role="region" aria-label="Incident list" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {['Incident', 'Severity', 'Source', 'Revision', 'Discovered', 'State'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <button onClick={() => open(i)}>
                      P{i.priority} / {i.title} ↗
                    </button>
                    <small>{i.location ?? i.decision}</small>
                  </td>
                  <td>{i.severity ?? 'Unavailable'}</td>
                  <td>{i.source}</td>
                  <td>
                    <Hash value={i.originalRevision} />
                  </td>
                  <td>
                    <time>{stamp(i.discovered)}</time>
                  </td>
                  <td>
                    <Tag value={i.final} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{r.incidents.length ? 'No matching incidents.' : 'No incidents in this report.'}</Empty>
      )}
      <p className="sub">
        {r.repository} / {branch(r)} · Not seeing an issue in a later scan does not prove resolution.
      </p>
    </>
  );
}
export function Agents({ report: r }: ViewProps) {
  const a = r.activity;
  const roles = [
    [
      'Watchtower',
      `${a.completed} polls completed · ${a.failed} failed collections · ${a.apiReservations} API reservations`,
    ],
    [
      'Diagnostician',
      `${a.diagnoses} diagnoses · ${r.config.used.modelRequests} model requests across the shift`,
    ],
    [
      'Repair Engineer',
      `${a.attempts} ${r.run.mode === 'fixture' ? 'simulated ' : ''}attempts · Tirion: ${human(r.tirion.outcome)}. ${r.tirion.blocker}`,
    ],
    ['Verifier', `${a.generated} candidates generated · ${a.verified} verified remotely`],
    ['Reporter', `${r.schema} · ${human(r.run.status)}`],
  ];
  return (
    <>
      <h1>Agents</h1>
      <p className="muted">Logical roles in the Omega workflow, not five model invocations.</p>
      <ol className="roles box">
        {roles.map(([role, details], i) => (
          <li key={role}>
            <code className="accent">0{i + 1}</code>
            <h2>{role}</h2>
            <p>{details}</p>
          </li>
        ))}
      </ol>
      <Metrics
        items={[
          ['Workflows', r.omega.workflows.length],
          ['Checkpoints', r.omega.checkpoints],
          ['Resumes', r.omega.resumes],
          ['Recovered polls', r.omega.recovered],
        ]}
      />
      <section className="box pad stack">
        <h2>Native Omega runs</h2>
        {!r.omega.workflows.length && <Empty>No workflow identifiers.</Empty>}
        {r.omega.workflows.map((id) => (
          <Hash key={id} value={id} label="workflow" />
        ))}
        <p className="sub">
          Checkpoint identifiers and timestamps appear in the execution timeline. Private sessions and
          tool arguments are not exported.
        </p>
      </section>
      <Events report={r} />
    </>
  );
}
export function Remote({ poll: p }: { poll?: Poll }) {
  const s = p?.sonar,
    ci = p?.ci;
  return (
    <div className="pair">
      <section className="box pad stack">
        <div className="row">
          <h2>GitHub Actions</h2>
          <Tag value={ci?.status} />
        </div>
        <Facts
          rows={[
            ['Run', ci?.run],
            ['Attempt', ci?.attempt],
            ['Workflow', ci?.workflow],
            ['SHA', <Hash key="ci" value={ci?.sha} />],
            ['Collected', stamp(ci?.collected)],
            ['Reason', human(ci?.reason)],
          ]}
        />
      </section>
      <section className="box pad stack">
        <div className="row">
          <h2>SonarQube</h2>
          <Tag value={s?.gate} />
        </div>
        <Facts
          rows={[
            ['Project', s?.project],
            ['Branch', s?.branch],
            ['Analysis', <Hash key="analysis" value={s?.analysis} label="analysis" />],
            ['Revision', <Hash key="sonar" value={s?.revision} />],
            ['Analyzed', stamp(s?.analyzed)],
            ['Collected', stamp(s?.collected)],
            ['Status', human(s?.status)],
            ['Reason', human(s?.reason)],
            ['Open issues', s?.openIssues],
            ['Lines of code', s?.metrics.ncloc],
            ['Bugs', s?.metrics.bugs],
            ['Vulnerabilities', s?.metrics.vulnerabilities],
            ['Security hotspots', s?.metrics.security_hotspots],
            ['Code smells', s?.metrics.code_smells],
            [
              'Duplication',
              s?.metrics.duplicated_lines_density == null
                ? 'Unavailable'
                : `${s.metrics.duplicated_lines_density}%`,
            ],
            ['Coverage', s?.metrics.coverage == null ? 'Unavailable' : `${s.metrics.coverage}%`],
          ]}
        />
      </section>
    </div>
  );
}
const check = (b?: boolean) => (b == null ? 'Unavailable' : b ? 'Passed' : 'Failed');
export function Verification({ report: r }: ViewProps) {
  const [index, pick] = useState(r.observations.length - 1);
  const p = r.observations[index] ?? latest(r),
    c = p?.candidate;
  return (
    <>
      <div className="row">
        <h1>Verification</h1>
        {p && (
          <select
            aria-label="Verification receipt"
            value={index}
            onChange={(e) => pick(Number(e.target.value))}
          >
            {r.observations.map((o, i) => (
              <option key={i} value={i}>
                Poll {i + 1} · {o.started.slice(11, 19)} UTC
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="notice">
        <p>
          Verifier: {human(p?.verification.state)}.{' '}
          {c?.simulated ? 'Simulated local candidate only. ' : ''}
          {p?.verification.state !== 'verified'
            ? 'Missing proof: an independently checked, published candidate with fresh matching CI and SonarQube passes.'
            : 'Recorded verification is not a fresh check.'}
        </p>
        {p?.verification.phases.map(human).join(' → ')}
      </div>
      <section className="box pad stack">
        <h2>Local candidate</h2>
        <Facts
          rows={[
            ['Observed head', <Hash key="head" value={p?.head} />],
            [
              'Original failing revision',
              <Hash
                key="src"
                value={
                  c?.sourceRevision ??
                  r.incidents.find((i) => i.originalRevision === p?.head)?.originalRevision
                }
              />,
            ],
            ['Candidate digest', c?.digest],
            ['Published SHA', <Hash key="sha" value={c?.candidateRevision} />],
            ['Strict compilation', check(c?.compiled)],
            ['Unchanged original test', check(c?.originalPassed)],
            ['Regression suite', 'Not included in this receipt'],
            ['Protected paths intact', check(c?.protectedPathsIntact)],
            ['Patch scope', c ? 'Separate scope result not exported' : 'No candidate'],
            ['Worker outcome', human(c?.outcome)],
            ['Worker duration', duration(c?.durationMs)],
            ['Evaluated', stamp(p?.verification.evaluated)],
          ]}
        />
      </section>
      <h2>Hosted evidence · selected poll</h2>
      <Remote poll={p} />
      <p className="sub">
        Hosted checks describe their recorded revisions only. They cannot verify uncommitted work. Select
        a different poll to inspect earlier evidence.
      </p>
    </>
  );
}
