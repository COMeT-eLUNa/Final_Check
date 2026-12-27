/**
 * risk-areas.js - The tab "High-risk areas" (and its part of the reports): the findings once more, grouped by the
 * areas where a mistake does most harm. It finds nothing new. Each finding is in ONE area only, and an area with
 * nothing to show says why: no issues detected, nothing of the kind in the files, or its checks switched off.
 *
 * A figure is money, a casualty count or part of a date by the words AROUND IT, never by those of the whole
 * paragraph, and always by whole words: "deadline" is not "dead" and "Europe" is not "euro".
 *
 * Pure (no DOM). ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { findSymbols, linkSpans, romanNumerals, symbolOfUrl } from '../modules/final-check/un-checks.js';
import { monthsOf, weekdaysOf } from '../modules/final-check/changed.js';
import { CHECKS } from './check-catalog.js';

export const RISK_TITLE = 'High-risk areas';
export const RISK_NOTE = 'The same findings, grouped by the areas where a mistake does most harm. The number is the one each finding has in the full list.';

// ---- Money ----
const _SIGN = '[$\u20ac\u00a3\u00a5]';
const _CURRENCY = '(?:' + _SIGN + '|(?<!\\p{L})(?:USD|EUR|GBP|CHF|dollars?|d\u00f3lar(?:es)?|euros?|francs?|francos?|pounds?|libras? esterlinas?|\u0434\u043e\u043b\u043b\\p{L}*|\u0435\u0432\u0440\u043e)(?!\\p{L})|\u7f8e\u5143|\u6b27\u5143|\u062f\u0648\u0644\u0627\u0631|\u064a\u0648\u0631\u0648)';
// What may stand between a figure and its currency: more figures, magnitudes and small words ("20 y 30 millones de d\u00f3lares").
const _BETWEEN = '(?:[\\s\\d.,\\-\u2013\u4e07\u4ebf]|(?<!\\p{L})d[\'\u2019]|(?<!\\p{L})(?:thousand|million|billion|trillion|mil|mill\u00f3n|millones|billones|mille|millions?|milliards?|de|to|and|y|a|et|\u00e0|US|United States|\u0442\u044b\u0441|\u043c\u043b\u043d|\u043c\u043b\u0440\u0434|\u0442\u044b\u0441\u044f\u0447\\p{L}*|\u043c\u0438\u043b\u043b\u0438\\p{L}*|\u0434\u043e\u043b\u043b|\u0645\u0644\u064a\u0648\u0646|\u0628\u0644\u064a\u0648\u0646|\u0645\u0644\u064a\u0627\u0631|\u0623\u0644\u0641)(?!\\p{L}))*';
const _MONEY_IN = new RegExp(_CURRENCY, 'iu');
const _MONEY_BEFORE = new RegExp('(?:' + _SIGN + '|(?<!\\p{L})(?:USD|EUR|GBP|CHF))[\\s]*$', 'iu');
const _MONEY_AFTER = new RegExp('^' + _BETWEEN + _CURRENCY, 'iu');
const _MONEY_ANY = new RegExp('(?:' + _SIGN + '|(?<!\\p{L})(?:USD|EUR|GBP|CHF))\\s*\\d|\\d' + _BETWEEN + _CURRENCY, 'iu');

// ---- Killed and injured ----
// The Spanish "bajas" is also "low" ("tasas m\u00e1s bajas"): only "bajas civiles" and the like. Nor is every "dead" a person:
// "peso muerto" (tonnage), "punto muerto" (a stalemate), the Dead Sea.
const _CASUALTIES = new RegExp('(?<!\\p{L})(?:' + [
  'killed|killings?|dead(?![ -](?:sea|weight|end|letter|lock))|deaths?|died|casualt(?:y|ies)|injur(?:y|ies|ed)|wounded|fatalit(?:y|ies)|victims?',
  '(?<!\\b(?:mar|peso|punto|letra|tiempo) )muert[oae]s?|muri\u00f3|murieron|fallecid[oa]s?|fallecimientos?|fallecieron|herid[oa]s?|asesinad[oa]s?|v\u00edctimas?|bajas (?:civiles|mortales|humanas)',
  'tu\u00e9e?s?|(?<!\\b(?:mer|point|temps|lettre) )morte?s?|d\u00e9c\u00e8s|d\u00e9c\u00e9d\u00e9e?s?|bless\u00e9e?s?|victimes?'
].join('|') + ')(?!\\p{L})' +
  '|(?<!\\p{L})(?:\u0443\u0431\u0438\u0442|\u043f\u043e\u0433\u0438\u0431|\u0440\u0430\u043d\u0435\u043d|\u0436\u0435\u0440\u0442\u0432|\u0441\u043c\u0435\u0440\u0442|\u0443\u043c\u0435\u0440\u043b)' +
  '|\u6b7b\u4ea1|\u6b7b\u4f24|\u6b7b\u8005|\u4f24\u4ea1|\u4f24\u8005|\u53d7\u4f24|\u4e27\u751f|\u9047\u96be|\u906e\u5bb3|\u53d7\u5bb3|\u88ab\u6740|\u6740\u5bb3|\u6253\u6b7b' +
  '|(?<!\\p{L})[\u0648\u0641\u0628\u0644\u0643]?(?:\u0627\u0644|\u0644)?(?:\u0642\u062a\u0644|\u0645\u0642\u062a\u0644|\u0642\u062a\u064a\u0644|\u062c\u0631\u062d|\u062c\u0631\u064a\u062d|\u0648\u0641\u0627\u0629|\u0648\u0641\u064a\u0627\u062a|\u0636\u062d\u0627\u064a\u0627|\u0645\u0635\u0627\u0628)', 'iu');

const _SANCTION = /(?<![A-Za-z])[A-Z]{2}[ie]\.\d{3}(?!\d)/;
// Between a figure and its month: "8 to 19 March", "19 de marzo", "1er mai".
const _DATE_GAP = /^(?:st|nd|rd|th|er)?(?:[\s\d.,\-\u2013\u00ba]|(?<!\p{L})(?:de|del|al|a|y|e|to|and|of|et|au|\u0438|\u043f\u043e|\u0625\u0644\u0649)(?!\p{L})|(?<=\d)(?:st|nd|rd|th|er))*$/iu;

const _text = (model, id) => (model && id !== null && id !== undefined && model.paras[id] ? model.paras[id].text || '' : '');

/** The stretches a finding marks, on both sides: [{ text, start, end, para, lang }]. */
function _marks(row, ctx) {
  const i = row.issue || {}, out = [];
  for (const [model, id, spans, lang] of [[ctx.src, i.srcParaId, i.srcSpans, ctx.srcLang], [ctx.tgt, i.tgtParaId, i.tgtSpans, 'es']]) {
    const text = _text(model, id);
    if (!text) continue;
    for (const s of spans || []) if (!s.soft) out.push({ text, start: Math.max(0, s.start), end: s.end, para: model.paras[id], lang });
  }
  return out;
}

