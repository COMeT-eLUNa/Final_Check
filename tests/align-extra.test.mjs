/**
 * modules/final-check/align-extra.js - the alignment repairs ported from the stand-alone Final Check app
 * (COMeT-eLUNa/Final_Check, 2026-12-12): lone paragraphs paired in their gap, a table whose ROWS are paragraphs on
 * the other side (joined, findings and one-click corrections placed on their cell), running headers and footers.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { fillGaps, repairAlignment, joinedModel, placeOnCell, placeFixOnCell, inRunningHeaderFooter } from '../modules/final-check/align-extra.js';
import { alignModels } from '../modules/final-check/align.js';

suite('align-extra');

/** A model made of body paragraphs: each item a text, or { t, link } for a paragraph that is one link. */
function model(items) {
  const paras = items.map((it, id) => {
    const t = typeof it === 'string' ? it : it.t;
    const runs = typeof it === 'string' ? [{ t }] : (it.runs || [{ t, link: it.link || null }]);
    return { id, text: t, runs, loc: { area: 'body', table: null }, listPrefix: (it && it.lp) || '' };
  });
  return { paras, blocks: paras.map(p => ({ type: 'p', paraId: p.id })), tables: [], footnotes: [], endnotes: [], headerFooters: [], stats: {} };
}
/** Paragraph i of one side aligned with paragraph i of the other. */
function identity(n) {
  const a = new Map(), b = new Map();
  for (let i = 0; i < n; i++) { a.set(i, i); b.set(i, i); }
  return { srcToTgt: a, tgtToSrc: b, footnotePairs: [], endnotePairs: [], tablePairs: [] };
}

// ---- Gap filling ----
{
  const src = model(['First paragraph with enough words.', 'Connectivity', 'Third paragraph with enough words.']);
  const tgt = model(['Primer parrafo con bastantes palabras.', 'Conectividad', 'Tercer parrafo con bastantes palabras.']);
  const al = identity(3);
  al.srcToTgt.set(1, null); al.tgtToSrc.set(1, null);
  const n = fillGaps(src, tgt, al);
  check('lone heading paired by its neighbours', n === 1 && al.srcToTgt.get(1) === 1, String(n));
}

