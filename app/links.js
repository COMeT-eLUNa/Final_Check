/**
 * links.js - The links of both files, one by one (tab "Links"): each web link of the original with its counterpart
 * in the translation, and the links only the translation has. Pure functions; links-panel.js draws them.
 *
 * It only says what the files hold. An address is never guessed: the Spanish address of a page comes from the
 * link table the user imports (link-table.js, the one COMeT's Final Check reads and writes), or from nowhere.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { linkSpans, symbolOfUrl } from '../modules/final-check/un-checks.js';
import { inRunningHeaderFooter } from '../modules/final-check/align-extra.js';
import { linkKey, lookupLink } from '../modules/final-check/link-table.js';
import { sentenceRange, isSpanishVariant } from '../modules/final-check/link-card.js';
import { sentenceSpans } from '../modules/final-check/note-calls.js';
import { langInfo } from '../modules/final-check/source-lang.js';

/** The states of a link, in the order of the filters. tone: ok, warn, err or plain. */
export const LINK_STATES = {
  missing: { label: 'Missing', tone: 'err', tip: 'The paragraph of the translation has neither this link nor its address.' },
  nottable: { label: 'Not the table\u2019s address', tone: 'err', tip: 'The link table gives another address for this link.' },
  other: { label: 'Other address', tone: 'warn', tip: 'The translation links another address here. It may be the Spanish page: open both to compare.' },
  extra: { label: 'Only in the translation', tone: 'warn', tip: 'A link of the translation the original does not have in that paragraph.' },
  text: { label: 'Written as text', tone: 'plain', tip: 'The address is in the translation as text, without a link.' },
  spanish: { label: 'Spanish version', tone: 'ok', tip: 'The same address with the Spanish language code.' },
  table: { label: 'As in the table', tone: 'ok', tip: 'The address the link table gives.' },
  same: { label: 'Same address', tone: 'ok', tip: 'The same address in both files.' }
};

const _none = (v) => v === null || v === undefined;
const _web = (u) => /^(https?:\/\/|www\.)\S+$/i.test(String(u || '').trim());

/** Whether `es` is the Spanish version of the page `url` opens, by its address alone. */
function _spanishOf(url, es) {
  const a = symbolOfUrl(url), b = symbolOfUrl(es);
  if (a && b) return a.sym === b.sym && b.lang === 'es';
  return isSpanishVariant(url, es);
}

/** The web links of a paragraph. One link cut by a blank or a sign without a link counts once. */
export function webLinks(para) {
  const out = [];
  for (const l of linkSpans(para)) {
    if (!_web(l.url) || !l.text.trim()) continue;
    const p = out[out.length - 1];
    const between = p ? (para.text || '').slice(p.end, l.start) : '';
    if (p && p.url === l.url && p.text.trim() !== l.text.trim() && !/[\p{L}\p{N}]/u.test(between)) {
      p.text += between + l.text;
      p.end = l.end;
    } else out.push({ ...l });
  }
  return out;
}

/**
 * Every link of the original with its counterpart, then those only the translation has, in document order.
 * @param {?Array} table the rows of the link table in use, or null
 * @returns {Array<{ state, srcParaId, tgtParaId, src: ?{url,text,start,end}, tgt: ?{url,text,start,end}, expected: string }>}
 *   expected: the Spanish address the table gives for it; '' when it does not list it or
 *   leaves it empty ("the same"): as in COMeT, a link the translation already has is then left as it is.
 */