export function isMoney(m) {
  return _MONEY_IN.test(m.text.slice(m.start, m.end)) || _MONEY_BEFORE.test(m.text.slice(Math.max(0, m.start - 6), m.start)) ||
    _MONEY_AFTER.test(m.text.slice(m.end, m.end + 60));
}

/** The sentence around a stretch names the killed or the injured. */
export function isCasualty(m) {
  const cut = /[.!?;\u061f\u061b](?=\s)|[\u3002\uff1b]/g;
  let from = 0, to = m.text.length, x;
  while ((x = cut.exec(m.text)) !== null) {
    if (x.index < m.start) from = x.index + 1;
    else if (x.index >= m.end) { to = x.index; break; }
  }
  return _CASUALTIES.test(m.text.slice(from, to));
}

/** The figure is the day or the year of a date. */
export function isInDate(m) {
  // The minutes of a time ("10:48 6 March") stand beside the date and are not part of it.
  if (/\d[:.]$/.test(m.text.slice(0, m.start)) || /^\s+\d/.test(m.text.slice(m.end))) return false;
  return monthsOf(m.text, m.lang).some(x => (x.start < m.end && m.start < x.end) ||
    (x.start >= m.end && x.start - m.end <= 16 && _DATE_GAP.test(m.text.slice(m.end, x.start))) ||
    (m.start >= x.end && m.start - x.end <= 5 && _DATE_GAP.test(m.text.slice(x.end, m.start))));
}

const _opensUnDoc = (m) => linkSpans(m.para).some(l => l.start < m.end && m.start < l.end && symbolOfUrl(l.url));
const _FIGURES = ['numbers', 'numformat'];
const _isFigure = (r) => _FIGURES.indexOf(r.check) !== -1;

/**
 * The areas, in order: a finding goes to the FIRST that takes it.
 *   checks  the checks it depends on (all off: the area was not looked at)
 *   takes   whether a finding belongs here
 *   has     whether a paragraph holds something of the kind; without it, always
 */
