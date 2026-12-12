/**
 * un-checks.js - The checks the Final_Check app adds to COMeT's engine (checks.js).
 *
 *   docsymbols  UN document symbols (S/2026/208, A/RES/79/1, E/CN.6/2025/L.1...) compared byte for byte
 *               between each pair of aligned paragraphs: missing, changed (a digit transposed, an organ
 *               code changed), spaced differently, or present only in the translation.
 *   symlinks    A hyperlink whose address names a UN document (undocs.org, docs.un.org,
 *               documents.un.org) that is not the symbol its own text cites; the same link of the
 *               original pointing to another document; a Spanish link that opens another language version.
 *   masthead    The title page: the corner symbol (also repeated in the running headers), the date, the
 *               distribution, "Original:" and the organ, against the original's.
 *   romans      Roman numerals of the original (Article II, annex IV, part III) missing in the translation.
 *   ordsigns    Spanish ordinal indicators written with a degree sign or a look-alike ("1\u00b0" for
 *               "1\u00ba"), or with a superscript letter o / a instead of the indicator.
 *   reflists    Reference lists the user loads (country names, programme items...): a term of the original
 *               must come out as the list's Spanish form, and a form the list marks as wrong is reported.
 *
 * Each check returns issues in the shape checks.js uses:
 *   { check, severity, title, message, srcParaId, tgtParaId, srcSpans, tgtSpans, excerpt }
 *
 * Also here: inventory() (the structural inventory of both files) and locationOf() (where a paragraph is:
 * title page, section, numbered paragraph, footnote, table...).
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { paragraphLinks } from './checks.js';
import { alignSequences } from './align.js';
import { foreignLabel } from './source-lang.js';

// ------------------------------------------------------------------
// Document symbols
// ------------------------------------------------------------------

// A UN document symbol: an organ code in capitals, then at least one "/" element; digits somewhere; an
// optional year in parentheses ("S/RES/2701 (2023)"). A period INSIDE is always followed by a digit or a
// letter of the symbol ("E/CN.6", "S/PV.9772", "A/C.5/79/L.1"); a final period is the sentence's.
const _SYMBOL_RE = /(?<![A-Za-z0-9\/.\-])([A-Z][A-Z0-9]{0,11}(?:\.\d+)?(?:\/(?:[A-Za-z0-9]+(?:[.\-][A-Za-z0-9]+)*))+(?:[ \u00a0]?\(\d{4}\))?)/g;

/** The UN document symbols of a text: [{ sym, start, end }] (sym exactly as written). */
export function findSymbols(text) {
  const t = String(text || '');
  const out = [];
  if (t.indexOf('/') === -1) return out;
  const re = new RegExp(_SYMBOL_RE.source, 'g');
  let m;
  while ((m = re.exec(t)) !== null) {
    const sym = m[1];
    if (!/\d/.test(sym)) continue;                      // "N/A", "UNDP/UNFPA": no number, not a symbol
    if (/^[A-Z]\/[A-Z]$/.test(sym)) continue;
    // A URL is read by symlinks, not here.
    const before = t.slice(Math.max(0, m.index - 12), m.index);
    if (/(?:https?:\/\/|www\.|\.org\/|\.int\/)[^\s]*$/i.test(before)) continue;
    out.push({ sym, start: m.index, end: m.index + sym.length });
  }
  return out;
}

/** A symbol as compared: non-breaking spaces as plain ones. */
function _symKey(s) { return String(s || '').replace(/[\u00a0\u202f]/g, ' '); }
/** A symbol with every blank removed (to tell a spacing difference from a real one). */
function _symBare(s) { return String(s || '').replace(/[\s\u00a0\u202f]/g, ''); }

function _lev(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // A transposition ("914" / "941") costs one.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Where `sym` is written in `text` with blanks of its own ("A/ 79/306", "S /2026/1"), or null. */
function _spacedVariant(text, sym) {
  const parts = _symBare(sym).split('');
  const src = parts.map(ch => ch.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')).join('[ \\u00a0\\u202f]?');
  const re = new RegExp('(?<![A-Za-z0-9])' + src + '(?![A-Za-z0-9])');
  const m = String(text || '').match(re);
  return m ? { start: m.index, end: m.index + m[0].length, text: m[0] } : null;
}

function _excerpt(text, max) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : t.slice(0, max - 1) + '\u2026';
}

function _neighbourText(model, id) {
  return [model.paras[id - 1], model.paras[id], model.paras[id + 1]].filter(Boolean).map(p => p.text || '').join('\n');
}

/** Every symbol of a whole model, as a Set of keys (for the softer "elsewhere" verdict). */
function _allSymbols(model) {
  const s = new Set();
  for (const p of model.paras) for (const f of findSymbols(p.text)) s.add(_symBare(f.sym));
  return s;
}

function _checkDocSymbols(src, tgt, alignment, add) {
  const tgtAll = _allSymbols(tgt);
  const srcAll = _allSymbols(src);
  const usedTgt = new Set();   // 'pid:start' of target symbols already accounted for
  for (const sp of src.paras) {
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined) continue;
    const sSyms = findSymbols(sp.text);
    if (!sSyms.length) continue;
    const tp = tgt.paras[tId];
    if (!tp) continue;
    // The target symbols of the aligned paragraph and its neighbours (a sentence can move across).
    const cands = [];
    for (const id of [tId, tId - 1, tId + 1]) {
      const p = tgt.paras[id];
      if (!p) continue;
      for (const f of findSymbols(p.text)) cands.push({ ...f, pid: id });
    }
    for (const s of sSyms) {
      const key = _symKey(s.sym);
      let hit = cands.find(c => !usedTgt.has(c.pid + ':' + c.start) && _symKey(c.sym) === key);
      if (hit) { usedTgt.add(hit.pid + ':' + hit.start); continue; }
      // Same symbol, blanks of its own.
      hit = cands.find(c => !usedTgt.has(c.pid + ':' + c.start) && _symBare(c.sym) === _symBare(s.sym));
      if (hit) {
        usedTgt.add(hit.pid + ':' + hit.start);
        add({ check: 'docsymbols', severity: 'error',
          title: 'Symbol spaced differently: "' + s.sym + '" / "' + hit.sym + '"',
          message: 'The original writes the document symbol "' + s.sym + '" and the translation "' + hit.sym + '". Symbols must match byte for byte, blanks included.',
          srcParaId: sp.id, tgtParaId: hit.pid, srcSpans: [{ start: s.start, end: s.end }],
          tgtSpans: [{ start: hit.start, end: hit.end }], excerpt: _excerpt(tgt.paras[hit.pid].text, 140),
          srcText: s.sym, tgtText: hit.sym });
        continue;
      }
      // Written with a blank inside that breaks it up ("A/ 79/306").
      const spaced = _spacedVariant(_neighbourText(tgt, tId), s.sym);
      if (spaced && spaced.text !== s.sym) {
        add({ check: 'docsymbols', severity: 'error',
          title: 'Symbol spaced differently: "' + s.sym + '" / "' + spaced.text + '"',
          message: 'The original writes the document symbol "' + s.sym + '" and the translation "' + spaced.text + '", with a blank inside. Symbols must match byte for byte.',
          srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: s.start, end: s.end }], tgtSpans: null,
          excerpt: _excerpt(tp.text, 140), srcText: s.sym, tgtText: spaced.text });
        continue;
      }
      // A near miss: a digit transposed, an organ code changed, a part cut off.
      let best = null;
      for (const c of cands) {
        if (usedTgt.has(c.pid + ':' + c.start)) continue;
        if (srcAll.has(_symBare(c.sym))) continue;        // a symbol the original also cites: not this one
        const d = _lev(_symBare(s.sym), _symBare(c.sym));
        const prefix = _symBare(s.sym).indexOf(_symBare(c.sym)) === 0 || _symBare(c.sym).indexOf(_symBare(s.sym)) === 0;
        if ((d <= 2 || prefix) && (!best || d < best.d)) best = { c, d };
      }
      if (best) {
        usedTgt.add(best.c.pid + ':' + best.c.start);
        add({ check: 'docsymbols', severity: 'error',
          title: 'Symbol changed: "' + s.sym + '" -> "' + best.c.sym + '"',
          message: 'The original cites "' + s.sym + '" and the translation "' + best.c.sym + '" at the same place: a transposed or wrong digit, a changed organ code or a truncated symbol. Symbols must match exactly.',
          srcParaId: sp.id, tgtParaId: best.c.pid, srcSpans: [{ start: s.start, end: s.end }],
          tgtSpans: [{ start: best.c.start, end: best.c.end }], excerpt: _excerpt(tgt.paras[best.c.pid].text, 140),
          srcText: s.sym, tgtText: best.c.sym });
        continue;
      }
      const elsewhere = tgtAll.has(_symBare(s.sym));
      add({ check: 'docsymbols', severity: elsewhere ? 'warn' : 'error',
        title: 'Symbol missing: "' + s.sym + '"',
        message: elsewhere
          ? 'The document symbol "' + s.sym + '" of the original is not in the aligned paragraph of the translation (it does appear elsewhere in the document). Check the cross-reference.'
          : 'The document symbol "' + s.sym + '" of the original does not appear anywhere in the translation: a missing cross-reference.',
        srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: s.start, end: s.end }], tgtSpans: null,
        excerpt: _excerpt(sp.text, 140), srcText: s.sym, tgtText: '' });
    }
  }
  // Symbols the translation has and the original does not.
  for (const tp of tgt.paras) {
    const tSyms = findSymbols(tp.text);
    if (!tSyms.length) continue;
    const sId = alignment.tgtToSrc.get(tp.id);
    if (sId === undefined) continue;
    for (const t of tSyms) {
      if (usedTgt.has(tp.id + ':' + t.start)) continue;
      if (srcAll.has(_symBare(t.sym))) continue;   // cited somewhere in the original: not an addition
      add({ check: 'docsymbols', severity: 'warn',
        title: 'Symbol only in the translation: "' + t.sym + '"',
        message: 'The translation cites the document symbol "' + t.sym + '", which the original does not cite anywhere. Check it against the original.',
        srcParaId: sId === null ? null : sId, tgtParaId: tp.id, srcSpans: null,
        tgtSpans: [{ start: t.start, end: t.end }], excerpt: _excerpt(tp.text, 140), srcText: '', tgtText: t.sym });
    }
  }
}

// ------------------------------------------------------------------
// Hyperlinks to UN documents
// ------------------------------------------------------------------

const _UN_DOC_HOST_RE = /^https?:\/\/(?:www\.)?(?:undocs\.org|docs\.un\.org|documents\.un\.org|documents-dds-ny\.un\.org)\//i;
const _LANG_SEG = { en: 'English', es: 'Spanish', sp: 'Spanish', fr: 'French', ru: 'Russian', zh: 'Chinese', ch: 'Chinese', ar: 'Arabic' };

/**
 * The UN document an address opens: { sym, lang } or null. Reads undocs.org/<lang>/<symbol>,
 * docs.un.org/<lang>/<symbol> and documents.un.org/...?s=<symbol>&l=<lang> (or symbol=...).
 */
