/**
 * list-sort.js - Puts an ENUMERATION in alphabetical order (user's request, 2026-11-16): lists of entities,
 * countries, organizations... ordered in the original and not in the translation ("IAEA, ICAO, UNDP,
 * UNESCO..." against "OIEA, OACI, PNUD, UNESCO, UNICEF..." in Spanish order).
 *
 * WHAT IS A LIST HERE: a stretch of ONE paragraph made of 3 or more short items separated by commas (or by
 * semicolons, when the items carry commas of their own), the last one usually joined by a conjunction
 * ("y"/"e"/"o"/"u"; "and"/"or" in an English original). A separator INSIDE brackets or quotes does not
 * cut ("Secretaria de las Naciones Unidas (que abarca el ITC, la UNCTAD...)" is one item), nor the "y" of
 * a compound name ("Bosnia y Herzegovina", "Trinidad y Tabago"). Text before a colon ("participaron:") and
 * the final full stop stay where they are. Anything that does not look like a list is not one: no offer
 * is better than a wrong one.
 *
 * THE ORDER (Spanish, Intl.Collator 'es': n with tilde after n, accents aside, capitals aside, numbers as
 * numbers): each item by its name WITHOUT its leading article ("la Argentina" under A, "el Brasil" under
 * B, "la UNCTAD" under U) and without note calls, hyphens or quotes; an acronym as it is written. Each item
 * moves WHOLE: its article, its note calls ([[n5]]), what it carries in brackets ("UNESCO (proyecto)").
 * The final conjunction stays before the new last item, and changes form where Spanish asks: "y" -> "e"
 * before an /i/ sound ("e Indonesia", "e Hispania" but "y hielo"), "o" -> "u" before an /o/ sound.
 *
 * Pure functions: no DOM, no panel state. ASCII only.
 */

import { sentenceSpans } from './note-calls.js';

const NOTE_RE = /\[\[[ne][^\[\]]{0,12}\]\]/g;
const OPEN = { '(': ')', '[': ']', '{': '}', '\u201c': '\u201d', '\u00ab': '\u00bb', '\u2018': '\u2019' };
const CLOSE = new Set(Object.values(OPEN));

// Compound names whose "y" / "e" / "and" never separates two items. Lower case, blanks collapsed.
const COMPOUNDS = [
  'bosnia y herzegovina', 'trinidad y tabago', 'san vicente y las granadinas', 'saint kitts y nevis',
  'antigua y barbuda', 'santo tome y principe', 'santo tom\u00e9 y pr\u00edncipe', 'islas turcas y caicos',
  'gran breta\u00f1a e irlanda del norte', 'islas heard y mcdonald', 'wallis y futuna', 'san pedro y miquel\u00f3n',
  'san pedro y miquelon', 'ceuta y melilla', 'europa y asia central', 'am\u00e9rica latina y el caribe',
  'america latina y el caribe', 'asia y el pac\u00edfico', 'asia y el pacifico', 'oriente medio y norte de \u00e1frica',
  'bosnia and herzegovina', 'trinidad and tobago', 'saint vincent and the grenadines', 'saint kitts and nevis',
  'antigua and barbuda', 'sao tome and principe', 's\u00e3o tom\u00e9 and pr\u00edncipe', 'turks and caicos islands',
  'great britain and northern ireland', 'heard island and mcdonald islands', 'wallis and futuna',
  'latin america and the caribbean', 'asia and the pacific', 'europe and central asia'
];

const ARTICLES = {
  es: ['el ', 'la ', 'los ', 'las ', 'lo ', "l'", 'l\u2019'],
  en: ['the ']
};
const CONJ = { es: ['y', 'e', 'o', 'u'], en: ['and', 'or'] };

// Names whose article is part of the NAME, written with a capital wherever they stand.
const CAP_NAMES = ['El Salvador', 'La Haya', 'La Paz', 'La Habana', 'El Cairo', 'Las Palmas', 'Los \u00c1ngeles', 'Los Angeles',
  'La Meca', 'El Aai\u00fan', 'La Valeta', 'La Rioja', 'El Vaticano', 'La Plata', 'La Reuni\u00f3n', 'Las Vegas'];
function isCapName(t) {
  const x = String(t || '');
  return CAP_NAMES.some(n => x.startsWith(n) && !/[\p{L}]/u.test(x.charAt(n.length)));
}

