import { useEffect, useState } from 'react';

// CTR (%) and Impressions: YouTube does not share them with apps, so the creator copies them from Studio.
// Used in the Episode Review tab and in the right context panel. Saves on every valid keystroke.

const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-[#F0789E]/55 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/40';

function NumberField({ id, label, suffix, max, value, resetKey, onCommit }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setText(value === null ? '' : String(value));
    // Reset only when another episode loads, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
  const change = (e) => {
    const v = e.target.value;
    setText(v);
    if (v.trim() === '') return onCommit(null);
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= max) onCommit(n);
    return undefined;
  };
  return (
    <div>
      <label htmlFor={id} className="text-[13px] font-medium text-zinc-300">{label}</label>
      <div className="relative mt-1">
        <input id={id} type="number" inputMode="decimal" min="0" max={max} step="any" value={text} onChange={change} placeholder="Optional" className={INPUT} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">{suffix}</span>}
      </div>
    </div>
  );
}

/** Props: metrics, resetKey (episode id), idPrefix, onChange(key, value) with key 'ctr' | 'impressions'. */
export default function ManualMetricFields({ metrics, resetKey, idPrefix = 'mm', onChange }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField id={`${idPrefix}-ctr`} label="CTR (%)" suffix="%" max={100} value={metrics.ctr} resetKey={resetKey} onCommit={(v) => onChange('ctr', v)} />
      <NumberField id={`${idPrefix}-imp`} label="Impressions" max={Number.MAX_SAFE_INTEGER} value={metrics.impressions} resetKey={resetKey} onCommit={(v) => onChange('impressions', v)} />
    </div>
  );
}
