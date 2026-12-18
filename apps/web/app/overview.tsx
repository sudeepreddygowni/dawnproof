import { useState } from 'react';
import { ArrowUpRight, GitBranch, Clock3, FileText } from 'lucide-react';
import {
  branch,
  collected,
  duration,
  human,
  latest,
  source,
  stamp,
  type Finding,
  type Report,
} from '../lib/evidence';
import { Events, Metrics, Queue, Tag, Empty, Hash } from './ui';

export type ViewProps = { report: Report; open: (i: Finding) => void; local: boolean };
export function Pulse({ report: r }: { report: Report }) {
  const { observations, heartbeats } = r;
  const [picked, pick] = useState(observations.length - 1);
  const poll = observations[picked];
  const start = Date.parse(r.run.started);
  const span = Math.max(1, Date.parse(r.run.finished ?? collected(r)) - start);
  const x = (s: string) => Math.max(0, Math.min(100, ((Date.parse(s) - start) / span) * 100));
  if (!poll) return <Empty>No observations recorded.</Empty>;
  return (
    <div className="pulse">
      <div className="row">
        <strong className="inline">
          <Clock3 size={17} /> Shift activity
        </strong>
        <span className="sub">
          {heartbeats.length} heartbeats · {r.activity.failed} failed{' '}
          {r.activity.failed === 1 ? 'collection' : 'collections'}
        </span>
      </div>
      <div className="track" role="img" aria-label="Elapsed time, heartbeat ticks and polls">
        {heartbeats.map((b, i) => (
          <i
            key={i}
            title={stamp(b.at)}
            className={b.interruption ? 'interrupted' : ''}
            style={{ left: x(b.at) + '%' }}
          />
        ))}
        {observations.map((p, i) => (
          <span
            key={i}
            className={'marker ' + (picked === i ? 'chosen ' : '') + (!p.head ? 'missing' : '')}
            style={{ left: x(p.started) + '%' }}
          />
        ))}
      </div>
      <div className="row muted">
        <time>{r.run.started.slice(11, 19)}</time>
        <time>UTC</time>
        <time>{(r.run.finished ?? collected(r)).slice(11, 19)}</time>
      </div>
      <div className="polls" role="group" aria-label="Inspect a polling slot">
        {observations.map((p, i) => (
          <button key={i} aria-pressed={picked === i} onClick={() => pick(i)}>
            <span>Poll {String(i + 1).padStart(2, '0')}</span>
            <span className="mono">{p.started.slice(11, 16)}</span>
          </button>
        ))}
      </div>
      <div className="row sub" aria-live="polite">
        <span>
          Poll {picked + 1} ·{' '}
          {poll.completed
            ? duration(Date.parse(poll.completed) - Date.parse(poll.started))
            : 'Incomplete'}{' '}
          · {poll.head ? <Hash value={poll.head} /> : 'Head unavailable'}
        </span>
        <span>
          CI: {human(poll.ci?.status)} · SonarQube: {human(poll.sonar?.status)}
        </span>
      </div>
    </div>
  );
}
export function Overview({ report: r, open }: ViewProps) {
  const p = latest(r),
    a = r.activity;
  const last = r.observations.findLast((row) => row.ci && row.sonar);
  return (
    <>
      <div className="row">
        <div>
          <p className="over">
            {r.run.started.slice(0, 10)} / {r.run.mode}
          </p>
          <h1>Shift overview</h1>
        </div>
        <a className="btn primary" href="#/report">
          <FileText size={18} />
          Morning Report <ArrowUpRight size={17} />
        </a>
      </div>
      <section className="box">
        <div className="boxHead">
          <div className="inline">
            <GitBranch size={18} />
            <h2>{r.repository}</h2>
            <code className="muted">{branch(r)}</code>
          </div>
          <Tag value={r.run.status} />
        </div>
        <Metrics
          items={[
            [
              r.timing.samples ? 'Observed active' : 'Wall time',
              duration(r.timing.observedActiveMs ?? r.run.elapsedMs),
            ],
            ['New incidents', a.discovered],
            ['Repair attempts', a.attempts],
            ['Verified candidates', a.verified],
            ['Human decisions', a.decisions],
          ]}
        />
        <Pulse report={r} />
      </section>
      <div className="pair">
        <div className="stack">
          <section className="box pad stack">
            <div className="row">
              <h2>Latest collection</h2>
              <a href="#/verification">Inspect →</a>
            </div>
            <div className="row">
              GitHub Actions
              <Tag value={p?.ci?.status} />
            </div>
            <div className="row">
              SonarQube
              <Tag value={p?.sonar?.status} />
            </div>
            {last && last !== p && (
              <p className="sub">
                Earlier pair at {stamp(last.completed)}: CI {last.ci?.status}, gate {last.sonar?.gate}.
                Not a result for the final poll.
              </p>
            )}
            <p className="sub">
              Next operation: {r.config.nextEligible ? stamp(r.config.nextEligible) : 'None scheduled'}
            </p>
          </section>
          <Queue report={r} open={open} />
        </div>
        <div className="stack">
          <section className="box pad stack">
            <div className="row">
              <h2>Agent activity</h2>
              <a href="#/agents">Inspect →</a>
            </div>
            <p>
              Omega recorded {r.omega.workflows.length} workflows and {r.omega.checkpoints} checkpoints.
              Tirion was not launched.
            </p>
          </section>
          <Events report={r} recent />
        </div>
      </div>
    </>
  );
}
export function Shifts({
  reports,
  select,
  current,
  local,
}: {
  reports: Report[];
  select: (i: number) => void;
  current: Report;
  local: Report | null;
}) {
  const [query, search] = useState('');
  const matches = reports.filter((r) =>
    [r.run.id, r.run.mode, r.run.started, source(r, r === local)]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <div className="row">
        <h1>Night shifts</h1>
        <input
          aria-label="Search shifts"
          type="search"
          placeholder="Search shifts…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {matches.length ? (
        <div className="tableWrap" tabIndex={0} role="region" aria-label="Shift history">
          <table>
            <thead>
              <tr>
                {[
                  'Run / mode',
                  'Start → end (UTC)',
                  'Planned / active',
                  'Done / missed / failed',
                  'Recoveries',
                  'API used',
                  'Outcome',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matches.map((r) => (
                <tr key={reports.indexOf(r)} className={r === current ? 'selected' : ''}>
                  <td>
                    <button aria-pressed={r === current} onClick={() => select(reports.indexOf(r))}>
                      {r.run.id}
                    </button>
                    <small>
                      {source(r, r === local)} · {r.run.mode}
                    </small>
                  </td>
                  <td>
                    <time>
                      {stamp(r.run.started)}
                      <br />
                      {stamp(r.run.finished)}
                    </time>
                  </td>
                  <td>
                    {duration(r.timing.targetMs)}
                    <small>{duration(r.timing.observedActiveMs)}</small>
                  </td>
                  <td>
                    {r.activity.completed} / {r.activity.missed} / {r.activity.failed}
                  </td>
                  <td>{r.omega.recovered}</td>
                  <td>
                    {r.config.used.apiRequests} / {r.config.limits.apiRequests}
                  </td>
                  <td>
                    <Tag value={r.run.status} />
                    <small>{human(r.run.stoppedBy)}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No shifts match this search.</Empty>
      )}
      <h2>{current.run.id}</h2>
      <div className="box">
        <Pulse key={reports.indexOf(current)} report={current} />
      </div>
      <Events key={reports.indexOf(current)} report={current} />
    </>
  );
}