const _collators = {};
function collator(lang) {
  const l = lang === 'en' ? 'en' : 'es';
  if (!_collators[l]) _collators[l] = new Intl.Collator(l, { sensitivity: 'base', ignorePunctuation: true, numeric: true });
  return _collators[l];
}

/** The text an item is ordered by: no note calls, no leading article or quote, hyphens as blanks. An article
 *  written with a CAPITAL is part of the name and stays ("El Salvador" under E, "La Haya" under H); in English,
 *  "the"/"The" goes either way. */
export function sortKey(item, lang, atStart) {
  let t = String(item || '').replace(NOTE_RE, '').replace(/^[\s"'\u201c\u00ab\u2018]+/, '');
  const en = lang === 'en';
  // atStart: the item opens its sentence, so a capital article there may be the capital of the POSITION
  // ("La FAO, la OIT..."), unless the name carries it ("El Salvador").
  const anyCase = en || (atStart && !isCapName(t));
  for (const a of ARTICLES[en ? 'en' : 'es']) {
    const head = t.slice(0, a.length);
    if ((anyCase ? head.toLowerCase() === a : head === a) && t.length > a.length) { t = t.slice(a.length); break; }
  }
  return t.replace(/[-\u2010\u2011\u2013]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Depth of brackets/quotes at each position: true where a separator may cut. */
function cutMask(text) {
  const stack = [];
  const ok = new Array(text.length).fill(false);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (stack.length && ch === stack[stack.length - 1]) { stack.pop(); continue; }
    if (OPEN[ch] && !(ch === '\u2018' && /\w/.test(text[i - 1] || ''))) { stack.push(OPEN[ch]); continue; }
    if (CLOSE.has(ch)) continue;
    ok[i] = stack.length === 0;
  }
  return ok;
}

/** Positions [a, b) of the compound names in `text`, where a conjunction never cuts. */
function compoundRanges(text) {
  const low = text.toLowerCase().replace(/\s/g, ' ');
  const out = [];
  for (const c of COMPOUNDS) {
    let at = -1;
    while ((at = low.indexOf(c, at + 1)) !== -1) out.push([at, at + c.length]);
  }
  return out;
}

/** An item looks like the name of something: capital, figure or acronym first, after an optional article. */
function looksLikeItem(text, lang) {
  const t = String(text || '').replace(NOTE_RE, '').trim();
  if (!t) return false;
  const words = t.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 14) return false;
  const k = sortKey(t, lang);
  return /^[\p{Lu}\p{N}]/u.test(k);
}

function trimRange(text, a, b) {
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  return [a, b];
}

/**
 * The list in `text`, or null when it is not one.
 * @param {Object} [o]  loose: a stretch the reviewer SELECTED (Sort A-Z): a few short items without a capital
 *   ("la secretaria del FNUB") among names are accepted (user's report, 2026-11-16: one such item hid the button
 *   for a whole list of entities). Analyze (findLists) stays strict: it reads every sentence of the document.
 * @returns {{ lang, sep, items: [{start, end, text}], glue: string[], conj, lead: [0, a], tail: [b, len] }|null}
 *   glue[i] = the exact text between item i and item i+1 (", ", " y ", ", y "...); conj = the conjunction word
 *   of the last glue (or null).
 */
export function analyzeList(text, lang, o) {
  const L = lang === 'en' ? 'en' : 'es';
  const s = String(text || '');
  if (!s.trim()) return null;
  // o.mask: the mask of a longer text that starts where this one does (it is read left to right, so its
  // beginning is this text's own): findLists tries many ends from one start.
  const ok = (o && o.mask) || cutMask(s);
  // What stays outside: text before the last colon at depth 0, and the final full stop / semicolon.
  let from = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === ':' && ok[i]) from = i + 1;
  let to = s.length;
  while (to > from && /[\s.;:]/.test(s[to - 1])) to--;
  // The separator: semicolons when there are at least two at depth 0, else commas.
  const at = (ch) => { const r = []; for (let i = from; i < to; i++) if (s[i] === ch && ok[i]) r.push(i); return r; };
  const semis = at(';');
  const sep = semis.length >= 2 ? ';' : ',';
  const cuts = sep === ';' ? semis : at(',');
  if (cuts.length < 1) return null;
  // Chunks between separators.
  const chunks = [];
  let prev = from;
  for (const c of cuts) { chunks.push([prev, c]); prev = c + 1; }
  chunks.push([prev, to]);
  // The conjunction inside the LAST chunk ("Chile y el Peru"), never inside a compound name or brackets.
  let comp = null;
  const inComp = (i) => (comp || (comp = compoundRanges(s))).some(([a, b]) => i > a && i < b);
  const words = CONJ[L];
  const re = new RegExp('\\s(' + words.join('|') + ')\\s', 'gi');
  const last = chunks[chunks.length - 1];
  let conjAt = null;
  // A chunk that STARTS with the conjunction (", y Chile" after an Oxford comma, "; y ...").
  const lead = s.slice(last[0], last[1]).match(new RegExp('^\\s*(' + words.join('|') + ')\\s', 'i'));
  if (lead) conjAt = { word: lead[1], start: last[0], end: last[0] + lead[0].length, own: true };
  else {
    let m;
    re.lastIndex = last[0];
    const seg = s.slice(0, last[1]);
    while ((m = re.exec(seg)) !== null) {
      if (m.index < last[0]) continue;
      const w = m.index + 1;
      if (!ok[w] || inComp(w)) continue;
      conjAt = { word: m[1], start: m.index, end: m.index + m[0].length, own: false };
      break;   // the FIRST free one: "Chile y Trinidad y Tabago" is guarded above; "A y B y C" is not a list of this kind
    }
  }
  const ranges = chunks.slice(0, -1).map(([a, b]) => trimRange(s, a, b));
  if (conjAt && !conjAt.own) {
    ranges.push(trimRange(s, last[0], conjAt.start));
    ranges.push(trimRange(s, conjAt.end, last[1]));
  } else if (conjAt && conjAt.own) {
    ranges.push(trimRange(s, conjAt.end, last[1]));
  } else {
    ranges.push(trimRange(s, last[0], last[1]));
  }
  if (ranges.length < 3) return null;
  const items = ranges.map(([a, b]) => ({ start: a, end: b, text: s.slice(a, b) }));
  if (items.some(it => !it.text)) return null;
  const named = items.filter(it => looksLikeItem(it.text, L)).length;
  if (named !== items.length) {
    // A selection: the items without a capital are short ones (6 words at most, a letter first), and at
    // least two items in three are names.
    if (!(o && o.loose) || named * 3 < items.length * 2) return null;
    const shortItem = (t) => {
      const x = String(t || '').replace(NOTE_RE, '').trim();
      const w = x.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
      return w.length > 0 && w.length <= 6 && /^[\p{L}\p{N}]/u.test(sortKey(x, L));
    };
    if (!items.every(it => looksLikeItem(it.text, L) || shortItem(it.text))) return null;
  }
  const glue = [];
  for (let i = 0; i < items.length - 1; i++) glue.push(s.slice(items[i].end, items[i + 1].start));
  return { lang: L, sep, items, glue, conj: conjAt ? conjAt.word : null, lead: [0, items[0].start], tail: [items[items.length - 1].end, s.length] };
}

/** The Spanish article an item starts with ("la Argentina" -> la + Argentina). Only a LOWER-CASE one: with a
 *  capital it is part of the name ("El Salvador", "La Haya"). */
export function splitArticle(item, atStart) {
  const t = String(item || '');
  let m = t.match(/^(el|la|los|las) (?=\S)/);
  if (m) return { article: m[1], rest: t.slice(m[0].length) };
  // At the start of a sentence a capital article is the capital of the position ("La FAO, la OIT..."), unless the
  // name carries it ("El Salvador").
  if (atStart && !isCapName(t)) {
    m = t.match(/^(El|La|Los|Las) (?=\S)/);
    if (m) return { article: m[1].toLowerCase(), rest: t.slice(m[0].length) };
  }
  return { article: '', rest: t };
}

/** An item with the article chosen for it ('' = none); `cap`: written with a capital (first word of the paragraph). */
export function withArticle(rest, article, cap) {
  const r = String(rest || '');
  if (!article) return r;
  const a = String(article).toLowerCase();
  return (cap ? a.charAt(0).toUpperCase() + a.slice(1) : a) + ' ' + r;
}

/** Is the list already in alphabetical order (by sortKey)? opts.firstAtStart: its first item opens a sentence. */
export function isAlphabetical(list, opts) {
  if (!list || !list.items) return false;
  const c = collator(list.lang);
  const st = !!(opts && opts.firstAtStart);
  for (let i = 1; i < list.items.length; i++) {
    if (c.compare(sortKey(list.items[i - 1].text, list.lang, st && i - 1 === 0), sortKey(list.items[i].text, list.lang)) > 0) return false;
  }
  return true;
}

/**
 * Is the list in SOME alphabetical order? The ordinary one (isAlphabetical) or "letter by letter, capitals
 * first", which is how originals often put acronyms before full names ("UNRWA (draft), United Nations
 * Secretariat"). For telling whether an ORIGINAL was meant to be in order (Analyze), never for sorting.
 */
export function isInSomeOrder(list, opts) {
  if (isAlphabetical(list, opts)) return true;
  if (!list || !list.items) return false;
  const st = !!(opts && opts.firstAtStart);
  const k = (t, i) => sortKey(t, list.lang, st && i === 0).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (let i = 1; i < list.items.length; i++) if (k(list.items[i - 1].text, i - 1) > k(list.items[i].text, i)) return false;
  return true;
}

/** The Spanish conjunction before `nextItem`: y/e, o/u by the sound the next word starts with. */
export function conjFor(word, nextItem) {
  const w = String(word || '');
  const lower = w.toLowerCase();
  const first = String(nextItem || '').replace(NOTE_RE, '').trim().toLowerCase();
  let out = lower;
  if (lower === 'y' || lower === 'e') {
    // /i/ sound: i..., hi... but not a diphthong (hie-, hia-, hio-, hiu-: "y hielo").
    out = (/^i/.test(first) || /^\u00ed/.test(first) || (/^h[i\u00ed]/.test(first) && !/^hi[aeou]/.test(first))) ? 'e' : 'y';
  } else if (lower === 'o' || lower === 'u') {
    out = (/^[o\u00f3]/.test(first) || /^h[o\u00f3]/.test(first)) ? 'u' : 'o';
  } else {
    return w;
  }
  return w === w.toUpperCase() && w !== lower ? out.toUpperCase() : out;
}

/**
 * The list rebuilt in a GIVEN order (the alphabetical one, or one the reviewer adjusted by hand).
 * @param {string} text   the text analyzeList read
 * @param {Object} list   analyzeList(text)
 * @param {number[]} order order[k] = the old index of the item to put at place k
 * @param {Object} [texts] texts[oldIndex] = that item written another way (another article, or none)
 * @returns {{ text, changed, order, pieces, slots, glue }} pieces: the new text as [{ from: [a, b] } | { lit }]
 *   ([a, b) a stretch of the OLD text); slots[k] = { start, end, old, now }: what place k held and holds now;
 *   glue = { start, end, old, now } for the stretch before the last item when its conjunction changed form
 *   (else null). Enough to write the change place by place, as small corrections.
 */
export function applyOrder(text, list, order, texts) {
  const s = String(text);
  const n = list.items.length;
  // texts[oi]: the item written another way (its article added, changed or taken out), else as it is.
  const txt = (oi) => (texts && typeof texts[oi] === 'string') ? texts[oi] : list.items[oi].text;
  const pieces = [];
  if (list.items[0].start > 0) pieces.push({ from: [0, list.items[0].start] });
  let glue = null;
  order.forEach((oi, k) => {
    const it = list.items[oi];
    if (txt(oi) !== it.text) pieces.push({ lit: txt(oi) });
    else pieces.push({ from: [it.start, it.end] });
    if (k < n - 1) {
      let g = list.glue[k];
      // The last glue keeps its conjunction, in the form the NEW last item needs.
      if (k === n - 2 && list.conj && list.lang === 'es') {
        const next = txt(order[k + 1]);
        g = g.replace(new RegExp('(^|\\s)(' + list.conj + ')(\\s)'), (m, a, w, b) => a + conjFor(w, next) + b);
        if (g !== list.glue[k]) glue = { start: list.items[k].end, end: list.items[k + 1].start, old: list.glue[k], now: g };
      }
      pieces.push({ lit: g });
    }
  });
  const lastEnd = list.items[n - 1].end;
  if (lastEnd < s.length) pieces.push({ from: [lastEnd, s.length] });
  const out = pieces.map(p => p.lit !== undefined ? p.lit : s.slice(p.from[0], p.from[1])).join('');
  const slots = list.items.map((it, k) => ({ start: it.start, end: it.end, old: it.text, now: txt(order[k]) }));
  const changed = slots.some(sl => sl.old !== sl.now) || !!glue;
  return { text: out, changed, order: order.slice(), pieces, slots, glue };
}

/** The alphabetical order of a list: order[k] = the old index of the item that goes at place k.
 *  opts.firstAtStart: the first item opens a sentence (its capital article is an article, see sortKey). */
export function alphabeticalOrder(list, opts) {
  const c = collator(list.lang);
  const st = !!(opts && opts.firstAtStart);
  const key = (i) => sortKey(list.items[i].text, list.lang, st && i === 0);
  return list.items.map((_, i) => i).sort((a, b) => c.compare(key(a), key(b)) || (a - b));
}

/**
 * The list sorted alphabetically: applyOrder with alphabeticalOrder, plus the list itself.
 * @returns {{ text, changed, order, pieces, slots, glue, list }|null}
 */
export function sortList(text, lang) {
  const list = analyzeList(text, lang);
  if (!list) return null;
  return Object.assign(applyOrder(text, list, alphabeticalOrder(list)), { list });
}

// ------------------------------------------------------------------
// Lists INSIDE running text (for Analyze: findLists)
// ------------------------------------------------------------------

// Small words a name may hold ("Organizacion de las Naciones Unidas para la Alimentacion y la Agricultura").
const CONNECT = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'para', 'en', 'sobre', 'contra', 'con', 'al', 'a',
  'of', 'the', 'and', 'for', 'on', 'in', 'to', 'against', 'with', 'da', 'do', 'dos', 'des', 'di', 'du', 'van', 'von']);

