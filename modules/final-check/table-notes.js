/**
 * table-notes.js - The calls of the notes of a TABLE: "General discussion" + a raised "a", with "a The deadline
 * for..." under the table. They are not Word footnotes, only raised letters, so nothing noticed one the translation
 * lost (E/CN.6/2027/1/Add.1, 2026-12-24).
 *
 * A raised letter counts as a call only when a paragraph of the original starts with that letter raised (the note
 * itself). Calls are counted table by table, not cell by cell: the two tables may split their rows differently.
 * Outside tables (a title "Table 3" + a raised letter) they are counted in the aligned paragraph and its two
 * neighbours. Only calls the translation LACKS are reported.
 *
 * Pure: no DOM, no chrome. ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

const _none = (v) => v === null || v === undefined;
// Raised text made only of single letters: "a", "a, b", "(a)", an Arabic "(\u0623)".
const LETTERS = /^[\s,()\u060c]*\p{L}(?:[\s,()\u060c]+\p{L})*[\s,()\u060c]*$/u;

/**
 * The raised single letters of a paragraph: [{ l, start, end, def }] (def: it opens the paragraph, so it is the
 * note and not its call). Ordinals are left out: "71" + raised "o", "n" + raised "o", "1" + raised "e".
 */
export function raisedLetters(para) {
  const out = [];
  let pos = 0, before = '';
  const runs = [];
  for (const r of (para && para.runs) || []) {   // one raised letter may be cut in several runs
    const t = r.t || '', last = runs[runs.length - 1];
    if (last && last.sup === !!r.sup) last.t += t; else runs.push({ t, sup: !!r.sup });
  }
  const whole = (para && para.text) || '';
  for (const r of runs) {
    if (r.sup && LETTERS.test(r.t)) {
      const m = /\p{L}/gu;
      let x;
      while ((x = m.exec(r.t)) !== null) {
        const l = x[0].toLowerCase();
        // An ordinal: "oae" after a figure inside a text (a cell with only a figure may well call a note).
        const ordinal = /^[oae]$/.test(l) && (/(?:^|[^\p{L}])[nN]$/u.test(before) || (/\d\.?$/.test(before) && /\p{L}{2}/u.test(whole)));
        if (!ordinal) out.push({ l, start: pos + x.index, end: pos + x.index + 1, def: !before.trim() });
      }
    }
    before += r.t;
    pos += r.t.length;
  }
  return out;
}

/** The findings: a call of a table note the translation does not have. */
export function tableNoteIssues(src, tgt, alignment) {
  const defs = new Set();
  const sBy = new Map(), tBy = new Map();
  for (const [m, by] of [[src, sBy], [tgt, tBy]]) for (const p of m.paras) {
    if (p.loc.area !== 'body') continue;
    const list = raisedLetters(p);
    if (list[0] && list[0].def && p.text.trim().length > 3 && m === src) defs.add(list[0].l);
    const calls = list.filter(x => !x.def);
    if (calls.length) by.set(p.id, calls);
  }
  if (!defs.size) return [];
  for (const [id, l] of sBy) { const k = l.filter(x => defs.has(x.l)); if (k.length) sBy.set(id, k); else sBy.delete(id); }
  const issues = [];
  const report = (sp, call, note) => {
    const t = alignment.srcToTgt.get(sp.id);
    const at = sp.text.slice(0, call.start).trim();
    issues.push({
      check: 'footnotes', severity: 'warn',
      title: 'Table note call "' + call.l + '" missing in the target',
      message: 'The source calls the note "' + call.l + '" with a raised letter after "' + (at.length > 60 ? '...' + at.slice(-60) : at) +
        '", and ' + note + ' of the target does not have it: the note is left with nothing pointing to it.',
      sigKey: 'tablenote|' + call.l + '|' + at.slice(-40),
      srcParaId: sp.id, tgtParaId: _none(t) ? null : t,
      srcSpans: [{ start: call.start, end: call.end }], tgtSpans: null, excerpt: ''
    });
  };
  /** Of the calls of `ids`, the ones to report when the translation (`other`) has fewer. */
  const judge = (ids, other, note) => {
    const calls = [];
    for (const id of ids) for (const c of sBy.get(id) || []) calls.push({ id, c });
    const have = [];
    for (const id of other) for (const c of tBy.get(id) || []) have.push({ id, l: c.l });
    let left = calls.length - have.length;
    if (left <= 0) return;
    // First those whose own paragraph has it, then any of the same letter: what remains is what is missing.
    const free = have.slice();
    const take = (f) => { const k = free.findIndex(f); if (k === -1) return false; free.splice(k, 1); return true; };
    const rest = calls.filter(x => !take(h => h.l === x.c.l && h.id === alignment.srcToTgt.get(x.id)))
      .filter(x => !take(h => h.l === x.c.l));
    for (const x of rest) if (left-- > 0) report(src.paras[x.id], x.c, note);
  };
  const idsOf = (t) => (t ? t.rows.flatMap(r => r.flatMap(c => c.paraIds)) : []);
  for (const p of alignment.tablePairs || []) if (p.srcTable && p.tgtTable) judge(idsOf(p.srcTable), idsOf(p.tgtTable), 'the table');
  for (const id of sBy.keys()) {
    const p = src.paras[id], t = alignment.srcToTgt.get(id);
    if (!_none(p.loc.table) || _none(t)) continue;
    judge([id], [t, t - 1, t + 1].filter(x => tgt.paras[x]), 'the paragraph');
  }
  return issues;
}
