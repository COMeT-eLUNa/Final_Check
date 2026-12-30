/**
 * checks.js - Structural comparison checks for Final Check (Cotejo final).
 *
 * Every check receives the two document models (docx-model.js) plus the
 * alignment (align.js) and emits issues:
 *
 * {
 *   id: number,
 *   check: 'paragraphs'|'tables'|'footnotes'|'numbers'|'sentences',
 *   severity: 'error'|'warn',
 *   title: string,          // short label for the issue list
 *   message: string,        // full explanation
 *   srcParaId: number|null, // paragraph to highlight in the source pane
 *   tgtParaId: number|null, // paragraph to highlight in the target pane
 *   srcSpans: [ {start,end} ] | null,  // char ranges inside the source para text
 * }
 *
 * DESIGN: conservative heuristics. A wrong live value must degrade to a safe
 * "warn" or to silence, never to a confident false "error". The dual-pane
 * preview exists precisely so the user can verify every finding in context.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { SrxSegmenter } from '../../services/srx-segmenter.js';
import { compareNoteCalls, sentenceSpans, callsOfPara } from './note-calls.js';
import { findLists, isInSomeOrder, isAlphabetical, alphabeticalOrder, applyOrder, splitArticle, withArticle } from './list-sort.js';
import { findInconsistencies } from './consistency.js';
import { checkFormatting, hasComposedRef } from '../../core/number-format-es.js';
import { spelledNumberFacts } from '../../core/number-words.js';
import { changedParts } from './changed.js';
import { smallNumberStyleFindings } from '../../core/number-style-es.js';
import { checkSubsectionMarks } from '../../core/subsection-marks-es.js';
import { checkSectionRefs, leadingLabel } from '../../core/section-refs.js';
import { checkCurrency } from '../../core/currency-es.js';
import { urlSpans, overlapsUrl } from '../../core/url-spans.js';
// The original can be English, French, Russian, Chinese or Arabic (source-lang.js).
import { toEnNumerals, numberProfile, sourceWordHits, effectiveLength, foreignLabel, langInfo } from './source-lang.js';

// ------------------------------------------------------------------
// Number extraction (EN source / ES target) with transformation rules
// ------------------------------------------------------------------

// Magnitude words. EN 'billion' = ES 'mil millones' (1e9); EN 'trillion' = ES
// 'bill\u00f3n' (1e12). This is exactly the UN EN->ES numeric transformation.
const EN_MAGNITUDES = [
  { re: /millions?\b/iy, mult: 1e6 },
  { re: /billions?\b/iy, mult: 1e9 },
  { re: /trillions?\b/iy, mult: 1e12 }
];
const ES_MAGNITUDES = [
  { re: /miles?[ \u00a0]de[ \u00a0]millones\b/iy, mult: 1e9 },
  { re: /mil[ \u00a0]millones\b/iy, mult: 1e9 },
  { re: /millones?\b/iy, mult: 1e6 },
  { re: /mill\u00f3n\b/iy, mult: 1e6 },
  { re: /billones?\b/iy, mult: 1e12 },
  { re: /bill\u00f3n\b/iy, mult: 1e12 }
];

// NOTE: '-' is deliberately NOT excluded around a number: date/number ranges
// ("2026-2035", and "2026\u20132035" with an en dash in the source) must yield
// both numbers on BOTH sides, or a correctly translated range gets flagged.
const NUM_TOKEN_RE = /(?<![\d.,A-Za-z\/])(?:\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d+)?|\d+[.,]\d+|\d+)(?![\dA-Za-z\/])/g;
const EN_TIME_RE = /\b(\d{1,2})(?:[:.](\d{2}))?[ \u00a0]*([ap])\.?[ \u00a0]?m\.?/gi;
// A 24-hour clock time written with a COLON and no a.m./p.m. ("The meeting rose at 12:49."): a colon
// between two figures is never a decimal or a thousands mark, so it is a time. Read as two figures,
// "12" and "49" were reported missing from a target that rightly says "12.49 horas".
const H24_TIME_RE = /(?<![\d:.,\/])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g;

/** The 24-hour colon times of a text that are not part of an a.m./p.m. time. */
function _h24Times(text, skip) {
  const out = [];
  let m;
  H24_TIME_RE.lastIndex = 0;
  while ((m = H24_TIME_RE.exec(text)) !== null) {
    const start = m.index, end = start + m[0].length;
    if (skip.some(s => start < s.end && end > s.start)) continue;
    out.push({ m, start, end });
  }
  return out;
}
// Ordinals written with a raised suffix: "93er", "21.\u00ba", "3.\u00aa" (ES) and
// "93rd", "1st" (EN). Their digits are the same number, so they have to be
// seen as one.
const ORD_ES_RE = /(?<![\d.,A-Za-z\/])(\d+)\.?(?:er|os|as|o|a|\u00ba|\u00aa)(?![A-Za-z\u00c0-\u024f])/g;
const ORD_EN_RE = /(?<![\d.,A-Za-z\/])(\d+)(?:st|nd|rd|th)\b/gi;

/** Parse the numeric value of a token, given the language conventions. */
function _tokenValue(raw, lang) {
  let t = raw.replace(/[\u00a0\u202f ]/g, '');
  if (lang === 'en') {
    // EN: ',' thousands, '.' decimal.
    t = t.replace(/,/g, '');
    return parseFloat(t);
  }
  // ES: '.' or space thousands, ',' decimal. A single '.' group like "1.234"
  // is a thousands group; "3.5" (group of 1-2 digits) is rare in ES targets
  // but treat trailing 1-2 digit '.' group as decimal to be safe.
  const lastDot = t.lastIndexOf('.');
  const lastComma = t.lastIndexOf(',');
  if (lastComma > -1) {
    t = t.replace(/\./g, '').replace(',', '.');
    return parseFloat(t);
  }
  if (lastDot > -1) {
    const after = t.length - lastDot - 1;
    if (after === 3) {
      // thousands grouping
      return parseFloat(t.replace(/\./g, ''));
    }
    return parseFloat(t); // decimal-like
  }
  return parseFloat(t);
}

/**
 * Extract number facts from a text.
 * Returns [ { raw, start, end, value, key, magnitude } ]
 *   value: numeric value INCLUDING any magnitude word multiplier
 *   key:   digits-only string of the token (separators stripped)
 */
export function extractNumbers(text, lang, prof) {
  const out = [];
  if (!text || !/\d/.test(text)) return out;
  // `prof` (source-lang.js numberProfile) reads an original in another language: its own
  // magnitude words and ordinals, no English times, and stretches to skip (a Chinese month). The text
  // must already carry English numerals (toEnNumerals), so `lang` is 'en'.
  const skipSpans = [];
  if (prof && prof.skipRe) {
    const r = new RegExp(prof.skipRe.source, 'g');
    let sm;
    while ((sm = r.exec(text)) !== null) skipSpans.push({ start: sm.index, end: sm.index + Math.max(1, sm[0].length) });
  }

  // 1. Times (12h EN style). In ES targets they should be 24h "HH.MM horas";
  //   detected separately in _timeFacts. Exclude their spans from plain numbers.
  const timeSpans = skipSpans.slice();
  if (lang === 'en' && !(prof && prof.noTimes)) {
    let tm;
    EN_TIME_RE.lastIndex = 0;
    while ((tm = EN_TIME_RE.exec(text)) !== null) {
      timeSpans.push({ start: tm.index, end: tm.index + tm[0].length });
    }
    for (const h of _h24Times(text, timeSpans.slice())) timeSpans.push({ start: h.start, end: h.end });
  }

  // A number cited as part of a URL (a footnote link, a page anchor "#page=7",
  // a percent-encoded byte "%20") is part of an identifier, not a quantity:
  // never compared for coverage between source and target.
  const uSpans = urlSpans(text);

  let m;
  NUM_TOKEN_RE.lastIndex = 0;
  while ((m = NUM_TOKEN_RE.exec(text)) !== null) {
    const start = m.index, end = m.index + m[0].length;
    if (timeSpans.some(s => start < s.end && end > s.start)) continue;
    if (overlapsUrl(uSpans, start, end)) continue;

    const raw = m[0];
    const baseValue = _tokenValue(raw, lang);
    if (isNaN(baseValue)) continue;

    // Magnitude word right after the number?
    let mult = 1;
    const rest = text.slice(end);
    const wsMatch = rest.match(prof && prof.magGlued ? /^[ \u00a0]*/ : /^[ \u00a0]+/);
    if (wsMatch) {
      const wordStart = end + wsMatch[0].length;
      const mags = prof && prof.magnitudes ? prof.magnitudes : (lang === 'en' ? EN_MAGNITUDES : ES_MAGNITUDES);
      for (const mg of mags) {
        mg.re.lastIndex = wordStart;
        if (mg.re.test(text)) { mult = mg.mult; break; }
      }
    }

    out.push({
      raw,
      start,
      end,
      value: baseValue * mult,
      key: raw.replace(/[^\d]/g, ''),
      magnitude: mult
    });
  }

  // ORDINALS WITH A RAISED SUFFIX. The token regex above rejects a number
  // followed by a letter -- that is what tells a code ("5G", "4K") from a
  // figure -- and an ordinal is written exactly like that: "93er" in Spanish,
  // "93rd" in English. So those digits were INVISIBLE, and a source that
  // spelled "ninety-third" looked uncovered in a target that writes
  // "93er periodo de sesiones". They are collected here as facts of their own.
  const ordRe = prof ? (prof.ordinalRe || /(?!)/g) : (lang === 'en' ? ORD_EN_RE : ORD_ES_RE);
  ordRe.lastIndex = 0;
  let om;
  while ((om = ordRe.exec(text)) !== null) {
    const start = om.index, end = start + om[0].length;
    if (overlapsUrl(uSpans, start, end)) continue;
    if (skipSpans.some(s => start < s.end && end > s.start)) continue;
    if (out.some(f => start < f.end && end > f.start)) continue;   // already counted
    const value = parseInt(om[1], 10);
    if (isNaN(value)) continue;
    out.push({ raw: om[0], start, end, value, key: om[1], magnitude: 1, ordinal: true });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

const ROMAN = { I: 1, V: 5, X: 10, L: 50 };
/** The centuries of a Spanish text ("siglo XXI", "siglos XIX y XX") as figures: the original may write them so. */
function _centuryFacts(text) {
  const out = [];
  const re = /\bsiglos?[ \u00a0]+([IVXL]+(?:[ \u00a0]*(?:,|[-\u2013]|\b[yaeo]\b|\bal\b)[ \u00a0]*[IVXL]+)*)\b/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const at = m.index + m[0].length - m[1].length;
    for (const r of m[1].matchAll(/[IVXL]+/g)) {
      const d = [...r[0]].map(c => ROMAN[c]);
      const value = d.reduce((n, v, i) => n + (v < (d[i + 1] || 0) ? -v : v), 0);
      out.push({ raw: r[0], start: at + r.index, end: at + r.index + r[0].length, value, key: String(value), magnitude: 1, century: true });
    }
  }
  return out;
}

/** EN times in a source text -> facts with the expected ES 24h counterpart. */
function _timeFacts(text) {
  const out = [];
  let m;
  EN_TIME_RE.lastIndex = 0;
  const ampm = [];
  while ((m = EN_TIME_RE.exec(text)) !== null) {
    ampm.push({ start: m.index, end: m.index + m[0].length });
  }
  // 24-hour colon times: the same hour in Spanish, "12.49" (or kept as "12:49").
  for (const h of _h24Times(text, ampm)) {
    const hh = String(parseInt(h.m[1], 10));
    // Without a.m./p.m. an hour up to 12 can be the afternoon one ("resume at 3:15" -> "15.15 horas").
    const pm = parseInt(h.m[1], 10) < 12 ? String(parseInt(h.m[1], 10) + 12) + '.' + h.m[2] : null;
    out.push({ raw: h.m[0], start: h.start, end: h.end, es24: hh + '.' + h.m[2], esAlt: hh + ':' + h.m[2], esPm: pm });
  }
  EN_TIME_RE.lastIndex = 0;
  while ((m = EN_TIME_RE.exec(text)) !== null) {
    let h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2], 10) : 0;
    if (h > 12 || h < 1 || min > 59) continue;
    const isPm = m[3].toLowerCase() === 'p';
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    const hh = String(h);
    const mm = (min < 10 ? '0' : '') + String(min);
    out.push({
      raw: m[0],
      start: m.index,
      end: m.index + m[0].length,
      es24: hh + '.' + mm,          // "15.30"
      esAlt: hh + ':' + mm          // tolerate "15:30"
    });
  }
  return out;
}

/** True when target contains the ES rendering of the given EN time (or the raw EN time itself). */
function _timeCovered(fact, tgtText) {
  if (!tgtText) return false;
  if (tgtText.indexOf(fact.es24) !== -1 || tgtText.indexOf(fact.esAlt) !== -1) return true;
  if (fact.esPm && tgtText.indexOf(fact.esPm) !== -1) return true;
  // Not converted but present verbatim: not an OMISSION (format is another battle).
  if (tgtText.indexOf(fact.raw) !== -1) return true;
  // Whole hours often become "15.00 horas" but may also stay "3 de la tarde";
  // accept the bare 24h hour followed by anything.
  const bare = new RegExp('\\b' + fact.es24.split('.')[0] + '[.:]00\\b');
  return bare.test(tgtText);
}

// A leading list marker ("16.", "(a)", "16)"). Its number must NOT be checked
// as content: the source may type it by hand while the target auto-generates
// it (invisible to the text), which would produce a spurious "missing figure".
const _LEADING_MARKER_RE = /^\s*(?:\(?\d{1,3}[.)]|\(?[a-z]\)|\(?[ivxlcdm]{1,6}\))[ \t ]+/;
/** How a note is called in a report: its number, or its own mark ("*") when it has one. */
function _noteName(fn) { return fn ? (fn.num !== null && fn.num !== undefined ? String(fn.num) : (fn.mark || '*')) : ''; }

function _leadingMarkerLen(text) {
  const m = (text || '').match(_LEADING_MARKER_RE);
  if (m) return m[0].length;
  // A label the way Arabic, Chinese or Russian write it ("11 -", "(\u0623)", "\u4e00.").
  const fl = foreignLabel(text || '');
  if (fl && fl.start < 4) { const ws = /^[ \t\u00a0]*/.exec((text || '').slice(fl.end)); return fl.end + (ws ? ws[0].length : 0); }
  return 0;
}

/** Numbers <= this (integers, no magnitude) are usually written out in words in ES. */
const SMALL_INT_LIMIT = 10;

function _isSkippableNumber(f) {
  if (f.magnitude !== 1) return false;
  if (!Number.isInteger(f.value)) return false;
  return f.value >= 0 && f.value <= SMALL_INT_LIMIT;
}

/** True when some target fact covers the source fact (value or digit-key match). */
function _numberCovered(srcFact, tgtFacts) {
  for (const tf of tgtFacts) {
    if (tf.key === srcFact.key) return true;
    const a = srcFact.value, b = tf.value;
    if (a === b) return true;
    if (a !== 0 && Math.abs(a - b) / Math.abs(a) < 1e-9) return true;
    // An Arabic figure whose group order is ambiguous ("120 450") has two readings.
    if (srcFact.alt !== undefined && srcFact.alt !== null) {
      const c = srcFact.alt * (srcFact.magnitude || 1);
      if (c === b || (c !== 0 && Math.abs(c - b) / Math.abs(c) < 1e-9)) return true;
    }
  }
  return false;
}

