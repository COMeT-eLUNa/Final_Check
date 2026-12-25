/**
 * Final Check - the tab Links (app/links.js), the memory of what was dismissed (app/memory.js) and the wording of the
 * engine's messages in this app (app/wording.js). ASCII ONLY.
 */

import { readFileSync } from 'node:fs';
import { suite, check, finish, REPO_DIR } from './lib/harness.mjs';
import { buildLinkRows, linkCounts, linkTableIssues, linkExportData, webLinks } from '../app/links.js';
import { signatures, docKey } from '../app/memory.js';
import { appWording } from '../app/wording.js';
import { linkExportRows, parseLinkTable, EXPORT_HEADERS } from '../modules/final-check/link-table.js';

suite('app-links');

/** Each paragraph: a text, or runs [text, address?]. */
function model(items) {
  const paras = items.map((it, id) => {
    const runs = typeof it === 'string' ? [{ t: it }] : it.map(r => (typeof r === 'string' ? { t: r } : { t: r[0], link: r[1] }));
    return { id, text: runs.map(r => r.t).join(''), runs, loc: { area: 'body', table: null }, listPrefix: '' };
  });
  return { paras, blocks: paras.map(p => ({ type: 'p', paraId: p.id })), tables: [], footnotes: [], endnotes: [], headerFooters: [], stats: {} };
}
function pairs(n) { const a = new Map(), b = new Map(); for (let i = 0; i < n; i++) { a.set(i, i); b.set(i, i); } return { srcToTgt: a, tgtToSrc: b }; }
const states = (rows) => rows.map(r => r.state).join(' ');
const A = 'https://www.un.org/en/a', AS = 'https://www.un.org/es/a', B = 'https://example.org/b';