// Words that open a sentence before a comma and are never an item ("Ademas, la Asamblea, el Consejo...").
const OPENERS = new Set(['ademas', 'adem\u00e1s', 'asimismo', 'sin embargo', 'no obstante', 'por ultimo', 'por \u00faltimo',
  'finalmente', 'igualmente', 'por otra parte', 'en cambio', 'por consiguiente', 'por lo tanto', 'en particular',
  'however', 'moreover', 'furthermore', 'finally', 'in addition', 'nevertheless', 'therefore', 'thus', 'meanwhile',
  'similarly', 'likewise', 'accordingly', 'also', 'in particular', 'lastly']);

/** Does an item read as a NAME: every word with a capital, a figure or an acronym, or a small linking word,
 *  brackets and note calls aside; never starting with a linking word other than a lower-case article. */
export function nameLike(item, lang) {
  const t = String(item || '').replace(NOTE_RE, '').replace(/\([^)]*\)/g, ' ').replace(/["\u201c\u201d\u00ab\u00bb]/g, ' ').trim();
  if (!t) return false;
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 14) return false;
  const first = words[0];
  if (!/^[\p{Lu}\p{N}]/u.test(first)) {
    const art = lang === 'en' ? /^the$/i : /^(el|la|los|las)$/;
    if (!art.test(first) || words.length < 2 || !/^[\p{Lu}\p{N}]/u.test(words[1])) return false;
  }
  return words.every(w => /^[\p{Lu}\p{N}]/u.test(w) || CONNECT.has(w.toLowerCase().replace(/[.,;:]+$/, '')));
}

