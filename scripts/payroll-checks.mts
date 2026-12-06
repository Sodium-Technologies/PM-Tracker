/**
 * The payroll worked by hand, and checked against the app's own arithmetic.
 *
 *   npx tsx scripts/payroll-checks.mts
 *
 * One made-up month with every kind of line the books carry: a percentage fee,
 * a flat fee, a client bonus, an adjustment, a client settled in PKR who pays
 * the company directly, an advance, a draw, someone paid here, other payables,
 * reimbursements, money held back and transfers. Every expected figure below
 * was worked out by hand — the working is in the comments — not by the app.
 */
import { carryFor, computePeriod } from '../src/lib/calc';
import { newAccount, newPeriod, newStaff, rollForward } from '../src/lib/state';

let bad = 0;
const is = (label: string, got: number, want: number) => {
  const ok = Math.abs(got - want) < 0.005;
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — got ${got}, wanted ${want}`}`);
};

const p = newPeriod('October 2026', 280);
p.timeFormat = 'decimal';
const luxe = newAccount({
  id: 'luxe', name: 'Luxe', currency: 'USD', rate: 10, entries: [20, 20], feePct: 10, bonus: 100,
  freelancerPct: 70, status: 'Received',
});
const det = newAccount({
  id: 'det', name: 'DET', currency: 'USD', rate: 8, entries: [50], feeKind: 'flat', feeFlat: 20,
  adjustmentUsd: -30, freelancerPct: 60, status: 'Pending', receivedAmount: 200,
});
const local = newAccount({
  id: 'local', name: 'Local', currency: 'PKR', rate: 1000, entries: [30], freelancerPct: 50,
  status: 'Received', paidDirect: true,
});
p.accounts = [luxe, det, local];
p.staff = [
  newStaff({ id: 'ali', name: 'Ali', shares: { luxe: 0.5, det: 1 }, adjustmentPkr: 5000, advancePkr: 40000 }),
  newStaff({ id: 'sara', name: 'Sara', shares: { luxe: 0.5, local: 1 }, advancePkr: 70000, retained: true }),
];
p.otherPayables = [{ id: 'o', label: 'Someone outside the matrix', amountPkr: 5000 }];
p.reimbursements = [{ id: 'r', label: 'Software', amountUsd: 10 }];
p.localWages = [{ id: 'w', label: 'Office help', amountPkr: 3000 }];
p.withheld = [{ id: 'h', label: 'Held back', amountPkr: 4000 }];
p.transfers = [{ id: 't', label: 'Sent', date: '2026-10-20', amountPkr: 50000 }];

const r = computePeriod(p);
const acc = (id: string) => r.accounts.find((a) => a.account.id === id)!;
const who = (id: string) => r.staff.find((s) => s.staff.id === id)!;

// Luxe: 40 h × $10 = $400; bonus $100; before fee $500; 10% fee = $50; earned $450.
// Team 70% = $315 = PKR 88,200; company $135 = PKR 37,800.
is('Luxe before fee, the hours and the bonus', acc('luxe').grossUsd, 500);
is('Luxe bonus', acc('luxe').bonusUsd, 100);
is('Luxe fee, on the hours and the bonus', acc('luxe').feeUsd, 50);
is('Luxe estimated', acc('luxe').earnedUsd, 450);
is('Luxe team share, PKR', acc('luxe').freelancerPkr, 88200);
// The bonus's own part: $100 less its 10% fee = $90 = PKR 25,200; the team's 70% = PKR 17,640.
is('Luxe in PKR includes the bonus after its fee', acc('luxe').bonusPkr, 25200);
is('Luxe team share includes 70% of it', acc('luxe').bonusFreelancerPkr, 17640);
is('without the bonus, in PKR would be 40 h only', acc('luxe').earnedPkr - acc('luxe').bonusPkr, 100800);
is('Luxe company share, PKR', acc('luxe').companyPkr, 37800);

// DET: 50 h × $8 = $400; flat fee $20; adjustment −$30; earned $350.
// Team 60% = $210 = PKR 58,800; company $140 = PKR 39,200.
is('DET before fee', acc('det').grossUsd, 400);
is('DET fee, flat', acc('det').feeUsd, 20);
is('DET estimated', acc('det').earnedUsd, 350);
is('DET team share, PKR', acc('det').freelancerPkr, 58800);
is('DET company share, PKR', acc('det').companyPkr, 39200);
is('DET received, part payment of $200', acc('det').receivedPkr, 56000);
is('DET still to come in', acc('det').outstandingUsd, 150);