{
  const src = model([['See ', ['the page', A], '.'], ['See ', ['the site', B], '.'], ['Text ', ['one', B]], ['And ', ['two', B]], ['Also ', ['x', B]], 'No link']);
  const tgt = model([['Ver ', ['la p\u00e1gina', AS], '.'], ['Ver ', ['el sitio', B + '/'], '.'], 'Texto uno', 'Y dos (' + B + ')', ['Y ', ['x', 'https://otra.org/']], ['Sin ', ['enlace', B]]]);
  const rows = buildLinkRows(src, tgt, pairs(6), null);
  check('states', states(rows) === 'spanish same missing text other extra', states(rows));
  const c = linkCounts(rows);
  check('counts', c.src === 5 && c.tgt === 4 && c.by.missing === 1, JSON.stringify(c));
  check('no issue without a table', linkTableIssues(rows).length === 0);

  const table = [{ text: '', en: A, es: '' }, { text: '', en: B, es: 'https://example.org/es-b' }];
  const t = buildLinkRows(src, tgt, pairs(6), table);
  check('table: other addresses reported, an empty cell leaves the link alone', states(t) === 'spanish nottable missing text nottable extra', states(t));
  check('table issues', linkTableIssues(t).length === 2 && linkTableIssues(t).every(i => i.check === 'linktable' && i.sigKey));
  const good = buildLinkRows(model([[['b', B]]]), model([[['b', 'https://example.org/es-b']]]), pairs(1), table);
  check('table followed', states(good) === 'table');
}
{
  // The links are matched by address before by order; UN documents by symbol and language.
  const src = model([[['one', B], ' and ', ['A/79/1', 'https://undocs.org/en/A/79/1']]]);
  const tgt = model([[['A/79/1', 'https://docs.un.org/es/A/79/1'], ' y ', ['uno', B]]]);
  const rows = buildLinkRows(src, tgt, pairs(1), null);
  check('order changed', states(rows) === 'same spanish' && rows[0].tgt.text === 'uno', states(rows));
  check('one link cut by a blank', webLinks(model([[['the', B], ' ', ['page', B]]]).paras[0]).length === 1);
  check('two links with words between', webLinks(model([[['the', B], ' or ', ['page', B]]]).paras[0]).length === 2);
  check('e-mail and links inside the document left out', webLinks(model([[['x', 'mailto:a@b.org'], ['y', '#_Toc1']]]).paras[0]).length === 0);
  check('paragraph with no counterpart', states(buildLinkRows(src, tgt, { srcToTgt: new Map([[0, null]]), tgtToSrc: new Map([[0, null]]) }, null)) === 'missing missing extra extra');
}
{
  // What the app exports, COMeT's import reads back (and the app's own).
  const src = model([['First sentence. See ', ['the page', A], ' now.']]), tgt = model(['Primera frase. Ver la p\u00e1gina ahora.']);
  const rows = linkExportRows(linkExportData(buildLinkRows(src, tgt, pairs(1), null), src, tgt, 'en', () => 'para. 1'), null);
  check('export row', rows.length === 2 && rows[1][0] === 'the page' && rows[1][1] === A && rows[1][3] === 'See the page now.' && rows[1][4] === 'Ver la p\u00e1gina ahora.' && rows[1][5] === 'para. 1', JSON.stringify(rows[1]));
  rows[1][2] = AS;
  const fr = [EXPORT_HEADERS.map(h => h.replace('English', 'Original')), rows[1]];
  for (const [n, r] of [['English', rows], ['another original', fr]]) {
    const back = parseLinkTable(r);
    check('read back: ' + n, back.entries.length === 1 && back.entries[0].en === A && back.entries[0].es === AS && back.entries[0].text === 'the page', JSON.stringify(back));
  }
}
{
  const src = model(['One 12', 'Two', 'Total', 'Total']), t1 = model(['Uno 21', 'Dos', 'Total', 'Total']), t2 = model(['Nuevo', 'Uno 21', 'Dos corregido', 'Total', 'Total']);
  const i = (s, t, title) => ({ check: 'numbers', title, srcParaId: s, tgtParaId: t });
  const a = signatures([i(0, 0, 'x'), i(1, 1, 'y'), i(2, 2, 'z'), i(3, 3, 'z')], src, t1);
  const b = signatures([i(0, 1, 'x'), i(1, 2, 'y'), i(2, 3, 'z'), i(3, 4, 'z')], src, t2);
  check('dismissal kept when only the place changes', a[0] === b[0]);
  check('dismissal dropped when the paragraph changes', a[1] !== b[1]);
  check('the same finding twice is two', a[2] !== a[3] && a[2] === b[2] && a[3] === b[3]);
  check('a finding on one side only', signatures([i(0, null, 'x')], src, t1)[0] !== a[0]);
  check('document key', docKey(src) === docKey(model(['One 12', 'Two', 'Total', 'Total'])) && docKey(src) !== docKey(t1));
}
{
  // Every message of the engine that names one of COMeT's tools has its rule: its strings, joined as the code joins them.
  const COMET = /Transformation|\bFIX\b|Sort A|\b[Uu]se Ignore\b|suggested below|lights up|you drag|\bDrag\b|eLUNa export/;
  for (const f of ['checks', 'consistency', 'un-checks', 'changed', 'align-extra', 'analysis', 'table-notes', 'reading-order']) {
    let code = readFileSync(REPO_DIR + '/modules/final-check/' + f + '.js', 'utf8');
    code = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([;{}]) *\/\/ .*$/gm, '$1');
    code = code.replace(/\\u2013/g, '\u2013').replace(/'\s*\+\s*'/g, '').replace(/'\s*\+\s*why\s*\+\s*'/g, 'the reason')
      .replace(/'\s*\+\s*\(many \? 'them' : 'it'\)\s*\+\s*'/g, 'it');
    const left = (code.match(/'(?:[^'\\\n]|\\.)*'/g) || []).filter(s => COMET.test(appWording(' ' + s.slice(1, -1))));
    check('no COMeT tool named: ' + f, left.length === 0, left.map(x => x.slice(0, 160)).join('\n'));
  }
}

finish();
