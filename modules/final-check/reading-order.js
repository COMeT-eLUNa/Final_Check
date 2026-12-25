/**
 * Final Check - pairs that follow the TEXT where the two files are laid out differently.
 *
 * alignModels pairs structure with structure (row with row, cell with cell). When the translation splits a row in
 * four, joins two paragraphs or writes a table as plain paragraphs, everything around shifts and each shifted pair
 * gives its own false finding. Here, and only where that alignment left something alone, the text is paired again:
 *   1. a table facing a table with the same columns: groups of ROWS (one with several, several with one), column by
 *      column, and inside each group the paragraphs of each column;
 *      The rows may also be in ANOTHER ORDER (a list of countries, alphabetical in each language);
 *   2. anything else: the paragraphs in READING ORDER (tables row by row, cell by cell), one with several or several
 *      with one, between two runs of paragraphs that are surely paired.
 * What counts: figures, symbols and acronyms in common, words that look alike in both languages, words this very
 * document translates the same way elsewhere, and the length expected. The new pairs replace the old ones only when
 * they explain the text better, with the same measure for both. A paragraph joined with its neighbour must LEAVE A
 * TRACE in the text it is joined to (its figures, its words, its length): otherwise it stays alone and is reported,
 * so an omission is not hidden.
 *
 * Paragraphs paired several with one are returned as joins (align-extra.js joinTableRows): the checks read them as
 * one paragraph. Pure: no DOM, no chrome. ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { invariantTokens } from './align.js';
import { effectiveLength, foreignLabel, detectSourceLang } from './source-lang.js';
import { monthsOf, weekdaysOf } from './changed.js';

const PARTS = 0.2;       // each sentence or line missing in a joined text
const GAP = 0.28;        // a paragraph left alone
const MAX_JOIN = 6;      // paragraphs (or rows) joined to one
const BAND = 60;
const MARGIN = 0.15;         // how much better the new pairs must be
const WEAK = 0.42;       // a pair under this is looked at again
const RUN = 3;           // paragraphs surely paired that close a stretch

const _none = (v) => v === null || v === undefined;
const _has = (p) => !!p && !!(p.text || '').trim();
const _MARKER_RE = /^\s*(?:\(?\d{1,3}[.)]|\(?[a-z]\)|\(?[ivxlcdm]{1,6}\))[ \t\u00a0]+/;
const _HAN_RE = /[\u3400-\u9fff]/;
const _USUAL = { en: 1.13, fr: 0.97, ru: 1.02, ar: 1.03, zh: 1.1 };

/** The paragraphs with text of a body, as they are read: tables row by row and cell by cell. */
export function readingOrder(model) {
  const out = [], seen = new Set();
  const take = (id) => { const p = model.paras[id]; if (_has(p) && p.loc.area === 'body' && !seen.has(id)) { seen.add(id); out.push(p); } };
  for (const b of (model.blocks || [])) {
    if (b.type === 'p') take(b.paraId);
    else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) c.paraIds.forEach(take);
    else if (b.type === 'textbox') (b.paraIds || []).forEach(take);
  }
  return out;
}

// ------------------------------------------------------------------
// What a paragraph offers to be recognised by
// ------------------------------------------------------------------

const _plain = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The words of a text as short stems: six letters, or pairs of characters in Chinese. */
function _stems(text) {
  const out = new Set();
  if (_HAN_RE.test(text)) {
    for (const m of text.matchAll(/[\u3400-\u9fff]{2,}/g)) for (let i = 0; i + 1 < m[0].length; i++) out.add(m[0].slice(i, i + 2));
  }
  for (const m of text.matchAll(/\p{L}{3,}/gu)) {
    if (_HAN_RE.test(m[0])) continue;
    out.add(_plain(m[0]).replace(/^\u0648?\u0627\u0644(?=.{3})/, '').slice(0, 6));
  }
  return out;
}

/** The key two related words share in two languages ("Committee" / "Comit\u00e9", "Belgium" / "B\u00e9lgica"). */
function _cognate(stem) {
  if (!/^[a-z]{4,}$/.test(stem)) return null;
  return stem.replace(/ph/g, 'f').replace(/th/g, 't').replace(/y/g, 'i').replace(/k/g, 'c').replace(/(.)\1/g, '$1').slice(0, 4);
}

