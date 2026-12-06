import React from 'react';
import type { AppState, Period } from './lib/types';
import { carryFor, computePeriod, fmtPkr, fmtUsd, negativePkr } from './lib/calc';
import {
  defaultLabel, emptyState, loadState, newPeriod, normalize, rollForward, saveState, uid,
} from './lib/state';
import { exportWorkbook, importWorkbook } from './lib/xlsx';
import { cloudEnabled } from './lib/supabase';
import { useAuth } from './lib/auth';
import { AccessContext } from './lib/access';
import * as cloud from './lib/cloud';
import AccountsTable from './components/AccountsTable';
import Analytics from './components/Analytics';
import DivisionMatrix from './components/DivisionMatrix';
import Ledger from './components/Ledger';
import Mark from './components/Mark';
import { useNewerVersion } from './lib/freshness';
import Overview from './components/Overview';
import People, { roleName } from './components/People';
import Loans from './components/Loans';
import TeamView from './components/TeamView';
import SignIn from './components/SignIn';
import { NumberInput } from './components/Fields';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
/** The app has three places to stand: the whole business (Dashboard), one month,
 *  or the settings that belong to neither. Tabs belong to a month and never
 *  leave it. */
type View = 'dashboard' | 'loans' | 'month' | 'settings';
type Tab = 'overview' | 'revenue' | 'division' | 'payouts';

export default function App() {
  const auth = useAuth();

  if (cloudEnabled) {
    if (auth.loading) return <div className="booting">Loading…</div>;
    if (auth.error) return <SignIn configError={auth.error} />;
    if (!auth.session) return <SignIn />;
    if (!auth.role) return <SignIn email={auth.email} noAccess onSignOut={auth.signOut} />;
    // The team never loads the books — the database would send none anyway.
    if (auth.role === 'viewer') {
      return <TeamView email={auth.email} staffName={auth.staffName} onSignOut={auth.signOut} />;
    }
  }
  return <Payroll auth={auth} />;
}

