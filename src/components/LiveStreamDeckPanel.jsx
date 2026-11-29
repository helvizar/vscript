// VScript V3 (Batch 3B) - Live Stream Topic & Q&A Deck Mode.
// Props: { onBackToScript } (optional). Decks persist through loadLiveStreamDecks / upsertLiveStreamDeck /
// deleteLiveStreamDeck. A default Dio V. deck is created automatically when none exists.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createLiveStreamDeck } from '../core/schema.js';
import { deleteLiveStreamDeck, loadLiveStreamDecks, upsertLiveStreamDeck } from '../core/storageAdapter.js';
import { generateLiveStreamDeck } from '../core/geminiService.js';

// ---------------------------------------------------------------------------
// Theme + constants
// ---------------------------------------------------------------------------

const C = {
  bg: '#09090b',
  surface: '#121216',
  surface2: '#18181d',
  border: '#26262e',
  borderSoft: '#1d1d24',
  text: '#ece9e4',
  muted: '#8b8b96',
  amber: '#f59e0b',
  pink: '#f28da8',
  green: '#34d399',
  red: '#f87171',
};

const CSS = `
.ls-root *{box-sizing:border-box}
.ls-root button:focus-visible,.ls-root input:focus-visible,.ls-root textarea:focus-visible,.ls-root select:focus-visible{outline:2px solid ${C.amber};outline-offset:2px}
.ls-btn:not(:disabled):hover{filter:brightness(1.14)}
.ls-btn:disabled{opacity:.45;cursor:not-allowed}
.ls-root ::selection{background:${C.amber}55}
@media (prefers-reduced-motion:reduce){.ls-root *{transition:none!important}}
`;

// Bahasa Indonesia creator content. Each required guardrail has a detector so the deck can show what is missing.
const REQUIRED_BOUNDARIES = [
  { key: 'birthday', label: 'Birthday Dec 24', re: /24\s*desember/i, text: 'Ulang tahun Dio jatuh pada 24 Desember. Jangan ubah tanggal ini.' },
  {
    key: 'work',
    label: 'Work is not IT',
    re: /\bIT\b|bidang\s+IT|dunia\s+IT/i,
    text: 'Pekerjaan Dio bukan di bidang IT. Kalau ditanya soal kerja, jawab santai tanpa detail dan jangan arahkan ke dunia IT.',
  },
  {
    key: 'singing',
    label: 'Singing taboo',
    re: /nyanyi/i,
    text: 'Jangan menyanyi walau diminta chat: Dio punya pantangan menyanyi. Tolak dengan santai.',
  },
  {
    key: 'personal',
    label: 'No real age / city',
    re: /usia|umur|lokasi|domisili|tinggal di|kota/i,
    text: 'Jangan sebut usia asli atau kota/lokasi tinggal Dio. Alihkan dengan santai kalau ada yang menanyakan.',
  },
  {
    key: 'ears',
    label: 'Plain ears',
    re: /anting|tindik/i,
    text: 'Jangan menyebut atau menunjukkan anting atau tindik: telinga Dio selalu polos.',
  },
  {
    key: 'spoiler',
    label: 'No spoilers',
    re: /bocor|spoiler|belum\s+rilis/i,
    text: 'Jangan membocorkan alur episode yang belum rilis.',
  },
];

const MOODS = [
  { label: 'Relaxed & Casual', value: 'santai dan hangat' },
  { label: 'Cozy & Comforting', value: 'hangat, nyaman, menemani' },
  { label: 'Sleepy Late-Night', value: 'ngantuk tengah malam, pelan' },
  { label: 'Playful', value: 'playful dan jahil ringan' },
  { label: 'Calm Night Ride', value: 'tenang, vibes naik motor malam' },
];

// Flags age / location mentions so the creator can catch them before going live.
const PERSONAL_FACT_RE = /\b\d{2}\s*tahun\b|\bumur\b|\busia\b|tinggal di|domisili/i;