/** Times of day in one form: "3 p.m." and "15.00 horas" are both 15:00. Their figures are no longer figures. */
function _times(text) {
  const out = [];
  const rest = text.replace(/(\d{1,2})(?:[.:](\d\d))?(?=\s*(?:[\u2013\u2014-]|to|and)\s*\d{1,2}(?:[.:]\d\d)?\s*([ap])\.?\s?m\b)|(\d{1,2})(?:[.:](\d\d))?\s*([ap])\.?\s?m\b\.?/gi, (m, h1, m1, x1, h2, m2, x2) => {
    let h = Number(h1 || h2);
    if (h > 12) return m;
    const x = (x1 || x2).toLowerCase();
    if (x === 'p' && h < 12) h += 12; else if (x === 'a' && h === 12) h = 0;
    out.push('h' + h + ':' + (m1 || m2 || '00'));
    // "10 a.m.-1 p.m." is caught by its own; "3-6 p.m." borrows the "p.m."
    return ' ';
  }).replace(/(?<![\d.,/])([01]?\d|2[0-3])[.:h]([0-5]\d)(?![\d.,/%])/g, (m, h, mm) => { out.push('h' + Number(h) + ':' + mm); return ' '; });
  return { times: out, rest };
}

/** The label a paragraph starts with, automatic or typed: "149", "b". */
function _mark(p, text, fl) {
  const raw = p.listLabel || (text.match(_MARKER_RE) || [''])[0];
  const core = String(raw).replace(/[^0-9A-Za-z]/g, '').toLowerCase();
  return core || (fl && fl.start < 4 && fl.value ? (fl.kind === 'letter' ? String.fromCharCode(96 + fl.value) : String(fl.value)) : null);
}

function _item(p, lang) {
  let text = (p.text || '').trim();
  const mark = _mark(p, text, foreignLabel(text));
  text = text.replace(_MARKER_RE, '');
  const fl = foreignLabel(text);
  if (fl && fl.start < 4) text = text.slice(fl.end).trim();
  const { times, rest } = _times(text);
  const strong = new Set(invariantTokens(rest));
  for (const t of times) strong.add(t);
  for (const m of monthsOf(text, lang)) strong.add('m' + m.v);
  for (const d of weekdaysOf(text, lang)) strong.add('d' + d.v);
  return {
    len: Math.max(1, effectiveLength(text)), strong, stems: _stems(text),
    parts: text.split(/[.;:!?\u3002\uff1b\uff1a\u061b]+(?:\s|$)|[\n\t]+|[\u3002\uff1b]/).filter(x => x.trim()).length || 1,
    label: p.listLabel || null, mark, heading: !!p.isHeading, keys: null, feats: null,
    cell: _none(p.loc.table) ? null : p.loc.table + ':' + p.loc.row + ':' + p.loc.col, inCell: 0
  };
}

/** Which word of the translation goes with each word of the original, learnt from the pairs already sure. */
function _lexicon(pairs) {
  const cs = new Map(), ct = new Map(), both = new Map();
  for (const [a, b] of pairs) {
    if (a.stems.size > 90 || b.stems.size > 120) continue;
    for (const w of b.stems) ct.set(w, (ct.get(w) || 0) + 1);
    for (const w of a.stems) {
      cs.set(w, (cs.get(w) || 0) + 1);
      let m = both.get(w);
      if (!m) both.set(w, m = new Map());
      for (const x of b.stems) m.set(x, (m.get(x) || 0) + 1);
    }
  }
  const to = new Map(), from = new Map(), N = Math.max(2, pairs.length);
  for (const [w, m] of both) {
    const n = cs.get(w);
    const best = [...m].filter(([, c]) => c >= 2).map(([x, c]) => [x, 2 * c / (n + ct.get(x))]).filter(x => x[1] >= 0.4).sort((x, y) => y[1] - x[1]).slice(0, 3);
    if (!best.length) continue;
    const weight = Math.max(0.1, Math.log(N / n) / Math.log(N)) * best[0][1];
    to.set(w, { weight, words: best.map(x => x[0]) });
    for (const [x, d] of best) {
      const f = from.get(x) || { weight: 0, words: [] };
      f.words.push(w); f.weight = Math.max(f.weight, d * Math.max(0.1, Math.log(N / ct.get(x)) / Math.log(N)));
      from.set(x, f);
    }
  }
  return { to, from };
}

