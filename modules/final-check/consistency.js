/**
 * consistency.js - The CONSISTENCY of the translation with itself (owner's request, 2026-11-16).
 *
 * Two questions, asked of every sentence of the document:
 *   - samesrc: the same ORIGINAL sentence, translated in two different ways;
 *   - sametgt: the same TRANSLATION used for two different original sentences.
 *
 * WHAT IS A SENTENCE HERE: the same unit the repetitions of Final Check use (propagate.js): a target
 * sentence is paired with its original by POSITION inside the aligned paragraph, only when both split
 * into the same number of sentences; when they do not, the whole paragraph is the unit.
 *
 * WHAT COUNTS AS "THE SAME": blanks collapsed and the typographic quotes read as straight ones
 * (strictKey). Two translations count as DIFFERENT only when they still differ after reading them
 * without capitals, punctuation or blanks (looseKey): a full stop or a capital is not a different
 * translation. Very short texts are left out (a heading, a table cell, "Total"): they are repeated
 * on purpose, and translated by the context.
 *
 * WHAT IS REPORTED: one finding per VARIANT that is not the main one (the most used; the first in the
 * document when they tie), at the first place the variant appears, with how many times it is used.
 * The panel's own repetitions offer (a correction proposes the same change to the same sentence with the
 * same translation) does the rest, so a variant needs only one card.
 *
 * Pure functions: no DOM, no panel state. ASCII only.
 */

import { sentenceSpans } from './note-calls.js';
import { foreignLabel } from './source-lang.js';
/** Fewest words of the ORIGINAL for "same original, different translation". */
export const MIN_WORDS_SAMESRC = 3;
/** Fewest words of the TRANSLATION for "same translation, different original". */
export const MIN_WORDS_SAMETGT = 4;