export function symbolOfUrl(url) {
  const u = String(url || '').trim();
  if (!_UN_DOC_HOST_RE.test(u)) return null;
  let path = u.replace(_UN_DOC_HOST_RE, '');
  const q = path.indexOf('?');
  if (q !== -1) {
    const params = new URLSearchParams(path.slice(q + 1));
    const s = params.get('s') || params.get('symbol');
    if (s) return { sym: _symBare(decodeURIComponent(s)), lang: (params.get('l') || params.get('lang') || '').toLowerCase() || null };
    path = path.slice(0, q);
  }
  path = path.replace(/#.*$/, '');
  try { path = decodeURIComponent(path); } catch (_) { /* as written */ }
  let lang = null;
  const m = path.match(/^([a-z]{2})\/(.*)$/i);
  if (m && _LANG_SEG[m[1].toLowerCase()] && /\//.test(m[2])) { lang = m[1].toLowerCase(); path = m[2]; }
  else if (m && _LANG_SEG[m[1].toLowerCase()] && /^[A-Z]/.test(m[2])) { lang = m[1].toLowerCase(); path = m[2]; }
  path = path.replace(/\/+$/, '');
  if (!/^[A-Z]/.test(path) || !/\d/.test(path)) return null;
  return { sym: _symBare(path), lang };
}

/** Two bare symbols name the same document: equal, or one adds a bracketed qualifier ("(2023)", "(PartI)"). */
function _sameDoc(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return (b.indexOf(a + '(') === 0) || (a.indexOf(b + '(') === 0);
}

/**
 * The links of a paragraph one by one: runs next to each other with the same address are one link, and the
 * same address cited twice is two (paragraphLinks joins them by address, which read "S/2022/427S/2022/427").
 */
export function linkSpans(para) {
  const out = [];
  let pos = 0, cur = null;
  for (const r of (para && para.runs) || []) {
    const t = r.t || '';
    if (r.link && t) {
      if (cur && cur.url === r.link && cur.end === pos) { cur.text += t; cur.end = pos + t.length; }
      else { cur = { url: r.link, text: t, start: pos, end: pos + t.length }; out.push(cur); }
    } else if (t) cur = null;
    pos += t.length;
  }
  return out;
}

function _checkSymLinks(src, tgt, alignment, add, opts) {
  const check = (model, side) => {
    for (const p of model.paras) {
      for (const l of linkSpans(p)) {
        const u = symbolOfUrl(l.url);
        if (!u) continue;
        // The symbol the link text cites: a whole symbol, or else the number ("resolution 54/27").
        const written = findSymbols(l.text);
        if (written.length) {
          if (written.some(w => _sameDoc(_symBare(w.sym), u.sym))) continue;
          add({ check: 'symlinks', severity: 'error',
            title: 'Link opens another document: "' + written[0].sym + '" -> ' + u.sym,
            message: 'In the ' + side + ', the text "' + l.text + '" cites ' + written[0].sym + ' but its hyperlink (' + l.url + ') opens ' + u.sym + '.',
            srcParaId: side === 'original' ? p.id : (alignment.tgtToSrc.get(p.id) ?? null),
            tgtParaId: side === 'original' ? (alignment.srcToTgt.get(p.id) ?? null) : p.id,
            srcSpans: side === 'original' ? [{ start: l.start, end: l.end }] : null,
            tgtSpans: side === 'original' ? null : [{ start: l.start, end: l.end }],
            excerpt: _excerpt(p.text, 140), srcText: side === 'original' ? l.text : '', tgtText: side === 'original' ? '' : l.text });
          continue;
        }
        const nums = (l.text.match(/\d+(?:\/\d+)+|\d{3,}/g) || []);
        if (nums.length && !nums.some(n => u.sym.indexOf(n.replace(/\s/g, '')) !== -1)) {
          add({ check: 'symlinks', severity: 'error',
            title: 'Link number differs: "' + l.text.trim() + '" -> ' + u.sym,
            message: 'In the ' + side + ', the linked text "' + l.text.trim() + '" does not carry the number of the document its hyperlink opens (' + u.sym + ', ' + l.url + ').',
            srcParaId: side === 'original' ? p.id : (alignment.tgtToSrc.get(p.id) ?? null),
            tgtParaId: side === 'original' ? (alignment.srcToTgt.get(p.id) ?? null) : p.id,
            srcSpans: side === 'original' ? [{ start: l.start, end: l.end }] : null,
            tgtSpans: side === 'original' ? null : [{ start: l.start, end: l.end }],
            excerpt: _excerpt(p.text, 140), srcText: side === 'original' ? l.text : '', tgtText: side === 'original' ? '' : l.text });
        }
      }
    }
  };
  check(src, 'original');
  check(tgt, 'translation');

  // The same link on both sides: the original links a paragraph to a document, the translation to another.
  for (const sp of src.paras) {
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined) continue;
    const sLinks = paragraphLinks(sp).map(l => ({ l, u: symbolOfUrl(l.url) })).filter(x => x.u);
    if (!sLinks.length) continue;
    const tLinks = [];
    for (const id of [tId, tId - 1, tId + 1]) {
      const p = tgt.paras[id];
      if (p) for (const l of paragraphLinks(p)) { const u = symbolOfUrl(l.url); if (u) tLinks.push({ l, u, pid: id }); }
    }
    const unmatchedT = tLinks.filter(x => !sLinks.some(s => _sameDoc(s.u.sym, x.u.sym)));
    for (const s of sLinks) {
      if (tLinks.some(x => _sameDoc(x.u.sym, s.u.sym))) continue;
      const other = unmatchedT.shift();
      // A link simply missing is what the Hyperlinks check reports: said once, not twice.
      if (!other && opts && opts.hyperlinks) continue;
      add({ check: 'symlinks', severity: other ? 'error' : 'warn',
        title: other ? ('Link opens another document: ' + s.u.sym + ' -> ' + other.u.sym) : ('Link missing in the translation: ' + s.u.sym),
        message: other
          ? ('The original links "' + s.l.text.trim() + '" to ' + s.u.sym + '; the translation links "' + other.l.text.trim() + '" to ' + other.u.sym + ' (' + other.l.url + ').')
          : ('The original links "' + s.l.text.trim() + '" to the document ' + s.u.sym + ' (' + s.l.url + '); the aligned paragraph of the translation has no link to it.'),
        srcParaId: sp.id, tgtParaId: other ? other.pid : tId,
        srcSpans: [{ start: s.l.start, end: s.l.end }],
        tgtSpans: other ? [{ start: other.l.start, end: other.l.end }] : null,
        excerpt: _excerpt(sp.text, 140), srcText: s.l.text, tgtText: other ? other.l.text : '' });
    }
  }

  // A Spanish document whose link opens another language version.
  for (const p of tgt.paras) {
    for (const l of paragraphLinks(p)) {
      const u = symbolOfUrl(l.url);
      if (!u || !u.lang || u.lang === 'es' || u.lang === 'sp') continue;
      add({ check: 'symlinks', severity: 'warn',
        title: 'Link opens the ' + (_LANG_SEG[u.lang] || u.lang) + ' version: ' + u.sym,
        message: 'The hyperlink of "' + l.text.trim() + '" in the translation (' + l.url + ') opens the ' + (_LANG_SEG[u.lang] || u.lang) + ' version of ' + u.sym + '. A Spanish document normally links to the Spanish version (/es/).',
        srcParaId: alignment.tgtToSrc.get(p.id) ?? null, tgtParaId: p.id, srcSpans: null,
        tgtSpans: [{ start: l.start, end: l.end }], excerpt: _excerpt(p.text, 140), srcText: '', tgtText: l.text });
    }
  }
}

// ------------------------------------------------------------------
// Title page (masthead) and corner symbol
// ------------------------------------------------------------------

const _MONTHS = {
  en: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  fr: ['janvier', 'f\u00e9vrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'ao\u00fbt', 'septembre', 'octobre', 'novembre', 'd\u00e9cembre'],
  ru: ['\u044f\u043d\u0432\u0430\u0440\u044f', '\u0444\u0435\u0432\u0440\u0430\u043b\u044f', '\u043c\u0430\u0440\u0442\u0430', '\u0430\u043f\u0440\u0435\u043b\u044f', '\u043c\u0430\u044f', '\u0438\u044e\u043d\u044f', '\u0438\u044e\u043b\u044f', '\u0430\u0432\u0433\u0443\u0441\u0442\u0430', '\u0441\u0435\u043d\u0442\u044f\u0431\u0440\u044f', '\u043e\u043a\u0442\u044f\u0431\u0440\u044f', '\u043d\u043e\u044f\u0431\u0440\u044f', '\u0434\u0435\u043a\u0430\u0431\u0440\u044f']
};

/** The dates of a text in any of the six languages: [{ d, m, y, start, end }]. */
export function findDates(text) {
  const t = String(text || '');
  const out = [];
  const low = t.toLowerCase();
  for (const lang of Object.keys(_MONTHS)) {
    _MONTHS[lang].forEach((name, mi) => {
      const de = lang === 'es' ? '(?:[ \\u00a0]+de)?' : '';
      // "9 August 2024", "9 de agosto de 2024", "9 ao\u00fbt 2024", "1er mai 2024"
      const re1 = new RegExp('(?<![\\p{L}\\d])(\\d{1,2})(?:er|\\u00ba|st|nd|rd|th)?' + de + '[ \\u00a0]+' + name + de + '[ \\u00a0]+(\\d{4})', 'gu');
      let m;
      while ((m = re1.exec(low)) !== null) out.push({ d: +m[1], m: mi + 1, y: +m[2], start: m.index, end: m.index + m[0].length });
      // "August 9, 2024"
      if (lang === 'en') {
        const re2 = new RegExp('(?<![\\p{L}])' + name + '[ \\u00a0]+(\\d{1,2}),?[ \\u00a0]+(\\d{4})', 'gu');
        while ((m = re2.exec(low)) !== null) out.push({ d: +m[1], m: mi + 1, y: +m[2], start: m.index, end: m.index + m[0].length });
      }
    });
  }
  // Chinese and Japanese order: 2024 nian 8 yue 9 ri
  const reZh = /(\d{4})\u5e74(\d{1,2})\u6708(\d{1,2})\u65e5/g;
  let m;
  while ((m = reZh.exec(t)) !== null) out.push({ d: +m[3], m: +m[2], y: +m[1], start: m.index, end: m.index + m[0].length });
  // Arabic: 9 August 2024 with Arabic month names (Gregorian, the Levant and the Maghreb forms).
  const AR = [['\u064a\u0646\u0627\u064a\u0631', '\u0643\u0627\u0646\u0648\u0646 \u0627\u0644\u062b\u0627\u0646\u064a'], ['\u0641\u0628\u0631\u0627\u064a\u0631', '\u0634\u0628\u0627\u0637'], ['\u0645\u0627\u0631\u0633', '\u0622\u0630\u0627\u0631'], ['\u0623\u0628\u0631\u064a\u0644', '\u0646\u064a\u0633\u0627\u0646'], ['\u0645\u0627\u064a\u0648', '\u0623\u064a\u0627\u0631'], ['\u064a\u0648\u0646\u064a\u0647', '\u062d\u0632\u064a\u0631\u0627\u0646'], ['\u064a\u0648\u0644\u064a\u0647', '\u062a\u0645\u0648\u0632'], ['\u0623\u063a\u0633\u0637\u0633', '\u0622\u0628'], ['\u0633\u0628\u062a\u0645\u0628\u0631', '\u0623\u064a\u0644\u0648\u0644'], ['\u0623\u0643\u062a\u0648\u0628\u0631', '\u062a\u0634\u0631\u064a\u0646 \u0627\u0644\u0623\u0648\u0644'], ['\u0646\u0648\u0641\u0645\u0628\u0631', '\u062a\u0634\u0631\u064a\u0646 \u0627\u0644\u062b\u0627\u0646\u064a'], ['\u062f\u064a\u0633\u0645\u0628\u0631', '\u0643\u0627\u0646\u0648\u0646 \u0627\u0644\u0623\u0648\u0644']];
  AR.forEach((names, mi) => {
    for (const name of names) {
      const re = new RegExp('(\\d{1,2})[ \\u00a0]+' + name + '(?:[ \\u00a0]*/[ \\u00a0]*[\\u0600-\\u06ff ]+?)?[ \\u00a0]+(\\d{4})', 'g');
      let a;
      while ((a = re.exec(t)) !== null) out.push({ d: +a[1], m: mi + 1, y: +a[2], start: a.index, end: a.index + a[0].length });
    }
  });
  out.sort((a, b) => a.start - b.start);
  return out.filter((x, i) => !out.some((o, j) => j < i && o.start <= x.start && o.end >= x.end));
}

// "Original: English" in the six languages -> language code.
const _LANG_WORDS = [
  ['en', /^(english|anglais|ingl\u00e9s|\u0430\u043d\u0433\u043b\u0438\u0439\u0441\u043a\u0438\u0439|\u82f1\u6587|\u0627\u0644\u0625\u0646\u0643\u0644\u064a\u0632\u064a\u0629|\u0627\u0644\u0627\u0646\u0643\u0644\u064a\u0632\u064a\u0629|\u0627\u0644\u0625\u0646\u062c\u0644\u064a\u0632\u064a\u0629)/i],
  ['fr', /^(french|fran\u00e7ais|franc\u00e9s|\u0444\u0440\u0430\u043d\u0446\u0443\u0437\u0441\u043a\u0438\u0439|\u6cd5\u6587|\u0627\u0644\u0641\u0631\u0646\u0633\u064a\u0629)/i],
  ['es', /^(spanish|espagnol|espa\u00f1ol|\u0438\u0441\u043f\u0430\u043d\u0441\u043a\u0438\u0439|\u897f\u73ed\u7259\u6587|\u0627\u0644\u0625\u0633\u0628\u0627\u0646\u064a\u0629)/i],
  ['ru', /^(russian|russe|ruso|\u0440\u0443\u0441\u0441\u043a\u0438\u0439|\u4fc4\u6587|\u0627\u0644\u0631\u0648\u0633\u064a\u0629)/i],
  ['zh', /^(chinese|chinois|chino|\u043a\u0438\u0442\u0430\u0439\u0441\u043a\u0438\u0439|\u4e2d\u6587|\u0627\u0644\u0635\u064a\u0646\u064a\u0629)/i],
  ['ar', /^(arabic|arabe|\u00e1rabe|\u0430\u0440\u0430\u0431\u0441\u043a\u0438\u0439|\u963f\u62c9\u4f2f\u6587|\u0627\u0644\u0639\u0631\u0628\u064a\u0629)/i]
];
const _ORIGINAL_RE = /(?:original|\u043f\u043e\u0434\u043b\u0438\u043d\u043d\u0438\u043a|\u539f\u6587|\u0627\u0644\u0623\u0635\u0644)[ \u00a0]*[:\uff1a][ \u00a0]*([^\n\r]+)/i;
function _originalLangs(text) {
  const out = [];
  for (const line of String(text || '').split(/\n/)) {
    const m = line.match(_ORIGINAL_RE);
    if (!m) continue;
    for (const part of m[1].split(/[\/,;]| and | et | y /)) {
      const w = part.trim();
      const hit = _LANG_WORDS.find(([, re]) => re.test(w));
      if (hit) out.push(hit[0]);
    }
  }
  return out;
}

// Distribution: general / limited / restricted.
function _distribution(text) {
  const t = String(text || '');
  const m = t.match(/distr\.?[ \u00a0]*[:\uff1a]?[ \u00a0]*([^\n\r]{1,30})/i) ||
            t.match(/\u0420\u0430\u0441\u043f\u0440\.?[ \u00a0]*[:\uff1a]?[ \u00a0]*([^\n\r]{1,30})/i);
  if (!m) return null;
  const w = m[1].toLowerCase();
  if (/^(general|g\u00e9n\u00e9rale|\u043e\u0431\u0449\u0430\u044f)/.test(w)) return 'general';
  if (/^(limited|limit\u00e9e|limitada|\u043e\u0433\u0440\u0430\u043d\u0438\u0447\u0435\u043d\u043d\u0430\u044f)/.test(w)) return 'limited';
  if (/^(restricted|restreinte|reservada|\u0441\u043f\u0435\u0446\u0438\u0430\u043b\u044c\u043d\u0430\u044f)/.test(w)) return 'restricted';
  return null;
}

// The organ a symbol belongs to and its Spanish masthead name.
const _ORGANS = [
  [/^A\//, 'Asamblea General'],
  [/^S\//, 'Consejo de Seguridad'],
  [/^E\//, 'Consejo Econ\u00f3mico y Social']
];

/** The paragraphs of the title page: the first-page header (where the UN masthead lives) and, when there is
 *  none, the default header of the first section; plus the body paragraphs before the first heading or
 *  numbered paragraph (at most 25). */
export function titlePage(model) {
  const hfs = (model.headerFooters || []).filter(e => e && e.kind === 'header');
  const first = hfs.filter(e => e.type === 'first');
  const mast = (first.length ? first : hfs.filter(e => (e.section || 0) === 0 && e.type === 'default')).slice(0, 1);
  const headerIds = [];
  for (const e of mast) for (const id of (e.paraIds || [])) headerIds.push(id);
  // The body before the first numbered paragraph or section heading, tables included (a translation often
  // lays its title page out in a table where the original uses plain paragraphs).
  const bodyIds = [];
  const ends = (p) => (p.listPrefix && /\d|^[IVX]+\.?$/.test(p.listPrefix.trim())) ||
    /^\s*\d{1,3}[.\t]/.test(p.text || '') || !!foreignLabel(p.text || '') || /^\s*[IVX]{1,4}[.)]/.test(p.text || '');
  outer:
  for (const b of (model.blocks || [])) {
    const ids = b.type === 'p' ? [b.paraId]
      : b.type === 'table' && model.tables[b.tIdx] ? model.tables[b.tIdx].rows.flatMap(r => r.flatMap(c => c.paraIds))
      : b.type === 'textbox' ? (b.paraIds || []) : [];
    for (const id of ids) {
      const p = model.paras[id];
      if (!p) continue;
      if (b.type === 'p' && ends(p)) break outer;
      bodyIds.push(p.id);
      if (bodyIds.length >= 40) break outer;
    }
  }
  return { headerIds, bodyIds, mastEntries: mast };
}

function _checkMasthead(src, tgt, alignment, add, opts) {
  const sTP = titlePage(src), tTP = titlePage(tgt);
  const sIds = sTP.headerIds.length ? sTP.headerIds : sTP.bodyIds.slice(0, 12);
  const tIds = tTP.headerIds.length ? tTP.headerIds : tTP.bodyIds.slice(0, 12);
  if (!sIds.length || !tIds.length) return;
  const sText = sIds.map(id => src.paras[id].text || '').join('\n');
  const tText = tIds.map(id => tgt.paras[id].text || '').join('\n');
  const sFirst = sIds[0], tFirst = tIds[0];
  const where = (model, ids, pred) => { for (const id of ids) if (pred(model.paras[id].text || '')) return id; return ids[0]; };

  // 1. The corner symbol(s).
  const sSyms = findSymbols(sText).map(f => _symKey(f.sym));
  const tSyms = findSymbols(tText).map(f => _symKey(f.sym));
  const mainSym = sSyms[0] || null;
  for (const s of sSyms) {
    if (tSyms.indexOf(s) !== -1) continue;
    const near = tSyms.find(t => _symBare(t) === _symBare(s) || _lev(_symBare(t), _symBare(s)) <= 2);
    const sPid = where(src, sIds, x => x.indexOf(s) !== -1);
    add({ check: 'masthead', severity: 'error',
      title: near ? ('Corner symbol differs: "' + s + '" / "' + near + '"') : ('Corner symbol missing: "' + s + '"'),
      message: near
        ? ('The title page of the original carries the symbol "' + s + '" and the translation "' + near + '". The symbol in the corner must be identical, byte for byte.')
        : ('The title page of the original carries the symbol "' + s + '", which the title page of the translation does not.'),
      srcParaId: sPid, tgtParaId: near ? where(tgt, tIds, x => x.indexOf(near) !== -1) : tFirst,
      srcSpans: _spanOf(src.paras[sPid].text, s), tgtSpans: near ? _spanOf(tgt.paras[where(tgt, tIds, x => x.indexOf(near) !== -1)].text, near) : null,
      excerpt: _excerpt(sText, 140), srcText: s, tgtText: near || '', location: 'Title page' });
  }
  // The symbol repeated in the running headers of the translation.
  if (mainSym) {
    const tHdr = (tgt.headerFooters || []).filter(e => e && e.kind === 'header' && !(tTP.mastEntries || []).includes(e));
    for (const e of tHdr) {
      const txt = (e.paraIds || []).map(id => tgt.paras[id] ? tgt.paras[id].text : '').join('\n');
      const syms = findSymbols(txt).map(f => _symKey(f.sym));
      for (const s of syms) {
        if (s === mainSym || sSyms.indexOf(s) !== -1) continue;
        const pid = (e.paraIds || []).find(id => tgt.paras[id] && tgt.paras[id].text.indexOf(s) !== -1);
        add({ check: 'masthead', severity: 'error',
          title: 'Running header symbol differs: "' + s + '"',
          message: 'A page header of the translation carries the symbol "' + s + '", but the document is ' + mainSym + '.',
          srcParaId: null, tgtParaId: pid ?? null, srcSpans: null,
          tgtSpans: pid !== undefined ? _spanOf(tgt.paras[pid].text, s) : null,
          excerpt: _excerpt(txt, 140), srcText: mainSym, tgtText: s, location: 'Page header' });
      }
    }
  }

  // 2. The date.
  const sDates = findDates(sText), tDates = findDates(tText);
  if (sDates.length) {
    const d = sDates[0];
    const same = tDates.find(x => x.d === d.d && x.m === d.m && x.y === d.y);
    if (!same) {
      const sPid = where(src, sIds, x => findDates(x).length > 0);
      const tPid = tDates.length ? where(tgt, tIds, x => findDates(x).length > 0) : tFirst;
      add({ check: 'masthead', severity: 'error',
        title: 'Title page date: ' + d.d + '/' + d.m + '/' + d.y + (tDates.length ? ' vs ' + tDates[0].d + '/' + tDates[0].m + '/' + tDates[0].y : ' missing'),
        message: tDates.length
          ? ('The date on the title page of the original (' + sText.slice(d.start, d.end) + ') is not the date of the translation (' + tText.slice(tDates[0].start, tDates[0].end) + ').')
          : ('The title page of the original is dated ' + sText.slice(d.start, d.end) + '; no date was found on the title page of the translation.'),
        srcParaId: sPid, tgtParaId: tPid,
        srcSpans: _spanOf(src.paras[sPid].text, sText.slice(d.start, d.end)),
        tgtSpans: tDates.length ? _spanOf(tgt.paras[tPid].text, tText.slice(tDates[0].start, tDates[0].end)) : null,
        excerpt: _excerpt(tText, 140), srcText: sText.slice(d.start, d.end), tgtText: tDates.length ? tText.slice(tDates[0].start, tDates[0].end) : '', location: 'Title page' });
    }
  }

  // 3. Original language.
  const sOrig = _originalLangs(sText), tOrig = _originalLangs(tText);
  if (sOrig.length && tOrig.length && sOrig.join(',') !== tOrig.join(',')) {
    add({ check: 'masthead', severity: 'error',
      title: '"Original:" differs: ' + sOrig.join('/') + ' vs ' + tOrig.join('/'),
      message: 'The title page of the original gives the original language as ' + sOrig.join(', ') + ' and the translation as ' + tOrig.join(', ') + '.',
      srcParaId: where(src, sIds, x => _ORIGINAL_RE.test(x)), tgtParaId: where(tgt, tIds, x => _ORIGINAL_RE.test(x)),
      srcSpans: null, tgtSpans: null, excerpt: _excerpt(tText, 140), srcText: (sText.match(_ORIGINAL_RE) || [''])[0], tgtText: (tText.match(_ORIGINAL_RE) || [''])[0], location: 'Title page' });
  } else if (sOrig.length && !tOrig.length) {
    add({ check: 'masthead', severity: 'warn',
      title: '"Original:" missing on the title page',
      message: 'The title page of the original says which language is the original (' + sOrig.join(', ') + '); no "Original:" line was found on the title page of the translation.',
      srcParaId: where(src, sIds, x => _ORIGINAL_RE.test(x)), tgtParaId: tFirst, srcSpans: null, tgtSpans: null,
      excerpt: _excerpt(sText, 140), srcText: (sText.match(_ORIGINAL_RE) || [''])[0], tgtText: '', location: 'Title page' });
  }

  // 4. Distribution.
  const sD = _distribution(sText), tD = _distribution(tText);
  if (sD && tD && sD !== tD) {
    add({ check: 'masthead', severity: 'error',
      title: 'Distribution differs: ' + sD + ' vs ' + tD,
      message: 'The title page of the original is "Distr.: ' + sD + '" and the translation "' + tD + '".',
      srcParaId: where(src, sIds, x => /distr/i.test(x)), tgtParaId: where(tgt, tIds, x => /distr/i.test(x)),
      srcSpans: null, tgtSpans: null, excerpt: _excerpt(tText, 140), srcText: sD, tgtText: tD, location: 'Title page' });
  }

  // 5. The organ named in the masthead.
  if (mainSym) {
    const org = _ORGANS.find(([re]) => re.test(mainSym));
    if (org && tText.indexOf(org[1]) === -1 && tText.replace(/\s+/g, ' ').indexOf(org[1]) === -1) {
      add({ check: 'masthead', severity: 'warn',
        title: 'Organ not named on the title page: "' + org[1] + '"',
        message: 'The document ' + mainSym + ' belongs to the ' + org[1] + ', and the title page of the translation does not name it ("' + org[1] + '").',
        srcParaId: sFirst, tgtParaId: tFirst, srcSpans: null, tgtSpans: null,
        excerpt: _excerpt(tText, 140), srcText: mainSym, tgtText: '', location: 'Title page' });
    }
  }

  // 6. The asterisks of the title page (footnotes of the masthead: "Item 69 (a) of the provisional agenda*").
  const allS = sTP.headerIds.concat(sTP.bodyIds).map(id => src.paras[id].text || '').join('\n');
  const allT = tTP.headerIds.concat(tTP.bodyIds).map(id => tgt.paras[id].text || '').join('\n');
  // Final_Check: a note called by its own mark ("*", Word's custom mark) has it in the call, not in the text.
  const marks = (model, ids) => ids.map(id => (model.paras[id].runs || []).filter(r => (r.fnRef || r.enRef) && r.customMark).map(r => r.customMark).join('')).join('');
  const starsS = (allS.match(/\*/g) || []).length + (marks(src, sTP.headerIds.concat(sTP.bodyIds)).match(/\*/g) || []).length;
  const starsT = (allT.match(/\*/g) || []).length + (marks(tgt, tTP.headerIds.concat(tTP.bodyIds)).match(/\*/g) || []).length;
  const stars = (x) => (x === allS ? starsS : starsT);
  if (starsS !== starsT) {
    add({ check: 'masthead', severity: 'warn',
      title: 'Title page asterisks: ' + stars(allS) + ' in the original, ' + stars(allT) + ' in the translation',
      message: 'The title page of the original carries ' + stars(allS) + ' asterisk(s) (masthead notes such as the agenda item or a reissue) and the translation ' + stars(allT) + '.',
      srcParaId: sFirst, tgtParaId: tFirst, srcSpans: null, tgtSpans: null,
      excerpt: '', srcText: String(stars(allS)), tgtText: String(stars(allT)), location: 'Title page' });
  }
}

function _spanOf(text, needle) {
  const at = String(text || '').indexOf(needle);
  return at === -1 || !needle ? null : [{ start: at, end: at + needle.length }];
}

// ------------------------------------------------------------------
// Roman numerals
// ------------------------------------------------------------------

const _ROMAN_VALID = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
const _ROMAN_TOKEN_RE = /(?<![\p{L}\p{N}\/.\-])([IVXLCDM]{1,8})(?![\p{L}\p{N}\/\-])/gu;
// Words after which a single-letter numeral is a reference ("annex I", "Article V").
const _REF_WORD_RE = /(?:annex|annexes|article|articles|chapter|chapters|chap\.|part|parts|section|sections|sect\.|title|volume|vol\.|phase|stage|tier|category|schedule|appendix|table|figure|protocol|book|item|resolution|annexe|chapitre|partie|titre|tableau|appendice|anexo|anexos|art\u00edculo|art\u00edculos|cap\u00edtulo|cap\u00edtulos|parte|partes|secci\u00f3n|t\u00edtulo|volumen|fase|cuadro|figura|ap\u00e9ndice|protocolo|libro|\u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\u0435|\u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\u044f|\u0433\u043b\u0430\u0432\u0430|\u0433\u043b\u0430\u0432\u044b|\u0441\u0442\u0430\u0442\u044c\u044f|\u0441\u0442\u0430\u0442\u044c\u0438|\u0440\u0430\u0437\u0434\u0435\u043b|\u0447\u0430\u0441\u0442\u044c|\u0442\u043e\u043c)[ \u00a0]+$/i;

/** The Roman numerals of a text: [{ text, value, start, end }]. Single letters only after a reference word. */
export function romanNumerals(text) {
  const t = String(text || '');
  const out = [];
  const re = new RegExp(_ROMAN_TOKEN_RE.source, 'gu');
  let m;
  while ((m = re.exec(t)) !== null) {
    const r = m[1];
    if (!_ROMAN_VALID.test(r)) continue;
    if (r.length === 1 || r === 'CD' || r === 'DC' || r === 'MD' || r === 'CC' || r === 'MM' || r === 'DI' || r === 'MI' || r === 'LI' || r === 'CI') {
      if (!_REF_WORD_RE.test(t.slice(Math.max(0, m.index - 20), m.index))) continue;
    }
    // A paragraph label is the numbering check's business.
    if (m.index < 3 && /^[ \t]*[IVXLCDM]+[.)\t]/.test(t)) continue;
    out.push({ text: r, value: _romanValue(r), start: m.index, end: m.index + r.length });
  }
  return out;
}
function _romanValue(s) {
  const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0, prev = 0;
  for (let i = s.length - 1; i >= 0; i--) { const v = map[s[i]]; if (v < prev) total -= v; else { total += v; prev = v; } }
  return total;
}

function _checkRomans(src, tgt, alignment, add) {
  for (const sp of src.paras) {
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined) continue;
    const sR = romanNumerals(sp.text);
    if (!sR.length) continue;
    const tp = tgt.paras[tId];
    if (!tp) continue;
    const near = [tgt.paras[tId - 1], tp, tgt.paras[tId + 1]].filter(Boolean).map(p => p.text || '').join('\n');
    const tR = romanNumerals(near).map(r => r.text);
    // Also accept the numeral written as is anywhere nearby (a single letter after a reference word the
    // Spanish does not use) and, for a value, written in figures.
    const bag = tR.slice();
    for (const r of sR) {
      const i = bag.indexOf(r.text);
      if (i !== -1) { bag.splice(i, 1); continue; }
      if (new RegExp('(?<![\\p{L}])' + r.text + '(?![\\p{L}])', 'u').test(near)) continue;
      if (/\b(?:War|Guerra)\b/i.test(sp.text.slice(Math.max(0, r.start - 6), r.start))) continue;
      // Letters BEFORE a name ("MV Victory", "MT Aristo": motor vessel, motor tanker), not after a reference
      // word ("Annex IV", "Part II Report"): an abbreviation, not a numeral.
      if (r.text.length >= 2 && /^[ \u00a0]+\p{Lu}[\p{L}\d]/u.test(sp.text.slice(r.end)) &&
          !/\p{Lu}[\p{L}.]*[ \u00a0]+$/u.test(sp.text.slice(Math.max(0, r.start - 30), r.start))) continue;
      add({ check: 'romans', severity: 'warn',
        title: 'Roman numeral missing: "' + r.text + '"',
        message: 'The original writes the Roman numeral "' + r.text + '" (' + r.value + ') and the aligned paragraph of the translation does not have it. Check the reference (article, annex, chapter, part...).',
        srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: r.start, end: r.end }], tgtSpans: null,
        excerpt: _excerpt(sp.text, 140), srcText: r.text, tgtText: '' });
    }
  }
}

