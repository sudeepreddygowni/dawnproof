import { useRef, useState } from 'react';
import { Empty, Facts } from '../ui';
import {
  Budget,
  LimitsFields,
  Name,
  Status,
  active,
  limits,
  text,
  when,
  type View,
} from './shared';
import { shiftWindow } from './timing';

export function capacityNotice(data: View['data']) {
  if (data.shifts.length >= 30)
    return 'Workspace history limit reached. Export reports and request more capacity.';
  if (data.shifts.filter(active).length >= 10)
    return 'Pending shift limit reached. Wait for a shift to finish or cancel one before scheduling another.';
}

function NewShift({ data, review }: View) {
  const [scheduled, schedule] = useState(false);
  const [error, warn] = useState('');
  const request = useRef<{ intent: string; key: string } | null>(null);
  const online = data.runners.filter((r) => r.status === 'online');
  if (!data.monitoringEnabled)
    return (
      <p className="notice">
        Monitoring is disabled. Pairing alone does not authorize an execution window.
      </p>
    );
  const notice = capacityNotice(data);
  if (notice) return <p className="notice">{notice}</p>;
  const authorized = data.repositories.filter((r) =>
    data.access.some((a) => a.repositoryId === r.repositoryId && a.repository === r.repository),
  );
  if (!authorized.length || !online.length)
    return (
      <p className="notice">
        To start or schedule monitoring, you need an authorized repository and an online runner.
        Check runner connectivity and sign in again after changing access.{' '}
        <a href="#/connections">Open connections →</a>
      </p>
    );
  const title = scheduled ? 'Schedule shift' : 'Start shift';
  return (
    <form
      className="box pad stack"
      onChange={() => warn('')}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const options = limits(form);
        if (!options || !/^[A-Za-z][\w/+.-]{0,63}$/.test(options.zone))
          return warn('Enter a valid IANA time zone, such as America/Chicago.');
        const minutes = Number(form.get('duration'));
        const window = shiftWindow(scheduled ? text(form, 'start') : null, options.zone, minutes);
        if ('error' in window) return warn(window.error);
        const { start, end } = window;
        const name = text(form, 'name');
        const target = authorized.find((r) => r.repositoryId === Number(form.get('repository')));
        const runner = online.find((r) => r.id === form.get('runner'));
        if (!target || !runner) return warn('Choose an available repository and online runner.');
        if (runner.expires <= end)
          return warn(
            `Runner authorization expires ${when(runner.expires, options.zone)}. Choose an earlier end or another runner.`,
          );
        const overlap = data.shifts.find(
          (shift) =>
            active(shift) &&
            (shift.runner === runner.id || shift.target.repositoryId === target.repositoryId) &&
            start < shift.end &&
            end > shift.start,
        );
        if (overlap)
          return warn(
            `“${overlap.name}” overlaps this runner or repository. Choose another window or check shift history.`,
          );
        // Keep the same request key across re-reviews until the snapshot shows a new shift.
        const intent = JSON.stringify([
          name,
          target,
          runner.id,
          scheduled ? start : null,
          minutes,
          options,
        ]);
        if (request.current?.intent !== intent)
          request.current = { intent, key: crypto.randomUUID() };
        review(
          {
            action: scheduled ? 'schedule' : 'start',
            name,
            repositoryId: target.repositoryId,
            target,
            runner: runner.id,
            start,
            end,
            limits: options,
            policy: 'monitor',
            key: request.current.key,
          },
          title,
          <>
            <p>
              Authorize read-only monitoring of {target.repository} on {target.branch} by{' '}
              {runner.name}?
            </p>
            <Facts
              rows={[
                ['Shift', name],
                ['Runner ID', runner.id],
                ['Workflow', target.workflowId],
                [
                  'SonarQube',
                  target.project
                    ? `${target.organization} / ${target.project}`
                    : 'Unavailable · not configured',
                ],
                ['Start', scheduled ? when(start, options.zone) : 'On confirmation'],
                ['End', scheduled ? when(end, options.zone) : `After ${minutes} minutes`],
              ]}
            />
            <Budget value={options} />
            <p className="sub">
              No diagnosis, repair, model calls, publication or merge. Keep the runner online.
              {!data.synthetic &&
                ' Its local target, window and request limit must also allow this shift.'}
            </p>
          </>,
        );
      }}
    >
      <div className="row">
        <h2>New shift</h2>
        <span className="tag info">Monitor only</span>
      </div>
      <div className="controlFields">
        <Name label="Shift name" />
        <label>
          Repository
          <select required name="repository">
            {authorized.map((r) => (
              <option key={r.repositoryId} value={r.repositoryId}>
                {r.repository} · {r.branch}
              </option>
            ))}
          </select>
        </label>
        <label>
          Runner
          <select required name="runner">
            {online.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Duration (minutes)
          <input name="duration" type="number" min={1} max={360} required defaultValue={60} />
        </label>
        <label>
          Start time
          <select
            value={scheduled ? 'schedule' : 'start'}
            onChange={(e) => schedule(e.target.value === 'schedule')}
          >
            <option value="start">Start now</option>
            <option value="schedule">Schedule for later</option>
          </select>
        </label>
        {scheduled && (
          <label>
            Scheduled start
            <input name="start" type="datetime-local" required />
          </label>
        )}
      </div>
      <LimitsFields defaults={data.defaults} />
      <p className="sub">
        Shifts last up to six hours. Schedule up to seven days ahead in the time zone above. You’ll
        review the window before confirming.
      </p>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn primary">
        {title}
      </button>
    </form>
  );
}

