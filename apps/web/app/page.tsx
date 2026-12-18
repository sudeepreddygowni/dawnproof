'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  BookOpen,
  Boxes,
  CalendarRange,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  TriangleAlert,
} from 'lucide-react';
import { catalog } from '../lib/catalog';
import { collected, source, stale, stamp, type Finding, type Report } from '../lib/evidence';
import { Overview, Shifts, type ViewProps } from './overview';
import { Incidents, Agents, Verification, Detail } from './inspect';
import { Settings } from './settings';
import { MorningReport } from './report';
import { Dialog, Empty } from './ui';
import { Landing, Documentation } from './public';

const links = [
  ['overview', 'Overview', LayoutDashboard],
  ['shifts', 'Night shifts', CalendarRange],
  ['incidents', 'Incidents', TriangleAlert],
  ['agents', 'Agents', Boxes],
  ['verification', 'Verification', ShieldCheck],
  ['report', 'Morning Report', FileText],
  ['settings', 'Settings', Settings2],
  ['docs', 'Documentation', BookOpen],
] as const;
const screens: Record<string, React.ComponentType<ViewProps>> = {
  overview: Overview,
  incidents: Incidents,
  agents: Agents,
  verification: Verification,
  report: MorningReport,
};
function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}
function Navigation({ page, close, query = '' }: { page: string; close?: () => void; query?: string }) {
  const matches = links.filter(([, name]) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <nav
      className="links"
      aria-label="Workspace"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const rows = Array.from(e.currentTarget.querySelectorAll('a'));
        if (!rows.length) return;
        e.preventDefault();
        rows[
          (rows.indexOf(e.target as HTMLAnchorElement) +
            (e.key === 'ArrowDown' ? 1 : -1) +
            rows.length) %
            rows.length
        ].focus();
      }}
    >
      {!matches.length && <Empty>No pages found.</Empty>}
      {matches.map(([key, name, Icon]) => (
        <a
          title={name}
          aria-label={name}
          aria-current={key === page ? 'page' : undefined}
          key={key}
          href={`#/${key}`}
          onClick={close}
        >
          <Icon size={19} />
          <span>{name}</span>
        </a>
      ))}
    </nav>
  );
}
function Freshness({ report: r }: { report: Report }) {
  const [now, set] = useState<number>();
  useEffect(() => {
    const tick = () => set(Date.now());
    const first = setTimeout(tick, 0),
      id = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const at = collected(r);
  return (
    <span title="Snapshot age uses a five-minute freshness window. No live connection.">
      {now && stale(at, now) ? 'Stale · ' : ''}
      {stamp(at)}
    </span>
  );
}
function Theme() {
  const [light, set] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('dawnproof.theme') === 'light')
        queueMicrotask(() => {
          document.documentElement.dataset.theme = 'light';
          set(true);
        });
    } catch {
      /* Storage is optional. */
    }
  }, []);
  function toggle() {
    const theme = light ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    set(!light);
    try {
      localStorage.setItem('dawnproof.theme', theme);
    } catch {
      /* Session only. */
    }
  }
  return (
    <button
      className="icon"
      title="Switch theme"
      aria-label={`Switch to ${light ? 'dark' : 'light'} theme`}
      onClick={toggle}
    >
      {light ? <Moon size={19} /> : <Sun size={19} />}
    </button>
  );
}
export default function Home() {
  const key = useSyncExternalStore(
    subscribe,
    () => location.hash.slice(2),
    () => '',
  );
  const page = links.some(([k]) => k === key) ? key : '';
  const isPublic = !page || page === 'docs';
  const [rail, collapse] = useState(false),
    [modal, show] = useState(''),
    [query, search] = useState('');
  const [local, store] = useState<Report | null>(null),
    [index, select] = useState(0),
    [item, open] = useState<Finding | null>(null);
  const reports = local ? [...catalog, local] : catalog;
  const report = reports[index];
  const view = { report, open, local: report === local };
  const Screen = screens[page];
  const main = useRef<HTMLElement>(null);
  const close = () => {
    show('');
    search('');
    open(null);
  };
  useEffect(() => {
    const change = () => {
      close();
      if (location.hash === '#/' || !location.hash) select(0);
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    };
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        show('Find a page');
      }
    };
    window.addEventListener('hashchange', change);
    document.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('hashchange', change);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);
  useEffect(() => {
    document.title = `dawnproof — ${links.find(([k]) => k === page)?.[1] ?? 'Autonomous engineering. Verified by morning.'}`;
  }, [page]);
  return (
    <>
      <a
        href="#content"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <header className={'top ' + (isPublic ? 'public' : '')}>
        <nav className={isPublic ? 'wrap' : 'bar'} aria-label="Primary">
          <a className="logo" href="#/">
            dawnproof
          </a>
          {isPublic ? (
            <>
              <a className="desktop" href="#/overview">
                Workspace
              </a>
              <a className="desktop" href="#/report">
                Morning Report
              </a>
              <a className="desktop" href="#/docs">
                Documentation
              </a>
            </>
          ) : (
            <button
              className="inline searchBtn"
              aria-keyshortcuts="Control+k Meta+k"
              title="Find a page"
              onClick={() => show('Find a page')}
            >
              <Search size={17} />
              <span className="desktop">Find a page</span>
              <kbd className="desktop" aria-hidden="true">
                ⌘ K
              </kbd>
            </button>
          )}
          <Theme />
          {isPublic && (
            <a className="btn primary desktop" href="#/overview">
              Open demo
            </a>
          )}
          <button className="icon mobile" aria-label="Open menu" onClick={() => show('Navigation')}>
            <Menu size={19} />
          </button>
        </nav>
      </header>
      <div className={isPublic ? '' : 'workspace' + (rail ? ' collapsed' : '')}>
        {!isPublic && (
          <aside className="sidebar desktop">
            <div className="row">
              <span className="over">Workspace</span>
              <button
                className="icon"
                aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => collapse(!rail)}
              >
                {rail ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              </button>
            </div>
            <Navigation page={page} />
            <div className="railFoot stack">
              <span className="over">Execution safety</span>
              <p className="sub">
                Read-only workspace
                <br />
                No worker connection
              </p>
            </div>
          </aside>
        )}
        <main id="content" ref={main} tabIndex={-1}>
          {isPublic ? (
            page === 'docs' ? (
              <Documentation />
            ) : (
              <Landing report={catalog[0]} />
            )
          ) : (
            <div className="desk">
              <div className="context row">
                <label className="inline">
                  Shift
                  <select value={index} onChange={(e) => select(Number(e.target.value))}>
                    {reports.map((r, i) => (
                      <option key={i} value={i}>
                        {r === local ? 'Local · ' : ''}
                        {r.run.mode === 'fixture' ? 'Simulated · ' : ''}
                        {r.run.id}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="inline">
                  <span className={report.run.mode === 'monitor' ? 'info' : 'warn'}>
                    {local === report ? 'Local file / ' : ''}
                    {source(report, view.local)}
                  </span>
                  <ChevronRight size={13} />
                  <Freshness report={report} />
                </div>
              </div>
              <div
                className="stack enter content"
                key={page === 'settings' ? page : page + index + report.run.id}
              >
                {page === 'shifts' ? (
                  <Shifts reports={reports} select={select} current={report} local={local} />
                ) : page === 'settings' ? (
                  <Settings
                    report={report}
                    local={local}
                    load={(r) => {
                      store(r);
                      select(r ? catalog.length : 0);
                    }}
                  />
                ) : (
                  <Screen {...view} />
                )}
              </div>
            </div>
          )}
        </main>
      </div>
      {modal && (
        <Dialog title={modal} close={close} drawer={modal === 'Navigation'}>
          {modal === 'Find a page' && (
            <input
              type="search"
              aria-label="Page name"
              placeholder="Type a page name…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          <Navigation page={page} query={query} close={close} />
        </Dialog>
      )}
      {item && <Detail item={item} report={report} close={close} />}
    </>
  );
}