// ------------------------------------------------------------------
// Ordinal indicators
// ------------------------------------------------------------------

// A degree sign, a ring or a raised letter that LOOKS like the Spanish ordinal indicator.
const _FAKE_ORD_RE = /(\d)(\.?)([\u00b0\u02da\u1d52\u1d43\u2070])(?![CFK\d'\u2032\u2033"])/g;

function _checkOrdinalSigns(src, tgt, alignment, add) {
  for (const tp of tgt.paras) {
    const text = tp.text || '';
    if (!/\d/.test(text)) continue;
    const sId = alignment.tgtToSrc.get(tp.id);
    const sp = (sId !== null && sId !== undefined) ? src.paras[sId] : null;
    const srcHasDegree = sp && /\u00b0/.test(sp.text || '');
    const re = new RegExp(_FAKE_ORD_RE.source, 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const ch = m[3];
      // A real degree: the original has degrees here, or a coordinate / temperature follows.
      if (ch === '\u00b0' && srcHasDegree) continue;
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 16).toLowerCase();
      if (/^\s*(?:de\s+)?(?:latitud|longitud|norte|sur|este|oeste|[nsewo]\b|cent\u00edgrados|celsius|fahrenheit)/.test(after)) continue;
      const start = m.index + 1, end = m.index + m[0].length;
      add({ check: 'ordsigns', severity: 'error',
        title: 'Ordinal indicator: "' + text.slice(m.index, end) + '"',
        message: 'This figure is followed by "' + ch + '" (U+' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '), which looks like the Spanish ordinal indicator but is not: write "\u00ba" (masculine) or "\u00aa" (feminine).',
        srcParaId: sp ? sp.id : null, tgtParaId: tp.id, srcSpans: null, tgtSpans: [{ start, end }],
        excerpt: _excerpt(text, 140), srcText: '', tgtText: text.slice(m.index, end) });
    }
  }
  // Final_Check: TWO WAYS of writing ordinals in one translation. UN Spanish files write "28\u00ba" with the
  // indicator AND with a raised letter ("28" + superscript "o"): both print alike and both are accepted
  // (published documents use the raised letter), so neither is reported alone. A translation that MIXES them
  // is reported where it departs from the way it uses most.
  const sign = [], raised = [];
  for (const tp of tgt.paras) {
    const text = tp.text || '';
    if (!/\d/.test(text)) continue;
    const re = /\d\.?[\u00ba\u00aa]/g;
    let m;
    while ((m = re.exec(text)) !== null) sign.push({ tp, start: m.index, end: m.index + m[0].length });
    let pos = 0, prev = '';
    for (const r of (tp.runs || [])) {
      const t = r.t || '';
      if (r.sup && /^(?:o|a|os|as)$/.test(t) && /\d\.?$/.test(prev)) raised.push({ tp, start: pos, end: pos + t.length, shown: prev.slice(-3).trim() + t });
      prev = t ? t : prev;
      pos += t.length;
    }
  }
  if (!sign.length || !raised.length) return;
  const odd = raised.length <= sign.length ? raised : sign;
  const usual = odd === raised ? 'the indicator \u00ba / \u00aa (' + sign.length + ' times)' : 'a raised letter (' + raised.length + ' times)';
  for (const o of odd) {
    const text = o.tp.text || '';
    const shown = o.shown || text.slice(Math.max(0, o.start - 2), o.end).trim();
    const sId = alignment.tgtToSrc.get(o.tp.id);
    add({ check: 'ordsigns', severity: 'warn',
      title: 'Ordinal written another way: "' + shown + '"',
      message: 'The translation writes its ordinals with ' + usual + ', but here ' + (odd === raised ? 'with a raised letter (superscript formatting)' : 'with the indicator \u00ba / \u00aa') + '. Either is accepted; one document should keep to one.',
      srcParaId: (sId !== null && sId !== undefined) ? sId : null, tgtParaId: o.tp.id, srcSpans: null,
      tgtSpans: [{ start: o.start, end: o.end }], excerpt: _excerpt(text, 140), srcText: '', tgtText: shown });
  }
}

// ------------------------------------------------------------------
// Reference lists
// ------------------------------------------------------------------

/**
 * A loaded list: { id, name, enabled, entries: [ { terms: { en:[..], fr:[..], ..., src:[..] }, es:[..], wrong:[..] } ] }.
 * `src` holds the terms of a list whose original column has no language: they are used for every original.
 */
function _termRe(term, lang) {
  const escOf = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const esc = escOf(term).replace(/\s+/g, '[\\s\\u00a0]+');
  // "\u4e2d\u56fd" (China) inside "\u53d1\u5c55\u4e2d\u56fd\u5bb6" (developing countries) and "\u5357\u975e" (South Africa) inside
  // "\u6492\u54c8\u62c9\u4ee5\u5357\u975e\u6d32" (sub-Saharan Africa) are not countries.
  if (lang === 'zh') {
    // "\u7231\u5c14\u5170" (Ireland) inside "\u5317\u7231\u5c14\u5170" (Northern Ireland) is not Ireland either.
    const not = { '\u4e2d\u56fd': ['\u5c55', '\u5bb6'], '\u5357\u975e': ['\u4ee5', '\u6d32'], '\u7231\u5c14\u5170': ['\u5317', ''] }[term];
    return new RegExp(not ? '(?<!' + not[0] + ')' + esc + (not[1] ? '(?!' + not[1] + ')' : '') : esc, 'g');
  }
  // Russian declines its nouns ("\u0420\u043e\u0441\u0441\u0438\u0439\u0441\u043a\u043e\u0439 \u0424\u0435\u0434\u0435\u0440\u0430\u0446\u0438\u0438"): each word of four letters or more is
  // matched by its stem and up to three letters of ending.
  if (lang === 'ru') {
    const words = term.trim().split(/\s+/).map(w => {
      const m = /^(.*?\p{L}{3,}?)([\u0430\u0435\u0438\u043e\u0443\u044b\u044d\u044e\u044f\u0439\u044c]{0,2})(\)?)$/u.exec(w);
      if (!m || w.length < 6) return escOf(w);   // "\u041f\u0435\u0440\u0443", "\u0422\u043e\u0433\u043e": short names do not decline
      return escOf(m[1]) + '\\p{L}{0,3}' + escOf(m[3]);
    });
    return new RegExp('(?<![\\p{L}\\p{N}])' + words.join('[\\s\\u00a0]+') + '(?![\\p{L}\\p{N}])', 'gu');   // capitals as written
  }
  // Arabic writes "and", "with", "as" joined to the next word ("\u0648\u0641\u0631\u0646\u0633\u0627"): one or two of those letters may come first.
  // "\u0627\u0644\u0645\u063a\u0631\u0628 \u0627\u0644\u0625\u0633\u0644\u0627\u0645\u064a" / "\u0627\u0644\u0645\u063a\u0631\u0628 \u0627\u0644\u0639\u0631\u0628\u064a" is the (Islamic / Arab) Maghreb, not Morocco.
  const notAfter = term === '\u0627\u0644\u0645\u063a\u0631\u0628' ? '(?![\\s\\u00a0]+(?:\u0627\u0644\u0625\u0633\u0644\u0627\u0645\u064a|\u0627\u0644\u0639\u0631\u0628\u064a))' : '';
  if (lang === 'ar') return new RegExp('(?<![\\p{L}\\p{N}])(?:[\\u0648\\u0641\\u0628\\u0643]{1,2})?' + esc + '(?![\\p{L}\\p{N}])' + notAfter, 'gu');
  return new RegExp('(?<![\\p{L}\\p{N}])' + esc + '(?![\\p{L}\\p{N}])', 'giu');
}

