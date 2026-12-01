import { useEffect, useState } from 'react';
import { deleteContinuityPreset, loadContinuityPresets, saveContinuityPreset } from '../core/storageAdapter.js';
import {
  DEFAULT_PRONOUN_REGISTER,
  PLAYLIST_PILLARS,
  PRONOUN_REGISTERS,
  SCENE_SETTINGS,
  createContinuityPreset,
} from '../core/schema.js';
import { BUTTON_GHOST, BUTTON_PRIMARY, Badge, CARD, Field, INPUT } from './formKit.jsx';
import { buildContinuityContext, priorSeriesEpisodes } from '../core/seriesContext.js';

// Series tab: Series Continuity & Universe Presets (moved here from Settings). Changes save instantly.


const toDraft = (p, isNew) => ({
  id: p.id,
  seriesName: p.seriesName,
  universeSetting: p.universeSetting,
  pillar: p.pillar,
  pronounRegister: p.pronounRegister,
  eventsText: p.previousEvents.join('\n'),
  activeNotes: p.activeNotes,
  isNew,
});

const cleanEvents = (text) =>
  String(text)
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

function PresetCard({ preset, onEdit, onDelete }) {
  const shown = preset.previousEvents.slice(0, 3);
  const extra = preset.previousEvents.length - shown.length;
  const updated = new Date(preset.updatedAt);
  return (
    <li className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-zinc-100">{preset.seriesName || 'Untitled series'}</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {preset.universeSetting && <Badge tone="idle">{preset.universeSetting}</Badge>}
            {preset.pillar && <Badge tone="idle">{preset.pillar}</Badge>}
            <Badge tone="idle">{preset.pronounRegister}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onEdit(preset)} className={BUTTON_GHOST}>
            Edit
          </button>
          <button type="button" onClick={() => onDelete(preset)} className={`${BUTTON_GHOST} hover:text-rose-400`}>
            Delete
          </button>
        </div>
      </div>

      {shown.length > 0 ? (
        <ul className="mt-2.5 space-y-1 text-sm text-zinc-400">
          {shown.map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              <span>{e}</span>
            </li>
          ))}
          {extra > 0 && <li className="text-xs text-zinc-500">+{extra} more events</li>}
        </ul>
      ) : (
        <p className="mt-2.5 text-xs text-zinc-500">No previous events yet.</p>
      )}

      {preset.activeNotes && <p className="mt-2 text-xs leading-relaxed text-zinc-500">Notes: {preset.activeNotes}</p>}

      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-zinc-400 hover:text-zinc-200">Preview what the AI receives</summary>
        <pre className="mt-1.5 whitespace-pre-wrap rounded-lg border border-[#27272a] bg-[#121215] p-2 text-xs leading-relaxed text-zinc-400">
          {buildContinuityContext(preset)}
        </pre>
      </details>

      {!Number.isNaN(updated.getTime()) && <p className="mt-2 text-xs text-zinc-600">Updated {updated.toLocaleDateString()}</p>}
    </li>
  );
}

