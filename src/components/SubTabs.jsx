// Underline sub-tab bar for Dashboard and Episode Studio.
// Active tab uses quiet luxury surface (#1E1E26) + crisp #FAFAFA text + thin Sakura Pink underline (#F0789E).

export default function SubTabs({ tabs, value, onChange, label, right }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06]">
      <div role="tablist" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden">
        {tabs.map((t) => {
          const active = value === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.id)}
              className={`vs-touch vs-spring whitespace-nowrap rounded-t-lg border-b-2 px-3.5 py-2 text-[14px] font-medium active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F0789E]/60 sm:px-4 sm:text-[15px] ${
                active
                  ? 'border-[#F0789E] bg-[#1E1E26]/75 text-[#FAFAFA]'
                  : 'border-transparent text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200'
              }`}
            >
              {t.label}
              {t.count > 0 && (
                <span className="ml-1.5 rounded-full border border-[#F0789E]/35 bg-[#F0789E]/15 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-[#F0789E]">
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {right && <div className="ml-auto pb-1">{right}</div>}
    </div>
  );
}

export const DASHBOARD_TABS = Object.freeze([
  { id: 'analytics', label: 'Analytics' },
  { id: 'lore', label: 'Lore' },
  { id: 'series', label: 'Series' },
  { id: 'ideas', label: 'Idea Vault' },
  { id: 'swipe', label: 'Hook & Title Bank' },
  { id: 'schedule', label: 'Schedule' },
]);

export const STUDIO_TABS = Object.freeze([
  { id: 'script', label: '5-Act Script & Pacing' },
  { id: 'packaging', label: 'Packaging & SEO' },
  { id: 'review', label: 'Episode Review' },
  { id: 'short', label: 'TikTok & IG Studio' },
]);
