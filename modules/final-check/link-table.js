/**
 * THE LINK TABLE of Final Check (user's request, 2026-12-18): a spreadsheet
 * the reviewer imports into the transformations table, one row per link of
 * the original, with three columns:
 *   - the words of the original that carry the link,
 *   - the address of the link in the original (English),
 *   - the equivalent Spanish address; an EMPTY cell means the translation
 *     takes the same address as the original.
 * Final Check then proposes the Spanish address for that link in the
 * translation: a link the translation lost gets it, and a link the
 * translation already has to the English address gets a row to change it.
 * The table belongs to ONE document (it is stored with its review).
 *
 * Pure functions (no DOM, no chrome): the panel reads the file (SheetJS) and
 * hands the rows here. Tests: tests/link-table.test.mjs.
 */

const ADDR = /^(https?:\/\/|www\.|mailto:)\S+$/i;

/** Whether a cell holds a web (or e-mail) address. */
export function isAddress(v) {
  return ADDR.test(String(v || '').trim());
}

/** An address as a link writes it: "www." gets "http://" (as the panel does). */
export function hrefOf(v) {
  const s = String(v || '').trim();
  return /^www\./i.test(s) ? 'http://' + s : s;
}

/**
 * The key two addresses are compared by: without the scheme, "www.", the
 * case and the slashes at the end. "https://www.opcw.org/About/" and
 * "http://opcw.org/about" are the same link.
 */
