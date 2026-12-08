import { useEffect, useRef, useState } from 'react';
import { PHASE_DEFINITIONS, normalizeProductionSheet } from '../core/schema.js';
import { shortLabel, useActionLock } from '../core/uiFeedback.js';
import { BTN_SMALL, CopyBox, CopyButton, INPUT, Panel } from './ui.jsx';

// Production Sheet & English Pixabay SFX keywords. Compact editable rows with 1-click Copy,
// 3-layer Add/Delete feedback + anti-double-click guard, and complete id/name form attributes.

const actName = (key) => `Act ${PHASE_DEFINITIONS.findIndex((d) => d.key === key) + 1 || '?'}`;
const pixabayUrl = (kw) => `https://pixabay.com/sound-effects/search/${encodeURIComponent(kw.trim())}/`;
const MINI = `${INPUT} !py-1.5 text-sm`;

export default function ProductionSheet({ episode, patch, notify }) {
  const sheet = episode.productionSheet || { phases: [], sfx: [] };
  const [flashSfxId, setFlashSfxId] = useState(null);
  const [exitingSfxId, setExitingSfxId] = useState(null);
  const [addLocked, guardAdd] = useActionLock(300);
  const flashTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(flashTimerRef.current), []);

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

  const removeSfx = (row) => {
    if (exitingSfxId === row.id) return;
    setExitingSfxId(row.id);
    const label = shortLabel(row.keyword || row.cue || actName(row.phaseKey), 34);
    setTimeout(() => {
      setSheet((ps) => ({ ...ps, sfx: ps.sfx.filter((r) => r.id !== row.id) }));
      setExitingSfxId((cur) => (cur === row.id ? null : cur));
      notify?.('deleted', `SFX row “${label}” removed.`);
    }, 150);
  };

  const addSfx = () => {
    guardAdd(() => {
      const id = `sfx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      setSheet((ps) => ({
        ...ps,
        sfx: [
          ...ps.sfx,
          { id, phaseKey: 'immersion', cue: 'SFX:', keyword: '', lineNumber: 0, edited: true, manual: true, downloaded: false },
        ],
      }));
      setFlashSfxId(id);
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashSfxId(null), 700);
      notify?.('created', `New SFX row added (${actName('immersion')}).`);
    });
  };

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
      className="!p-3.5"
      action={
        <span className="flex gap-1.5">
          <button
            type="button"
            disabled={addLocked}
            onClick={addSfx}
            className={`${BTN_SMALL} !border-[#34D399]/35 !text-[#34D399] hover:!border-[#34D399]/60 hover:!bg-[#34D399]/10`}
          >
            + SFX row
          </button>
          <CopyButton value={keywords.join('\n')} label="Copy all" notify={notify} />
        </span>
      }
    >
      <div className="space-y-3.5">
        {!hasAny && <p className="text-[13px] text-zinc-500">Empty. Import a SOP, or paste your script and run AI Auto Structure or the Manual AI Bridge.</p>}

        <section aria-label="SFX cues and English Pixabay keywords">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">SFX cues · English Pixabay keywords</h4>
            {sheet.sfx.length > 0 && (
              <span
                title="SFX files already downloaded"
                data-testid="sfx-ready-badge"
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums ${
                  ready === sheet.sfx.length
                    ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-white/[0.12] bg-white/[0.06] text-zinc-300'
                }`}
              >
                {ready}/{sheet.sfx.length} SFX Ready
              </span>
            )}
          </div>
          {sheet.sfx.length === 0 ? (
            <p className="text-[13px] text-zinc-500">No [SFX: ...] cues yet.</p>
          ) : (
            <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
              {sheet.sfx.map((r) => {
                const chkId = `sfx-done-${r.id}`;
                const cueId = `sfx-cue-${r.id}`;
                const kwId = `sfx-kw-${r.id}`;
                return (
                  <li
                    key={r.id}
                    className={`rounded-lg border border-white/[0.06] bg-[#09090B] p-2 ${
                      flashSfxId === r.id ? 'vs-item-enter vs-flash-new' : ''
                    } ${exitingSfxId === r.id ? 'vs-item-exit' : ''}`}
                  >
                    <div className="flex items-center gap-1.5 text-[13px] text-zinc-400">
                      <label htmlFor={chkId} className="flex cursor-pointer items-center gap-2 py-0.5">
                        <input
                          id={chkId}
                          name={chkId}
                          type="checkbox"
                          checked={r.downloaded === true}
                          onChange={(e) => toggleDone(r.id, e.target.checked)}
                          aria-label={`SFX downloaded: ${r.cue}`}
                          className="h-4 w-4 accent-[#34D399]"
                        />
                        <span className="font-semibold text-[#F0789E]">{actName(r.phaseKey)}</span>
                        <span className={r.downloaded ? 'text-[#34D399]' : 'text-zinc-500'}>{r.downloaded ? 'downloaded' : 'to download'}</span>
                      </label>
                      <span className="ml-auto flex shrink-0 gap-1">
                        {r.keyword.trim() && <a href={pixabayUrl(r.keyword)} target="_blank" rel="noopener noreferrer" className={BTN_SMALL}>Pixabay</a>}
                        <CopyButton value={r.keyword} notify={notify} />
                        <button
                          type="button"
                          disabled={exitingSfxId === r.id}
                          onClick={() => removeSfx(r)}
                          aria-label={`Remove SFX row ${r.keyword || r.cue}`}
                          title="Remove SFX row"
                          className={`${BTN_SMALL} !border-[#FB7185]/30 !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/20 hover:!text-rose-200`}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <input
                        id={cueId}
                        name={cueId}
                        value={r.cue}
                        onChange={(e) => editSfx(r.id, { cue: e.target.value })}
                        aria-label={`SFX cue (${actName(r.phaseKey)})`}
                        className={MINI}
                      />
                      <input
                        id={kwId}
                        name={kwId}
                        value={r.keyword}
                        onChange={(e) => editSfx(r.id, { keyword: e.target.value })}
                        placeholder="english keyword"
                        aria-label={`Pixabay keyword (${actName(r.phaseKey)})`}
                        className={`${MINI} font-mono`}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Audio mix and EQ by phase">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Audio mix · EQ · ambience</h4>
            <CopyButton value={PHASE_DEFINITIONS.map((d) => `${d.title}\nEQ: ${mixOf(d.key).eq}\nAmbience: ${mixOf(d.key).ambience}`).join('\n\n')} label="Copy all" notify={notify} />
          </div>
          <ul className="space-y-1">
            {PHASE_DEFINITIONS.map((d, i) => {
              const m = mixOf(d.key);
              const eqId = `mix-eq-${episode.id}-${d.key}`;
              const ambId = `mix-amb-${episode.id}-${d.key}`;
              return (
                <li key={d.key} className="grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                  <span className="text-xs font-semibold tabular-nums text-[#F0789E]" title={d.title}>Act {i + 1}</span>
                  <input
                    id={eqId}
                    name={eqId}
                    value={m.eq}
                    onChange={(e) => editMix(d.key, 'eq', e.target.value)}
                    placeholder="EQ / mix"
                    aria-label={`${d.title} mixing and EQ`}
                    className={MINI}
                  />
                  <input
                    id={ambId}
                    name={ambId}
                    value={m.ambience}
                    onChange={(e) => editMix(d.key, 'ambience', e.target.value)}
                    placeholder="Ambience"
                    aria-label={`${d.title} ambience`}
                    className={MINI}
                  />
                </li>
              );
            })}
          </ul>
        </section>

        <details className="group rounded-lg border border-white/[0.06] bg-[#09090B]">
          <summary className="cursor-pointer px-3 py-1.5 text-sm font-medium text-zinc-300 hover:text-[#FAFAFA]">Notion properties &amp; Shorts cut</summary>
          <div className="space-y-2.5 border-t border-white/[0.06] p-3">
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
