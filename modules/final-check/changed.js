/**
 * changed.js - What a translation CHANGED: a figure, a month, a day of the week, a reference ("article 4" -> "articulo 5") or a small
 * number ("3 countries" -> "cuatro paises") that is one thing in the original and another in the translation.
 * SAME FILE in COMeT and in the stand-alone Final Check app.
 *
 * The figures check (checks.js) asks whether each figure of the original is somewhere NEAR (the paragraph, the one
 * before and the one after: sentences move), so a figure the next paragraph happens to have was never missed; it
 * leaves 0-10 out (Spanish writes them in words) and does not read months. Mistakes put on purpose in real
 * translations showed it (audit, 2026-12-23: 8 of 21 months found, no small number, 11 of 24 figures in a
 * resolution). Here BOTH sides must disagree inside the paragraph: the original says A and the translation does
 * not, the translation says B and the original does not. When the paragraphs around explain both, the text only
 * moved. Always a warning.
 *
 * Pure: no DOM, no chrome. ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

const _touches = (spans, a, b) => (spans || []).some(x => a < x.end && b > x.start);

// ------------------------------------------------------------------
// Months
// ------------------------------------------------------------------

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'Sept(?:ember)?', 'October', 'November', 'December'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'sep?tiembre', 'octubre', 'noviembre', 'diciembre'],
  fr: ['janvier', 'f\u00e9vrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'ao\u00fbt', 'septembre', 'octobre', 'novembre', 'd\u00e9cembre'],
  ru: ['\u044f\u043d\u0432\u0430\u0440[\u044f\u044c\u0435]', '\u0444\u0435\u0432\u0440\u0430\u043b[\u044f\u044c\u0435]', '\u043c\u0430\u0440\u0442[\u0430\u0435]?', '\u0430\u043f\u0440\u0435\u043b[\u044f\u044c\u0435]', '\u043c\u0430[\u044f\u0439\u0435]', '\u0438\u044e\u043d[\u044f\u044c\u0435]', '\u0438\u044e\u043b[\u044f\u044c\u0435]', '\u0430\u0432\u0433\u0443\u0441\u0442[\u0430\u0435]?', '\u0441\u0435\u043d\u0442\u044f\u0431\u0440[\u044f\u044c\u0435]', '\u043e\u043a\u0442\u044f\u0431\u0440[\u044f\u044c\u0435]', '\u043d\u043e\u044f\u0431\u0440[\u044f\u044c\u0435]', '\u0434\u0435\u043a\u0430\u0431\u0440[\u044f\u044c\u0435]'],
  ar: ['\u064a\u0646\u0627\u064a\u0631|\u0643\u0627\u0646\u0648\u0646 \u0627\u0644\u062b\u0627\u0646\u064a', '\u0641\u0628\u0631\u0627\u064a\u0631|\u0634\u0628\u0627\u0637', '\u0645\u0627\u0631\u0633|\u0622\u0630\u0627\u0631', '\u0623\u0628\u0631\u064a\u0644|\u0646\u064a\u0633\u0627\u0646', '\u0645\u0627\u064a\u0648|\u0623\u064a\u0627\u0631', '\u064a\u0648\u0646\u064a\u0647|\u062d\u0632\u064a\u0631\u0627\u0646', '\u064a\u0648\u0644\u064a\u0647|\u062a\u0645\u0648\u0632', '\u0623\u063a\u0633\u0637\u0633|\u0622\u0628', '\u0633\u0628\u062a\u0645\u0628\u0631|\u0623\u064a\u0644\u0648\u0644', '\u0623\u0643\u062a\u0648\u0628\u0631|\u062a\u0634\u0631\u064a\u0646 \u0627\u0644\u0623\u0648\u0644', '\u0646\u0648\u0641\u0645\u0628\u0631|\u062a\u0634\u0631\u064a\u0646 \u0627\u0644\u062b\u0627\u0646\u064a', '\u062f\u064a\u0633\u0645\u0628\u0631|\u0643\u0627\u0646\u0648\u0646 \u0627\u0644\u0623\u0648\u0644']
};
const _monthRe = {};
/** The months a text names: [{ v: 1-12, start, end, raw }]. */
export function monthsOf(text, lang) {
  const t = String(text || ''), out = [];
  let m;
  if (lang === 'zh') {
    const re = /(?<!\d)(1[0-2]|[1-9])[ ]?\u6708/g;
    while ((m = re.exec(t)) !== null) out.push({ v: +m[1], start: m.index, end: m.index + m[0].length, raw: m[0] });
    return out;
  }
  if (!MONTHS[lang]) return out;
  if (!_monthRe[lang]) _monthRe[lang] = MONTHS[lang].map(x => new RegExp('(?<![\\p{L}])' + (lang === 'ar' ? '(?:[\u0648\u0628\u0644\u0641])?' : '') + '(?:' + x + ')(?![\\p{L}])', 'gu'));
  _monthRe[lang].forEach((re, i) => { re.lastIndex = 0; while ((m = re.exec(t)) !== null) out.push({ v: i + 1, start: m.index, end: m.index + m[0].length, raw: m[0] }); });
  return out.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------------
// Days of the week
// ------------------------------------------------------------------

// Sunday first, as Date.getUTCDay counts. The Russian "\u0441\u0440\u0435\u0434\u0430" is also "environment" and the Arabic names are also
// numbers ("two", "one"): those count only beside a date, or after the word for "day".
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  es: ['domingo', 'lunes', 'martes', 'mi\u00e9rcoles', 'jueves', 'viernes', 's\u00e1bado'],
  fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
  ru: ['\u0432\u043e\u0441\u043a\u0440\u0435\u0441\u0435\u043d\u044c[\u0435\u044f\u044e]', '\u043f\u043e\u043d\u0435\u0434\u0435\u043b\u044c\u043d\u0438\u043a\\p{L}{0,2}', '\u0432\u0442\u043e\u0440\u043d\u0438\u043a\\p{L}{0,2}', '\u0441\u0440\u0435\u0434[\u0430\u0443](?=,?[ \u00a0]*\\d)', '\u0447\u0435\u0442\u0432\u0435\u0440\u0433\\p{L}{0,2}', '\u043f\u044f\u0442\u043d\u0438\u0446\\p{L}{1,2}', '\u0441\u0443\u0431\u0431\u043e\u0442\\p{L}{1,2}'],
  ar: ['\u0627\u0644\u0623\u062d\u062f', '\u0627\u0644(?:\u0627|\u0625)\u062b\u0646\u064a\u0646', '\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621', '\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621', '\u0627\u0644\u062e\u0645\u064a\u0633', '\u0627\u0644\u062c\u0645\u0639\u0629', '\u0627\u0644\u0633\u0628\u062a']
};
const _dayRe = {};
/** The days of the week a text names: [{ v: 0-6, start, end, raw }]. */
export function weekdaysOf(text, lang) {
  const t = String(text || ''), out = [];
  let m;
  if (lang === 'zh') {
    const re = /(?:\u661f\u671f|\u793c\u62dc|(?<![\d\u4e00\u4e8c\u4e24\u4e09\u6bcf\u51e0])\u5468)([\u65e5\u5929\u4e00\u4e8c\u4e09\u56db\u4e94\u516d])(?![\u4e2a\u6b21\u5e74\u5929])/g;
    while ((m = re.exec(t)) !== null) out.push({ v: m[1] === '\u5929' ? 0 : '\u65e5\u4e00\u4e8c\u4e09\u56db\u4e94\u516d'.indexOf(m[1]), start: m.index, end: m.index + m[0].length, raw: m[0] });
    return out;
  }
  if (!DAYS[lang]) return out;
  if (!_dayRe[lang]) _dayRe[lang] = DAYS[lang].map(x => (lang === 'ar'
    ? new RegExp('(?<=\u064a\u0648\u0645[ \u00a0])' + x + '(?!\\p{L})|(?<!\\p{L})' + x + '(?=[ \u00a0,\u060c]*\\d)', 'gu')
    : new RegExp('(?<!\\p{L})(?:' + x + ')(?!\\p{L})', lang === 'en' ? 'gu' : 'giu')));
  _dayRe[lang].forEach((re, i) => { re.lastIndex = 0; while ((m = re.exec(t)) !== null) out.push({ v: i, start: m.index, end: m.index + m[0].length, raw: m[0] }); });
  return out.sort((a, b) => a.start - b.start);
}
/** What the calendar says of the date right after a day of the week in Spanish ("martes 10 de marzo de 2027"), or ''. */
function _calendarNote(tText, day) {
  const m = /^,?[ \u00a0]*(\d{1,2})[ \u00a0]+de[ \u00a0]+(\p{L}+)[ \u00a0]+de[ \u00a0]+(\d{4})(?!\d)/u.exec(String(tText).slice(day.end));
  const mon = m ? monthsOf(m[2].toLowerCase(), 'es')[0] : null;
  if (!mon) return '';
  const d = new Date(Date.UTC(+m[3], mon.v - 1, +m[1]));
  return d.getUTCDate() === +m[1] ? 'That date is a ' + DAYS.en[d.getUTCDay()] + ' (' + DAYS.es[d.getUTCDay()] + ').' : '';
}