/**
 * The figures of a SOURCE paragraph in any of the five originals, with the offsets of the
 * text as it is (toEnNumerals keeps the length). English goes exactly the way it always went.
 */
function _sourceNumbers(text, srcLang) {
  if (!srcLang || srcLang === 'en') return extractNumbers(text, 'en');
  const norm = toEnNumerals(text, srcLang);
  const facts = extractNumbers(norm.text, 'en', numberProfile(srcLang));
  for (const f of facts) {
    f.raw = String(text).slice(f.start, f.end);
    if (norm.alts.has(f.start)) f.alt = norm.alts.get(f.start);
  }
  return facts;
}

/**
 * The small figures (1-10) a SOURCE paragraph writes in figures, by value:
 * { any, label (a capitalised word right before: "Action 10"), ordinal ("3rd", "1er", "21-\u0439") }.
 */
function _sourceFigures(text, srcLang) {
  const out = new Map();
  if (!text) return out;
  const t = _enNumeralsOf(text, srcLang);
  const re = /(?<![\d.,\/])(\d{1,2})(?![\d]|[.,]\d)/g;
  let m;
  while ((m = re.exec(t)) !== null) {
    const v = parseInt(m[1], 10);
    if (v < 1 || v > 10) continue;
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    const after = t.slice(m.index + m[1].length, m.index + m[1].length + 4);
    const e = out.get(v) || { any: false, label: false, ordinal: false };
    e.any = true;
    if (/(?:^|[^\p{L}])\p{Lu}[\p{L}.]*[ \u00a0]$/u.test(before) || /\b(?:vol|No|no|p|pp|para|paras|art|chap|sect)\.?[ \u00a0]$/.test(before)) e.label = true;
    // Arabic and Chinese have no capitals: a word of theirs right before the figure ("\u0627\u0644\u0647\u062f\u0641 10", "\u76ee\u6807 10")
    // is the label. Chinese "\u7b2c3" is an ordinal.
    if (/[\u0600-\u06ff][ \u00a0]?$|[\u3400-\u9fff]$/.test(before)) e.label = true;
    if (/\u7b2c[ \u00a0]?$/.test(before)) e.ordinal = true;
    if (/^(?:st|nd|rd|th|er|re|e|\u00e8me|-?\u0439|-?\u044f|-?\u0435)(?![a-z])/i.test(after)) e.ordinal = true;
    out.set(v, e);
  }
  return out;
}

/** A source text with its figures written the English way (same length), for the format rules. */
function _enNumeralsOf(text, srcLang) {
  if (!srcLang || srcLang === 'en') return text;
  return toEnNumerals(text, srcLang).text;
}

/** 2977000 -> "2 977 000". */
const _plainFigure = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** The middle of translation length / original length over the paragraphs of 80 letters or more; with few of
 *  them, what is usual from that language. */
function _usualRatio(src, tgt, alignment, srcLang) {
  const v = [];
  for (const [s, t] of alignment.srcToTgt) {
    if (t === null || t === undefined || !src.paras[s] || !tgt.paras[t]) continue;
    const a = effectiveLength(src.paras[s].text || ''), b = effectiveLength(tgt.paras[t].text || '');
    if (a >= 80 && b) v.push(b / a);
  }
  if (v.length < 12) return ({ fr: 0.95, ru: 1.02, ar: 1.03 })[srcLang] || 1.13;
  v.sort((a, b) => a - b);
  return Math.min(1.4, Math.max(0.7, v[v.length >> 1]));
}

// ------------------------------------------------------------------
// Checks
// ------------------------------------------------------------------

function _excerpt(text, max) {
  const t = (text || '').trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  return t.slice(0, max - 1) + '\u2026';
}

// ------------------------------------------------------------------
// Text hygiene of the target: shared protections and fix bookkeeping
// ------------------------------------------------------------------

// Stretches no TEXTUAL rule may touch, because inside them a period, a colon,
// a comma or a space is part of an IDENTIFIER and not punctuation: URLs,
// e-mail addresses, bare domains, file names, and above all UN document
// symbols ("A/RES/70/1", "E/CN.4/2005/10", "ST/SGB/2019/8"), which are exactly
// the exception a sentence-spacing rule would otherwise report on every page.
const _WWW_RE = /\bwww\.[^\s<>"'()\[\]\u00ab\u00bb]+/gi;
const _MAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const _DOMAIN_RE = /\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:org|com|net|int|gov|edu|info|mil)\b/gi;
const _FILE_RE = /\b[A-Za-z0-9_-]+\.(?:docx?|pdf|html?|xlsx?|pptx?|txt|csv|xml|jpe?g|png|zip)\b/gi;
// A period INSIDE a symbol is always followed by a digit ("E/CN.4", "A/C.5",
// "L.1"). Allowing letters there made the symbol swallow the sentence that
// followed it -- "E/CN.4/2005/10.El texto" -- and with it a real defect.
const _SYMBOL_RE = /\b[A-Z][A-Za-z]*(?:\.\d+)?(?:\/[A-Za-z0-9-]+(?:\.\d+)?)+/g;

/** Every protected span of a text, in no particular order. */
function _protectedSpans(text) {
  const out = urlSpans(text);
  for (const re of [_WWW_RE, _MAIL_RE, _DOMAIN_RE, _FILE_RE, _SYMBOL_RE]) {
    const r = new RegExp(re.source, re.flags);
    let m;
    while ((m = r.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** True when [start,end) touches any of `spans`. */
function _touches(spans, start, end) {
  return spans.some(sp => start < sp.end && end > sp.start);
}

/**
 * A FIX descriptor: the exact text to replace, what to put instead, and WHICH
 * occurrence of it inside the paragraph.
 *
 * A fix is deliberately expressed as text and not as offsets. The panel applies
 * it to the paragraph as it stands AT THAT MOMENT -- which may already carry an
 * edit, and always carries the note-call markers the editor works with -- so an
 * offset taken from the model text would point at the wrong place. Text plus an
 * occurrence rank survives both, and when it no longer matches the panel says
 * so instead of corrupting the paragraph.
 */
function _fix(text, at, find, replace) {
  let n = 0, from = 0, i;
  while ((i = text.indexOf(find, from)) !== -1 && i < at) { n++; from = i + 1; }
  return { find, replace, occ: n };
}

// ------------------------------------------------------------------
// Text hygiene helpers
// ------------------------------------------------------------------

function _wordCount(text) {
  const m = String(text || '').match(/[A-Za-z\u00c0-\u024f]{2,}/g);
  return m ? m.length : 0;
}

/** The text with every quoted stretch blanked out. A quoted English title is
 *  not an untranslated stretch, and it is the commonest false positive of the
 *  "English left in the target" rule. */
function _stripQuoted(text) {
  return String(text || '')
    .replace(/\u00ab[^\u00bb]*\u00bb/g, ' ')
    .replace(/\u201c[^\u201d]*\u201d/g, ' ')
    .replace(/"[^"]*"/g, ' ');
}

// Function words that exist in English and CANNOT be Spanish. Deliberately
// short: every word on it is unambiguous, so a hit means what it says. ("has"
// is not here -- it is also the Spanish "has" of "has hecho"; nor are "a",
// "in", "no", "son", "para", "van", "sea", for the same reason.)
const _EN_ONLY_WORDS = [
  'the', 'and', 'of', 'with', 'which', 'shall', 'that', 'from', 'their',
  'these', 'those', 'been', 'have', 'were', 'will', 'this', 'was', 'are',
  'for', 'not', 'they', 'there', 'other', 'such', 'would', 'its', 'who',
  'all', 'any', 'more', 'than', 'when', 'between', 'through', 'should',
  'must', 'may', 'about', 'into', 'upon', 'while', 'both', 'each'
];
// Word edges that know ACCENTED letters: JavaScript's \\b does not, so "all\u00ed" ("all" + "\u00ed")
// used to read as the English "all", and "ser\u00e1n" or "est\u00e1n" as nothing at all.
const _EN_ONLY_RE = new RegExp('(?<![\\p{L}\\p{N}_])(' + _EN_ONLY_WORDS.join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');

/** Every English-only function word found in a text, in reading order. */
function _englishWordHits(text) {
  const out = [];
  const re = new RegExp(_EN_ONLY_RE.source, _EN_ONLY_RE.flags);
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1].toLowerCase());
  return out;
}

/** How many times `ch` appears in `text` outside the protected spans. */
function _countOutside(text, ch, spans) {
  let n = 0, i = -1;
  while ((i = text.indexOf(ch, i + 1)) !== -1) {
    if (!_touches(spans, i, i + ch.length)) n++;
  }
  return n;
}

// One segmenter per language, built once: the hygiene checks walk every
// paragraph of the target and building one per paragraph is pure waste.
const _SEGMENTERS = {};
function _sentencesOfText(text, lang) {
  const t = String(text || '').trim();
  if (!t) return [];
  if (!_SEGMENTERS[lang]) _SEGMENTERS[lang] = new SrxSegmenter(lang, { afterClosers: true });
  try { return _SEGMENTERS[lang].segment(t); } catch (_) { return []; }
}

// ---- Dates ----

const _ES_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
const _EN_MONTHS = {
  january: 'enero', february: 'febrero', march: 'marzo', april: 'abril',
  may: 'mayo', june: 'junio', july: 'julio', august: 'agosto',
  september: 'septiembre', october: 'octubre', november: 'noviembre',
  december: 'diciembre',
  jan: 'enero', feb: 'febrero', mar: 'marzo', apr: 'abril', jun: 'junio',
  jul: 'julio', aug: 'agosto', sept: 'septiembre', sep: 'septiembre',
  oct: 'octubre', nov: 'noviembre', dec: 'diciembre'
};
const _ES_MONTH_ALT = _ES_MONTHS.join('|');
const _EN_MONTH_ALT = Object.keys(_EN_MONTHS).join('|');

/**
 * Dates in the target still written the English way, each with the Spanish
 * form it should have taken.
 *
 * Every rule needs a DAY or a YEAR next to the month, so an ordinary sentence
 * about the month of March, or a surname like Mayo, is never a date. Returns
 * [{start, end, raw, to, title, message}].
 */
function _dateFindings(text) {
  const out = [];
  if (!text) return out;
  const prot = _protectedSpans(text);
  const push = (m, to, title, message) => {
    const start = m.index, end = start + m[0].length;
    if (_touches(prot, start, end)) return;
    if (out.some(o => start < o.end && end > o.start)) return;
    if (m[0] === to) return;
    out.push({ start, end, raw: m[0], to, title, message });
  };

  // (a) An English month name inside a date shape: "12 March 2025",
  //     "March 2025", "March 12, 2025".
  let re = new RegExp(
    '\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+)?(' + _EN_MONTH_ALT + ')\\.?' +
    '(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,)?(?:\\s+(\\d{4}))?\\b', 'gi');
  let m;
  while ((m = re.exec(text)) !== null) {
    const day = m[1] || m[3];
    const year = m[4];
    if (!day && !year) continue;                       // just the English word
    const es = _EN_MONTHS[m[2].toLowerCase()];
    if (!es) continue;
    let to = day ? (day + ' de ' + es) : es;
    if (year) to += ' de ' + year;
    push(m, to, 'English date: "' + m[0].trim() + '"',
      'The date "' + m[0].trim() + '" is still written the English way. Spanish writes it "' + to + '": the day first, the month in lower case, and "de" before the month and before the year.');
  }

  // (b) A Spanish month left in the English ORDER: "marzo 12, 2025".
  re = new RegExp('\\b(' + _ES_MONTH_ALT + ')\\s+(\\d{1,2})\\s*,\\s*(\\d{4})\\b', 'gi');
  while ((m = re.exec(text)) !== null) {
    const to = m[2] + ' de ' + m[1].toLowerCase() + ' de ' + m[3];
    push(m, to, 'Date in English order: "' + m[0] + '"',
      'Spanish writes the day before the month: "' + to + '", not "' + m[0] + '".');
  }

  // (c) A missing "de", on either side of the month.
  //     DECIDED BY WHETHER EACH "de" IS THERE, not by comparing the date with
  //     a rebuilt one: UN documents join a date with NON-BREAKING spaces
  //     ("8\u00a0de\u00a0octubre\u00a0de\u00a02021"), which look like spaces
  //     but are another character, so the comparison failed on a correct date
  //     and reported a "de" that was there. The fix inserts only the missing
  //     "de" and keeps every space as the document wrote it.
  re = new RegExp('\\b(\\d{1,2})(\\s+)(de\\s+)?(' + _ES_MONTH_ALT + ')(\\s+)(de\\s+)?(\\d{4})\\b', 'gi');
  while ((m = re.exec(text)) !== null) {
    // Both there: nothing is missing. A month written with a capital is
    // rule (d), which says so in its own words.
    if (m[3] && m[6]) continue;
    // An inserted "de" takes the same kind of space the date already uses.
    const to = m[1] + m[2] + (m[3] || ('de' + m[2])) + m[4].toLowerCase() + m[5] + (m[6] || ('de' + m[5])) + m[7];
    push(m, to, 'Date missing "de": "' + m[0] + '"',
      'A Spanish date carries "de" before the month and before the year: "' + to + '", not "' + m[0] + '".');
  }

  // (d) The month capitalized. ONLY inside a real date -- a day before it or a
  //     year after it. Without that anchor "Plaza de Mayo" and "Primero de
  //     Mayo" are proper names whose capital is correct.
  for (const src of [
    '(\\d{1,2}\\s+de\\s+)(' + _ES_MONTH_ALT + ')\\b',
    '(\\bde\\s+)(' + _ES_MONTH_ALT + ')(?=\\s+de\\s+\\d{4})'
  ]) {
    re = new RegExp(src, 'gi');
    while ((m = re.exec(text)) !== null) {
      if (!/^[A-Z]/.test(m[2])) continue;
      push(m, m[1] + m[2].toLowerCase(), 'Month capitalized: "' + m[2] + '"',
        'Spanish writes the months of the year in lower case inside a date: "' + (m[1] + m[2].toLowerCase()).trim() + '".');
    }
  }

  out.sort((a, b) => a.start - b.start);
  return out;
}

// ---- Spacing around punctuation ----

/**
 * Sentences glued together, a space before a punctuation mark, and double
 * spaces -- each with the corrected text.
 *
 * The exceptions are what makes this usable on UN documents: document symbols
 * ("A/RES/70/1", "E/CN.4/2005/10"), URLs, e-mail addresses and file names are
 * protected wholesale, figures ("1.234", "3,5", "12:30") are never touched
 * because the character on each side is a digit, and an abbreviation written
 * in capitals ("EE.UU.", "IV.VI", "A.B") is recognized by its all-capital
 * left-hand side. Returns [{start, end, raw, to, title, message}].
 */
function _spacingFindings(text) {
  const out = [];
  if (!text) return out;
  const prot = _protectedSpans(text);
  const push = (start, end, raw, to, title, message) => {
    if (_touches(prot, start, end)) return;
    if (out.some(o => start < o.end && end > o.start)) return;
    out.push({ start, end, raw, to, title, message });
  };

  // (a) No space after a sentence mark. A period, an exclamation or a question
  //     mark followed straight away by a CAPITAL letter -- the shape of two
  //     sentences run together ("...del informe.El Comit\u00e9...").
  let re = /([A-Za-z0-9\u00c0-\u024f]+)([.!?])([A-Z\u00c0-\u00dd])/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    // "EE.UU.", "IV.VI", "A.B": a left-hand side that has letters and is all
    // capitals is an abbreviation or a composed reference, never the end of a
    // sentence. Digits alone are not: a sentence that ends in a year and runs
    // straight into the next one ("...en 2025.El Comite") is the very defect
    // this rule is for.
    if (/[A-Za-z\u00c0-\u024f]/.test(m[1]) && m[1] === m[1].toUpperCase()) continue;
    // A UN sales number ("Sales No. E.96.IV.13", "S.96.IV.13") is one code, not two sentences.
    if (/^[A-Z]\.\d{2}\.[IVXL]+\./.test(text.slice(Math.max(0, m.index - 2)))) continue;
    // "secc. 17.B", "27.F": figures and ONE capital letter that is not the start
    // of a word are a numbered reference (a section, a part), not two sentences.
    // Unless that letter is a Spanish word of one letter starting a sentence
    // ("...en 2025.A partir de", "2025.Y el").
    if (/^\d+$/.test(m[1])) {
      const rest = text.slice(m.index + m[0].length);
      if (!/^[A-Za-z\u00c0-\u024f]/.test(rest) && !(/^[AYOEU]$/.test(m[3]) && /^\s+[a-z\u00e0-\u00ff]/.test(rest))) continue;
    }
    const start = m.index + m[1].length;
    const raw = m[2] + m[3];
    push(start, start + raw.length, raw, m[2] + ' ' + m[3],
      'Sentences run together: "' + m[0] + '"',
      'There is no space after the "' + m[2] + '" that closes the sentence. Document symbols ("A/RES/70/1"), figures ("1.234") and capitalized abbreviations ("EE.UU.") are never reported here.');
  }

  // (b) No space after a comma, a semicolon or a colon followed by a letter.
  //     A digit on either side is a figure or a time and is left alone.
  re = /([A-Za-z\u00c0-\u024f])([,;:])([A-Za-z\u00c0-\u024f])/g;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + 1;
    const raw = m[2] + m[3];
    push(start, start + raw.length, raw, m[2] + ' ' + m[3],
      'Missing space after "' + m[2] + '"',
      'The "' + m[2] + '" in "' + m[0] + '" is followed straight away by a letter. A decimal comma, a thousands separator and a time ("12:30") are never reported: they have a digit on each side.');
  }

  // (c) A space BEFORE a punctuation mark, which Spanish never writes.
  re = /([A-Za-z\u00c0-\u024f0-9\u00bb"')\]]) ([,;:.!?])(?=\s|$)/g;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + 1;
    push(start, start + 2, ' ' + m[2], m[2],
      'Space before "' + m[2] + '"',
      'Spanish writes the punctuation mark against the word it closes: "' + m[1] + m[2] + '", not "' + m[1] + ' ' + m[2] + '".');
  }

  // (d) Two or more spaces in a row between words.
  re = /\S(  +)\S/g;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + 1;
    push(start, start + m[1].length, m[1], ' ',
      'Double space',
      'There are ' + m[1].length + ' spaces in a row between two words; there should be one.');
    re.lastIndex = start + m[1].length;
  }

  out.sort((a, b) => a.start - b.start);
  return out;
}

/** Visible text of a table row, cell by cell. Empty when the row is a spacer. */
function _rowText(row, model) {
  const parts = [];
  for (const cell of row) {
    for (const pid of cell.paraIds) {
      const t = (model.paras[pid].text || '').trim();
      if (t) parts.push(t);
    }
  }
  return parts.join(' | ');
}

/** First paragraph id of a table row, so an issue can navigate to it. */
function _rowFirstPara(row) {
  for (const cell of row) { if (cell.paraIds.length) return cell.paraIds[0]; }
  return null;
}

// ---- Numbering / anchor labels (paragraph numbers, roman numerals) ----

function _romanToInt(s) {
  const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0, prev = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    const v = map[s[i].toUpperCase()] || 0;
    if (v < prev) total -= v; else { total += v; prev = v; }
  }
  return total;
}

