import Link from 'next/link';
import { FaultyTerminal } from './terminal/FaultyTerminal';
import { Editorial, Workflow } from './story';
import './story.css';
import { ArrowUpRight, ArrowRight, GitBranch } from 'lucide-react';
import { duration, source, type Report } from '../lib/evidence';
import { catalog } from '../lib/catalog';
import { Metrics, Tag } from './ui';
import { Pulse } from './overview';

const repo = 'https://github.com/sudeepreddygowni/dawnproof';
const stages = [
  [
    'Watchtower',
    'Checks the repository head, GitHub Actions attempt and SonarQube analysis. Repeated findings keep their original identity.',
  ],
  [
    'Diagnostician',
    'Classifies eligible failures using bounded evidence. The read-only monitor makes no model calls.',
  ],
  [
    'Repair Engineer',
    'Requires an approved task, protected paths and an isolated Tirion worker. Live repair is blocked. The fixture uses a deterministic stand-in.',
  ],
  [
    'Verifier',
    'Checks patch scope, strict compilation and the unchanged test. A local pass never substitutes for fresh CI and quality checks on the candidate revision.',
  ],
  [
    'Reporter',
    'Projects durable receipts into a Morning Report. A human reviews the evidence and decides what happens next. Nothing merges automatically.',
  ],
];
function Footer() {
  return (
    <footer>
      <div className="wrap row">
        <div>
          <a className="logo" href="#/">
            dawnproof
          </a>
          <p className="sub">Team Nullshift · WeMakeDevs Night Shift 2026</p>
        </div>
        <div className="stack">
          <a href="#/docs">Documentation</a>
          <a href={repo}>
            GitHub repository <ArrowUpRight size={15} />
          </a>
        </div>
        <p className="sub">
          Built using Tirion, Omega and SonarQube. Future AGI evaluation proposed, not performed. No
          sponsor endorsement implied. <a href="/react-bits-license.txt">React Bits notice</a>
        </p>
      </div>
    </footer>
  );
}

