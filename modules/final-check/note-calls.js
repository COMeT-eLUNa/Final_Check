/**
 * note-calls.js - Where the note calls sit, SENTENCE BY SENTENCE.
 *
 * THE PROBLEM THIS EXISTS FOR. A Repertoire volume carries hundreds of
 * footnote calls, and English puts them AFTER the punctuation while Spanish
 * puts them before it. When a long English sentence is reordered in
 * translation, the calls do not travel with the clause they belong to: they
 * end up piled together at the end of the sentence, waiting for the translator
 * to put each one back where it belongs. Until now nothing said so -- the only
 * check on notes was the TOTAL number of calls in the whole document, which is
 * exactly the number that does NOT change when a call is merely in the wrong
 * place.
 *
 * WHY BY SENTENCE AND NOT BY PARAGRAPH. A paragraph of a Repertoire entry can
 * run to fifteen lines and carry a dozen calls: "the paragraph has the same
 * number of calls on both sides" is true almost always and says nothing. The
 * sentence is the unit the reviewer actually works in, and it is where a call
 * that stayed behind becomes visible.
 *
 * WHAT IT COMPARES, per pair of aligned sentences:
 *   - how many calls each one has,
 *   - whether the target PILES several calls together where the source has
 *     them apart (the signature of a relocation still to be done),
 *   - whether the target leaves a call HANGING OFF THE END of the sentence
 *     where the source hangs it off a word in the middle (the same relocation,
 *     seen when there is only one call and nothing to pile it with),
 *
 * It does NOT compare the ORDER of the calls: Word numbers them by position,
 * so the numbers always read ascending and a reordering cannot be seen in
 * them (see _compareUnit).
 *
 * WHICH SENTENCE A CALL BELONGS TO is decided by the word it hangs off, not
 * by its raw position: English puts the call after the sentence punctuation
 * and Spanish before it, so the same call sits on either side of the full stop
 * depending on the language (see anchorOf).
 *
 * WHEN THE SENTENCE SPLIT DOES NOT MATCH (the translator merged two sentences,
 * or split one), the sentences cannot be paired and the comparison falls back
 * to the whole paragraph, saying so. Never a guessed pairing: a wrong pairing
 * would report differences that are not there.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { SrxSegmenter } from '../../services/srx-segmenter.js';

const _SEGMENTERS = {};

/**
 * The same normalisation SrxSegmenter applies before splitting (runs of
 * whitespace collapsed to one space, then trimmed), plus the two maps that
 * make the result addressable in the ORIGINAL text.
 *
 * Without this the sentences would be measured in one coordinate system and
 * the note calls in another, and a leading tab -- which every indented UN
 * paragraph has -- would be enough to put a call in the wrong sentence.
 */
function _normalize(text) {
  const s = String(text || '');
  let norm = '';
  const map = new Array(s.length + 1).fill(0);  // original index -> norm index
  const inv = [];                               // norm index -> original index
  let lastWasSpace = true;                      // leading space is trimmed away
  for (let k = 0; k < s.length; k++) {
    map[k] = norm.length;
    const ch = s[k];
    if (/\s/.test(ch)) {
      if (!lastWasSpace) { inv[norm.length] = k; norm += ' '; lastWasSpace = true; }
    } else {
      inv[norm.length] = k;
      norm += ch;
      lastWasSpace = false;
    }
  }
  map[s.length] = norm.length;
  if (norm.length && norm.charAt(norm.length - 1) === ' ') norm = norm.slice(0, -1);
  inv[norm.length] = s.length;
  return { norm, map, inv };
}

/** Sentences of a text, as spans of the ORIGINAL string. */
export function sentenceSpans(text, lang) {
  const { norm, inv } = _normalize(text);
  if (!norm) return [];
  if (!_SEGMENTERS[lang]) _SEGMENTERS[lang] = new SrxSegmenter(lang, { afterClosers: true });
  let parts;
  try { parts = _SEGMENTERS[lang].segment(norm); } catch (_) { parts = []; }
  if (!parts || !parts.length) parts = [norm];
  const spans = [];
  let cur = 0;
  for (const p of parts) {
    const at = norm.indexOf(p, cur);
    const start = at < 0 ? cur : at;
    const end = at < 0 ? norm.length : at + p.length;
    cur = end;
    const oStart = inv[start] === undefined ? 0 : inv[start];
    const oEnd = inv[end] === undefined ? String(text || '').length : inv[end];
    spans.push({ start: oStart, end: oEnd, text: p });
  }
  return spans;
}

