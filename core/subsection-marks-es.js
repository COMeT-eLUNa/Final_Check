/**
 * subsection-marks-es.js - The EN "(g)" -> ES "g)" subsection marker.
 *
 * THE RULE. English encloses a subsection reference in a full pair of
 * parentheses -- "notes 2 (g), 4 and 10", "paragraph 5 (a) (ii)" -- and Spanish
 * writes the same reference with the CLOSING parenthesis only: "notas 2 g)",
 * "parrafo 5 a) ii)". The marker itself may be a letter, a number or a lower
 * case roman numeral; the shape is always the same.
 *
 * WHY IT NEEDED ITS OWN PIECE. Neither engine could see it. The Final Check
 * figure comparison and the QA Checker numeric mismatch both work on VALUES:
 * "(2)" and "2)" are the same number 2, so the format difference is invisible;
 * "(g)" is not a number at all and never reaches them; and the QA Checker's
 * roman-numeral pass deliberately drops single-character romans -- "(c)", "(i)"
 * -- precisely because they are list labels. So a target that kept the English
 * shape passed every check clean.
 *
 * HOW IT AVOIDS FALSE POSITIVES. Two conditions, both required:
 *   1. The token must LOOK like a marker: one lower-case letter, a doubled
 *      letter ("aa", used after "z"), a lower-case roman numeral, or up to
 *      three digits. Uppercase is left alone on purpose -- "(CD)" is a valid
 *      roman numeral (400) and far more often an acronym.
 *   2. The SAME marker must appear in the English shape on BOTH sides. A
 *      parenthesis the source does not have is somebody's own writing, not a
 *      marker that was left untranslated. This is what makes the finding
 *      trustworthy: it is the fingerprint of a marker copied across.
 * Markers inside a URL are ignored, as everywhere else in COMeT.
 *
 * Shared on purpose: the QA Checker and Final Check must agree, and the pattern
 * had already been written once (as a tolerance) inside the unpaired-parenthesis
 * check, which is how two versions of a rule start drifting apart.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { urlSpans, overlapsUrl } from './url-spans.js';

/** A whole lower-case roman numeral (i, ii, iv, xiv...). */
const ROMAN_RE = /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

/**
 * Is this the kind of token a subsection marker is made of?
 * Lower case only, by design (see the header).
 */
export function isMarkerToken(tok) {
  const t = String(tok || '');
  if (!t) return false;
  if (/^\d{1,3}$/.test(t)) return true;          // (1) .. (999)
  if (/^[a-z]$/.test(t)) return true;            // (a) .. (z)
  if (/^([a-z])\1$/.test(t)) return true;        // (aa), (bb): after (z)
  return t.length > 1 && /^[ivxlcdm]+$/.test(t) && ROMAN_RE.test(t);
}