/** Turns an item into what is compared: `keys` (what it holds) and `feats` ([weight, keys that would answer it]). */
function _ready(it, lex, latin) {
  it.keys = new Set(); it.feats = [];
  const said = new Set();
  for (const t of it.strong) {
    it.keys.add('#' + t);
    // An acronym is often another in Spanish, or written in full: what the document does with it counts too.
    const l = /^[A-Z]+$/.test(t) ? lex.get(t.toLowerCase()) : null;
    if (l) said.add(t.toLowerCase());
    it.feats.push([/^\d$/.test(t) ? 0.5 : /^[A-Z]+$/.test(t) ? 0.35 : 1, ['#' + t].concat(l ? l.words.map(x => 'w' + x) : [])]);
  }
  for (const w of it.stems) {
    if (said.has(w)) { it.keys.add('w' + w); continue; }
    const c = latin ? _cognate(w) : null;
    it.keys.add('w' + w);
    if (c) it.keys.add('c' + c);
    const l = lex.get(w), alt = [];
    if (l) for (const x of l.words) alt.push('w' + x);
    if (c) alt.push('c' + c);
    if (alt.length) it.feats.push([l ? Math.max(0.12, 0.7 * l.weight) : 0.12, alt]);
  }
  it.weight = it.feats.reduce((n, f) => n + f[0], 0);
  return it;
}

function _merge(list) {
  if (list.length === 1) return list[0];
  const keys = new Set(), feats = [];
  let len = 0, parts = 0, weight = 0;
  for (const x of list) { for (const k of x.keys) keys.add(k); feats.push(...x.feats); len += x.len + 1; parts += x.parts; weight += x.weight; }
  return { len, parts, keys, feats, weight, label: list[0].label, heading: list[0].heading };
}

function _found(it, keys) {
  let n = 0;
  for (const [w, alt] of it.feats) for (const k of alt) if (keys.has(k)) { n += w; break; }
  return n;
}

/** How well the text of `a` and that of `b` say the same (about 0 to 1.3). `usual`: translation / original length. */
function _alike(a, b, usual) {
  const total = a.weight + b.weight;
  const sure = 1 - Math.exp(-total / 1.5);
  const f = total ? (_found(a, b.keys) + _found(b, a.keys)) / total : 0;
  const dev = Math.log((b.len + 6) / (usual * a.len + 6));
  const sigma = 0.16 + 1.8 / Math.sqrt(a.len + b.len);
  let s = sure * f * 0.8 + (1 - sure) * 0.25 + 0.45 / (1 + (dev / (1.4 * sigma)) ** 2);
  if (a.heading && b.heading) s += 0.06; else if (a.heading !== b.heading) s -= 0.04;
  if (a.label && b.label) s += a.label === b.label ? 0.2 : -0.06;
  return s;
}

const _wholeCell = (l) => !!l[0].cell && l.length === l[0].inCell && l.every(x => x.cell === l[0].cell);

/** What each member of a joined group must show in the text it is joined to: below zero, it left no trace there. */
function _trace(members, one) {
  // The one that shows least decides: a good neighbour does not vouch for it.
  let s = 0.2;
  for (const x of members) {
    const sure = 1 - Math.exp(-x.weight / 0.8);
    const f = x.weight ? _found(x, one.keys) / x.weight : 0;
    s = Math.min(s, sure * Math.max(-0.45, Math.min(0.2, 0.9 * (f - 0.42))) - (1 - sure) * 0.1);
  }
  // The number of the one it is joined to is that of a later member ("Note ..." + "149. ..." with "149. ..."): the
  // first is not part of it.
  if (one.mark && !members[0].mark && members.some(x => x.mark === one.mark)) return s - 0.5;
  // ALL the paragraphs of a cell with a cell of one paragraph ("Sapsan Airlines" / "HAF" in one line): the cell is a
  // unit already, and the length decides.
  if (_wholeCell(members) && _wholeCell([one])) return Math.max(s, -0.12);
  // It should have as many parts (sentences, lines) as they have together.
  const short = members.reduce((n, x) => n + x.parts, 0) - one.parts;
  return short > 0 ? s - PARTS * Math.min(short, members.length - 1) : s;
}

function _groupValue(A, B, usual) {
  if (!A.length || !B.length) return -GAP * (A.length + B.length);
  const s = _alike(_merge(A), _merge(B), usual);
  if (A.length === 1 && B.length === 1) return s;
  const t = (B.length === 1 ? _trace(A, B[0]) : 0) + (A.length === 1 ? _trace(B, A[0]) : 0);
  return s + t - 0.05 * (A.length + B.length - 2);
}

// ------------------------------------------------------------------
// The alignment itself
// ------------------------------------------------------------------

