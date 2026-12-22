'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  CalendarRange,
  Cable,
  FileText,
  GitPullRequest,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings2,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { Action, Snapshot } from '../../lib/control';
import { Dialog } from '../ui';
import { Theme } from './Theme';
import { Connections, Settings } from './Connections';
import { Dashboard, Candidates } from './Dashboard';
import { Incidents, Reports } from './Evidence';
import { Shifts } from './Shifts';
import { when, type View } from './shared';
import './console.css';

const links = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['connections', 'Connections', Cable],
  ['shifts', 'Night shifts', CalendarRange],
  ['incidents', 'Incidents', TriangleAlert],
  ['reports', 'Morning Reports', FileText],
  ['candidates', 'Candidates', GitPullRequest],
  ['settings', 'Settings', Settings2],
] as const;

function subscribe(notify: () => void) {
  function changed() {
    // Keep Next's canonical URL in sync with native fragment links. A route
    // refresh (including the first report download) must not restore Dashboard.
    window.history.replaceState(null, '', window.location.href);
    notify();
  }
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

function useControl() {
  const [data, update] = useState<Snapshot>();
  const [failure, fail] = useState('');
  const [lastRefresh, refreshed] = useState<number>();
  const [unauthorized, signIn] = useState(false);
  const [saving, save] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    if (saving || unauthorized) return;
    const controller = new AbortController();
    let reading = false;
    async function read() {
      if (document.visibilityState !== 'visible' || reading) return;
      reading = true;
      try {
        const page = new URLSearchParams(location.search).get('incidentPage');
        const path =
          page && /^[1-9]\d{0,2}$/.test(page) && Number(page) <= 300
            ? `/api/control?incidentPage=${page}`
            : '/api/control';
        const res = await fetch(path, {
          cache: 'no-store',
          mode: 'same-origin',
          redirect: 'error',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
        });
        const body = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok) {
          update(undefined);
          signIn(res.status === 401);
          fail(body.error || 'Workspace unavailable.');
          return;
        }
        if (!body?.workspace || !body.user) throw new Error();
        fail('');
        refreshed(body.refreshed);
        update(body);
      } catch {
        if (!controller.signal.aborted) {
          update(undefined);
          fail('Could not refresh the workspace. Check your connection and try again.');
        }
      } finally {
        reading = false;
      }
    }
    void read();
    const timer = setInterval(read, 15000);
    const clear = () => update(undefined);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', read);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', read);
      controller.abort();
    };
  }, [revision, saving, unauthorized]);

  async function send(action: Action | 'logout') {
    save(true);
    try {
      const logout = action === 'logout';
      const res = await fetch(logout ? '/api/logout' : '/api/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(logout ? {} : action),
        mode: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 401 || (logout && res.ok)) {
        update(undefined);
        signIn(true);
        fail('Sign in again to open your workspace.');
        if (logout) location.replace('/login');
        return;
      }
      const body = await res.json();
      if (!res.ok) return { error: String(body.error || 'Request declined.') };
      if (body.ok !== true) throw new Error();
      return { code: body.code as string | undefined };
    } catch {
      return { error: 'No confirmation received. Check the workspace before retrying.' };
    } finally {
      save(false);
    }
  }
  return { data, failure, lastRefresh, unauthorized, saving, refresh, send };
}

export default function Console() {
  const control = useControl();
  const { data, failure, unauthorized, refresh } = control;
  if (!data)
    return (
      <main className="wrap docs stack">
        <h1>Private workspace</h1>
        {failure ? (
          <>
            <p role="alert">{failure}</p>
            {!unauthorized && control.lastRefresh && (
              <p>Last successful refresh · {when(control.lastRefresh)}</p>
            )}
            {unauthorized ? (
              <Link href="/login" prefetch={false}>
                Sign in →
              </Link>
            ) : (
              <button className="btn" onClick={refresh}>
                Retry
              </button>
            )}
          </>
        ) : (
          <p role="status">Loading workspace…</p>
        )}
        <Link href="/#/overview" prefetch={false}>
          Explore demo
        </Link>
      </main>
    );
  return <Workspace key={`${data.workspace}:${data.user}`} data={data} control={control} />;
}

type Review = { action: Action | 'logout'; title: string; details: React.ReactNode };

