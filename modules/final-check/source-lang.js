/**
 * source-lang.js - What Final Check needs to know about the language of the ORIGINAL (ported from the
 * stand-alone Final Check app, COMeT-eLUNa/Final_Check, 2026-12-12).
 *
 * The target is always Spanish. The original can be any of the other official UN languages:
 * English (the default), French, Russian, Chinese or Arabic. COMeT's engine (checks.js) was written for
 * an English original; everything here lets it read the others without changing what it does for English:
 *
 *   - Figures: each language writes them its own way (FR/RU/AR "1 234,5", ZH and EN "1,234.5"; AR text
 *     often stores a space-grouped number with its groups in reverse order, "000 450" shown as "450 000"
 *     inside right-to-left text). toEnNumerals() rewrites the figures of a source text the English way,
 *     WITHOUT changing its length, so every offset (the highlights) stays valid, and the English rules of
 *     checks.js and core/number-format-es.js apply unchanged.
 *   - Magnitude words (FR milliard, RU mlrd, ZH wan / yi, AR milyar...), with their value.
 *   - Ordinals written with digits ("1er", "21-y").
 *   - Function words of the original left in the Spanish (untranslated text).
 *   - Effective length (a Chinese character carries about four Spanish letters of text), for the
 *     alignment and the sentence-length heuristics.
 *   - List letters of other alphabets ("(alif)", "(ba)") read as a, b...
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

export const SOURCE_LANGS = [
  { code: 'en', name: 'English', srx: 'EN' },
  { code: 'fr', name: 'French', srx: 'FR' },
  { code: 'ru', name: 'Russian', srx: 'RU' },
  { code: 'zh', name: 'Chinese', srx: 'ZH' },
  { code: 'ar', name: 'Arabic', srx: 'AR' }
];

export const DEFAULT_SOURCE_LANG = 'en';

export function langInfo(code) {
  return SOURCE_LANGS.find(l => l.code === code) || SOURCE_LANGS[0];
}

// ------------------------------------------------------------------
// Script detection (the app suggests a language; it never switches by itself)
// ------------------------------------------------------------------

const _HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const _CYR_RE = /[\u0400-\u04ff]/g;
const _ARA_RE = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/g;
const _LAT_RE = /[A-Za-z\u00c0-\u024f]/g;

function _count(re, text) { const m = String(text || '').match(re); return m ? m.length : 0; }

// A few words that are frequent in French and rare in English, for telling the two apart.
const _FR_HINT_RE = /(?<![\p{L}])(les|des|du|une|est|sont|dans|avec|pour|sur|qui|aux|cette|leur|et)(?![\p{L}])/giu;
const _EN_HINT_RE = /(?<![\p{L}])(the|and|of|with|which|that|for|are|this|its|by|be)(?![\p{L}])/giu;

/** The most likely language of a text among the five originals, or null when there is too little text. */
export function detectSourceLang(text) {
  const t = String(text || '').slice(0, 60000);
  const han = _count(_HAN_RE, t), cyr = _count(_CYR_RE, t), ara = _count(_ARA_RE, t), lat = _count(_LAT_RE, t);
  const total = han + cyr + ara + lat;
  if (total < 40) return null;
  if (han / total > 0.25) return 'zh';
  if (ara / total > 0.3) return 'ar';
  if (cyr / total > 0.3) return 'ru';
  const fr = _count(_FR_HINT_RE, t), en = _count(_EN_HINT_RE, t);
  if (fr > en * 1.5 && fr >= 6) return 'fr';
  return 'en';
}

// ------------------------------------------------------------------
// Figures
// ------------------------------------------------------------------

