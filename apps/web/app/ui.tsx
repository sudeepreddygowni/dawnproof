import { useLayoutEffect, useRef, useState } from 'react';
import { Check, CircleAlert, CircleCheck, CircleDashed, Copy, X } from 'lucide-react';
import { human, stamp, type Report, type Finding } from '../lib/evidence';

export function Dialog({
  title,
  close,
  drawer,
  children,
}: {
  title: string;
  close: () => void;
  drawer?: boolean;
  children: React.ReactNode;
}) {
  const el = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = el.current!;
    const trigger = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className={drawer ? 'drawer' : ''}
      ref={el}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === el.current) close();
      }}
    >
      <div className="dialogBody stack">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Hash({ value, label = 'revision' }: { value?: string | null; label?: string }) {
  const [message, set] = useState('');
  if (!value) return <>Unavailable</>;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value!);
      set('Copied');
    } catch {
      set('Select manually');
    }
    setTimeout(() => set(''), 2500);
  }
  return (
    <button className="inline mono hash" title={`Copy ${value}`} onClick={copy}>
      <span className="sr-only">Copy {label} </span>
      {label === 'revision' ? value.slice(0, 9) : value}{' '}
      {message === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
      <span role="status">{message}</span>
      {message === 'Select manually' && label === 'revision' && <span>{value}</span>}
    </button>
  );
}
export function Tag({ value }: { value?: string | null }) {
  const kind = ['passed', 'verified', 'OK', 'resolved'].includes(value ?? '')
    ? 'good'
    : [
          'failed',
          'ERROR',
          'rejected',
          'quarantined',
          'local_failed',
          'ci_failed',
          'sonar_failed',
        ].includes(value ?? '')
      ? 'bad'
      : ['review_required', 'review', 'human_review', 'stale', 'blocked', 'remote_stale'].includes(
            value ?? '',
          )
        ? 'warn'
        : 'muted';
  const Icon = kind === 'good' ? CircleCheck : kind === 'muted' ? CircleDashed : CircleAlert;
  return (
    <span className={'tag ' + kind}>
      <Icon size={13} />
      {human(value)}
    </span>
  );
}
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="facts">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value ?? 'Unavailable'}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Metrics({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Queue({ report, open }: { report: Report; open: (item: Finding) => void }) {
  return (
    <section className="box">
      <div className="boxHead">
        <h2>Human review</h2>
        <span className="mono muted">{report.queue.length} pending</span>
      </div>
      {!report.queue.length && <Empty>No pending decisions in this snapshot.</Empty>}
      {report.queue.map((q) => {
        const i = report.incidents.find((x) => x.id === q.incident)!;
        return (
          <button key={i.id} className="decision" onClick={() => open(i)}>
            <span className={q.priority === 1 ? 'bad mono' : 'warn mono'}>P{q.priority}</span>
            <span>
              <strong>{i.title}</strong>
              <code className="sub">{i.location ?? i.originalRevision.slice(0, 9)}</code>
              <span className="sub">{q.action}</span>
            </span>
            <span aria-hidden>↗</span>
          </button>
        );
      })}
    </section>
  );
}
export function Events({ report, recent = false }: { report: Report; recent?: boolean }) {
  const [filter, change] = useState('');
  const [count, more] = useState(40);
  const list = recent
    ? report.timeline
        .filter((e) => e.kind !== 'heartbeat')
        .slice(-6)
        .reverse()
    : report.timeline.filter((e) =>
        [e.kind, e.ref, e.at].join(' ').toLowerCase().includes(filter.toLowerCase()),
      );
  return (
    <section className="box">
      <div className="boxHead">
        <h2>{recent ? 'Recent events' : 'Execution timeline'}</h2>
        {recent ? (
          <a href="#/shifts">All events →</a>
        ) : (
          <input
            type="search"
            aria-label="Filter events"
            placeholder="Event, ID or time…"
            value={filter}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </div>
      {!list.length && <Empty>No matching events.</Empty>}
      {list.slice(0, count).map((e) => (
        <details className="event" key={e.sequence}>
          <summary>
            <time title={stamp(e.at)}>{e.at.slice(11, 19)}</time>
            <span className={e.kind?.includes('failure') ? 'bad' : ''}>{e.kind ?? 'Event'}</span>
          </summary>
          <p className="mono muted">
            #{e.sequence} · {e.at}
            <br />
            {e.ref ?? 'No public reference'}
          </p>
        </details>
      ))}
      {list.length > count && (
        <button className="btn" onClick={() => more(count + 40)}>
          Show more · {list.length - count} left
        </button>
      )}
    </section>
  );
}
