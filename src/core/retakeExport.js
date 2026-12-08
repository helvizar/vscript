// VScript v1.14.0 - OBS-synced Retake Marker formatters & exporters (Audacity .txt, Premiere/DaVinci .csv, Copy List).
// Pure module: zero DOM/network dependencies beyond string formatting.

import { mmss } from './retakes.js';

const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

/** Cleans stage directions / bracket cues and clips spoken dialogue to ~50 chars for retake logs & markers. */
export function formatRetakeSnippet(rawText, maxLen = 50) {
  const clean = String(rawText || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Baris dialog';
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 18 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Resolves the authoritative timeline timestamp (OBS elapsed if available, else script time). */
export function resolveObsSeconds(mark) {
  if (typeof mark?.obsSec === 'number' && Number.isFinite(mark.obsSec)) return Math.max(0, mark.obsSec);
  if (typeof mark?.sec === 'number' && Number.isFinite(mark.sec)) return Math.max(0, mark.sec);
  if (typeof mark?.scriptSec === 'number' && Number.isFinite(mark.scriptSec)) return Math.max(0, mark.scriptSec);
  return 0;
}

export function resolveScriptSeconds(mark) {
  if (typeof mark?.scriptSec === 'number' && Number.isFinite(mark.scriptSec)) return Math.max(0, mark.scriptSec);
  if (typeof mark?.sec === 'number' && Number.isFinite(mark.sec)) return Math.max(0, mark.sec);
  return 0;
}

/** Chronological order: Take -> OBS/timeline second -> lineIndex. */
export function sortRetakeMarks(marks = []) {
  return [...(Array.isArray(marks) ? marks : [])].sort((a, b) => {
    const tDiff = (a.take || 1) - (b.take || 1);
    if (tDiff !== 0) return tDiff;
    const sDiff = resolveObsSeconds(a) - resolveObsSeconds(b);
    if (Math.abs(sDiff) > 0.01) return sDiff;
    return (a.lineIndex || 0) - (b.lineIndex || 0);
  });
}

/** Formats seconds into non-drop SMPTE timecode `HH:MM:SS:00` for Premiere Pro & DaVinci Resolve CSV import. */
export function formatMarkerTimecode(seconds, fps = 30) {
  const safe = Math.max(0, Number(seconds) || 0);
  const whole = Math.floor(safe);
  const frac = safe - whole;
  const frames = Math.min(fps - 1, Math.max(0, Math.round(frac * fps)));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}:${frames === 0 ? '00' : pad2(frames)}`;
}

const cleanInline = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

/**
 * 1. Audacity Label Track (.txt):
 * Tab-separated `startSec\tendSec\t[Act X] snippet — note`
 */
export function buildAudacityLabelsTxt(marks = []) {
  const sorted = sortRetakeMarks(marks);
  return sorted
    .map((m) => {
      const start = resolveObsSeconds(m);
      const end = start + 2.5;
      const act = cleanInline(m.actLabel || `Act ${m.act || 1}`);
      const snippet = cleanInline(m.snippet || 'Retake');
      const note = cleanInline(m.note);
      const takeTag = m.take && m.take > 1 ? `Take ${m.take} · ` : '';
      const label = `[${takeTag}${act}] ${snippet}${note ? ` — ${note}` : ''}`;
      return `${start.toFixed(2)}\t${end.toFixed(2)}\t${label}`;
    })
    .join('\n');
}

/**
 * 2. Premiere Pro / DaVinci Resolve Marker CSV (.csv):
 * Columns: Marker Name,Description,In,Out,Duration,Marker Type with `HH:MM:SS:00` timecode.
 */
export function buildPremiereMarkersCsv(marks = []) {
  const sorted = sortRetakeMarks(marks);
  const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
  const rows = sorted.map((m, idx) => {
    const startWhole = Math.floor(resolveObsSeconds(m));
    const endWhole = startWhole + 3;
    const scriptClock = m.scriptTime || mmss(resolveScriptSeconds(m));
    const act = cleanInline(m.actLabel || `Act ${m.act || 1}`);
    const note = cleanInline(m.note);
    const snippet = cleanInline(m.snippet || '');
    const name = `${act}${note ? ` - ${note}` : ` - Retake #${idx + 1}`}`;
    const descParts = [`Script ${scriptClock}`];
    if (snippet) descParts.push(`"${snippet}"`);
    if (note) descParts.push(note);
    return [
      csvCell(name),
      csvCell(descParts.join(' — ')),
      csvCell(`${pad2(Math.floor(startWhole / 3600))}:${pad2(Math.floor((startWhole % 3600) / 60))}:${pad2(startWhole % 60)}:00`),
      csvCell(`${pad2(Math.floor(endWhole / 3600))}:${pad2(Math.floor((endWhole % 3600) / 60))}:${pad2(endWhole % 60)}:00`),
      csvCell('00:00:03:00'),
      csvCell('Comment'),
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * 3. Human-readable Copy List:
 * `[OBS 01:42 | Script 01:35] Act 3 — "Bentar..." — Keseleo`
 */
export function buildCopyRetakeList(title, marks = []) {
  const sorted = sortRetakeMarks(marks);
  const multiTake = new Set(sorted.map((m) => m.take || 1)).size > 1;
  const lines = sorted.map((m) => {
    const obsClock = m.obsTime || mmss(resolveObsSeconds(m));
    const scriptClock = m.scriptTime || mmss(resolveScriptSeconds(m));
    const act = cleanInline(m.actLabel || `Act ${m.act || 1}`);
    const snippet = cleanInline(m.snippet);
    const note = cleanInline(m.note);
    const takePrefix = multiTake ? `[Take ${m.take || 1}] ` : '';
    return `${takePrefix}[OBS ${obsClock} | Script ${scriptClock}] ${act}${snippet ? ` — "${snippet}"` : ''}${note ? ` — ${note}` : ''}`;
  });
  return [
    `RETAKE MARKERS — ${cleanInline(title) || 'Untitled episode'} (${sorted.length} ${sorted.length === 1 ? 'mark' : 'marks'})`,
    ...lines,
  ].join('\n');
}

export function retakeExportFilename(title, ext) {
  const slug =
    String(title || 'episode')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'episode';
  return `${slug}-retakes.${ext}`;
}