const AREAS = [
  { name: 'UN document symbols and their links (S/..., A/..., E/...)', checks: ['docsymbols', 'symlinks', 'hyperlinks', 'linktable'],
    takes: (r, ms) => r.check === 'docsymbols' || r.check === 'symlinks' || ((r.check === 'hyperlinks' || r.check === 'linktable') && ms.some(_opensUnDoc)),
    has: (p) => findSymbols(p.text).length > 0 || linkSpans(p).some(l => symbolOfUrl(l.url)) },
  { name: 'Title page', checks: ['masthead'], takes: (r) => r.check === 'masthead' },
  { name: 'Names on sanctions lists', checks: ['sanctions'], takes: (r) => r.check === 'sanctions', has: (p) => _SANCTION.test(p.text) },
  { name: 'Amounts of money', checks: ['numbers', 'numformat', 'currency'],
    takes: (r, ms) => r.check === 'currency' || (_isFigure(r) && ms.some(isMoney)), has: (p) => _MONEY_ANY.test(p.text) },
  { name: 'Dates and days of the week', checks: ['numbers', 'dates'],
    takes: (r, ms) => r.check === 'dates' || isDateChange(r.issue) || (_isFigure(r) && ms.some(isInDate)),
    has: (p, lang) => monthsOf(p.text, lang).length > 0 || weekdaysOf(p.text, lang).length > 0 },
  { name: 'Numbers of people killed or injured', checks: _FIGURES,
    takes: (r, ms) => _isFigure(r) && ms.some(isCasualty), has: (p) => _CASUALTIES.test(p.text) },
  { name: 'Other figures', checks: _FIGURES, takes: _isFigure, has: (p) => /\d/.test(p.text) },
  { name: 'Roman numerals and ordinals', checks: ['romans', 'ordsigns'], takes: (r) => r.check === 'romans' || r.check === 'ordsigns',
    has: (p) => romanNumerals(p.text).length > 0 || /\d\.?[\u00ba\u00aa\u00b0\u02da]/.test(p.text) }
];

/** A day of the week or a month that changed: reported by the check of the figures, and not a figure. */
export function isDateChange(issue) {
  return !!issue && issue.check === 'numbers' && /^chg-(?:weekday|month)@/.test(issue.sigKey || '');
}

/** The category a finding is listed under. */
export function categoryOf(issue) {
  if (isDateChange(issue)) return CHECKS.dates.category;
  return CHECKS[issue.check] ? CHECKS[issue.check].category : issue.check;
}

// Which areas have something in a pair of files: worked out once for each pair.
const _present = new WeakMap();
function _areasPresent(ctx) {
  const known = _present.get(ctx.src);
  if (known && known.tgt === ctx.tgt && known.lang === ctx.srcLang) return known.list;
  const list = AREAS.map(a => !a.has || ctx.src.paras.some(p => p.text && a.has(p, ctx.srcLang)) || ctx.tgt.paras.some(p => p.text && a.has(p, 'es')));
  _present.set(ctx.src, { tgt: ctx.tgt, lang: ctx.srcLang, list });
  return list;
}

/**
 * @param {Object} o
 * @param {Array}  o.rows        the findings of the table ({ check, sig, issue... })
 * @param {Set}    o.dismissed   the signatures dismissed
 * @param {Object} o.checks      { <check>: whether it was on in the analysis }
 * @param {Object} o.src, o.tgt  the two models
 * @param {string} o.srcLang
 * @returns {Array<{ name, status, rows }>}
 */
export function riskAreas(o) {
  const out = AREAS.map(a => ({ name: a.name, status: '', rows: [], gone: 0 }));
  for (const r of o.rows) {
    const ms = _marks(r, o);
    const k = AREAS.findIndex(a => a.checks.indexOf(r.check) !== -1 && a.takes(r, ms));
    if (k === -1) continue;
    if (o.dismissed.has(r.sig)) out[k].gone++; else out[k].rows.push(r);
  }
  const present = _areasPresent(o);
  AREAS.forEach((a, k) => {
    const off = a.checks.filter(id => o.checks && o.checks[id] === false);
    const s = out[k], n = s.rows.length;
    if (n) s.status = n === 1 ? '1 issue' : n + ' issues';
    else if (s.gone) s.status = 'No issues left (' + s.gone + ' dismissed)';
    else if (off.length === a.checks.length) { s.status = 'Not checked (switched off in Checks)'; return; }
    else if (!present[k]) { s.status = 'None in these files'; return; }
    else s.status = 'No issues detected';
    if (off.length) s.status += ' (switched off: ' + off.map(id => CHECKS[id].label).join(', ') + ')';
  });
  return out.map(({ name, status, rows }) => ({ name, status, rows }));
}