/**
 * The note calls of a paragraph, in document order, each with the character
 * offset it sits at in `para.text` and the number Word prints for it.
 */
export function callsOfPara(model, para) {
  const out = [];
  if (!para) return out;
  let off = 0;
  // The number a finding QUOTES has to be the one Word prints ("calls 47 and
  // 48"), not the panel's own count of the calls: the reviewer reads it in the
  // document and looks for it there. docx-model.js works it out from the
  // document's own numbering and leaves it on the note as `label`.
  const printed = (byId, byNum, id) => {
    const note = byId ? byId.get(id) : null;
    if (note && note.label !== undefined && note.label !== null && note.label !== '') {
      return String(note.label);
    }
    const num = byNum ? byNum.get(id) : null;
    return (num === null || num === undefined) ? '?' : String(num);
  };
  for (const r of (para.runs || [])) {
    if (r.fnRef !== null && r.fnRef !== undefined && r.fnRef) {
      // pidx: which call of the paragraph this is, in document order -- the
      // same count the panel uses to move a call (final-check.js _callsInPara).
      out.push({ off, kind: 'fn', id: r.fnRef, pidx: out.length,
        num: printed(model && model.fnById, model && model.fnNumById, r.fnRef) });
    } else if (r.enRef !== null && r.enRef !== undefined && r.enRef) {
      out.push({ off, kind: 'en', id: r.enRef, pidx: out.length,
        num: printed(model && model.enById, model && model.enNumById, r.enRef) });
    }
    off += r.t ? r.t.length : 0;
  }
  return out;
}

/**
 * Calls grouped as they READ: two calls with nothing but spaces between them
 * are one pile. A pile of two or more is what the reviewer has to break up.
 */
export function groupCalls(text, calls) {
  const s = String(text || '');
  const groups = [];
  let cur = null;
  for (const c of calls) {
    if (cur && !s.slice(cur.end, c.off).trim()) {
      cur.calls.push(c);
      cur.end = c.off;
    } else {
      cur = { calls: [c], start: c.off, end: c.off };
      groups.push(cur);
    }
  }
  return groups;
}

/**
 * Which sentence a note call belongs to: the one holding the last LETTER
 * before it, skipping whatever punctuation and space sit in between.
 *
 * WITHOUT THIS, THE CHECK REPORTED THE VERY CONVENTION IT EXISTS TO WATCH.
 * English writes the call AFTER the sentence punctuation and Spanish BEFORE
 * it, so at every sentence boundary the same call falls on a different side:
 *
 *     EN  ...an open debate.[1] More information...   -> sentence 2
 *     ES  ...debate abierto[1]. En el cuadro...       -> sentence 1
 *
 * Bucketing by raw offset therefore shifted every boundary call by one
 * sentence and produced a cascade of contradictory findings -- "0 in the
 * source, 1 in the target" here, "2 and 1" next door -- on a document where
 * nothing was wrong. Anchoring the call to the word it hangs off puts both
 * spellings in the same sentence, which is what they mean in both languages.
 *
 * A call with no letter before it (one that opens the paragraph) belongs to
 * the first sentence.
 */
const _SKIP_BACK = /[\s.,;:!?)\]}"'\u00bb\u201d\u2019]/;
function anchorOf(text, off) {
  const s = String(text || '');
  let i = off - 1;
  while (i >= 0 && _SKIP_BACK.test(s.charAt(i))) i--;
  return i < 0 ? 0 : i;
}

/** "1, 2 and 3" -- how a pile is named in a message. */
function _listNums(calls) {
  const nums = calls.map(c => c.num);
  if (nums.length <= 1) return nums.join('');
  return nums.slice(0, -1).join(', ') + ' and ' + nums[nums.length - 1];
}

/** The sizes of the piles of 2+ calls, as a sorted list, to compare two units. */
function _pileSizes(groups) {
  return groups.filter(g => g.calls.length > 1).map(g => g.calls.length).sort((a, b) => a - b);
}

// A letter or a figure -- the only thing that counts as the sentence still
// having something to say. Everything else (spaces, the closing punctuation,
// a closing bracket or quotation mark, a dash) is how a sentence ENDS.
const _IS_WORD_CHAR = /[A-Za-z0-9\u00c0-\u024f]/;