export function Landing({ report: r }: { report: Report }) {
  const fixture = catalog.find((row) => row.run.mode === 'fixture');
  return (
    <div className="landing enter">
      <section className="hero">
        <FaultyTerminal />
        <div className="wrap">
          <p className="over">Night shift / Engineering handover</p>
          <h1>
            Autonomous engineering.
            <br />
            <span className="accent">Verified by morning.</span>
          </h1>
          <p className="lead">
            Dawnproof monitors engineering failures, orchestrates bounded repair workflows and prepares
            an evidence-backed handover for the morning.
          </p>
          <div className="actions">
            <Link href="/console" prefetch={false} className="btn primary">
              Connect your repository <ArrowRight size={19} />
            </Link>
            <a href="#/overview" className="btn">
              Open workspace (demo)
            </a>
            <a className="btn" href={repo}>
              View GitHub <ArrowUpRight size={19} />
            </a>
          </div>
          <p className="sub heroNote">
            <a href="#/overview">Explore demo</a> ·{' '}
            <Link href="/setup" prefetch={false}>
              Run Dawnproof locally
            </Link>{' '}
            · Live repair is blocked
          </p>
          <noscript>
            Interactive evidence requires JavaScript. The project and installation guide are available
            on GitHub.
          </noscript>
        </div>
      </section>
      <section className="intro">
        <div className="wrap">
          <p>
            GitHub Actions and SonarQube surface failures. Omega saves progress. You decide what ships.
          </p>
          <a href="#/docs">
            How it works <ArrowUpRight size={18} />
          </a>
        </div>
      </section>
      <Editorial />
      <Workflow report={r} fixture={fixture} />
      <section className="band">
        <div className="wrap chapter">
          <div className="chapterHead">
            <h2>Inside the shift.</h2>
            <p>Select a poll to inspect what came back.</p>
          </div>
          <div className="preview box">
            <div className="boxHead">
              <span className="inline">
                <GitBranch size={18} />
                {r.repository} <code className="muted">main</code>
              </span>
              <Tag value={r.run.status} />
            </div>
            <Metrics
              items={[
                ['Observed active', duration(r.timing.observedActiveMs)],
                ['Omega workflows', r.omega.workflows.length],
                ['Checkpoints', r.omega.checkpoints],
                ['Human decisions', r.activity.decisions],
              ]}
            />
            <Pulse report={r} />
          </div>
          <p className="sub mono">
            {source(r)} / {r.run.id} · Read-only · Live repair blocked
          </p>
        </div>
      </section>
      <section className="wrap chapter spread">
        <div>
          <p className="over">Morning Report / {r.run.started.slice(0, 10)}</p>
          <h2>Start with what needs you.</h2>
          <a className="btn primary" href="#/report">
            Read Morning Report <ArrowRight size={18} />
          </a>
        </div>
        <div className="excerpt">
          <p className="over">Human review / {r.run.id}</p>
          {r.queue.map((q) => {
            const item = r.incidents.find((i) => i.id === q.incident);
            return (
              <div key={q.incident}>
                <code className="accent">P{q.priority}</code>
                <div>
                  <strong>{item?.title}</strong>
                  <p className="sub">{item?.location}</p>
                </div>
              </div>
            );
          })}
          <p>
            The final head check was unavailable. Earlier evidence stays visible, but cannot clear these
            decisions.
          </p>
        </div>
      </section>
      <section className="band">
        <div className="wrap chapter">
          <div className="chapterHead">
            <h2>What the record proves.</h2>
            <p>Preflight · not a full overnight run.</p>
          </div>
          <div className="proof">
            {[
              [r.timing.samples, 'Persisted heartbeat samples', 'shifts'],
              [r.activity.duplicates, 'Duplicate operations suppressed', 'incidents'],
              [r.activity.verified, 'Candidates verified remotely', 'verification'],
            ].map(([v, label, target]) => (
              <a key={label} href={`#/${target}`}>
                <strong>{v}</strong>
                {label} ↗
              </a>
            ))}
          </div>
        </div>
      </section>
      <section className="wrap chapter spread">
        <div>
          <p className="over">Source / Team Nullshift</p>
          <h2>Run it locally.</h2>
          <a href="#/docs">Read the field guide →</a>
        </div>
        <div>
          <p>
            Use Node 26 and npm 11 to explore the recorded demo without credentials. For a private
            workspace, follow the{' '}
            <Link href="/setup" prefetch={false}>
              runner setup guide
            </Link>
            .
          </p>
          <pre>
            cd apps/web{'\n'}npm ci --ignore-scripts{'\n'}npm run dev
          </pre>
          <a href={repo}>GitHub repository ↗</a>
        </div>
      </section>
      <section className="wrap chapter faq">
        <h2>Questions.</h2>
        <details>
          <summary>Is this a live feed?</summary>
          <p>
            The demo uses reviewed snapshots. Files opened in the demo stay in this tab. The separate
            private workspace shows updates from your paired runner.
          </p>
        </details>
        <details>
          <summary>Can the demo edit a repository?</summary>
          <p>
            No. The repair example is a labelled fixture. Live Tirion execution needs an approved
            isolated host.
          </p>
        </details>
        <details>
          <summary>What counts as verified?</summary>
          <p>
            Local checks alone are not enough. Fresh CI and passing SonarQube evidence must match the
            published candidate.
          </p>
        </details>
        <details>
          <summary>What happens after an interruption?</summary>
          <p>
            Omega resumes from saved checkpoints. Ambiguous worker launches are quarantined rather than
            repeated.
          </p>
        </details>
      </section>
      <Footer />
    </div>
  );
}
export function Documentation() {
  return (
    <>
      <article className="wrap docs enter">
        <p className="over">Field guide / Team Nullshift</p>
        <h1>How dawnproof works</h1>
        <p>
          The demo reads recorded snapshots. In a{' '}
          <Link href="/console" prefetch={false}>
            private workspace
          </Link>
          , connect a repository and{' '}
          <Link href="/setup" prefetch={false}>
            pair a runner
          </Link>{' '}
          to schedule monitoring. The persistent Node engine runs the checks, not your browser.
        </p>
        <h2>Run locally</h2>
        <p>
          Once this revision is published, clone the <a href={repo}>GitHub repository</a> using its Code
          menu. Use Node 26 and npm 11 on a POSIX host. From the reviewed checkout, start the standalone
          web app:
        </p>
        <pre>
          cd apps/web{'\n'}npm ci --ignore-scripts{'\n'}npm run dev
        </pre>
        <p>
          No credentials required. Open the loopback address printed by Next. Use Ctrl or Command + K to
          find a page.
        </p>
        <h2>Generate a report</h2>
        <p>
          From the repository root, with no active scheduler, use the offline graph and replay its saved
          result. The same ID replays the original shift.
        </p>
        <pre>{`npm ci --ignore-scripts\nnpm run build\nnode dist/src/night.js dry-run daybreak-check\nnode dist/src/night.js report daybreak-check markdown`}</pre>
        <pre>node dist/src/night.js report daybreak-check json</pre>
        <p>
          Save the JSON output to a private file to inspect a local v2 report in{' '}
          <a href="#/settings">Settings</a>. An imported file never establishes origin or authorization.
          The exclusive SQLite owner does not expose a live feed. The demo works while the engine is
          offline.
        </p>
        <h2>Execution architecture</h2>
        <p>
          Omega runs the graph on a persistent host with synchronous checkpoints. The ledger records
          budgets before external effects. On restart the operator reuses the same configuration and ID.
          Ambiguous writers are quarantined, not blindly relaunched.
        </p>
        {stages.map(([name, detail]) => (
          <details key={name}>
            <summary>{name}</summary>
            <p>{detail}</p>
          </details>
        ))}
        <h2>Operating boundaries</h2>
        <p>
          Dry runs are offline. Fixtures simulate repair. Connected shifts read GitHub Actions and
          SonarQube for an authorized target and time window. Keep the runner online and use
          least-privilege accounts. Never enter keys in the dashboard.
        </p>
        <p>
          Tirion was used for development. Autonomous worker isolation and descendant cleanup remain
          unproven. The preflight is not six hours of operation. A failed gate, missing observation or
          skipped test cannot establish verification. Omega star status is not attested here.
        </p>
        <h2>Evaluation proposal</h2>
        <p>
          Compare sanitized action order and tool choices against approved trajectories using Future
          AGI’s{' '}
          <a href="https://docs.futureagi.com/docs/evaluation/builtin/">
            Trajectory Match and Tool Call Accuracy
          </a>
          . No trace upload or evaluation has occurred.
        </p>
        <h2>Troubleshooting</h2>
        <p>
          Missing run? Check the selected ID and mode. A stale receipt needs new approved collection,
          not a page refresh. On a provider cooldown, wait for the deadline. For a locked ledger, wait
          for its owner; never remove state to reset a budget.
        </p>
        <a className="btn primary" href="#/overview">
          Open demo <ArrowRight size={18} />
        </a>
      </article>
      <Footer />
    </>
  );
}
