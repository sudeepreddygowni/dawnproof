import { useState } from 'react';
import { Download } from 'lucide-react';
import { duration, human } from '../../lib/evidence';
import type { Observation, Shift, Snapshot, Summary } from '../../lib/control';
import { Empty, Facts, Hash, Metrics, Tag } from '../ui';
import { Status, when, type View } from './shared';

export function Incidents({ data, review }: View) {
  const [search, filter] = useState('');
  const [scope, choose] = useState('all');
  const facets = ['repository', 'source', 'severity', 'final'] as const;
  const [filters, setFilters] = useState<Record<string, string>>({});
  const preview = scope === 'preview';
  const items = preview ? data.reviewPreview : data.incidents;
  function options(key: (typeof facets)[number]) {
    const values = new Set(items.map((item) => item[key] ?? 'Unspecified'));
    // A refresh can remove the last matching item; keep the active filter visible.
    if (filters[key]) values.add(filters[key]);
    return [...values];
  }
  const matches = items.filter((item) => {
    if (!facets.every((key) => !filters[key] || filters[key] === (item[key] ?? 'Unspecified')))
      return false;
    const text = [
      item.id,
      item.repository,
      item.branch,
      item.action,
      item.severity,
      item.title,
      item.source,
      item.reference,
      item.originalRevision,
      item.final,
      item.shift,
    ].join(' ');
    return (
      text.toLowerCase().includes(search.trim().toLowerCase()) &&
      (preview || scope === 'all' || (scope === 'pending') === (item.acknowledged === null))
    );
  });
  return (
    <>
      <div className="controlFields">
        {facets.map((key) => (
          <label key={key}>
            {key === 'final' ? 'Status' : key[0].toUpperCase() + key.slice(1)}
            <select
              value={filters[key] ?? ''}
              onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
            >
              <option value="">All</option>
              {options(key).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <input
          type="search"
          aria-label="Search incidents"
          placeholder="Repository, issue, revision…"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <select
          aria-label="Acknowledgement"
          value={scope}
          onChange={(e) => {
            choose(e.target.value);
            if (preview || e.target.value === 'preview') {
              setFilters({});
              filter('');
            }
          }}
        >
          <option value="all">All incidents</option>
          <option value="pending">Needs review</option>
          <option value="seen">Acknowledged</option>
          {data.incidentPages > 1 && <option value="preview">Dashboard review queue</option>}
        </select>
      </div>
      {preview && (
        <p className="sub">
          Up to four unacknowledged incidents across all pages · {data.pendingIncidents} pending
        </p>
      )}
      {!preview && data.incidentPages > 1 && (
        <nav className="row" aria-label="Incident pages">
          {data.incidentPage > 1 && (
            <a href={`/console?incidentPage=${data.incidentPage - 1}#/incidents`}>← Previous</a>
          )}
          <span>
            Page {data.incidentPage} of {data.incidentPages} · filters apply to this page
          </span>
          {data.incidentPage < data.incidentPages && (
            <a href={`/console?incidentPage=${data.incidentPage + 1}#/incidents`}>Next →</a>
          )}
        </nav>
      )}
      {!matches.length && (
        <Empty>
          {items.length
            ? 'No matching incidents.'
            : preview
              ? 'No unacknowledged incidents.'
              : 'No incidents reported yet. Missing checks are not evidence of a pass.'}
        </Empty>
      )}
      {matches.map((item) => (
        <article key={item.id} className="box pad stack">
          <div className="row">
            <div>
              <p className="over">
                {item.source === 'github' ? 'GitHub Actions' : 'SonarQube'} · {item.repository} /{' '}
                {item.branch}
              </p>
              <h2>{item.title}</h2>
            </div>
            <Tag value={item.final} />
          </div>
          <div>
            <p>{item.action}</p>
            {item.diagnosis && <p className="sub">{item.diagnosis}</p>}
            {item.prior && <p className="warn">Carried forward from an earlier shift.</p>}
            {item.noLongerObserved && (
              <p className="warn">No longer observed. This alone does not establish resolution.</p>
            )}
          </div>
          <details>
            <summary>Incident evidence</summary>
            <Facts
              rows={[
                ['Reference', item.reference],
                ['Severity', item.severity],
                ['Original revision', <Hash key="revision" value={item.originalRevision} />],
                ['Discovered', when(item.discovered)],
                ['Last seen', when(item.lastSeen)],
                ['Shift', item.shift],
                ['Incident ID', item.id],
              ]}
            />
          </details>
          <div className="row">
            {item.acknowledged !== null ? (
              <p className="sub">Acknowledged {when(item.acknowledged)}</p>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  review(
                    { action: 'acknowledge', incident: item.id },
                    'Acknowledge incident',
                    <p>
                      Mark “{item.title}” as reviewed? This does not resolve the incident, change a
                      check or authorize repair.
                    </p>,
                  )
                }
              >
                Acknowledge
              </button>
            )}
            {data.shifts.some((s) => s.id === item.shift && s.report) && (
              <a href={`#/reports/${item.shift}`}>Read shift report →</a>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

function Collection({ item, number }: { item: Observation; number: number }) {
  const { ci, sonar } = item;
  return (
    <details className="receipt">
      <summary>
        Observation {number} · Actions: {human(item.binding?.ci ?? ci?.status)} · SonarQube:{' '}
        {human(item.binding?.sonar ?? sonar?.status)}
      </summary>
      <Facts
        rows={[
          ['Completed', when(item.completed)],
          ['Head', item.head],
          ['Workflow', ci?.workflow],
          ['Actions run', ci?.run],
          ['Attempt', ci?.attempt],
          ['Raw CI status', ci?.status],
          ['CI collected', when(ci?.collected ?? null)],
          ['CI revision', ci?.sha],
          ['CI reason', ci?.reason],
          ['Project', sonar?.project === '' ? 'Not configured' : sonar?.project],
          ['Analysis', sonar?.analysis],
          ['Raw SonarQube status', sonar?.status],
          ['Analysis collected', when(sonar?.collected ?? null)],
          ['Analyzed', when(sonar?.analyzed ?? null)],
          ['SonarQube revision', sonar?.revision],
          ['Quality gate', sonar?.gate],
          ['Analysis reason', sonar?.reason],
        ]}
      />
      {sonar && <Facts rows={Object.entries(sonar.metrics)} />}
    </details>
  );
}

function Handover({ brief }: { brief: NonNullable<Summary['handover']> }) {
  const { metrics, claims, actions, agents } = brief;
  return (
    <section className="stack">
      <div>
        <h3>Morning handover</h3>
        <p className="sub">
          {brief.evidence} · Snapshot {when(brief.snapshotAt)}
        </p>
      </div>
      {claims.map((claim) => (
        <p key={claim.key}>
          {claim.key === 'first' && <strong>First action · </strong>}
          {claim.text}
        </p>
      ))}
      {actions.length > 0 && (
        <details className="receipt">
          <summary>Review actions · {actions.length} shown</summary>
          <p className="sub">
            Up to 50 actions at completion. Evidence paths refer to the full JSON download.
          </p>
          {actions.map((row) => (
            <div key={row.incident} className="receipt">
              <strong>
                P{row.priority} · {row.reason}
              </strong>
              <p>{row.action}</p>
              <Facts
                rows={[
                  ['Decision', row.decision],
                  ['Dependency', row.dependency],
                  ['Source incident ID', row.incident],
                  ['Evidence', row.evidence],
                ]}
              />
            </div>
          ))}
        </details>
      )}
      <details className="receipt">
        <summary>Agent activity</summary>
        {agents.map((agent) => (
          <div key={agent.agent} className="receipt">
            <strong>{agent.agent}</strong>
            <p>{agent.summary}</p>
            <p className="sub">JSON · {agent.refs.join(' · ')}</p>
          </div>
        ))}
      </details>
      <details className="receipt">
        <summary>Evidence and limitations</summary>
        <Facts
          rows={[
            ['Source handover ID', brief.id],
            ['Generated', when(brief.generatedAt)],
            ['Planned slots', metrics.plannedSlots],
            ['Recovered polls completed', metrics.completedRecoveredPolls],
            ['Transport attempts confirmed', metrics.transportAttemptsConfirmed],
            ['Responses', metrics.responses],
            ['Unconfirmed reservations', metrics.unconfirmedReservations],
            ['Network requests', metrics.actualNetworkRequests ?? 'Not established'],
            ['Model reservations', metrics.modelReservations],
            ['Worker requests', metrics.workerRequests ?? 'Not reported'],
          ]}
        />
        {brief.limitations.map((text) => (
          <p className="sub" key={text}>
            {text}
          </p>
        ))}
        <p>Evidence paths in the full JSON download</p>
        <Facts rows={claims.map((claim) => [claim.key, claim.refs.join(' · ')])} />
      </details>
    </section>
  );
}

// Commands arrive in creation order, not the order scheduled runs finished.
export function reportedShifts(data: Snapshot) {
  return data.shifts
    .filter((s): s is Shift & { report: Summary } => s.report !== null)
    .sort((a, b) => Date.parse(b.report.run.finished) - Date.parse(a.report.run.finished));
}

export function Reports({ data, selected }: { data: Snapshot; selected?: string }) {
  const [repository, pick] = useState('');
  const [day, date] = useState('');
  const all = reportedShifts(data);
  const available = all.filter(
    (s) =>
      (!repository || s.target.repository === repository) &&
      (!day || new Date(s.report.run.started).toISOString().startsWith(day)),
  );
  const filters = all.length > 0 && (
    <div className="controlFields noPrint">
      <label>
        Repository
        <select
          value={repository}
          onChange={(e) => {
            pick(e.target.value);
            location.hash = '#/reports';
          }}
        >
          <option value="">All repositories</option>
          {[...new Set(all.map((s) => s.target.repository))].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Started on (UTC)
        <input
          type="date"
          value={day}
          onChange={(e) => {
            date(e.target.value);
            location.hash = '#/reports';
          }}
        />
      </label>
    </div>
  );
  if (all.length && !available.length)
    return (
      <>
        {filters}
        <Empty>No reports match these filters.</Empty>
      </>
    );
  if (!available.length)
    return (
      <Empty>
        No reports yet. Completed runner reports will appear here.{' '}
        <a href="#/shifts">View shifts →</a>
      </Empty>
    );
  const shift = selected ? available.find((s) => s.id === selected) : available[0];
  if (!shift?.report)
    return (
      <Empty>
        Report unavailable. <a href="#/reports">See available reports →</a>
      </Empty>
    );
  const { run, activity, timing, omega, observations, timeline } = shift.report;
  const incidents = shift.report.incidents ?? [];
  const previous = all.find(
    (s) =>
      s.id !== shift.id &&
      Date.parse(s.report.run.finished) <= Date.parse(run.started) &&
      s.target.repositoryId === shift.target.repositoryId &&
      s.target.workflowId === shift.target.workflowId &&
      s.target.branch === shift.target.branch &&
      s.target.project === shift.target.project &&
      s.target.organization === shift.target.organization &&
      s.limits.intervalMs === shift.limits.intervalMs,
  );
  return (
    <>
      {filters}
      <div className="row noPrint">
        <label>
          Shift report
          <select
            value={shift.id}
            onChange={(e) => {
              location.hash = `#/reports/${e.target.value}`;
            }}
          >
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {when(s.report.run.started)} · {s.target.repository}
              </option>
            ))}
          </select>
        </label>
        <div className="inline">
          {['JSON', 'Markdown'].map((format) => (
            <a
              className="btn"
              key={format}
              download
              href={`/api/report/${encodeURIComponent(shift.id)}?format=${format.toLowerCase()}`}
            >
              <Download size={16} />
              {format}
            </a>
          ))}
        </div>
      </div>
      <article key={shift.id} className="paper stack">
        <div className="edition">
          <div>
            <p className="over">
              {data.synthetic ? 'Synthetic · ' : ''}
              {shift.target.repository} / {shift.target.branch}
            </p>
            <h2>{shift.name}</h2>
          </div>
          <Status value={shift.state} />
        </div>
        {shift.report.handover && <Handover brief={shift.report.handover} />}
        <Metrics
          items={[
            ['Elapsed', duration(run.elapsedMs)],
            ['Observed active', duration(timing.observedActiveMs)],
            ['Samples', timing.samples],
            ['Interruptions', timing.interruptionCount ?? timing.interruptions.length],
          ]}
        />
        <Facts
          rows={[
            ['Run', run.id],
            ['Runner ID', shift.runner],
            ['Slack delivery', 'Not enabled for connected shifts'],
            ['Workflow', shift.target.workflowId],
            ['Poll interval', `${shift.limits.intervalMs / 60000} min`],
            ['API requests reserved', `${activity.apiReservations} / ${shift.limits.apiRequests}`],
            ['Incident limit', shift.limits.incidents],
            ['Started', when(run.started)],
            ['Finished', when(run.finished)],
            ['Longest observed segment', duration(timing.longestSegmentMs ?? null)],
            ['Outcome', human(run.status)],
            ['Stopped by', human(run.stoppedBy)],
          ]}
        />
        <p className="sub">
          Monitor only · No repair or candidate verification. Checkpoints record execution progress,
          not a passing check.
        </p>
        {previous && (
          <section>
            <h3>Previous matching shift · {previous.name}</h3>
            <p>Same target and interval. Counts are observed totals, not rates.</p>
            <Facts
              rows={['completed', 'failed', 'missed', 'discovered', 'duplicates'].map((key) => [
                key,
                `${previous.report.activity[key]} → ${activity[key]}`,
              ])}
            />
          </section>
        )}
        {timing.interruptions.length > 0 && (
          <section className="notice">
            <h3>Interruptions · latest 20</h3>
            {timing.interruptions.map((gap, index) => (
              <p key={index}>
                {when(gap.at)} · {gap.reason}
              </p>
            ))}
          </section>
        )}
        <section className="stack">
          <div className="row">
            <h3>Incident review</h3>
            <a href="#/incidents">All incidents →</a>
          </div>
          {!incidents.length && <p className="sub">No incidents listed in this report.</p>}
          {incidents.length === 50 && (
            <p className="sub">Showing the first 50 incidents. Download JSON for the full list.</p>
          )}
          {incidents.map((item) => (
            <div className="receipt" key={item.id}>
              <strong>{item.title}</strong> · {human(item.final)}
              <p>{item.action}</p>
            </div>
          ))}
        </section>
        <section>
          <h3>Observations</h3>
          <p className="sub">
            Showing up to the last 20 observations and 80 timeline events. Download the full report
            for earlier entries. An earlier pass does not verify a later head.
          </p>
          {observations.map((item, index) => (
            <Collection
              key={index}
              number={activity.scheduled - observations.length + index + 1}
              item={item}
            />
          ))}
          {!observations.length && <Empty>No observations in this report.</Empty>}
        </section>
        <details className="receipt">
          <summary>Activity & Omega checkpoints</summary>
          <Facts rows={Object.entries(activity)} />
          <Facts
            rows={[
              ['Omega workflows · latest 20', omega.workflows.join(', ') || 'None recorded'],
              ['Checkpoints', omega.checkpoints],
              ['Resumes', omega.resumes],
              ['Recovered', omega.recovered],
            ]}
          />
        </details>
        <details className="receipt">
          <summary>Execution timeline · {timeline.length}</summary>
          {timeline.map((event, index) => (
            <p className="controlEvent" key={index}>
              <time>{when(event.at)}</time>
              <code>
                {event.kind} {event.ref}
              </code>
            </p>
          ))}
        </details>
      </article>
    </>
  );
}