/** Best sequence of groups [[a indexes], [b indexes]] of two lists; `value(i, a, j, b)` for a items from i, b from j. */
function _dp(n, m, value, tooFar) {
  const ratio = n ? m / n : 1, band = BAND + Math.abs(m - n);
  const lo = [], hi = [], sc = [], bk = [];
  for (let i = 0; i <= n; i++) {
    const c = Math.round(i * ratio);
    lo[i] = Math.max(0, c - band); hi[i] = Math.min(m, c + band);
    sc[i] = new Float64Array(hi[i] - lo[i] + 1).fill(-1e9); bk[i] = new Int16Array(hi[i] - lo[i] + 1);
  }
  const at = (i, j) => (i < 0 || j < lo[i] || j > hi[i] ? -1e9 : sc[i][j - lo[i]]);
  for (let i = 0; i <= n; i++) for (let j = lo[i]; j <= hi[i]; j++) {
    let best = i || j ? -1e9 : 0, how = 0;
    const tryIt = (v, h) => { if (v > best) { best = v; how = h; } };
    if (i) tryIt(at(i - 1, j) - GAP, 100);
    if (j) tryIt(at(i, j - 1) - GAP, 1);
    if (i && j) {
      if (at(i - 1, j - 1) > -1e8) tryIt(at(i - 1, j - 1) + value(i - 1, 1, j - 1, 1), 101);
      for (let k = 2; k <= MAX_JOIN; k++) {
        if (j >= k && at(i - 1, j - k) > -1e8 && !tooFar(i - 1, 1, j - k, k)) tryIt(at(i - 1, j - k) + value(i - 1, 1, j - k, k), 100 + k);
        if (i >= k && at(i - k, j - 1) > -1e8 && !tooFar(i - k, k, j - 1, 1)) tryIt(at(i - k, j - 1) + value(i - k, k, j - 1, 1), 100 * k + 1);
      }
    }
    sc[i][j - lo[i]] = best; bk[i][j - lo[i]] = how;
  }
  const out = [];
  let i = n, j = m;
  while (i || j) {
    const h = bk[i][j - lo[i]], a = Math.floor(h / 100), b = h % 100;
    if (!a && !b) return null;
    out.push([Array.from({ length: a }, (_, k) => i - a + k), Array.from({ length: b }, (_, k) => j - b + k)]);
    i -= a; j -= b;
  }
  return out.reverse();
}

/** Two lists of paragraphs with text, in order: the groups that go together, [[ids of a], [ids of b]]. */
function _alignList(aIds, bIds, ctx) {
  const A = aIds.map(id => ctx.S.get(id)), B = bIds.map(id => ctx.T.get(id));
  const u = ctx.usual;
  // A length no join can explain is not looked at.
  const tooFar = (i, a, j, b) => {
    let x = 0, y = 0;
    for (let k = 0; k < a; k++) x += A[i + k].len;
    for (let k = 0; k < b; k++) y += B[j + k].len;
    const r = (y + 15) / (u * x + 15);
    return r > 2 || r < 0.5;
  };
  const g = _dp(A.length, B.length, (i, a, j, b) => _groupValue(A.slice(i, i + a), B.slice(j, j + b), u), tooFar);
  return g && g.map(([a, b]) => [a.map(k => aIds[k]), b.map(k => bIds[k])]);
}

/**
 * Rows whatever their order (a list of countries is in alphabetical order in each language): the pairs in which each
 * row is clearly the best of the other; the rows left, in order. Null when the order is the same.
 */
function _freeRows(n, m, val, tooFar, value) {
  if (n < 4 || m < 4 || n * m > 40000) return null;
  const V = Array.from({ length: n }, (_, i) => Float64Array.from({ length: m }, (_, j) => val(i, j)));
  const freeA = new Set(V.keys()), freeB = new Set(Array.from({ length: m }, (_, j) => j)), pair = new Map();
  for (let turn = 0; turn < 4; turn++) {
    const bestOf = (from, to, at) => {
      const out = new Map();
      for (const x of from) {
        let b = -9, k = -1, second = -9;
        for (const y of to) { const v = at(x, y); if (v > b) { second = b; b = v; k = y; } else if (v > second) second = v; }
        if (k >= 0 && b >= 0.6 && b - second >= 0.08) out.set(x, k);
      }
      return out;
    };
    const ab = bestOf(freeA, freeB, (i, j) => V[i][j]), ba = bestOf(freeB, freeA, (j, i) => V[i][j]);
    let found = 0;
    for (const [i, j] of ab) if (ba.get(j) === i) { pair.set(i, j); freeA.delete(i); freeB.delete(j); found++; }
    if (!found) break;
  }
  const list = [...pair].sort((x, y) => x[0] - y[0]);
  if (list.length < 3 || list.length - _inOrder(list).length < 2) return null;
  const ra = [...freeA].sort((x, y) => x - y), rb = [...freeB].sort((x, y) => x - y);
  const rest = _dp(ra.length, rb.length, (i, a, j, b) => (a + b === 2 ? V[ra[i]][rb[j]] : -9), () => true) || [];
  return list.map(([i, j]) => [[i], [j]]).concat(rest.map(([a, b]) => [a.map(k => ra[k]), b.map(k => rb[k])]))
    .sort((x, y) => (x[0].length ? x[0][0] : n + x[1][0]) - (y[0].length ? y[0][0] : n + y[1][0]));
}

