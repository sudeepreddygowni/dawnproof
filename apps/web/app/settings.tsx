import { useState } from 'react';
import Link from 'next/link';
import {
  collected,
  duration,
  human,
  maxBytes,
  parseReport,
  source,
  stamp,
  type Report,
} from '../lib/evidence';
import { Facts } from './ui';

export function Settings({
  report: r,
  load,
  local,
}: {
  report: Report;
  load: (r: Report | null) => void;
  local: Report | null;
}) {
  const [result, set] = useState('');
  async function read(file?: File) {
    if (!file) return;
    set('Checking report…');
    try {
      if (file.size > maxBytes) throw new Error();
      const data = parseReport(await file.text());
      load(data);
      set(`Opened ${data.run.id}. Origin not authenticated.`);
    } catch {
      set(
        'Cannot open this file. Choose a valid v2 Morning Report under 2 MB. The selected shift is unchanged.',
      );
    }
  }
  const labels = {
    incidents: 'New incidents',
    apiRequests: 'API attempts',
    repairs: 'Repair reservations',
    modelRequests: 'Model requests',
    diagnoses: 'Diagnoses',
  };
  return (
    <>
      <h1>Settings & integrations</h1>
      <p className="muted">
        Read-only configuration from {r.run.id}. This page cannot change integrations or run agents.
      </p>
      <section className="box pad stack">
        <h2>Local workspace</h2>
        <p>
          Open a saved Morning Report in this tab. The demo never uploads or stores your report. To
          monitor your own repository, use the separate{' '}
          <Link href="/console" prefetch={false}>
            private workspace
          </Link>
          .
        </p>
        <label className="stack">
          Local JSON snapshot · up to 2 MB
          <input
            type="file"
            accept=".json,application/json"
            disabled={result === 'Checking report…'}
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <p role="status" className="sub">
          {result}
        </p>
        {local && (
          <button
            className="btn"
            onClick={() => {
              load(null);
              set('Local report removed.');
            }}
          >
            Forget local snapshot
          </button>
        )}
      </section>
      <div className="pair">
        <section className="box pad">
          <h2>Integration receipts</h2>
          <Facts
            rows={[
              ['GitHub', `${r.observations.filter((o) => o.ci).length} CI receipts`],
              ['SonarQube', `${r.observations.filter((o) => o.sonar).length} gate receipts`],
              ['Omega', `${r.omega.workflows.length} native workflow IDs`],
              ['Tirion', human(r.tirion.outcome)],
              ['Model provider', `${r.config.used.modelRequests} requests · credentials not checked`],
              ['Future AGI', 'No evaluation evidence'],
              ['Execution safety', r.tirion.blocker],
            ]}
          />
        </section>
        <section className="box pad">
          <h2>Schedule</h2>
          <Facts
            rows={[
              ['Source', source(r, r === local)],
              ['Snapshot', stamp(collected(r))],
              ['Zone', r.config.zone],
              ['Window start', r.config.start],
              ['Window end', r.config.end],
              ['Interval', duration(r.config.intervalMs)],
              ['Concurrency', r.config.concurrency],
              ['Next eligible', r.config.nextEligible ?? 'None scheduled'],
            ]}
          />
        </section>
      </div>
      <section className="box pad">
        <h2>Operating budgets · used / limit</h2>
        <Facts
          rows={(Object.keys(labels) as (keyof typeof labels)[]).map((k) => [
            labels[k],
            `${r.config.used[k]} / ${r.config.limits[k]}`,
          ])}
        />
      </section>
    </>
  );
}