// A marker in the ENGLISH shape: opening parenthesis, a short token, closing
// parenthesis. It must start a word (beginning of the text, whitespace, right
// after another opening bracket, or after a dash or a slash, as in a range
// "(b)-(d)" or "(a)/(b)", so "f(x)" is not a marker) and must not run into a
// letter or a digit afterwards.
const PAREN_MARKER_RE = /(?:^|[\s(\[\u00ab\u201c"'\-\u2010-\u2014\u2212\/])\((\w{1,3})\)(?![\w])/g;

/**
 * Every subsection marker written the ENGLISH way in a text.
 * @returns {Array<{raw:string, tok:string, start:number, end:number}>}
 *   start/end cover the "(x)" itself, not the character before it.
 */
export function findParenMarkers(text) {
  const out = [];
  const s = String(text || '');
  if (s.indexOf('(') === -1) return out;
  const uSpans = urlSpans(s);
  let m;
  PAREN_MARKER_RE.lastIndex = 0;
  while ((m = PAREN_MARKER_RE.exec(s)) !== null) {
    const tok = m[1];
    // The match may include the character that precedes the parenthesis.
    const start = m.index + m[0].indexOf('(');
    const end = start + tok.length + 2;
    // Overlapping matches: "5 (a) (ii)" -- rewind so the next search starts
    // right after this marker instead of after the character that followed it.
    PAREN_MARKER_RE.lastIndex = end;
    if (!isMarkerToken(tok)) continue;
    if (overlapsUrl(uSpans, start, end)) continue;
    out.push({ raw: s.slice(start, end), tok, start, end });
  }
  return out;
}

/** True when the text carries no letter at all: a figure, a table cell, a
 *  code. A subsection marker is part of PROSE, so a text like this has none. */
function _numericOnly(text) {
  return !/[A-Za-z\u00c0-\u024f]/.test(String(text || ''));
}

// The nouns a subsection reference hangs from, in both languages. Unlike the
// reference keywords of number-format-es.js, this one is looked for ANYWHERE in
// the preceding stretch, because the marker does not follow the noun directly:
// "note 2 (g)", "paragraph 5 (a) (ii)".
const _REF_NEAR = /(?:notes?|notas?|paragraphs?|p\u00e1rrafos?|parrafos?|sections?|secci(?:\u00f3n|on|ones)|subparagraphs?|incisos?|apartados?|articles?|art\u00edculos?|articulos?|rules?|reglas?|chapters?|cap\u00edtulos?|capitulos?|annex(?:es)?|anexos?|appendix|ap\u00e9ndices?|apendices?|items?|clauses?|cl\u00e1usulas?|clausulas?|figures?|figuras?|tables?|cuadros?|tablas?|pages?|p\u00e1ginas?|paginas?|resolution|resoluci\u00f3n|resolucion|decision|decisi\u00f3n|decision)\b/i;

/**
 * A marker made of DIGITS is the risky one: "(553)" is also how accounting
 * writes a negative amount. It is only taken as a marker when the text says so:
 *   - a reference noun appears just before it ("note 2 (1)"), or
 *   - it sits next to another marker ("5 (a) (ii)"), or
 *   - it OPENS the text, the position of a list label ("(2) The Committee...").
 * A letter or a roman numeral is never an amount, so it keeps the looser rule.
 */
function _digitMarkerAllowed(text, m) {
  const before = text.slice(Math.max(0, m.start - 34), m.start);
  if (/^[\s]*$/.test(text.slice(0, m.start))) return true;      // opens the text
  if (_REF_NEAR.test(before)) return true;                       // "note 2 (1)"
  if (/\([\da-z]{1,3}\)[\s,]*$/i.test(before)) return true;      // right after another marker
  const after = text.slice(m.end, m.end + 8);
  if (/^[\s,]*\([\da-z]{1,3}\)/i.test(after)) return true;       // right before another marker
  return false;
}

/**
 * A Spanish target that kept the English parentheses around a subsection
 * marker the source also has.
 *
 * TWO GUARDS AGAINST TABLE FIGURES. Accounting writes a negative amount in
 * parentheses -- "(553)", "(1 776)" -- and a three-digit one has exactly the
 * shape of a numeric marker, which flooded a financial statement with false
 * positives. So:
 *   1. A text with NO letters is never examined: a bare figure in a cell is
 *      not prose and cannot contain a subsection reference.
 *   2. Inside a TABLE (opts.inTable, which only Final Check knows), a marker
 *      made of DIGITS is ignored as well -- a labelled cell such as
 *      "Depreciation (115)" does have letters, but the parenthesis is still an
 *      amount. Letters and roman numerals keep being checked there, since
 *      "(g)" is never an amount.
 *
 * @param {Object} [opts] { inTable: boolean }
 * @returns {null|{message, markers, highlights, sourceHighlights}}
 *   highlights/sourceHighlights are {start,end} ranges, the shape both the QA
 *   Checker and Final Check already use.
 */
export function checkSubsectionMarks(source, target, opts) {
  if (_numericOnly(source) || _numericOnly(target)) return null;
  const inTable = !!(opts && opts.inTable);
  const keep = (text) => (m) => {
    if (!/^\d+$/.test(m.tok)) return true;        // letters and romans: as before
    if (inTable) return false;                    // in a table a figure is an amount
    return _digitMarkerAllowed(text, m);
  };

  const src = findParenMarkers(source).filter(keep(source));
  if (!src.length) return null;
  const tgt = findParenMarkers(target).filter(keep(target));
  if (!tgt.length) return null;

  const srcToks = new Set(src.map(m => m.tok));
  const hits = tgt.filter(m => srcToks.has(m.tok));
  if (!hits.length) return null;

  const shown = hits.map(h => h.raw);
  const uniq = [];
  for (const s of shown) if (uniq.indexOf(s) === -1) uniq.push(s);
  const list = uniq.slice(0, 4).join(', ') + (uniq.length > 4 ? '\u2026' : '');
  const one = uniq.length === 1;

  return {
    message: 'Subsection marker in the English shape: ' + list + '. In Spanish it is ' +
      'written with the closing parenthesis only (' + uniq[0] + ' -> ' +
      uniq[0].replace(/[()]/g, '') + ')' + (one ? '.' : ', and so on.'),
    markers: uniq,
    highlights: hits.map(h => ({ start: h.start, end: h.end })),
    sourceHighlights: src.filter(m => srcToks.has(m.tok) && hits.some(h => h.tok === m.tok))
      .map(m => ({ start: m.start, end: m.end }))
  };
}