// ------------------------------------------------------------------
// References: article 4, para. 12, annex 3, Goal 17
// ------------------------------------------------------------------

const REFS = {
  en: { art: 'articles?|arts?\\.', para: 'paragraphs?|paras?\\.', annex: 'annex(?:es)?', chap: 'chapters?|chaps?\\.', sect: 'sections?|sects?\\.', goal: 'goals?|SDGs?', rule: 'rules?', table: 'tables?', fig: 'figures?', rec: 'recommendations?', act: 'actions?', item: 'items?' },
  es: { art: 'art\u00edculos?|arts?\\.', para: 'p\u00e1rrafos?|p\u00e1rrs?\\.', annex: 'anexos?', chap: 'cap\u00edtulos?|caps?\\.', sect: 'secci(?:\u00f3n|ones)|seccs?\\.', goal: 'objetivos?|ODS', rule: 'reglas?|art\u00edculos?', table: 'cuadros?|tablas?', fig: 'figuras?|gr\u00e1ficos?', rec: 'recomendaci(?:\u00f3n|ones)', act: 'acci(?:\u00f3n|ones)|medidas?', item: 'temas?' },
  fr: { art: 'articles?|arts?\\.', para: 'paragraphes?|par\\.', annex: 'annexes?', chap: 'chapitres?|chap\\.', sect: 'sections?|sect\\.', goal: 'objectifs?|ODD', table: 'tableaux?', fig: 'figures?', rec: 'recommandations?', act: 'mesures?|actions?' },
  ru: { art: '\u0441\u0442\u0430\u0442\u044c?\\p{L}*|\u0441\u0442\\.', para: '\u043f\u0443\u043d\u043a\u0442\\p{L}*|\u043f\\.', annex: '\u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\\p{L}*', goal: '\u0446\u0435\u043b[\u044c\u0438\u0435]\\p{L}*|\u0426\u0423\u0420' }
};
const _refRe = {};
/** The numbered references of a text: [{ kind, v, start, end, raw }]; "articles 4, 5 and 6" is three. */
export function refsOf(text, lang) {
  const t = String(text || ''), out = [];
  const R = REFS[lang];
  if (!R || !/\d/.test(t)) return out;
  if (!_refRe[lang]) _refRe[lang] = Object.keys(R).map(k => [k, new RegExp('(?<![\\p{L}])(?:' + R[k] + ')[ \\u00a0]+(?:n[\\u00ba\\u00b0o]\\.?[ \\u00a0]*)?(\\d{1,3}(?![\\d/]|[.,]\\d)(?:[ \\u00a0]?\\([a-z0-9]{1,4}\\))*(?:(?:,[ \\u00a0]|[ \\u00a0](?:and|or|to|y|o|a|al|et|ou|\u00e0|\u0438|\u0438\u043b\u0438)[ \\u00a0]|[\\u2013-])\\d{1,3}(?![\\d/]|[.,]\\d|[ \\u00a0]+(?:de[ ])?\\p{L}*(?:ary|er|ch|il|ay|une|uly|ust|ber|ero|zo|yo|io|re)(?![\\p{L}]))(?:[ \\u00a0]?\\([a-z0-9]{1,4}\\))*)*)', 'giu')]);
  for (const [kind, re] of _refRe[lang]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(t)) !== null) {
      const at = m.index + m[0].length - m[1].length;
      const nr = /(?<![\d(])\d{1,3}(?!\d)/g;
      let n;
      while ((n = nr.exec(m[1])) !== null) out.push({ kind, v: +n[0], start: at + n.index, end: at + n.index + n[0].length, raw: n[0] });
    }
  }
  return out;
}