/** Two tables with the same columns: groups of rows, then the paragraphs of each column inside each group. */
function _alignTables(st, tt, src, tgt, ctx, free) {
  const cols = (t) => Math.max(0, ...t.rows.map(r => r.length));
  const n = cols(st);
  if (n < 2 || n !== cols(tt)) return null;
  const rowsOf = (t, model, items) => t.rows.map((r, row) => {
    const cells = r.map(c => c.paraIds.filter(id => _has(model.paras[id]) && items.has(id)));
    const ids = cells.flat();
    return { row, cells, ids, its: cells.map(l => (l.length ? _merge(l.map(id => items.get(id))) : null)), whole: ids.length ? _merge(ids.map(id => items.get(id))) : null };
  }).filter(r => r.ids.length);
  const A = rowsOf(st, src, ctx.S), B = rowsOf(tt, tgt, ctx.T);
  if (!A.length || !B.length || A.length * B.length > 4e6) return null;
  const colOf = (rows, c) => { const l = rows.map(r => r.its[c]).filter(Boolean); return l.length ? _merge(l) : null; };
  const value = (i, a, j, b) => {
    const ra = A.slice(i, i + a), rb = B.slice(j, j + b);
    let s = 0, w = 0, uneven = 0;
    for (let c = 0; c < n; c++) {
      const x = colOf(ra, c), y = colOf(rb, c);
      if (!x && !y) continue;
      const k = Math.sqrt(Math.min(200, Math.max(x ? x.len : 0, y ? y.len : 0)));
      w += k; s += k * (x && y ? _alike(x, y, ctx.usual) : -0.3);
      if (x && y) uneven += Math.min(3, Math.abs(ra.reduce((q, r) => q + (r.cells[c] || []).length, 0) - rb.reduce((q, r) => q + (r.cells[c] || []).length, 0)));
    }
    s = (w ? s / w : 0) - 0.06 * uneven;
    if (a + b === 2) return s;
    const t = (b === 1 && rb[0].whole ? _trace(ra.map(r => r.whole), rb[0].whole) : 0) + (a === 1 ? _trace(rb.map(r => r.whole), ra[0].whole) : 0);
    return s + t - 0.05 * (a + b - 2);
  };
  const tooFar = (i, a, j, b) => {
    let x = 0, y = 0;
    for (let k = 0; k < a; k++) x += A[i + k].whole.len;
    for (let k = 0; k < b; k++) y += B[j + k].whole.len;
    const r = (y + 15) / (ctx.usual * x + 15);
    return r > 2.2 || r < 0.45;
  };
  const rows = free ? _freeRows(A.length, B.length, (i, j) => value(i, 1, j, 1), tooFar, value) : _dp(A.length, B.length, value, tooFar);
  if (!rows) return null;
  const groups = [], rowPairs = [];
  for (const [ra, rb] of rows) {
    const k = Math.max(ra.length, rb.length);
    for (let x = 0; x < k; x++) rowPairs.push({ srcRow: ra.length ? A[ra[Math.min(x, ra.length - 1)]].row : null, tgtRow: rb.length ? B[rb[Math.min(x, rb.length - 1)]].row : null, score: 0.5 });
    for (let c = 0; c < n; c++) {
      const a = ra.flatMap(x => A[x].cells[c] || []), b = rb.flatMap(x => B[x].cells[c] || []);
      if (!a.length && !b.length) continue;
      if (a.length === b.length) a.forEach((id, x) => groups.push([[id], [b[x]]]));
      else groups.push(...(_alignList(a, b, ctx) || [[a, []], [[], b]]));
    }
  }
  return { groups, rowPairs };
}