function _checkRefLists(src, tgt, alignment, add, opts) {
  const lists = (opts.refLists || []).filter(l => l && l.enabled && Array.isArray(l.entries));
  if (!lists.length) return;
  const lang = opts.srcLang || 'en';
  // Every (term, entry) pair for the original's language, longest term first.
  const terms = [];
  const wrongs = [];
  for (const list of lists) {
    for (const e of list.entries) {
      const own = (e.terms && (e.terms[lang] || [])).concat((e.terms && e.terms.src) || []);
      for (const t of own) if (t && t.trim().length >= 2) terms.push({ t: t.trim(), e, list });
      for (const w of (e.wrong || [])) if (w && w.trim().length >= 2) wrongs.push({ w: w.trim(), e, list });
    }
  }
  terms.sort((a, b) => b.t.length - a.t.length);
  wrongs.sort((a, b) => b.w.length - a.w.length);
  const compiled = terms.map(x => ({ ...x, re: _termRe(x.t, lang) }));
  const esRes = new Map();
  const esReOf = (v) => { if (!esRes.has(v)) esRes.set(v, _termRe(v, 'es')); return esRes.get(v); };

  for (const sp of src.paras) {
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined) continue;
    const tp = tgt.paras[tId];
    if (!tp || !sp.text) continue;
    const taken = [];
    const reported = new Set();
    for (const x of compiled) {
      x.re.lastIndex = 0;
      let m;
      while ((m = x.re.exec(sp.text)) !== null) {
        const s = m.index, e = s + m[0].length;
        if (taken.some(r => s < r.end && e > r.start)) continue;
        taken.push({ start: s, end: e });
        const expected = (x.e.es || []).filter(Boolean);
        if (!expected.length) continue;
        // Chinese writes a country's name before the noun it qualifies, with no change of form: "\u5229\u6bd4\u4e9a\u6295\u8d44\u5c40"
        // (Libyan Investment Authority), "\u5362\u68ee\u5821\u6c47\u4e30\u94f6\u884c" (HSBC Bank Luxembourg), "\u8428\u5c14\u74e6\u591a\u4e09\u89d2\u5730\u5e26"
        // (the Salvador triangle). The Spanish form is expected only where the name stands as a noun: before a
        // sign, a conjunction or "in / of / territory".
        if (lang === 'zh' && /[\u4e00-\u9fff]/.test(sp.text.charAt(e)) && !/[\u548c\u4e0e\u53ca\u6216\u5883\u7b49\u662f\u5728\u4e5f\u7684]/.test(sp.text.charAt(e))) continue;
        const ok = expected.some(v => { const r = esReOf(v); r.lastIndex = 0; return r.test(tp.text || ''); });
        if (ok) continue;
        // The term left as it is in the translation: part of a name kept in the original ("General Electric
        // Company of Libya").
        { const r = _termRe(m[0], lang === 'zh' ? 'zh' : 'en'); if (r.test(tp.text || '')) continue; }
        // A one-word form written as an adjective ("Libia" -> "libio", "Luxemburgo" -> "luxemburgu\u00e9s").
        const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const tFold = fold(tp.text);
        const escR = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // A form with its article left out after "de" ("el tri\u00e1ngulo del Salvador" for "El Salvador").
        if (expected.some(v => /^(?:el|la|los|las)\s+\S/i.test(v.trim()) &&
            new RegExp('(?<![\\p{L}])' + escR(fold(v.trim()).replace(/^\S+\s+/, '')) + '(?![\\p{L}])', 'u').test(tFold))) continue;
        // The English name or adjective of a name kept in English ("Libyan Africa Investment Portfolio").
        if (((x.e.terms && x.e.terms.en) || []).some(v => !/\s/.test(v.trim()) && v.trim().length >= 5 &&
            new RegExp('(?<![\\p{L}])' + escR(fold(v.trim()).slice(0, v.trim().length - 1)), 'u').test(tFold))) continue;
        if (expected.some(v => !/\s/.test(v.trim()) && v.trim().length >= 4 &&
            new RegExp('(?<![\\p{L}])' + fold(v.trim()).slice(0, Math.max(4, v.trim().length - 3)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(tFold))) continue;
        // In another row of the same table: a list of countries sorted alphabetically in each language.
        if (tp.loc && tp.loc.table !== null && tp.loc.table !== undefined && tgt.tables[tp.loc.table]) {
          const all = [];
          for (const r of tgt.tables[tp.loc.table].rows) for (const c of r) for (const id of c.paraIds) all.push(tgt.paras[id].text || '');
          const whole = all.join('\n');
          if (expected.some(v => { const r = esReOf(v); r.lastIndex = 0; return r.test(whole); })) continue;
        }
        // A form the list marks as wrong is reported by itself below, once.
        if ((x.e.wrong || []).some(w => { const r = esReOf(w); r.lastIndex = 0; return r.test(tp.text || ''); })) continue;
        const key = expected[0] + '@' + tp.id;
        if (reported.has(key)) continue;
        reported.add(key);
        add({ check: 'reflists', severity: 'warn',
          title: 'Expected "' + expected[0] + '" for "' + m[0] + '"',
          message: 'The list "' + x.list.name + '" gives "' + expected.join('" / "') + '" as the Spanish form of "' + m[0] + '", and the aligned paragraph of the translation does not use it.',
          srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: s, end: e }], tgtSpans: null,
          excerpt: _excerpt(tp.text, 140), srcText: m[0], tgtText: '', expected: expected[0] });
      }
    }
  }
  // Forms the lists mark as wrong, wherever they are in the translation.
  if (wrongs.length) {
    for (const tp of tgt.paras) {
      const text = tp.text || '';
      if (!text) continue;
      const taken = [];
      for (const x of wrongs) {
        const re = _termRe(x.w, 'es');
        let m;
        while ((m = re.exec(text)) !== null) {
          const s = m.index, e = s + m[0].length;
          if (taken.some(r => s < r.end && e > r.start)) continue;
          // The wrong form inside the right one ("Corea" in "Republica de Corea") is not a hit.
          const right = (x.e.es || []).some(v => { const r = _termRe(v, 'es'); let k; while ((k = r.exec(text)) !== null) { if (k.index <= s && k.index + k[0].length >= e) return true; } return false; });
          if (right) continue;
          taken.push({ start: s, end: e });
          const sId = alignment.tgtToSrc.get(tp.id);
          add({ check: 'reflists', severity: 'error',
            title: 'Non-standard form: "' + m[0] + '"' + ((x.e.es || [])[0] ? ' -> "' + x.e.es[0] + '"' : ''),
            message: 'The list "' + x.list.name + '" marks "' + x.w + '" as a form not to use' + ((x.e.es || [])[0] ? '; the standard form is "' + x.e.es[0] + '".' : '.'),
            srcParaId: sId ?? null, tgtParaId: tp.id, srcSpans: null, tgtSpans: [{ start: s, end: e }],
            excerpt: _excerpt(text, 140), srcText: '', tgtText: m[0], expected: (x.e.es || [])[0] || '' });
        }
      }
    }
  }
}