// ---- A table on one side, the same rows as paragraphs on the other ----
{
  const src = model(['Recommendations', 'The Panel recommends:', 'Recommendation 1.\tTo include an additional designation criterion for armed groups.',
    'Recommendation 2.\tTo update the guidance note on the asset freeze of 2017.', 'Recommendation 3.\tTo remind Member States of their obligations under resolution 2701 (2023).', 'Annexes']);
  const tp = ['Recomendaciones', 'El Grupo formula las siguientes recomendaciones:',
    'Recomendaci\u00f3n 1.', 'Incluir un criterio de designaci\u00f3n adicional para los grupos armados.',
    'Recomendaci\u00f3n 2.', 'Actualizar la nota orientativa sobre la congelaci\u00f3n de activos de 2017.',
    'Recomendaci\u00f3n 3.', 'Recordar a los Estados Miembros sus obligaciones con arreglo a la resoluci\u00f3n 2701 (2023).', 'Anexos'];
  const paras = tp.map((t, id) => ({ id, text: t, runs: [{ t }], loc: { area: 'body', table: id >= 2 && id <= 7 ? 0 : null, row: id >= 2 && id <= 7 ? (id - 2) >> 1 : undefined, col: id >= 2 && id <= 7 ? id % 2 : undefined }, listPrefix: '' }));
  const rows = [[{ paraIds: [2] }, { paraIds: [3] }], [{ paraIds: [4] }, { paraIds: [5] }], [{ paraIds: [6] }, { paraIds: [7] }]];
  const tgt = { paras, blocks: [{ type: 'p', paraId: 0 }, { type: 'p', paraId: 1 }, { type: 'table', tIdx: 0 }, { type: 'p', paraId: 8 }],
    tables: [{ idx: 0, rows }], footnotes: [], endnotes: [], headerFooters: [], stats: {} };
  const al = alignModels(src, tgt);
  const joins = repairAlignment(src, tgt, al);
  check('joins kept on the alignment', al.joins === joins);
  check('each row joined to its paragraph', joins.map(j => j.ids.join('+') + '>' + j.other).join(' ') === '2+3>2 4+5>3 6+7>4', JSON.stringify(joins));
  check('the text cell points to the paragraph', al.tgtToSrc.get(5) === 3 && al.srcToTgt.get(3) === 4);
  const jm = joinedModel(tgt, joins, 'tgt');
  check('joined row read as one paragraph', jm.paras[2].text === 'Recomendaci\u00f3n 1.\tIncluir un criterio de designaci\u00f3n adicional para los grupos armados.' && jm.paras[2].runs.length === 3 && tgt.paras[2].text === 'Recomendaci\u00f3n 1.');
  const at = jm.paras[4].text.indexOf('2017');
  const pl = placeOnCell(tgt, joins, 'tgt', 4, [{ start: at, end: at + 4 }]);
  check('finding placed on the cell of its span', pl.paraId === 5 && tgt.paras[5].text.slice(pl.spans[0].start, pl.spans[0].end) === '2017', JSON.stringify(pl));
  check('whole-paragraph finding on the longest cell', placeOnCell(tgt, joins, 'tgt', 6, null).paraId === 7);
  check('other paragraphs untouched', placeOnCell(tgt, joins, 'tgt', 1, null).paraId === 1);
  // A one-click correction computed on the joined row goes to its cell, counted there.
  const f = placeFixOnCell(tgt, joins, 'tgt', 4, { find: '2017', replace: '2018', occ: 0 });
  check('fix moved to its cell', f && f.paraId === 5 && f.fix.occ === 0 && f.fix.find === '2017', JSON.stringify(f));
  const f2 = placeFixOnCell(tgt, joins, 'tgt', 2, { find: 'n 1.\tIncluir', replace: 'x', occ: 0 });
  check('fix over two cells dropped', f2 === null);
  check('fix on a paragraph not joined unchanged', placeFixOnCell(tgt, joins, 'tgt', 1, { find: 'El', replace: 'Los', occ: 0 }).paraId === 1);
  const f3 = placeFixOnCell(tgt, joins, 'tgt', 6, { find: 'a', replace: 'A', occ: 3 });
  const cell = tgt.paras[f3.paraId].text; let n = -1, at3 = -1; do { at3 = cell.indexOf('a', at3 + 1); n++; } while (n < f3.fix.occ);
  const jt = jm.paras[6].text; let m = -1, atj = -1; do { atj = jt.indexOf('a', atj + 1); m++; } while (m < 3);
  check('occurrence counted in the cell', f3.paraId === 7 && atj - (tgt.paras[6].text.length + 1) === at3, JSON.stringify(f3));
}

// ---- Running headers and footers ----
{
  const m = model(['Body text.', 'S/2024/914', '24-12345', 'Page 2']);
  m.paras[1].loc = { area: 'header', table: null }; m.paras[2].loc = { area: 'header', table: null }; m.paras[3].loc = { area: 'footer', table: null };
  m.headerFooters = [{ kind: 'header', type: 'first', section: 0, paraIds: [1] }, { kind: 'header', type: 'default', section: 0, paraIds: [2] }, { kind: 'footer', type: 'default', section: 0, paraIds: [3] }];
  check('body is not a running header', !inRunningHeaderFooter(m, 0));
  check('title page masthead is checked', !inRunningHeaderFooter(m, 1));
  check('running header left out', inRunningHeaderFooter(m, 2));
  check('running footer left out', inRunningHeaderFooter(m, 3));
  check('no paragraph', !inRunningHeaderFooter(m, null));
}

finish();
