import React from 'react';
import { useCanEdit } from '../lib/access';
import { entryAsTyped, type TimeFormat } from '../lib/time';

export function TextInput({ id, value, onChange, placeholder, className = '' }: {
  id?: string; value: string; onChange: (v: string) => void; placeholder?: string; className?: string;
}) {
  const canEdit = useCanEdit();
  return (
    <input
      id={id}
      className={`cell-input ${className}`}
      value={value}
      placeholder={placeholder}
      readOnly={!canEdit}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** A focused number box steps its value up or down when the page is scrolled
 *  with the pointer over it — changing a figure nobody meant to touch. Letting
 *  go of the box first leaves the scroll to the page. */
export const blurOnWheel = (e: React.WheelEvent<HTMLInputElement>) => {
  if (document.activeElement === e.currentTarget) e.currentTarget.blur();
};

/** Numeric input that keeps the raw text while typing, so "1.", "" and "-" work,
 *  with the unit shown beside it rather than inside the value. */
/** A number that may be left blank, where blank means "work it out for me".
 *  Clearing the box gives back null rather than 0, so "nothing received yet" and
 *  "zero received, and I mean it" stay different answers. */
export function OptionalNumberInput({ value, onChange, placeholder, width = 78, label }: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  width?: number;
  label?: string;
}) {
  const canEdit = useCanEdit();
  const [draft, setDraft] = React.useState<string | null>(null);
  const shown = draft ?? (value === null || value === undefined ? '' : String(value));
  return (
    <input
      className="cell-input num"
      style={{ width, minWidth: width }}
      type="number"
      step="any"
      aria-label={label}
      placeholder={placeholder}
      readOnly={!canEdit}
      value={shown}
      onChange={(e) => {
        setDraft(e.target.value);
        const text = e.target.value.trim();
        if (!text) { onChange(null); return; }
        const n = parseFloat(text);
        onChange(Number.isFinite(n) ? n : 0);
      }}
      onBlur={() => setDraft(null)}
      onWheel={blurOnWheel}
    />
  );
}

export function NumberInput({ id, value, onChange, unit, width = 72, step = 'any', label }: {
  id?: string; value: number; onChange: (v: number) => void;
  unit?: string; width?: number; step?: string; label?: string;
}) {
  const canEdit = useCanEdit();
  const [draft, setDraft] = React.useState<string | null>(null);
  const shown = draft ?? (Number.isFinite(value) ? String(value) : '');
  return (
    <span className="unit">
      <input
        id={id}
        className="cell-input num"
        style={{ width, minWidth: width }}
        type="number"
        step={step}
        aria-label={label}
        readOnly={!canEdit}
        value={shown}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseFloat(e.target.value);
          onChange(Number.isFinite(n) ? n : 0);
        }}
        onBlur={() => setDraft(null)}
        onWheel={blurOnWheel}
      />
      {unit && <span className="tag">{unit}</span>}
    </span>
  );
}

/** An amount typed into a form before it is recorded, where nothing typed means
 *  0. What is typed stays as typed — "0.", "0.5", "10.0" — for as long as it
 *  still means the amount the form holds; once the form moves on (recorded and
 *  cleared), the box follows it. */
export function AmountInput({ value, onChange, ...rest }: {
  value: number; onChange: (v: number) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const shown = draft !== null && (parseFloat(draft) || 0) === value ? draft : value ? String(value) : '';
  return (
    <input
      {...rest}
      type="number"
      step={rest.step ?? 'any'}
      value={shown}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(parseFloat(e.target.value) || 0);
      }}
      onBlur={(e) => { setDraft(null); rest.onBlur?.(e); }}
      onWheel={blurOnWheel}
    />
  );
}

/** The individual time entries, written the way the sheet writes them:
 *  `20 + 20 + 20 + 20`. */
export function EntriesInput({ id, entries, onChange, format = 'decimal' }: {
  id?: string; entries: number[]; onChange: (v: number[]) => void; format?: TimeFormat;
}) {
  const canEdit = useCanEdit();
  const [draft, setDraft] = React.useState<string | null>(null);
  const shown = draft ?? entries.filter((e) => e !== 0 || entries.length === 1)
    .map((e) => entryAsTyped(e, format)).join(' + ');
  return (
    <input
      id={id}
      className="cell-input num entries"
      readOnly={!canEdit}
      value={shown}
      placeholder="20 + 20 + 20"
      title="Each time entry, separated by +"
      onChange={(e) => {
        setDraft(e.target.value);
        const parts = e.target.value
          .split(/[+,;]/)
          .map((p) => parseFloat(p.trim()))
          .filter((n) => Number.isFinite(n));
        onChange(parts.length ? parts : [0]);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

/** A calendar day, `YYYY-MM-DD`, or '' when cleared. */
export function DateInput({ value, onChange, label }: {
  value: string; onChange: (v: string) => void; label: string;
}) {
  const canEdit = useCanEdit();
  return (
    <input
      type="date"
      className="cell-input date"
      aria-label={label}
      readOnly={!canEdit}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Wraps an action only an editor should see — add, remove, split evenly. */
export function EditOnly({ children }: { children: React.ReactNode }) {
  return useCanEdit() ? <>{children}</> : null;
}