// ------------------------------------------------------------------
// Small numbers
// ------------------------------------------------------------------

// Small numbers written in words, 2 to 10, by language. SMALL_CARD: the plain cardinals, the only words judged.
// SMALL_ANY: every other word that says the number ("both", "third", "trimestre"), which only EXPLAINS one.
const SMALL_CARD = {
  en: ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
  es: ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'],
  fr: ['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']
};
const SMALL_ANY = {
  en: ['second|both|twice|double|twofold|two-?\\w+|half|pair|couple|dual|bi\\w+|either|other|twin|semi\\w*', 'third|thrice|tri\\w+|three-?\\w+|quarter\\w*', 'fourth|quarter\\w*|quadr\\w+|four-?\\w+', 'fifth|quin\\w+|five-?\\w+', 'sixth|half|semi\\w*|six-?\\w+|biannual\\w*', 'seventh|seven-?\\w+', 'eighth|eight-?\\w+', 'ninth|nine-?\\w+', 'tenth|decade\\w*|ten-?\\w+|decimal'],
  es: ['segund\\w+|amb[ao]s|doble\\w*|sendos|mitad|medi[ao]\\w*|par|bi\\w+|dual|dupl\\w+|otr[ao]s?|semi\\w*', 'tercer\\w*|tercio\\w*|tripl\\w+|tri\\w+', 'cuart\\w+|cu\\u00e1drupl\\w+|cuatri\\w+|cuadri\\w+', 'quint\\w+|quin\\w+', 'sext\\w+|semestr\\w+|seis\\w+', 's\\u00e9ptim\\w+|siete\\w+', 'octav\\w+', 'noven\\w+', 'd\\u00e9cim\\w+|decen\\w+|d\\u00e9cad\\w+'],
  fr: ['deuxi\\w+|second\\w*|double\\w*|moiti\\w+|bi\\w+', 'troisi\\w+|tiers|tri\\w+', 'quatri\\w+|quart\\w*|trimestr\\w+', 'cinqui\\w+|quin\\w+', 'sixi\\w+|semestr\\w+', 'septi\\w+', 'huiti\\w+', 'neuvi\\w+|neuf\\w+', 'dixi\\w+|d\\u00e9c\\w+|dizain\\w+'],
  ru: ['\u0434\u0432[\u0430\u0435\u0443\u043e]\\S*|\u043e\u0431[\u0430\u0435]\\S*|\u0432\u0442\u043e\u0440\\S*', '\u0442\u0440[\u0438\u0435\u0451]\\S*', '\u0447\u0435\u0442\u044b\u0440\\S*|\u0447\u0435\u0442\u0432\\S*|\u043a\u0432\u0430\u0440\u0442\u0430\u043b\\S*', '\u043f\u044f\u0442\\S*', '\u0448\u0435\u0441\u0442\\S*|\u043f\u043e\u043b\u0443\u0433\u043e\u0434\\S*', '\u0441\u0435\u043c[\u044c\u0438\u0435]\\S*|\u0441\u0435\u0434\u044c\u043c\\S*', '\u0432\u043e\u0441[\u0435\u044c]\\S*', '\u0434\u0435\u0432\u044f\u0442\\S*', '\u0434\u0435\u0441\u044f\u0442\\S*'],
  zh: ['[\u4e8c\u4e24\u5169\u53cc]', '[\u4e09\u5b63]', '[\u56db\u5b63]', '\u4e94', '\u516d|\u534a\u5e74', '\u4e03', '\u516b', '\u4e5d', '\u5341']
};
const _smallRe = {};
/** The numbers 2-10 a text says in any way at all (figures, words, ordinals, "both"...). */
function _smallAny(text, lang) {
  const out = new Set();
  const t = String(text || '');
  const re = /\d+/g;
  let m;
  while ((m = re.exec(t)) !== null) { const v = parseInt(m[0], 10); if (v >= 2 && v <= 10) out.add(v); }
  if (!_smallRe[lang]) {
    const card = SMALL_CARD[lang] || [], any = SMALL_ANY[lang] || [];
    _smallRe[lang] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => {
      const alt = [card[i], any[i]].filter(Boolean).join('|');
      return alt ? new RegExp(lang === 'zh' ? alt : '(?<![\\p{L}\\p{N}])(?:' + alt.replace(/\\w/g, '\\p{L}') + ')(?![\\p{L}\\p{N}])', 'iu') : null;
    });
  }
  _smallRe[lang].forEach((r, i) => { if (r && r.test(t)) out.add(i + 2); });
  return out;
}
/** The numbers 2-10 a text counts with: a figure on its own, not a label nor part of a date, a time, a symbol, a
 *  range or a percentage with decimals; or a cardinal in words. [{ v, start, end, raw }] */