// ------------------------------------------------------------------
// Numbering sequence inside each document
// ------------------------------------------------------------------

/** The label of a body paragraph for the sequence check: { kind, value, text } or null. */
function _seqLabel(p) {
  const pre = (p.listPrefix || '').trim();
  const t = p.text || '';
  let raw = pre;
  if (!raw) {
    const m = t.match(/^\s*(\(?\d{1,4}[.)]|\d{1,4}(?=\t)|\(?[IVXLCDM]{1,7}[.)]|\(?[A-Za-z][.)])(?=\s|$)/);
    if (m) raw = m[1];
  }
  if (raw) {
    const core = raw.replace(/[().\s]/g, '');
    if (/^\d+$/.test(core)) return { kind: 'arabic', value: parseInt(core, 10), text: raw };
    if (/^[IVXLCDM]+$/.test(core) && raw.indexOf('(') === -1 && raw.indexOf(')') === -1) return { kind: 'roman', value: _romanValue(core), text: raw };
    if (/^[A-Z]$/.test(core) && raw.indexOf('(') === -1 && raw.indexOf(')') === -1) return { kind: 'section', value: core.charCodeAt(0) - 64, text: raw };
    if (/^[a-z]$/.test(core)) return { kind: 'sub', value: core.charCodeAt(0) - 96, text: raw };
    if (/^[ivx]+$/.test(core)) return { kind: 'subsub', value: _romanValue(core.toUpperCase()), text: raw };
    return null;
  }
  const fl = foreignLabel(t);
  if (!fl) return null;
  if (fl.kind === 'letter') return { kind: (/^\s*\(/.test(t) || /\)/.test(t.slice(0, 5))) ? 'sub' : 'section', value: fl.value, text: fl.raw };
  return { kind: fl.kind, value: fl.value, text: fl.raw };
}

const _SEQ_NAME = { roman: 'Section', section: 'Subsection', arabic: 'Paragraph', arabicH: 'Numbered heading', sub: 'Subparagraph', subsub: 'Sub-subparagraph' };

function _checkSequenceOf(model, side, alignment, add, mirror) {
  const last = {};
  const reset = (...kinds) => { for (const k of kinds) delete last[k]; };
  for (const b of (model.blocks || [])) {
    if (b.type !== 'p') continue;
    const p = model.paras[b.paraId];
    if (!p || !(p.text || '').trim()) continue;
    const l = _seqLabel(p);
    if (!l) continue;
    // Final_Check: a single C, D, I, L, M, V or X is a Roman numeral or a section letter: it is the one
    // that continues ("C." after "B.", "V" after "IV"); alone, "I" is Roman and the others letters.
    if (l.kind === 'roman' && /^[CDILMVX]$/.test(l.text.replace(/[().\s]/g, ''))) {
      const ch = l.text.replace(/[().\s]/g, '');
      const sec = last.section && last.section.length ? last.section[last.section.length - 1].value : null;
      const rom = last.roman && last.roman.length ? last.roman[last.roman.length - 1].value : null;
      const asLetter = ch.charCodeAt(0) - 64;
      if (sec !== null && sec + 1 === asLetter) { l.kind = 'section'; l.value = asLetter; }
      else if (rom !== null && rom + 1 === l.value) { /* Roman */ }
      else if (ch !== 'I') { l.kind = 'section'; l.value = asLetter; }
    }
    // Final_Check: numbered SUB-HEADINGS ("\t1.\tRegional dynamics", a label typed after a tab, or a Word
    // heading) are numbered apart from the paragraphs ("28.") and start again under each section.
    if (l.kind === 'arabic' && (p.isHeading || (!(p.listPrefix || '').trim() && /^[ \t\u00a0]+\d/.test(p.text || '')))) l.kind = 'arabicH';
    // A bare "1." after a "c)" etc. is a new list: subparagraph letters run under a paragraph.
    if (l.kind === 'roman') reset('section', 'arabicH', 'sub', 'subsub');
    else if (l.kind === 'section') reset('arabicH', 'sub', 'subsub');
    else if (l.kind === 'arabic' || l.kind === 'arabicH') reset('sub', 'subsub');
    else if (l.kind === 'sub') reset('subsub');
    // Final_Check: each kind keeps a STACK of runs. A "1." opens a new run (an annex, or a list nested in
    // the numbered paragraphs: "7. ... objectives: 1. ... 5." then "8."); a label that continues an EARLIER
    // run goes back to it, so "8." after the nested "5." continues "7.".
    const stack = last[l.kind] || (last[l.kind] = []);
    const cur = { value: l.value, text: l.text, id: p.id };
    const prev = stack.length ? stack[stack.length - 1] : null;
    if (!prev) { stack.push(cur); continue; }
    if (l.value === prev.value + 1) { stack[stack.length - 1] = cur; continue; }
    // A restart ("1." of an annex, "a)" of a new list) is not an error.
    if (l.value === 1) { stack.push(cur); if (stack.length > 4) stack.shift(); continue; }
    let back = -1;
    for (let k = stack.length - 2; k >= 0; k--) if (stack[k].value + 1 === l.value) { back = k; break; }
    if (back !== -1) { stack.length = back + 1; stack[back] = cur; continue; }
    stack[stack.length - 1] = cur;
    let what;
    if (l.value === prev.value) what = 'is repeated';
    else if (l.value > prev.value + 1) what = 'jumps from ' + prev.text.trim() + ' to ' + l.text.trim();
    else what = 'goes back from ' + prev.text.trim() + ' to ' + l.text.trim();
    const isSrc = side === 'src';
    const other = isSrc ? alignment.srcToTgt.get(p.id) : alignment.tgtToSrc.get(p.id);
    // Final_Check: the translation REPRODUCES a jump of the original (same labels, aligned paragraph): the
    // original's warning says so, and the translation is not reported on its own.
    const key = l.kind + ':' + prev.value + '>' + l.value;
    if (isSrc) mirror.set(p.id, key);
    else if (other !== null && other !== undefined && mirror.get(other) === key) continue;
    add({ check: 'sequence', severity: isSrc ? 'warn' : 'error',
      title: (isSrc ? 'Original: ' : 'Translation: ') + _SEQ_NAME[l.kind].toLowerCase() + ' numbering ' + (l.value === prev.value ? '"' + l.text.trim() + '" ' : '') + what,
      message: 'In the ' + (isSrc ? 'ORIGINAL' : 'translation') + ', the ' + _SEQ_NAME[l.kind].toLowerCase() + ' numbering ' +
        (l.value === prev.value ? '"' + l.text.trim() + '" ' : '') + what + ' (previous label "' + prev.text.trim() + '"). ' +
        (isSrc ? 'The original itself is inconsistent here: check whether the translation reproduces the error or corrects it.' : 'A skipped, repeated or misordered label usually means an item was lost, doubled or renumbered by hand.'),
      srcParaId: isSrc ? p.id : (other ?? null), tgtParaId: isSrc ? (other ?? null) : p.id,
      srcSpans: null, tgtSpans: null, excerpt: _excerpt(p.text, 140),
      srcText: isSrc ? l.text.trim() : '', tgtText: isSrc ? '' : l.text.trim() });
  }
}

