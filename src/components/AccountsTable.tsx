import React from 'react';
import type { Account, Period } from '../lib/types';
import { fmtPkr, fmtUsd, isReceived, round2, type AccountResult, type PeriodResult } from '../lib/calc';
import { hoursAsText } from '../lib/time';
import { DateInput, EditOnly, EntriesInput, NumberInput, OptionalNumberInput, TextInput } from './Fields';
import { newAccount } from '../lib/state';
import { cycleDays, fmtCycle, monthCycle } from '../lib/cycle';
import { useCanEdit } from '../lib/access';
import WeekImport from './WeekImport';

/** The whole estimate, in the account's own currency — what "received in
 *  full" means. */
const fullOf = (r: AccountResult) => round2(r.account.currency === 'PKR' ? r.earnedPkr : r.earnedUsd);
/** Nothing received yet: the box empties, and a status that said "received"
 *  (from an imported sheet) stops filling it back in. */
const clearReceived = (a: Account): Partial<Account> => ({
  receivedAmount: null,
  status: isReceived(a.status) ? 'Pending' : a.status,
});

export default function AccountsTable({ period, periods, result, update, timeFormat }: {
  period: Period;
  periods: Period[];
  result: PeriodResult;
  update: (fn: (p: Period) => void) => void;
  timeFormat: 'hm' | 'decimal';
}) {
  const [week, setWeek] = React.useState(false);
  const canEdit = useCanEdit();
  const patch = (id: string, p: Partial<Account>) =>
    update((d) => {
      const a = d.accounts.find((x) => x.id === id);
      if (a) Object.assign(a, p);
    });

  const t = result.totals;
  const anyReceived = period.accounts.some((a) => (a.receivedAmount !== null && a.receivedAmount !== undefined) || isReceived(a.status));
  // A client added to "October 2026" bills for October until somebody says
  // otherwise; one added to a month with no month in its name starts blank.
  const month = monthCycle(period.label);
  const unset = period.accounts.filter((a) => !a.cycleStart && !a.cycleEnd).length;

  if (week) {
    return (
      <WeekImport period={period} periods={periods} result={result} update={update}
        onClose={() => setWeek(false)} />
    );
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Money in <span className="hint">
            {timeFormat === 'hm'
              ? 'rate × time worked, plus any bonus, less the platform fee — 12.20 means 12 hours 20 minutes'
              : 'rate × time worked, plus any bonus, less the platform fee — 12.20 means 12.2 hours'}
          </span>
        </h2>
        <div className="head-actions">
          <EditOnly>
            <button className="btn" onClick={() => setWeek(true)}>Add a week</button>

            {month && unset > 0 && (
              <button className="btn" title={`Set the billing cycle of every client that has none to ${fmtCycle(month.start, month.end)}`}
                onClick={() => update((d) => d.accounts.forEach((a) => {
                  if (!a.cycleStart && !a.cycleEnd) { a.cycleStart = month.start; a.cycleEnd = month.end; }
                }))}>
                Fill {unset} empty cycle{unset === 1 ? '' : 's'}
              </button>
            )}
            <button className="btn" onClick={() => update((d) => d.accounts.push(newAccount(
              month ? { cycleStart: month.start, cycleEnd: month.end } : {},
            )))}>
              Add a client
            </button>
          </EditOnly>
        </div>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th title="The days this month's figures cover, on the client's own billing calendar">Billing cycle</th>
              <th className="fig">Rate</th>
              <th>Time worked</th>
              <th className="fig">Total time</th>
              <th className="fig" title="A bonus the client paid this month, before fee — a percentage fee takes its share of it">Bonus</th>
              <th className="fig" title="The time at the rate, plus the bonus">Before fee</th>
              <th className="fig">Fee</th>
              <th className="fig" title="A correction after the fee — a refund, a true-up">Adjustment</th>
              <th className="fig" title="What the work is worth, whether or not it has been paid">Estimated</th>
              <th className="fig" title="What the client has actually sent — type it as the money arrives. A part payment is fine; the rest shows as outstanding.">
                <span className="th-with-action">
                  Received
                  {anyReceived && (
                    <EditOnly>
                      <button className="link tiny" title="Empty the Received column for every client"
                        onClick={() => {
                          if (!confirm(`Clear what was received from every client in ${period.label}?`)) return;
                          update((d) => d.accounts.forEach((a) => Object.assign(a, clearReceived(a))));
                        }}>clear all</button>
                    </EditOnly>
                  )}
                </span>
              </th>
              <th className="fig" title="Estimated, less received">Outstanding</th>
              <th className="fig">In PKR</th>
              <th className="fig">Team gets</th>
              <th className="fig">Company gets</th>
              <th title="The client pays the company's account directly, so this money never reaches you">Straight to company</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {result.accounts.map((r) => {
              const a = r.account;
              return (
                <tr key={a.id}>
                  <td className="name">
                    <TextInput value={a.name} onChange={(v) => patch(a.id, { name: v })} />
                    {a.notes && <span className="sub">{a.notes}</span>}
                  </td>
                  <td className="cycle">
                    <CycleCell start={a.cycleStart} end={a.cycleEnd} name={a.name}
                      onChange={(start, end) => patch(a.id, { cycleStart: start, cycleEnd: end })} />
                  </td>
                  <td className="fig">
                    <span className="unit">
                      <NumberInput value={a.rate} onChange={(v) => patch(a.id, { rate: v })} width={64} />
                      <button
                        className="tag toggle"
                        title={`Billed in ${a.currency} — click to switch`}
                        onClick={() => patch(a.id, { currency: a.currency === 'USD' ? 'PKR' : 'USD' })}
                      >{a.currency === 'PKR' ? 'PKR' : 'USD'}</button>
                    </span>
                  </td>
                  <td><EntriesInput entries={a.entries} format={timeFormat} onChange={(v) => patch(a.id, { entries: v })} /></td>
                  <td className="fig mono">{hoursAsText(r.units)}</td>
                  <td className="fig">
                    <NumberInput value={a.bonus ?? 0} label={`Bonus from ${a.name}`} width={64}
                      onChange={(v) => patch(a.id, { bonus: v })} />
                  </td>
                  <td className="fig mono">{fmtUsd(r.grossUsd)}</td>
                  <td className="fig">
                    <span className="unit">
                      {a.feeKind === 'flat'
                        ? <NumberInput key="flat" value={a.feeFlat} width={56} label={`Flat fee for ${a.name}`}
                            onChange={(v) => patch(a.id, { feeFlat: v })} />
                        : <NumberInput key="pct" value={a.feePct} width={48} label={`Fee for ${a.name}, percent`}
                            onChange={(v) => patch(a.id, { feePct: v })} />}
                      <button
                        className="tag toggle"
                        title={a.feeKind === 'flat'
                          ? `A flat ${a.currency} fee for the month — click to make it a percentage`
                          : 'A percentage of the amount before fee — click to make it a flat amount'}
                        onClick={() => patch(a.id, { feeKind: a.feeKind === 'flat' ? 'pct' : 'flat' })}
                      >{a.feeKind === 'flat' ? a.currency : '%'}</button>
                    </span>
                    {a.feeKind === 'flat' && a.feeFlat > 0 && !(a.rate * r.units > 0) && (
                      <span className="sub" title="Nothing is billed this month, so the flat fee is not owed">not charged</span>
                    )}
                  </td>
                  <td className="fig">
                    <NumberInput value={a.adjustmentUsd} onChange={(v) => patch(a.id, { adjustmentUsd: v })} width={64} />
                  </td>
                  <td className="fig mono total">{fmtUsd(r.earnedUsd)}</td>
                  {/* the box is in the account's own currency, so the hint is too */}
                  <td className="fig">
                    <OptionalNumberInput
                      value={a.receivedAmount}
                      label={`Received from ${a.name}`}
                      placeholder={round2(a.currency === 'PKR' ? r.receivedPkr : r.receivedUsd).toString()}
                      onChange={(v) => patch(a.id, { receivedAmount: v })}
                    />
                    <EditOnly>
                      <span className="received-actions">
                        {Math.abs((r.receivedIsManual ? Number(a.receivedAmount) || 0 : -1) - fullOf(r)) > 0.005 && (
                          <button className="link tiny" title={`Received in full: ${a.currency === 'PKR' ? fmtPkr(fullOf(r)) : fmtUsd(fullOf(r))}`}
                            aria-label={`${a.name} received in full`}
                            onClick={() => patch(a.id, { receivedAmount: fullOf(r) })}>full</button>
                        )}
                        {(r.receivedIsManual || isReceived(a.status)) && (
                          <button className="link tiny" title="Nothing received yet" aria-label={`Clear what was received from ${a.name}`}
                            onClick={() => patch(a.id, clearReceived(a))}>clear</button>
                        )}
                      </span>
                    </EditOnly>
                  </td>
                  <td className={`fig mono${r.outstandingUsd > 0.005 ? ' alloc-off' : ' sub-fig'}`}>
                    {r.outstandingUsd > 0.005 ? fmtUsd(r.outstandingUsd) : '—'}
                  </td>
                  <td className="fig mono">
                    {fmtPkr(r.earnedPkr)}
                    {r.bonusPkr !== 0 && <span className="sub bonus-part">incl. bonus {fmtPkr(r.bonusPkr)}</span>}
                  </td>
                  <td className="fig mono">
                    {fmtPkr(r.freelancerPkr)}
                    {r.bonusFreelancerPkr !== 0 && <span className="sub bonus-part">incl. bonus {fmtPkr(r.bonusFreelancerPkr)}</span>}
                  </td>
                  <td className="fig mono">{fmtPkr(r.companyPkr)}</td>
                  <td className="mid">
                    <label className="check" title="The client pays the company's account directly">
                      <input type="checkbox" checked={a.paidDirect} disabled={!canEdit}
                        aria-label={`${a.name} is paid straight to the company`}
                        onChange={(e) => patch(a.id, { paidDirect: e.target.checked })} />
                    </label>
                  </td>
                  <td>
                    <EditOnly>
                    <button className="btn icon" title={`Remove ${a.name}`} aria-label={`Remove ${a.name}`}
                      onClick={() => update((d) => {
                        d.accounts = d.accounts.filter((x) => x.id !== a.id);
                        d.staff.forEach((s) => delete s.shares[a.id]);
                      })}>×</button>
                    </EditOnly>
                  </td>
                </tr>
              );
            })}
            {!result.accounts.length && (
              <tr><td colSpan={17} className="empty">No clients yet — add one, or load a sheet.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>{result.accounts.length} clients</td>
              <td className="fig mono">{t.bonusUsd ? fmtUsd(t.bonusUsd) : ''}</td>
              <td className="fig mono">{fmtUsd(t.grossUsd)}</td>
              <td className="fig mono">{fmtUsd(t.feeUsd)}</td>
              <td />
              <td className="fig mono total">{fmtUsd(t.earnedUsd)}</td>
              <td className="fig mono total">{fmtUsd(t.receivedUsd)}</td>
              <td className={`fig mono${t.outstandingUsd > 0.005 ? ' alloc-off' : ''}`}>
                {t.outstandingUsd > 0.005 ? fmtUsd(t.outstandingUsd) : '—'}
              </td>
              <td className="fig mono">{fmtPkr(t.earnedPkr)}</td>
              <td className="fig mono">{fmtPkr(t.freelancerPkr)}</td>
              <td className="fig mono">{fmtPkr(t.companyPkr)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/** The start and end of one client's billing cycle, with how long it runs — or
 *  what is wrong with it. Read-only visitors get the dates written out. */
function CycleCell({ start, end, name, onChange }: {
  start: string; end: string; name: string;
  onChange: (start: string, end: string) => void;
}) {
  const canEdit = useCanEdit();
  const days = cycleDays(start, end);
  const backwards = days !== null && days < 1;
  const note = backwards ? 'ends before it starts'
    : days !== null ? `${days} day${days === 1 ? '' : 's'}`
    : start || end ? 'needs both dates' : '';
  if (!canEdit) {
    return (
      <>
        <span className="cycle-text">{fmtCycle(start, end) || '—'}</span>
        {note && <span className={`sub${backwards ? ' alloc-off' : ''}`}>{note}</span>}
      </>
    );
  }
  return (
    <>
      <span className="cycle-dates">
        <DateInput value={start} label={`${name} billing cycle starts`} onChange={(v) => onChange(v, end)} />
        <span className="cycle-to">to</span>
        <DateInput value={end} label={`${name} billing cycle ends`} onChange={(v) => onChange(start, v)} />
      </span>
      {note && <span className={`sub${backwards ? ' alloc-off' : ''}`}>{note}</span>}
    </>
  );
}
