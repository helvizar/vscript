import { useCallback, useEffect, useRef, useState } from 'react';

// VScript v1.11.0 - Expressive feedback helpers, unique auto-numbering for Quick Create,
// toast tone normalization, and short anti-double-click action locks.

/** Computes a unique default episode title ("Untitled episode", "Untitled episode 2", ...) that never collides in the UI selector. */
export function nextUntitledEpisodeTitle(episodes = []) {
  const base = 'Untitled episode';
  const taken = new Set(
    episodes.map((e) => (String(e?.title || '').trim() || base).toLowerCase())
  );
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base.toLowerCase()} ${n}`)) {
    n += 1;
  }
  return `${base} ${n}`;
}

/** Short human-readable snippet for toast confirmations ("POV Hujan…"). */
export function shortLabel(text, max = 42) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Untitled';
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Normalizes legacy ('ok' | 'warn' | 'error') and expressive ('created' | 'saved' | 'renamed' | 'deleted' | 'copied' | 'info')
 * toast kinds into semantic presentation variants.
 */
export function resolveToastTone(kind, message = '') {
  if (kind === 'deleted') return 'deleted';
  if (kind === 'error') return 'error';
  if (kind === 'warn') return 'warn';
  if (kind === 'copied' || kind === 'info') return 'info';
  if (kind === 'created' || kind === 'saved' || kind === 'renamed') return 'success';
  const msg = String(message);
  if (/\b(deleted|removed|dihapus)\b/i.test(msg)) return 'deleted';
  if (/\b(copied|disalin)\b/i.test(msg)) return 'info';
  return 'success';
}

/**
 * Brief cooldown lock (default 300ms) preventing accidental double-add or double-delete clicks.
 * Returns [isLocked, guard(fn)].
 */
export function useActionLock(cooldownMs = 300) {
  const lockedRef = useRef(false);
  const timerRef = useRef(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const guard = useCallback(
    (fn) => {
      if (lockedRef.current) return false;
      lockedRef.current = true;
      setLocked(true);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        lockedRef.current = false;
        setLocked(false);
      }, cooldownMs);
      fn?.();
      return true;
    },
    [cooldownMs]
  );

  return [locked, guard];
}