/**
 * Is this call the LAST thing its sentence says?
 *
 * TRUE FOR BOTH SPELLINGS, and that is the point. English writes the call
 * after the sentence punctuation and Spanish before it:
 *
 *     ...una sesion sobre la situacion.[643]      <- not corrected yet
 *     ...una sesion sobre la situacion[643].      <- corrected
 *
 * Both are the same fact -- the call is hanging off the end of the sentence --
 * so the question is not which side of the full stop it is on, but whether any
 * WORD follows it. Nothing but punctuation and space after the call means it is
 * at the end, however the punctuation has been arranged, and the finding
 * therefore neither appears nor disappears when the punctuation is moved.
 *
 * A note call contributes no characters to the paragraph text, so `off` is
 * simply where it sits and everything from there to the end of the sentence is
 * the text that follows it.
 */
function _atEnd(text, span, off) {
  const s = String(text || '');
  const end = (span && typeof span.end === 'number') ? Math.min(span.end, s.length) : s.length;
  for (let i = Math.max(0, off); i < end; i++) {
    if (_IS_WORD_CHAR.test(s.charAt(i))) return false;
  }
  return true;
}

/** The calls hanging off the end of a unit, in order (empty when none is). */
function _tailCalls(calls, text, span) {
  const out = [];
  for (let i = calls.length - 1; i >= 0; i--) {
    if (!_atEnd(text, span, calls[i].off)) break;
    out.unshift(calls[i]);
  }
  return out;
}

// ---- WHERE A MISPLACED CALL PROBABLY BELONGS ----
//
// When the original hangs a call after a comma or a semicolon ("... South
// Sudan\u201d,50 the representative") and the translation has piled it at the
// end, the call almost always belongs BEFORE the matching comma of the
// translation (Spanish puts the call before the punctuation: "... Sud\u00e1n
// del Sur\u201d50, el representante"). These helpers find that comma, and say
// nothing when they cannot be sure: a call suggested in the wrong place is
// worse than no suggestion.

const _SEPS = ',;';
// Marks that close a stretch, grouped so that a quotation mark is only ever
// paired with a quotation mark and a bracket with a bracket.
const _CLOSERS = { quote: '\u201d"\u2019\u00bb', bracket: ')]' };

function _closerClass(ch) {
  if (!ch) return null;
  for (const k of Object.keys(_CLOSERS)) if (_CLOSERS[k].indexOf(ch) !== -1) return k;
  return null;
}

/**
 * Offsets (within [from, to)) of the characters of `set` in `text`. A right
 * single quotation mark between two letters is an APOSTROPHE ("Mission\u2019s",
 * "People\u2019s"), not a closing quotation mark, and is not counted: English
 * has them and Spanish does not, and one was enough to make the two sentences
 * disagree on their number of closing marks and lose every suggestion.
 */
function _positions(text, set, from, to) {
  const out = [];
  for (let i = from; i < to; i++) {
    const ch = text.charAt(i);
    if (set.indexOf(ch) === -1) continue;
    if ((ch === '\u2019' || ch === "'") && /\p{L}/u.test(text.charAt(i - 1)) && /\p{L}/u.test(text.charAt(i + 1))) continue;
    out.push(i);
  }
  return out;
}

/**
 * Where, in the target, a call should go when its source partner sits right
 * after a comma or semicolon. Returns the target offset (the call goes right
 * BEFORE the separator) or null.
 *
 *  1. The mark just before the source comma closes a quotation or a bracket
 *     ("\u201d," ")," ): the k-th closing mark of that kind in the source sentence is
 *     paired with the k-th in the target sentence, when both have as many;
 *     the target separator must follow it directly.
 *  2. Otherwise, the separators themselves: the j-th comma (or semicolon) of
 *     the source sentence is the j-th comma (or semicolon) of the target, when
 *     both have as many of that same sign.
 */
function _commaTarget(sText, tText, sSpan, tSpan, sepAt) {
  const cls = _closerClass(sText.charAt(sepAt - 1));
  if (cls) {
    const set = _CLOSERS[cls];
    const sCl = _positions(sText, set, sSpan.start, sSpan.end);
    const tCl = _positions(tText, set, tSpan.start, tSpan.end);
    const k = sCl.indexOf(sepAt - 1);
    if (k !== -1 && sCl.length === tCl.length) {
      const after = tCl[k] + 1;
      if (_SEPS.indexOf(tText.charAt(after)) !== -1) return after;
    }
  }
  const { sSep, tSep, j } = _sepLists(sText, tText, sSpan, tSpan, sepAt);
  if (j !== -1 && sSep.length === tSep.length) return tSep[j];
  return null;
}

