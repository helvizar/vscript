import { createContinuityPreset } from '../core/schema.js';
import { saveContinuityPreset } from '../core/storageAdapter.js';
import { BUTTON_GHOST, BUTTON_PRIMARY, CARD } from './formKit.jsx';

// Series tab, lower area: Quick-Start Series Templates (1-click presets) + a Part 1 -> Part 2 Continuity Guide.
// Props: presets, episodes, onCreated(), notify

const TEMPLATES = [
  {
    id: 'militer',
    name: 'Militer Arc',
    blurb: 'Dio is deployed. Late-night calls, a promise to come home. 3-part arc.',
    preset: {
      seriesName: 'Militer Arc',
      universeSetting: 'Tactical / Outdoor',
      pillar: 'Boyfriend POV: Drama',
      pronounRegister: 'aku - kamu',
      previousEvents: [],
      activeNotes: 'Dio prajurit yang sering dinas jauh. Komunikasi lewat telepon malam hari. Dio tidak pernah menyanyi. Part berikutnya selalu mulai dari janji terakhir di part sebelumnya.',
    },
  },
  {
    id: 'bf-pov',
    name: 'Boyfriend POV',
    blurb: 'Dio as your boyfriend: comfort after a rough day, small teasing, exclusive attention.',
    preset: {
      seriesName: 'Boyfriend POV',
      universeSetting: 'Indonesian Domestic / Rumah / Kost',
      pillar: 'Boyfriend POV: Drama',
      pronounRegister: 'aku - kamu',
      previousEvents: [],
      activeNotes: 'Pendengar adalah pacar Dio. Dio hangat, sedikit usil, selalu memanggil "kamu" satu orang saja. Dio naik motor, alergi air mata (matanya langsung perih).',
    },
  },
  {
    id: 'comfort',
    name: 'Comfort Slice-of-Life',
    blurb: 'Quiet evenings at the kos: rain, tea, a Vespa outside. Soft, slow, no big drama.',
    preset: {
      seriesName: 'Comfort Slice-of-Life',
      universeSetting: 'Indonesian Domestic / Rumah / Kost',
      pillar: 'Nemenin Kamu Tidur',
      pronounRegister: 'aku - kamu',
      previousEvents: [],
      activeNotes: 'Suasana kos, hujan tipis, Vespa matic di depan. Tempo pelan, banyak jeda napas, tanpa konflik besar. Ending selalu menidurkan pendengar.',
    },
  },
];

const Arrow = () => (
  <svg width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-[#D4A359]">
    <path d="M2 12h34M28 4l8 8-8 8" />
  </svg>
);

function Templates({ presets, onCreated, notify }) {
  const create = (t) => {
    try {
      saveContinuityPreset(createContinuityPreset(t.preset));
      onCreated?.();
      notify?.('ok', `${t.name} preset created. Edit it in the list above.`);
    } catch (e) {
      notify?.('error', e.message);
    }
  };
  return (
    <section aria-labelledby="tpl-title" className={`${CARD} min-w-0 p-4`}>
      <h3 id="tpl-title" className="text-[15px] font-semibold text-zinc-100">Quick-start series templates</h3>
      <p className="mt-0.5 text-[13px] text-zinc-500">One click creates a ready preset with universe, pillar, pronouns and continuity notes.</p>
      <ul className="mt-3 space-y-2.5">
        {TEMPLATES.map((t) => {
          const exists = presets.some((p) => p.seriesName.trim().toLowerCase() === t.name.toLowerCase());
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-100">{t.name}</p>
                <p className="text-[13px] text-zinc-400">{t.blurb}</p>
                <p className="mt-1 text-xs text-zinc-500">{t.preset.universeSetting} · {t.preset.pillar} · {t.preset.pronounRegister}</p>
              </div>
              <button type="button" onClick={() => create(t)} disabled={exists} className={exists ? BUTTON_GHOST : BUTTON_PRIMARY}>
                {exists ? 'Already added' : 'Create preset'}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Guide({ presets, episodes }) {
  const linked = episodes.filter((e) => e.continuityPresetId);
  const recaps = linked.filter((e) => e.seriesRecap.trim());
  const steps = [
    ['Part 1 ends', 'Write the recap and a "Status:" line (where Dio and the listener stand).', recaps.length > 0],
    ['Link Part 2', 'Pick the same series for the next episode. The recap is fed to the AI.', linked.length > 1],
    ['Part 2 opens', 'Open with a callback to the last promise. Never re-explain Part 1.', false],
  ];
  return (
    <section aria-labelledby="guide-title" className={`${CARD} min-w-0 p-4`}>
      <h3 id="guide-title" className="text-[15px] font-semibold text-zinc-100">Part 1 to Part 2 continuity guide</h3>
      <p className="mt-0.5 text-[13px] text-zinc-500">{presets.length} {presets.length === 1 ? 'series' : 'series'} · {linked.length} linked episodes · {recaps.length} recaps written</p>
      <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-stretch">
        {steps.map(([title, text, done], i) => (
          <div key={title} className="flex min-w-0 flex-1 items-center gap-2">
            <div className={`min-w-0 flex-1 rounded-lg border p-3 ${done ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-[#27272a] bg-[#09090b]'}`}>
              <p className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#F0789E]/15 text-xs text-[#F0789E]">{i + 1}</span>
                {title}
                {done && <span className="text-xs font-medium text-emerald-400">done</span>}
              </p>
              <p className="mt-1 text-[13px] text-zinc-400">{text}</p>
            </div>
            {i < steps.length - 1 && <Arrow />}
          </div>
        ))}
      </div>
      <ul className="mt-3 space-y-1 text-[13px] text-zinc-400">
        <li>Keep the same pronoun register across parts (aku - kamu).</li>
        <li>Carry canon forward: tear allergy, motorcycle, never sings, ear stud and silver rings.</li>
        <li>End Part 1 on an open promise. Close it in Part 2&apos;s Act 5.</li>
      </ul>
    </section>
  );
}

export default function SeriesStarter({ presets, episodes, onCreated, notify }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2" aria-label="Series templates and continuity guide">
      <Templates presets={presets} onCreated={onCreated} notify={notify} />
      <Guide presets={presets} episodes={episodes} />
    </div>
  );
}
