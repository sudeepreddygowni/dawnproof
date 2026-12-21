import { ArrowRight, GitPullRequest } from 'lucide-react';
import type { Snapshot } from '../../lib/control';
import { Empty, Metrics, Tag } from '../ui';
import { Status, active, when } from './shared';
import { reportedShifts } from './Evidence';
import { capacityNotice } from './Shifts';

export function Dashboard({ data }: { data: Snapshot }) {
  const online = data.runners.filter((runner) => runner.status === 'online');
  const ongoing = data.shifts.filter(active);
  const pending = data.reviewPreview;
  const [last] = reportedShifts(data);
  const notice = capacityNotice(data);
  const collection = last?.report?.observations.at(-1);
  const handover = last?.report?.handover;
  const eligible = data.repositories.some((r) =>
    data.access.some((a) => a.repositoryId === r.repositoryId && a.repository === r.repository),
  );
  const ready = eligible && online.length > 0 && data.monitoringEnabled && !notice;
  return (
    <>
      <Metrics
        items={[
          ['Connected repositories', data.repositories.length],
          [
            'Runners online',
            `${online.length} / ${data.runners.filter((runner) => runner.status !== 'revoked').length}`,
          ],
          ['Open shifts', ongoing.length],
          ['Needs review', data.pendingIncidents],
        ]}
      />
      <section className="box pad row">
        <div>
          <p className="over">{ready || notice ? 'Shift setup' : 'Getting started'}</p>
          <h2>
            {notice
              ? 'Shift capacity reached'
              : !data.repositories.length
                ? 'Connect your first repository'
                : !eligible
                  ? 'Refresh GitHub access'
                  : !data.monitoringEnabled
                    ? 'Monitoring is disabled'
                    : !online.length
                      ? 'Bring a runner online'
                      : 'Plan your next shift'}
          </h2>
          <p className="sub">
            {notice ??
              (ready
                ? 'Choose a runner, monitoring window and request limits.'
                : 'Connect GitHub Actions and pair a trusted runner. Monitoring requires operator approval. SonarQube is optional.')}
          </p>
        </div>
        <a className="btn primary" href={ready || notice ? '#/shifts' : '#/connections'}>
          {notice
            ? 'View shifts'
            : ready
              ? 'New shift'
              : data.repositories.length
                ? 'Manage connections'
                : 'Connect repository'}{' '}
          <ArrowRight size={18} />
        </a>
      </section>
      <div className="pair">
        <section className="box">
          <div className="boxHead">
            <h2>Open shifts</h2>
            <a href="#/shifts">History →</a>
          </div>
          {!ongoing.length && <Empty>No active or queued shifts.</Empty>}
          {ongoing.map((shift) => (
            <div key={shift.id} className="pad row">
              <div>
                <h3>{shift.name}</h3>
                <p className="sub">
                  {shift.target.repository} · {shift.target.branch}
                </p>
                <p className="sub">
                  Runner · {data.runners.find((r) => r.id === shift.runner)?.name ?? shift.runner}
                </p>
                <p className="sub">Window start · {when(shift.start, shift.limits.zone)}</p>
                <p className="sub">Ends {when(shift.end, shift.limits.zone)}</p>
                <p className="sub">Last event · {shift.events.at(-1)?.kind ?? 'None recorded'}</p>
              </div>
              <Status value={shift.state} />
            </div>
          ))}
        </section>
        <section className="box">
          <div className="boxHead">
            <h2>Runner status</h2>
            <a href="#/connections">Manage →</a>
          </div>
          {!data.runners.length && <Empty>No paired runners.</Empty>}
          {data.runners.map((runner) => (
            <div key={runner.id} className="pad row">
              <div>
                <h3>{runner.name}</h3>
                <p className="sub">Heartbeat · {when(runner.lastSeen)}</p>
              </div>
              <Status value={runner.status} />
            </div>
          ))}
        </section>
        <section className="box">
          <div className="boxHead">
            <h2>Last report</h2>
            <a href="#/reports">Reports →</a>
          </div>
          {last?.report ? (
            <div className="pad stack">
              <div>
                <h3>{last.name}</h3>
                <p className="sub">
                  {last.target.repository} · {last.target.branch} · {when(last.report.run.finished)}
                </p>
              </div>
              {handover && (
                <div>
                  <p className="sub">{handover.evidence}</p>
                  <p>
                    <strong>{handover.health}</strong> ·{' '}
                    {handover.claims.find((c) => c.key === 'first')?.text}
                  </p>
                </div>
              )}
              <p className="sub">Last reported poll · {when(collection?.completed ?? null)}</p>
              <p className="sub">Last observed revision · {collection?.head ?? 'Unavailable'}</p>
              <div className="row">
                GitHub Actions <Tag value={collection?.binding?.ci ?? collection?.ci?.status} />
              </div>
              <div className="row">
                SonarQube <Tag value={collection?.binding?.sonar ?? collection?.sonar?.status} />
              </div>
              <p className="sub">
                {last.report.timing.interruptionCount ?? last.report.timing.interruptions.length}{' '}
                interruptions · Not a current head check.
              </p>
              <p className="sub">
                Omega · {last.report.omega.checkpoints} checkpoints · {last.report.omega.resumes}{' '}
                resumes · {last.report.omega.recovered} recovered
              </p>
              <a href={`#/reports/${last.id}`}>Read report →</a>
            </div>
          ) : (
            <Empty>No runner reports received.</Empty>
          )}
        </section>
        <section className="box">
          <div className="boxHead">
            <h2>Needs review</h2>
            <a href="#/incidents">Incidents →</a>
          </div>
          {!pending.length && <Empty>No unacknowledged incidents.</Empty>}
          {pending.slice(0, 4).map((item) => (
            <div key={item.id} className="pad">
              <h3>{item.title}</h3>
              <p className="sub">
                {item.repository} · {item.branch} · {item.action}
              </p>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

export function Candidates() {
  return (
    <section className="box pad stack">
      <h2 className="inline">
        <GitPullRequest size={20} /> No repair candidates
      </h2>
      <p>
        Connected shifts only monitor repositories. They cannot launch a repair worker, call a
        model, push a branch, open a pull request or merge changes.
      </p>
      <p className="sub">
        Repair requires an independently verified, isolated runtime and explicit approval. Neither a
        passing check nor an incident acknowledgement grants that approval.
      </p>
      <a href="#/incidents">Review incidents →</a>
    </section>
  );
}