/**
 * The separators of the two sentences that can be paired with the one at
 * `sepAt`: { sSep, tSep, j } -- their offsets, and which of the source's it
 * is (-1 when none).
 */
function _sepLists(sText, tText, sSpan, tSpan, sepAt) {
  // Only the SAME sign is counted: a comma is paired with a comma and a
  // semicolon with a semicolon. Counting both together paired a list of
  // semicolons in the source with unrelated commas of the target.
  const sign = sText.charAt(sepAt);
  // A comma between two figures groups a number ("1,234"): it is not a comma
  // of the sentence and is not counted.
  const real = (text) => (i) => !(/\d/.test(text.charAt(i - 1)) && /\d/.test(text.charAt(i + 1)));
  const sSep = _positions(sText, sign, sSpan.start, sSpan.end).filter(real(sText));
  const tSep = _positions(tText, sign, tSpan.start, tSpan.end).filter(real(tText));
  return { sSep, tSep, j: sSep.indexOf(sepAt) };
}

/**
 * PATTERN: THE SAME COMMA, WHEN THE TRANSLATION HAS ONE MORE OR ONE LESS
 * ELSEWHERE.
 *
 * "By a letter dated 6 August addressed to the President of the Council,73
 * the representative of Japan transmitted ... the Council, held on 11 and 14
 * March, in which ..." has three commas; its translation "Mediante una carta
 * ... dirigida a la Presidencia del Consejo, el representante del Jap\u00f3n
 * ... del Consejo, celebrado ... de marzo, en el que ... de la Carta,
 * afirmando que ..." has four, because Spanish added one near the end. The
 * count then disagreed, nothing was suggested, and the indicator was left
 * "to relocate by hand" although the first comma is plainly the first comma.
 *
 * Counting alone cannot say where the extra comma went, so TWO SIGNS MUST
 * AGREE before anything is offered: the comma of the translation counted the
 * same way (the j-th from the start, or the j-th from the end) is also the one
 * that sits closest to the same height of its sentence as the original's, and
 * no further than an eighth of the sentence from it. A translation reorders
 * clauses, but not so much that the opening one ends up elsewhere; and when
 * the two signs disagree, there is no suggestion -- a call put in the wrong
 * place is worse than none. Tried last, after every exact pattern.
 * { at, why } or null.
 */
function _looseCommaTarget(sText, tText, sSpan, tSpan, sepAt) {
  const { sSep, tSep, j } = _sepLists(sText, tText, sSpan, tSpan, sepAt);
  if (j === -1 || !tSep.length || sSep.length === tSep.length) return null;
  if (Math.abs(sSep.length - tSep.length) > 2) return null;
  const sLen = Math.max(1, sSpan.end - sSpan.start);
  const tLen = Math.max(1, tSpan.end - tSpan.start);
  const want = (sSep[j] - sSpan.start) / sLen;
  let best = -1, bestD = Infinity;
  tSep.forEach((p, k) => {
    const d = Math.abs((p - tSpan.start) / tLen - want);
    if (d < bestD) { bestD = d; best = k; }
  });
  if (best === -1 || bestD > 0.125) return null;
  const fromStart = j, fromEnd = tSep.length - (sSep.length - j);
  if (best !== fromStart && best !== fromEnd) return null;
  const name = sText.charAt(sepAt) === ';' ? 'semicolon' : 'comma';
  return { at: tSep[best], why: 'before the ' + _ordinal(best + 1) + ' ' + name + ', at the same place as in the original' };
}