/** Blanks collapsed, typographic quotes read as straight ones. */
export function strictKey(s) {
  return String(s || '')
    .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Only the letters and figures, in lower case: what two readings must differ in to be different. */
export function looseKey(s) {
  return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function wordCount(s) {
  const m = String(s || '').match(/[\p{L}\p{N}]+/gu);
  return m ? m.length : 0;
}

function hasLetter(s) {
  return /\p{L}/u.test(String(s || ''));
}

/** A document symbol alone ("A/RES/79/1"): it is never translated, so facing other words it is only out of place. */
function isSymbolAlone(s) {
  return /^[A-Z][A-Z0-9.]*(?:\/[A-Za-z0-9.()\-]+)+$/.test(String(s || '').trim());
}

/** Span of the whole paragraph without the blanks around it. */
function wholeSpan(text) {
  const t = String(text || '');
  const start = t.length - t.replace(/^\s+/, '').length;
  return { start, end: t.replace(/\s+$/, '').length };
}

/**
 * The pairs of one aligned paragraph: [{ srcText, tgtText, srcStart, srcEnd, tgtStart, tgtEnd }],
 * sentence by sentence when both sides split the same way, else the paragraph as one pair.
 */
export function pairUnits(srcText, tgtText) {
  const s = String(srcText || ''), t = String(tgtText || '');
  if (!s.trim() || !t.trim()) return [];
  let ss = [], ts = [];
  try { ss = sentenceSpans(s, 'EN'); } catch (_) { ss = []; }
  try { ts = sentenceSpans(t, 'ES'); } catch (_) { ts = []; }
  if (ss.length > 1 && ss.length === ts.length) {
    return ss.map((a, k) => ({
      srcText: strictKey(a.text), tgtText: strictKey(ts[k].text),
      srcStart: a.start, srcEnd: a.end, tgtStart: ts[k].start, tgtEnd: ts[k].end
    }));
  }
  const a = wholeSpan(s), b = wholeSpan(t);
  return [{ srcText: strictKey(s), tgtText: strictKey(t), srcStart: a.start, srcEnd: a.end, tgtStart: b.start, tgtEnd: b.end }];
}

/** Length of the paragraph label that opens a text ("13.\t", "(a) ", "IV. ", "11 - ", "(\u0623) "), or 0. */
function _labelLen(text) {
  const t = String(text || '');
  const m = /^\s*(?:\(?\d{1,4}[.)]|\(?[a-z]\)|[IVXLC]{1,6}\.|[A-Z]\.)[ \t\u00a0]+/.exec(t);
  if (m) return m[0].length;
  const fl = foreignLabel(t);
  if (fl && fl.start < 4) { const ws = /^[ \t\u00a0]*/.exec(t.slice(fl.end)); return fl.end + (ws ? ws[0].length : 0); }
  return 0;
}

/**
 * Every pair of the document, in document order, each with where it is:
 * [{ srcParaId, tgtParaId, srcText, tgtText, srcStart, srcEnd, tgtStart, tgtEnd }].
 * A target paragraph that two original paragraphs map onto is left out (nothing says which
 * of them it translates).
 */
export function documentUnits(src, tgt, alignment) {
  const out = [];
  if (!src || !tgt || !alignment || !alignment.srcToTgt) return out;
  const uses = new Map();
  for (const [, tId] of alignment.srcToTgt) {
    if (tId !== null && tId !== undefined) uses.set(tId, (uses.get(tId) || 0) + 1);
  }
  for (const para of src.paras) {
    const tId = alignment.srcToTgt.get(para.id);
    if (tId === null || tId === undefined || uses.get(tId) !== 1) continue;
    const tp = tgt.paras[tId];
    if (!tp) continue;
    // A paragraph number typed in the text ("13.\tNos comprometemos...") is not part of what is
    // compared: the same sentence under paragraphs 11 and 13 is the same translation.
    const sOff = _labelLen(para.text), tOff = _labelLen(tp.text);
    for (const u of pairUnits(String(para.text || '').slice(sOff), String(tp.text || '').slice(tOff))) {
      u.srcStart += sOff; u.srcEnd += sOff; u.tgtStart += tOff; u.tgtEnd += tOff;
      out.push(Object.assign({ srcParaId: para.id, tgtParaId: tId }, u));
    }
  }
  return out;
}

/**
 * The variants of a group, the main one first: [{ key, units }] -- main = most units, the first in the
 * document when they tie.
 */
function variantsOf(units, keyOf) {
  const byKey = new Map();
  for (const u of units) {
    const k = keyOf(u);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(u);
  }
  return [...byKey.entries()]
    .map(([key, list], i) => ({ key, units: list, order: i }))
    .sort((a, b) => (b.units.length - a.units.length) || (a.order - b.order));
}

/**
 * @param {Object} src  source model
 * @param {Object} tgt  target model (as it now stands, with the reviewer's corrections)
 * @param {Object} alignment  alignModels() result
 * @param {Object} want  { samesrc: boolean, sametgt: boolean }
 * @returns {Array} [{ kind: 'samesrc'|'sametgt', unit, main: {unit, count}, count, total, variants, here }]:
 *   `unit` = the first place of the variant (see documentUnits), `count` = its uses, `main` = the
 *   variant to compare it with (`unit` = its first place, `count` = its uses), `total` = the
 *   uses of the repeated text (all variants). Document order of `unit`. `variants` = EVERY version
 *   of the repeated text, the main one first, each with all its places (`units`), and `here` = the
 *   index of this finding's own in it (user's request, 2026-11-16: the card says which segments
 *   differ, how, and goes to each of them).
 */
export function findInconsistencies(src, tgt, alignment, want) {
  const w = want || {};
  const units = documentUnits(src, tgt, alignment);
  const out = [];

  const collect = (kind, usable, groupKey, variantKey) => {
    const groups = new Map();
    for (const u of units) {
      if (!usable(u) || isSymbolAlone(u.srcText) || isSymbolAlone(u.tgtText)) continue;
      const g = groupKey(u);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(u);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const vars = variantsOf(list, variantKey);
      if (vars.length < 2) continue;
      const main = vars[0];
      const variants = vars.map(v => ({ units: v.units.slice(), count: v.units.length }));
      for (let i = 1; i < vars.length; i++) {
        out.push({
          kind, unit: vars[i].units[0], count: vars[i].units.length,
          main: { unit: main.units[0], count: main.units.length }, total: list.length,
          variants, here: i
        });
      }
    }
  };

  if (w.samesrc) {
    collect('samesrc',
      (u) => hasLetter(u.srcText) && wordCount(u.srcText) >= MIN_WORDS_SAMESRC && looseKey(u.tgtText) !== '',
      (u) => u.srcText,
      (u) => looseKey(u.tgtText));
  }
  if (w.sametgt) {
    collect('sametgt',
      (u) => hasLetter(u.tgtText) && wordCount(u.tgtText) >= MIN_WORDS_SAMETGT && looseKey(u.srcText) !== '',
      (u) => u.tgtText,
      (u) => looseKey(u.srcText));
  }

  // Document order, whatever the group they came from.
  out.sort((a, b) => (a.unit.srcParaId - b.unit.srcParaId) || (a.unit.srcStart - b.unit.srcStart));
  return out;
}