/** The groups the alignment has now among these paragraphs, joined or not. */
function _groupsNow(aIds, bIds, al) {
  const inB = new Set(bIds), inA = new Set(aIds), of = new Map(), out = [];
  const link = (a, b) => {
    const x = of.get('a' + a), y = of.get('b' + b);
    if (x && y && x !== y) { x[0].push(...y[0]); x[1].push(...y[1]); y[0].forEach(k => of.set('a' + k, x)); y[1].forEach(k => of.set('b' + k, x)); y.length = 0; }
    else if (!x && !y) { const g = [[a], [b]]; of.set('a' + a, g); of.set('b' + b, g); out.push(g); }
    else if (x && !y) { x[1].push(b); of.set('b' + b, x); }
    else if (y && !x) { y[0].push(a); of.set('a' + a, y); }
  };
  for (const a of aIds) { const b = al.srcToTgt.get(a); if (inB.has(b)) link(a, b); }
  for (const b of bIds) { const a = al.tgtToSrc.get(b); if (inA.has(a)) link(a, b); }
  for (const a of aIds) if (!of.has('a' + a)) out.push([[a], []]);
  for (const b of bIds) if (!of.has('b' + b)) out.push([[], [b]]);
  return out.filter(g => g.length);
}

const _total = (groups, ctx) => groups.reduce((n, [a, b]) => n + _groupValue(a.map(id => ctx.S.get(id)), b.map(id => ctx.T.get(id)), ctx.usual), 0);

/** Writes the groups into the alignment; returns the joins they need. */
function _write(groups, al) {
  const joins = [];
  for (const [a, b] of groups) { for (const id of a) al.srcToTgt.set(id, null); for (const id of b) al.tgtToSrc.set(id, null); }
  for (const [a, b] of groups) {
    if (!a.length || !b.length) continue;
    for (const id of a) al.srcToTgt.set(id, b[0]);
    for (const id of b) al.tgtToSrc.set(id, a[0]);
    if (a.length > 1) joins.push({ side: 'src', ids: a.slice(), other: b[0] });
    if (b.length > 1) joins.push({ side: 'tgt', ids: b.slice(), other: a[0] });
  }
  return joins;
}

/** The pairs one with one that keep the order of both files (longest run of them). */
function _inOrder(pairs) {
  const tails = [], prev = new Array(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < j) lo = mid + 1; else hi = mid; }
    if (lo) prev[k] = tails[lo - 1];
    tails[lo] = k;
  });
  const out = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) out.push(pairs[k]);
  return out.reverse();
}

/**
 * The places where several paragraphs stay alone on BOTH sides, facing each other: the structure is too different to
 * say which goes with which. [{ src: [ids], tgt: [ids] }]. Paragraphs alone on one side only are omissions or
 * additions, and are not here.
 */
function _unsure(sL, tL, al, tAt) {
  const pairs = [];
  sL.forEach((p, i) => { const t = al.srcToTgt.get(p.id); if (!_none(t) && tAt.has(t)) pairs.push([i, tAt.get(t)]); });
  const P = [[-1, -1], ..._inOrder(pairs), [sL.length, tL.length]], out = [];
  let last = -9;
  for (let k = 1; k < P.length; k++) {
    const s = sL.slice(P[k - 1][0] + 1, P[k][0]).filter(p => _none(al.srcToTgt.get(p.id))).map(p => p.id);
    const t = tL.slice(P[k - 1][1] + 1, P[k][1]).filter(p => _none(al.tgtToSrc.get(p.id))).map(p => p.id);
    if (!s.length && !t.length) continue;
    // Up to two pairs in between: the same place.
    if (k - last <= 3 && out.length) { out[out.length - 1].src.push(...s); out[out.length - 1].tgt.push(...t); } else out.push({ src: s, tgt: t });
    last = k;
  }
  return out.filter(z => z.src.length >= 2 && z.tgt.length >= 2 && z.src.length + z.tgt.length >= 5);
}

/**
 * Pairs again the stretches whose structure differs. Changes `alignment` (srcToTgt, tgtToSrc, rowPairs) and returns
 * the joins: those of `joins` that stand, and the new ones. What was done is kept in `alignment.stretches`.
 */
