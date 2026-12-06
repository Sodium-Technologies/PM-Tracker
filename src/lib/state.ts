import type { Account, AppState, Period, StaffMember } from './types';
import { nextCycle } from './cycle';

export const uid = () => Math.random().toString(36).slice(2, 10);

const STORAGE_KEY = 'pm-payroll-state-v1';

export function newAccount(partial: Partial<Account> = {}): Account {
  return {
    id: uid(),
    name: 'New account',
    owner: '',
    currency: 'USD',
    rate: 0,
    paidDirect: false,
    entries: [0],
    feeKind: 'pct',
    feePct: 0,
    feeFlat: 0,
    bonus: 0,
    adjustmentUsd: 0,
    freelancerPct: 70,
    status: 'Pending',
    receivedAmount: null,
    aliases: [],
    cycleStart: '',
    cycleEnd: '',
    bonusIds: [],
    notes: '',
    ...partial,
  };
}

export function newStaff(partial: Partial<StaffMember> = {}): StaffMember {
  return { id: uid(), name: 'New member', shares: {}, adjustmentPkr: 0, retained: false, advancePkr: 0, notes: '', ...partial };
}

export function newPeriod(label: string, usdToPkr = 280): Period {
  return {
    id: uid(), label, usdToPkr,
    // A month started here is typed by hand, on a timesheet's terms.
    timeFormat: 'hm',
    accounts: [], staff: [], reimbursements: [], otherPayables: [], withheld: [],
    localWages: [], transfers: [], visibility: 'core', ignoredProjects: [],
  };
}

/** Next month label after e.g. "August 2026". Falls back to a generic label. */
export function nextLabel(label: string): string {
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const m = label.match(/([A-Za-z]+)\s+(\d{4})/);
  if (!m) return `${label} (copy)`;
  const i = months.findIndex((x) => x.toLowerCase() === m[1].toLowerCase());
  if (i < 0) return `${label} (copy)`;
  const year = Number(m[2]) + (i === 11 ? 1 : 0);
  return `${months[(i + 1) % 12]} ${year}`;
}

/** Clone a period forward: keeps accounts, staff and every split, clears the
 *  variable inputs (time entries, one-off adjustments, transfers). */
export function rollForward(period: Period, label?: string): Period {
  const idMap: Record<string, string> = {};
  const accounts = period.accounts.map((a) => {
    const id = uid();
    idMap[a.id] = id;
    // Last month's money is last month's; a fresh month has realised nothing.
    // The billing cycle moves on by a month, on the client's own calendar.
    const cycle = nextCycle(a.cycleStart ?? '', a.cycleEnd ?? '');
    return {
      ...a, id, entries: [0], bonus: 0, adjustmentUsd: 0, status: 'Pending', receivedAmount: null, notes: '',
      cycleStart: cycle.start, cycleEnd: cycle.end,
      // The adjustment starts again at nothing, and so do the bonuses in it.
      bonusIds: [],
    };
  });
  const staffIds: Record<string, string> = {};
  const staff = period.staff.map((s) => {
    const shares: Record<string, number> = {};
    for (const [oldId, v] of Object.entries(s.shares)) if (idMap[oldId]) shares[idMap[oldId]] = v;
    const id = uid();
    staffIds[s.id] = id;
    // What somebody took last month is last month's business.
    return { ...s, id, shares, adjustmentPkr: 0, advancePkr: 0 };
  });
  return {
    id: uid(),
    label: label || nextLabel(period.label),
    usdToPkr: period.usdToPkr,
    // The hours are cleared, so the new month can read them as a timesheet does
    // without changing the meaning of anything already entered.
    timeFormat: 'hm',
    // A month rolled forward keeps the last one's visibility: hiding January and
    // then finding February shared would be a nasty surprise.
    visibility: period.visibility ?? 'core',
    // What is none of this ledger's business this month is none of it next.
    ignoredProjects: [...(period.ignoredProjects ?? [])],
    // Whatever this month still had to send is settled in the next one.
    carryIn: true,
    accounts,
    staff,
    // A cost shared with someone stays shared with the same person.
    reimbursements: period.reimbursements.map((r) => ({
      ...r, id: uid(), staffId: r.staffId ? staffIds[r.staffId] ?? '' : r.staffId,
    })),
    otherPayables: period.otherPayables.map((x) => ({ ...x, id: uid(), amountPkr: 0 })),
    withheld: [],
    // A local wage is usually a standing arrangement — a salary, a fixed share —
    // so the amount carries forward with the label rather than resetting.
    localWages: period.localWages.map((x) => ({ ...x, id: uid() })),
    transfers: [],
  };
}

export function emptyState(): AppState {
  const p = newPeriod(defaultLabel());
  return { version: 1, activePeriodId: p.id, periods: [p] };
}

export function defaultLabel(d = new Date()): string {
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** Fill in anything a file or an older save predates, so loading never crashes
 *  on a missing list and imported data lands on a complete shape. */
export function normalize(state: AppState): AppState {
  for (const p of state.periods ?? []) {
    p.accounts ??= [];
    p.staff ??= [];
    p.reimbursements ??= [];
    p.otherPayables ??= [];
    p.withheld ??= [];
    p.localWages ??= [];
    p.transfers ??= [];
    p.timeFormat ??= 'decimal';
    p.visibility ??= 'core';
    p.ignoredProjects ??= [];
    for (const a of p.accounts) {
      a.currency ??= 'USD';
      a.paidDirect ??= false;
      a.entries = Array.isArray(a.entries) && a.entries.length ? a.entries : [0];
      a.feeKind = a.feeKind === 'flat' ? 'flat' : 'pct';
      a.feePct ??= 0;
      a.feeFlat ??= 0;
      a.bonus ??= 0;
      a.adjustmentUsd ??= 0;
      a.receivedAmount ??= null;
      a.aliases ??= [];
      a.freelancerPct ??= 70;
      a.cycleStart ??= '';
      a.cycleEnd ??= '';
      a.bonusIds ??= [];
    }
    for (const m of p.staff) {
      m.shares ??= {};
      m.adjustmentPkr ??= 0;
      m.retained ??= false;
      m.advancePkr ??= 0;
    }
  }
  if (!state.periods?.some((p) => p.id === state.activePeriodId))
    state.activePeriodId = state.periods?.[0]?.id ?? '';
  return state;
}

export function loadState(): AppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed?.periods?.length) return null;
    return normalize(parsed);
  } catch {
    return null;
  }
}

export function saveState(state: AppState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* quota or private mode — the app still works, it just won't remember */
  }
}
