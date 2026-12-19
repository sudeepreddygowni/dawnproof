import { ArrowRight, GitPullRequest } from 'lucide-react';
import type { Snapshot } from '../../lib/control';
import { Empty, Metrics, Tag } from '../ui';
import { Status, active, when } from './shared';

export function Dashboard({ data }: { data: Snapshot }) {
  const online = data.runners.filter((runner) => runner.status === 'online');
  const ongoing = data.shifts.filter(active);
  const pending = data.reviewPreview;
  const last = data.shifts.find((shift) => shift.report);
  const collection = last?.report?.observations.at(-1);
  const eligible = data.repositories.some((r) =>
    data.access.some((a) => a.repositoryId === r.repositoryId && a.repository === r.repository),
  );
  const ready = eligible && online.length > 0 && data.monitoringEnabled;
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
          <p className="over">{ready ? 'Shift setup' : 'Getting started'}</p>
          <h2>
            {!data.repositories.length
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
            {ready
              ? 'Choose a runner, monitoring window and request limits.'
              : 'Connect GitHub Actions and pair a trusted runner. Monitoring requires operator approval. SonarQube is optional.'}
          </p>
        </div>
        <a className="btn primary" href={ready ? '#/shifts' : '#/connections'}>
          {ready ? 'New shift' : data.repositories.length ? 'Manage runners' : 'Connect repository'}{' '}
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
                <p className="sub">Starts {when(shift.start, shift.limits.zone)}</p>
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
              <p className="sub">Last observed revision · {collection?.head ?? 'Unavailable'}</p>
              <div className="row">
                GitHub Actions <Tag value={collection?.ci?.status} />
              </div>
              <div className="row">
                SonarQube <Tag value={collection?.sonar?.status} />
              </div>
              <p className="sub">
                {last.report.timing.interruptionCount ?? last.report.timing.interruptions.length}{' '}
                interruptions · Last reported poll, not a current head check.
              </p>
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
                {item.repository} · {item.action}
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