export function followReadingOrder(src, tgt, alignment, joins) {
  const al = alignment;
  const floating = (map) => (p) => !(p.frame && !_none(map.get(p.id)));
  let sL = readingOrder(src).filter(floating(al.srcToTgt)), tL = readingOrder(tgt).filter(floating(al.tgtToSrc));
  if (!sL.length || !tL.length) return joins;
  let sAt = new Map(sL.map((p, i) => [p.id, i])), tAt = new Map(tL.map((p, i) => [p.id, i]));
  const lone = (p, map, at) => { const o = map.get(p.id); return _none(o) || !at.has(o); };
  // A paragraph whose pair is empty, or in another part of the document, is alone here.
  const sLone = sL.filter(p => lone(p, al.srcToTgt, tAt)), tLone = tL.filter(p => lone(p, al.tgtToSrc, sAt));

  const lang = detectSourceLang(sL.slice(0, 400).map(p => p.text).join('\n')) || 'en';
  const ctx = { S: new Map(sL.map(p => [p.id, _item(p, lang)])), T: new Map(tL.map(p => [p.id, _item(p, 'es')])), usual: 1 };
  for (const m of [ctx.S, ctx.T]) {
    const n = new Map();
    for (const it of m.values()) if (it.cell) n.set(it.cell, (n.get(it.cell) || 0) + 1);
    for (const it of m.values()) it.inCell = n.get(it.cell) || 0;
  }
  let judged = false;
  const pairsNow = () => {
    const out = [];
    const joined = new Set(joins.flatMap(j => j.ids.map(id => j.side + id).concat((j.side === 'src' ? 'tgt' : 'src') + j.other)));
    sL.forEach((p, i) => {
      const t = al.srcToTgt.get(p.id);
      if (_none(t) || !tAt.has(t) || al.tgtToSrc.get(t) !== p.id || joined.has('src' + p.id) || joined.has('tgt' + t)) return;
      // A pair that says little of the same is no support for its neighbours.
      if (judged && _alike(ctx.S.get(p.id), ctx.T.get(t), ctx.usual) < WEAK) return;
      out.push([i, tAt.get(t)]);
    });
    return _inOrder(out);
  };
  // Stretches between two runs of RUN pairs one after another on both sides, with one pair more of room.
  const stretches = () => {
    const P = pairsNow(), out = [];
    P.unshift([-1, -1]); P.push([sL.length, tL.length]);
    let k = 0;
    while (k < P.length - 1) {
      if (P[k + 1][0] === P[k][0] + 1 && P[k + 1][1] === P[k][1] + 1) { k++; continue; }
      let e = k + 1, run = 0;
      while (e < P.length - 1 && run < RUN) { if (P[e + 1][0] === P[e][0] + 1 && P[e + 1][1] === P[e][1] + 1) run++; else run = 0; e++; }
      const from = Math.max(0, k - 1), to = Math.min(P.length - 1, e - Math.max(0, run - 1));
      out.push([P[from][0] + 1, P[to][0], P[from][1] + 1, P[to][1]]);
      k = Math.max(e - run, k + 1);
      while (k < P.length - 1 && P[k][0] < P[to][0]) k++;
    }
    return out.filter(z => z[1] > z[0] && z[3] > z[2]);
  };

  // What is paired now teaches the length and the words; a few wrong pairs do not outweigh the rest.
  const known = pairsNow().map(([i, j]) => [ctx.S.get(sL[i].id), ctx.T.get(tL[j].id)]);
  const ratios = known.filter(([a, b]) => a.len >= 80 && b.len >= 40).map(([a, b]) => b.len / a.len).sort((x, y) => x - y);
  ctx.usual = ratios.length >= 12 ? Math.min(1.5, Math.max(0.7, ratios[ratios.length >> 1])) : (_USUAL[lang] || 1.1);
  const lex = _lexicon(known);
  const latin = lang === 'en' || lang === 'fr';
  for (const it of ctx.S.values()) _ready(it, lex.to, latin);
  for (const it of ctx.T.values()) _ready(it, lex.from, latin);
  judged = true;
  const zones = stretches();

  let kept = joins;
  al.stretches = [];
  const accept = (kind, groups, before, after) => {
    const a = new Set(groups.flatMap(g => g[0])), b = new Set(groups.flatMap(g => g[1]));
    kept = kept.filter(j => !j.ids.some(id => (j.side === 'src' ? a : b).has(id)) && !(j.side === 'src' ? b : a).has(j.other));
    // A pair from outside with one of these is gone: it is paired here now.
    for (const [x, y] of al.srcToTgt) if (b.has(y) && !a.has(x)) al.srcToTgt.set(x, null);
    for (const [y, x] of al.tgtToSrc) if (a.has(x) && !b.has(y)) al.tgtToSrc.set(y, null);
    kept = kept.concat(_write(groups, al));
    al.stretches.push({ kind, src: [...a], tgt: [...b], before, after });
  };

  // 1. Tables facing tables.
  const settled = new Set(), outS = new Set(), outT = new Set();
  const alone = new Set(sLone.map(p => 's' + p.id).concat(tLone.map(p => 't' + p.id)));
  for (const tp of (al.tablePairs || [])) {
    if (!tp.srcTable || !tp.tgtTable) continue;
    const ids = (t, at) => t.rows.flatMap(r => r.flatMap(c => c.paraIds)).filter(id => at.has(id));
    const a = ids(tp.srcTable, sAt), b = ids(tp.tgtTable, tAt);
    if (!a.length || !b.length) continue;
    const now = _groupsNow(a, b, al), before = _total(now, ctx);
    const weak = now.filter(g => g[0].length && g[1].length && _groupValue(g[0].map(id => ctx.S.get(id)), g[1].map(id => ctx.T.get(id)), ctx.usual) < WEAK).length;
    if (!a.some(id => alone.has('s' + id)) && !b.some(id => alone.has('t' + id)) && weak < 3) continue;
    let r = _alignTables(tp.srcTable, tp.tgtTable, src, tgt, ctx, false), after = r ? _total(r.groups, ctx) : -1e9;
    const f = _alignTables(tp.srcTable, tp.tgtTable, src, tgt, ctx, true), other = f ? _total(f.groups, ctx) : -1e9;
    // Another order has to explain the table much better.
    const moved = f && other > Math.max(before, after) + Math.max(1, 0.08 * f.groups.length);
    if (moved) { r = f; after = other; }
    if (!r || after <= before + MARGIN) continue;
    accept(moved ? 'order' : 'table', r.groups, before, after);
    if (moved) (al.reordered = al.reordered || []).push([tp.srcTable.idx, tp.tgtTable.idx]);
    tp.rowPairs = r.rowPairs;
    tp.byText = true;
    a.forEach(id => settled.add(id));
    if (moved) { a.forEach(id => outS.add(id)); b.forEach(id => outT.add(id)); }
  }
  // A table in another order is out of the reading order: it is settled.
  if (outS.size) {
    sL = sL.filter(p => !outS.has(p.id)); tL = tL.filter(p => !outT.has(p.id));
    sAt = new Map(sL.map((p, i) => [p.id, i])); tAt = new Map(tL.map((p, i) => [p.id, i]));
  }

  // 2. Everything else, in reading order.
  for (const [a0, a1, b0, b1] of (settled.size ? stretches() : zones)) {
    const a = sL.slice(a0, a1).map(p => p.id), b = tL.slice(b0, b1).map(p => p.id);
    if (a.length * b.length > 4e7 || a.every(id => settled.has(id))) continue;
    const groups = _alignList(a, b, ctx);
    if (!groups) continue;
    const before = _total(_groupsNow(a, b, al), ctx), after = _total(groups, ctx);
    if (after <= before + MARGIN || after < 0.28 * Math.min(a.length, b.length)) continue;   // nothing to rely on: left as it was
    accept('text', groups, before, after);
  }

  // Rows left without a counterpart whose text now has one are no longer rows missing.
  if (al.stretches.length) for (const tp of (al.tablePairs || [])) {
    if (!tp.srcTable || !tp.tgtTable || tp.byText) continue;
    tp.rowPairs = tp.rowPairs.filter(rp => {
      if (rp.srcRow !== null && rp.tgtRow !== null) return true;
      const row = rp.srcRow !== null ? tp.srcTable.rows[rp.srcRow] : tp.tgtTable.rows[rp.tgtRow];
      const map = rp.srcRow !== null ? al.srcToTgt : al.tgtToSrc, model = rp.srcRow !== null ? src : tgt;
      return !row.some(c => c.paraIds.some(id => _has(model.paras[id]) && !_none(map.get(id))));
    });
  }
  // Several paragraphs already paired with one, side by side: the checks read them as one paragraph too.
  const joined = new Set(kept.flatMap(j => j.ids.map(id => j.side + id).concat((j.side === 'src' ? 'tgt' : 'src') + j.other)));
  const several = (L, at, map, back, side) => {
    const other = side === 'src' ? 'tgt' : 'src', far = side === 'src' ? tAt : sAt;
    for (let i = 0; i < L.length;) {
      const o = map.get(L[i].id);
      let e = i + 1;
      while (e < L.length && !_none(o) && map.get(L[e].id) === o) e++;
      const ids = L.slice(i, e).map(p => p.id);
      if (ids.length > 1 && ids.length <= MAX_JOIN && far.has(o) && ids.includes(back.get(o)) && !joined.has(other + o) && !ids.some(id => joined.has(side + id))) {
        kept = kept.concat([{ side, ids, other: o }]);
        back.set(o, ids[0]);
      }
      i = e;
    }
  };
  several(sL, sAt, al.srcToTgt, al.tgtToSrc, 'src');
  several(tL, tAt, al.tgtToSrc, al.srcToTgt, 'tgt');
  al.unsure = _unsure(sL, tL, al, tAt);
  return kept;
}