function _smallCounts(text, lang, orig, guards) {
  const t = String(text || ''), out = [];
  const re = /(?<![\d.,\/:\u2013\u2010\u2011\u2012\u2212$\u20ac\u00a3-])(?<![\p{L}])(\d{1,2})(?![\p{L}\d\/:\u2013\u2010\u2011\u2012\u00ba\u00aa\u00b0-]|[.,]\d)/gu;
  let m;
  while ((m = re.exec(t)) !== null) {
    const v = parseInt(m[1], 10);
    if (v < 2 || v > 10 || m[1][0] === '0' || _touches(guards, m.index, m.index + m[1].length)) continue;
    const before = t.slice(Math.max(0, m.index - 24), m.index), after = t.slice(m.index + m[1].length, m.index + m[1].length + 14);
    if (/\p{Lu}[\p{L}.]*[ \u00a0]$/u.test(before) || /[(\[]$/.test(before) || /^[)\]]/.test(after)) continue;
    if (/^[ \u00a0](?:a\.?[ \u00a0]?m|p\.?[ \u00a0]?m|h\b|horas?|heures?|de [a-z]+ de \d|\p{Lu}|janvier|f\u00e9vrier|mars|avril|mai|juin|juillet|ao\u00fbt|septembre|octobre|novembre|d\u00e9cembre|de (?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic))/u.test(after)) continue;
    out.push({ v, start: m.index, end: m.index + m[1].length, raw: String(orig || t).slice(m.index, m.index + m[1].length) });
  }
  const card = SMALL_CARD[lang];
  if (card) {
    const rw = new RegExp('(?<![\\p{L}\\p{N}-])(' + card.join('|') + ')(?![\\p{L}\\p{N}-])', 'giu');
    while ((m = rw.exec(t)) !== null) out.push({ v: card.indexOf(m[1].toLowerCase()) + 2, start: m.index, end: m.index + m[1].length, raw: m[1] });
  }
  return out;
}

