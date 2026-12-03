// Underline sub-tab bar for Dashboard (Analytics / Lore / Series) and Episode Studio (Script / Packaging / Review).
// Props: tabs [{id,label}], value, onChange(id), label (aria), right (optional node)

export default function SubTabs({ tabs, value, onChange, label, right }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[#27272a]">
      <div role="tablist" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={`vs-touch whitespace-nowrap border-b-2 px-4 py-2.5 text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500/60 ${
              value === t.id ? 'border-amber-500 text-amber-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {right && <div className="ml-auto pb-1">{right}</div>}
    </div>
  );
}

export const DASHBOARD_TABS = Object.freeze([
  { id: 'analytics', label: 'Analytics' },
  { id: 'lore', label: 'Lore' },
  { id: 'series', label: 'Series' },
]);

export const STUDIO_TABS = Object.freeze([
  { id: 'script', label: '5-Act Script & Pacing' },
  { id: 'packaging', label: 'Packaging & SEO' },
  { id: 'review', label: 'Episode Review' },
]);
