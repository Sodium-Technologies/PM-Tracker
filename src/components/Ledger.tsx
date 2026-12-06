import type { LineItem, Period } from '../lib/types';
import { fmtPkr, fmtUsd, negativePkr, round2, type PeriodResult } from '../lib/calc';
import { blurOnWheel, EditOnly, NumberInput, TextInput } from './Fields';
import { useCanEdit } from '../lib/access';
import { uid } from '../lib/state';
import React from 'react';

type Update = (fn: (p: Period) => void) => void;

export default function Ledger({ period, result, update, carry = null }: {
  period: Period; result: PeriodResult; update: Update;
  /** what the month before still had to send, offered to this one */
  carry?: { fromLabel: string; pkr: number } | null;
}) {
  const canEdit = useCanEdit();
  const L = result.ledger;

  return (
    <div className="cols">
      <div className="stack">
        <section className="panel wages">
          <div className="panel-head">
            <h2>You paid this yourself <span className="hint">so it does not need sending</span></h2>
            <EditOnly>
              <PayPerson period={period} result={result} update={update} />
              <button className="btn" title="Somebody with no share of a client"
                onClick={() => update((d) => d.localWages.push({
                  id: uid(), label: 'Paid by hand', amountPkr: 0,
                }))}>Someone else</button>
            </EditOnly>
          </div>
          <table>
            <tbody>
              {result.staff.filter((s) => s.paidHerePkr > 0).map((s) => (
                <tr key={s.staff.id}>
                  <td>
                    {s.staff.name}{' '}
                    {s.staff.retained
                      ? <span className="tag-inline">you pay them</span>
                      : <span className="tag-inline">took an advance</span>}
                  </td>
                  <td className="fig mono">{fmtPkr(s.paidHerePkr)}</td>
                  <td className="muted small">
                    {s.staff.retained
                      ? (s.drawPkr > 0
                        ? `their whole pay, plus ${fmtPkr(s.drawPkr)} beyond it`
                        : 'their share of the work')
                      : (s.drawPkr > 0
                        ? `${fmtPkr(s.advanceAgainstPayPkr)} off their pay, ${fmtPkr(s.drawPkr)} beyond it`
                        : `an advance — ${fmtPkr(s.stillOwedPkr)} of their pay still to come`)}
                  </td>
                  <td />
                </tr>
              ))}
              {period.localWages.map((w) => (
                <tr key={w.id}>
                  <td><TextInput value={w.label}
                    onChange={(v) => update((d) => { const x = d.localWages.find((y) => y.id === w.id); if (x) x.label = v; })} /></td>
                  <td className="fig">
                    <NumberInput value={w.amountPkr} width={96} unit="PKR"
                      onChange={(v) => update((d) => { const x = d.localWages.find((y) => y.id === w.id); if (x) x.amountPkr = v; })} />
                  </td>
                  <td className="muted small">taken by you</td>
                  <td>
                    <EditOnly>
                      <button className="btn icon" aria-label={`Remove ${w.label}`} onClick={() => update((d) => {
                        d.localWages = d.localWages.filter((y) => y.id !== w.id);
                      })}>×</button>
                    </EditOnly>
                  </td>
                </tr>
              ))}
              {!L.localWagesPkr && !period.localWages.length && (
                <tr><td colSpan={4} className="empty">
                  Nobody has been paid or taken anything here this month. To record an
                  advance, put it under "Taken already" on the Payrolls tab — it comes
                  off that person's pay first.
                </td></tr>
              )}
            </tbody>
            {L.localWagesPkr > 0 && (
              <tfoot>
                <tr>
                  <td>Total you paid</td>
                  <td className="fig mono total">{fmtPkr(L.localWagesPkr)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </section>

        <section className="panel">
          <div className="panel-head"><h2>What is left to send</h2><span className="hint">all figures in PKR</span></div>
          <dl className="settle">
            <div className="row muted-row"><dt>Pay for the team</dt><dd>{fmtPkr(result.totals.staffPayPkr)}</dd></div>
            <div className="row muted-row"><dt>Other people to pay</dt><dd>{fmtPkr(L.otherPayablesPkr)}</dd></div>
            <div className="row muted-row"><dt>The company's share</dt><dd>{fmtPkr(result.totals.companyPkr)}</dd></div>
            <div className="row rule muted-row">
              <dt>The month is worth <span className="hint">paid or not</span></dt>
              <dd>{fmtPkr(L.transferablePkr)}</dd>
            </div>
            {carry && (
              <div className={`row carry-row${period.carryIn ? '' : ' muted-row'}`}>
                <dt>
                  <label className="check">
                    <input type="checkbox" checked={!!period.carryIn} disabled={!canEdit}
                      aria-label={`Bring in what ${carry.fromLabel} left to send`}
                      onChange={(e) => update((d) => { d.carryIn = e.target.checked; })} />
                    Left from {carry.fromLabel}
                  </label>
                  <span className="hint">
                    {period.carryIn
                      ? (Math.round(carry.pkr) < 0 ? ' sent beyond it, so it comes off this month' : ' still to send, so it is added here')
                      : ' not brought in — tick to settle it this month'}
                  </span>
                </dt>
                <dd>{period.carryIn ? (Math.round(carry.pkr) < 0 ? `−${fmtPkr(-carry.pkr)}` : `+${fmtPkr(carry.pkr)}`) : fmtPkr(carry.pkr)}</dd>
              </div>
            )}
            <div className="row"><dt>Money received from clients</dt><dd>{fmtPkr(L.receivedPkr)}</dd></div>
            {L.directPkr > 0 && (
              <div className="row muted-row">
                <dt>Went straight to the company <span className="hint">never in your hands</span></dt>
                <dd>{fmtPkr(L.directPkr)}</dd>
              </div>
            )}
            <div className="row"><dt>Already spent on that side</dt><dd>−{fmtPkr(L.reimbursementsPkr)}</dd></div>
            <div className="row"><dt>You paid it yourself</dt><dd>−{fmtPkr(L.localWagesPkr)}</dd></div>
            {L.drawsPkr > 0 && (
              <div className="row muted-row">
                <dt>of that, taken beyond pay <span className="hint">a draw</span></dt>
                <dd>{fmtPkr(L.drawsPkr)}</dd>
              </div>
            )}
            <div className="row"><dt>Kept back this month</dt><dd>−{fmtPkr(L.withheldPkr)}</dd></div>
            <div className="row"><dt>Already sent</dt><dd>−{fmtPkr(L.transfersPkr)}</dd></div>
            <div className={`row final${negativePkr(L.remainingPkr) ? ' negative' : ''}`}>
              <dt>Left to send</dt><dd>{fmtPkr(L.remainingPkr)}</dd>
            </div>
          </dl>
          {!L.receivedPkr && L.transferablePkr > 0 && (L.transfersPkr === 0 || L.remainingPkr < 0) && (
            <p className="panel-note">
              {L.transfersPkr > 0
                ? `Money has gone out, but no client payment is recorded yet. Type what each client has paid in the Received column on the Revenue tab${carry && !period.carryIn ? `, or tick "Left from ${carry.fromLabel}" above if what you sent was its money` : ''}.`
                : 'No client payment is recorded yet this month, so there is nothing to send on. Type what each client pays in the Received column on the Revenue tab as the money arrives.'}
            </p>
          )}
        </section>

      </div>

      <div className="stack">
        <SpentThere period={period} update={update} />

        <LineItems
          title="Other people to pay"
          hint="anyone with no share of a client"
          rows={period.otherPayables}
          period={period}
          onAdd={() => update((d) => d.otherPayables.push({ id: uid(), label: 'Name', amountPkr: 0 }))}
          onLabel={(id, v) => update((d) => { const x = d.otherPayables.find((y) => y.id === id); if (x) x.label = v; })}
          onAmount={(id, v) => update((d) => { const x = d.otherPayables.find((y) => y.id === id); if (x) x.amountPkr = v; })}
          onRemove={(id) => update((d) => { d.otherPayables = d.otherPayables.filter((y) => y.id !== id); })}
        />

        <LineItems
          title="Kept back this month"
          hint="not sent, not spent"
          rows={period.withheld}
          period={period}
          onAdd={() => update((d) => d.withheld.push({ id: uid(), label: 'NA kept', amountPkr: 0 }))}
          onLabel={(id, v) => update((d) => { const x = d.withheld.find((y) => y.id === id); if (x) x.label = v; })}
          onAmount={(id, v) => update((d) => { const x = d.withheld.find((y) => y.id === id); if (x) x.amountPkr = v; })}
          onRemove={(id) => update((d) => { d.withheld = d.withheld.filter((y) => y.id !== id); })}
        />

        <section className="panel">
          <div className="panel-head">
            <h2>Money already sent</h2>
            <EditOnly>
              <button className="btn" onClick={() => update((d) => d.transfers.push({
                id: uid(), label: 'Transfer', amountPkr: 0, date: new Date().toISOString().slice(0, 10),
              }))}>Add</button>
            </EditOnly>
          </div>
          <table>
            <tbody>
              {period.transfers.map((t) => (
                <tr key={t.id}>
                  <td><TextInput value={t.label}
                    onChange={(v) => update((d) => { const x = d.transfers.find((y) => y.id === t.id); if (x) x.label = v; })} /></td>
                  <td>
                    <input className="cell-input" type="date" value={t.date} aria-label="Transfer date" readOnly={!canEdit}
                      onChange={(e) => update((d) => { const x = d.transfers.find((y) => y.id === t.id); if (x) x.date = e.target.value; })} />
                  </td>
                  <td className="fig">
                    <NumberInput value={t.amountPkr} width={96} unit="PKR"
                      onChange={(v) => update((d) => { const x = d.transfers.find((y) => y.id === t.id); if (x) x.amountPkr = v; })} />
                  </td>
                  <td>
                    <EditOnly>
                      <button className="btn icon" aria-label={`Remove ${t.label}`} onClick={() => update((d) => {
                        d.transfers = d.transfers.filter((y) => y.id !== t.id);
                      })}>×</button>
                    </EditOnly>
                  </td>
                </tr>
              ))}
              {!period.transfers.length && <tr><td className="empty">Nothing sent yet this month.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

/** Hand money to somebody on the payroll. It goes into their Taken already, so
 *  it comes off their own pay first and only the excess counts as a draw — the
 *  same rule whether it is entered here or on the Payrolls tab. */
function PayPerson({ period, result, update }: {
  period: Period; result: PeriodResult; update: Update;
}) {
  const [who, setWho] = React.useState('');
  const [amount, setAmount] = React.useState('');

  const give = () => {
    const paid = parseFloat(amount);
    if (!who || !Number.isFinite(paid) || !paid) return;
    update((d) => {
      const m = d.staff.find((x) => x.id === who);
      if (m) m.advancePkr = (Number(m.advancePkr) || 0) + paid;
    });
    setWho('');
    setAmount('');
  };

  if (!period.staff.length) return null;
  return (
    <span className="pay-person">
      <select className="cell-input" aria-label="Pay someone on the payroll"
        value={who} onChange={(e) => setWho(e.target.value)}>
        <option value="">Pay a person…</option>
        {result.staff.map((s) => (
          <option key={s.staff.id} value={s.staff.id}>{s.staff.name}</option>
        ))}
      </select>
      {who && (
        <>
          <input className="cell-input num" style={{ width: 88 }} type="number" step="any"
            aria-label="Amount paid" placeholder="PKR" value={amount} autoFocus
            onChange={(e) => setAmount(e.target.value)} onWheel={blurOnWheel}
            onKeyDown={(e) => { if (e.key === 'Enter') give(); }} />
          <button className="btn" onClick={give}>Add</button>
        </>
      )}
    </span>
  );
}

/** Money already spent on the receiving side, in USD. A cost can be shared
 *  with a team member — Upwork Connects, say, split by a rule worked out
 *  elsewhere: the whole cost is entered here, the member's part comes off their
 *  pay, and the company bears the rest. */
function SpentThere({ period, update }: { period: Period; update: Update }) {
  const canEdit = useCanEdit();
  const set = (id: string, fn: (x: Period['reimbursements'][number]) => void) =>
    update((d) => { const x = d.reimbursements.find((y) => y.id === id); if (x) fn(x); });
  const people = period.staff.filter((m) => m.name.trim());
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Money already spent there <span className="hint">in USD — subscriptions, Connects, fees</span></h2>
        <EditOnly><button className="btn" onClick={() => update((d) => d.reimbursements.push({ id: uid(), label: 'Expense', amountUsd: 0 }))}>Add</button></EditOnly>
      </div>
      <table>
        <tbody>
          {period.reimbursements.map((r) => {
            const who = r.staffId ? people.find((m) => m.id === r.staffId) : undefined;
            const theirs = who ? Number(r.staffUsd) || 0 : 0;
            const company = (Number(r.amountUsd) || 0) - theirs;
            return (
              <React.Fragment key={r.id}>
                <tr className="spent-row">
                  <td><TextInput value={r.label} onChange={(v) => set(r.id, (x) => { x.label = v; })} /></td>
                  <td className="fig"><NumberInput value={r.amountUsd} label={`${r.label}, whole cost`} width={68} unit="USD"
                    onChange={(v) => set(r.id, (x) => { x.amountUsd = v; })} /></td>
                  <td className="fig mono sub">{fmtPkr(round2(r.amountUsd * period.usdToPkr))}</td>
                  <td>
                    <EditOnly>
                      <button className="btn icon" aria-label={`Remove ${r.label}`}
                        onClick={() => update((d) => { d.reimbursements = d.reimbursements.filter((y) => y.id !== r.id); })}>×</button>
                    </EditOnly>
                  </td>
                </tr>
                <tr className="spent-share">
                  <td colSpan={4}>
                    <span className="share-line">
                      <span className="hint">Shared with</span>
                      <select className="cell-input" value={who ? who.id : ''} disabled={!canEdit}
                        aria-label={`Who shares ${r.label}`}
                        onChange={(e) => set(r.id, (x) => { x.staffId = e.target.value || undefined; if (!e.target.value) x.staffUsd = 0; })}>
                        <option value="">Nobody — the company pays it all</option>
                        {people.map((m) => <option key={m.id} value={m.id}>{m.name.trim()}</option>)}
                      </select>
                      {who && (
                        <>
                          <span className="hint">pays</span>
                          <NumberInput value={theirs} label={`${who.name.trim()}'s part of ${r.label}`} width={60} unit="USD"
                            onChange={(v) => set(r.id, (x) => { x.staffUsd = v; })} />
                          <span className={`hint${company < -0.005 ? ' alloc-off' : ''}`}>
                            {company < -0.005
                              ? `more than the whole cost, by ${fmtUsd(-company)}`
                              : `off their pay · company pays ${fmtUsd(company)}`}
                          </span>
                        </>
                      )}
                    </span>
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
          {!period.reimbursements.length && <tr><td className="empty">None.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function LineItems({ title, hint, rows, usd, period, onAdd, onLabel, onAmount, onRemove }: {
  title: string;
  hint?: string;
  rows: LineItem[];
  usd?: { id: string; amountUsd: number }[];
  period: Period;
  onAdd: () => void;
  onLabel: (id: string, v: string) => void;
  onAmount: (id: string, v: number) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title} {hint && <span className="hint">{hint}</span>}</h2>
        <EditOnly><button className="btn" onClick={onAdd}>Add</button></EditOnly>
      </div>
      <table>
        <tbody>
          {rows.map((r) => {
            const u = usd?.find((x) => x.id === r.id);
            return (
              <tr key={r.id}>
                <td><TextInput value={r.label} onChange={(v) => onLabel(r.id, v)} /></td>
                <td className="fig">
                  {u
                    ? <NumberInput value={u.amountUsd} onChange={(v) => onAmount(r.id, v)} width={68} unit="USD" />
                    : <NumberInput value={r.amountPkr} onChange={(v) => onAmount(r.id, v)} width={96} unit="PKR" />}
                </td>
                <td className="fig mono sub">{u ? fmtPkr(round2(u.amountUsd * period.usdToPkr)) : ''}</td>
                <td>
                  <EditOnly>
                    <button className="btn icon" aria-label={`Remove ${r.label}`} onClick={() => onRemove(r.id)}>×</button>
                  </EditOnly>
                </td>
              </tr>
            );
          })}
          {!rows.length && <tr><td className="empty">None.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
