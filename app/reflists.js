/**
 * reflists.js - Reference lists: files the user loads (country names, programme items, titles...) and the
 * Reference lists check compares the translation with (modules/final-check/un-checks.js).
 *
 * A file is a table: Excel (.xlsx, .xls), .csv, .tsv or .txt (columns split by tab, semicolon or comma).
 * Its FIRST ROW names the columns when it can: by language (English, French, Russian, Chinese, Arabic,
 * Spanish - also en / fr / ru / zh / ar / es, and their names in Spanish or French) and "Wrong" (also
 * "Avoid", "Incorrect", "No usar", "Variantes incorrectas") for the forms not to use. Several values in a
 * cell are separated by ";" or "|". A file whose first row names no column is read as: column A = the
 * original term (any language), column B = the Spanish form, column C = wrong forms.
 *
 * Kept in this browser (IndexedDB, app/store.js), each list with its own on/off switch.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { kvGet, kvSet } from './store.js';

const KEY = 'reflists';

const HEADERS = [
  ['en', /^(en|eng|english|ingl[e\u00e9]s|anglais)$/i],
  ['fr', /^(fr|fra|fre|french|franc[e\u00e9]s|fran[c\u00e7]ais)$/i],
  ['ru', /^(ru|rus|russian|ruso|russe|\u0440\u0443\u0441\u0441\u043a\u0438\u0439)$/i],
  ['zh', /^(zh|chi|zho|chinese|chino|chinois|\u4e2d\u6587)$/i],
  ['ar', /^(ar|ara|arabic|[a\u00e1]rabe|\u0639\u0631\u0628\u064a)$/i],
  ['es', /^(es|spa|spanish|espa[n\u00f1]ol|espagnol)$/i],
  ['wrong', /^(wrong|avoid|incorrect|incorrecto|incorrecta|no usar|variantes incorrectas|variants? to avoid|formas incorrectas|do not use)$/i]
];

function _split(cell) {
  return String(cell === undefined || cell === null ? '' : cell)
    .split(/[;|]/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** The rows of a text file: columns split by the separator its first lines use most. */
function _rowsOfText(text) {
  const lines = String(text || '').replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  const sample = lines.slice(0, 20).join('\n');
  const count = (ch) => (sample.match(new RegExp(ch === '\t' ? '\\t' : '\\' + ch, 'g')) || []).length;
  const sep = count('\t') ? '\t' : (count(';') >= count(',') && count(';') ? ';' : ',');
  return lines.map(l => {
    if (sep !== ',') return l.split(sep);
    // A CSV with quoted cells.
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

/** The rows of a file (an array of arrays of cells). */
export async function readSheetRows(file) {
  const name = (file.name || '').toLowerCase();
  if (/\.(xlsx|xlsm|xls|ods)$/.test(name)) {
    if (typeof XLSX === 'undefined') throw new Error('The spreadsheet library did not load.');
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  }
  return _rowsOfText(await file.text());
}

/**
 * Reads a list from rows. Returns { columns: [{ index, role }], entries } where role is a language code,
 * 'src' (the original term of a list without headers) or 'wrong'.
 */
export function listFromRows(rows) {
  const head = (rows[0] || []).map(c => String(c || '').trim());
  const roles = head.map(h => { const hit = HEADERS.find(([, re]) => re.test(h)); return hit ? hit[0] : null; });
  let body = rows.slice(1);
  let columns;
  if (roles.filter(Boolean).length >= 2 && roles.indexOf('es') !== -1) {
    columns = roles.map((role, index) => ({ index, role })).filter(c => c.role);
  } else {
    body = rows;
    columns = [{ index: 0, role: 'src' }, { index: 1, role: 'es' }, { index: 2, role: 'wrong' }];
  }
  const entries = [];
  for (const row of body) {
    const e = { terms: {}, es: [], wrong: [] };
    for (const c of columns) {
      const vals = _split(row[c.index]);
      if (!vals.length) continue;
      if (c.role === 'es') e.es.push(...vals);
      else if (c.role === 'wrong') e.wrong.push(...vals);
      else (e.terms[c.role] = e.terms[c.role] || []).push(...vals);
    }
    if (e.es.length && (Object.keys(e.terms).length || e.wrong.length)) entries.push(e);
    else if (!e.es.length && e.wrong.length) entries.push(e);
  }
  return { columns, entries };
}

export async function loadLists() {
  try { return (await kvGet(KEY)) || []; } catch (_) { return []; }
}

export async function saveLists(lists) {
  await kvSet(KEY, lists);
}

/** Reads a file into a new list (not saved yet). */
export async function listFromFile(file) {
  const rows = await readSheetRows(file);
  const { columns, entries } = listFromRows(rows);
  if (!entries.length) throw new Error('No usable rows: the file needs a Spanish column and a column of the original (or wrong forms).');
  return {
    id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: (file.name || 'List').replace(/\.[^.]+$/, ''),
    enabled: true,
    columns: columns.map(c => c.role),
    entries,
    loaded: new Date().toISOString()
  };
}
