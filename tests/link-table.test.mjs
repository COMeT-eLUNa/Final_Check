/**
 * modules/final-check/link-table.js - the LINK TABLE of Final Check (user's request, 2026-12-18): a
 * spreadsheet with the words that carry each link of the original, its address and the Spanish
 * address (empty = the same). Reading the rows, finding a link by its address (and by its words when
 * the table gives one address two Spanish ones) and what the import counts. COMeT's own test also
 * covers what its Transformations do with the table. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';

const M = await import('../modules/final-check/link-table.js');

suite('link-table');

// ---- Reading the rows ----
const rows = [
  ['V\u00ednculo text', 'Link en ingl\u00e9s', 'Link equivalente en espa\u00f1ol'],
  ['assistance and protection', 'https://www.opcw.org/our-work/ensuring-preparedness', 'https://www.opcw.org/es/nuestra-labor/garantizar-la-preparacion'],
  ['EC86/DEC.9', 'https://www.opcw.org/sites/default/files/documents/EC/86/en/ec86dec09_e_.pdf', ''],
  ['BWC/MSP/2025/4', 'https://docs.un.org/BWC/MSP/2025/4', 'https://docs.un.org/es/BWC/MSP/2025/4'],
  ['', '', ''],
  ['A note without address', 'see the website', ''],
  ['Handbook', 'www.opcw.org/resources/handbook', '-']
];
const parsed = M.parseLinkTable(rows);
check('the header row is skipped', parsed.header === true);
check('four rows with an address are read', parsed.entries.length === 4);
check('a row without an address is counted as left out', parsed.skipped === 1);
check('the words, the original and the Spanish address', parsed.entries[0].text === 'assistance and protection' &&
  parsed.entries[0].es === 'https://www.opcw.org/es/nuestra-labor/garantizar-la-preparacion');
check('an empty Spanish cell stays empty (= the same)', parsed.entries[1].es === '');
check('"-" in the Spanish cell reads as empty', parsed.entries[3].es === '');
check('"www." gets "http://"', parsed.entries[3].en === 'http://www.opcw.org/resources/handbook');

const noHead = M.parseLinkTable([['UN', 'https://www.un.org/en/', 'https://www.un.org/es/']]);
check('a table without a header row', !noHead.header && noHead.entries.length === 1 && noHead.entries[0].es === 'https://www.un.org/es/');
const swapped = M.parseLinkTable([['English', 'Spanish', 'Words'], ['https://a.org/x', 'https://a.org/es/x', 'The words']]);
check('the columns are found by what they hold', swapped.entries[0].text === 'The words' && swapped.entries[0].es === 'https://a.org/es/x');
const oneCol = M.parseLinkTable([['Words', 'Address'], ['W', 'https://a.org/x']]);
check('without a Spanish column every row keeps the address', oneCol.entries.length === 1 && oneCol.entries[0].es === '');
check('no addresses at all: an error', !!M.parseLinkTable([['a', 'b'], ['c', 'd']]).error);
check('an empty file: an error', !!M.parseLinkTable([]).error);

// ---- Finding a link ----
check('same link with another scheme, www. and a slash', M.linkKey('https://www.opcw.org/About/') === M.linkKey('http://opcw.org/about'));
const E = parsed.entries;
check('the Spanish address of a listed link', M.tableHref(E, 'http://opcw.org/our-work/ensuring-preparedness/') === 'https://www.opcw.org/es/nuestra-labor/garantizar-la-preparacion');
check('an empty cell: the link keeps its own address', M.tableHref(E, 'https://www.opcw.org/sites/default/files/documents/EC/86/en/ec86dec09_e_.pdf') === 'https://www.opcw.org/sites/default/files/documents/EC/86/en/ec86dec09_e_.pdf');
check('a link the table does not list', M.tableHref(E, 'https://example.org/') === '' && M.lookupLink(E, 'https://example.org/') === null);
const dup = [
  { text: 'the first report', en: 'https://a.org/r', es: 'https://a.org/es/r1' },
  { text: 'the second report', en: 'https://a.org/r', es: 'https://a.org/es/r2' }
];
check('one address, two Spanish ones: the words decide', M.tableHref(dup, 'https://a.org/r', '"The second report"') === 'https://a.org/es/r2');
check('one address, two Spanish ones, no words: the first', M.tableHref(dup, 'https://a.org/r') === 'https://a.org/es/r1');
const dupSame = [
  { text: 'x', en: 'https://a.org/r', es: '' },
  { text: 'y', en: 'https://a.org/r', es: '' }
];
check('the same address listed twice the same way', M.lookupLink(dupSame, 'https://a.org/r').es === '');

// ---- What the import dialog counts ----
const st = M.linkTableStats(E.concat(dup), [
  { url: 'https://www.opcw.org/our-work/ensuring-preparedness' },
  { url: 'https://docs.un.org/BWC/MSP/2025/4' }, { url: 'https://docs.un.org/BWC/MSP/2025/4' },
  { url: 'https://www.opcw.org/sites/default/files/documents/EC/86/en/ec86dec09_e_.pdf' }
]);
check('rows found in the document', st.found === 3);
check('of those, with a Spanish address', st.spanish === 2 && st.same === 1);
check('rows not in the document', st.missing === 3);
check('a link found twice', st.rows.find(r => r.entry.text === 'BWC/MSP/2025/4').found === 2);
check('addresses with two Spanish ones', st.clashes === 1);

// ---- A stored table read back ----
check('a stored table', M.cleanLinkTable({ name: 'v.xlsx', entries: E }).entries.length === 4);
check('nothing stored', M.cleanLinkTable(null) === null && M.cleanLinkTable({ entries: [{ en: 'no' }] }) === null);

// ---- "Export links": the rows written, and the same file read back ----
const exp = M.linkExportRows([
  { text: 'decision EC-86/DEC.9', url: 'https://www.opcw.org/ec86dec09_e_.pdf', enSentence: 'See decision EC-86/DEC.9 (https://x.org/a).', esSentence: 'Vease la decision EC-86/DEC.9.', where: 'Para. 3' },
  { text: 'Handbook', url: 'http://www.opcw.org/handbook', enSentence: 'The Handbook.', esSentence: 'El Manual.', where: 'Paragraph 7' },
  { text: 'decision  EC-86/DEC.9', url: 'https://opcw.org/ec86dec09_e_.pdf/', enSentence: 'Again.', esSentence: 'Otra vez.', where: 'Footnote 2' },
  { text: 'write to us', url: 'mailto:info@opcw.org', where: 'Paragraph 9' },
  { text: 'Annex', url: '#annex', where: 'Paragraph 10' },
  { text: 'BWC/MSP/2025/4', url: 'https://docs.un.org/BWC/MSP/2025/4', enSentence: 'Doc.', esSentence: 'Doc.', where: 'Paragraph 11' }
], E);
check('the header row names the columns', exp[0].join('|') === M.EXPORT_HEADERS.join('|') &&
  exp[0][0] === 'Words' && exp[0][1] === 'English address' && exp[0][2] === 'Spanish address');
check('one row per address and words; e-mail and links inside the document left out', exp.length === 4);
check('the same address and words again only add to Times and Where',
  exp[1][6] === 2 && exp[1][5] === 'Para. 3; Footnote 2');
check('the sentences follow the address', exp[1][3].indexOf('EC-86/DEC.9') !== -1 && exp[1][4] === 'Vease la decision EC-86/DEC.9.');
check('the Spanish address is empty unless the table in use gives one', exp[1][2] === '' && exp[2][2] === '');
check('the table in use fills it', exp[3][2] === 'https://docs.un.org/es/BWC/MSP/2025/4');
const back = M.parseLinkTable(exp);
check('read back: every row, by the names of its columns', back.entries.length === 3 && back.header === true);
check('read back: words, address and Spanish address in place', back.entries[0].text === 'decision EC-86/DEC.9' &&
  back.entries[0].en === 'https://www.opcw.org/ec86dec09_e_.pdf' && back.entries[0].es === '' &&
  back.entries[2].es === 'https://docs.un.org/es/BWC/MSP/2025/4');
// Sentences holding addresses must not be taken for the Spanish column.
const filled = exp.map((r, i) => (i ? r.slice() : r));
filled[1][2] = '';
filled[1][3] = 'https://a.org/1'; filled[2][3] = 'https://a.org/2'; filled[3][3] = 'https://a.org/3';
const back2 = M.parseLinkTable(filled);
check('read back: a sentence column full of addresses is not read as the Spanish one',
  back2.entries.length === 3 && back2.entries.every(e => e.es === '' || e.es === 'https://docs.un.org/es/BWC/MSP/2025/4'));
check('a table without those names is still read by what its columns hold', M.parseLinkTable(rows).entries.length === 4);
const said = { 'https://www.opcw.org/ec86dec09_e_.pdf': 'Page not found', 'https://docs.un.org/BWC/MSP/2025/4': 'Page found',
  'https://docs.un.org/es/BWC/MSP/2025/4': 'Page found' };
const withStatus = M.linkExportRows([
  { text: 'a', url: 'https://www.opcw.org/ec86dec09_e_.pdf' }, { text: 'b', url: 'http://www.opcw.org/handbook' },
  { text: 'BWC/MSP/2025/4', url: 'https://docs.un.org/BWC/MSP/2025/4' }], E, (u) => said[u] || '');
check('Status: what the check found, English and Spanish when the table gives a Spanish address',
  withStatus[0][7] === 'Status' && withStatus[1][7] === 'Page not found' && withStatus[2][7] === '' &&
  withStatus[3][7] === 'EN: Page found; ES: Page found');

finish();