function starterDeck() {
  return createLiveStreamDeck({ safeLoreBoundaries: REQUIRED_BOUNDARIES.map((b) => b.text) });
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function buildRundown(deck) {
  const numbered = (list) => (list.length ? list.map((t, i) => `${i + 1}. ${t}`).join('\n') : '(none)');
  const bullets = (list) => (list.length ? list.map((t) => `- ${t}`).join('\n') : '(none)');
  return [
    `LIVE STREAM RUNDOWN: ${deck.sessionTitle || 'Untitled session'}`,
    '',
    'CASUAL TOPICS',
    numbered(deck.casualTopics),
    '',
    'CHAT INTERACTION PROMPTS',
    numbered(deck.chatPrompts),
    '',
    'SAFE LORE BOUNDARIES (keep these in mind while live)',
    bullets(deck.safeLoreBoundaries),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// UI primitives
// ---------------------------------------------------------------------------

const BTN = {
  primary: { background: C.amber, color: '#1a1205', border: `1px solid ${C.amber}` },
  pink: { background: `${C.pink}1f`, color: C.pink, border: `1px solid ${C.pink}66` },
  ghost: { background: C.surface2, color: C.text, border: `1px solid ${C.border}` },
  success: { background: `${C.green}1f`, color: C.green, border: `1px solid ${C.green}66` },
  danger: { background: `${C.red}14`, color: C.red, border: `1px solid ${C.red}55` },
};

function Btn({ variant = 'ghost', small, onClick, disabled, children, title, style, ariaLabel }) {
  return (
    <button
      type="button"
      className="ls-btn"
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      style={{
        ...BTN[variant],
        borderRadius: 8,
        padding: small ? '4px 9px' : '9px 15px',
        fontSize: small ? 12 : 13,
        fontWeight: 600,
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {children}
    </button>
  );
}

function CopyBtn({ getText, label = 'Copy', variant = 'ghost', small, disabled }) {
  const [state, setState] = useState('idle');
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = async () => {
    const text = String(typeof getText === 'function' ? getText() : getText ?? '');
    let next = 'empty';
    if (text.trim()) next = (await copyText(text)) ? 'copied' : 'failed';
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1700);
  };

  const text = { idle: label, copied: 'Copied!', empty: 'Nothing to copy', failed: 'Copy failed' }[state];
  return (
    <Btn small={small} variant={state === 'copied' ? 'success' : state === 'idle' ? variant : 'danger'} disabled={disabled} onClick={run}>
      {text}
    </Btn>
  );
}

const TONES = {
  ok: { c: C.green, bg: `${C.green}14` },
  warn: { c: C.amber, bg: `${C.amber}14` },
  bad: { c: C.red, bg: `${C.red}14` },
  info: { c: C.muted, bg: '#ffffff0a' },
};

function Chip({ tone = 'info', children }) {
  const t = TONES[tone];
  return (
    <span style={{ color: t.c, background: t.bg, border: `1px solid ${t.c}40`, borderRadius: 999, padding: '2px 9px', fontSize: 11.5, fontWeight: 600, lineHeight: 1.5, display: 'inline-block' }}>
      {children}
    </span>
  );
}

const inputStyle = {
  width: '100%',
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  padding: '8px 10px',
  fontSize: 13.5,
  lineHeight: 1.5,
  fontFamily: 'inherit',
  resize: 'vertical',
};

/** Draft-then-commit-on-blur text field. onCommit may return false to revert. */
function Field({ label, value, onCommit, multiline, rows = 2, placeholder }) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);

  const commit = () => {
    if (draft === (value ?? '')) return;
    if (onCommit(draft) === false) setDraft(value ?? '');
  };
  const common = { value: draft, placeholder, onChange: (e) => setDraft(e.target.value), onBlur: commit, style: inputStyle };
  return (
    <label style={{ display: 'block' }}>
      {label && <span style={{ display: 'block', fontSize: 12.5, color: C.muted, fontWeight: 600, marginBottom: 5 }}>{label}</span>}
      {multiline ? <textarea rows={rows} {...common} /> : <input type="text" {...common} />}
    </label>
  );
}

/** Editable list card: edit in place, remove, add, copy item, copy all. */
function ListCard({ title, subtitle, accent, items, addPlaceholder, onChange, flagPersonal, copyHeading, emptyText }) {
  const [newItem, setNewItem] = useState('');

  const add = () => {
    const v = newItem.trim();
    if (!v) return;
    onChange([...items, v]);
    setNewItem('');
  };
  const edit = (i, v) => {
    const t = v.trim();
    onChange(t ? items.map((x, k) => (k === i ? t : x)) : items.filter((_, k) => k !== i));
    return true;
  };
  const remove = (i) => onChange(items.filter((_, k) => k !== i));

  return (
    <section style={{ background: C.surface, border: `1px solid ${C.border}`, borderTop: `3px solid ${accent}`, borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{title}</h2>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: C.muted, lineHeight: 1.5 }}>{subtitle}</p>
        </div>
        <CopyBtn small label="Copy All" getText={() => (items.length ? `${copyHeading}\n${items.map((t, i) => `${i + 1}. ${t}`).join('\n')}` : '')} />
      </header>

      {items.length === 0 && <div style={{ fontSize: 12.5, color: C.muted, border: `1px dashed ${C.border}`, borderRadius: 8, padding: 14, textAlign: 'center' }}>{emptyText}</div>}

      {items.map((t, i) => (
        <div key={i} style={{ background: C.surface2, border: `1px solid ${C.borderSoft}`, borderRadius: 10, padding: 8 }}>
          <Field value={t} multiline rows={2} onCommit={(v) => edit(i, v)} />
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
            {flagPersonal && PERSONAL_FACT_RE.test(t) && <Chip tone="bad">Mentions age or location</Chip>}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <CopyBtn small getText={t} />
              <Btn small variant="danger" ariaLabel={`Remove item ${i + 1}`} onClick={() => remove(i)}>Remove</Btn>
            </span>
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
        <input
          type="text"
          value={newItem}
          placeholder={addPlaceholder}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          style={{ ...inputStyle, resize: 'none' }}
          aria-label={`Add to ${title}`}
        />
        <Btn variant="primary" disabled={!newItem.trim()} onClick={add}>Add</Btn>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export default function LiveStreamDeckPanel({ onBackToScript }) {
  const [decks, setDecks] = useState([]);
  const [activeId, setActiveId] = useState('');
  const [ready, setReady] = useState(false);
  const [topicIdea, setTopicIdea] = useState('');
  const [mood, setMood] = useState(MOODS[0].value);
  const [refreshActive, setRefreshActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);
  const decksRef = useRef(decks);
  decksRef.current = decks;
  const activeRef = useRef('');
  activeRef.current = activeId;

  const flash = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Initial load: auto-create a default deck when none exists.
  useEffect(() => {
    let list = loadLiveStreamDecks();
    if (list.length === 0) {
      const fresh = starterDeck();
      try {
        list = [upsertLiveStreamDeck(fresh)];
      } catch (e) {
        list = [fresh];
        setError(e?.message || 'Could not save the default deck.');
      }
    }
    setDecks(list);
    setActiveId(list[0].id);
    setReady(true);
  }, []);

  const active = decks.find((d) => d.id === activeId) || null;

  const persist = useCallback((deck) => {
    try {
      const saved = upsertLiveStreamDeck(deck);
      setDecks((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)]);
      setError('');
      return saved;
    } catch (e) {
      setError(e?.message || 'Could not save the deck.');
      return null;
    }
  }, []);

  const patchActive = (patch) => {
    const current = decksRef.current.find((d) => d.id === activeRef.current);
    if (!current) return;
    persist({ ...current, ...patch });
  };

  const newDeck = () => {
    const saved = persist(starterDeck());
    if (saved) {
      setActiveId(saved.id);
      flash('New deck created');
    }
  };

  const removeDeck = () => {
    if (!active) return;
    if (!window.confirm(`Delete the deck "${active.sessionTitle || 'Untitled'}"? This cannot be undone.`)) return;
    try {
      let remaining = deleteLiveStreamDeck(active.id);
      if (remaining.length === 0) {
        remaining = [upsertLiveStreamDeck(starterDeck())];
      }
      setDecks(remaining);
      setActiveId(remaining[0].id);
      setError('');
      flash('Deck deleted');
    } catch (e) {
      setError(e?.message || 'Could not delete the deck.');
    }
  };

  const runGenerate = async () => {
    setBusy(true);
    setError('');
    try {
      const existingDeck = refreshActive && active ? active : undefined;
      const { modelUsed, fellBack, ...deck } = await generateLiveStreamDeck({ topicIdea: topicIdea.trim(), mood, existingDeck });
      const saved = persist(deck);
      if (saved) {
        setActiveId(saved.id);
        flash('Live stream deck generated');
      }
    } catch (e) {
      setError(e?.message || 'Could not generate the deck. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const restoreBoundaries = () => {
    if (!active) return;
    const missing = REQUIRED_BOUNDARIES.filter((b) => !active.safeLoreBoundaries.some((x) => b.re.test(x))).map((b) => b.text);
    if (!missing.length) return;
    patchActive({ safeLoreBoundaries: [...active.safeLoreBoundaries, ...missing] });
    flash(`${missing.length} guardrail${missing.length > 1 ? 's' : ''} restored`);
  };

  if (!ready || !active) {
    return (
      <div className="ls-root" style={{ background: C.bg, color: C.muted, padding: 32, borderRadius: 12, border: `1px solid ${C.border}` }}>
        <style>{CSS}</style>
        Loading live stream decks...
      </div>
    );
  }

  const boundaryStatus = REQUIRED_BOUNDARIES.map((b) => ({ ...b, ok: active.safeLoreBoundaries.some((x) => b.re.test(x)) }));
  const missingCount = boundaryStatus.filter((b) => !b.ok).length;

  return (
    <div className="ls-root" style={{ background: C.bg, color: C.text, display: 'flex', flexDirection: 'column', gap: 16, padding: 2 }}>
      <style>{CSS}</style>

      {/* Header / deck picker */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ marginRight: 'auto' }}>
          <div style={{ fontSize: 12, color: C.pink, fontWeight: 700 }}>Live Stream Mode</div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Topic & Q&A Deck</div>
        </div>
        <select
          aria-label="Active deck"
          value={activeId}
          onChange={(e) => setActiveId(e.target.value)}
          style={{ ...inputStyle, width: 'auto', maxWidth: 260, resize: 'none' }}
        >
          {decks.map((d) => (
            <option key={d.id} value={d.id}>
              {d.sessionTitle || 'Untitled deck'}
            </option>
          ))}
        </select>
        <Btn onClick={newDeck}>New Deck</Btn>
        <Btn variant="danger" onClick={removeDeck}>Delete Deck</Btn>
        {typeof onBackToScript === 'function' && <Btn variant="pink" onClick={onBackToScript}>Back to Script Workspace</Btn>}
      </div>

      {error && (
        <div role="alert" style={{ background: `${C.red}14`, border: `1px solid ${C.red}55`, color: C.red, borderRadius: 10, padding: '10px 14px', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error" style={{ background: 'none', border: 'none', color: C.red, cursor: 'pointer', fontSize: 16 }}>×</button>
        </div>
      )}

      {/* AI Deck Generator */}
      <section style={{ background: C.surface, border: `1px solid ${C.border}`, borderLeft: `3px solid ${C.amber}`, borderRadius: 12, padding: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>AI Deck Generator</div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.muted }}>Describe the stream idea and mood. Topics and prompts are written in Bahasa Indonesia.</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ flex: '2 1 280px' }}>
            <span style={{ display: 'block', fontSize: 12.5, color: C.muted, fontWeight: 600, marginBottom: 5 }}>Topic idea</span>
            <input
              type="text"
              value={topicIdea}
              onChange={(e) => setTopicIdea(e.target.value)}
              placeholder="e.g. ngobrol santai sambil kerja malam"
              style={{ ...inputStyle, resize: 'none' }}
            />
          </label>
          <label style={{ flex: '1 1 200px' }}>
            <span style={{ display: 'block', fontSize: 12.5, color: C.muted, fontWeight: 600, marginBottom: 5 }}>Mood</span>
            <select value={mood} onChange={(e) => setMood(e.target.value)} style={{ ...inputStyle, resize: 'none' }}>
              {MOODS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </label>
          <Btn variant="primary" disabled={busy} onClick={runGenerate} style={{ padding: '10px 18px' }}>
            {busy ? 'Generating...' : 'Generate Live Stream Deck'}
          </Btn>
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12.5, color: C.muted, cursor: 'pointer' }}>
          <input type="checkbox" checked={refreshActive} onChange={(e) => setRefreshActive(e.target.checked)} />
          Refresh the active deck (keeps its good items). Turn off to create a separate new deck.
        </label>
      </section>

      {/* Session title + rundown */}
      <section style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 300px' }}>
          <Field label="Session title" value={active.sessionTitle} placeholder="Live Ngobrol Santai bareng Dio" onCommit={(v) => patchActive({ sessionTitle: v.trim() })} />
        </div>
        <CopyBtn variant="primary" label="Copy Full Stream Rundown" getText={() => buildRundown(active)} />
      </section>

      {/* Three cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, alignItems: 'start' }}>
        <ListCard
          title="Casual Topics"
          subtitle="Relaxed talking points: late-night work yapping, motorcycle rides, daily life."
          accent={C.amber}
          items={active.casualTopics}
          addPlaceholder="Add a talking point"
          copyHeading="CASUAL TOPICS"
          emptyText="No topics yet. Add one or generate a deck."
          flagPersonal
          onChange={(list) => patchActive({ casualTopics: list })}
        />
        <ListCard
          title="Chat Interaction Prompts"
          subtitle="Questions and polls that keep chat talking."
          accent={C.pink}
          items={active.chatPrompts}
          addPlaceholder="Add a question or poll"
          copyHeading="CHAT INTERACTION PROMPTS"
          emptyText="No prompts yet. Add one or generate a deck."
          flagPersonal
          onChange={(list) => patchActive({ chatPrompts: list })}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          <ListCard
            title="Safe Lore Boundaries"
            subtitle="Guardrails for Dio while live: birthday Dec 24, non-IT work, singing taboo, no real age or city."
            accent={C.green}
            items={active.safeLoreBoundaries}
            addPlaceholder="Add a guardrail"
            copyHeading="SAFE LORE BOUNDARIES"
            emptyText="No guardrails. Restore the required ones below."
            onChange={(list) => patchActive({ safeLoreBoundaries: list })}
          />
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Required guardrails</span>
              <Btn small variant={missingCount ? 'primary' : 'ghost'} disabled={!missingCount} onClick={restoreBoundaries}>
                {missingCount ? `Restore ${missingCount} missing` : 'All present'}
              </Btn>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {boundaryStatus.map((b) => (
                <Chip key={b.key} tone={b.ok ? 'ok' : 'bad'}>{b.ok ? b.label : `Missing: ${b.label}`}</Chip>
              ))}
            </div>
          </div>
        </div>
      </div>

      {toast && (
        <div role="status" style={{ position: 'fixed', right: 20, bottom: 20, background: C.surface, color: C.green, border: `1px solid ${C.green}66`, borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 600, zIndex: 50, boxShadow: '0 8px 30px #000a' }}>
          {toast}
        </div>
      )}
    </div>
  );
}