/**
 * The leading numbering label of a paragraph, from its automatic number
 * (listPrefix), its literal marker, or a leading "N." / "IV." token in the
 * text. Returns { kind:'arabic'|'roman'|'letter', value, text } or null.
 */
// A label written in the text: "12.", "(12)", "IV.", "a)" followed by a space
// (or the end), or a bare "12" followed by a TAB. A figure that merely opens
// the paragraph ("1000 ha/year", "2024 was...", "1.000 ha/ano") is a quantity,
// not a label: without this, a table header "1000 ha" against "1.000 ha" was
// reported as paragraph number 1000 vs 1.
const _TEXT_LABEL_RE = /^\s*(\(?\d{1,4}[.)](?=\s|$)|\d{1,4}(?=\t)|\(?[IVXLCDM]{1,7}[.)](?=\s|$)|\(?[ivxlcdm]{1,7}[.)](?=\s|$)|\(?[A-Za-z][.)](?=\s|$))/;

function _labelOf(para) {
  let raw = null;
  if (para.listPrefix) raw = para.listPrefix;
  else if (para.listMarker) raw = para.listMarker;
  else {
    const m = (para.text || '').match(_TEXT_LABEL_RE);
    if (m) raw = m[1];
    else {
      // A label the way Chinese, Arabic or Russian write it (source-lang.js).
      const fl = foreignLabel(para.text || '');
      if (fl) return { kind: fl.kind, value: fl.value, text: fl.text };
    }
  }
  if (!raw) return null;
  const core = raw.replace(/[()\[\].,:;\s]/g, '');
  if (!core) return null;
  if (/^\d+$/.test(core)) return { kind: 'arabic', value: parseInt(core, 10), text: core };
  if (/^[IVXLCDM]+$/i.test(core)) return { kind: 'roman', value: _romanToInt(core), text: core.toUpperCase() };
  if (/^[A-Za-z]$/.test(core)) return { kind: 'letter', value: core.toUpperCase().charCodeAt(0) - 64, text: core.toUpperCase() };
  return null;
}

// ---- WHERE an issue sits inside its paragraph ----
//
// The preview paints the exact stretch an issue names (the figure, the word,
// the bracket) and, when a check only knows the paragraph, the whole of it.
// These helpers let as many checks as possible say WHERE, so the red lands on
// the defect and not on the paragraph around it.

/** Span of the literal numbering label at the start of a paragraph, or null
 *  (an automatic list number is not part of the text, so it has no span). */
function _labelSpan(para) {
  if (!para || para.listPrefix) return null;
  const text = para.text || '';
  if (para.listMarker) {
    const at = text.indexOf(para.listMarker);
    return (at >= 0 && at < 12) ? [{ start: at, end: at + para.listMarker.length }] : null;
  }
  const m = text.match(_TEXT_LABEL_RE);
  if (!m) { const fl = foreignLabel(text); return fl ? [{ start: fl.start, end: fl.end }] : null; }
  return [{ start: m[0].length - m[1].length, end: m[0].length }];
}

/** Spans of the openers (and closers) left without a partner, outside the
 *  protected spans. Scanned left to right like a reader pairs them. */
function _unpairedMarks(text, open, close, prot) {
  const openAt = [], strayClose = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== open && ch !== close) continue;
    if (prot && _touches(prot, i, i + 1)) continue;
    if (ch === open) openAt.push(i);
    else if (openAt.length) openAt.pop();
    else strayClose.push(i);
  }
  return { opens: openAt.map(i => ({ start: i, end: i + 1 })),
           closes: strayClose.map(i => ({ start: i, end: i + 1 })) };
}

/** Spans of the English-only words of `text`, outside quoted stretches (the
 *  same words, and the same exclusion, the untranslated check counts). */
function _englishWordSpans(text) {
  const quoted = [];
  for (const re of [/\u00ab[^\u00bb]*\u00bb/g, /\u201c[^\u201d]*\u201d/g, /"[^"]*"/g]) {
    let m;
    while ((m = re.exec(text)) !== null) quoted.push({ start: m.index, end: m.index + m[0].length });
  }
  const out = [];
  const re = new RegExp(_EN_ONLY_RE.source, _EN_ONLY_RE.flags);
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!m[0].length) { re.lastIndex++; continue; }
    const at = m.index + m[0].indexOf(m[1]);
    if (!_touches(quoted, at, at + m[1].length)) out.push({ start: at, end: at + m[1].length });
  }
  return out;
}

// The stages runChecksStaged pauses between, in the order it runs them. The
// panel shows the label of the stage about to run, so a long analysis says
// what it is doing instead of freezing.
export const CHECK_STAGES = [
  'Structure', 'Paragraphs', 'Numbering labels', 'Tables', 'Footnotes',
  'Figures', 'Number format', 'Currency', 'Subsection markers',
  'Number style', 'Sentences', 'Untranslated text', 'Doubled words',
  'Brackets and quotes', 'Dates', 'Spacing', 'Hyperlinks', 'Consistency', 'Lists', 'Symbols'
];

// The SIGNS a translation must carry over as they are (user's request, 2026-11-16, with the symbols Word inserts
// with Insert > Symbol now read: sym-chars.js): comparison and arithmetic signs, arrows, ticks, crosses and
// boxes, and a symbol known only by its code (U+F0xx). Letters (a Greek mu, a beta) and the bullets, degree,
// per cent and currency signs are left to the other checks; so is the minus sign (U+2212), which Spanish often
// writes as a plain hyphen.
const _SIGN_RE = /[\u00b1\u00d7\u00f7\u2190-\u21ff\u2200-\u2211\u2213-\u22ff\u2300-\u23ff\u2610-\u2612\u2639\u263a\u2713-\u2718\u2751\u2756\u2794\u27a2\u25a0\u25a1\u25c6\u25ca\u25cf\u25fb\uf020-\uf0ff]/g;

/** The signs of a text: character -> [{ start, end }]. */
const _SIGN_SAME = { '\u2714': '\u2713', '\u221a': '\u2713', '\u2705': '\u2713', '\u2611': '\u2713',
  '\u2718': '\u2717', '\u2716': '\u2717', '\u274c': '\u2717', '\u2715': '\u2717', '\u2612': '\u2717' };
export function signsOf(text) {
  const out = new Map();
  const t = String(text || '');
  _SIGN_RE.lastIndex = 0;
  let m;
  while ((m = _SIGN_RE.exec(t))) {
    // The forms of a tick (and of a cross) are one sign: an Arabic original ticks a table with
    // "\u221a", the Spanish with "\u2714" (S/2024/914: 98 cards).
    const k = _SIGN_SAME[m[0]] || m[0];
    if (!out.has(k)) out.set(k, []);
    out.get(k).push({ start: m.index, end: m.index + 1 });
  }
  return out;
}

/** The web links of a paragraph: one entry per address, in order, with the
 *  text it covers and where that text sits ({ url, text, start, end }). Only
 *  external links: docx-model.js leaves internal anchors (an index) as null. */
export function paragraphLinks(para) {
  const byUrl = new Map();
  let pos = 0;
  for (const r of (para && para.runs) || []) {
    const t = r.t || '';
    if (r.link && t) {
      const hit = byUrl.get(r.link);
      // `parts`: each stretch of the link on its own (the same address twice in
      // a paragraph gives one entry whose `text` joins both stretches).
      if (hit) {
        const last = hit.parts[hit.parts.length - 1];
        if (last.end === pos) { last.text += t; last.end = pos + t.length; }
        else hit.parts.push({ text: t, start: pos, end: pos + t.length });
        hit.text += t; hit.end = pos + t.length;
      } else byUrl.set(r.link, { url: r.link, text: t, start: pos, end: pos + t.length, parts: [{ text: t, start: pos, end: pos + t.length }] });
    }
    pos += t.length;
  }
  return [...byUrl.values()];
}

/**
 * Where the text of a link of the original sits in a target paragraph, as
 * { start, end }, or null. Quotation marks are not part of the comparison --
 * a cited title is linked with or without its opening mark, and the target may
 * write it straight or curly -- so they are trimmed from the ends of the link
 * text and every quote shape counts as the same character.
 */