function _checkSequences(src, tgt, alignment, add) {
  const mirror = new Map();
  _checkSequenceOf(src, 'src', alignment, add, mirror);
  _checkSequenceOf(tgt, 'tgt', alignment, add, mirror);
}

// ------------------------------------------------------------------
// The checks of this file, in order
// ------------------------------------------------------------------

// ------------------------------------------------------------------
// Names on a sanctions list
// ------------------------------------------------------------------

// The reference number of a sanctions list entry: two letters for the regime, "i" for an individual or "e" for an
// entity, a point and three digits ("LYi.026", "QDe.159", "KPi.033").
const _SANCTION_RE = /\b([A-Z]{2}[ie])\.(\d{3})\b/g;
const _NAME_TOKEN = /^(?:\p{Lu}[\p{L}\p{M}'\u2019.\-]*|(?:al|el|ad|as|ash|at|az|ul|bin|ibn|bint|ben|abu|wa|ould|von|van|de|da|du|der|y)(?:-[\p{L}'\u2019\-]+)?)$/u;

/** The name written right before a sanctions reference: "Abd Al-Rahman Salim Ibrahim Al-Milad (LYi.026)". */
export function nameBeforeRef(text, at) {
  let end = at;
  const open = text.lastIndexOf('(', at);
  if (open !== -1 && at - open < 30 && !/\)/.test(text.slice(open, at))) end = open;   // "(JNIM, QDe.159)"
  const before = text.slice(Math.max(0, end - 160), end).replace(/[\s,;:\u00a0]+$/, '');
  const toks = before.split(/[\s\u00a0]+/);
  const out = [];
  for (let i = toks.length - 1; i >= 0 && out.length < 9; i--) {
    const t = toks[i].replace(/^[\u201c\u201d"\u00ab\u00bb]+|[\u201c\u201d"\u00ab\u00bb]+$/g, '');
    if (!t || !_NAME_TOKEN.test(t)) break;
    out.unshift(t);
  }
  // A name starts with a capital, after a heading label ("B.<tab>Abd Al-Rahman...").
  while (out.length && (!/^\p{Lu}/u.test(out[0]) || /^(?:[A-Z]|[IVXLC]+|\d+)[.)]$/.test(out[0]))) out.shift();
  return out.length >= 2 ? out.join(' ') : '';
}

/**
 * A person or an entity of a sanctions list (named with its reference number): the reference must be in the
 * aligned paragraph of the translation, and, for an original in a Latin script, the name exactly as the original
 * writes it (the list's spelling is not translated).
 */
function _checkSanctions(src, tgt, alignment, add, opts) {
  const latin = ['en', 'fr'].indexOf(opts.srcLang || 'en') !== -1;
  const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019']/g, "'").toLowerCase();
  for (const sp of src.paras) {
    const text = sp.text || '';
    if (!/[A-Z]{2}[ie]\.\d{3}/.test(text)) continue;
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined) continue;
    const tp = tgt.paras[tId];
    if (!tp) continue;
    const tText = tp.text || '';
    _SANCTION_RE.lastIndex = 0;
    let m;
    const seen = new Set();
    while ((m = _SANCTION_RE.exec(text)) !== null) {
      const ref = m[0];
      if (seen.has(ref)) continue;
      seen.add(ref);
      // The spelling is compared for persons ("i"); the names of entities ("e") are translated.
      const name = latin ? nameBeforeRef(text, m.index) : '';
      const person = m[1].slice(-1) === 'i';
      const ti = tText.indexOf(ref);
      if (ti === -1) {
        add({ check: 'sanctions', severity: 'error',
          title: 'Sanctions reference missing: "' + ref + '"' + (name ? ' (' + name + ')' : ''),
          message: 'The original names ' + (name || 'a person or entity') + ' with the sanctions list reference ' + ref + ', which the aligned paragraph of the translation does not have.',
          srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: m.index, end: m.index + ref.length }], tgtSpans: null,
          excerpt: _excerpt(text, 140), srcText: ref, tgtText: '' });
        continue;
      }
      if (!person || !name || tText.indexOf(name) !== -1) continue;
      const tName = nameBeforeRef(tText, ti);
      const same = fold(tText).indexOf(fold(name)) !== -1;
      add({ check: 'sanctions', severity: 'warn',
        title: 'Sanctions-listed name written differently: "' + name + '"',
        message: 'The original writes "' + name + '" before ' + ref + '; the translation ' + (tName ? 'writes "' + tName + '"' : 'does not have that name before it') +
          (same ? ' (only accents, capitals or apostrophes differ)' : '') + '. The names of the sanctions lists keep the spelling of the list.',
        srcParaId: sp.id, tgtParaId: tId, srcSpans: [{ start: Math.max(0, text.lastIndexOf(name, m.index)), end: m.index + ref.length }],
        tgtSpans: [{ start: ti, end: ti + ref.length }], excerpt: _excerpt(tText, 140), srcText: name, tgtText: tName });
    }
  }
}

export const UN_CHECK_STAGES = ['Document symbols', 'Links to UN documents', 'Title page', 'Roman numerals', 'Ordinal indicators', 'Numbering sequence', 'Reference lists', 'Sanctions list names'];

/**
 * Runs the checks of this file that opts switches on. Yields { label } before each, like
 * checks.js runChecksStaged; returns the issues.
 */
export function* runUnChecksStaged(src, tgt, alignment, opts) {
  const issues = [];
  const add = (i) => { issues.push(i); };
  const stage = (label) => ({ label });
  yield stage(UN_CHECK_STAGES[0]);
  if (opts.docsymbols) _checkDocSymbols(src, tgt, alignment, add);
  yield stage(UN_CHECK_STAGES[1]);
  if (opts.symlinks) _checkSymLinks(src, tgt, alignment, add, opts);
  yield stage(UN_CHECK_STAGES[2]);
  if (opts.masthead) _checkMasthead(src, tgt, alignment, add, opts);
  yield stage(UN_CHECK_STAGES[3]);
  if (opts.romans) _checkRomans(src, tgt, alignment, add);
  yield stage(UN_CHECK_STAGES[4]);
  if (opts.ordsigns) _checkOrdinalSigns(src, tgt, alignment, add);
  yield stage(UN_CHECK_STAGES[5]);
  if (opts.sequence) _checkSequences(src, tgt, alignment, add);
  yield stage(UN_CHECK_STAGES[6]);
  if (opts.reflists) _checkRefLists(src, tgt, alignment, add, opts);
  yield stage(UN_CHECK_STAGES[7]);
  if (opts.sanctions) _checkSanctions(src, tgt, alignment, add, opts);
  return issues;
}

export function runUnChecks(src, tgt, alignment, opts) {
  const it = runUnChecksStaged(src, tgt, alignment, opts);
  let r;
  while (!(r = it.next()).done) { /* stages */ }
  return r.value;
}

// ------------------------------------------------------------------
// Layout differences: the same text in a table on one side and in plain paragraphs on the other
// ------------------------------------------------------------------

/**
 * Pairs the paragraphs the alignment left alone on BOTH sides when one of them is in a table (or a text
 * box) and the other is not: the title page laid out in a table in the translation and in plain paragraphs
 * in the original is layout, not an omission. The pairs found are written into the alignment (srcToTgt /
 * tgtToSrc), so the paragraph checks stop reporting them and the other checks compare them. Returns how
 * many pairs were added.
 */
export function reconcileContainers(src, tgt, alignment) {
  const order = (model) => {
    const out = [];
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') out.push(model.paras[b.paraId]);
      else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) for (const id of c.paraIds) out.push(model.paras[id]);
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) out.push(model.paras[id]);
    }
    return out.filter(Boolean);
  };
  const boxed = (p) => (p.loc.table !== null && p.loc.table !== undefined) || (p.loc.tb !== undefined && p.loc.tb !== null);
  const lone = (model, map) => order(model).filter(p => p.loc.area === 'body' && (p.text || '').trim() && map.get(p.id) === null);
  const sL = lone(src, alignment.srcToTgt), tL = lone(tgt, alignment.tgtToSrc);
  if (!sL.length || !tL.length) return 0;
  if (!sL.some(boxed) && !tL.some(boxed)) return 0;
  let n = 0;
  for (const mv of alignSequences(sL, tL)) {
    if (mv.srcIdx === null || mv.tgtIdx === null) continue;
    const sp = sL[mv.srcIdx], tp = tL[mv.tgtIdx];
    if (boxed(sp) === boxed(tp)) continue;          // same container: the alignment already said no
    alignment.srcToTgt.set(sp.id, tp.id);
    alignment.tgtToSrc.set(tp.id, sp.id);
    (alignment.layoutPairs = alignment.layoutPairs || []).push([sp.id, tp.id]);
    n++;
  }
  return n;
}

/**
 * A TABLE ON ONE SIDE ONLY that lays out, one ROW per paragraph, what the other side writes as plain paragraphs:
 * "Recommendation 6.<tab>To consider ..." in the original, a row "Recomendaci\u00f3n 6." | "Examinar ..." in the
 * translation (S/2024/914). The alignment paired the label cell with the paragraph and left the text cell alone
 * (an "omitted sentence" and a "paragraph with no counterpart" for every recommendation). Here the cells of a
 * row are read as ONE paragraph (joined by a tab) and aligned again with the paragraphs around: the label cell
 * keeps the one-to-one pair, every cell of the row points to the paragraph. Only tables with no counterpart and
 * at least two rows of several cells; only when it pairs more of the table than before. Returns the joins:
 * [{ side: 'src' | 'tgt' (where the table is), ids: [paragraph ids of the row's cells, in order], other }].
 */
export function joinTableRows(src, tgt, alignment) {
  const joins = [];
  const none = (v) => v === null || v === undefined;
  for (const tp of (alignment.tablePairs || [])) {
    const side = tp.srcTable && !tp.tgtTable ? 'src' : (!tp.srcTable && tp.tgtTable ? 'tgt' : null);
    if (!side) continue;
    const table = side === 'src' ? tp.srcTable : tp.tgtTable;
    const B = side === 'src' ? src : tgt, A = side === 'src' ? tgt : src;
    const bToA = side === 'src' ? alignment.srcToTgt : alignment.tgtToSrc;
    const aToB = side === 'src' ? alignment.tgtToSrc : alignment.srcToTgt;
    const filled = (id) => !!(B.paras[id] && (B.paras[id].text || '').trim());
    const items = [], tableIds = new Set();
    let wide = 0;
    for (const row of table.rows) {
      const firsts = [], rest = [];
      for (const c of row) {
        for (const id of c.paraIds) tableIds.add(id);
        const ids = c.paraIds.filter(filled);
        if (ids.length) { firsts.push(ids[0]); rest.push(...ids.slice(1)); }
      }
      if (!firsts.length) continue;
      if (firsts.length > 1) wide++;
      items.push({ id: firsts[0], ids: firsts, text: firsts.map(id => B.paras[id].text.trim()).join('\t'), isHeading: false, listLabel: null });
      for (const id of rest) items.push({ id, ids: [id], text: B.paras[id].text, isHeading: B.paras[id].isHeading, listLabel: B.paras[id].listLabel });
    }
    if (wide < 2) continue;
    const aList = A.paras.filter(p => p.loc.area === 'body' && none(p.loc.table) && none(p.loc.tb) && (p.text || '').trim());
    const aPos = new Map(aList.map((p, i) => [p.id, i]));
    // Where the table's cells were paired, around the middle one: a cell paired far away (a lone paragraph of
    // another section) does not stretch the stretch.
    const at = [];
    for (const id of tableIds) { const a = bToA.get(id); if (!none(a) && aPos.has(a)) at.push(aPos.get(a)); }
    if (!at.length) continue;
    at.sort((x, y) => x - y);
    const mid = at[at.length >> 1], reach = items.length + 10;
    let lo = Infinity, hi = -1;
    for (const x of at) if (Math.abs(x - mid) <= reach) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    const lone = (p) => none(aToB.get(p.id));
    // Outwards over paragraphs left alone, or paired ACROSS the table (before it on one side, after it on the other).
    const tMin = Math.min(...tableIds), tMax = Math.max(...tableIds);
    const across = (p, after) => !lone(p) && (after ? aToB.get(p.id) < tMin : aToB.get(p.id) > tMax);
    for (let k = 0; k < 10 && lo > 0 && (lone(aList[lo - 1]) || across(aList[lo - 1], false)); k++) lo--;
    for (let k = 0; k < 10 && hi < aList.length - 1 && (lone(aList[hi + 1]) || across(aList[hi + 1], true)); k++) hi++;
    // A table whose cells were paired far and wide (the alignment lost its way elsewhere): left as it is.
    if (hi - lo > 2 * items.length + 10) continue;
    // Every paragraph between the first and the last one paired into the table: one paired there with the
    // lead-in before the table, or with an empty paragraph, was the alignment losing its way.
    const span = aList.slice(lo, hi + 1);
    const spanIds = new Set(span.map(p => p.id));
    // The paragraphs just before and after the table on its side ("El Grupo formula las siguientes
    // recomendaciones:") go into the sequence too, when they are alone or paired within the range.
    const bList = B.paras.filter(p => p.loc.area === 'body' && none(p.loc.table) && none(p.loc.tb) && (p.text || '').trim());
    const near = (p) => none(bToA.get(p.id)) || spanIds.has(bToA.get(p.id));
    const pre = [], post = [];
    for (let k = bList.length - 1; k >= 0 && pre.length < 10; k--) {
      if (bList[k].id > tMin) continue;
      if (!near(bList[k])) break;
      pre.unshift(bList[k]);
    }
    for (let k = 0; k < bList.length && post.length < 10; k++) {
      if (bList[k].id < tMax) continue;
      if (!near(bList[k])) break;
      post.push(bList[k]);
    }
    const one = (p) => ({ id: p.id, ids: [p.id], text: p.text, isHeading: p.isHeading, listLabel: p.listLabel });
    items.unshift(...pre.map(one));
    items.push(...post.map(one));
    // A paragraph of the span paired with one of text outside the table and its neighbours keeps its pair, when
    // the pair is a good one.
    const seq = new Set(pre.concat(post).map(p => p.id));
    const scores = alignment.pairScores || new Map();
    const range = span.filter(p => {
      const b = aToB.get(p.id);
      if (none(b) || tableIds.has(b) || seq.has(b) || !(B.paras[b] && (B.paras[b].text || '').trim())) return true;
      if (aPos.get(p.id) < mid ? b > tMax : b < tMin) return true;
      const sc = scores.get(side === 'tgt' ? p.id : b);
      return typeof sc === 'number' && sc < 0.45;
    });
    const inRange = new Set(range.map(p => p.id));
    const moves = (side === 'src' ? alignSequences(items, range) : alignSequences(range, items))
      .filter(m => !none(m.srcIdx) && !none(m.tgtIdx))
      .map(m => side === 'src' ? { item: items[m.srcIdx], a: range[m.tgtIdx] } : { item: items[m.tgtIdx], a: range[m.srcIdx] });
    const covered = moves.reduce((n, m) => n + m.item.ids.filter(id => tableIds.has(id)).length, 0);
    let before = 0;
    for (const id of tableIds) if (inRange.has(bToA.get(id))) before++;
    if (covered <= before) continue;
    const old = new Map(range.map(p => [p.id, aToB.get(p.id)]));
    for (const p of range) {
      const b = aToB.get(p.id);
      if (!none(b) && bToA.get(b) === p.id) bToA.set(b, null);
      aToB.set(p.id, null);
    }
    for (const id of tableIds) if (inRange.has(bToA.get(id))) bToA.set(id, null);
    for (const m of moves) {
      aToB.set(m.a.id, m.item.id);
      for (const id of m.item.ids) {
        const was = bToA.get(id);
        if (!none(was) && !inRange.has(was) && aToB.get(was) === id) aToB.set(was, null);
        bToA.set(id, m.a.id);
      }
      if (m.item.ids.length > 1) joins.push({ side, ids: m.item.ids.slice(), other: m.a.id });
    }
    // A paragraph paired outside the table before and left alone now gets its pair back, if that one is free.
    for (const p of range) {
      const b = old.get(p.id);
      if (none(aToB.get(p.id)) && !none(b) && !tableIds.has(b) && none(bToA.get(b))) { aToB.set(p.id, b); bToA.set(b, p.id); }
    }
  }
  return joins;
}