function Payroll({ auth }: { auth: ReturnType<typeof useAuth> }) {
  // Without Supabase configured the app is a local tool, and whoever opens it
  // owns their own copy — so everything is editable.
  const canEdit = cloudEnabled ? auth.canEdit : true;
  // Loans are the super admin's own ledger. The database shows each loan only
  // to the address that recorded it; the tab is not offered to anyone else.
  const canSeeLoans = cloudEnabled ? auth.isSuperAdmin : true;
  const [state, setState] = React.useState<AppState>(() => (cloudEnabled ? emptyState() : loadState() ?? emptyState()));
  // A saved state with nothing in it is not data — someone who opened the page
  // once before should still get the seed.
  const [hadSaved] = React.useState(() => {
    const saved = loadState();
    return !!saved?.periods?.some((p) => p.accounts.length || p.staff.length);
  });
  const [syncing, setSyncing] = React.useState(cloudEnabled);
  // Opens on the open month's summary: most visits are to find out where a month
  // stands, not to read the history or type into the ledger.
  const [view, setView] = React.useState<View>('month');
  const [tab, setTab] = React.useState<Tab>('overview');
  const openMonth = (id: string) => {
    setState((s) => ({ ...s, activePeriodId: id }));
    setView('month');
  };
  const [toast, setToast] = React.useState('');
  const newerVersion = useNewerVersion();

  /** One step back, and then another. Every change that touches the books
   *  records the state it replaced, so it can be put back exactly.
   *
   *  A burst of the same kind of change — typing into one box — collapses into a
   *  single step, or undo would walk back through the letters of a name one at a
   *  time. The history lives only as long as the page is open: it is a way out of
   *  a mistake just made, not a record of the month. */
  const past = React.useRef<{ state: AppState; label: string }[]>([]);
  const latest = React.useRef(state);
  const lastAt = React.useRef(0);
  const [undoable, setUndoable] = React.useState<string | null>(null);
  // Kept in step before anything else can run, so a save fired straight after a
  // keystroke sends the month with that keystroke in it.
  React.useLayoutEffect(() => { latest.current = state; }, [state]);

  /** What this page holds that the database may not have yet, month by month.
   *
   *  Every save comes straight back as a live change, and the months are then
   *  read again. While a month has an edit waiting to go, a save on its way, or
   *  a save the database refused, this page's copy is the newer one — and a
   *  read that was asked for before the last save landed answers with what the
   *  database held before it. Putting either over the page would undo what was
   *  just typed, so the page's copy of such a month stands. */
  const unsaved = React.useRef(new Set<string>());
  const saving = React.useRef(new Map<string, number>());
  const refused = React.useRef(new Set<string>());
  const touchedAt = React.useRef(new Map<string, number>());
  const touch = (id: string) => touchedAt.current.set(id, performance.now());
  const pageCopyStands = (id: string, readAskedAt: number) =>
    unsaved.current.has(id)
    || (saving.current.get(id) ?? 0) > 0
    || refused.current.has(id)
    || (touchedAt.current.get(id) ?? Number.NEGATIVE_INFINITY) >= readAskedAt;

  /** Send something to the database, marking the months it carries as in flight
   *  until it has been answered. */
  const sending = async <T,>(ids: string[], send: () => Promise<T>): Promise<T> => {
    for (const id of ids) { saving.current.set(id, (saving.current.get(id) ?? 0) + 1); touch(id); }
    try {
      return await send();
    } finally {
      for (const id of ids) {
        const left = (saving.current.get(id) ?? 1) - 1;
        if (left > 0) saving.current.set(id, left); else saving.current.delete(id);
        touch(id);
      }
    }
  };

  /** Write every month edited here since the last write — each on its own, so
   *  moving to another month mid-edit never leaves the first one behind, and a
   *  month the database refused is tried again with the next. */
  const flushTimer = React.useRef<number | undefined>(undefined);
  const flush = React.useCallback(async () => {
    window.clearTimeout(flushTimer.current);
    flushTimer.current = undefined;
    const ids = [...new Set([...unsaved.current, ...refused.current])];
    unsaved.current.clear();
    const months = ids
      .map((id) => latest.current.periods.find((p) => p.id === id))
      .filter((p): p is Period => !!p);
    await Promise.all(months.map(async (p) => {
      const { error, warning } = await sending([p.id], () => cloud.savePeriod(p));
      if (error) { refused.current.add(p.id); setToast(`Not saved: ${error}`); return; }
      refused.current.delete(p.id);
      if (warning) setToast(warning);
    }));
  }, []);
  const saveSoon = (id: string) => {
    unsaved.current.add(id);
    touch(id);
    window.clearTimeout(flushTimer.current);
    flushTimer.current = window.setTimeout(() => { void flush(); }, 600);
  };

  // A tab put away, or closed, sends what is waiting rather than dropping it —
  // and a page closed mid-save asks first.
  React.useEffect(() => {
    if (!cloudEnabled) return;
    const sendNow = () => { if (unsaved.current.size) void flush(); };
    const onHidden = () => { if (document.visibilityState === 'hidden') sendNow(); };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!unsaved.current.size && !saving.current.size) return;
      sendNow();
      e.preventDefault();
      e.returnValue = '';
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', sendNow);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', sendNow);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [flush]);

  const remember = (label: string) => {
    const now = Date.now();
    const top = past.current[past.current.length - 1];
    const sameBurst = top && top.label === label && now - lastAt.current < 1200;
    if (!sameBurst) {
      past.current.push({ state: latest.current, label });
      if (past.current.length > 50) past.current.shift();
    }
    lastAt.current = now;
    setUndoable(past.current[past.current.length - 1]?.label ?? null);
  };

  const undo = async () => {
    const step = past.current.pop();
    if (!step) return;
    setState(step.state);
    latest.current = step.state;
    lastAt.current = 0;
    setUndoable(past.current[past.current.length - 1]?.label ?? null);
    setToast(`Undid ${step.label}`);
    if (cloudEnabled) {
      const ids = step.state.periods.map((p) => p.id);
      ids.forEach((id) => unsaved.current.delete(id));
      const { error } = await sending(ids, () => cloud.uploadPeriods(step.state.periods));
      if (error) setToast(`Undone here, but not shared: ${error}`);
    }
  };
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => { if (!cloudEnabled) saveState(state); }, [state]);

  // A fresh browser starts from seed.json when the deployment ships one, so the
  // app opens on real periods instead of an empty month. It is data, not code —
  // replace the file to change what a new visitor sees.
  React.useEffect(() => {
    if (cloudEnabled || hadSaved) return;
    let cancelled = false;
    fetch('./seed.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AppState | null) => {
        if (cancelled || !data?.periods?.length) return;
        setState(normalize(data));
        setToast(`Loaded ${data.periods.length} months`);
      })
      .catch(() => { /* no seed shipped — start empty */ });
    return () => { cancelled = true; };
  }, [hadSaved]);
  React.useEffect(() => {
    if (!canEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        // Leave the browser's own undo alone while someone is mid-edit in a box.
        const el = document.activeElement as HTMLElement | null;
        if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
        e.preventDefault();
        void undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  React.useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Shared books: read from the database, and follow anyone else's edits.
  const teamSynced = React.useRef(false);
  const reads = React.useRef(0);
  const reload = React.useCallback(async () => {
    const asked = ++reads.current;
    const askedAt = performance.now();
    const { periods, error } = await cloud.fetchPeriods();
    // A later read has been asked for since: this answer is already out of date.
    if (asked !== reads.current) return;
    if (error) { setToast(error); setSyncing(false); return; }
    setState((s) => {
      if (!periods.length) return s;
      // The database's copy of each month, except where this page's is newer —
      // which also keeps a month just added here, and keeps out one just deleted.
      const merged = [
        ...periods.filter((p) => !pageCopyStands(p.id, askedAt)),
        ...s.periods.filter((p) => pageCopyStands(p.id, askedAt)),
      ];
      return cloud.stateFrom(merged, s.activePeriodId);
    });
    setSyncing(false);
    // Once per visit, bring the team's view of every month up to date, so months
    // saved before the team existed show up for them too.
    if (canEdit && !teamSynced.current && periods.length) {
      teamSynced.current = true;
      const { error: teamError } = await cloud.syncTeamPay(periods);
      if (teamError) setToast(`The team's view of their pay was not updated: ${teamError}`);
    }
  }, [canEdit]);

  React.useEffect(() => {
    if (!cloudEnabled) return;
    void reload();
    // A save of several months arrives as several changes: read once for them.
    let timer: number | undefined;
    const stop = cloud.watchPeriods(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void reload(); }, 150);
    });
    return () => { window.clearTimeout(timer); stop(); };
  }, [reload]);

  const period = state.periods.find((p) => p.id === state.activePeriodId) ?? state.periods[0];
  /** Everybody on the payroll in any month, once each, by name. */
  const payrollPeople = React.useMemo(() => [...new Map(state.periods.flatMap((p) => p.staff)
    .filter((m) => m.name.trim())
    .map((m) => [m.name.trim().toLowerCase(), m.name.trim()])).values()]
    .sort((a, b) => a.localeCompare(b)), [state.periods]);
  // What the month before still had to send, offered to this one.
  const carry = React.useMemo(() => carryFor(state.periods, period), [period, state.periods]);
  const result = React.useMemo(() => computePeriod(period, carry), [period, carry]);

  /** Edit the active period through a draft copy, keeping state immutable.
   *  Shared edits are written back once the typing pauses, so typing does not
   *  become a write per keystroke. */
  const update = (fn: (p: Period) => void) => {
    if (!canEdit) return;
    remember('that change');
    const id = period.id;
    setState((s) => ({
      ...s,
      periods: s.periods.map((p) => {
        if (p.id !== id) return p;
        const draft = clone(p);
        fn(draft);
        return draft;
      }),
    }));
    if (cloudEnabled) saveSoon(id);
  };

  const addPeriod = async () => {
    remember('starting a month');
    const p = period.accounts.length ? rollForward(period) : newPeriod(defaultLabel(), period.usdToPkr);
    setState((s) => ({ ...s, periods: [...s.periods, p], activePeriodId: p.id }));
    setToast(period.accounts.length ? `${p.label} started from ${period.label}` : `Created ${p.label}`);
    if (cloudEnabled) await sending([p.id], () => cloud.savePeriod(p));
  };

  const duplicatePeriod = async () => {
    remember('duplicating a month');
    const p = { ...clone(period), id: uid(), label: `${period.label} (copy)` };
    setState((s) => ({ ...s, periods: [...s.periods, p], activePeriodId: p.id }));
    setToast(`Duplicated ${period.label}`);
    if (cloudEnabled) await sending([p.id], () => cloud.savePeriod(p));
  };

  const deletePeriod = async () => {
    if (state.periods.length === 1) return;
    if (!confirm(`Delete ${period.label}?`)) return;
    remember('deleting a month');
    const removing = period.id;
    setState((s) => {
      const at = s.periods.findIndex((p) => p.id === period.id);
      const periods = s.periods.filter((p) => p.id !== period.id);
      // Land on the neighbour, not back at the top of the list.
      return { ...s, periods, activePeriodId: periods[Math.min(at, periods.length - 1)].id };
    });
    setToast('Month deleted');
    if (cloudEnabled) {
      unsaved.current.delete(removing);
      refused.current.delete(removing);
      const { error } = await sending([removing], () => cloud.deletePeriod(removing));
      if (error) setToast(`Not deleted: ${error}`);
    }
  };

  const onFile = async (file: File) => {
    try {
      if (file.name.endsWith('.json')) {
        const restored = normalize(JSON.parse(await file.text()) as AppState);
        if (!restored.periods?.length) throw new Error('no periods in that backup');
        remember('loading a backup');
        setState(restored);
        setToast(`Restored ${restored.periods.length} months from the backup`);
        if (cloudEnabled) {
          const { error } = await sending(restored.periods.map((p) => p.id), () => cloud.uploadPeriods(restored.periods));
          if (error) setToast(`Restored locally, but not shared: ${error}`);
        }
        return;
      }
      const periods = await importWorkbook(file);
      if (!periods.length) { setToast('That file has no payroll months in it'); return; }
      remember('loading a sheet');
      setState((s) => ({
        ...s,
        // An untouched starter period is scaffolding, not data — drop it once
        // real periods arrive.
        periods: [...s.periods.filter((p) => p.accounts.length || p.staff.length), ...periods],
        activePeriodId: periods[periods.length - 1].id,
      }));
      setToast(`Loaded ${periods.length} month${periods.length > 1 ? 's' : ''}`);
      if (cloudEnabled) {
        const { error } = await sending(periods.map((p) => p.id), () => cloud.uploadPeriods(periods));
        setToast(error ? `Loaded, but not shared: ${error}` : `Loaded ${periods.length} months — everyone with access can see them`);
      }
    } catch (e) {
      setToast(`Could not read that file: ${(e as Error).message}`);
    }
  };

  /** Marking somebody's wages as settled locally is a standing arrangement, not a
   *  monthly decision — this applies the current period's marks to every period,
   *  matching people by name. */
  const applyPaidHereEverywhere = async () => {
    const names = new Set(
      period.staff.filter((m) => m.retained).map((m) => m.name.trim().toLowerCase()),
    );
    if (!names.size) { setToast('Nobody is marked as paid here yet'); return; }
    remember('applying who you pay yourself');

    const changed: Period[] = [];
    setState((s) => ({
      ...s,
      periods: s.periods.map((p) => {
        if (!p.staff.some((m) => names.has(m.name.trim().toLowerCase()) && !m.retained)) return p;
        const draft = clone(p);
        draft.staff.forEach((m) => {
          if (names.has(m.name.trim().toLowerCase())) m.retained = true;
        });
        changed.push(draft);
        return draft;
      }),
    }));

    const who = [...names].join(', ');
    if (cloudEnabled && changed.length) {
      const { error } = await sending(changed.map((p) => p.id), () => cloud.uploadPeriods(changed));
      setToast(error ? `Applied locally, not shared: ${error}` : `${who} marked as paid here in ${changed.length} more periods`);
    } else {
      setToast(changed.length ? `${who} marked as paid here in ${changed.length} more periods` : 'Already applied everywhere');
    }
  };

  const backup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'cko-pm-payroll-backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
    setToast('Backup downloaded');
  };

  const exportExcel = () => {
    exportWorkbook(state.periods, 'CKO PM Payroll.xlsx');
    setToast(`Downloaded ${state.periods.length} months as Excel`);
  };

  return (
    <AccessContext.Provider value={canEdit}>
    <div className="app">
      <aside className="rail">
        <div className="wordmark">
          <Mark />
          <div>
            <b>CKO PM Payroll</b>
            <span>payroll ledger</span>
          </div>
        </div>

        <nav className="rail-nav">
          <button className={`rail-link${view === 'dashboard' ? ' active' : ''}`}
            onClick={() => setView('dashboard')}>Dashboard</button>
          {canSeeLoans && (
            <button className={`rail-link sub${view === 'loans' ? ' active' : ''}`}
              onClick={() => setView('loans')}>Loans</button>
          )}
          <button className={`rail-link${view === 'settings' ? ' active' : ''}`}
            onClick={() => setView('settings')}>Settings</button>
        </nav>

        <div className="rail-label">Months</div>
        <nav className="period-list">
          {state.periods.map((p, i) => {
            const r = computePeriod(p);
            const year = p.label.match(/\d{4}/)?.[0];
            const previousYear = state.periods[i - 1]?.label.match(/\d{4}/)?.[0];
            return (
              <React.Fragment key={p.id}>
                {year && year !== previousYear && <div className="year-mark">{year}</div>}
                <button
                  className={`period${view === 'month' && p.id === period.id ? ' active' : ''}`}
                  onClick={() => openMonth(p.id)}
                >
                  <span>
                    {p.visibility === 'private' && <span className="seen-dot" title="Only you can see this month">•</span>}
                    {p.label.replace(/\s*\d{4}$/, '').replace(/^PM - /, '')}
                  </span>
                  <span className="period-sum">{r.totals.earnedUsd ? fmtUsd(r.totals.earnedUsd) : '—'}</span>
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="rail-actions">
          {canEdit && <button className="btn wide primary" onClick={addPeriod}>Start a new month</button>}
          <input ref={fileRef} id="import-file" type="file" accept=".xlsx,.xls,.csv,.json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
          <button className="btn wide" onClick={exportExcel}>Download as Excel</button>
        </div>

        {cloudEnabled ? (
          <div className="rail-foot who">
            <div className="who-email">{auth.email}</div>
            <div className="who-role">
              <span className={`role role-${auth.role}`}>{roleLabel(auth.role)}</span>
              {syncing && <span className="syncing"> · loading…</span>}
            </div>
            <button className="link" onClick={auth.signOut}>Sign out</button>
            <div className="build" title="Which version of the app this is">version {__BUILD__}</div>
          </div>
        ) : (
          <div className="rail-foot">
            Saved in this browser only. Download a backup before switching devices.
            <div className="build" title="Which version of the app this is">version {__BUILD__}</div>
          </div>
        )}
      </aside>

      <main className="main">
        {newerVersion && (
          <div className="update-banner" role="status">
            <span><b>A newer version of the app is ready.</b> This page is running an older one.</span>
            <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
          </div>
        )}

        {!cloudEnabled && (
          <div className="mode-banner">
            <b>Local mode — no sign-in, nothing shared.</b> Everything here lives in this
            browser only, and anyone who opens this page sees it. To share it with
            other people, set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> and rebuild.
          </div>
        )}

        {view === 'dashboard' && (
          <>
            <header className="head">
              <h1 className="view-name">Dashboard</h1>
              <span className="hint">every month together — nothing here belongs to one month</span>
              <div className="spacer" />
              <button className="btn" onClick={() => setView('month')}>Open {period.label}</button>
            </header>
            <div className="sheet">
              <Analytics periods={state.periods} onPick={openMonth} />
            </div>
          </>
        )}

        {view === 'loans' && canSeeLoans && (
          <>
            <header className="head">
              <h1 className="view-name">Loans</h1>
              <span className="hint">only you can see these — they belong to no month and change no month's figures</span>
              <div className="spacer" />
              <button className="btn" onClick={() => setView('month')}>Back to {period.label}</button>
            </header>
            <div className="sheet">
              <Loans people={payrollPeople} />
            </div>
          </>
        )}

        {view === 'settings' && (
          <>
            <header className="head">
              <h1 className="view-name">Settings</h1>
              <div className="spacer" />
              <button className="btn" onClick={() => setView('month')}>Back to {period.label}</button>
            </header>
            <div className="sheet">
              <div className="overview">
                <section className="panel">
                  <div className="panel-head"><h2>The books</h2></div>
                  <div className="settings-actions">
                    {canEdit && (
                      <button className="btn wide" onClick={() => fileRef.current?.click()}>
                        Load a sheet
                      </button>
                    )}
                    <p className="settings-note">
                      An Excel mastersheet or a backup file. Months in it are added to the ones
                      already here.
                    </p>
                    <button className="btn wide" onClick={backup}>Save a backup</button>
                    <p className="settings-note">
                      Every month, as one file. Keep one before switching devices.
                    </p>
                  </div>
                </section>

                {auth.isSuperAdmin && (
                  <div className="span-2">
                    <People me={auth.email} onChanged={auth.refreshRole} people={payrollPeople} />
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {view === 'month' && (
          <>
            <header className="head">
              <input className="period-name" value={period.label} aria-label="Period name"
                onChange={(e) => update((d) => { d.label = e.target.value; })} />
              <div className="rate-field">
                <label htmlFor="usd-pkr">$1 =</label>
                <NumberInput id="usd-pkr" value={period.usdToPkr} width={62}
                  onChange={(v) => update((d) => { d.usdToPkr = v; })} />
                <span className="tag">PKR</span>
              </div>
              <label className="rate-field" htmlFor="time-format">
                <span>Time written as</span>
                <select id="time-format" className="cell-input" value={period.timeFormat}
                  disabled={!canEdit}
                  onChange={(e) => update((d) => { d.timeFormat = e.target.value as Period['timeFormat']; })}>
                  <option value="hm">12.20 = 12 hours 20 minutes</option>
                  <option value="decimal">12.20 = 12.2 hours</option>
                </select>
              </label>
              {canEdit && (
                <label className="rate-field" htmlFor="visibility"
                  title="Who can open this month. The database enforces it — a hidden month is not sent to anyone else.">
                  <span>Seen by</span>
                  <select id="visibility" className={`cell-input seen seen-${period.visibility ?? 'core'}`}
                    value={period.visibility ?? 'core'}
                    onChange={(e) => update((d) => { d.visibility = e.target.value as Period['visibility']; })}>
                    {/* Hiding a month is an administrator's decision, and the
                        database refuses it from anyone else — so it is not
                        offered to anyone else either. It stays listed for a
                        month that is already hidden, or the box would silently
                        misdescribe what it is looking at. */}
                    {(auth.isSuperAdmin || !cloudEnabled || period.visibility === 'private') && (
                      <option value="private">Only me</option>
                    )}
                    <option value="core">Core — admins only</option>
                    <option value="public">Team — each sees their own pay</option>
                  </select>
                </label>
              )}
              {!canEdit && (
                <span className={`seen-badge seen-${period.visibility ?? 'core'}`}>
                  {period.visibility === 'public' ? 'Shared with everyone' : 'Shared with the core team'}
                </span>
              )}
              <div className="spacer" />
              {canEdit ? (
                <>
                  {undoable && (
                    <button className="btn undo" onClick={undo} title={`Undo ${undoable} — Ctrl+Z`}>
                      ↩ Undo {undoable}
                    </button>
                  )}
                  <button className="btn" onClick={duplicatePeriod}>Duplicate</button>
                  <button className="btn" onClick={deletePeriod} disabled={state.periods.length === 1}>Delete</button>
                </>
              ) : (
                <span className="readonly-badge">You can look, not change</span>
              )}
            </header>

            <dl className="figures">
              <Figure label="Money earned" value={fmtUsd(result.totals.earnedUsd)} sub={fmtPkr(result.totals.earnedPkr)} />
              <Figure label="Received so far" value={fmtUsd(result.totals.receivedUsd)}
                sub={result.totals.outstandingUsd > 0.005
                  ? `${fmtUsd(result.totals.outstandingUsd)} still out`
                  : 'all in'} />
              <Figure label="The team's share" value={fmtPkr(result.totals.freelancerPkr)} sub={fmtUsd(result.totals.freelancerUsd)} />
              <Figure label="The company's share" value={fmtPkr(result.totals.companyPkr)} sub={fmtUsd(result.totals.companyUsd)} />
              <Figure label="Total to pay out" value={fmtPkr(result.ledger.transferablePkr)}
                sub={`${period.staff.length} people · ${period.accounts.length} clients`} />
              <Figure label="Left to send" value={fmtPkr(result.ledger.remainingPkr)}
                sub={`of ${fmtPkr(result.ledger.receivedPkr)} received`}
                lead negative={negativePkr(result.ledger.remainingPkr)} />
            </dl>

            {result.warnings.length > 0 && (
              <ul className="notices">
                {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            )}

            <nav className="tabs">
              {([
                ['overview', 'Summary'],
                ['revenue', 'Revenue'],
                ['division', 'Payrolls'],
                ['payouts', 'Distributions'],
              ] as const).map(([id, label]) => (
                <button key={id} className={`tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id as Tab)}>
                  {label}
                </button>
              ))}
            </nav>

            <div className="sheet">
              {tab === 'overview' && <Overview periods={state.periods} period={period} result={result} />}
              {tab === 'revenue' && (
                <AccountsTable period={period} periods={state.periods} result={result}
                  update={update} timeFormat={period.timeFormat} />
              )}
              {tab === 'division' && (
                <DivisionMatrix period={period} result={result} update={update}
                  onApplyPaidHereEverywhere={applyPaidHereEverywhere} />
              )}
              {tab === 'payouts' && <Ledger period={period} result={result} update={update} carry={carry} />}
            </div>
          </>
        )}
      </main>

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
    </AccessContext.Provider>
  );
}

const roleLabel = roleName;

function Figure({ label, value, sub, lead, negative }: {
  label: string; value: string; sub?: string; lead?: boolean; negative?: boolean;
}) {
  return (
    <div className={`figure${lead ? ' lead' : ''}${negative ? ' negative' : ''}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {sub && <small>{sub}</small>}
    </div>
  );
}
