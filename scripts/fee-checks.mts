/**
 * A fee is a percentage of the amount before fee, or a flat amount for the
 * month in the account's own currency.
 *
 *   npx tsx scripts/fee-checks.mts
 */
import { accountFee, computeAccount, computePeriod } from '../src/lib/calc';
import { newAccount, newPeriod, normalize, rollForward } from '../src/lib/state';
import type { AppState } from '../src/lib/types';

let bad = 0;
const is = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`}`);
};
const near = (n: number) => Math.round(n * 100) / 100;

// The fee on its own.
is('a percentage fee is a share of gross', accountFee({ feeKind: 'pct', feePct: 10, feeFlat: 50 }, 400), 40);
is('a flat fee is the amount, whatever the gross', accountFee({ feeKind: 'flat', feePct: 10, feeFlat: 50 }, 400), 50);
is('a flat fee is owed only in a month that bills something', accountFee({ feeKind: 'flat', feePct: 10, feeFlat: 50 }, 0), 0);
is('a percentage of nothing is nothing', accountFee({ feeKind: 'pct', feePct: 10, feeFlat: 0 }, 0), 0);

// Through the account, in USD: 40 h at $10 is $400.
const usd = newAccount({ rate: 10, entries: [20, 20], feeKind: 'flat', feeFlat: 50, freelancerPct: 70 });
const r = computeAccount(usd, [], 280, 'decimal');
is('flat fee: before fee', r.grossUsd, 400);
is('flat fee: the fee', r.feeUsd, 50);
is('flat fee: estimated is gross less the flat fee', r.earnedUsd, 350);
is('flat fee: the freelancer pool is its share of what is left', near(r.freelancerUsd), 245);
is('flat fee: in PKR', near(r.earnedPkr), 98000);

const pct = computeAccount({ ...usd, feeKind: 'pct', feePct: 10 }, [], 280, 'decimal');
is('switched back to a percentage, the percentage applies', pct.earnedUsd, 360);

const adjusted = computeAccount({ ...usd, adjustmentUsd: 25 }, [], 280, 'decimal');
is('the adjustment still comes after a flat fee', adjusted.earnedUsd, 375);

const quiet = computeAccount({ ...usd, entries: [0] }, [], 280, 'decimal');
is('a quiet month owes no flat fee', quiet.feeUsd, 0);
is('and so does not go below nothing', quiet.earnedUsd, 0);

// A flat fee on an account settled in PKR is in PKR and never converted.
const pkr = computeAccount(newAccount({ currency: 'PKR', rate: 1000, entries: [10], feeKind: 'flat', feeFlat: 2000 }), [], 280, 'decimal');
is('a PKR account: the flat fee is PKR', near(pkr.earnedPkr), 8000);
is('a PKR account: the fee shown in USD converts', near(pkr.feeUsd), near(2000 / 280));

// A client bonus: the percentage fee takes its share, a flat fee does not.
const withBonus = computeAccount(newAccount({ rate: 10, entries: [40], feePct: 10, bonus: 100, freelancerPct: 70 }), [], 280, 'decimal');
is('bonus: shown on its own', withBonus.bonusUsd, 100);
is('bonus: counted in before fee', withBonus.grossUsd, 500);
is('bonus: a 10% fee takes 10% of it too', withBonus.feeUsd, 50);
is('bonus: estimated is hours and bonus, less the fee', withBonus.earnedUsd, 450);
is('bonus: split like the rest of the account', near(withBonus.freelancerUsd), 315);
const flatBonus = computeAccount({ ...usd, bonus: 100 }, [], 280, 'decimal');
is('bonus: a flat fee is not charged again on it', [flatBonus.feeUsd, flatBonus.earnedUsd], [50, 450]);
const pkrBonus = computeAccount(newAccount({ currency: 'PKR', rate: 1000, entries: [10], feePct: 10, bonus: 5000 }), [], 280, 'decimal');
is('bonus: in a PKR account it is PKR', near(pkrBonus.earnedPkr), 13500);
is('bonus: a new month starts without last month\'s bonus',
  rollForward({ ...newPeriod('May 2026'), accounts: [newAccount({ bonus: 100 })] }).accounts[0].bonus, 0);

// Months.
const p = newPeriod('October 2026');
p.accounts = [usd, newAccount({ rate: 10, entries: [10], feePct: 10 })];
is('the month totals both kinds of fee', near(computePeriod(p).totals.feeUsd), 60);
const next = rollForward(p);
is('a new month keeps the flat fee', [next.accounts[0].feeKind, next.accounts[0].feeFlat], ['flat', 50]);
is('and the percentage on the other account', [next.accounts[1].feeKind, next.accounts[1].feePct], ['pct', 10]);
is('a new month starts with no hours, so no fee yet', computePeriod(next).totals.feeUsd, 0);

// Books saved before there were flat fees read as percentages, unchanged.
const old = { version: 1, activePeriodId: 'o', periods: [{ ...newPeriod('June 2026'), id: 'o',
  accounts: [{ id: 'x', name: 'Old', rate: 10, entries: [10], feePct: 15 }] }] } as unknown as AppState;
const loaded = normalize(old).periods[0].accounts[0];
is('an old account reads as a percentage fee', [loaded.feeKind, loaded.feePct, loaded.feeFlat], ['pct', 15, 0]);
is('and works out as it always did', computeAccount(loaded, [], 280, 'decimal').earnedUsd, 85);

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