export function buildLinkRows(src, tgt, alignment, table) {
  const rows = [];
  const groups = new Map();   // paragraph of the translation -> the links of its paragraphs of the original
  for (const p of src.paras) {
    if (inRunningHeaderFooter(src, p.id)) continue;
    const links = webLinks(p);
    if (!links.length) continue;
    const t = alignment ? alignment.srcToTgt.get(p.id) : null;
    const tid = _none(t) || !tgt.paras[t] ? null : t;
    for (const l of links) {
      const hit = table ? lookupLink(table, l.url, l.text) : null;
      const row = { state: 'missing', srcParaId: p.id, tgtParaId: tid, src: l, tgt: null, expected: hit ? hit.es : '' };
      rows.push(row);
      if (tid !== null) { if (!groups.has(tid)) groups.set(tid, []); groups.get(tid).push(row); }
    }
  }
  const extras = [];
  for (const p of tgt.paras) {
    if (inRunningHeaderFooter(tgt, p.id)) continue;
    const free = webLinks(p), mine = groups.get(p.id) || [];
    const take = (row, test) => {
      const k = free.findIndex(test);
      if (k === -1) return false;
      row.tgt = free.splice(k, 1)[0];
      return true;
    };
    // Each link takes the table's address first, then its own, then its Spanish version, then what is left, in order.
    for (const r of mine) if (r.expected) take(r, l => linkKey(l.url) === linkKey(r.expected));
    for (const r of mine) if (!r.tgt) take(r, l => linkKey(l.url) === linkKey(r.src.url));
    for (const r of mine) if (!r.tgt) take(r, l => _spanishOf(r.src.url, l.url));
    const bare = (u) => String(u).trim().replace(/[\/.]+$/, '');
    for (const r of mine) if (!r.tgt && (p.text || '').indexOf(bare(r.src.url)) !== -1) r.state = 'text';
    for (const r of mine) if (!r.tgt && r.state !== 'text') take(r, () => true);
    for (const r of mine) {
      if (!r.tgt) continue;
      const k = linkKey(r.tgt.url);
      if (r.expected) r.state = k === linkKey(r.expected) ? (k === linkKey(r.src.url) ? 'same' : 'table') : 'nottable';
      else r.state = k === linkKey(r.src.url) ? 'same' : _spanishOf(r.src.url, r.tgt.url) ? 'spanish' : 'other';
    }
    for (const l of free) {
      const s = alignment ? alignment.tgtToSrc.get(p.id) : null;
      extras.push({ state: 'extra', srcParaId: _none(s) ? null : s, tgtParaId: p.id, src: null, tgt: l, expected: '' });
    }
  }
  return rows.concat(extras);
}

/** How many links there are in each state, and in each file. */
export function linkCounts(rows) {
  const by = {};
  let src = 0, tgt = 0;
  for (const r of rows) { by[r.state] = (by[r.state] || 0) + 1; if (r.src) src++; if (r.tgt) tgt++; }
  return { by, src, tgt };
}

/** The findings of the check "Link table": a link that does not open the address the table gives. */
export function linkTableIssues(rows) {
  return rows.filter(r => r.state === 'nottable').map(r => ({
    check: 'linktable', severity: 'error',
    title: 'Link not as in the link table',
    message: 'The link table gives ' + r.expected + ' for "' + r.src.text.trim().slice(0, 80) + '" (' + r.src.url + '), and the translation links ' + r.tgt.url + '.',
    sigKey: 'linktable|' + r.src.url + '|' + r.src.start,
    srcParaId: r.srcParaId, tgtParaId: r.tgtParaId,
    srcSpans: [{ start: r.src.start, end: r.src.end }], tgtSpans: [{ start: r.tgt.start, end: r.tgt.end }],
    srcText: r.src.url, tgtText: r.tgt.url, excerpt: ''
  }));
}

/** The links of the original as linkExportRows (link-table.js) takes them, each with its two sentences. */
export function linkExportData(rows, src, tgt, srcLang, where) {
  const cache = new Map();
  const spans = (m, side, id, lang) => {
    const k = side + id;
    if (!cache.has(k)) { let s = []; try { s = sentenceSpans(m.paras[id].text || '', lang) || []; } catch (_) { s = []; } cache.set(k, s); }
    return cache.get(k);
  };
  const cut = (m, sp, l) => { const t = m.text || '', r = sentenceRange(sp, t.length, l.start, l.end); return t.slice(r.start, r.end).trim(); };
  return rows.filter(r => r.src).map(r => {
    const sp = src.paras[r.srcParaId], ss = spans(src, 's', sp.id, langInfo(srcLang || 'en').srx);
    let es = '';
    if (r.tgtParaId !== null) {
      const tp = tgt.paras[r.tgtParaId], ts = spans(tgt, 't', tp.id, 'ES');
      const k = ss.findIndex(x => x.end > r.src.start);
      es = r.tgt ? cut(tp, ts, r.tgt) : (ss.length && ss.length === ts.length && k !== -1) ? (tp.text || '').slice(ts[k].start, ts[k].end).trim() : (tp.text || '').trim();
    }
    return { text: r.src.text, url: r.src.url, enSentence: cut(sp, ss, r.src), esSentence: es, where: where ? where(r.srcParaId) : '' };
  });
}