function ContinuitySection({ refreshKey, onPresetsChanged }) {
  const [presets, setPresets] = useState([]);
  const [draft, setDraft] = useState(null); // null = list view; object = create/edit form
  const [error, setError] = useState('');

  // Reload when Settings closes (a backup import there can change presets).
  useEffect(() => {
    setPresets(loadContinuityPresets());
    setDraft(null);
    setError('');
  }, [refreshKey]);

  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const startNew = () => {
    setError('');
    setDraft(
      toDraft(
        createContinuityPreset({
          universeSetting: SCENE_SETTINGS[0],
          pillar: PLAYLIST_PILLARS[0],
          pronounRegister: DEFAULT_PRONOUN_REGISTER,
        }),
        true
      )
    );
  };

  const save = () => {
    if (!draft.seriesName.trim()) {
      setError('Series name is required.');
      return;
    }
    try {
      saveContinuityPreset({
        id: draft.id,
        seriesName: draft.seriesName,
        universeSetting: draft.universeSetting,
        pillar: draft.pillar,
        pronounRegister: draft.pronounRegister,
        previousEvents: cleanEvents(draft.eventsText),
        activeNotes: draft.activeNotes,
      });
      setPresets(loadContinuityPresets());
      onPresetsChanged?.();
      setDraft(null);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  };

  const remove = (preset) => {
    if (!window.confirm(`Delete the continuity preset "${preset.seriesName || 'Untitled series'}"? Episodes linked to it keep their text but lose the link.`)) return;
    try {
      setPresets(deleteContinuityPreset(preset.id));
      onPresetsChanged?.();
      setError('');
    } catch (e) {
      setError(e.message);
    }
  };

  const eventCount = draft ? cleanEvents(draft.eventsText).length : 0;

  return (
    <section aria-labelledby="continuity-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="continuity-title" className="text-sm font-medium text-zinc-200">
            Series Continuity & Universe Presets
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
            Save what happened in Part 1 once. Attach the preset to a Part 2+ episode and the AI treats those events as canon, with the same universe,
            pillar and pronouns. Write events and notes in Bahasa Indonesia. Changes save instantly.
          </p>
        </div>
        {!draft && (
          <button type="button" onClick={startNew} className={BUTTON_PRIMARY}>
            New preset
          </button>
        )}
      </div>

      {draft && (
        <div className="space-y-3 rounded-lg border border-amber-500/30 bg-[#09090b] p-4">
          <h4 className="text-sm font-semibold text-zinc-100">{draft.isNew ? 'New continuity preset' : 'Edit continuity preset'}</h4>

          <Field id="cont-name" label="Series name">
            <input
              id="cont-name"
              value={draft.seriesName}
              onChange={(e) => set('seriesName', e.target.value)}
              placeholder="e.g. Hujan di Kost Dio"
              autoComplete="off"
              className={INPUT}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="cont-universe" label="Universe setting" hint="Pick a preset or type your own.">
              <input
                id="cont-universe"
                list="cont-universe-list"
                value={draft.universeSetting}
                onChange={(e) => set('universeSetting', e.target.value)}
                autoComplete="off"
                className={INPUT}
              />
              <datalist id="cont-universe-list">
                {SCENE_SETTINGS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field id="cont-pillar" label="Content pillar" hint="Pick a preset or type your own.">
              <input
                id="cont-pillar"
                list="cont-pillar-list"
                value={draft.pillar}
                onChange={(e) => set('pillar', e.target.value)}
                autoComplete="off"
                className={INPUT}
              />
              <datalist id="cont-pillar-list">
                {PLAYLIST_PILLARS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
          </div>

          <Field id="cont-pronoun" label="Pronoun register" hint="How Dio and the listener address each other.">
            <input
              id="cont-pronoun"
              list="cont-pronoun-list"
              value={draft.pronounRegister}
              onChange={(e) => set('pronounRegister', e.target.value)}
              autoComplete="off"
              className={INPUT}
            />
            <datalist id="cont-pronoun-list">
              {PRONOUN_REGISTERS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field
            id="cont-events"
            label="Previous events"
            badge={{ tone: eventCount ? 'ok' : 'idle', label: `${eventCount} ${eventCount === 1 ? 'event' : 'events'}` }}
            hint="One event per line, in order. Leading bullets or numbers are removed."
          >
            <textarea
              id="cont-events"
              value={draft.eventsText}
              onChange={(e) => set('eventsText', e.target.value)}
              rows={6}
              placeholder={'Dio menemani kamu saat demam di kost\nKamu tahu Dio alergi air mata\nDio berjanji datang lagi hari Minggu'}
              className={`${INPUT} resize-y`}
            />
          </Field>

          <Field id="cont-notes" label="Active notes" hint="Open threads, promises or mood the next part must keep.">
            <textarea
              id="cont-notes"
              value={draft.activeNotes}
              onChange={(e) => set('activeNotes', e.target.value)}
              rows={3}
              placeholder="Janji Minggu belum ditepati, Dio masih canggung soal itu"
              className={`${INPUT} resize-y`}
            />
          </Field>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setDraft(null); setError(''); }} className={BUTTON_GHOST}>
              Cancel
            </button>
            <button type="button" onClick={save} className={BUTTON_PRIMARY}>
              {draft.isNew ? 'Create preset' : 'Save changes'}
            </button>
          </div>
        </div>
      )}

      {!draft &&
        (presets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-4 text-center text-sm text-zinc-500">
            No presets yet. Create one for each series that continues across episodes.
          </p>
        ) : (
          <ul className="space-y-2">
            {presets.map((p) => (
              <PresetCard key={p.id} preset={p} onEdit={(x) => { setError(''); setDraft(toDraft(x, false)); }} onDelete={remove} />
            ))}
          </ul>
        ))}

      {error && (
        <p className="text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}


// Episode recaps: link an episode to a Series and write what happened + where the relationship stands.
// That recap is added to the prompt of every LATER episode in the same Series (AI Auto Structure,
// Manual AI Bridge, AI Suggest Expansion), so sequels keep plot and relationship continuity.
function EpisodeSeriesSection({ episodes, presets, onEpisodeChange }) {
  const known = new Set(presets.map((p) => p.id));
  const linked = (e) => e.continuityPresetId && known.has(e.continuityPresetId);

  if (!episodes.length) return null;

  return (
    <section aria-labelledby="series-eps-title" className="space-y-4">
      <div>
        <h3 id="series-eps-title" className="text-sm font-medium text-zinc-200">
          Episode recaps
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
          Link an episode to a series, then write a short recap and the relationship status at the end of it (Bahasa Indonesia). Later episodes in the same series receive the recaps of the earlier ones
          automatically. Episodes are ordered by creation date.
        </p>
      </div>

      {presets.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-4 text-center text-sm text-zinc-500">Create a continuity preset above first, then link episodes to it here.</p>
      ) : (
        <ul className="space-y-3">
          {[...episodes]
            .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
            .map((ep) => {
              const isLinked = linked(ep);
              const earlier = isLinked ? priorSeriesEpisodes(ep, episodes).length : 0;
              return (
                <li key={ep.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-100">{ep.title || 'Untitled episode'}</span>
                    {isLinked && <Badge tone={earlier ? 'ok' : 'idle'}>{earlier ? `${earlier} earlier ${earlier === 1 ? 'episode' : 'episodes'} feed this one` : 'First in series'}</Badge>}
                    <select
                      value={isLinked ? ep.continuityPresetId : ''}
                      onChange={(e) => onEpisodeChange?.(ep.id, { continuityPresetId: e.target.value })}
                      aria-label={`Series for ${ep.title || 'untitled episode'}`}
                      className="min-h-[2.25rem] max-w-[14rem] rounded-lg border border-[#27272a] bg-[#121215] px-2 py-1.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                    >
                      <option value="">No series</option>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.seriesName || 'Untitled series'}
                        </option>
                      ))}
                    </select>
                  </div>
                  {isLinked && (
                    <Field id={`recap-${ep.id}`} label="Episode recap / relationship status" hint="What happened, and where Dio and the listener stand now. Keep it short and spoiler-safe for sequels.">
                      <textarea
                        id={`recap-${ep.id}`}
                        value={ep.seriesRecap || ''}
                        onChange={(e) => onEpisodeChange?.(ep.id, { seriesRecap: e.target.value })}
                        rows={3}
                        placeholder="Dio menemani kamu saat demam. Kamu mulai nyaman, tapi janji hari Minggu belum ditepati. Status: dekat, masih canggung."
                        className={`${INPUT} resize-y`}
                      />
                    </Field>
                  )}
                </li>
              );
            })}
        </ul>
      )}
    </section>
  );
}

// episodes + onEpisodeChange(id, changes) come from App, which owns and saves the episode list.
export default function SeriesTab({ refreshKey = 0, episodes = [], onEpisodeChange }) {
  const [presets, setPresets] = useState(() => loadContinuityPresets());
  const reload = () => setPresets(loadContinuityPresets());
  useEffect(() => {
    setPresets(loadContinuityPresets());
  }, [refreshKey]);

  return (
    <div className="flex flex-col items-start gap-5">
      <div className={`${CARD} w-full p-5 sm:p-6`}>
        <ContinuitySection refreshKey={refreshKey} onPresetsChanged={reload} />
      </div>
      <div className={`${CARD} w-full p-5 sm:p-6`}>
        <EpisodeSeriesSection episodes={episodes} presets={presets} onEpisodeChange={onEpisodeChange} />
      </div>
    </div>
  );
}