/**
 * A small number CHANGED ("3 countries" -> "cuatro paises"). The figures check leaves 0-10 out, because Spanish
 * writes them in words, so nothing said it (audit, 2026-12-23). Reported only when both sides disagree: the
 * original counts with a number the translation does not say in any way, and the translation with another one the
 * original does not say. Returns { s, t } or null.
 */
function _smallChanged(o) {
  const { srcLang } = o;
  if (srcLang === 'ar') return null;   // its number words are not read
  const ss = _smallCounts(o.sNum, srcLang, o.sText, o.sGuards);
  if (!ss.length) return null;
  const tt = _smallCounts(o.tText, 'es', o.tText, o.tGuards);
  if (!tt.length) return null;
  const tAny = _smallAny(o.tText + '\n' + o.tAround, 'es'), sAny = _smallAny(o.sNum + '\n' + o.sAround, srcLang);
  const s = ss.filter(x => !tAny.has(x.v)), t = tt.filter(x => !sAny.has(x.v));
  const sv = new Set(s.map(x => x.v)), tv = new Set(t.map(x => x.v));
  return sv.size === 1 && tv.size === 1 ? { s: s[0], t: t[0] } : null;
}

// ------------------------------------------------------------------
// The comparison
// ------------------------------------------------------------------

/** The values one side has and the other does not, when each side has one or two of its own; else null. */
function _swap(ss, tt, sNear, tNear) {
  const sv = new Set(ss.map(x => x.v)), tv = new Set(tt.map(x => x.v));
  const s = ss.filter(x => !tv.has(x.v)), t = tt.filter(x => !sv.has(x.v));
  const a = new Set(s.map(x => x.v)), b = new Set(t.map(x => x.v));
  if (!a.size || a.size !== b.size || a.size > 2) return null;
  // The paragraphs around explain BOTH: the sentence moved.
  if ([...a].every(v => tNear.has(v)) && [...b].every(v => sNear.has(v))) return null;
  return { s: s[0], t: t[0] };
}
const _set = (list) => new Set(list.map(x => x.v));