export function locateLinkText(text, linkText) {
  const QUOTES = /[\"'\u201c\u201d\u2018\u2019\u00ab\u00bb]/g;
  // Hyphens and spaces written differently in the two files are the same here
  // (user's report, 2026-12-18: "EC-86/DEC.9" with a non-breaking hyphen in one
  // of them was never linked): one character for one, so the offsets hold.
  const same = (x) => x.replace(QUOTES, '"').replace(/[\u2010\u2011\u2012\u2013\u2212]/g, '-').replace(/[\u00a0\u202f\u2007]/g, ' ');
  const core = String(linkText || '').replace(/^[\s\"'\u201c\u201d\u2018\u2019\u00ab\u00bb]+|[\s\"'\u201c\u201d\u2018\u2019\u00ab\u00bb]+$/g, '');
  if (core.length < 3) return null;
  const hay = same(String(text || ''));
  const at = hay.indexOf(same(core));
  return at === -1 ? null : { start: at, end: at + core.length };
}

/**
 * How many times a paragraph links an address (`link` as paragraphLinks gives it): its stretches, those with only
 * blanks or signs between them (no letter, no figure) counted as one, unless they are the same words again.
 */
export function linkTimes(para, link) {
  const parts = (link && link.parts) || [];
  const text = (para && para.text) || '';
  let n = parts.length ? 1 : 0;
  for (let k = 1; k < parts.length; k++) {
    if (parts[k].text.trim() === parts[k - 1].text.trim() || /[\p{L}\p{N}]/u.test(text.slice(parts[k - 1].end, parts[k].start))) n++;
  }
  return Math.max(1, n);
}

const _sameUrl = (a, b) => String(a || '').trim().replace(/[\/.]+$/, '') === String(b || '').trim().replace(/[\/.]+$/, '');

/**
 * THE LINKS OF THE TWO FILES, SIDE BY SIDE, paragraph by aligned paragraph.
 * One answer for the Links counters and for Analyze, so the figures and the
 * findings can never tell two stories.
 *
 * The target links that have no counterpart in the original are of three
 * kinds, and only the last needs a look:
 *  - activated: an address the original writes as plain text (the
 *    Transformations make addresses live; not an omission, not an error);
 *  - replacement: a link to another address where the original's link is
 *    missing (the Spanish page of the same site), one for one;
 *  - unmatched: a link the original has neither as a link nor as text.
 * A user's report (2026-11-16): the counters read 15 / 20 and Analyze said
 * nothing, so the five extra links could not be accounted for.
 *
 * An address the original links SEVERAL TIMES in a paragraph and the translation links fewer times is `fewer`
 * (audit, 2026-12-23: the links summary counted it as missing and Analyze said nothing). A link cut by a space or
 * a sign with no link is one link.
 *
 * @returns {{ missing: Array<{srcParaId,tgtParaId,link}>,
 *             fewer: Array<{srcParaId,tgtParaId,link,want,have}>,
 *             extra: Array<{tgtParaId, srcParaIds, link, kind}> }}
 */
export function linkBalance(src, tgt, alignment) {
  const missing = [], extra = [], fewer = [];
  if (!src || !tgt || !alignment || !alignment.srcToTgt) return { missing, extra, fewer };
  const srcOf = new Map();                 // target paragraph -> its source paragraphs
  for (const [sid, tid] of alignment.srcToTgt) {
    if (tid === null || tid === undefined) continue;
    if (!srcOf.has(tid)) srcOf.set(tid, []);
    srcOf.get(tid).push(sid);
  }
  for (const tp of tgt.paras) {
    const sids = srcOf.get(tp.id) || [];
    const sps = sids.map(id => src.paras[id]).filter(Boolean);
    const tl = paragraphLinks(tp);
    const tText = tp.text || '';
    const sl = [];
    for (const sp of sps) for (const l of paragraphLinks(sp)) sl.push({ sp, l });
    // Missing: a link of the original the target has neither linked nor written.
    const lost = [];
    for (const { sp, l } of sl) {
      const twin = tl.find(t => _sameUrl(t.url, l.url));
      if (twin) {
        const want = linkTimes(sp, l), have = linkTimes(tp, twin);
        // Several paragraphs of the original in one of the translation: their links add up, so none is judged alone.
        if (want > have && sps.length === 1) fewer.push({ srcParaId: sp.id, tgtParaId: tp.id, link: l, want, have });
        continue;
      }
      const bare = String(l.url).trim().replace(/[\/.]+$/, '');
      if (bare && tText.indexOf(bare) !== -1) continue;
      lost.push({ srcParaId: sp.id, tgtParaId: tp.id, link: l });
    }
    let replace = lost.length;
    const sTexts = sps.map(sp => sp.text || '').join('\n');
    for (const t of tl) {
      if (sl.some(x => _sameUrl(x.l.url, t.url))) continue;
      const bare = String(t.url).trim().replace(/^mailto:/i, '').replace(/^https?:\/\//i, '').replace(/[\/.]+$/, '');
      let kind;
      if (bare && sTexts.indexOf(bare) !== -1) kind = 'activated';
      else if (replace > 0) { replace--; kind = 'replacement'; }
      else kind = 'unmatched';
      extra.push({ tgtParaId: tp.id, srcParaIds: sids, link: t, kind });
    }
    // The replacements pay for as many lost links as they are.
    const paid = lost.length - replace;
    for (let k = paid; k < lost.length; k++) missing.push(lost[k]);
  }
  return { missing, extra, fewer };
}

/**
 * Run the selected checks, PAUSING between stages.
 *
 * Written as a generator so the caller can hand the browser back the thread
 * between one stage and the next: a long document used to freeze the window
 * for the whole analysis, with no way to tell a slow run from a hung one. All
 * the shared state stays in this one closure -- the footnote and table sets
 * below suppress duplicate reports ACROSS stages, so the stages cannot be run
 * as separate calls without changing what is reported.
 *
 * Yields { label, done, total } before each stage; returns the issues.
 *
 * @param {Object} src   source model
 * @param {Object} tgt   target model
 * @param {Object} alignment  result of alignModels()
 * @param {Object} opts  { paragraphs, tables, footnotes, numbers, numformat,
 *                         sentences, ... } booleans
 */
/**
 * Curly quotation marks that are the SECONDS or INCHES sign written with them
 * ("32\u00b006\u201918\u201dN") turned into that sign, U+2033 (same length, so
 * the offsets hold). A closing mark after a figure closes a quotation when one
 * is open before it ("su informe \u201cMacro Trends Report 2025\u20132045\u201d"
 * closes its title: it was read as seconds, user's report 2026-12-30), unless
 * a compass point follows it ("18\u201dN"); an opening mark is the sign only when
 * it touches the figure ("2025 \u201cTitle\u201d" opens a quotation).
 */
function _secondsSigns(text) {
  const s = String(text || '');
  if (s.indexOf('\u201c') === -1 && s.indexOf('\u201d') === -1) return s;
  let out = '', open = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (c !== '\u201c' && c !== '\u201d') { out += c; continue; }
    const glued = i > 0 && /\d/.test(s.charAt(i - 1));
    const spaced = !glued && i > 1 && /[ \u00a0]/.test(s.charAt(i - 1)) && /\d/.test(s.charAt(i - 2));
    if (c === '\u201d') {
      const compass = glued && /^[NSEWO](?![A-Za-z\u00c0-\u024f])/.test(s.slice(i + 1, i + 3));
      if (open > 0 && !compass) { open--; out += c; continue; }
      out += (glued || spaced) ? '\u2033' : c;
    } else if (glued) {
      out += '\u2033';
    } else {
      open++;
      out += c;
    }
  }
  return out;
}

export function* runChecksStaged(src, tgt, alignment, opts) {
  const issues = [];
  // The language of the original ('en' unless the app says otherwise).
  const srcLang = (opts && opts.srcLang) || 'en';
  const srcSrx = langInfo(srcLang).srx;
  const srcName = langInfo(srcLang).name;
  let idCounter = 0;
  // THE SAME PLACE IN THE OTHER TEXT. Many checks can only point at one side
  // (a figure of the source that the target lacks, a badly written figure of
  // the target). When both paragraphs split into the same number of
  // sentences, the sentence holding the defect on one side is paired with the
  // sentence in the same position on the other, and that sentence is marked
  // there -- softly, because it is where the defect is, not the defect itself.
  // Otherwise the other side keeps whatever the check said (often nothing).
  const _sentCache = new Map();
  const _sentencesFor = (model, lang, pid) => {
    const key = lang + ':' + pid;
    if (!_sentCache.has(key)) {
      const para = model && model.paras ? model.paras[pid] : null;
      let spans = [];
      try { spans = para ? sentenceSpans(para.text || '', lang) : []; } catch (_) { spans = []; }
      _sentCache.set(key, spans);
    }
    return _sentCache.get(key);
  };
  const _counterpart = (spans, fromSents, toSents) => {
    if (!Array.isArray(spans) || !spans.length) return null;
    if (!fromSents.length || fromSents.length !== toSents.length) return null;
    const idx = new Set();
    for (const sp of spans) {
      for (let i = 0; i < fromSents.length; i++) {
        const fs = fromSents[i];
        if (sp.start < fs.end && Math.max(sp.end, sp.start + 1) > fs.start) idx.add(i);
      }
    }
    if (!idx.size) return null;
    return [...idx].sort((a, b) => a - b)
      .map(i => ({ start: toSents[i].start, end: toSents[i].end, soft: true }));
  };
  const _locateOtherSide = (issue) => {
    const sId = issue.srcParaId, tId = issue.tgtParaId;
    if (sId === null || sId === undefined || tId === null || tId === undefined) return;
    const hasS = Array.isArray(issue.srcSpans) && issue.srcSpans.length;
    const hasT = Array.isArray(issue.tgtSpans) && issue.tgtSpans.length;
    if (hasS === hasT) return;
    const sSents = _sentencesFor(src, srcSrx, sId), tSents = _sentencesFor(tgt, 'ES', tId);
    if (hasS && !(issue.tgtCalls && issue.tgtCalls.length)) {
      const t = _counterpart(issue.srcSpans, sSents, tSents);
      if (t) issue.tgtSpans = t;
    } else if (hasT && !(issue.srcCalls && issue.srcCalls.length)) {
      const sp = _counterpart(issue.tgtSpans, tSents, sSents);
      if (sp) issue.srcSpans = sp;
    }
  };
  const add = (issue) => {
    issue.id = idCounter++;
    try { _locateOtherSide(issue); } catch (_) { /* a guess, never a failure */ }
    issues.push(issue);
  };
  let _stage = 0;
  const _next = () => ({ label: CHECK_STAGES[_stage], done: _stage++, total: CHECK_STAGES.length });

  yield _next();

  // Footnotes wholly missing -- or wholly ADDED -- are reported by the
  // footnotes check; avoid reporting each of their paragraphs again in the
  // paragraphs check.
  const missingNoteFnIds = new Set();
  const extraNoteFnIds = new Set();
  for (const pair of alignment.footnotePairs) {
    if (pair.srcFn && !pair.tgtFn) missingNoteFnIds.add(pair.srcFn.id);
    if (pair.tgtFn && !pair.srcFn) extraNoteFnIds.add(pair.tgtFn.id);
  }

  // Likewise for a table ROW with no counterpart: the tables check reports it
  // ONCE, on the row, instead of once per cell paragraph. Both directions, so
  // an added row is not reported twice either.
  const unmatchedRowSrcParas = new Set();
  const unmatchedRowTgtParas = new Set();
  for (const pair of alignment.tablePairs || []) {
    if (!pair.srcTable || !pair.tgtTable) continue;
    for (const rp of pair.rowPairs || []) {
      if (rp.srcRow !== null && rp.tgtRow === null) {
        for (const cell of pair.srcTable.rows[rp.srcRow]) {
          for (const pid of cell.paraIds) unmatchedRowSrcParas.add(pid);
        }
      } else if (rp.tgtRow !== null && rp.srcRow === null) {
        for (const cell of pair.tgtTable.rows[rp.tgtRow]) {
          for (const pid of cell.paraIds) unmatchedRowTgtParas.add(pid);
        }
      }
    }
  }

  yield _next();
  // ---- 1. Missing paragraphs ----
  if (opts.paragraphs) {
    for (const para of src.paras) {
      if (!alignment.srcToTgt.has(para.id)) continue;
      const tgtId = alignment.srcToTgt.get(para.id);
      if (tgtId !== null) continue;
      const text = para.text.trim();
      if (!text) continue; // empty paragraphs are formatting, not content
      if (opts.footnotes && para.loc.fnId !== null && missingNoteFnIds.has(para.loc.fnId)) continue;
      if (opts.tables && unmatchedRowSrcParas.has(para.id)) continue;

      const where = para.loc.area === 'footnote' ? 'footnote'
        : para.loc.area === 'endnote' ? 'endnote'
        : (para.loc.area === 'header' || para.loc.area === 'footer') ? para.loc.area
        : (para.loc.tb !== undefined && para.loc.tb !== null) ? 'text box'
        : para.loc.table !== null ? ('table ' + (para.loc.table + 1) + ', row ' + (para.loc.row + 1) + ', cell ' + (para.loc.col + 1))
        : 'document body';

      add({
        check: 'paragraphs',
        severity: text.length > 40 ? 'error' : 'warn',
        title: 'Paragraph with no target counterpart',
        message: 'This source paragraph (' + where + ') has no recognizable counterpart in the target. It may be an omission introduced by the eLUNa export.',
        srcParaId: para.id,
        tgtParaId: null,
        srcSpans: null,
        excerpt: _excerpt(text, 140)
      });
    }

    // THE OTHER DIRECTION: a paragraph that is in the TARGET and in no part of
    // the source. An omission is the loud failure, but an ADDITION is a real
    // one too -- a paragraph translated twice, a stray line pasted in, a note
    // that was never meant to be delivered -- and nothing else in Final Check
    // would say a word about it. It is a warning rather than an error because
    // an addition is sometimes deliberate (a translator's note), which an
    // omission never is.
    for (const para of tgt.paras) {
      const srcId = alignment.tgtToSrc.has(para.id) ? alignment.tgtToSrc.get(para.id) : undefined;
      if (srcId !== null) continue;             // paired, or not aligned at all
      const text = para.text.trim();
      if (!text) continue; // empty paragraphs are formatting, not content
      if (opts.footnotes && para.loc.fnId !== null && extraNoteFnIds.has(para.loc.fnId)) continue;
      if (opts.tables && unmatchedRowTgtParas.has(para.id)) continue;

      const where = para.loc.area === 'footnote' ? 'footnote'
        : para.loc.area === 'endnote' ? 'endnote'
        : (para.loc.area === 'header' || para.loc.area === 'footer') ? para.loc.area
        : (para.loc.tb !== undefined && para.loc.tb !== null) ? 'text box'
        : para.loc.table !== null ? ('table ' + (para.loc.table + 1) + ', row ' + (para.loc.row + 1) + ', cell ' + (para.loc.col + 1))
        : 'document body';

      add({
        check: 'paragraphs',
        severity: 'warn',
        title: 'Paragraph with no source counterpart',
        message: 'This target paragraph (' + where + ') has no recognizable counterpart in the source: it may be text added in translation, a paragraph translated twice, or something pasted in by mistake. Use Ignore if it is deliberate (a translator\'s note).',
        srcParaId: null,
        tgtParaId: para.id,
        srcSpans: null,
        excerpt: _excerpt(text, 140)
      });
    }

    // Source non-empty paragraph aligned to an EMPTY target paragraph.
    for (const para of src.paras) {
      const tgtId = alignment.srcToTgt.get(para.id);
      if (tgtId === null || tgtId === undefined) continue;
      const tp = tgt.paras[tgtId];
      if (para.text.trim() && !tp.text.trim()) {
        add({
          check: 'paragraphs',
          severity: 'error',
          title: 'Empty paragraph in the target',
          message: 'The aligned target paragraph is empty although the source has content.',
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(para.text, 140)
        });
      }
    }
  }

  yield _next();
  // ---- 1b. Numbering & anchors (paragraph numbers, roman numerals) ----
  // Compares the leading numbering label of aligned paragraphs. A mismatch is a
  // structural asymmetry: an added/omitted item shifts the numbering, or a
  // heading is mislabelled. Roman numerals and arabic paragraph numbers are the
  // anchors the user relies on.
  if (opts.anchors) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp) continue;
      const sl = _labelOf(sp), tl = _labelOf(tp);
      if (!sl || !tl) continue;
      if (sl.kind !== tl.kind) continue; // different label kinds: skip (noisy)
      if (sl.value === tl.value) continue;
      const what = sl.kind === 'roman' ? 'Roman numeral' : (sl.kind === 'letter' ? 'Letter label' : 'Paragraph number');
      add({
        check: 'anchors',
        severity: 'error',
        title: what + ' mismatch: "' + sl.text + '" vs "' + tl.text + '"',
        message: 'The source item is numbered "' + sl.text + '" but the aligned target item is numbered "' + tl.text + '". A numbering anchor that does not match usually means an item was added or omitted (shifting the numbering) or a heading was mislabelled. Use Ignore if this is an intentional meta-comment for the layout team.',
        srcParaId: srcId,
        tgtParaId: tgtId,
        srcSpans: _labelSpan(sp),
        tgtSpans: _labelSpan(tp),
        excerpt: _excerpt(sp.text, 120)
      });
    }
  }

  yield _next();
  // ---- 2. Tables ----
  if (opts.tables) {
    if (src.tables.length !== tgt.tables.length) {
      add({
        check: 'tables',
        severity: 'error',
        title: 'Different number of tables',
        message: 'The source has ' + src.tables.length + ' table(s) and the target ' + tgt.tables.length + '. Whole tables are missing or extra.',
        srcParaId: null,
        tgtParaId: null,
        srcSpans: null,
        excerpt: ''
      });
    }
    for (const pair of alignment.tablePairs) {
      const st = pair.srcTable, tt = pair.tgtTable;
      if (!st || !tt) continue;
      // Rows are ALIGNED (see align.js), not compared by index: a row missing
      // on one side is reported where it actually is, once, and the rows after
      // it are still compared against their real counterparts. A blanket
      // "different number of rows" is deliberately NOT reported -- the row
      // reports below say which row, and a table whose only difference is a
      // spacer row must stay silent.
      for (const rp of pair.rowPairs || []) {
        if (rp.srcRow !== null && rp.tgtRow !== null) {
          const sRow = st.rows[rp.srcRow], tRow = tt.rows[rp.tgtRow];
          if (sRow.length === tRow.length) continue;
          add({
            check: 'tables',
            severity: 'error',
            title: 'Table ' + (st.idx + 1) + ', row ' + (rp.srcRow + 1) + ': different cells',
            message: 'Row ' + (rp.srcRow + 1) + ' of table ' + (st.idx + 1) + ' has ' + sRow.length +
              ' cells in the source and its target counterpart (row ' + (rp.tgtRow + 1) + ') has ' + tRow.length + '.',
            srcParaId: _rowFirstPara(sRow),
            tgtParaId: _rowFirstPara(tRow),
            srcSpans: null,
            excerpt: _excerpt(_rowText(sRow, src), 140)
          });
          continue;
        }
        // A row present on ONE side only. An entirely empty row is spacing, not
        // an omission, so it is ignored in silence.
        const fromSrc = rp.srcRow !== null;
        const row = fromSrc ? st.rows[rp.srcRow] : tt.rows[rp.tgtRow];
        const text = _rowText(row, fromSrc ? src : tgt);
        if (!text) continue;
        const rowNo = (fromSrc ? rp.srcRow : rp.tgtRow) + 1;
        add({
          check: 'tables',
          severity: fromSrc ? 'error' : 'warn',
          title: 'Table ' + (st.idx + 1) + ', row ' + rowNo + ': no counterpart in the ' +
            (fromSrc ? 'target' : 'source'),
          message: fromSrc
            ? ('Row ' + rowNo + ' of table ' + (st.idx + 1) + ' has no recognizable counterpart in the target. The whole row may be an omission.')
            : ('Row ' + rowNo + ' of table ' + (st.idx + 1) + ' in the target has no counterpart in the source. It may be a row added in translation.'),
          srcParaId: fromSrc ? _rowFirstPara(row) : null,
          tgtParaId: fromSrc ? null : _rowFirstPara(row),
          srcSpans: null,
          excerpt: _excerpt(text, 140)
        });
      }
    }
  }

  yield _next();
  // ---- 3. Footnotes ----
  if (opts.footnotes) {
    if (src.stats.footnoteCount !== tgt.stats.footnoteCount) {
      add({
        check: 'footnotes',
        severity: 'error',
        title: 'Different number of footnotes',
        message: 'The source has ' + src.stats.footnoteCount + ' footnote(s) and the target ' + tgt.stats.footnoteCount + '.',
        srcParaId: null,
        tgtParaId: null,
        srcSpans: null,
        excerpt: ''
      });
    }
    for (const pair of alignment.footnotePairs) {
      if (pair.srcFn && !pair.tgtFn) {
        add({
          check: 'footnotes',
          severity: 'error',
          title: 'Footnote ' + _noteName(pair.srcFn) + ' has no counterpart',
          message: 'Source footnote ' + _noteName(pair.srcFn) + ' has no recognizable counterpart in the target.',
          srcParaId: pair.srcFn.paraIds[0] !== undefined ? pair.srcFn.paraIds[0] : null,
          tgtParaId: null,
          srcSpans: null,
          excerpt: _excerpt(pair.srcFn.text, 140)
        });
      }
      // And the other way round: a note that only the TARGET has. The count
      // mismatch above says the totals differ; this says WHICH note it is.
      if (pair.tgtFn && !pair.srcFn) {
        add({
          check: 'footnotes',
          severity: 'warn',
          title: 'Footnote ' + _noteName(pair.tgtFn) + ' has no counterpart in the source',
          message: 'Target footnote ' + _noteName(pair.tgtFn) + ' has no recognizable counterpart in the source. It may be a note added in translation.',
          srcParaId: null,
          tgtParaId: pair.tgtFn.paraIds[0] !== undefined ? pair.tgtFn.paraIds[0] : null,
          srcSpans: null,
          excerpt: _excerpt(pair.tgtFn.text, 140)
        });
      }
    }
    if (src.stats.fnRefCount !== tgt.stats.fnRefCount) {
      add({
        check: 'footnotes',
        severity: 'warn',
        title: 'Different number of footnote indicators',
        // The signature keeps the wording this finding had before "note call"
        // became "footnote indicator", so one ignored in a saved review stays
        // ignored.
        sigKey: 'Different number of note calls',
        message: 'The source text has ' + src.stats.fnRefCount + ' note call(s) and the target ' + tgt.stats.fnRefCount + '. An indicator (superscript) may have been lost even though the note itself exists.',
        srcParaId: null,
        tgtParaId: null,
        srcSpans: null,
        excerpt: ''
      });
    }

    // ---- WHERE the calls sit, SENTENCE BY SENTENCE ----
    // The counts above are the document's; they stay silent about the case
    // that actually happens: every call present, but several of them left
    // piled at the end of a sentence because the clause they belonged to
    // moved in translation. That is what this compares.
    for (const para of src.paras) {
      const tgtId = alignment.srcToTgt.get(para.id);
      if (tgtId === null || tgtId === undefined) continue;
      const tp = tgt.paras[tgtId];
      if (!tp) continue;
      let res;
      try { res = compareNoteCalls(src, para, tgt, tp); }
      catch (_) { continue; }
      for (const f of (res.findings || [])) {
        const where = res.byParagraph
          ? 'The sentences of this paragraph could not be paired one to one (the translation merged or split one), so the whole paragraph is compared. '
          : 'Sentence ' + f.sentence + ' of ' + f.total + '. ';
        const common = {
          check: 'footnotes',
          srcParaId: para.id,
          tgtParaId: tp.id,
          srcSpans: f.sSpan ? [{ start: f.sSpan.start, end: f.sSpan.end }] : null,
          tgtSpans: f.tSpan ? [{ start: f.tSpan.start, end: f.tSpan.end }] : null,
          // The sentence, softly, when the finding names the calls themselves
          // (below): the red goes on the superscripts, the tint on the sentence.
          ...(f.calls ? {
            srcSpans: f.sSpan ? [{ start: f.sSpan.start, end: f.sSpan.end, soft: true }] : null,
            tgtSpans: f.tSpan ? [{ start: f.tSpan.start, end: f.tSpan.end, soft: true }] : null,
            tgtCalls: f.calls
          } : {}),
          // Where each misplaced call probably belongs (before the comma that
          // matches the one it follows in the source), for the reviewer to
          // accept one by one. Null when nothing could be suggested safely.
          callSuggest: f.suggest || null,
          // Which calls of the target paragraph the finding is about, so the
          // transformations list can tell when it touches them.
          tgtCallIdx: Array.isArray(f.pidxs) ? f.pidxs : null,
          excerpt: _excerpt((tp.text || '').slice(f.tSpan ? f.tSpan.start : 0,
            f.tSpan ? f.tSpan.end : 0), 140)
        };
        if (f.kind === 'count') {
          add({ ...common, severity: 'error',
            title: 'Footnote indicators: ' + f.sN + ' in the source, ' + f.tN + ' in the target',
            sigKey: 'Note calls: ' + f.sN + ' in the source, ' + f.tN + ' in the target',
            message: where + 'The source has ' + f.sN + ' note call(s) here and the target ' +
              f.tN + '. Either an indicator did not travel with the sentence it belongs to, or it ' +
              'was left in another sentence of the paragraph.' });
        } else if (f.kind === 'pile') {
          // A pile CLOSING the sentence is what is left when the calls were
          // only carried across the full stop -- the "Note calls vs
          // punctuation" transformation does exactly that and no more -- while
          // the original hangs each one off its own words. Said in so many
          // words, and with what to do when the sentence gives no clue.
          const endMsg = f.atEnd
            ? (' They sit together at the END of the sentence, next to its final punctuation, ' +
               'while the source spreads them over the sentence: moving them across the full stop ' +
               '(the "Footnote indicators vs punctuation" transformation) does not place them. ' +
               (f.suggest && f.suggest.length
                 ? 'The places that could be worked out are suggested below.'
                 : 'Nothing in the sentence says where each one goes (no matching comma, quotation ' +
                   'mark or figure), so place them by hand: while you drag one, its place in the ' +
                   'original lights up.'))
            : '';
          add({ ...common, severity: 'error',
            // The signature keeps the wording the title had before (it is
            // what a saved review remembers an ignored finding by), so
            // renaming "note calls" did not bring any of them back.
            title: f.size + ' footnote indicators piled together (' + f.nums + ')',
            sigKey: f.size + ' note calls piled together (' + f.nums + ')',
            message: where + 'The target carries indicators ' + f.nums + ' one after another, and the ' +
              'source does not put them together (piles there: ' + f.sPiles + '). This is what a ' +
              'sentence looks like when the indicators have not been put back yet: each one belongs ' +
              'next to the words it refers to.' + endMsg });
        } else if (f.kind === 'tail') {
          // A WARNING, not an error, and the wording says why. The call being
          // at the end is not wrong in itself -- it is wrong HERE, because the
          // original hangs the same call off a word in the middle. Reported
          // whichever side of the full stop the call is on: moving the
          // punctuation across it changes nothing about where the note sits.
          const many = f.size > 1;
          add({ ...common, severity: 'warn',
            title: many
              ? ('Footnote indicators ' + f.nums + ' left at the end of the sentence')
              : ('Footnote indicator ' + f.nums + ' left at the end of the sentence'),
            sigKey: many
              ? ('Note calls ' + f.nums + ' left at the end of the sentence')
              : ('Note call ' + f.nums + ' left at the end of the sentence'),
            message: where + (many
              ? ('Indicators ' + f.nums + ' sit at the end of this sentence in the target')
              : ('Indicator ' + f.nums + ' sits at the end of this sentence in the target')) +
              ', with no words after ' + (many ? 'them' : 'it') + ', while the source hangs the ' +
              'same note off a word in the MIDDLE of its sentence. That usually means ' +
              (many ? 'they have' : 'it has') + ' not been put next to the words ' +
              (many ? 'they refer' : 'it refers') + ' to yet: the clause moved in translation and ' +
              'the indicator stayed where the sentence used to end. Drag ' + (many ? 'them' : 'it') +
              ' to the right place, or leave ' + (many ? 'them' : 'it') + ' if the note really ' +
              'belongs to the whole sentence.',
            srcCalls: f.srcCall ? [f.srcCall] : null });
        }
      }
    }
  }

  yield _next();
  // ---- 4. Numbers (respecting EN->ES transformation rules) ----
  if (opts.numbers) {
    // Precompute target facts per paragraph (and a whole-document key set for
    // the softer "appears elsewhere" downgrade).
    const tgtFactsByPara = new Map();
    const tgtAllKeys = new Set();
    const tgtAllValues = [];
    for (const tp of tgt.paras) {
      // Digits PLUS numbers the ES target spelled out ("cincuenta y nueve"),
      // so a spelled target still counts as coverage for a source figure.
      const facts = extractNumbers(tp.text, 'es').concat(spelledNumberFacts(tp.text, 'es'), _centuryFacts(tp.text));
      tgtFactsByPara.set(tp.id, facts);
      for (const f of facts) { tgtAllKeys.add(f.key); tgtAllValues.push(f.value); }
    }

    for (const para of src.paras) {
      const tgtId = alignment.srcToTgt.get(para.id);
      if (tgtId === null || tgtId === undefined) continue; // gap already reported
      const tp = tgt.paras[tgtId];
      // Neighborhood: aligned paragraph plus its immediate neighbors, to
      // tolerate sentence reshuffling across paragraph boundaries.
      let neighborhood = (tgtFactsByPara.get(tp.id) || []).slice();
      for (const nid of [tgtId - 1, tgtId + 1]) {
        if (nid >= 0 && nid < tgt.paras.length) {
          neighborhood = neighborhood.concat(tgtFactsByPara.get(nid) || []);
        }
      }
      const tgtText = [tgt.paras[tgtId - 1], tp, tgt.paras[tgtId + 1]]
        .filter(Boolean).map(p => p.text).join('\n');

      // 4a. Times.
      for (const tf of (srcLang === 'en' ? _timeFacts(para.text) : [])) {
        if (!_timeCovered(tf, tgtText)) {
          add({
            check: 'numbers',
            severity: 'error',
            title: 'Missing time: "' + tf.raw + '"',
            sigKey: 'time@' + tf.start,
            message: 'The time "' + tf.raw + '" from the source does not appear in the target, neither in Spanish 24-hour format ("' + tf.es24 + ' horas") nor in its original form.',
            srcParaId: para.id,
            tgtParaId: tgtId,
            srcSpans: [{ start: tf.start, end: tf.end }],
            excerpt: _excerpt(para.text, 140)
          });
        }
      }

      // 4b. Plain numbers and magnitudes. Source digits PLUS numbers the EN
      // source spelled out ("the fifty-ninth session"). A spelled source fact
      // whose value already appears as a digit in the same paragraph is
      // dropped, to avoid reporting the same miss twice.
      const markerLen = _leadingMarkerLen(para.text);
      const digitFacts = _sourceNumbers(para.text, srcLang);
      const spelledSrc = (srcLang === 'en' ? spelledNumberFacts(para.text, 'en') : [])
        .filter(sw => !digitFacts.some(df => df.value === sw.value));
      const srcFacts = digitFacts.concat(spelledSrc);
      const reported = [];
      for (const sf of srcFacts) {
        if (sf.start < markerLen) continue;   // list number, not content
        if (_isSkippableNumber(sf)) continue; // 0..10 often written out in ES
        if (_numberCovered(sf, neighborhood)) continue;
        // A long number glued into an address on the other side ("status/1812827604816151007").
        if (/^\d{7,}$/.test(String(sf.raw || '')) && tgtText.indexOf(sf.raw) !== -1) continue;

        // Softer verdict when the number exists somewhere else in the target
        // (the sentence may have moved further than one paragraph).
        const elsewhere = tgtAllKeys.has(sf.key) ||
          tgtAllValues.some(v => v === sf.value || (sf.value !== 0 && Math.abs(v - sf.value) / Math.abs(sf.value) < 1e-9));

        let label = sf.raw;
        if (sf.magnitude === 1e9) label += ' billion';
        else if (sf.magnitude === 1e6) label += ' million';
        else if (sf.magnitude === 1e12) label += ' trillion';

        // A spelled-out source number is a heuristic reading, so it never
        // raises a confident red "error": at most a "warn" to review.
        let message;
        if (sf.spelled) {
          message = 'The source writes the number "' + label + '" (= ' + sf.value + ') in words, and no equivalent figure -- in digits or spelled out -- appears in the aligned target paragraph. Confirm it was translated. Spelled-out numbers are read heuristically, hence a warning rather than an error.';
        } else if (elsewhere) {
          message = 'The figure "' + label + '" does not appear in the aligned target paragraph (though it does appear elsewhere in the document). Check the paragraph.';
        } else {
          message = 'The figure "' + label + '" from the source does not appear in the target in any equivalent form (Spanish conversions of thousands, decimals and magnitudes are accepted: billion = mil millones, trillion = billon).';
        }

        reported.push({ start: sf.start, end: sf.end });
        add({
          check: 'numbers',
          severity: (sf.spelled || elsewhere) ? 'warn' : 'error',
          title: 'Missing figure: "' + label + '"',
          sigKey: 'fig@' + sf.start,
          message: message,
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: [{ start: sf.start, end: sf.end }],
          excerpt: _excerpt(para.text, 140)
        });
      }

      // What CHANGED inside the paragraph: a reference, a month, a figure, a small number (changed.js).
      const near = (m, id) => [m.paras[id - 1], m.paras[id + 1]].filter(Boolean).map(p => p.text || '').join('\n');
      const sNear = _enNumeralsOf(near(src, para.id), srcLang), tNear = near(tgt, tp.id);
      let parts = [];
      try {
        parts = changedParts({ sText: para.text || '', tText: tp.text || '', sNum: _enNumeralsOf(para.text || '', srcLang), sAround: sNear, tAround: tNear, srcLang,
          sFacts: srcFacts, tFacts: (tgtFactsByPara.get(tp.id) || []).filter(f => !f.century || srcFacts.some(x => x.value === f.value)),
          sNearFacts: extractNumbers(sNear, 'en'), tNearFacts: (tgtFactsByPara.get(tp.id - 1) || []).concat(tgtFactsByPara.get(tp.id + 1) || []),
          sGuards: _protectedSpans(para.text || ''), tGuards: _protectedSpans(tp.text || ''), sSkip: markerLen, tSkip: _leadingMarkerLen(tp.text) });
      } catch (_) { parts = []; }
      for (const c of parts) {
        if (reported.some(r => c.s.start < r.end && c.s.end > r.start)) continue;   // "Missing figure" said it
        const what = { ref: 'Reference', month: 'Month', weekday: 'Day of the week', figure: 'Figure', small: 'Small number' }[c.kind];
        add({
          check: 'numbers',
          severity: c.scale ? 'error' : 'warn',
          title: c.scale ? 'Same digits, another value: "' + c.s.raw + '" -> "' + c.t.raw + '"' : what + ' changed? "' + c.s.raw + '" -> "' + c.t.raw + '"',
          sigKey: 'chg-' + c.kind + '@' + c.s.start,
          message: c.scale ? 'The source says ' + _plainFigure(c.scale[0]) + ' and the target ' + _plainFigure(c.scale[1]) + ': a decimal sign was read as a thousands separator, or the other way round.'
            : 'This paragraph says "' + c.s.raw + '" in the source and not in the target, which says "' + c.t.raw + '" where the source does not. Check it.' + (c.note ? ' ' + c.note : ''),
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: [{ start: c.s.start, end: c.s.end }],
          tgtSpans: [{ start: c.t.start, end: c.t.end }],
          excerpt: _excerpt(para.text, 140)
        });
      }
    }
  }

  yield _next();
  // ---- 4c. Spanish number/time FORMAT (separators, 24h clock, ordinals, %) ----
  // Reuses the QA Checker engine (core/number-format-es.js): for each aligned
  // paragraph pair, checkFormatting flags a Spanish number written with the
  // wrong format: thousands separator, decimal comma, an unconverted a.m./p.m.
  // time, an ordinal with a period before the raised letters ("23.er" -> "23er")
  // or a percentage glued to the sign / left as "per cent" ("4%" -> "4 %"). It
  // fires only on text actually present in the target, so this is a format
  // issue, NOT an omission -- reported as 'warn'. Reference numbers
  // (article/page/resolution...) are excluded by the shared engine.
  if (opts.numformat) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp) continue;
      const sText = _enNumeralsOf(sp.text || '', srcLang), tText = tp.text || '';
      // Need the target; a digit on EITHER side is enough (separator/time rules
      // key off the source, but the ordinal/percentage rules are target-side and
      // fire even when the source spelled the number out).
      if (!tText) continue;
      // A composed reference can be all Roman ("figure IV.VI"), so the digit
      // gate would drop it before the shape rule ever ran.
      if (!/\d/.test(sText) && !/\d/.test(tText) &&
          !(hasComposedRef(sText) && hasComposedRef(tText))) continue;
      let res = null;
      // A heading's "14.2" is a section number, not a decimal: the model knows
      // which paragraphs are headings, so the decimal rule is told to skip them.
      const heading = !!(sp.isHeading || tp.isHeading);
      try { res = checkFormatting(sText, tText, { isLabelContext: heading }); } catch (_) { res = null; }
      if (!res || !res.message) continue; // no problem (or only verified spans)

      const tgtSpans = Array.isArray(res.highlights) && res.highlights.length ? res.highlights : null;
      const srcSpans = Array.isArray(res.sourceHighlights) && res.sourceHighlights.length ? res.sourceHighlights : null;
      const badText = tgtSpans ? tText.slice(tgtSpans[0].start, tgtSpans[0].end).trim() : '';

      // A run of digits the ORIGINAL also writes without separators is a code, not a quantity (an
      // IMO number "9889930", a model "Rafnar 1100", a serial number): an English quantity would be grouped
      // ("2,706"). And a time the translation follows with "horas" ("entre las 17.15 y las 18.00 horas").
      if (tgtSpans && tgtSpans.length === 1) {
        const bounded = (t) => new RegExp('(?<![\\d.,])' + badText.replace(/[.]/g, '\\.') + '(?![\\d]|[.,]\\d)').test(t);
        if (/^\d{4,}$/.test(badText) && bounded(sText)) continue;
        // Grouped by spaces exactly as the original writes it ("1 918 992" in a table of a French original, read
        // as "1,918,992" for the engine): the same figure, the same layout.
        if (/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+$/.test(badText) &&
            new RegExp('(?<![\\d.,])' + badText.replace(/[ \u00a0\u202f]/g, '[ \\u00a0\\u202f]') + '(?![\\d]|[.,]\\d)').test(sp.text || '')) continue;
        if (/^(?:[01]?\d|2[0-3])[.:][0-5]\d$/.test(badText) && bounded(sText) &&
            /^[^;]{0,40}\bhoras?\b/i.test(tText.slice(tgtSpans[0].end))) continue;
        // "$3.180 billion" is "3.180 millones de d\u00f3lares": the decimal point of the billions is the
        // thousands point of the millions, the same figure.
        // A target or a goal ("Objetivo de Desarrollo Sostenible 16.8", "meta 3.4"), a reference, not a decimal.
        if (/^\d{1,2}\.\d{1,2}[a-z]?$/.test(badText) && bounded(sText) &&
            /\b(?:objetivos?|metas?|goals?|targets?)\b[^.;\d]{0,32}$/i.test(tText.slice(Math.max(0, tgtSpans[0].start - 48), tgtSpans[0].start))) continue;
        // Seconds of a coordinate ("32\u00b018'40.43\"N").
        if (/^\d+\.\d+$/.test(badText) && /^[ \u00a0]?["\u201c\u201d\u2033]/.test(tText.slice(tgtSpans[0].end)) && bounded(sText)) continue;
        if (/^\d{1,3}\.\d{3}$/.test(badText) && /^[ \u00a0]*mill(?:ones|\u00f3n)\b/i.test(tText.slice(tgtSpans[0].end))) {
          const m = new RegExp('(?<![\\d.,])' + badText.replace('.', '\\.') + '[ \\u00a0]*(?:billions?|bn)\\b', 'i');
          if (m.test(sText)) continue;
        }
      }
      // A reference written differently is not a "non-Spanish format" problem,
      // so it carries its own explanation inside the same check.
      const isRef = /^Reference written differently/.test(res.message);
      add({
        check: 'numformat',
        severity: 'warn',
        title: isRef ? res.message.replace(/ \(same numbers.*$/, '') :
          (badText ? ('Number format: "' + badText + '"') : 'Number format'),
        sigKey: 'numfmt@' + (srcSpans ? srcSpans[0].start : (tgtSpans ? 't' + tgtSpans[0].start : '0')),
        message: res.message + (isRef
          ? '. The two halves are the same on both sides, so no numeric comparison can see it: what differs is the spacing inside the reference. Check whether the target slipped a space into a section, figure or annex number (or joined one the source separates).'
          : '. The figure is present in the target but written with a non-Spanish format; this is a formatting issue, not an omission.'),
        srcParaId: srcId,
        tgtParaId: tgtId,
        srcSpans: srcSpans,
        tgtSpans: tgtSpans,
        excerpt: _excerpt(tText, 140)
      });
    }
  }

  yield _next();
  // ---- 4f. Money written the English way ----
  // English puts the symbol in front and leaves the magnitude in English
  // ("$266.5 million"); Spanish writes the currency out after the figure
  // ("266,5 millones de dolares"). The figure comparison above cannot see this:
  // the NUMBER is the same on both sides, and what differs is the symbol and
  // the magnitude word. Shared engine (core/currency-es.js), so the QA Checker
  // reports exactly the same thing. A format issue on text that IS there, so
  // 'warn'.
  if (opts.currency) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp || !tp.text) continue;
      let res = null;
      try { res = checkCurrency(_enNumeralsOf(sp.text, srcLang), tp.text); } catch (_) { res = null; }
      if (!res) continue;
      add({
        check: 'currency',
        severity: 'warn',
        title: 'Currency: "' + res.amounts[0] + '"',
        message: res.message + ' The figure comparison cannot see this: the number is the ' +
          'same on both sides. Only amounts the source also writes with a symbol are reported. ' +
          'Accounting parentheses, which mark a negative amount, are kept as they are.',
        srcParaId: srcId,
        tgtParaId: tgtId,
        srcSpans: res.sourceHighlights.length ? res.sourceHighlights : null,
        tgtSpans: res.highlights.length ? res.highlights : null,
        excerpt: _excerpt(tp.text, 140)
      });
    }
  }

  yield _next();
  // ---- 4e. Subsection markers: EN "(g)" -> ES "g)" ----
  // English encloses a subsection reference in a full pair of parentheses --
  // "notes 2 (g), 4 and 10" -- and Spanish keeps only the closing one:
  // "notas 2 g)". No other check can see this. The figure comparison above
  // works on VALUES, so "(2)" and "2)" are the same number 2; and "(g)" is not
  // a number at all, so it never reaches it. The shared engine
  // (core/subsection-marks-es.js) only fires when the SAME marker appears in
  // the English shape on BOTH sides, which is the fingerprint of a marker
  // copied across rather than translated. A format issue on text that IS
  // there, so 'warn', like the other format rules.
  if (opts.subsections) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp || !tp.text) continue;
      let res = null;
      // Inside a table a parenthesised figure is an accounting amount, not a
      // marker: the model knows where each paragraph lives, so it says so.
      const inTable = !!((sp.loc && sp.loc.table !== null && sp.loc.table !== undefined) ||
                         (tp.loc && tp.loc.table !== null && tp.loc.table !== undefined));
      try { res = checkSubsectionMarks(sp.text, tp.text, { inTable }); } catch (_) { res = null; }

      // Sections & subsections that must come across unchanged (core/section-refs.js): letters
      // after a figure ("27.F" -> "27"), sections/chapters/annexes changed or missing, subparagraph
      // markers that differ, a label written twice. The opening label is read here from the
      // paragraph itself (_labelOf: automatic numbering included), and only what 'anchors' does not
      // already compare is reported: a label on one side only, or of another kind.
      let refs = null;
      try { refs = checkSectionRefs(sp.text, tp.text, { leading: false }); } catch (_) { refs = null; }
      for (const f of (refs ? refs.findings : [])) {
        // Arabic and Chinese write "annex I", "chap. III", "(XXV)" in words ("\u0627\u0644\u0645\u0631\u0641\u0642 \u0627\u0644\u0623\u0648\u0644",
        // "\u9644\u4ef6\u4e00", "(\u062f-25)"): a Roman numeral of the translation is not "missing" from them.
        if ((srcLang === 'ar' || srcLang === 'zh') && /^Reference not in the source/.test(f.title) &&
            /^Reference not in the source: "?[IVXLCDM]+"?$/.test(f.title.trim())) continue;
        add({
          check: 'subsections',
          severity: 'warn',
          title: f.title,
          message: f.message,
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: f.srcSpans.length ? f.srcSpans : null,
          tgtSpans: f.tgtSpans.length ? f.tgtSpans : null,
          excerpt: _excerpt(tp.text, 140)
        });
      }
      if (!inTable) {
        // A REAL label only: Word's automatic numbering, or one written in the text with its "." or
        // ")" ("F.", "IV.", "a)"). _labelOf alone also takes a bare figure before a tab ("12\t"),
        // which is fine when both sides are compared ('anchors') but not when one side is enough.
        const realLabel = (p) => ((p.listPrefix || p.listMarker || leadingLabel(p.text) || foreignLabel(p.text || '')) ? _labelOf(p) : null); // Foreign labels count
        const sl = realLabel(sp), tl = realLabel(tp);
        const ambiguous = (l) => l.kind === 'letter' && /^[IVXLCDM]$/.test(l.text);
        const sameKind = (a, b) => a.kind === b.kind ||
          (ambiguous(a) && b.kind === 'roman') || (ambiguous(b) && a.kind === 'roman');
        let lab = null;
        if (tl && !sl) lab = { title: 'Label only in the target: "' + tl.text + '"', message: 'The target paragraph is labelled "' + tl.text + '" and the source paragraph has no label. It may be the end of a reference such as "sect. 27.F." cut off from the paragraph above.' };
        // An Arabic table note "(\u0623)" is the Spanish raised note letter ("a Enumerados por orden...").
        else if (sl && !tl && sl.kind === 'letter' && tp.runs && tp.runs[0] && tp.runs[0].sup &&
                 new RegExp('^\\s*' + sl.text.toLowerCase() + '\\b', 'i').test(tp.text)) lab = null;
        else if (sl && !tl) lab = { title: 'Label only in the source: "' + sl.text + '"', message: 'The source paragraph is labelled "' + sl.text + '" and the target paragraph has no label.' };
        else if (sl && tl && !sameKind(sl, tl)) lab = { title: 'Label type changed: "' + sl.text + '" -> "' + tl.text + '"', message: 'The source labels this paragraph "' + sl.text + '" and the target "' + tl.text + '": a different kind of label.' };
        if (lab) {
          add({
            check: 'subsections',
            severity: 'warn',
            title: lab.title,
            message: lab.message,
            srcParaId: srcId,
            tgtParaId: tgtId,
            srcSpans: _labelSpan(sp),
            tgtSpans: _labelSpan(tp),
            excerpt: _excerpt(tp.text, 140)
          });
        }
      }

      if (!res) continue;
      add({
        check: 'subsections',
        severity: 'warn',
        title: 'Subsection marker: "' + res.markers[0] + '"',
        message: res.message + ' The figure comparison cannot see this: it compares ' +
          'values, and a letter is not a value. Only markers the source also writes ' +
          'with both parentheses are reported.',
        srcParaId: srcId,
        tgtParaId: tgtId,
        srcSpans: res.sourceHighlights.length ? res.sourceHighlights : null,
        tgtSpans: res.highlights.length ? res.highlights : null,
        excerpt: _excerpt(tp.text, 140)
      });
    }
  }

  yield _next();
  // ---- 4d. Spanish small-number STYLE (1-10 in words, 11+ in figures) ----
  // Target-side house-style rule (core/number-style-es.js): a figure 1-10 that
  // should be spelled out, or a spelled 11-99 that should be a figure. Very
  // conservative -- dates, times, percentages, decimals, ranges, measurements
  // and reference numbers are excluded. Reported as 'warn'. Table cells and the
  // paragraph's own leading list number are skipped.
  if (opts.numstyle) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const tp = tgt.paras[tgtId];
      if (!tp || !tp.text) continue;
      if (tp.loc && tp.loc.table !== null && tp.loc.table !== undefined) continue;
      const markerLen = _leadingMarkerLen(tp.text);
      const sp = src.paras[srcId];
      const srcFig = _sourceFigures(sp ? sp.text : '', srcLang);
      for (const f of smallNumberStyleFindings(tp.text)) {
        if (f.start < markerLen) continue;
        // The ORIGINAL as the judge. English (and the other originals) spell one to nine out
        // too, so a figure 1-9 it keeps is a label or a technical value ("Action 1", "Goal 9", "vol. 1"),
        // which the translation keeps as well; 10 only when a capitalised label introduces it
        // ("Action 10"), and an ordinal when the original writes it in figures ("3rd plenary meeting").
        const fk = srcFig.get(f.value);
        if (fk && (f.ordinal ? fk.ordinal : (f.value <= 9 ? fk.any : fk.label))) continue;
        const bad = tp.text.slice(f.start, f.end);
        const msg = f.kind === 'word'
          ? 'In Spanish, numbers 1-10 (cardinal or ordinal) are written out in words: "' + bad + '" should be spelled out.'
          : 'In Spanish, numbers from 11 up are written in figures: "' + bad + '" should be in digits.';
        add({
          check: 'numstyle',
          severity: 'warn',
          title: 'Number style: "' + bad + '"',
          message: msg + ' Reference numbers, dates, times, percentages, decimals, ranges and measurements are not flagged.',
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: null,
          tgtSpans: [{ start: f.start, end: f.end }],
          excerpt: _excerpt(tp.text, 140)
        });
      }
    }
  }

  yield _next();
  // ---- 5. Sentence-count heuristic (possible missing sentence) ----
  if (opts.sentences) {
    const segEn = new SrxSegmenter(srcSrx, { afterClosers: true });
    const segEs = new SrxSegmenter('ES', { afterClosers: true });
    // How long the translation usually is, in THIS document: the middle ratio of its paragraphs. Measured on real
    // pairs (audit, 2026-12-23) hardly any goes under 0.75 of it from English, 0.6 from the other languages.
    const usual = _usualRatio(src, tgt, alignment, srcLang);
    const cutAt = srcLang === 'en' ? 0.75 : 0.6;
    for (const para of src.paras) {
      const tgtId = alignment.srcToTgt.get(para.id);
      if (tgtId === null || tgtId === undefined) continue;
      const tp = tgt.paras[tgtId];
      const sText = para.text.trim();
      const tText = tp.text.trim();
      // Lengths in "Spanish letters" (a Chinese character counts as four), the same for English.
      const sLen = effectiveLength(sText);
      if (sLen < 60 || !tText) continue;

      const sCount = segEn.segment(sText).length;
      const tCount = segEs.segment(tText).length;
      const ratio = effectiveLength(tText) / sLen;

      // ES is normally as long as or longer than EN. A shorter target with
      // fewer sentences is a strong omission signal; require BOTH signals.
      if (sCount >= 2 && tCount < sCount && ratio < 0.72) {
        add({
          check: 'sentences',
          severity: (sCount - tCount >= 2 || ratio < 0.5) ? 'error' : 'warn',
          title: 'Possibly omitted sentence',
          message: 'The source paragraph has ' + sCount + ' sentences and the target only ' + tCount + ', and the target is unusually short (' + Math.round(ratio * 100) + '% of the source length). A sentence may be missing.',
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(sText, 140)
        });
        continue;
      }
      // The same number of sentences, but far shorter than this document's translations are: a part of a sentence
      // left out, or a paragraph cut in the middle.
      if (sLen >= 120 && ratio < usual * cutAt) {
        add({
          check: 'sentences',
          severity: ratio < usual * 0.45 ? 'error' : 'warn',
          title: 'Translation unusually short: text missing?',
          sigKey: 'short',
          message: 'The target has ' + Math.round(ratio * 100) + '% of the length of the source, and the paragraphs of this document usually have about ' + Math.round(usual * 100) + '%. Part of the text may be missing.',
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(sText, 140)
        });
        continue;
      }

      // THE OTHER DIRECTION: a target with MORE sentences and unusually long
      // for what it translates -- a sentence said twice, or one that is not in
      // the source at all. The threshold is deliberately far from the normal
      // ES/EN expansion (Spanish runs some 15-20% longer, and splitting one
      // long English sentence in two is ordinary practice), so this only fires
      // when BOTH the count and the length say the same thing. It is a warning:
      // a legitimate split can still trip it, and it costs one look to dismiss.
      if (tCount > sCount && ratio > 1.45) {
        add({
          check: 'sentences',
          severity: 'warn',
          title: 'Possibly added sentence',
          message: 'The target paragraph has ' + tCount + ' sentences and the source only ' + sCount + ', and the target is unusually long (' + Math.round(ratio * 100) + '% of the source length). A sentence may have been added or translated twice. A deliberate split of one long sentence can also look like this.',
          srcParaId: para.id,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(tText, 140)
        });
      }
    }
  }

  // ---- 6. Text hygiene of the target ----
  // Everything below looks at the TRANSLATION on its own (the source is used
  // only to anchor a verdict, never to supply the rule). They are the defects
  // a tired re-read stops seeing: a paragraph still in English, a word typed
  // twice, a bracket never closed, an English date, a space that should not
  // break and a sentence glued to the previous one.

  yield _next();
  if (opts.untranslated) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp) continue;
      const sText = (sp.text || '').replace(/\s+/g, ' ').trim();
      const tText = (tp.text || '').replace(/\s+/g, ' ').trim();
      if (!sText || !tText) continue;

      // (a) The translation IS the source. Short texts are excluded on
      // purpose: a proper name, an acronym, a heading like "Total" or a
      // reference are identical on both sides and always will be.
      // Nor an address, nor a NAME ("B. Abd Al-Rahman Salim Ibrahim Al-Milad (LYi.026)"): every
      // word of it capitalised but for particles.
      const idBare = tText.replace(/^(?:\(?[0-9A-Za-z]{1,4}[.)])\s+/, '');
      const nameLike = !/(?:^|[\s(])(?![Aa]l\b|[Bb]in\b|[Bb]en\b|[Dd][aeiu]?\b|[Dd]el\b|[Vv]an\b|[Vv]on\b|[Ll]a\b|[Ee]l\b|[Aa]nd\b|[Oo]f\b)\p{Ll}/u.test(idBare.replace(/\([^)]*\)/g, ' '));
      const addressLike = /^(?:(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+)\.?$/i.test(idBare);
      if (sText === tText && _wordCount(tText) >= 5 && !nameLike && !addressLike) {
        add({
          check: 'untranslated',
          severity: 'error',
          title: 'Target identical to the source',
          message: 'The target paragraph is word for word the source paragraph (' + _wordCount(tText) + ' words). Either it was never translated or the English was pasted over the Spanish. Texts of fewer than five words are never reported here, because a name, an acronym or a reference is legitimately the same on both sides.',
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(tText, 140)
        });
        continue;
      }

      // (b) English left INSIDE a Spanish paragraph. Counted on the text with
      // the quoted stretches removed, because a quoted English title is not a
      // translation failure, and only on words that cannot be Spanish, so the
      // count means what it says. Three of them is the threshold: one or two
      // can be a citation, a name or an acronym expansion.
      const bare = _stripQuoted(tText);
      // Another original leaves ITS words behind. Russian, Chinese and Arabic are told by their
      // script, which Spanish never uses (a short paragraph is enough); French by its own function words.
      if (srcLang !== 'en') {
        const fh = sourceWordHits(tp.text || '', srcLang);
        const need = srcLang === 'fr' ? 3 : (srcLang === 'zh' ? 4 : 2);
        if (srcLang === 'fr' && _wordCount(bare) < 8) continue;
        if (fh.length >= need) {
          const words = [...new Set(fh.map(h => h.word))];
          add({
            check: 'untranslated',
            severity: 'warn',
            title: srcName + ' left in the target: "' + words.slice(0, 4).join('", "') + '"',
            tgtSpans: fh.map(h => ({ start: h.start, end: h.end })),
            message: 'The target paragraph contains ' + (srcLang === 'fr' ? fh.length + ' French function words that do not exist in Spanish (' + words.join(', ') + ')' : 'text in ' + srcName + ' script (' + words.slice(0, 8).join(' ') + ')') + '. A stretch may have been left untranslated. Text inside quotation marks is not counted.',
            srcParaId: srcId,
            tgtParaId: tgtId,
            srcSpans: null,
            excerpt: _excerpt(tText, 140)
          });
        }
        continue;
      }
      if (_wordCount(bare) < 8) continue;
      const hits = _englishWordHits(bare);
      if (hits.length >= 3) {
        add({
          check: 'untranslated',
          severity: 'warn',
          title: 'English left in the target: "' + hits.slice(0, 4).join('", "') + '"',
          tgtSpans: (() => { const w = _englishWordSpans(tp.text || ''); return w.length ? w : null; })(),
          message: 'The target paragraph contains ' + hits.length + ' English function words that do not exist in Spanish (' + hits.join(', ') + '). A stretch may have been left untranslated. Text inside quotation marks is not counted, so a quoted English title does not trip this.',
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(tText, 140)
        });
      }
    }
  }

  yield _next();
  // ---- 6b. The same word typed twice in a row ----
  if (opts.doubled) {
    for (const para of tgt.paras) {
      const text = para.text || '';
      if (!text) continue;
      const prot = _protectedSpans(text);
      // Both ends are anchored. Without the left-hand lookbehind the pattern
      // matched the TAIL of the preceding word -- "Pensiones es" was read as
      // "es" + "es" -- which is not a repetition at all: the first "es" is
      // part of another word. Only two WHOLE words repeated count.
      const re = /(?<![A-Za-z\u00c0-\u024f])([A-Za-z\u00c0-\u024f]{2,})([ \u00a0\u202f]+)(\1)(?![A-Za-z\u00c0-\u024f])/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        const start = m.index, end = start + m[0].length;
        if (_touches(prot, start, end)) continue;
        // Case-SENSITIVE on purpose. "el Estado Parte parte de" is two
        // different words, and matching it case-insensitively would report the
        // commonest phrase in the corpus as a typo.
        if (m[1] !== m[3]) continue;
        // Reduplicated proper names ("Pago Pago", "Baden Baden") are written
        // with both halves capitalized; a doubled word never is.
        if (/^[A-Z\u00c0-\u00dd]/.test(m[1])) continue;
        add({
          check: 'doubled',
          severity: 'warn',
          title: 'Word typed twice: "' + m[1] + '"',
          message: 'The word "' + m[1] + '" appears twice in a row in the target. Reduplicated proper names ("Pago Pago") are not reported, and neither is a repetition with different capitalization ("Parte parte"), which is normally two different words.',
          srcParaId: null,
          tgtParaId: para.id,
          srcSpans: null,
          tgtSpans: [{ start, end }],
          fix: _fix(text, start, m[0], m[1]),
          excerpt: _excerpt(text, 140)
        });
        re.lastIndex = end;
      }
    }
  }

  yield _next();
  // ---- 6c. Brackets and quotation marks never closed ----
  // Only ever an UNCLOSED opener, never a stray closer: Spanish UN style
  // writes subsection markers with the closing parenthesis alone ("notas 2 g)",
  // "apartado b)"), so counting a lone ")" as an error would flag the house
  // style itself on every page.
  if (opts.brackets) {
    const PAIRS = [
      { open: '(', close: ')', what: 'parenthesis' },
      { open: '[', close: ']', what: 'square bracket' },
      { open: '{', close: '}', what: 'brace' }
    ];
    for (const para of tgt.paras) {
      const text = para.text || '';
      if (!text) continue;
      const prot = _protectedSpans(text);
      for (const p of PAIRS) {
        const opens = _countOutside(text, p.open, prot);
        const closes = _countOutside(text, p.close, prot);
        if (opens <= closes) continue;
        const openSpans = _unpairedMarks(text, p.open, p.close, prot).opens;
        add({
          check: 'brackets',
          severity: 'warn',
          title: 'Unclosed ' + p.what,
          tgtSpans: openSpans.length ? openSpans : null,
          message: 'The target paragraph opens ' + opens + ' ' + p.what + '(es) and closes ' + closes + '. A closing mark on its own is never reported, because Spanish UN style writes subsection markers that way ("notas 2 g)").',
          srcParaId: alignment.tgtToSrc.has(para.id) ? alignment.tgtToSrc.get(para.id) : null,
          tgtParaId: para.id,
          srcSpans: null,
          excerpt: _excerpt(text, 140)
        });
      }
    }

    // Quotation marks are anchored on the SOURCE: a quotation legitimately
    // runs across several paragraphs, so an unbalanced paragraph means nothing
    // on its own. It means something when the source paragraph closes its
    // quotation and the target does not.
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp) continue;
      for (const q of [
        { open: '\u00ab', close: '\u00bb', what: 'angle quotation marks (\u00ab \u00bb)' },
        { open: '\u201c', close: '\u201d', what: 'curly quotation marks' }
      ]) {
        const sTxt = _secondsSigns(sp.text), tTxt = _secondsSigns(tp.text);
        const sBal = _countOutside(sTxt, q.open, []) === _countOutside(sTxt, q.close, []);
        if (!sBal) continue;                     // the source itself runs on
        const tOpen = _countOutside(tTxt, q.open, []);
        const tClose = _countOutside(tTxt, q.close, []);
        if (tOpen === tClose) continue;
        const um = _unpairedMarks(tTxt, q.open, q.close, null);
        const qSpans = um.opens.concat(um.closes);
        add({
          check: 'brackets',
          severity: 'warn',
          title: 'Unbalanced quotation marks',
          tgtSpans: qSpans.length ? qSpans : null,
          message: 'The target paragraph opens ' + tOpen + ' and closes ' + tClose + ' ' + q.what + ': ' +
            (tOpen > tClose ? 'a quotation is left open (or closed with another kind of mark).' : 'a mark closes a quotation that was never opened.') + ' ' +
            (_countOutside(sTxt, q.open, []) ? 'The source paragraph closes each of its own, so this is not a quotation running on into the next paragraph.'
              : 'The source paragraph has none of these marks: the quotation is the translation\'s own, and it does not run on into the next paragraph there either.'),
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: null,
          excerpt: _excerpt(tp.text || '', 140)
        });
      }
      // Spanish opens a question and an exclamation as well as closing it.
      let sFrom = 0;
      for (const s of _sentencesOfText(tp.text || '', 'ES')) {
        const sAt = (tp.text || '').indexOf(s, sFrom);
        if (sAt >= 0) sFrom = sAt + s.length;
        for (const q of [
          { close: '?', open: '\u00bf', what: 'question' },
          { close: '!', open: '\u00a1', what: 'exclamation' }
        ]) {
          if (!s.endsWith(q.close)) continue;
          if (s.indexOf(q.open) !== -1) continue;
          if (!/[A-Za-z\u00c0-\u024f]/.test(s)) continue;
          add({
            check: 'brackets',
            severity: 'warn',
            title: 'Missing opening "' + q.open + '"',
            // The sentence softly, its closing sign in full.
            tgtSpans: sAt >= 0
              ? [{ start: sAt, end: sAt + s.length, soft: true },
                 { start: sAt + s.length - 1, end: sAt + s.length }]
              : null,
            message: 'A ' + q.what + ' in the target ends with "' + q.close + '" but never opens with "' + q.open + '", which Spanish requires: ' + _excerpt(s, 90),
            srcParaId: srcId,
            tgtParaId: tgtId,
            srcSpans: null,
            excerpt: _excerpt(s, 140)
          });
        }
      }
    }
  }

  yield _next();
  // ---- 6d. Dates written the English way ----
  if (opts.dates) {
    for (const para of tgt.paras) {
      for (const f of _dateFindings(para.text || '')) {
        add({
          check: 'dates',
          severity: 'warn',
          title: f.title,
          message: f.message,
          srcParaId: alignment.tgtToSrc.has(para.id) ? alignment.tgtToSrc.get(para.id) : null,
          tgtParaId: para.id,
          srcSpans: null,
          tgtSpans: [{ start: f.start, end: f.end }],
          fix: _fix(para.text || '', f.start, f.raw, f.to),
          excerpt: _excerpt(para.text || '', 140)
        });
      }
    }
  }

  yield _next();
  // ---- 6f. Spacing around punctuation ----
  if (opts.spacing) {
    for (const para of tgt.paras) {
      for (const f of _spacingFindings(para.text || '')) {
        add({
          check: 'spacing',
          severity: 'warn',
          title: f.title,
          message: f.message,
          srcParaId: alignment.tgtToSrc.has(para.id) ? alignment.tgtToSrc.get(para.id) : null,
          tgtParaId: para.id,
          srcSpans: null,
          tgtSpans: [{ start: f.start, end: f.end }],
          fix: _fix(para.text || '', f.start, f.raw, f.to),
          excerpt: _excerpt(para.text || '', 140)
        });
      }
    }
  }

  yield _next();
  // ---- 7. Hyperlinks the translation lost ----
  // A link of the original whose address the aligned target paragraph has
  // neither as a link nor written out. Typically a cited title kept in English
  // whose link did not survive the round trip through eLUNa. Not reported:
  // an address written as plain text (the Transformations offer to activate
  // it), and a link the translation REPLACED -- the target links somewhere the
  // original does not (the Spanish version of the same site), one replacement
  // per lost link.
  if (opts.hyperlinks) {
    const bal = linkBalance(src, tgt, alignment);
    for (const m of bal.missing) {
      const s = m.link;
      const tText = (tgt.paras[m.tgtParaId] && tgt.paras[m.tgtParaId].text) || '';
      const anchor = s.text.trim();
      const hit = locateLinkText(tText, anchor);
      add({
        check: 'hyperlinks',
        severity: 'warn',
        title: 'Hyperlink missing in the target',
        message: 'The source links "' + _excerpt(anchor, 80) + '" to ' + s.url +
          ', and the target paragraph has no link to that address.' +
          (hit
            ? ' The same text is in the target: the Transformations tab offers to link it as in the source.'
            : ' The linked text was translated: choose the words of the translation that take it in the Transformations table.') +
          ' Use Ignore if the link was left out on purpose.',
        sigKey: 'link|' + s.url,
        srcParaId: m.srcParaId,
        tgtParaId: m.tgtParaId,
        srcSpans: [{ start: s.start, end: s.end }],
        tgtSpans: hit ? [hit] : null,
        excerpt: _excerpt(tText, 140)
      });
    }
    // THE SAME ADDRESS linked several times in the paragraph of the original and fewer in the translation.
    for (const f of bal.fewer) {
      const l = f.link;
      const tText = (tgt.paras[f.tgtParaId] && tgt.paras[f.tgtParaId].text) || '';
      add({
        check: 'hyperlinks',
        severity: 'warn',
        title: 'Hyperlink missing in the target (repeated address)',
        message: 'This paragraph of the source links ' + l.url + ' ' + f.want + ' times (' +
          l.parts.slice(0, 4).map(p => '"' + _excerpt(p.text.trim(), 50) + '"').join(', ') + (l.parts.length > 4 ? '...' : '') +
          '); the target links it ' + (f.have === 1 ? 'once' : f.have + ' times') + '.' +
          ' Use Ignore if the link was left out on purpose.',
        sigKey: 'link2|' + l.url,
        srcParaId: f.srcParaId,
        tgtParaId: f.tgtParaId,
        srcSpans: l.parts.map(p => ({ start: p.start, end: p.end })),
        tgtSpans: null,
        excerpt: _excerpt(tText, 140)
      });
    }
    // A LINK THE ORIGINAL DOES NOT HAVE, neither as a link nor as text: it
    // makes the target count more links than the original, and nothing said
    // which. An address the original writes as plain text and the target
    // links is not reported (that is what the Transformations do), nor a link
    // to another address standing in for a lost one.
    for (const x of bal.extra) {
      if (x.kind !== 'unmatched') continue;
      const t = x.link;
      const tText = (tgt.paras[x.tgtParaId] && tgt.paras[x.tgtParaId].text) || '';
      add({
        check: 'hyperlinks',
        severity: 'warn',
        title: 'Hyperlink not in the source',
        message: 'The target links "' + _excerpt(t.text.trim(), 80) + '" to ' + t.url +
          ', and the aligned original has no link to that address and does not write it.' +
          ' Check the address, or use Ignore if the link is meant to be there.',
        sigKey: 'xlink|' + t.url,
        srcParaId: x.srcParaIds.length ? x.srcParaIds[0] : null,
        tgtParaId: x.tgtParaId,
        srcSpans: null,
        tgtSpans: [{ start: t.start, end: t.end }],
        excerpt: _excerpt(tText, 140)
      });
    }
  }

  yield _next();
  // ---- 8. The translation against itself ----
  // The same original sentence translated in two ways ("samesrc"), and the same translation used
  // for two different originals ("sametgt"). One card per variant that is not the main one (the
  // most used), at its first place, with how many times it is used: the repetitions offer of a
  // correction does the rest. Rules and thresholds in consistency.js.
  if (opts.samesrc || opts.sametgt) {
    const times = (n) => n + (n === 1 ? ' time' : ' times');
    for (const f of findInconsistencies(src, tgt, alignment, { samesrc: !!opts.samesrc, sametgt: !!opts.sametgt })) {
      const u = f.unit, m = f.main.unit;
      const tText = (tgt.paras[u.tgtParaId] && tgt.paras[u.tgtParaId].text) || '';
      // Every version with every place, for the card (final-check.js _consistBox): which segments differ,
      // how (a word diff against the main version) and a way to each of them.
      const consistency = {
        kind: f.kind, here: f.here,
        variants: (f.variants || []).map(v => ({
          count: v.count,
          text: f.kind === 'samesrc' ? v.units[0].tgtText : v.units[0].srcText,
          places: v.units.map(x => ({ srcParaId: x.srcParaId, tgtParaId: x.tgtParaId, srcStart: x.srcStart, srcEnd: x.srcEnd,
            tgtStart: x.tgtStart, tgtEnd: x.tgtEnd }))
        }))
      };
      if (f.kind === 'samesrc') {
        add({
          check: 'samesrc',
          severity: 'warn',
          title: 'Same source, different translation',
          message: 'This source sentence is translated differently elsewhere in the document. ' +
            'Here (' + times(f.count) + '): "' + _excerpt(u.tgtText, 160) + '"; ' +
            'elsewhere (' + times(f.main.count) + (f.main.count > f.count ? ', the most used' : ', the first in the document') + '): "' + _excerpt(m.tgtText, 160) + '". ' +
            'Make them agree: correcting one offers the same change to the repetitions with the same translation. ' +
            'Use Ignore if the difference is intended (a different context).',
          sigKey: 'samesrc|' + u.srcText.slice(0, 80),
          srcParaId: u.srcParaId,
          tgtParaId: u.tgtParaId,
          srcSpans: [{ start: u.srcStart, end: u.srcEnd }],
          tgtSpans: [{ start: u.tgtStart, end: u.tgtEnd }],
          excerpt: _excerpt(tText, 140),
          consistency
        });
      } else {
        add({
          check: 'sametgt',
          severity: 'warn',
          title: 'Same translation, different source',
          message: 'This translation is also used for another, different source sentence. ' +
            'Here the source is (' + times(f.count) + '): "' + _excerpt(u.srcText, 160) + '"; ' +
            'elsewhere (' + times(f.main.count) + (f.main.count > f.count ? ', the most used' : ', the first in the document') + '): "' + _excerpt(m.srcText, 160) + '". ' +
            'Two different sentences are not normally translated alike: check that nothing was lost or copied over. ' +
            'Use Ignore if both are right.',
          sigKey: 'sametgt|' + u.tgtText.slice(0, 80),
          srcParaId: u.srcParaId,
          tgtParaId: u.tgtParaId,
          srcSpans: [{ start: u.srcStart, end: u.srcEnd }],
          tgtSpans: [{ start: u.tgtStart, end: u.tgtEnd }],
          excerpt: _excerpt(tText, 140),
          consistency
        });
      }
    }
  }

  yield _next();
  // ---- 9. Lists in another order than the original's (user's request, 2026-11-16) ----
  // An enumeration the ORIGINAL gives in alphabetical order (in the ordinary order, or "letter by letter,
  // capitals first", isInSomeOrder) whose translation -- the list with as many items in the aligned paragraph --
  // is not in Spanish alphabetical order. FIX writes the Spanish order with the articles as they are (the
  // first item's capital, when the list opens its sentence, goes with the position); with a note call inside
  // the list, or items in different formatting, there is no FIX: Sort A-Z on the selection does it by hand.
  if (opts.listorder) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp || !sp.text || !tp.text || sp.text.indexOf(',') === -1 || tp.text.indexOf(',') === -1) continue;
      let sl = [], tl = [];
      try { sl = findLists(sp.text, 'en'); } catch (_) { sl = []; }
      if (!sl.length) continue;
      try { tl = findLists(tp.text, 'es'); } catch (_) { tl = []; }
      const used = new Set();
      for (const sList of sl) {
        const n = sList.list.items.length;
        const ti = tl.findIndex((x, i) => !used.has(i) && x.list.items.length === n);
        if (ti === -1) continue;
        used.add(ti);
        const tList = tl[ti];
        if (!isInSomeOrder(sList.list, { firstAtStart: sList.atStart })) continue;
        if (isAlphabetical(tList.list, { firstAtStart: tList.atStart })) continue;
        const order = alphabeticalOrder(tList.list, { firstAtStart: tList.atStart });
        const texts = {};
        if (tList.atStart) {
          order.forEach((oi, k) => {
            const pa = splitArticle(tList.list.items[oi].text, oi === 0);
            const now = withArticle(pa.rest, pa.article, k === 0);
            if (now !== tList.list.items[oi].text) texts[oi] = now;
          });
        }
        const res = applyOrder(tList.text, tList.list, order, texts);
        // No FIX over a note call or mixed formatting (see above).
        let why = '';
        try {
          if (callsOfPara(tgt, tp).some(c => c.off > tList.start && c.off < tList.end)) why = 'a footnote indicator inside the list';
        } catch (_) { /* no calls read: the FIX still checks the text before writing */ }
        if (!why) {
          const looks = [];
          for (const r of (tp.runs || [])) for (let k = 0; k < (r.t || '').length; k++) looks.push((r.b ? 'b' : '') + (r.i ? 'i' : '') + (r.u ? 'u' : ''));
          let key = null;
          for (const it of tList.list.items) {
            for (let k = tList.start + it.start; k < tList.start + it.end; k++) {
              if (/\s/.test(tp.text[k] || '')) continue;
              if (key === null) key = looks[k];
              else if (looks[k] !== key) { why = 'items in different formatting'; break; }
            }
            if (why) break;
          }
        }
        add({
          check: 'listorder',
          severity: 'warn',
          title: 'List not in alphabetical order',
          message: 'The original lists these ' + n + ' items in alphabetical order; in the translation they are not in Spanish alphabetical order. ' +
            'In order: "' + _excerpt(res.text, 220) + '". ' +
            (why ? 'Select the list and use Sort A\u2013Z (no FIX here: ' + why + ').'
              : 'FIX writes it with the articles as they are; to change an article or the order, select the list and use Sort A\u2013Z.'),
          sigKey: 'listorder|' + sList.text.slice(0, 80),
          srcParaId: srcId,
          tgtParaId: tgtId,
          srcSpans: [{ start: sList.start, end: sList.end }],
          tgtSpans: [{ start: tList.start, end: tList.end }],
          excerpt: _excerpt(tp.text, 140),
          fix: why ? undefined : _fix(tp.text, tList.start, tList.text, res.text)
        });
      }
    }
  }

  yield _next();
  // ---- 10. Symbols (user's request, 2026-11-16) ----
  // A sign of the original ("\u2265", "\u00b1", "\u2192", a tick) that the translation does not have as many
  // times, or one the translation has and the original does not: "\u2265 5" written "\u2264 5", or a sign lost
  // when the sentence was rewritten. One card per paragraph, with every sign that differs.
  if (opts.symbols) {
    for (const [srcId, tgtId] of alignment.srcToTgt) {
      if (tgtId === null || tgtId === undefined) continue;
      const sp = src.paras[srcId], tp = tgt.paras[tgtId];
      if (!sp || !tp || !sp.text || !tp.text) continue;
      const ss = signsOf(sp.text), ts = signsOf(tp.text);
      if (!ss.size && !ts.size) continue;
      const diff = [];
      const srcSpans = [], tgtSpans = [];
      for (const ch of new Set([...ss.keys(), ...ts.keys()])) {
        const a = (ss.get(ch) || []), b = (ts.get(ch) || []);
        if (a.length === b.length) continue;
        diff.push('"' + ch + '": ' + a.length + ' in the original, ' + b.length + ' in the translation');
        srcSpans.push(...a); tgtSpans.push(...b);
      }
      if (!diff.length) continue;
      const lost = [...ss.keys()].some(ch => (ts.get(ch) || []).length < ss.get(ch).length);
      add({
        check: 'symbols',
        severity: lost ? 'error' : 'warn',
        title: 'Symbols differ',
        message: 'The signs of the original and of the translation do not match: ' + diff.join('; ') + '.',
        sigKey: 'symbols|' + diff.join('|'),
        srcParaId: srcId,
        tgtParaId: tgtId,
        srcSpans: srcSpans.length ? srcSpans.sort((x, y) => x.start - y.start) : null,
        tgtSpans: tgtSpans.length ? tgtSpans.sort((x, y) => x.start - y.start) : null,
        excerpt: _excerpt(tp.text, 140)
      });
    }
  }

  // WORD CONTENT CONTROLS (user's request, 2026-12-11): eLUNa does not process the text inside one, so a source
  // paragraph (or table row) found missing, empty or untranslated there most likely comes from the control. Said
  // on the issue itself; the title is not touched (an issue ignored before stays ignored: _issueSig).
  const CC_CHECKS = { paragraphs: 1, tables: 1, untranslated: 1, sentences: 1 };
  for (const issue of issues) {
    if (!CC_CHECKS[issue.check] || issue.srcParaId === null || issue.srcParaId === undefined) continue;
    const sp = src.paras[issue.srcParaId];
    if (!sp || !sp.cc) continue;
    issue.message = (issue.message || '') + (sp.cc === 'whole'
      ? ' The source text is inside a Word content control, which eLUNa does not process: it may never have been translated.'
      : ' Part of the source paragraph is inside a Word content control, which eLUNa does not process: that part may never have been translated.');
  }

  return issues;
}

/**
 * The same analysis, run straight through. Kept so a caller that does not need
 * to yield to the browser -- or to report progress -- reads exactly as before.
 */
export function runChecks(src, tgt, alignment, opts) {
  const it = runChecksStaged(src, tgt, alignment, opts);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