// "1st", "2nd", "3rd", "4th"... for the reason shown with a suggestion.
function _ordinal(n) {
  const k = n % 100;
  if (k >= 11 && k <= 13) return n + 'th';
  return n + (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
}

/**
 * PATTERN: A CLOSING QUOTATION MARK OR BRACKET WITH NO COMMA AFTER IT.
 *
 * "...entitled \u201cThe situation in the Middle East, including the Palestinian
 * question\u201d20 and \u201cSecurity Council resolutions...\u201d" -- the call hangs off
 * the 2nd closing quotation mark of the sentence, and in the translation it
 * belongs right after the 2nd closing mark of the same kind ("...cuesti\u00f3n
 * palestina\u00bb20 y \u00abResoluciones..."), provided both sentences have as many.
 * A quotation mark is only paired with a quotation mark, a bracket with a
 * bracket. Titles in quotation marks almost never change in number across a
 * translation, which is what makes this safe.
 */
function _closerTarget(sText, tText, sSpan, tSpan, callOff) {
  // English puts the full stop between the closing mark and the call
  // ("...(1999)\u201d.83"): the call still hangs off the closing mark.
  let p = callOff - 1;
  while (p > sSpan.start && '.!?:'.indexOf(sText.charAt(p)) !== -1) p--;
  const cls = _closerClass(sText.charAt(p));
  if (!cls) return null;
  const set = _CLOSERS[cls];
  const sCl = _positions(sText, set, sSpan.start, sSpan.end);
  const tCl = _positions(tText, set, tSpan.start, tSpan.end);
  const k = sCl.indexOf(p);
  if (k === -1 || sCl.length !== tCl.length) return null;
  return {
    at: tCl[k] + 1,
    why: 'after the ' + _ordinal(k + 1) + ' closing ' +
      (cls === 'quote' ? 'quotation mark' : 'bracket') + ' of the sentence'
  };
}

/**
 * PATTERN: RIGHT AFTER A NUMBER OR A DOCUMENT SYMBOL.
 *
 * "...(S/2017/507)22", "resolution 2334 (2016)15", "in 2023,8", "25 per cent"
 * -- figures and UN document symbols come through a translation unchanged, so
 * the one the call hangs off in the original can be found again in the
 * translation. The token is the run of non-space characters before the call,
 * minus the punctuation English puts between it and the call. Only the way a
 * number is grouped may change (1,234.5 / 1.234,5 / 1 234,5), so any of those
 * separators between two digits matches any other.
 *
 * Found ONCE in the target sentence: that is the place. Found several times
 * (two "(1999)" in one sentence): the k-th occurrence of the original is the
 * k-th of the translation, but only when both sentences have the same number.
 * Anything else: no suggestion.
 */
function _tokenRegex(core) {
  let pat = '';
  for (let i = 0; i < core.length; i++) {
    const ch = core.charAt(i);
    const between = /\d/.test(core.charAt(i - 1)) && /\d/.test(core.charAt(i + 1));
    if (between && /[,.\u00a0\u202f]/.test(ch)) { pat += '[,.\\u00a0\\u202f ]'; continue; }
    if (ch === '%') { pat += '[\\u00a0\\u202f ]?%'; continue; }
    pat += ch.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  }
  // Whole token: not glued to another letter or figure on either side.
  return new RegExp('(?<![\\p{L}\\p{N}])' + pat + '(?![\\p{L}\\p{N}])', 'gu');
}

function _occurrences(text, rx, from, to) {
  const out = [];
  rx.lastIndex = 0;
  const part = text.slice(from, to);
  let m;
  while ((m = rx.exec(part))) {
    out.push({ start: from + m.index, end: from + m.index + m[0].length });
    if (m[0].length === 0) rx.lastIndex++;
  }
  return out;
}

function _numberTarget(sText, tText, sSpan, tSpan, callOff) {
  let b = callOff;
  while (b > sSpan.start && !/\s/.test(sText.charAt(b - 1))) b--;
  let core = sText.slice(b, callOff);
  // What English puts between the figure and the call is not part of it.
  core = core.replace(/[.,;:!?\u201d\u2019"'\u00bb)\]]+$/, '');
  // Only figures and symbols: a word is not safe to look for (it translates).
  if (!/\d/.test(core) || core.length < 2) return null;
  // Opening signs glued to the front ("(S/2017/507" when the call follows a
  // bracket that closes later) belong to the sentence, not to the figure.
  core = core.replace(/^[(\[\u201c\u2018\u00ab"']+/, '');
  if (!core) return null;
  let rx;
  try { rx = _tokenRegex(core); } catch (_) { return null; }
  const tOcc = _occurrences(tText, rx, tSpan.start, tSpan.end);
  if (!tOcc.length) return null;
  let hit = null;
  if (tOcc.length === 1) hit = tOcc[0];
  else {
    const sOcc = _occurrences(sText, rx, sSpan.start, sSpan.end);
    const coreEnd = b + sText.slice(b, callOff).indexOf(core) + core.length;
    const k = sOcc.findIndex(o => o.end === coreEnd);
    if (k !== -1 && sOcc.length === tOcc.length) hit = tOcc[k];
  }
  if (!hit) return null;
  // A call goes AFTER the closing quotation marks and brackets that follow the
  // figure ("(1999)\u00bb20.") -- the same rule a drag snaps to.
  let at = hit.end;
  while (at < tSpan.end && /[)\]\u00bb\u201d\u2019"']/.test(tText.charAt(at))) at++;
  // A BRACKET INSIDE A QUOTATION: when the original closes a quotation between
  // the figure and the call ("resolution 1265 (1999)\u201d.83"), the call
  // belongs to the quotation, not to the bracket -- and the translation may
  // put more words before the quotation closes ("...(1999) del Consejo de
  // Seguridad\u201d"). So, while the place found is still inside a quotation
  // of the translation, it moves to the mark that closes it.
  const coreEnd = b + sText.slice(b, callOff).indexOf(core) + core.length;
  if (/[\u201d\u00bb"]/.test(sText.slice(coreEnd, callOff))) {
    const close = _quoteCloseAfter(tText, tSpan, at);
    if (close !== -1) {
      at = close + 1;
      while (at < tSpan.end && /[)\]\u00bb\u201d\u2019"']/.test(tText.charAt(at))) at++;
      return { at, why: 'after the quotation that holds \u201c' + core + '\u201d, as in the original' };
    }
  }
  return { at, why: 'after \u201c' + core + '\u201d, as in the original' };
}

/**
 * When `at` is inside a quotation of the translation's sentence, the offset of
 * the mark that closes it; else -1. Typographic marks open and close
 * (\u201c \u201d, \u00ab \u00bb); straight ones (") are counted in pairs.
 */
function _quoteCloseAfter(tText, tSpan, at) {
  let depth = 0, straight = 0;
  for (let i = tSpan.start; i < at; i++) {
    const ch = tText.charAt(i);
    if (ch === '\u201c' || ch === '\u00ab') depth++;
    else if ((ch === '\u201d' || ch === '\u00bb') && depth > 0) depth--;
    else if (ch === '"') straight++;
  }
  const inStraight = straight % 2 === 1;
  if (depth <= 0 && !inStraight) return -1;
  for (let i = at; i < tSpan.end; i++) {
    const ch = tText.charAt(i);
    if (depth > 0 && (ch === '\u201c' || ch === '\u00ab')) depth++;
    else if (depth > 0 && (ch === '\u201d' || ch === '\u00bb')) { depth--; if (depth === 0) return i; }
    else if (inStraight && depth <= 0 && ch === '"') return i;
  }
  return -1;
}

/**
 * Where a misplaced target call probably belongs, by the first pattern that
 * gives a sure answer: the separator it follows, the closing quotation mark or
 * bracket it follows, or the figure/symbol it follows -- and, when none does,
 * the separator found by place as well as by count (_looseCommaTarget).
 * { at, why } or null.
 */
function _suggestPlace(sText, tText, sSpan, tSpan, callOff) {
  const sepAt = callOff - 1;
  if (sepAt >= sSpan.start && _SEPS.indexOf(sText.charAt(sepAt)) !== -1) {
    const at = _commaTarget(sText, tText, sSpan, tSpan, sepAt);
    if (at !== null) {
      return { at, why: 'before the matching ' + (sText.charAt(sepAt) === ';' ? 'semicolon' : 'comma') };
    }
  }
  if (callOff - 1 >= sSpan.start) {
    const c = _closerTarget(sText, tText, sSpan, tSpan, callOff);
    if (c) return c;
  }
  const n = _numberTarget(sText, tText, sSpan, tSpan, callOff);
  if (n) return n;
  if (sepAt >= sSpan.start && _SEPS.indexOf(sText.charAt(sepAt)) !== -1) {
    return _looseCommaTarget(sText, tText, sSpan, tSpan, sepAt);
  }
  return null;
}

/**
 * Suggestions for a set of misplaced target calls (a pile, or the calls left
 * at the end). When moving only those would cross a call that stays (in
 * "\u201cterminaci\u00f3n\u201d47.48 49 50 51" the pile is 48-51, but 47 is out of place
 * too: moving 48-50 to their commas would put them before it), the caller
 * tries again with EVERY call of the unit, so that 47 goes to its comma as
 * well; calls already in place are left alone (their place is where they are).
 * [{ pidx, num, at, why, before, after }] -- `at` is the target
 * offset the call should move to, `why` the pattern that found it, and
 * `before`/`after` a few words either side, to show the reviewer where. The
 * whole set is dropped if the suggested places would change the order of the
 * calls (Word numbers notes by position).
 */
function _commaSuggestions(moving, sCalls, tCalls, sText, tText, sSpan, tSpan) {
  const out = [];
  for (const tc of moving) {
    const i = tCalls.indexOf(tc);
    const sc = i === -1 ? null : sCalls[i];
    if (!sc) continue;
    const place = _suggestPlace(sText, tText, sSpan, tSpan, sc.off);
    if (!place) continue;
    const at = place.at;
    if (at >= tc.off) continue;                        // only ever moves a call back
    out.push({ pidx: tc.pidx, num: tc.num, at, why: place.why,
      before: tText.slice(Math.max(tSpan.start, at - 30), at).replace(/^\S*\s/, ''),
      after: tText.slice(at, Math.min(tSpan.end, at + 20)) });
  }
  if (!out.length) return null;
  // The calls must keep their order once moved, among themselves and with the
  // calls that stay where they are.
  const pos = tCalls.map(c => c.off);
  const idxOf = new Map(tCalls.map((c, k) => [c.pidx, k]));
  for (const sg of out) pos[idxOf.get(sg.pidx)] = sg.at;
  for (let k = 1; k < pos.length; k++) if (pos[k] < pos[k - 1]) return null;
  return out;
}

/**
 * Compare one unit (a pair of aligned sentences, or a pair of paragraphs) and
 * return what is wrong with its note calls.
 *
 * @returns {Array<{kind:'count'|'pile', ...}>}
 */
function _compareUnit(sCalls, tCalls, sText, tText, sSpan, tSpan) {
  const out = [];
  if (!sCalls.length && !tCalls.length) return out;

  if (sCalls.length !== tCalls.length) {
    out.push({ kind: 'count', sN: sCalls.length, tN: tCalls.length, sSpan, tSpan });
    // With a different number of calls, comparing the piles on top of that
    // would need a pairing nobody can justify: one clear finding beats two
    // that say the same thing in different words.
    return out;
  }

  const sGroups = groupCalls(sText, sCalls);
  const tGroups = groupCalls(tText, tCalls);
  const sPiles = _pileSizes(sGroups), tPiles = _pileSizes(tGroups);
  if (tPiles.length && tPiles.join(',') !== sPiles.join(',')) {
    const worst = tGroups.filter(g => g.calls.length > 1)
      .sort((a, b) => b.calls.length - a.calls.length)[0];
    out.push({
      kind: 'pile', sSpan, tSpan,
      nums: _listNums(worst.calls), size: worst.calls.length,
      suggest: _commaSuggestions(worst.calls, sCalls, tCalls, sText, tText, sSpan, tSpan) ||
        _commaSuggestions(tCalls, sCalls, tCalls, sText, tText, sSpan, tSpan),
      span: { start: worst.start, end: worst.end },
      // The calls themselves, so the preview can mark the superscripts and
      // not the character next to them (a call takes no room in the text).
      calls: worst.calls.map(c => ({ kind: c.kind, id: c.id })),
      // Which calls of the paragraph they are, and whether the pile closes the
      // sentence (nothing but punctuation after it): the shape left behind
      // when calls are only moved across the full stop, which the message and
      // the "Note calls vs punctuation" transformation point out.
      pidxs: worst.calls.map(c => c.pidx),
      atEnd: _atEnd(tText, tSpan, worst.end),
      sPiles: sPiles.length ? sPiles.join(', ') : 'none'
    });
  }

  // THE CALL LEFT HANGING OFF THE END OF THE SENTENCE.
  //
  // This is the case the two checks above cannot see, and the one that happens
  // most: every call present, none of them piled, and yet one of them sitting
  // at the end of the sentence in the translation while the original hangs it
  // off a word in the middle. A long English sentence is reordered in Spanish
  // and the call does not travel with the clause it belongs to: it stays where
  // the sentence used to end. The counts match, there is no pile, and until now
  // nothing said a word.
  //
  // WHAT MAKES IT WORTH REPORTING is the comparison, not the position. A call
  // at the end of a sentence is perfectly correct when the note belongs to the
  // sentence as a whole -- which is exactly what the ORIGINAL says by putting
  // it there too. Only when the original hangs it off a word in the middle and
  // the translation has it at the end is there something to put back. So this
  // never fires on a document whose calls both end their sentences, and it is
  // a WARNING and not an error: it is a strong sign, not a certainty.
  //
  // Only when the pile check has said nothing. A pile at the end of a sentence
  // is the same event seen from closer up, and two findings that describe one
  // mistake in different words teach the reviewer to skim past both.
  if (!out.length && tCalls.length && sCalls.length) {
    const tTail = _tailCalls(tCalls, tText, tSpan);
    const sTail = _tailCalls(sCalls, sText, sSpan);
    if (tTail.length && !sTail.length) {
      const start = tTail[0].off;
      out.push({
        kind: 'tail', sSpan, tSpan,
        nums: _listNums(tTail), size: tTail.length,
        span: { start, end: start + 1 },
        calls: tTail.map(c => ({ kind: c.kind, id: c.id })),
        pidxs: tTail.map(c => c.pidx),
        suggest: _commaSuggestions(tTail, sCalls, tCalls, sText, tText, sSpan, tSpan) ||
          _commaSuggestions(tCalls, sCalls, tCalls, sText, tText, sSpan, tSpan),
        // Where the original keeps the same call, so the message can say the
        // difference instead of only naming it.
        srcAt: sCalls[sCalls.length - 1].off,
        srcCall: { kind: sCalls[sCalls.length - 1].kind, id: sCalls[sCalls.length - 1].id }
      });
    }
  }

  // NO ORDER CHECK, AND THIS IS WHY. Word numbers a note by WHERE its call
  // sits, so the numbers of a document always read in ascending order: a call
  // that changed places also changed its number, and comparing the two
  // sequences of numbers can never show it. Telling them apart would need the
  // two documents' notes paired by CONTENT, and the pairing this panel has is
  // monotonic (align.js), so it cannot express a crossing either. A check that
  // can never fire is worse than no check: it teaches the reviewer that
  // silence means "fine".
  return out;
}

/**
 * Compare the note calls of two aligned paragraphs, sentence by sentence.
 *
 * @param {Object} src / tgt      the two models
 * @param {Object} sPara / tPara  the aligned paragraphs
 * @returns {{ findings:Array, byParagraph:boolean }}
 *   byParagraph is true when the sentences could not be paired one to one and
 *   the whole paragraph was compared instead.
 */
export function compareNoteCalls(src, sPara, tgt, tPara) {
  const sCalls = callsOfPara(src, sPara);
  const tCalls = callsOfPara(tgt, tPara);
  if (!sCalls.length && !tCalls.length) return { findings: [], byParagraph: false };

  const sText = sPara.text || '', tText = tPara.text || '';
  const sSent = sentenceSpans(sText, 'EN');
  const tSent = sentenceSpans(tText, 'ES');

  // One to one, or nothing: a mismatched split is compared as one block.
  if (!sSent.length || sSent.length !== tSent.length) {
    const whole = (t) => ({ start: 0, end: (t || '').length });
    return {
      findings: _compareUnit(sCalls, tCalls, sText, tText, whole(sText), whole(tText)),
      byParagraph: true
    };
  }

  const bucket = (calls, spans, text) => {
    const out = spans.map(() => []);
    for (const c of calls) {
      const pos = anchorOf(text, c.off);
      let idx = spans.length - 1;
      for (let i = 0; i < spans.length; i++) {
        if (pos < spans[i].end) { idx = i; break; }
      }
      out[idx].push(c);
    }
    return out;
  };
  const sBy = bucket(sCalls, sSent, sText);
  const tBy = bucket(tCalls, tSent, tText);

  const findings = [];
  for (let i = 0; i < sSent.length; i++) {
    for (const f of _compareUnit(sBy[i], tBy[i], sText, tText, sSent[i], tSent[i])) {
      f.sentence = i + 1;
      f.total = sSent.length;
      findings.push(f);
    }
  }
  return { findings, byParagraph: false };
}