/**
 * The model the checks read for one side: each joined row of joinTableRows is ONE paragraph, its cells' texts and
 * runs one after another with a tab between, in the place of its first cell. The model itself is not changed.
 */
export function joinedModel(model, joins, side) {
  const mine = (joins || []).filter(j => j.side === side);
  if (!mine.length) return model;
  const paras = model.paras.slice();
  for (const j of mine) {
    const parts = j.ids.map(id => model.paras[id]);
    const runs = [];
    parts.forEach((p, k) => {
      const rs = p.runs || [];
      if (k) runs.push(Object.assign({}, rs[0] || {}, { t: '\t', fnRef: null, enRef: null, cmRef: null, link: null, img: null, cmRanges: null }));
      runs.push(...rs);
    });
    paras[j.ids[0]] = Object.assign({}, parts[0], {
      text: parts.map(p => p.text || '').join('\t'), runs,
      fnRefs: [].concat(...parts.map(p => p.fnRefs || [])), enRefs: [].concat(...parts.map(p => p.enRefs || []))
    });
  }
  return Object.assign({}, model, { paras });
}

/**
 * Where a finding on a joined row is shown: the cell its first span falls in (spans moved to that cell's text), or
 * the longest cell when it marks the whole paragraph. Returns { paraId, spans }.
 */
export function placeOnCell(model, joins, side, paraId, spans) {
  const j = (joins || []).find(x => x.side === side && x.ids[0] === paraId);
  if (!j) return { paraId, spans };
  const texts = j.ids.map(id => (model.paras[id] && model.paras[id].text) || '');
  if (spans && spans.length) {
    let off = 0;
    for (let k = 0; k < texts.length; k++) {
      const end = off + texts[k].length;
      if (spans[0].start < end || k === texts.length - 1) {
        const mine = spans.filter(s => s.start >= off && s.start < end + 1)
          .map(s => Object.assign({}, s, { start: s.start - off, end: Math.min(s.end, end) - off }));
        return { paraId: j.ids[k], spans: mine };
      }
      off = end + 1;
    }
  }
  let best = 0;
  texts.forEach((t, k) => { if (t.trim().length > texts[best].trim().length) best = k; });
  return { paraId: j.ids[best], spans };
}

/** The tables of a model used only for layout: every paragraph with text paired to one OUTSIDE a table. */
/**
 * Pairs the paragraphs the alignment left alone on BOTH sides in the same gap: between two aligned
 * paragraphs, as many lone paragraphs in the original as in the translation (up to four), taken in order.
 * Short headings ("Connectivity" / "\u8fde\u901a" / "Conectividad") carry too little for the aligner to be sure
 * of, and their neighbours already say where they go. Body paragraphs only. Returns how many were paired.
 */
export function fillGaps(src, tgt, alignment) {
  const order = (model) => {
    const out = [];
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') out.push(model.paras[b.paraId]);
      else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) for (const id of c.paraIds) out.push(model.paras[id]);
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) out.push(model.paras[id]);
    }
    return out.filter(p => p && p.loc.area === 'body' && (p.text || '').trim());
  };
  const sOrd = order(src), tOrd = order(tgt);
  const tPos = new Map(tOrd.map((p, i) => [p.id, i]));
  const aligned = (id) => { const t = alignment.srcToTgt.get(id); return t !== null && t !== undefined && tPos.has(t); };
  let n = 0, i = 0;
  while (i < sOrd.length) {
    if (aligned(sOrd[i].id)) { i++; continue; }
    let j = i;
    while (j < sOrd.length && !aligned(sOrd[j].id)) j++;
    const lo = i > 0 ? tPos.get(alignment.srcToTgt.get(sOrd[i - 1].id)) : -1;
    const hi = j < sOrd.length ? tPos.get(alignment.srcToTgt.get(sOrd[j].id)) : tOrd.length;
    const run = sOrd.slice(i, j);
    if (lo !== undefined && hi !== undefined && hi > lo) {
      const cand = tOrd.slice(lo + 1, hi);
      const free = cand.filter(p => { const s0 = alignment.tgtToSrc.get(p.id); return s0 === null || s0 === undefined; });
      if (free.length === cand.length && free.length === run.length && run.length <= 4) {
        run.forEach((sp, k) => { alignment.srcToTgt.set(sp.id, free[k].id); alignment.tgtToSrc.set(free[k].id, sp.id); n++; });
      }
    }
    i = j;
  }
  return n;
}

/**
 * The PART OF THE TRANSLATION LEFT IN THE ORIGINAL'S LANGUAGE, at its end: Security Council panel reports
 * circulate their annexes "in the language of submission only" ("Los anexos se distribuyen ... en el idioma en
 * que fueron presentados"). Found as the longest END of the document where at least 80% of the aligned
 * paragraphs (3 words or more) are the same text on both sides, 15 of them at least. Returns null, or
 * { srcIds, tgtIds (Sets: body paragraphs from there on, tables and text boxes included, and the notes they
 * call), srcFirst, tgtFirst, count, noted (the translation says so in a note) }.
 */
export function untranslatedPart(src, tgt, alignment) {
  const order = (model) => {
    const out = [];
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') out.push(model.paras[b.paraId]);
      else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) for (const id of c.paraIds) out.push(model.paras[id]);
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) out.push(model.paras[id]);
    }
    return out.filter(p => p && p.loc.area === 'body');
  };
  // A typed label ("1.<tab>") on one side and Word's own numbering on the other is the same paragraph.
  const norm = (t) => String(t || '').replace(/^[\s\u00a0]*(?:\(?[0-9A-Za-z]{1,4}[.)]|[\u2022\u2013\u2014-])[ \t\u00a0]+/, '')
    .replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const words = (t) => (String(t || '').match(/[\p{L}\p{N}]+/gu) || []).length;
  const sOrd = order(src), tOrd = order(tgt);
  const sPos = new Map(sOrd.map((p, i) => [p.id, i])), tPos = new Map(tOrd.map((p, i) => [p.id, i]));
  const pairs = [];
  for (const sp of sOrd) {
    const tId = alignment.srcToTgt.get(sp.id);
    if (tId === null || tId === undefined || !tPos.has(tId) || words(sp.text) < 3) continue;
    const tp = tgt.paras[tId];
    pairs.push({ sp, tp, same: norm(sp.text) === norm(tp.text) });
  }
  if (pairs.length < 20) return null;
  // The END that is most clearly the same text: each identical pair counts +1, each translated one -4, and
  // the start is where that sum is highest (a translated document with a few identical lines -- symbols,
  // names -- never gets there).
  let sum = 0, bestSum = 0, best = -1;
  for (let k = pairs.length - 1; k >= 0; k--) {
    sum += pairs[k].same ? 1 : -4;
    if (sum > bestSum && pairs[k].same) { bestSum = sum; best = k; }
  }
  if (best < 0) return null;
  const len = pairs.length - best, same = pairs.slice(best).filter(x => x.same).length;
  if (len < 15 || same / len < 0.8 || best < pairs.length * 0.05) return null;   // too short, or the whole document
  // From just after the last paragraph that is translated (headings such as "Anexo 1" are translated).
  // Past every paragraph paired with the last translated one (the cells of a row read as one paragraph,
  // joinTableRows).
  const past = (ord, pos, map, own, other) => {
    let m = pos.get(own);
    for (const p of ord) if (map.get(p.id) === other) m = Math.max(m, pos.get(p.id));
    return m + 1;
  };
  const sFrom = best > 0 ? past(sOrd, sPos, alignment.srcToTgt, pairs[best - 1].sp.id, pairs[best - 1].tp.id) : sPos.get(pairs[best].sp.id);
  const tFrom = best > 0 ? past(tOrd, tPos, alignment.tgtToSrc, pairs[best - 1].tp.id, pairs[best - 1].sp.id) : tPos.get(pairs[best].tp.id);
  const srcIds = new Set(sOrd.slice(sFrom).map(p => p.id)), tgtIds = new Set(tOrd.slice(tFrom).map(p => p.id));
  const addNotes = (model, ids) => {
    const called = new Set();
    for (const id of ids) for (const r of (model.paras[id].runs || [])) { if (r.fnRef) called.add('f' + r.fnRef); if (r.enRef) called.add('e' + r.enRef); }
    for (const fn of (model.footnotes || [])) if (called.has('f' + fn.id)) for (const id of fn.paraIds) ids.add(id);
    for (const en of (model.endnotes || [])) if (called.has('e' + en.id)) for (const id of en.paraIds) ids.add(id);
  };
  addNotes(src, srcIds); addNotes(tgt, tgtIds);
  const noted = tgt.paras.some(p => /idioma en (?:el )?que (?:fueron|se|han sido) presentad|sin revisi\u00f3n editorial|idioma original/i.test(p.text || ''));
  // The finding points at the first paragraph with text.
  const firstFull = (ord, from) => { for (let i = from; i < ord.length; i++) if ((ord[i].text || '').trim()) return ord[i].id; return ord[from] ? ord[from].id : null; };
  return { srcIds, tgtIds, srcFirst: firstFull(sOrd, sFrom), tgtFirst: firstFull(tOrd, tFrom),
    count: len, noted };
}

export function layoutTables(model, other, map) {
  const out = [];
  for (const t of model.tables) {
    const ids = t.rows.flatMap(r => r.flatMap(c => c.paraIds)).filter(id => model.paras[id] && (model.paras[id].text || '').trim());
    if (!ids.length) continue;
    const allOut = ids.every(id => {
      const o = map.get(id);
      return o !== null && o !== undefined && other.paras[o] && (other.paras[o].loc.table === null || other.paras[o].loc.table === undefined);
    });
    if (allOut) out.push(t.idx);
  }
  return out;
}

/** True for a paragraph of a page header or footer that is not the title page's masthead. */
export function inRunningHeaderFooter(model, pid) {
  if (pid === null || pid === undefined || !model.paras[pid]) return false;
  const p = model.paras[pid];
  if (p.loc.area !== 'header' && p.loc.area !== 'footer') return false;
  const mast = titlePage(model).headerIds;
  return mast.indexOf(pid) === -1;
}

