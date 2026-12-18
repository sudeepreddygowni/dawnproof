import { FileDown, Printer } from 'lucide-react';
import { branch, collected, duration, human, source, stamp } from '../lib/evidence';
import { download, risks, summary } from '../lib/handover';
import { Facts, Metrics, Queue, Tag, Empty } from './ui';
import type { ViewProps } from './overview';

export function MorningReport({ report: r, local, open }: ViewProps) {
  const a = r.activity;
  const [year, month, day] = r.run.started.slice(0, 10).split('-');
  return (
    <article className="paper stack">
      <div className="row">
        <span className="over">dawnproof / Engineering handover</span>
        <div className="inline noPrint">
          {(['md', 'json'] as const).map((f) => (
            <button className="btn" key={f} onClick={() => download(r, local, f)}>
              <FileDown size={16} />
              {f === 'md' ? 'Markdown' : 'JSON'}
            </button>
          ))}
          <button
            className="icon"
            title="Print or save PDF"
            aria-label="Print or save PDF"
            onClick={() => window.print()}
          >
            <Printer size={18} />
          </button>
        </div>
      </div>
      <header className="edition">
        <div>
          <Tag value={r.run.status} />
          <h1>Morning Report</h1>
        </div>
        <time>
          {day} / {month} / {year}
        </time>
      </header>
      <p className="mono muted">
        {source(r, local)} · {r.run.id} · {r.run.mode} · {r.schema}
        <br />
        {r.repository} / {branch(r)} · {stamp(collected(r))} · Snapshot, not live
      </p>
      <section className="abstract">
        <span className="over">Executive summary</span>
        <p>{summary(r)}</p>
      </section>
      <Metrics
        items={[
          ['Observed active', duration(r.timing.observedActiveMs)],
          ['API reservations', `${a.apiReservations} / ${r.config.limits.apiRequests}`],
          ['Heartbeats', r.timing.samples],
          ['Checkpoints', r.omega.checkpoints],
        ]}
      />
      <Queue report={r} open={open} />
      <section className="stack">
        <h2>Remaining risks & next steps</h2>
        {risks(r).map((s, i) => (
          <p className="notice" key={i}>
            {s}
          </p>
        ))}
      </section>
      <section className="stack">
        <h2>Verification by poll</h2>
        <p className="sub">
          CI and gate readings refer to the observed head, not local changes. An empty receipt is not a
          pass.
        </p>
        {!r.observations.length && <Empty>No receipt recorded.</Empty>}
        {r.observations.map((p, i) => (
          <div className="receipt" key={i}>
            <div className="row">
              <strong>
                {String(i + 1).padStart(2, '0')} / {stamp(p.started)}
              </strong>
              <span className="inline">
                CI <Tag value={p.ci?.status} /> Gate <Tag value={p.sonar?.gate} />
              </span>
            </div>
            <p className="mono muted">
              {p.head ?? 'Head unavailable'} · Verifier: {human(p.verification.state)}
              <br />
              GitHub {p.ci?.run ?? '—'} · SonarQube {p.sonar?.analysis ?? '—'}
            </p>
            {p.candidate && (
              <p>
                Local: {p.candidate.status} · {human(p.candidate.outcome)} · {p.candidate.digest}
              </p>
            )}
          </div>
        ))}
      </section>
      <section>
        <h2>Continuity & recovery</h2>
        <Facts
          rows={[
            ['Window', `${stamp(r.run.started)} → ${stamp(r.run.finished)}`],
            ['Planned', duration(r.timing.targetMs)],
            ['Longest segment', duration(r.timing.longestSegmentMs)],
            ['Interruptions', r.timing.samples ? r.timing.interruptions.length : 'Not sampled'],
            ['Missed / interrupted polls', `${a.missed} / ${a.interrupted}`],
            ['Resumes / recovered polls', `${r.omega.resumes} / ${r.omega.recovered}`],
            ['Duplicate work suppressed', a.duplicates],
            ['Termination', human(r.run.stoppedBy)],
          ]}
        />
        {r.timing.interruptions.map((x, i) => (
          <p key={i}>
            {stamp(x.at)} · {human(x.reason)}
          </p>
        ))}
      </section>
      <details className="references">
        <summary>Evidence references</summary>
        {[...r.omega.workflows, ...r.incidents.map((i) => i.reference)].map((v, i) => (
          <p className="mono" key={i}>
            {v ?? 'Unavailable'}
          </p>
        ))}
      </details>
    </article>
  );
}