/**
 * The enumerations inside a paragraph: per sentence with a separator or more, the longest stretch that
 * analyzeList reads as a list whose items are all name-like -- the words before the first item ("Los paises
 * fueron") and after the last one ("participaron en la reunion") left out.
 * @returns {Array<{ start, end, text, list, atStart }>} offsets in `text`; atStart: the list opens its sentence.
 */
export function findLists(text, lang) {
  const L = lang === 'en' ? 'en' : 'es';
  const s = String(text || '');
  const out = [];
  let sents = [];
  try { sents = sentenceSpans(s, L === 'en' ? 'EN' : 'ES'); } catch (_) { sents = []; }
  if (!sents.length && s.trim()) sents = [{ start: 0, end: s.length }];
  for (const sp0 of sents) {
    // A sentence that opens with a linking word and a comma ("Ademas, ..."): the list is looked for after it.
    let sp = sp0;
    const om = s.slice(sp0.start, sp0.end).match(/^\s*([^,;]{1,20}),\s*/);
    if (om && OPENERS.has(om[1].trim().toLowerCase())) sp = { start: sp0.start + om[0].length, end: sp0.end };
    const sent = s.slice(sp.start, sp.end);
    const ok = cutMask(sent);
    let commas = 0, semis = 0;
    for (let i = 0; i < sent.length; i++) { if (!ok[i]) continue; if (sent[i] === ',') commas++; else if (sent[i] === ';') semis++; }
    if (commas < 1 && semis < 2) continue;   // 3 items need a comma at least ("A, B y C")
    const firstSep = (() => { for (let i = 0; i < sent.length; i++) if (ok[i] && (sent[i] === ',' || sent[i] === ';')) return i; return -1; })();
    const lastSep = (() => { for (let i = sent.length - 1; i >= 0; i--) if (ok[i] && (sent[i] === ',' || sent[i] === ';')) return i; return -1; })();
    // Where the first item may start: any word before the LAST separator (a list may begin after a comma of
    // the sentence: "...commitments, including the CBD, the ... and the ..."), leftmost first.
    const starts = [];
    for (let i = 0; i < lastSep; i++) if (/\S/.test(sent[i]) && (i === 0 || /[\s:(\u201c\u00ab"]/.test(sent[i - 1]))) starts.push(i);
    // Where the last item may end, longest first: word ends after the last separator, then just before each
    // separator (a list followed by ", que participaron..."), never inside brackets.
    const ends = [];
    for (let i = sent.length; i > lastSep + 1; i--) if (/[^\s.;:]/.test(sent[i - 1]) && (i === sent.length || /[\s.;:,)\u201d\u00bb"]/.test(sent[i]))) ends.push(i);
    for (let i = lastSep; i > firstSep; i--) if (ok[i] && (sent[i] === ',' || sent[i] === ';')) ends.push(i);
    // Every start that gives a list (with its longest end); the one whose first item opens with an article or an
    // acronym wins, else the leftmost: "Representantes de la Organizacion..." is a capital by POSITION only.
    const valid = [];
    // A start is tried only when what follows it up to the next separator already reads as a name (the first
    // item): most words of a sentence fail here at once, which keeps Analyze fast on long documents.
    const nextSepAfter = (a) => { for (let i = a; i < sent.length; i++) if (ok[i] && (sent[i] === ',' || sent[i] === ';')) return i; return sent.length; };
    for (const a of starts) {
      if (!nameLike(sent.slice(a, nextSepAfter(a)).trim(), L)) continue;
      const rest = sent.slice(a);
      const mask = cutMask(rest);
      // What rules out an end without reading the list: a colon before it (the list would start after the
      // colon), or a piece between two commas that is not a name.
      let colonAt = Infinity, badAt = Infinity, prev = -1;
      const semiAt = [];
      for (let i = 0; i < rest.length; i++) {
        if (!mask[i]) continue;
        if (rest[i] === ':') { colonAt = i; break; }
        if (rest[i] === ';') semiAt.push(i);
        else if (rest[i] === ',') {
          if (badAt === Infinity && prev !== -1 && !nameLike(rest.slice(prev, i), L)) badAt = i;
          prev = i + 1;
        }
      }
      for (const b of ends) {
        let to = b - a;
        if (colonAt < to) continue;
        while (to > 0 && /[\s.;:]/.test(rest[to - 1])) to--;
        if (badAt < to && !(semiAt.length >= 2 && semiAt[1] < to)) continue;
        const sub = sent.slice(a, b);
        const list = analyzeList(sub, L, { mask });
        if (!list || list.items[0].start !== 0) continue;
        if (OPENERS.has(list.items[0].text.toLowerCase())) continue;
        if (!list.items.every(it => nameLike(it.text, L))) continue;
        valid.push({ a, b, list });
        break;
      }
    }
    const marked = (v) => /^(el|la|los|las|the)\s/i.test(v.list.items[0].text) || /^[\p{Lu}]{2,}/u.test(v.list.items[0].text);
    // The LEFTMOST list wins (user's report, 2026-11-20: "...in South Sudan, Haiti, Mali, the Democratic Republic
    // of the Congo, Myanmar, Nigeria and Yemen" lost its first three items to the list that opens with "the").
    // A later list that opens with an article or an acronym only beats it when the leftmost starts the sentence
    // without one: its capital may be the sentence's, not a name's ("Representantes de la Organizacion...").
    const first = valid[0] || null;
    const found = (first && first.a === 0 && !marked(first)) ? (valid.find(marked) || first) : first;
    if (found) out.push({ start: sp.start + found.a, end: sp.start + found.b, text: sent.slice(found.a, found.b), list: found.list,
      atStart: !/\S/.test(sent.slice(0, found.a)) });
  }
  return out;
}