const _ARABIC_INDIC = /[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g;
function _westernDigit(ch) {
  const c = ch.charCodeAt(0);
  if (c >= 0x0660 && c <= 0x0669) return String.fromCharCode(48 + c - 0x0660);
  if (c >= 0x06f0 && c <= 0x06f9) return String.fromCharCode(48 + c - 0x06f0);
  if (c >= 0xff10 && c <= 0xff19) return String.fromCharCode(48 + c - 0xff10);
  return ch;
}

// "1 234 567,89" / "1 234" / "3,5": space-grouped thousands and a decimal comma (FR, RU, AR).
const _SPACE_GROUPED_RE = /(?<![\d.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d+,\d+)(?![\d])/g;
// Arabic: groups of up to three digits separated by spaces, in either order.
const _AR_NUM_RE = /(?<![\d.,])(?:\d{1,3}(?:[ \u00a0\u202f]\d{1,3})+(?:,\d+)?|\d+,\d+)(?![\d])/g;
const _ARABIC_LETTER_RE = /[\u0600-\u06ff]/;

/**
 * The Arabic reading of a space-grouped figure: the groups in the order they were typed when that is a
 * well-formed number ("1 918 992"), else in reverse ("000 450" -> "450 000", how right-to-left text shows
 * it). When BOTH orders are well formed ("120 450"), the reverse is chosen inside Arabic running text and
 * the typed order elsewhere; the other reading is kept as an alternative.
 */
function _arGroups(raw, context) {
  const m = raw.match(/^([\d \u00a0\u202f]+)(,\d+)?$/);
  if (!m) return null;
  const groups = m[1].split(/[ \u00a0\u202f]/);
  const dec = m[2] || '';
  const wellFormed = (g) => g.length >= 2 && g[0].length >= 1 && g[0].length <= 3 &&
    !(g[0].length > 1 && g[0][0] === '0') && g.slice(1).every(x => x.length === 3);
  const fwd = wellFormed(groups);
  const rev = wellFormed(groups.slice().reverse());
  if (!fwd && !rev) return null;
  let useRev = rev && !fwd;
  if (fwd && rev) useRev = _ARABIC_LETTER_RE.test(context);
  const chosen = useRev ? groups.slice().reverse() : groups;
  const other = (fwd && rev) ? (useRev ? groups : groups.slice().reverse()) : null;
  return { chosen, other, dec };
}

/**
 * The text with its figures written the ENGLISH way and nothing else changed: same length, same offsets.
 * English and Chinese texts come back as they are (their digits only made Western).
 * Returns { text, alts } where alts maps the start offset of an ambiguous Arabic figure to the value of
 * its other reading.
 */
export function toEnNumerals(text, lang) {
  let t = String(text || '');
  const alts = new Map();
  if (_ARABIC_INDIC.test(t)) t = t.replace(_ARABIC_INDIC, _westernDigit);
  _ARABIC_INDIC.lastIndex = 0;
  if (lang === 'ar') {
    // Arabic decimal and thousands separators.
    t = t.replace(/\u066b/g, '.').replace(/\u066c/g, ',');
    // One pass, so a figure rewritten here is never read again by a second rule.
    t = t.replace(_AR_NUM_RE, (raw, at) => {
      if (!/[ \u00a0\u202f]/.test(raw)) return raw.replace(',', '.');   // "0,03": a decimal comma
      const r = _arGroups(raw, t.slice(Math.max(0, at - 30), at + raw.length + 30));
      if (!r) return raw;
      if (r.other) alts.set(at, parseFloat(r.other.join('') + (r.dec ? '.' + r.dec.slice(1) : '')));
      // Same length: the separators are re-inserted between the re-ordered groups.
      return r.chosen.join(',') + (r.dec ? '.' + r.dec.slice(1) : '');
    });
    return { text: t, alts };
  }
  if (lang === 'fr' || lang === 'ru') {
    t = t.replace(_SPACE_GROUPED_RE, raw => raw.replace(/,/g, '.').replace(/[ \u00a0\u202f]/g, ','));
    return { text: t, alts };
  }
  return { text: t, alts };
}

// Magnitude words after a figure. The checks.js shape: { re (sticky), mult }. `glued`: may follow the
// figure with no space (Chinese).
const _MAGNITUDES = {
  fr: [
    { re: /milliards?\b/iy, mult: 1e9 },
    { re: /millions?\b/iy, mult: 1e6 },
    { re: /billions?\b/iy, mult: 1e12 }
  ],
  ru: [
    { re: /\u043c\u043b\u0440\u0434\.?/iy, mult: 1e9 },                                   // mlrd
    { re: /\u043c\u0438\u043b\u043b\u0438\u0430\u0440\u0434[\u0430-\u044f]*/iy, mult: 1e9 }, // milliard...
    { re: /\u043c\u043b\u043d\.?/iy, mult: 1e6 },                                       // mln
    { re: /\u043c\u0438\u043b\u043b\u0438\u043e\u043d[\u0430-\u044f]*/iy, mult: 1e6 },      // million...
    { re: /\u0442\u0440\u043b\u043d\.?/iy, mult: 1e12 },                                // trln
    { re: /\u0442\u0440\u0438\u043b\u043b\u0438\u043e\u043d[\u0430-\u044f]*/iy, mult: 1e12 }, // trillion...
    { re: /\u0442\u044b\u0441\./iy, mult: 1e3 }                                         // tys.
  ],
  zh: [
    { re: /\u4e07\u4ebf/y, mult: 1e12 },   // wan yi
    { re: /\u5341\u4ebf/y, mult: 1e9 },    // shi yi
    { re: /\u767e\u4e07/y, mult: 1e6 },    // bai wan
    { re: /\u5343\u4e07/y, mult: 1e7 },    // qian wan
    { re: /\u4ebf/y, mult: 1e8 },          // yi
    { re: /\u4e07/y, mult: 1e4 }           // wan
  ],
  ar: [
    { re: /\u0645\u0644\u064a\u0627\u0631(?:\u0627\u062a)?/y, mult: 1e9 },          // milyar(at)
    { re: /\u0628\u0644\u064a\u0648\u0646/y, mult: 1e9 },                           // bilyun
    { re: /\u0628\u0644\u0627\u064a\u064a\u0646/y, mult: 1e9 },                     // balayin
    { re: /\u0645\u0644\u064a\u0648\u0646/y, mult: 1e6 },                           // milyun
    { re: /\u0645\u0644\u0627\u064a\u064a\u0646/y, mult: 1e6 },                     // malayin
    { re: /\u062a\u0631\u064a\u0644\u064a\u0648\u0646/y, mult: 1e12 }               // trilyun
  ]
};

// Ordinals written with digits.
const _ORDINALS = {
  fr: /(?<![\d.,A-Za-z\/])(\d+)(?:er|re|e|\u00e8me|eme|\u1d49|\u1d49\u02b3)(?![A-Za-z\u00c0-\u024f])/g,
  ru: /(?<![\d.,A-Za-z\/])(\d+)-(?:[\u0430-\u044f]{1,3})(?![\u0430-\u044f])/g
};

// Stretches whose figure is not a quantity: a Chinese month ("12 yue" is "diciembre" in Spanish).
const _SKIP = {
  zh: /\d{1,2}(?=\u6708)/g,
  // The session of an old resolution: "2625 (\u062f-25)" is "2625 (XXV)", "(\u062f\u0625-10)" a special session.
  ar: /(?<=\u062f[ \u00a0]?(?:\u0625[ \u00a0]?)?-[ \u00a0]?)\d{1,2}/g
};

/**
 * The profile checks.js extractNumbers() takes for a source language (null for English: its own rules).
 */
export function numberProfile(lang) {
  if (!lang || lang === 'en') return null;
  return {
    magnitudes: _MAGNITUDES[lang] || [],
    magGlued: lang === 'zh',
    magSpace: lang !== 'zh',
    ordinalRe: _ORDINALS[lang] || null,
    skipRe: _SKIP[lang] || null,
    noTimes: true
  };
}

// ------------------------------------------------------------------
// Text of the original left in the Spanish
// ------------------------------------------------------------------

// French words that cannot be Spanish (no "la", "de", "que", "en", "son", "a"; nor "sur" = Sur, "par", "plus").
const _FR_ONLY_WORDS = [
  'les', 'des', 'du', 'aux', 'dans', 'avec', 'qui', 'est', 'sont', 'cette', 'ces', 'leur',
  'leurs', 'pour', 'une', 'ont', 'aussi', 'mais', 'ou', 'il', 'ils', 'elle', 'elles', 'nous', 'vous',
  'au', 'et', 'pas', 'tout', 'tous', 'toutes', '\u00e9t\u00e9', 'avait', 'sera', 'peut', 'doit'
];
const _FR_ONLY_RE = new RegExp('(?<![\\p{L}\\p{N}_])(' + _FR_ONLY_WORDS.join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');
const _SCRIPT_WORD_RE = {
  ru: /[\u0400-\u04ff]+/g,
  ar: /[\u0600-\u06ff\u0750-\u077f]+/g,
  zh: /[\u3400-\u4dbf\u4e00-\u9fff]+/g
};

function _quotedSpans(text) {
  const out = [];
  for (const re of [/\u00ab[^\u00bb]*\u00bb/g, /\u201c[^\u201d]*\u201d/g, /"[^"]*"/g]) {
    let m;
    while ((m = re.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * Words of the original language found in a Spanish text, outside quoted stretches:
 * [{ word, start, end }]. For Russian, Chinese and Arabic any word of their script counts (Spanish has
 * none); a Chinese stretch counts once per character, so "two characters" are two hits.
 */
export function sourceWordHits(text, lang) {
  const t = String(text || '');
  const quoted = _quotedSpans(t);
  const inQuote = (s, e) => quoted.some(q => s < q.end && e > q.start);
  const out = [];
  const re = lang === 'fr' ? new RegExp(_FR_ONLY_RE.source, _FR_ONLY_RE.flags)
    : (_SCRIPT_WORD_RE[lang] ? new RegExp(_SCRIPT_WORD_RE[lang].source, 'g') : null);
  if (!re) return out;
  let m;
  while ((m = re.exec(t)) !== null) {
    if (!m[0].length) { re.lastIndex++; continue; }
    const s = m.index, e = s + m[0].length;
    if (inQuote(s, e)) continue;
    if (lang === 'zh') {
      for (let i = s; i < e; i++) out.push({ word: t[i], start: i, end: i + 1 });
    } else {
      out.push({ word: m[0].toLowerCase(), start: s, end: e });
    }
  }
  return out;
}

// ------------------------------------------------------------------
// Length
// ------------------------------------------------------------------

/**
 * The length of a text measured in "Spanish letters": a Chinese character counts as four, an Arabic letter
 * as 1.35 (Arabic does not write its short vowels). Latin and Cyrillic text count as they are, so an
 * English or Spanish text measures exactly its length.
 */
export function effectiveLength(text) {
  const t = String(text || '');
  const han = _count(_HAN_RE, t);
  if (!han && !_ARABIC_LETTER_RE.test(t)) return t.length;
  const ara = _count(_ARA_RE, t);
  return Math.round(t.length + 3 * han + 0.35 * ara);
}

// ------------------------------------------------------------------
// Paragraph labels of other languages
// ------------------------------------------------------------------

// Arabic list letters in the abjad order the UN uses: (alif) (ba) (jim) (dal) (ha) (waw) ...
const _ABJAD = ['\u0623', '\u0628', '\u062c', '\u062f', '\u0647\u0640', '\u0648', '\u0632', '\u062d', '\u0637',
  '\u064a', '\u0643', '\u0644', '\u0645', '\u0646', '\u0633', '\u0639', '\u0641', '\u0635', '\u0642', '\u0631',
  '\u0634', '\u062a', '\u062b', '\u062e', '\u0630', '\u0636', '\u0638', '\u063a'];
// Cyrillic list letters (no yo, short i, hard and soft signs, yery).
const _CYR = '\u0430\u0431\u0432\u0433\u0434\u0435\u0436\u0437\u0438\u043a\u043b\u043c\u043d\u043e\u043f\u0440\u0441\u0442\u0443\u0444\u0445\u0446\u0447\u0448\u0449\u044d\u044e\u044f';
// Arabic section numbers, written as ordinal adverbs ("awwalan -" = I., "thaniyan -" = II.).
const _AR_ORDINALS = ['\u0623\u0648\u0644\u0627', '\u062b\u0627\u0646\u064a\u0627', '\u062b\u0627\u0644\u062b\u0627', '\u0631\u0627\u0628\u0639\u0627', '\u062e\u0627\u0645\u0633\u0627', '\u0633\u0627\u062f\u0633\u0627', '\u0633\u0627\u0628\u0639\u0627', '\u062b\u0627\u0645\u0646\u0627', '\u062a\u0627\u0633\u0639\u0627', '\u0639\u0627\u0634\u0631\u0627', '\u062d\u0627\u062f\u064a \u0639\u0634\u0631', '\u062b\u0627\u0646\u064a \u0639\u0634\u0631', '\u062b\u0627\u0644\u062b \u0639\u0634\u0631', '\u0631\u0627\u0628\u0639 \u0639\u0634\u0631', '\u062e\u0627\u0645\u0633 \u0639\u0634\u0631', '\u0633\u0627\u062f\u0633 \u0639\u0634\u0631', '\u0633\u0627\u0628\u0639 \u0639\u0634\u0631', '\u062b\u0627\u0645\u0646 \u0639\u0634\u0631', '\u062a\u0627\u0633\u0639 \u0639\u0634\u0631', '\u0639\u0634\u0631\u0648\u0646'];
// Arabic subsection letters, written out by name ("alif -" = A., "ba -" = B.).
const _AR_LETTER_NAMES = ['\u0623\u0644\u0641', '\u0628\u0627\u0621', '\u062c\u064a\u0645', '\u062f\u0627\u0644', '\u0647\u0627\u0621', '\u0648\u0627\u0648', '\u0632\u0627\u064a', '\u062d\u0627\u0621', '\u0637\u0627\u0621', '\u064a\u0627\u0621', '\u0643\u0627\u0641', '\u0644\u0627\u0645', '\u0645\u064a\u0645', '\u0646\u0648\u0646', '\u0633\u064a\u0646', '\u0639\u064a\u0646', '\u0641\u0627\u0621', '\u0635\u0627\u062f', '\u0642\u0627\u0641', '\u0631\u0627\u0621', '\u0634\u064a\u0646', '\u062a\u0627\u0621', '\u062b\u0627\u0621', '\u062e\u0627\u0621', '\u0630\u0627\u0644', '\u0636\u0627\u062f', '\u0638\u0627\u0621', '\u063a\u064a\u0646'];
// Chinese numerals (section numbers "yi." = I., "er." = II.).
const _ZH_DIGITS = '\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d';
const _ZH_TEN = '\u5341';

/** Position (1-based) of a list letter of the Arabic or Cyrillic alphabet, or 0. */
export function foreignLetterIndex(s) {
  const t = String(s || '').trim();
  if (!t) return 0;
  const a = _ABJAD.indexOf(t);
  if (a >= 0) return a + 1;
  if (t === '\u0647' || t === '\u0647\u0640') return 5;
  if (t === '\u0627' || t === '\u0625') return 1;
  if (t.length === 1) {
    const c = _CYR.indexOf(t.toLowerCase());
    if (c >= 0) return c + 1;
  }
  return 0;
}

/** The value of a Chinese numeral from 1 to 99 ("shi er" = 12), or 0. */
export function chineseNumeralValue(s) {
  const t = String(s || '');
  if (!t || t.length > 3) return 0;
  const d = (ch) => _ZH_DIGITS.indexOf(ch) + 1;
  if (t.length === 1) return t === _ZH_TEN ? 10 : d(t);
  const at = t.indexOf(_ZH_TEN);
  if (at === -1 || t.lastIndexOf(_ZH_TEN) !== at) return 0;
  const tens = at === 0 ? 1 : (at === 1 ? d(t[0]) : 0);
  const units = at === t.length - 1 ? 0 : d(t[t.length - 1]);
  if (!tens || (at < t.length - 1 && !units) || (at === 1 && t.length === 2 && !tens)) return 0;
  return tens * 10 + units;
}

const _ZH_LABEL_RE = new RegExp('^\\s*([' + _ZH_DIGITS + _ZH_TEN + ']{1,3})[.\\u3001\\uff0e](?=\\s|$|\\S)');
const _AR_TANWEEN = /\u064b/g;

/**
 * The opening paragraph label of a text written the way the other originals write it, or null:
 * { raw, start, end, kind: 'arabic'|'roman'|'letter', value, text }.
 *   Chinese "yi." / "er." (= I., II.); Arabic "awwalan -" (= I.), "alif -" (= A.), "(alif)" (= (a)),
 *   "1 -" (= 1.); Cyrillic "a)" (= a)).
 * `text` names the label the Latin way ("II", "B", "3") so the reports read alike in every language.
 */
export function foreignLabel(text) {
  const t = String(text || '');
  let m = t.match(_ZH_LABEL_RE);
  if (m) {
    const v = chineseNumeralValue(m[1]);
    if (v) return { raw: m[1], start: m.index + m[0].indexOf(m[1]), end: m.index + m[0].indexOf(m[1]) + m[1].length + 1, kind: 'roman', value: v, text: _toRoman(v) };
  }
  if (/[\u0600-\u06ff]/.test(t.slice(0, 20))) {
    // "\u20191\u2018": the Arabic way of writing "(i)", the figure between turned quotation marks.
    m = t.match(/^\s*[\u2018\u2019'](\d{1,2})[\u2018\u2019'](?=\s|$)/);
    if (m) { const v = parseInt(m[1], 10); return { raw: m[1], start: m.index, end: m.index + m[0].length, kind: 'roman', value: v, text: _toRoman(v) }; }
    m = t.match(/^\s*(\d{1,4})[ \u00a0]?-(?=\s|$|[\u0600-\u06ff])/);
    if (m) return { raw: m[1], start: m.index + m[0].indexOf(m[1]), end: m.index + m[0].length, kind: 'arabic', value: parseInt(m[1], 10), text: m[1] };
    const head = t.replace(_AR_TANWEEN, '');
    // Ordinal adverbs and letter names, before " -".
    m = head.match(/^\s*([\u0600-\u06ff]+(?: [\u0600-\u06ff]+)?)[ \u00a0]?-/);
    if (m) {
      const w = m[1].trim();
      const o = _AR_ORDINALS.indexOf(w);
      if (o >= 0) return { raw: w, start: 0, end: m[0].length, kind: 'roman', value: o + 1, text: _toRoman(o + 1) };
      const n = _AR_LETTER_NAMES.indexOf(w);
      if (n >= 0) return { raw: w, start: 0, end: m[0].length, kind: 'letter', value: n + 1, text: String.fromCharCode(65 + n) };
    }
  }
  m = t.match(/^\s*\(?([\u0600-\u06ff\u0430-\u044f\u0410-\u042f]{1,2})\)(?=\s|$|\S)/);
  if (m) {
    const v = foreignLetterIndex(m[1]);
    if (v) return { raw: m[1], start: m.index, end: m.index + m[0].length, kind: 'letter', value: v, text: String.fromCharCode(64 + v) };
  }
  return null;
}

function _toRoman(n) {
  const r = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of r) while (n >= v) { out += s; n -= v; }
  return out;
}
