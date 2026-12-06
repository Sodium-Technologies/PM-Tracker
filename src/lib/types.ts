/** Core data model. Everything is dynamic: periods, accounts, staff and splits
 *  are all user-defined at runtime — nothing about the roster is hard-coded. */

export type Currency = 'USD' | 'PKR';
export type { TimeFormat } from './time';

export interface Account {
  id: string;
  /** Client / project name, e.g. "Luxe", "DET Homes". */
  name: string;
  /** Who owns the account internally (the mastersheet "Account" column). */
  owner: string;
  /** Currency the rate and adjustments are stated in. Most accounts bill in USD;
   *  some are settled directly in PKR and never touch a conversion. */
  currency: Currency;
  /** Rate per unit of work — an hour, a lease, a month — in `currency`.
   *  A fixed amount is simply a rate with a single unit. */
  rate: number;
  /** Individual time entries (weeks, invoices, units). Summed to get hours/units. */
  entries: number[];
  /** How the fee is stated: a percentage of gross (`feePct`), or one flat amount
   *  for the month (`feeFlat`). Some clients are charged a fixed fee rather than
   *  a cut. Both numbers are kept, so switching back and forth loses neither. */
  feeKind: 'pct' | 'flat';
  /** Fee deduction withheld from gross, as a percentage (e.g. 1, 10, 15).
   *  Mirrors the "Fee Deduction" column in the mastersheet, which holds it as a
   *  fraction (0.15). Used when `feeKind` is 'pct'. */
  feePct: number;
  /** A flat fee for the month, in `currency`. Used when `feeKind` is 'flat', and
   *  only in a month that bills something — a quiet month owes no fee. */
  feeFlat: number;
  /** A bonus from the client this month, in `currency`, as the client paid it.
   *  A percentage fee takes its share of it as it does of the hours; a flat fee
   *  is not charged on it again. What is left is split like the rest of the
   *  account. Upwork bonuses read off a report arrive already net of Upwork's fee
   *  and go into the adjustment instead. */
  bonus: number;
  /** Free-form correction applied after the fee, in `currency`
   *  (refunds, bonuses, true-ups). */
  adjustmentUsd: number;
  /** Percentage of net revenue paid out to the freelancer pool (rest is company). */
  freelancerPct: number;
  status: string;
  /** What the client has actually sent, in `currency` — realised revenue, as
   *  opposed to what the work is estimated to be worth.
   *
   *  `null` means "follow the status", which is the ordinary case: an account
   *  marked received has realised its whole estimate, and one that has not is
   *  realising nothing yet. A number overrides that, for a part payment, a short
   *  payment, or money in before the month is closed. */
  receivedAmount: number | null;
  /** Other names this client goes by — Upwork's client team, say, which rarely
   *  matches what the books call it. Recorded the first time somebody maps a
   *  week onto this client, so the same week never has to be mapped twice. */
  aliases: string[];
  /** The client pays the company's account directly, so this money never passes
   *  through the person keeping the books and is not theirs to send on. */
  paidDirect: boolean;
  /** The billing cycle this month's figures cover, as `YYYY-MM-DD`; '' when not
   *  set. Clients bill on their own calendars — the 1st to the 30th, the 15th to
   *  the 14th, Upwork's Monday-to-Sunday weeks — so the payroll month alone does
   *  not say which days of work a figure is for. */
  cycleStart: string;
  cycleEnd: string;
  /** Upwork bonuses already added to this month's adjustment, by transaction
   *  id — so importing the same report again never counts a bonus twice. */
  bonusIds: string[];
  notes: string;
}

export interface StaffMember {
  id: string;
  name: string;
  /** accountId -> share of that account's freelancer pool, 0..1 */
  shares: Record<string, number>;
  /** Manual PKR correction on this person's pay (settling something between two
   *  people, a deduction agreed off-sheet). Can be negative. */
  adjustmentPkr: number;
  /** Pay that stays where it is instead of being remitted — it is still owed to
   *  the person, but it is not part of the money that has to be sent. */
  /** This person's pay is settled where the books are kept, not remitted — the
   *  administrator hands it over locally. It is still pay, and still recorded;
   *  it simply never travels. */
  retained: boolean;
  /** Money this person has already taken this month, in PKR.
   *
   *  It comes off their own pay first — an advance on the salary, not extra.
   *  Only what exceeds their pay for the month is a draw: money taken beyond
   *  what they earned, which the books have to account for separately. */
  advancePkr: number;
  notes: string;
}

/** Expenses already paid from the receiving side (subscriptions, advances).
 *  They reduce what still has to be remitted. */
export interface Reimbursement {
  id: string;
  label: string;
  /** the whole cost, whoever bears it */
  amountUsd: number;
  /** A cost shared with a team member — Upwork Connects, say, where the split
   *  is worked out elsewhere: who pays a part, and how much of it, in USD. That
   *  part comes off their pay; the company bears the rest. */
  staffId?: string;
  staffUsd?: number;
}

/** A free-form PKR line: money owed on top of the division (otherPayables),
 *  or money deliberately held back this period (withheld). */
export interface LineItem {
  id: string;
  label: string;
  amountPkr: number;
}

export interface Transfer {
  id: string;
  label: string;
  amountPkr: number;
  date: string;
}

/** Who may open a month.
 *
 *  - `private`  only the address that created it
 *  - `core`     administrators and editors
 *  - `public`   everyone with access
 *
 *  The database decides this, not the page: a private month is never returned
 *  to anyone else, so hiding it is real rather than cosmetic. */
export type Visibility = 'private' | 'core' | 'public';

export interface Period {
  id: string;
  /** e.g. "August 2026" */
  label: string;
  usdToPkr: number;
  /** How to read the time column: 'hm' means 12.20 is 12 hours 20 minutes,
   *  'decimal' means it is 12.2 hours. Imported months keep 'decimal', which is
   *  what the spreadsheet they came from meant. */
  timeFormat: import('./time').TimeFormat;
  accounts: Account[];
  staff: StaffMember[];
  reimbursements: Reimbursement[];
  /** Payables outside the division matrix (e.g. an outside contractor). */
  otherPayables: LineItem[];
  /** Amounts kept back this period rather than remitted. */
  withheld: LineItem[];
  /** Wages drawn where the books are kept — a salary, a share taken in person,
   *  a top-up. Recorded as paid, and deducted from what must be remitted. */
  localWages: LineItem[];
  transfers: Transfer[];
  /** Defaults to `core` — shared with the people who run the books. */
  visibility: Visibility;
  /** Projects on an imported report that are none of this ledger's business —
   *  another client's contract, a personal one. Recorded once and honoured in
   *  every month, so the same line never has to be dismissed twice. */
  ignoredProjects: string[];
  /** Bring the month before's "left to send" into this one, so money still
   *  owed from it (a client who paid late, a shortfall) or sent beyond it is
   *  settled here rather than lost. Off for months made before this existed. */
  carryIn?: boolean;
}

export interface AppState {
  version: 1;
  activePeriodId: string;
  periods: Period[];
}

export const STATUS_OPTIONS = ['Pending', 'Invoiced', 'Received', 'Not Received', 'On Hold'];
