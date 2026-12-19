import type { Action, Limits, Shift, Snapshot } from '../../lib/control';

export type View = {
  data: Snapshot;
  review: (action: Action, title: string, details: React.ReactNode) => void;
};

export function active(shift: Shift) {
  return ['queued', 'leased', 'running', 'stopping'].includes(shift.state);
}

export function when(at: string | number | null, zone = 'UTC') {
  if (at === null) return 'Not reported';
  return (
    new Date(at).toLocaleString('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: zone,
    }) +
    ' ' +
    zone
  );
}

export function Status({ value }: { value: string }) {
  const tone = ['online', 'running', 'completed'].includes(value)
    ? 'good'
    : ['interrupted', 'failed', 'revoked', 'offline'].includes(value)
      ? 'bad'
      : ['stale', 'degraded', 'stopping', 'expired'].includes(value)
        ? 'warn'
        : 'info';
  return <span className={`tag ${tone}`}>{value}</span>;
}

export function text(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}

export function Name({ label, value }: { label: string; value?: string }) {
  return (
    <label>
      {label}
      <input
        required
        name="name"
        maxLength={60}
        pattern="(?=.*\S)[\p{L}\p{N} ._\-]+"
        title="Use letters, numbers, spaces, dots, underscores or hyphens."
        defaultValue={value}
        autoComplete="off"
      />
    </label>
  );
}

export function LimitsFields({ defaults }: { defaults: Limits }) {
  return (
    <div className="controlFields">
      <label>
        Time zone (IANA)
        <input name="zone" defaultValue={defaults.zone} required placeholder="America/New_York" />
      </label>
      <label>
        Poll interval (minutes)
        <input
          name="interval"
          type="number"
          min={1}
          max={60}
          required
          defaultValue={defaults.intervalMs / 60000}
        />
      </label>
      <label>
        Incident limit
        <input
          name="incidents"
          type="number"
          min={1}
          max={50}
          required
          defaultValue={defaults.incidents}
        />
      </label>
      <label>
        API request limit
        <input
          name="apiRequests"
          type="number"
          min={1}
          max={360}
          required
          defaultValue={defaults.apiRequests}
        />
      </label>
    </div>
  );
}

export function limits(form: FormData): Limits | null {
  const zone = text(form, 'zone');
  try {
    if (!/^[A-Za-z]/.test(zone)) return null;
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    return null;
  }
  return {
    zone,
    intervalMs: Number(form.get('interval')) * 60000,
    incidents: Number(form.get('incidents')),
    apiRequests: Number(form.get('apiRequests')),
  };
}

export function Budget({ value }: { value: Limits }) {
  return (
    <p className="sub">
      Every {value.intervalMs / 60000} min · Up to {value.incidents} incidents and {value.apiRequests}{' '}
      API requests · {value.zone}
    </p>
  );
}