/**
 * What changed between a paragraph of the original and its translation.
 * @param {Object} o  sText, tText; sNum: the original with English numerals (same length); sAround (English
 *   numerals), tAround: the paragraphs before and after; srcLang; sFacts / tFacts, sNearFacts / tNearFacts: the
 *   figures of each ({ value, start, end, raw }); sGuards / tGuards: spans never read (symbols, addresses);
 *   sSkip / tSkip: length of the paragraph's own label.
 *   `scale` [value, value]: the same digits with another value (decimal point read as thousands).
 * @returns {Array<{ kind: 'ref'|'month'|'weekday'|'figure'|'small', s: {start,end,raw}, t: {start,end,raw} }>}
 */
export function changedParts(o) {
  const out = [], lang = o.srcLang || 'en';
  const add = (kind, r, extra) => { if (r && !out.some(x => _touches([x.s], r.s.start, r.s.end))) out.push(Object.assign({ kind, s: r.s, t: r.t }, extra)); };
  // References, kind by kind.
  const sR = refsOf(o.sNum, lang), tR = refsOf(o.tText, 'es');
  if (sR.length && tR.length) {
    const sN = refsOf(o.sAround, lang), tN = refsOf(o.tAround, 'es');
    const other = (l, m, kind, v) => l.some(x => x.kind !== kind && x.v === v && !m.some(y => y.kind === x.kind && y.v === v));
    for (const kind of new Set(sR.map(x => x.kind))) {
      const of = (l) => l.filter(x => x.kind === kind);
      const a = of(sR), b = of(tR);
      if (!b.length) continue;
      const r = _swap(a, b, _set(of(sN)), _set(of(tN)));
      // The number is there under another word ("rule 4" / "articulo 4"): another way of citing.
      if (r && !other(tR, sR, kind, r.s.v) && !other(sR, tR, kind, r.t.v)) add('ref', r);
    }
  }
  // Months.
  const sM = monthsOf(o.sNum, lang), tM = monthsOf(o.tText, 'es');
  if (sM.length && tM.length) add('month', _swap(sM, tM, _set(monthsOf(o.sAround, lang)), _set(monthsOf(o.tAround, 'es'))));
  // Days of the week, with what the calendar says when the date is whole.
  const sD = weekdaysOf(o.sText, lang), tD = weekdaysOf(o.tText, 'es');
  if (sD.length && tD.length) {
    const r = _swap(sD, tD, _set(weekdaysOf(o.sAround, lang)), _set(weekdaysOf(o.tAround, 'es')));
    if (r) add('weekday', r, { note: _calendarNote(o.tText, r.t) });
  }
  // Figures over 10.
  // 2.977 billion and 2 977 million come out of the multiplication a hair apart.
  const val = (v) => Number(Number(v).toPrecision(10));
  const big = (facts, guards, skip) => (facts || []).filter(f => f.start >= (skip || 0) && f.value > 10 && !_touches(guards, f.start, f.end)).map(f => ({ v: val(f.value), start: f.start, end: f.end, raw: f.raw, digits: String(f.raw).replace(/\D/g, ''), mag: f.magnitude || 1 }));
  const near = (facts) => new Set((facts || []).map(f => val(f.value)));
  const sB = big(o.sFacts, o.sGuards, o.sSkip), tB = big(o.tFacts, o.tGuards, o.tSkip);
  if (sB.length && tB.length) {
    const sHas = near(o.sFacts), tHas = near(o.tFacts);
    const r = _swap(sB.filter(x => !tHas.has(x.v)), tB.filter(x => !sHas.has(x.v)), near(o.sNearFacts), near(o.tNearFacts));
    if (r) {
      // "2.977 million" -> "2.977 millones": the same digits, a thousand times more (seen in a published report).
      const twin = r.s.mag !== 1 && r.t.mag !== 1 && r.s.digits === r.t.digits;
      const word = (t, x) => (x.mag === 1 ? x.raw : x.raw + ((String(t).slice(x.end).match(/^[ \u00a0]*(?:mil[ \u00a0]millones|[\u3400-\u9fff]|\p{L}{1,12})/u) || [''])[0]));
      const s1 = Object.assign({}, r.s, { raw: word(o.sText, r.s) }), t1 = Object.assign({}, r.t, { raw: word(o.tText, r.t) });
      add('figure', { s: s1, t: t1 }, twin ? { scale: [r.s.v, r.t.v] } : null);
    }
  }
  if (!out.some(x => x.kind === 'ref')) add('small', _smallChanged(o));
  return out;
}