/**
 * The CONTENTS of a document (its table of contents and lists of annexes): a table whose rows end in a page
 * number, or a run of at least three paragraphs ending in a tab and a page number. Their page numbers differ
 * between the files by nature and their titles repeat the headings, which are checked where they stand, so
 * nothing is reported there. Returns { paraIds: Set, tables: [table index] }.
 */
export function contentsParts(model) {
  const paraIds = new Set(), tables = [];
  const PAGE = /^(?:page|p\u00e1gina|pages?|\u0441\u0442\u0440\.?|\u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0430|\u9875\u6b21|\u9801\u6b21|\u0627\u0644\u0635\u0641\u062d\u0629)$/i;
  const txt = (id) => ((model.paras[id] && model.paras[id].text) || '').trim();
  for (const t of model.tables) {
    const rows = t.rows.map(r => r.map(c => c.paraIds.map(txt).join(' ').trim())).filter(r => r.some(Boolean));
    if (!rows.length) continue;
    const head = rows.some(r => r.some(x => PAGE.test(x)));
    const paged = rows.filter(r => { const f = r.filter(Boolean); return f.length >= 2 && /^\d{1,4}$/.test(f[f.length - 1]); }).length;
    if ((head && paged >= 1) || (paged >= 3 && paged >= rows.length * 0.6) || (paged >= 1 && paged === rows.length && rows.length <= 2 && _afterContents(model, t))) {
      tables.push(t.idx);
      for (const r of t.rows) for (const c of r) for (const id of c.paraIds) paraIds.add(id);
    }
  }
  const body = model.paras.filter(p => p.loc.area === 'body' && (p.loc.table === null || p.loc.table === undefined));
  const ends = (p) => /\t[ .\u2026\u00b7]*\d{1,4}\s*$/.test(p.text || '');
  for (let i = 0; i < body.length;) {
    if (!ends(body[i])) { i++; continue; }
    let j = i;
    while (j < body.length && (ends(body[j]) || (!(body[j].text || '').trim()) || (j + 1 < body.length && ends(body[j + 1]) && (body[j].text || '').length < 160))) j++;
    const run = body.slice(i, j);
    if (run.filter(ends).length >= 3) for (const p of run) paraIds.add(p.id);
    i = j;
  }
  return { paraIds, tables };
}

// A one-row table right after a contents table (Word splits the contents in two: "Anexos* ... 55").
function _afterContents(model, t) {
  const prev = model.tables[t.idx - 1];
  if (!prev) return false;
  const PAGE = /^(?:page|p\u00e1gina|pages?)$/i;
  return prev.rows.some(r => r.some(c => c.paraIds.some(id => PAGE.test(((model.paras[id] && model.paras[id].text) || '').trim()))));
}

// ------------------------------------------------------------------
// Structural inventory
// ------------------------------------------------------------------

function _labelKind(p) {
  const pre = (p.listPrefix || '').trim();
  const t = p.text || '';
  const raw = pre || (t.match(/^\s*(\(?[0-9]{1,4}[.)]|\(?[IVXLCDM]{1,7}[.)]|\(?[A-Za-z][.)])(?=\s|$)/) || [])[1] || '';
  if (raw) {
    const core = raw.replace(/[().\s]/g, '');
    if (/^\d+$/.test(core)) return 'arabic';
    if (/^[IVXLCDM]+$/.test(core) && raw.indexOf('(') === -1) return 'roman';
    if (/^[A-Z]$/.test(core) && raw.indexOf('(') === -1 && raw.indexOf(')') === -1) return 'section';
    if (/^[a-z]$/.test(core)) return 'sub';
    return null;
  }
  const fl = foreignLabel(t);
  if (!fl) return null;
  if (fl.kind === 'arabic') return 'arabic';
  if (fl.kind === 'roman') return 'roman';
  if (fl.kind === 'letter') return /^\s*\(/.test(t) || /\)/.test(t.slice(0, 4)) ? 'sub' : 'section';
  return null;
}

/** Counts of a model's structural elements. */
export function structureCounts(model) {
  const body = model.paras.filter(p => p.loc.area === 'body' && p.loc.table === null && (p.loc.tb === undefined || p.loc.tb === null));
  const nonEmpty = body.filter(p => (p.text || '').trim());
  const c = {
    paragraphs: nonEmpty.length,
    headings: nonEmpty.filter(p => p.isHeading).length,
    numbered: 0, roman: 0, section: 0, sub: 0,
    tables: model.tables.length,
    tableRows: model.tables.reduce((n, t) => n + t.rows.length, 0),
    tableCells: model.tables.reduce((n, t) => n + t.rows.reduce((k, r) => k + r.length, 0), 0),
    footnotes: model.footnotes.length,
    endnotes: model.endnotes.length,
    noteCalls: (model.fnRefOrder || []).length,
    images: 0, charts: 0, equations: 0,
    textBoxes: (model.blocks || []).filter(b => b.type === 'textbox').length,
    figureCaptions: 0,
    links: 0,
    symbols: 0,
    words: (model.stats && model.stats.wordCount) || 0
  };
  for (const p of nonEmpty) {
    const k = _labelKind(p);
    if (k === 'arabic') c.numbered++;
    else if (k === 'roman') c.roman++;
    else if (k === 'section') c.section++;
    else if (k === 'sub') c.sub++;
    if (/^\s*(?:Figure|Figura|Graph|Gr\u00e1fico|Chart|Map|Mapa|Box|Recuadro|Encadr\u00e9|Graphique|Carte|\u0420\u0438\u0441\u0443\u043d\u043e\u043a|\u0414\u0438\u0430\u0433\u0440\u0430\u043c\u043c\u0430|\u0420\u0430\u043c\u043a\u0430|\u56fe|\u4e13\u680f|\u0627\u0644\u0634\u0643\u0644|\u0627\u0644\u0625\u0637\u0627\u0631)[ \u00a0]+[\dIVXLC]+/i.test(p.text || '')) c.figureCaptions++;
  }
  for (const p of model.paras) {
    for (const r of (p.runs || [])) {
      if (r.img) c.images++;
      if (r.obj && (r.obj.kind === 'chart' || r.obj.kind === 'smartart')) c.charts++;
      if (r.obj && r.obj.kind === 'equation') c.equations++;
    }
    c.links += paragraphLinks(p).length;
    c.symbols += findSymbols(p.text).length;
  }
  return c;
}

export const INVENTORY_ROWS = [
  ['paragraphs', 'Paragraphs (body, not empty)', true],
  ['headings', 'Headings (Word heading styles)', true],
  ['roman', 'Sections (I., II. ...)', true],
  ['section', 'Subsections (A., B. ...)', true],
  ['numbered', 'Numbered paragraphs (1., 2. ...)', true],
  ['sub', 'Subparagraphs ((a), (b) ...)', true],
  ['tables', 'Tables', true],
  ['tableRows', 'Table rows', true],
  ['tableCells', 'Table cells', true],
  ['footnotes', 'Footnotes', true],
  ['endnotes', 'Endnotes', true],
  ['noteCalls', 'Footnote indicators in the text', true],
  ['figureCaptions', 'Figure / box captions', true],
  ['images', 'Pictures', true],
  ['charts', 'Charts and SmartArt', true],
  ['textBoxes', 'Text boxes', true],
  ['equations', 'Equations', true],
  ['links', 'Hyperlinks', true],
  ['symbols', 'UN document symbols cited', true],
  ['words', 'Words (for reference)', false]
];

/** [{ key, label, src, tgt, differs }] for the two models. */
export function inventory(src, tgt, alignment) {
  const a = structureCounts(src), b = structureCounts(tgt);
  const rows = INVENTORY_ROWS.map(([key, label, compare]) => ({ key, label, src: a[key], tgt: b[key], differs: compare && a[key] !== b[key] }));
  if (alignment) {
    // Tables used only to lay out text the other side writes as plain paragraphs (a title page).
    const ls = layoutTables(src, tgt, alignment.srcToTgt), lt = layoutTables(tgt, src, alignment.tgtToSrc);
    if (ls.length || lt.length) {
      const i = rows.findIndex(r => r.key === 'tables');
      const t = rows[i];
      t.differs = (t.src - ls.length) !== (t.tgt - lt.length);
      // Rows and cells are compared without the layout tables too.
      const sub = (model, idxs, f) => idxs.reduce((n, k) => n + f(model.tables[k]), 0);
      const rowsOf = (tb) => tb.rows.length, cellsOf = (tb) => tb.rows.reduce((k, r) => k + r.length, 0);
      for (const [key, f] of [['tableRows', rowsOf], ['tableCells', cellsOf]]) {
        const r = rows.find(x => x.key === key);
        r.differs = (r.src - sub(src, ls, f)) !== (r.tgt - sub(tgt, lt, f));
      }
      // ...and the paragraphs with the text of the layout tables counted in.
      const parasOf = (model) => (tb) => tb.rows.reduce((k, r) => k + r.reduce((q, c) => q + c.paraIds.filter(id => (model.paras[id].text || '').trim()).length, 0), 0);
      const pr = rows.find(x => x.key === 'paragraphs');
      pr.differs = (pr.src + sub(src, ls, parasOf(src))) !== (pr.tgt + sub(tgt, lt, parasOf(tgt)));
      rows.splice(i + 1, 0, { key: 'layoutTables', label: '  of which layout only (text that is plain paragraphs on the other side)', src: ls.length, tgt: lt.length, differs: false, note: true });
    }
  }
  return rows;
}

// ------------------------------------------------------------------
// Location of a paragraph
// ------------------------------------------------------------------

/**
 * A function paraId -> "Section II.B, para. 14" / "Footnote 3" / "Table 2, row 4" / "Title page" /
 * "Page header" for one model.
 */
export function locator(model) {
  const where = new Map();
  let roman = '', section = '', para = '', started = false;
  const tp = titlePage(model);
  const tpIds = new Set(tp.bodyIds);
  const describe = () => {
    const parts = [];
    const sec = [roman, section].filter(Boolean).join('.');
    if (sec) parts.push('Sect. ' + sec);
    if (para) parts.push('para. ' + para);
    return parts.join(', ') || (started ? 'Body' : 'Title page');
  };
  const visitPara = (p) => {
    if (!p) return;
    const k = _labelKind(p);
    const t = p.text || '';
    if (k) started = true;
    if (k === 'roman') {
      const fl = foreignLabel(t);
      roman = (p.listPrefix || '').replace(/[.\s]/g, '') || (t.match(/^\s*([IVXLCDM]+)[.)]/) || [])[1] || (fl ? fl.text : '');
      section = ''; para = '';
    } else if (k === 'section') {
      const fl = foreignLabel(t);
      section = (p.listPrefix || '').replace(/[.\s]/g, '') || (t.match(/^\s*([A-Z])[.)]/) || [])[1] || (fl ? fl.text : '');
      para = '';
    } else if (k === 'arabic') {
      const fl = foreignLabel(t);
      para = (p.listPrefix || '').replace(/[.\s]/g, '') || (t.match(/^\s*\(?(\d{1,4})/) || [])[1] || (fl ? fl.text : '');
    }
    where.set(p.id, (!started && tpIds.has(p.id)) ? 'Title page' : describe());
  };
  for (const b of (model.blocks || [])) {
    if (b.type === 'p') visitPara(model.paras[b.paraId]);
    else if (b.type === 'textbox') for (const id of (b.paraIds || [])) { const p = model.paras[id]; if (p) where.set(id, describe() + ' (text box)'); }
    else if (b.type === 'table') {
      const tab = model.tables[b.tIdx];
      if (!tab) continue;
      started = true;
      tab.rows.forEach((row, ri) => row.forEach(cell => (cell.paraIds || []).forEach(id => where.set(id, describe() + ', table ' + (tab.idx + 1) + ' row ' + (ri + 1)))));
    }
  }
  const hfLabel = new Map();
  for (const e of (model.headerFooters || [])) {
    const kind = e.kind === 'header' ? 'Page header' : 'Page footer';
    const isMast = (tp.mastEntries || []).includes(e);
    for (const id of (e.paraIds || [])) hfLabel.set(id, isMast ? 'Title page (masthead)' : kind + (e.type === 'first' ? ' (first page)' : ''));
  }
  return (id) => {
    if (id === null || id === undefined) return '';
    const p = model.paras[id];
    if (!p) return '';
    if (hfLabel.has(id)) return hfLabel.get(id);
    if (p.loc.area === 'footnote') { const fn = model.footnotes.find(f => f.id === p.loc.fnId); return 'Footnote ' + (fn ? (fn.num !== null && fn.num !== undefined ? fn.num : (fn.mark || '*')) : ''); }
    if (p.loc.area === 'endnote') { const en = model.endnotes.find(f => f.id === p.loc.fnId); return 'Endnote ' + (en ? en.num : ''); }
    if (p.loc.area === 'header') return 'Page header';
    if (p.loc.area === 'footer') return 'Page footer';
    return where.get(id) || 'Body';
  };
}