function Workspace({ data, control }: { data: Snapshot; control: ReturnType<typeof useControl> }) {
  const route = useSyncExternalStore(
    subscribe,
    () => location.hash.slice(2),
    () => '',
  );
  const [section, selected] = route.split('/');
  const [page, title] = links.find(([key]) => key === section) ?? links[0];
  const [menu, showMenu] = useState(false);
  const [pending, ask] = useState<Review>();
  const [error, warn] = useState('');
  const [notice, announce] = useState('');
  const [pairing, pair] = useState<{ code: string; expires: number }>();
  const main = useRef<HTMLElement>(null);
  const lastStart = useRef<{ key: string; start: number } | null>(null);
  const { saving, send, refresh } = control;
  useEffect(() => {
    document.title = `dawnproof — ${title}`;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [title]);
  useEffect(() => {
    if (!pairing) return;
    const expire = () => {
      if (Date.now() >= pairing.expires) pair(undefined);
    };
    const timer = setTimeout(expire, pairing.expires - Date.now());
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [pairing]);
  function review(action: Action | 'logout', title: string, details: React.ReactNode) {
    if (saving) return;
    warn('');
    announce('');
    ask({ action, title, details });
  }
  async function confirm() {
    if (!pending || saving) return;
    let { action } = pending;
    const now = Date.now();
    if (action !== 'logout' && action.action === 'start') {
      // Retry an uncertain submission byte-for-byte. The server compares the
      // request fingerprint and will not extend an already accepted window.
      if (lastStart.current?.key !== action.key)
        lastStart.current = { key: action.key, start: now };
      const { start } = lastStart.current;
      action = { ...action, start, end: start + (action.end - action.start) };
    }
    ask(undefined);
    const result = await send(action);
    if (!result) return;
    if (result.error) warn(result.error);
    else if (result.code) pair({ code: result.code, expires: now + 300000 });
    else if (action !== 'logout' && action.action === 'connect')
      announce(`Connection checked and saved for ${action.target.repository}.`);
    else announce(`${pending.title} · Request accepted.`);
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  const view = { data, review } satisfies View;
  const navigation = (
    <nav className="links" aria-label="Workspace">
      {links.map(([key, label, Icon]) => (
        <a
          key={key}
          href={`#/${key}`}
          aria-current={key === page ? 'page' : undefined}
          onClick={() => showMenu(false)}
        >
          <Icon size={19} /> {label}
        </a>
      ))}
    </nav>
  );
  return (
    <div className="privateConsole">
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
      <header className="top">
        <nav className="bar" aria-label="Primary">
          <Link href="/" prefetch={false} className="logo">
            dawnproof
          </Link>
          <span className="desktop sub">{data.user}</span>
          {page !== 'settings' && <Theme />}
          <button
            className="icon"
            aria-label="Sign out"
            title="Sign out"
            onClick={() =>
              review(
                'logout',
                'Sign out',
                <p>Sign out of this browser? Scheduled and active shifts will not be cancelled.</p>,
              )
            }
          >
            <LogOut size={18} />
          </button>
          <button className="icon mobile" aria-label="Open menu" onClick={() => showMenu(true)}>
            <Menu size={19} />
          </button>
        </nav>
      </header>
      <div className="workspace">
        <aside className="sidebar desktop">
          <div className="row">
            <span className="over">Private workspace</span>
          </div>
          {navigation}
          <div className="railFoot stack">
            <span className="inline">
              <ShieldCheck size={17} /> Monitor only
            </span>
            <p className="sub">Repair disabled · No repository writes</p>
            <Link href="/setup" prefetch={false}>
              Runner setup guide →
            </Link>
          </div>
        </aside>
        <main id="content" tabIndex={-1} ref={main}>
          <div className="desk">
            <div className="context row">
              <span className="inline">
                {data.name}
                <span className={data.synthetic ? 'tag warn' : 'tag info'}>
                  {data.synthetic ? 'Synthetic workspace' : 'Private workspace'}
                </span>
              </span>
              <div className="inline">
                <span>Last refresh · {when(data.refreshed)}</span>
                <button
                  className="icon"
                  disabled={saving}
                  aria-label="Refresh workspace"
                  title="Refresh workspace"
                  onClick={refresh}
                >
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
            <div className="stack enter content" key={page}>
              <div className="row">
                <h1>{title}</h1>
                <span className="sub">Monitor only · Repair disabled</span>
              </div>
              {data.synthetic && (
                <p className="notice">
                  Synthetic environment · Test identities and simulated service data, not live
                  GitHub or SonarQube results.
                </p>
              )}
              {error && (
                <p role="alert" className="notice bad">
                  {error}
                </p>
              )}
              {(saving || notice) && (
                <p className="sub" role="status">
                  {saving ? 'Submitting request…' : notice}
                </p>
              )}
              {page === 'dashboard' && <Dashboard data={data} />}
              {page === 'connections' && <Connections {...view} />}
              {page === 'shifts' && <Shifts {...view} />}
              {page === 'incidents' && <Incidents {...view} />}
              {page === 'reports' && <Reports data={data} selected={selected} />}
              {page === 'candidates' && <Candidates />}
              {page === 'settings' && <Settings {...view} />}
            </div>
          </div>
        </main>
      </div>
      {menu && (
        <Dialog title="Navigation" drawer close={() => showMenu(false)}>
          {navigation}
        </Dialog>
      )}
      {pending && (
        <Dialog title={pending.title} close={() => ask(undefined)}>
          <p className="over">
            {data.synthetic ? 'Synthetic · ' : ''}
            {data.name}
          </p>
          {pending.details}
          <div className="inline">
            <button className="btn" onClick={() => ask(undefined)}>
              Go back
            </button>
            <button className="btn primary" onClick={confirm}>
              Confirm
            </button>
          </div>
        </Dialog>
      )}
      {pairing && (
        <Dialog title="Pairing code" close={() => pair(undefined)}>
          <p>
            Enter this single-use code on your trusted runner. It expires in five minutes and won’t
            be shown again.
          </p>
          <code className="notice pairingCode">{pairing.code}</code>
          <p className="sub">
            Do not share the code or include it in screenshots, logs or command arguments.
          </p>
          <button className="btn" onClick={() => pair(undefined)}>
            Dismiss code
          </button>
        </Dialog>
      )}
    </div>
  );
}