// Local: PKR 1,000 × 30 = PKR 30,000, no fee, never converted.
// Team 50% = PKR 15,000; company PKR 15,000.
is('Local estimated, PKR', acc('local').earnedPkr, 30000);
is('Local team share, PKR', acc('local').freelancerPkr, 15000);

// Ali: half of Luxe 44,100 + all of DET 58,800 = 102,900; + 5,000 adjustment
// = 107,900. Took 40,000: all of it an advance, 67,900 still owed, nothing a draw.
// Not paid here, so only the 40,000 was handed over here.
is('Ali from Luxe', who('ali').byAccount.luxe, 44100);
is('Ali from DET', who('ali').byAccount.det, 58800);
is('Ali share of the matrix', who('ali').sharePkr, 102900);
is('Ali pay, with the adjustment', who('ali').payPkr, 107900);
is('Ali pay in USD', who('ali').payUsd, 107900 / 280);
is('Ali advance', who('ali').advanceAgainstPayPkr, 40000);
is('Ali draw', who('ali').drawPkr, 0);
is('Ali still owed', who('ali').stillOwedPkr, 67900);
is('Ali handed over here', who('ali').paidHerePkr, 40000);

// Sara: half of Luxe 44,100 + all of Local 15,000 = 59,100. Took 70,000:
// 59,100 against pay, 10,900 beyond it (a draw), nothing still owed. Paid
// here, so her whole pay plus the draw was handed over here: 70,000.
is('Sara pay', who('sara').payPkr, 59100);
is('Sara advance, capped at her pay', who('sara').advanceAgainstPayPkr, 59100);
is('Sara draw', who('sara').drawPkr, 10900);
is('Sara still owed', who('sara').stillOwedPkr, 0);
is('Sara handed over here', who('sara').paidHerePkr, 70000);

// The month: before fee 500 + 400 + PKR 30,000 (= $107.14…); less fees; plus adjustments.
is('the month before fee includes the bonus', r.totals.grossUsd, 900 + 30000 / 280);
is('the month estimated is before fee, less fees, plus adjustments',
  r.totals.earnedUsd, r.totals.grossUsd - r.totals.feeUsd - 30);

// The month.
// Team money 88,200 + 58,800 + 15,000 = 162,000, all of it shared out.
is('team money in the matrix', r.totals.freelancerPkr, 162000);
is('none of it unassigned', r.totals.unallocatedPkr, 0);
is('total pay', r.totals.staffPayPkr, 167000);
// Company 37,800 + 39,200 + 15,000 = 92,000.
is('company share', r.totals.companyPkr, 92000);
// Owed this month: pay 167,000 + other payables 5,000 + company 92,000.
is('to settle this month', r.ledger.transferablePkr, 264000);
// In hand: Luxe 126,000 + DET's 56,000; Local paid the company directly.
is('money in hand', r.ledger.receivedPkr, 182000);
is('paid straight to the company', r.ledger.directPkr, 30000);
// Out of it: reimbursement $10 = 2,800; handed over here 40,000 + 70,000 +
// 3,000 = 113,000; held back 4,000; sent 50,000.
is('reimbursements', r.ledger.reimbursementsPkr, 2800);
is('handed over here', r.ledger.localWagesPkr, 113000);
is('advances', r.ledger.advancesPkr, 99100);
is('draws', r.ledger.drawsPkr, 10900);
// 182,000 − 2,800 − 113,000 − 4,000 − 50,000 = 12,200.
is('left to send', r.ledger.remainingPkr, 12200);

// A cost shared with a team member: $15 of Connects, $6 of it Ali's part.
// The whole $15 (PKR 4,200) is spent on this side; Ali's $6 (PKR 1,680) comes
// off his pay: 107,900 − 1,680 = 106,220, still owed 66,220; the company bears
// the other $9. Left to send: 182,000 − (2,800 + 4,200) − 113,000 − 4,000 −
// 50,000 = 8,000.
const shared = computePeriod({
  ...p, reimbursements: [...p.reimbursements, { id: 'c', label: 'Connects', amountUsd: 15, staffId: 'ali', staffUsd: 6 }],
});
const ali2 = shared.staff.find((x) => x.staff.id === 'ali')!;
is('shared cost: Ali carries his part', ali2.costsPkr, 1680);
is('shared cost: taken off his pay', ali2.payPkr, 106220);
is('shared cost: still owed to Ali', ali2.stillOwedPkr, 66220);
is('shared cost: the whole cost is spent there', shared.ledger.reimbursementsPkr, 7000);
is('shared cost: left to send', shared.ledger.remainingPkr, 8000);
is("shared cost: the company's part is what's left of it", shared.ledger.transferablePkr, 264000 - 1680);
is('shared cost: Sara is untouched', shared.staff.find((x) => x.staff.id === 'sara')!.payPkr, 59100);
const next = rollForward({ ...p, reimbursements: [{ id: 'c', label: 'Connects', amountUsd: 15, staffId: 'ali', staffUsd: 6 }] });
const nextAli = next.staff.find((m) => m.name === 'Ali')!;
const kept = next.reimbursements[0].staffId === nextAli.id && next.reimbursements[0].staffUsd === 6;
if (!kept) bad++;
console.log(`${kept ? 'PASS' : 'FAIL'}  a new month keeps the cost shared with the same person`);

