import { PHASE_DEFINITIONS, normalizeProductionSheet } from '../core/schema.js';
import { BTN_SMALL, CopyBox, CopyButton, INPUT, Panel, Pill } from './ui.jsx';

// Production Sheet & English Pixabay SFX keywords. Compact editable rows with 1-click Copy.
// Every edit marks the row or phase as edited, so a later AI Auto Structure / Manual AI Bridge run keeps it.
// Props: episode, patch(fn), notify(kind, message)

const actName = (key) => `Act ${PHASE_DEFINITIONS.findIndex((d) => d.key === key) + 1 || '?'}`;
const pixabayUrl = (kw) => `https://pixabay.com/sound-effects/search/${encodeURIComponent(kw.trim())}/`;
const MINI = `${INPUT} !py-1.5 text-sm`;

export default function ProductionSheet({ episode, patch, notify }) {
  const sheet = episode.productionSheet || { phases: [], sfx: [] };
  const setSheet = (fn) => patch((e) => ({ ...e, productionSheet: fn(normalizeProductionSheet(e.productionSheet)) }));
  const editMix = (key, field, value) =>
    setSheet((ps) => ({
      ...ps,
      phases: ps.phases.some((p) => p.key === key)
        ? ps.phases.map((p) => (p.key === key ? { ...p, [field]: value, edited: true } : p))
        : [...ps.phases, { key, eq: '', ambience: '', [field]: value, edited: true }],
    }));
  const toggleDone = (id, downloaded) => setSheet((ps) => ({ ...ps, sfx: ps.sfx.map((r) => (r.id === id ? { ...r, downloaded } : r)) }));
  const editSfx = (id, changes) => setSheet((ps) => ({ ...ps, sfx: ps.sfx.map((r) => (r.id === id ? { ...r, ...changes, edited: true } : r)) }));
  const removeSfx = (id) => setSheet((ps) => ({ ...ps, sfx: ps.sfx.filter((r) => r.id !== id) }));
  const addSfx = () => setSheet((ps) => ({ ...ps, sfx: [...ps.sfx, { id: `sfx_${Date.now().toString(36)}`, phaseKey: 'immersion', cue: 'SFX:', keyword: '', lineNumber: 0, edited: true, manual: true, downloaded: false }] }));
  const mixOf = (key) => sheet.phases.find((p) => p.key === key) || { eq: '', ambience: '' };

  const n = episode.notionProps;
  const s = episode.shortsCut;
  const rows = [['Video', n.video], ['B-Roll Ideas', n.bRollIdeas], ['CTA', n.cta], ['Hook', n.hook], ['Main Points', n.mainPoints], ['Script Status', n.scriptStatus]];
  const asText = (list) => list.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const keywords = sheet.sfx.map((r) => r.keyword).filter(Boolean);
  const hasAny = sheet.sfx.length > 0 || sheet.phases.length > 0;
  const ready = sheet.sfx.filter((r) => r.downloaded).length;

  return (
    <Panel
      title="Production Sheet & SFX Keywords"
      action={<span className="flex gap-1.5"><button type="button" onClick={addSfx} className={BTN_SMALL}>+ SFX row</button><CopyButton value={keywords.join('\n')} label="Copy all" notify={notify} /></span>}
    >
      <div className="space-y-3.5">
        {!hasAny && <p className="text-[13px] text-zinc-600">Empty. Import a SOP, or paste your script and run AI Auto Structure or the Manual AI Bridge.</p>}

        <section aria-label="SFX cues and English Pixabay keywords">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">SFX cues · English Pixabay keywords</h4>
            {sheet.sfx.length > 0 && <Pill tone={ready === sheet.sfx.length ? 'ok' : 'warn'} title="SFX files already downloaded">{ready}/{sheet.sfx.length} SFX Ready</Pill>}
          </div>
          {sheet.sfx.length === 0 ? (
            <p className="text-[13px] text-zinc-600">No [SFX: ...] cues yet.</p>
          ) : (
            <ul className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
              {sheet.sfx.map((r) => (
                <li key={r.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-1.5">
                  <div className="flex items-center gap-1.5 text-[13px] text-zinc-400">
                    <label className="flex cursor-pointer items-center gap-2 py-0.5">
                      <input type="checkbox" checked={r.downloaded === true} onChange={(e) => toggleDone(r.id, e.target.checked)} aria-label={`SFX downloaded: ${r.cue}`} className="h-4 w-4 accent-emerald-500" />
                      <span className="font-semibold text-amber-400">{actName(r.phaseKey)}</span>
                      <span className={r.downloaded ? 'text-emerald-400' : 'text-zinc-500'}>{r.downloaded ? 'downloaded' : 'to download'}</span>
                    </label>
                    <span className="ml-auto flex shrink-0 gap-1">
                      {r.keyword.trim() && <a href={pixabayUrl(r.keyword)} target="_blank" rel="noopener noreferrer" className={BTN_SMALL}>Pixabay</a>}
                      <CopyButton value={r.keyword} notify={notify} />
                      <button type="button" onClick={() => removeSfx(r.id)} aria-label="Remove SFX row" className={`${BTN_SMALL} hover:!text-rose-300`}>×</button>
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    <input value={r.cue} onChange={(e) => editSfx(r.id, { cue: e.target.value })} aria-label="SFX cue" className={MINI} />
                    <input value={r.keyword} onChange={(e) => editSfx(r.id, { keyword: e.target.value })} placeholder="english keyword" aria-label="Pixabay keyword" className={`${MINI} font-mono`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Audio mix and EQ by phase">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Audio mix · EQ · ambience</h4>
            <CopyButton value={PHASE_DEFINITIONS.map((d) => `${d.title}\nEQ: ${mixOf(d.key).eq}\nAmbience: ${mixOf(d.key).ambience}`).join('\n\n')} label="Copy all" notify={notify} />
          </div>
          <ul className="space-y-1">
            {PHASE_DEFINITIONS.map((d, i) => {
              const m = mixOf(d.key);
              return (
                <li key={d.key} className="grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                  <span className="text-xs font-semibold text-amber-400" title={d.title}>Act {i + 1}</span>
                  <input value={m.eq} onChange={(e) => editMix(d.key, 'eq', e.target.value)} placeholder="EQ / mix" aria-label={`${d.title} mixing and EQ`} className={MINI} />
                  <input value={m.ambience} onChange={(e) => editMix(d.key, 'ambience', e.target.value)} placeholder="Ambience" aria-label={`${d.title} ambience`} className={MINI} />
                </li>
              );
            })}
          </ul>
        </section>

        <details className="group rounded-lg border border-[#27272a] bg-[#09090b]">
          <summary className="cursor-pointer px-3 py-1.5 text-sm font-medium text-zinc-300">Notion properties &amp; Shorts cut</summary>
          <div className="space-y-2.5 border-t border-[#27272a] p-3">
            <div className="flex justify-end gap-1.5"><CopyButton value={asText(rows)} label="Copy Notion" notify={notify} /><CopyButton value={asText([['Dialogue', s.dialogue], ['On-screen promo text', s.promoText], ['Timing', s.timing]])} label="Copy Shorts" notify={notify} /></div>
            {rows.map(([label, value]) => <CopyBox key={label} label={label} value={value} notify={notify} />)}
            <CopyBox label="Shorts dialogue" value={s.dialogue} notify={notify} hint="Aim for 30 to 60 seconds of speech." />
            <CopyBox label="Shorts promo text" value={s.promoText} notify={notify} />
            <CopyBox label="Shorts timing" value={s.timing} notify={notify} />
          </div>
        </details>
      </div>
    </Panel>
  );
}
