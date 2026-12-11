/**
 * section-refs.js - Sections and subsections that must come across unchanged.
 *
 * A translation keeps every section label and every reference to a section exactly as the source
 * writes it: "F.", "IV.", "(a)" (Spanish "a)"), "sect. 27.F", "chap. VIII", "annex I". When one of
 * them is lost, added, doubled or changed, no other check sees it: the figure comparisons work on
 * VALUES (in "27.F" against "27" both sides hold 27), and a letter is not a value. The case that
 * started it: a paste segmented "sect. 27.F." as "27." + "F.", and the "F." ended up opening the
 * next sentence ("F. Para obtener...").
 *
 * What is compared (one source text against its translation):
 *   1. LEADING LABEL on one side only: "F. Para obtener..." against "For more...", or the reverse.
 *   2. LETTER AFTER A FIGURE OR NUMERAL lost, added or changed: "27.F" -> "27", "IV.B" -> "IV.C".
 *   3. LETTER OR ROMAN NUMERAL AFTER A REFERENCE WORD (sect., chap., part, annex, art., vol., table,
 *      figure... in both languages) missing or changed: "chap. VIII" -> "cap. VII", "annex I" ->
 *      "anexo II", "sect. B" -> "secc. C". Single-letter numerals included ("chap. V"), which the
 *      QA Checker's numeric pass drops on purpose because elsewhere they are list labels.
 *   4. SUBPARAGRAPH MARKERS that differ: "(a)", "(b)", "(c)" against "a)", "c)", "c)".
 *   5. LEADING LABEL changed in type, case or shape: "IV." -> "4.", "A." -> "a.", "(a)" -> "a.".
 *   6. LABEL WRITTEN TWICE: "F. F. Para...", "a) a)", "27.F.F".
 * The leading-label comparisons (1, 5, and a changed value) can be switched off (opts.leading =
 * false): Final Check reads a paragraph's label from its automatic numbering too, so it does those
 * itself.
 *
 * KEPT QUIET ON PURPOSE. Each comparison needs the source to say something first, or a shape that
 * only a label has. A reference that is missing on one side is only reported when the other text
 * does not hold that identifier anywhere (a translation may name the section in another place).
 * Numbers after a reference word ("chap. 3") are left to the figure comparisons, and so are
 * multi-letter roman numerals when the caller says it compares them already (opts.romansCovered).
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { findParenMarkers } from './subsection-marks-es.js';

const ROMAN_UP = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const ROMAN_LOW = /^m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;

function _isRoman(s) {
  return !!s && (ROMAN_UP.test(s) || ROMAN_LOW.test(s));
}

// ------------------------------------------------------------------ leading labels

// "F.", "IV.", "12.", "(a)", "a)", "(ii)", "aa)" at the very start, followed by a space or the end.
const LEAD_RE = /^(\s*)(\(([A-Za-z]{1,7}|\d{1,3})\)|([A-Za-z]{1,7}|\d{1,3})([.)]))(?=\s|$)/;

/**
 * The label that opens a text, or null.
 * { raw, core, kind:'arabic'|'roman'|'letter', shape:'dot'|'paren', start, end }
 */
export function leadingLabel(text) {
  const s = String(text || '');
  const m = LEAD_RE.exec(s);
  if (!m) return null;
  const core = m[3] || m[4];
  const shape = m[3] ? 'paren' : (m[5] === ')' ? 'paren' : 'dot');
  let kind;
  if (/^\d+$/.test(core)) kind = 'arabic';
  else if (/^[A-Za-z]$/.test(core) || /^([a-z])\1$/.test(core)) kind = 'letter';
  else if (core.length > 1 && _isRoman(core)) kind = 'roman';
  else return null;   // "Mr.", "No.", "St.": words, not labels
  const start = m[1].length;
  return { raw: m[2], core, kind, shape, start, end: start + m[2].length };
}