// Last month's left to send, brought into this one. October leaves 12,200 to
// send (above). November brings it in: its own left to send + 12,200.
const oct = { ...p, id: 'oct', label: 'October 2026' };
const novBase = { ...p, id: 'nov', label: 'November 2026' };
const novOwn = computePeriod(novBase).ledger.remainingPkr;
const carryNov = carryFor([oct, { ...novBase, carryIn: true }], { ...novBase, carryIn: true });
is('the month before is found by name, with its left to send', carryNov?.pkr ?? NaN, 12200);
is('brought in, it is added to this month', computePeriod({ ...novBase, carryIn: true }, carryNov).ledger.remainingPkr, novOwn + 12200);
is('not brought in, this month is untouched', computePeriod(novBase, carryNov).ledger.remainingPkr, novOwn);
// A chain: December brings in November, which brought in October.
const dec = { ...p, id: 'dec', label: 'December 2026', carryIn: true };
const chain = [oct, { ...novBase, carryIn: true }, dec];
is('a chain carries what each month brought in', carryFor(chain, dec)?.pkr ?? NaN, novOwn + 12200);
// Money sent beyond what was there comes off the next month.
const over = { ...p, id: 'o2', label: 'October 2026', transfers: [{ id: 't', label: 'Sent', date: '', amountPkr: 70000 }] };
is('an overpayment carries as a negative', carryFor([over, novBase], novBase)?.pkr ?? NaN, 12200 - 20000);
is('the first month has nothing to bring in', carryFor([oct], oct) === null ? 0 : 1, 0);
// Money sent with no client payment recorded yet: warned about — unless what
// was sent is last month's money, brought in.
const unpaid = { ...p, id: 'jan', label: 'January 2027', reimbursements: [], localWages: [], withheld: [],
  accounts: p.accounts.map((x) => ({ ...x, status: 'Pending', receivedAmount: null })),
  staff: p.staff.map((m) => ({ ...m, retained: false, advancePkr: 0 })),
  transfers: [{ id: 't', label: 'Sent', date: '', amountPkr: 10000 }] };
const warnText = computePeriod(unpaid).warnings.find((w) => /no client payment is recorded/.test(w)) ?? '';
const warnOk = /Received column on the Revenue tab/.test(warnText) && !/tick Received/.test(warnText);
if (!warnOk) bad++;
console.log(`${warnOk ? 'PASS' : 'FAIL'}  money sent with nothing received says to type it in the Received column`);
const covered = computePeriod({ ...unpaid, carryIn: true }, { fromLabel: 'December 2026', pkr: 10000 });
const quiet = !covered.warnings.some((w) => /no client payment is recorded/.test(w));
if (!quiet) bad++;
console.log(`${quiet ? 'PASS' : 'FAIL'}  no warning when what was sent was last month's money, brought in`);

const rolled = rollForward(p);
if (rolled.carryIn !== true) bad++;
console.log(`${rolled.carryIn === true ? 'PASS' : 'FAIL'}  a month started from another brings its left to send in`);

// Shares that do not reach 100% leave money with nobody, and say so.
const short = computePeriod({ ...p, staff: [newStaff({ name: 'Only', shares: { luxe: 0.5 } })] });
is('half of Luxe unassigned', short.totals.unallocatedPkr, 162000 - 44100);
const warned = short.warnings.some((w) => /Luxe: the shares add up to 50%/.test(w));
if (!warned) bad++;
console.log(`${warned ? 'PASS' : 'FAIL'}  shares short of 100% are warned about`);

// Taking exactly the month's pay is an advance, not a fraction-of-a-rupee draw.
const exact = computePeriod({ ...p, staff: [newStaff({ name: 'Exact', shares: { luxe: 1 / 3 }, advancePkr: 29400 })] });
is('taking exactly the pay is no draw', exact.staff[0].drawPkr, 0);
is('and nothing is still owed', Math.round(exact.staff[0].stillOwedPkr), 0);

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
