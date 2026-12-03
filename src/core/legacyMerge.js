// VScript v1.5.0 - "Merge Legacy Blocks". Pure.
// Old episodes were stored as dozens (even 100+) of one-line blocks. This folds them into the 5 unified Act cards
// without losing a single spoken line. Blocks are grouped by their phase prefix ("FASE 2: ..." / "ACT 2 ..." / "BABAK 2")
// when the text has one, otherwise by the block's own act number.
// Non-dialogue lines (script title, phase header, editing notes) are taken out of the dialogue:
//   headers -> Act subtitle badge, notes -> EQ / mix field, title -> episode title.

import { PHASE_DEFINITIONS, normalizeBlock, unifyActBlocks } from './schema.js';
import { cleanTitle, extractEditingNotes, isTitleLine, parsePhaseHeader } from './phaseParser.js';

/**
 * Returns { blocks, headers, notes, title, before, after }.
 *   blocks   the unified blocks (one core block per act, expansion scenes untouched)
 *   headers  { phaseKey: { label, time, raw } }       notes  { phaseKey: [text] }
 *   before / after = number of core blocks before and after
 */
export function mergeLegacyBlocks(blocks, previousPhases = []) {
  const list = (Array.isArray(blocks) ? blocks : []).map(normalizeBlock);
  const coreBefore = list.filter((b) => b.kind === 'core').length;
  const hasPrefix = list.some((b) => b.kind === 'core' && b.text.split('\n').some((l) => parsePhaseHeader(l)));
  const headers = {};
  const notes = {};
  let title = '';
  let act = 1;
  let firstCore = true;

  const out = [];
  for (const b of list) {
    if (b.kind !== 'core') {
      out.push(b);
      continue;
    }
    // split the block at every phase header it contains
    const segs = [{ act: hasPrefix ? act : b.act, lines: [] }];
    for (const line of b.text.split('\n')) {
      if (firstCore && line.trim()) {
        firstCore = false;
        if (isTitleLine(line) && !parsePhaseHeader(line)) {
          title = cleanTitle(line);
          continue;
        }
      }
      const h = parsePhaseHeader(line);
      if (h) {
        if (!headers[h.key]) headers[h.key] = { label: h.label, time: h.time, raw: h.raw };
        act = h.num;
        segs.push({ act: h.num, lines: [] });
        continue;
      }
      segs[segs.length - 1].lines.push(line);
    }
    segs.forEach((seg, i) => {
      const { text, notes: found } = extractEditingNotes(seg.lines.join('\n'));
      for (const n of found) (notes[PHASE_DEFINITIONS[seg.act - 1].key] ||= []).push(n.text);
      if (!text.trim()) return;
      out.push(normalizeBlock({ ...b, id: i === 0 ? b.id : `${b.id}_p${i}`, text: text.trim(), act: seg.act }));
    });
  }

  const merged = unifyActBlocks(out, previousPhases);
  return { blocks: merged, headers, notes, title, before: coreBefore, after: merged.filter((x) => x.kind === 'core').length };
}