function _sameLabelKind(a, b) {
  if (a.kind === b.kind) return true;
  // A single "I", "V", "X"... is a letter or a roman numeral: either reading fits.
  const amb = (l) => l.kind === 'letter' && l.core.length === 1 && _isRoman(l.core);
  return (amb(a) && b.kind === 'roman') || (amb(b) && a.kind === 'roman');
}

// ------------------------------------------------------- letters after a figure or numeral

// "27.F", "1.A", "IV.B", "IV.B.C": a figure or an upper-case roman numeral, then ".X" letters.
const SUFFIX_REF_RE = /(?<![\w.\/])(\d{1,4}|[IVXLCDM]{1,7})((?:\.[A-Z])+)(?![\w])/g;

function _suffixRefs(text) {
  const out = [];
  const s = String(text || '');
  SUFFIX_REF_RE.lastIndex = 0;
  let m;
  while ((m = SUFFIX_REF_RE.exec(s)) !== null) {
    if (!/^\d+$/.test(m[1]) && !ROMAN_UP.test(m[1])) continue;
    out.push({ full: m[1] + m[2], base: m[1], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function _escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Where `base` stands on its own in `text` (not followed by ".X"), or -1. */
function _bareAt(text, base) {
  const re = new RegExp('(?<![\\w.\\/])' + _escRe(base) + '(?![\\w])(?!\\.[A-Z](?![\\w]))', 'g');
  const m = re.exec(String(text || ''));
  return m ? m.index : -1;
}

// ------------------------------------------------- identifiers after a reference word

// The nouns a section reference hangs from, EN and ES, full or abbreviated. Case-insensitive; the
// identifier after them must be in capitals ("part A", "anexo II"), so "in part, the" never counts.
const REF_WORDS = '(?:sub-?sections?|sections?|sects?|secc(?:s|i\\u00f3n|ion|iones)?|subsecci(?:\\u00f3n|on|ones)|' +
  'chapters?|chaps?|cap(?:s|\\u00edtulos?|itulos?)?|parts?|partes?|annex(?:es)?|anexos?|' +
  'appendix|appendices|ap\\u00e9ndices?|apendices?|titles?|t\\u00edtulos?|titulos?|' +
  'volumes?|vols?|volumen|vol\\u00famenes|volumenes|tables?|cuadros?|figures?|figuras?|' +
  'gr\\u00e1ficos?|graficos?|box(?:es)?|recuadros?|articles?|arts?|art\\u00edculos?|articulos?)';
const ID = '(?:[IVXLCDM]{1,7}|[A-Z])(?:\\.[A-Z0-9]+)*';
// Letters with accents count as letters ("V" in "V\u00e9ase" is not an identifier): \p{L}, flag u.
const REF_ID_RE = new RegExp('(?<![\\p{L}\\p{N}])' + REF_WORDS + '\\.?\\s+(' + ID + ')(?![\\p{L}\\p{N}\\/])', 'giu');
const NEXT_ID_RE = new RegExp('^\\s*(?:,|and|or|to|through|y|e|o|u|a|al|-|\\u2013|\\u2014)\\s*(' + ID + ')(?![\\p{L}\\p{N}\\/])', 'u');

function _validId(id) {
  const head = id.split('.')[0];
  if (/^[A-Z]$/.test(head)) return true;
  return ROMAN_UP.test(head);
}

/** Identifiers written after a reference word: [{ id, start, end }]. */
function _refIds(text) {
  const s = String(text || '');
  const out = [];
  REF_ID_RE.lastIndex = 0;
  let m;
  while ((m = REF_ID_RE.exec(s)) !== null) {
    // The identifier itself is case-sensitive: "part a" is not a reference.
    if (!/^[A-Z]/.test(m[1]) || !_validId(m[1])) continue;
    let at = m.index + m[0].length - m[1].length;
    out.push({ id: m[1], start: at, end: at + m[1].length });
    // A list after the same word: "parts I and II", "secc. A a C".
    let pos = at + m[1].length;
    for (let k = 0; k < 8; k++) {
      const n = NEXT_ID_RE.exec(s.slice(pos));
      if (!n || !_validId(n[1])) break;
      const st = pos + n[0].length - n[1].length;
      out.push({ id: n[1], start: st, end: st + n[1].length });
      pos = st + n[1].length;
    }
    REF_ID_RE.lastIndex = pos;
  }
  return out;
}

/** Does `id` stand anywhere in `text` as a token of its own? */
function _hasToken(text, id) {
  return new RegExp('(?<![\\p{L}\\p{N}.])' + _escRe(id) + '(?![\\p{L}\\p{N}])', 'u').test(String(text || ''));
}

// ------------------------------------------------------------- subparagraph markers

// Spanish writes a marker with the closing parenthesis only: "a)", "ii)". Not after "(" (that is
// the English shape, read by findParenMarkers) and never glued to a word.
// A dash or a slash before it too: a range "b)-d)", "a)/b)".
const CLOSE_MARKER_RE = /(?:^|[\s\[\u00ab\u201c"'\-\u2010-\u2014\u2212\/])([a-z]|([a-z])\2|[ivxlcdm]{2,7})\)(?![\w])/g;

function _markerTokens(text, withClosing) {
  const toks = [];
  const spans = [];
  for (const m of findParenMarkers(text)) {
    if (/^\d+$/.test(m.tok)) continue;   // figures: amounts too often, left to other checks
    toks.push(m.tok);
    spans.push({ start: m.start, end: m.end });
  }
  if (withClosing) {
    const s = String(text || '');
    CLOSE_MARKER_RE.lastIndex = 0;
    let m;
    while ((m = CLOSE_MARKER_RE.exec(s)) !== null) {
      const tok = m[1];
      if (tok.length > 2 && !ROMAN_LOW.test(tok)) continue;
      const st = m.index + m[0].length - tok.length - 1;
      toks.push(tok);
      spans.push({ start: st, end: st + tok.length + 1 });
      CLOSE_MARKER_RE.lastIndex = st + tok.length + 1;
    }
  }
  return { toks, spans };
}

function _countOf(list) {
  const c = new Map();
  for (const x of list) c.set(x, (c.get(x) || 0) + 1);
  return c;
}

// --------------------------------------------------------------------------- check

/**
 * Compare the sections and subsections of a source text and its translation.
 *
 * @param {string} source
 * @param {string} target
 * @param {Object} [opts] { leading: boolean (default true), romansCovered: boolean }
 * @returns {null|{ findings:Array<{code,title,message,srcSpans,tgtSpans}>, message, highlights, sourceHighlights }}
 */
export function checkSectionRefs(source, target, opts) {
  const src = String(source || '');
  const tgt = String(target || '');
  if (!src.trim() || !tgt.trim()) return null;
  const o = opts || {};
  const findings = [];
  const add = (code, title, message, srcSpans, tgtSpans) =>
    findings.push({ code, title, message, srcSpans: srcSpans || [], tgtSpans: tgtSpans || [] });
  const span = (x) => (x ? [{ start: x.start, end: x.end }] : []);

  // 1 and 5. The label that opens each side.
  const sl = leadingLabel(src);
  const tl = leadingLabel(tgt);
  if (o.leading !== false) {
    if (tl && !sl) {
      add('label_one_side', 'Label only in the target: "' + tl.raw + '"',
        'The translation opens with "' + tl.raw + '" and the source has no such label. It may be the end of a reference ' +
        'such as "sect. 27.F." cut off from the segment above.', [], span(tl));
    } else if (sl && !tl) {
      add('label_one_side', 'Label only in the source: "' + sl.raw + '"',
        'The source opens with "' + sl.raw + '" and the translation has no such label.', span(sl), []);
    } else if (sl && tl) {
      if (!_sameLabelKind(sl, tl)) {
        add('label_kind', 'Label type changed: "' + sl.raw + '" -> "' + tl.raw + '"',
          'The source labels this item "' + sl.raw + '" and the translation "' + tl.raw + '": a different kind of label.', span(sl), span(tl));
      } else if (sl.core.toLowerCase() !== tl.core.toLowerCase()) {
        add('label_changed', 'Label changed: "' + sl.raw + '" -> "' + tl.raw + '"',
          'The source labels this item "' + sl.raw + '" and the translation "' + tl.raw + '".', span(sl), span(tl));
      } else if (sl.core !== tl.core) {
        add('label_case', 'Label case changed: "' + sl.raw + '" -> "' + tl.raw + '"',
          'The source writes the label "' + sl.raw + '" and the translation "' + tl.raw + '": capitals and small letters differ.', span(sl), span(tl));
      } else if (sl.shape !== tl.shape) {
        add('label_shape', 'Label shape changed: "' + sl.raw + '" -> "' + tl.raw + '"',
          'The source writes the label "' + sl.raw + '" and the translation "' + tl.raw + '".', span(sl), span(tl));
      }
    }
  }

  // 6. A label written twice at the start: "F. F. Para...", "a) a) ...".
  const doubled = (l, text) => {
    if (!l) return false;
    const rest = text.slice(l.end);
    const again = leadingLabel(rest);
    return !!(again && again.raw === l.raw);
  };
  if (doubled(tl, tgt) && !doubled(sl, src)) {
    add('label_doubled', 'Label written twice: "' + tl.raw + ' ' + tl.raw + '"',
      'The translation opens with the label "' + tl.raw + '" twice.', [], span(tl));
  }
  // ... and inside a reference: "27.F.F".
  const tDoubleRef = /(?<![\w.\/])(\d{1,4}|[IVXLCDM]{1,7})\.([A-Z])\.\2(?![\w])/.exec(tgt);
  const sDoubleRef = /(?<![\w.\/])(\d{1,4}|[IVXLCDM]{1,7})\.([A-Z])\.\2(?![\w])/.test(src);
  const touched = new Set();   // bases already reported: the comparisons below leave them alone
  if (tDoubleRef && !sDoubleRef) {
    touched.add(tDoubleRef[1]);
    add('label_doubled', 'Letter written twice: "' + tDoubleRef[0] + '"',
      'The reference "' + tDoubleRef[0] + '" repeats its letter.', [],
      [{ start: tDoubleRef.index, end: tDoubleRef.index + tDoubleRef[0].length }]);
  }

  // 2. Letters glued to a figure or numeral: "27.F" against "27", "27.G".
  const sRefs = _suffixRefs(src);
  const tRefs = _suffixRefs(tgt);
  const sFull = new Set(sRefs.map(r => r.full));
  const tFull = new Set(tRefs.map(r => r.full));
  for (const r of sRefs) {
    if (tFull.has(r.full) || touched.has(r.base)) continue;
    const other = tRefs.find(t => t.base === r.base && !sFull.has(t.full));
    if (other) {
      touched.add(r.base);
      add('ref_changed', 'Reference changed: "' + r.full + '" -> "' + other.full + '"',
        'The source refers to "' + r.full + '" and the translation to "' + other.full + '".',
        [{ start: r.start, end: r.end }], [{ start: other.start, end: other.end }]);
      continue;
    }
    const at = _bareAt(tgt, r.base);
    if (at >= 0) {
      touched.add(r.base);
      add('ref_lost', 'Reference letter lost: "' + r.full + '" -> "' + r.base + '"',
        'The source refers to "' + r.full + '" and the translation has "' + r.base + '" without its letter.',
        [{ start: r.start, end: r.end }], [{ start: at, end: at + r.base.length }]);
    }
  }
  for (const r of tRefs) {
    if (sFull.has(r.full) || touched.has(r.base)) continue;
    if (sRefs.some(s => s.base === r.base)) continue;   // reported above as changed
    const at = _bareAt(src, r.base);
    if (at >= 0) {
      touched.add(r.base);
      add('ref_added', 'Reference letter added: "' + r.base + '" -> "' + r.full + '"',
        'The source refers to "' + r.base + '" and the translation to "' + r.full + '".',
        [{ start: at, end: at + r.base.length }], [{ start: r.start, end: r.end }]);
    }
  }

  // 3. Identifiers after a reference word: "chap. VIII" against "cap. VII".
  const keepId = (x) => !touched.has(x.id.split('.')[0]);
  // A plain roman numeral of several letters ("VIII"): the caller may compare those already.
  const covered = (id) => !!o.romansCovered && id.length > 1 && ROMAN_UP.test(id);
  const sIds = _refIds(src).filter(keepId);
  const tIds = _refIds(tgt).filter(keepId);
  if (sIds.length || tIds.length) {
    const sc = _countOf(sIds.map(x => x.id));
    const tc = _countOf(tIds.map(x => x.id));
    const missing = sIds.filter(x => (tc.get(x.id) || 0) < (sc.get(x.id) || 0) && !_hasToken(tgt, x.id));
    const extra = tIds.filter(x => (sc.get(x.id) || 0) < (tc.get(x.id) || 0) && !_hasToken(src, x.id));
    const seenM = new Set(), seenE = new Set();
    const uniqM = missing.filter(x => !seenM.has(x.id) && seenM.add(x.id));
    const uniqE = extra.filter(x => !seenE.has(x.id) && seenE.add(x.id));
    const pairs = Math.min(uniqM.length, uniqE.length);
    for (let i = 0; i < pairs; i++) {
      const a = uniqM[i], b = uniqE[i];
      if (covered(a.id) && covered(b.id)) continue;
      add('ref_changed', 'Reference changed: "' + a.id + '" -> "' + b.id + '"',
        'The source refers to "' + a.id + '" and the translation to "' + b.id + '" in the same place.',
        [{ start: a.start, end: a.end }], [{ start: b.start, end: b.end }]);
    }
    for (const a of uniqM.slice(pairs)) {
      if (covered(a.id)) continue;
      add('ref_missing', 'Reference missing in the target: "' + a.id + '"',
        'The source refers to "' + a.id + '" and the translation does not mention it.', [{ start: a.start, end: a.end }], []);
    }
    for (const b of uniqE.slice(pairs)) {
      if (covered(b.id)) continue;
      add('ref_extra', 'Reference not in the source: "' + b.id + '"',
        'The translation refers to "' + b.id + '" and the source does not mention it.', [], [{ start: b.start, end: b.end }]);
    }
  }

  // 4. Subparagraph markers: the same letters and roman numerals, as many times each.
  const sm = _markerTokens(src, false);
  if (sm.toks.length) {
    // The opening label was compared above: it is not counted twice.
    const tm = _markerTokens(tgt, true);
    const drop = (mk, lab) => {
      if (!lab || lab.shape !== 'paren') return mk;
      const i = mk.spans.findIndex(sp => sp.start <= lab.start + 1 && sp.end >= lab.end - 1);
      if (i < 0) return mk;
      return { toks: mk.toks.filter((_, k) => k !== i), spans: mk.spans.filter((_, k) => k !== i) };
    };
    const S = drop(sm, sl), T = drop(tm, tl);
    const sc = _countOf(S.toks), tc = _countOf(T.toks);
    const lost = [...sc.keys()].filter(k => (tc.get(k) || 0) < sc.get(k));
    const more = [...tc.keys()].filter(k => (sc.get(k) || 0) < tc.get(k));
    if (lost.length || more.length) {
      const fmt = (list, en) => list.map(k => en ? '(' + k + ')' : k + ')').join(', ');
      let msg = 'The subparagraph markers differ.';
      if (lost.length) msg += ' In the source and not (or fewer times) in the translation: ' + fmt(lost, true) + '.';
      if (more.length) msg += ' In the translation and not (or fewer times) in the source: ' + fmt(more, false) + '.';
      add('markers', 'Subparagraph markers differ', msg,
        S.spans.filter((_, k) => lost.includes(S.toks[k])),
        T.spans.filter((_, k) => more.includes(T.toks[k])));
    }
  }

  if (!findings.length) return null;
  return {
    findings,
    message: findings.map(f => f.message).join(' '),
    highlights: findings.reduce((a, f) => a.concat(f.tgtSpans), []),
    sourceHighlights: findings.reduce((a, f) => a.concat(f.srcSpans), [])
  };
}