export function Shifts({ data, review }: View) {
  return (
    <>
      <NewShift key={data.shifts.length} data={data} review={review} />
      <section className="stack">
        <h2>Shift history</h2>
        {!data.shifts.length && <Empty>No shifts yet. A confirmed request will appear here.</Empty>}
        {data.shifts.map((shift) => {
          const { id, name, target, runner, state, limits, start, end, events, report } = shift;
          const queued = state === 'queued' || state === 'leased';
          const last = events.at(-1);
          const title = queued ? 'Cancel shift' : 'Stop shift';
          return (
            <article className="box pad stack" key={id}>
              <div className="row">
                <div>
                  <h3 className="inline">
                    {name} <Status value={state} />
                  </h3>
                  <p className="sub">
                    {target.repository} · {target.branch} ·{' '}
                    {data.runners.find((r) => r.id === runner)?.name ?? runner}
                  </p>
                </div>
                {active(shift) && state !== 'stopping' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      review(
                        { action: 'cancel', shift: id },
                        title,
                        <p>
                          {queued ? 'Cancel' : 'Request a stop for'} {name} on {target.repository}?
                          A running shift may continue until the runner receives the request.
                        </p>,
                      )
                    }
                  >
                    {title}
                  </button>
                )}
                {report && <a href={`#/reports/${id}`}>Read report →</a>}
              </div>
              <div>
                <p>
                  {when(start, limits.zone)} → {when(end, limits.zone)}
                </p>
                <Budget value={limits} />
                {last && (
                  <p className="sub">
                    Last event · {last.kind} · {when(last.at, limits.zone)}
                  </p>
                )}
                {report && (
                  <p className="sub">
                    Omega · {report.omega.checkpoints} checkpoints · {report.omega.resumes} resumes
                    · {report.omega.recovered} recovered
                  </p>
                )}
                {!report && !active(shift) && <p className="sub">No runner report received.</p>}
              </div>
              {state === 'interrupted' && (
                <p className="notice">
                  Monitoring was interrupted. Check the runner and its last event before starting
                  another shift. Missing evidence does not mean checks passed.
                </p>
              )}
              {state === 'stopping' && (
                <p className="sub">Stop requested. Waiting for the runner to confirm.</p>
              )}
              <details>
                <summary>Shift events · {events.length}</summary>
                <Facts
                  rows={[
                    ['Shift ID', id],
                    ['Runner ID', runner],
                    ['Workflow', target.workflowId],
                    [
                      'SonarQube',
                      target.project
                        ? `${target.organization} / ${target.project}`
                        : 'Unavailable · not configured',
                    ],
                  ]}
                />
                {events.map((event, index) => (
                  <p className="controlEvent" key={index}>
                    <time>{when(event.at)}</time>
                    <code>{event.kind}</code>
                  </p>
                ))}
                {!events.length && <p>No events recorded.</p>}
              </details>
            </article>
          );
        })}
      </section>
    </>
  );
}