export function linkKey(url) {
  return String(url || '').trim().toLowerCase()
    .replace(/^mailto:/, '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[\/.\s]+$/, '');
}

/** Words compared without case, quotation marks or extra spaces. */
function _wordsKey(s) {
  return String(s || '').toLowerCase().replace(/["'\u201c\u201d\u2018\u2019\u00ab\u00bb]/g, '')
    .replace(/\s+/g, ' ').trim();
}

/**
 * Read the rows of the spreadsheet (arrays of cells, as SheetJS gives them
 * with header: 1). The columns are found by what they hold, not by their
 * names: the first column of addresses is the original's, the second the
 * Spanish one, and the first column of words the linked text. A first row
 * that holds no address is a header row.
 * @param {Array<Array>} rows
 * @returns {{entries: Array<{text:string,en:string,es:string}>, skipped:number, header:boolean, error?:string}}
 */
export function parseLinkTable(rows) {
  const list = (Array.isArray(rows) ? rows : []).map(r => (Array.isArray(r) ? r : [])
    .map(c => (c === null || c === undefined) ? '' : String(c).trim()));
  const full = list.filter(r => r.some(c => c));
  if (!full.length) return { entries: [], skipped: 0, header: false, error: 'The file has no rows.' };
  const width = Math.max(...full.map(r => r.length));
  // How many cells of each column hold an address (the header row aside).
  const header = !full[0].some(isAddress);
  const body = header ? full.slice(1) : full;
  let cEn = -1, cEs = -1, cTx = -1;
  // The spreadsheet "Export links" writes (linkExportRows) is read by the
  // names of its columns: its sentences may hold addresses too.
  const named = header ? _namedColumns(full[0]) : null;
  if (named) ({ en: cEn, es: cEs, text: cTx } = named);
  else {
    const addrCols = [], textCols = [];
    for (let c = 0; c < width; c++) {
      const cells = body.map(r => r[c] || '').filter(x => x);
      if (!cells.length) continue;
      const n = cells.filter(isAddress).length;
      if (n >= Math.max(1, cells.length / 2)) addrCols.push(c); else textCols.push(c);
    }
    if (!addrCols.length) {
      return { entries: [], skipped: body.length, header, error: 'No column of the file holds web addresses.' };
    }
    cEn = addrCols[0];
    // The Spanish column: the next column of addresses; else the column right
    // after the original's, which may be empty in every row (all "the same").
    cEs = addrCols.length > 1 ? addrCols[1] : (cEn + 1 < width ? cEn + 1 : -1);
    cTx = textCols.filter(c => c !== cEs).length ? textCols.filter(c => c !== cEs)[0] : -1;
  }
  const entries = [];
  let skipped = 0;
  for (const r of body) {
    const en = r[cEn] || '';
    if (!isAddress(en)) { skipped++; continue; }
    const esCell = cEs >= 0 ? (r[cEs] || '') : '';
    entries.push({
      text: cTx >= 0 ? (r[cTx] || '') : '',
      en: hrefOf(en),
      // Anything that is not an address ("-", "idem") reads as empty: the same.
      es: isAddress(esCell) ? hrefOf(esCell) : ''
    });
  }
  return { entries, skipped, header };
}

/** The names of the columns "Export links" writes, in their order. */
export const EXPORT_HEADERS = ['Words', 'English address', 'Spanish address', 'English sentence',
  'Translation sentence', 'Where', 'Times', 'Status', 'Notes'];

/**
 * The columns of a header row that names them as "Export links" does (the
 * address of the original and the Spanish one, the words), or null.
 */
function _namedColumns(head) {
  const names = (head || []).map(c => String(c || '').toLowerCase().replace(/\s+/g, ' ').trim());
  const at = (re) => names.findIndex(n => re.test(n));
  const en = at(/^(english|original) address$/);
  if (en === -1) return null;
  return { en, es: at(/^spanish address$/), text: at(/^words$/) };
}

/**
 * The rows of the spreadsheet "Export links" writes (user's request,
 * 2026-12-19): one row per link of the original -- an address with the words
 * that carry it; the same pair again only adds to "Times" -- in the order of
 * the document, with the columns the import reads first (words, English
 * address, Spanish address) and, after them, what helps find the Spanish
 * page: the sentence of the original, the sentence of the translation, where
 * it is. The Spanish address is filled only from the link table in use (what
 * the reviewer wrote before); COMeT never guesses it. Only web addresses:
 * e-mail and links inside the document are left out.
 * @param {Array<{text:string,url:string,enSentence?:string,esSentence?:string,where?:string}>} links
 * @param {?Array} entries the link table in use, or null
 * @param {function(string):string} [statusOf] what "Check all links" found for
 *   an address ('' when not checked), for the column "Status"
 * @returns {Array<Array>} the header row, then one row per link
 */
export function linkExportRows(links, entries, statusOf) {
  const rows = new Map();
  for (const l of (links || [])) {
    const url = String((l && l.url) || '').trim();
    if (!/^(https?:\/\/|www\.)\S+$/i.test(url)) continue;
    const key = linkKey(url) + '\n' + _wordsKey(l.text);
    const hit = rows.get(key);
    const where = String(l.where || '').trim();
    if (hit) {
      hit.n++;
      if (where && hit.where.indexOf(where) === -1) hit.where.push(where);
      continue;
    }
    let es = '';
    const t = Array.isArray(entries) ? lookupLink(entries, url, l.text) : null;
    if (t && t.es) es = t.es;
    rows.set(key, {
      text: String(l.text || '').replace(/\s+/g, ' ').trim(), url, es,
      en: String(l.enSentence || '').trim(), tr: String(l.esSentence || '').trim(),
      where: where ? [where] : [], n: 1
    });
  }
  const out = [EXPORT_HEADERS.slice()];
  for (const r of rows.values()) {
    const where = r.where.length > 6 ? r.where.slice(0, 6).join('; ') + '; ...' : r.where.join('; ');
    let status = '';
    if (typeof statusOf === 'function') {
      const en = String(statusOf(r.url) || ''), es = r.es ? String(statusOf(r.es) || '') : '';
      status = es ? (en ? 'EN: ' + en + '; ES: ' + es : 'ES: ' + es) : en;
    }
    out.push([r.text, r.url, r.es, r.en, r.tr, where, r.n, status, '']);
  }
  return out;
}

/**
 * The row of the table for a link of the document: by its address, and,
 * when the table gives that address twice with different Spanish ones, by its
 * words (the original's). null when the table does not list it.
 * @returns {?{entry:Object, es:string}} es = the Spanish address, '' = the same as the original
 */
export function lookupLink(entries, url, words) {
  const k = linkKey(url);
  if (!k || !Array.isArray(entries)) return null;
  const hits = entries.filter(e => e && linkKey(e.en) === k);
  if (!hits.length) return null;
  let pick = hits[0];
  const targets = new Set(hits.map(e => linkKey(e.es || e.en)));
  if (targets.size > 1 && words) {
    const w = _wordsKey(words);
    pick = hits.find(e => _wordsKey(e.text) === w) || hits.find(e => e.es) || hits[0];
  } else if (targets.size > 1) {
    pick = hits.find(e => e.es) || hits[0];
  }
  return { entry: pick, es: pick.es || '' };
}

/**
 * The address the translation takes for a link of the original to `url`,
 * by the table: the Spanish one, or `url` itself when its cell is empty.
 * '' when the table does not list it.
 */
export function tableHref(entries, url, words) {
  const hit = lookupLink(entries, url, words);
  if (!hit) return '';
  return hit.es || url;
}

/**
 * What the import found, for the dialog that asks before using a table:
 * which rows are links of this document (by address), how many of those get
 * a Spanish address, and the addresses the table gives two different Spanish
 * addresses for.
 * @param {Array} entries rows of the table
 * @param {Array<{url:string,text?:string}>} docLinks the links of the original
 * @returns {{rows:Array<{entry:Object,found:number}>, found:number, spanish:number, same:number, missing:number, clashes:number}}
 */
export function linkTableStats(entries, docLinks) {
  const inDoc = new Map();
  for (const l of (docLinks || [])) {
    const k = linkKey(l && l.url);
    if (k) inDoc.set(k, (inDoc.get(k) || 0) + 1);
  }
  const rows = (entries || []).map(e => ({ entry: e, found: inDoc.get(linkKey(e.en)) || 0 }));
  const found = rows.filter(r => r.found);
  const byKey = new Map();
  for (const e of (entries || [])) {
    const k = linkKey(e.en);
    if (!byKey.has(k)) byKey.set(k, new Set());
    byKey.get(k).add(linkKey(e.es || e.en));
  }
  return {
    rows,
    found: found.length,
    spanish: found.filter(r => r.entry.es && linkKey(r.entry.es) !== linkKey(r.entry.en)).length,
    same: found.filter(r => !r.entry.es || linkKey(r.entry.es) === linkKey(r.entry.en)).length,
    missing: rows.length - found.length,
    clashes: [...byKey.values()].filter(s => s.size > 1).length
  };
}

/** A stored table read back: only rows with an address of the original. */
export function cleanLinkTable(stored) {
  const list = stored && Array.isArray(stored.entries) ? stored.entries : null;
  if (!list) return null;
  const entries = list.filter(e => e && typeof e.en === 'string' && isAddress(e.en))
    .map(e => ({ text: typeof e.text === 'string' ? e.text : '', en: e.en, es: typeof e.es === 'string' && isAddress(e.es) ? e.es : '' }));
  return entries.length ? { name: typeof stored.name === 'string' ? stored.name : '', entries } : null;
}
