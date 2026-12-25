/**
 * Final Check - files laid out differently (modules/final-check/reading-order.js): rows split or joined, paragraphs
 * split or joined, a table written as paragraphs, rows in another order; and the omissions in the middle of all that,
 * which must still be reported. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { prepareAnalysis, analysisStaged } from '../modules/final-check/analysis.js';

suite('reading-order');

/** Items: a text, or { rows: [[cell, ...], ...] } with a cell being a text or a list of texts. */
function model(items) {
  const m = { paras: [], blocks: [], tables: [], footnotes: [], endnotes: [], headerFooters: [], comments: [], stats: {} };
  const para = (t, loc) => { m.paras.push({ id: m.paras.length, text: t, runs: [{ t }], loc, listPrefix: '', fnRefs: [], enRefs: [] }); return m.paras.length - 1; };
  for (const it of items) {
    if (it.rows) {
      const idx = m.tables.length;
      m.tables.push({ idx, rows: it.rows.map((r, row) => r.map((c, col) => ({ paraIds: [].concat(c).map(x => para(x, { area: 'body', table: idx, row, col })) }))) });
      m.blocks.push({ type: 'table', tIdx: idx });
    } else m.blocks.push({ type: 'p', paraId: para(it, { area: 'body', table: null }) });
  }
  return m;
}
function run(s, t, opts) {
  const S = model(s), T = model(t), ctx = prepareAnalysis(S, T);
  const g = analysisStaged(ctx, Object.assign({ srcLang: 'en', paragraphs: true, tables: true, sentences: true, numbers: true }, opts));
  let r;
  while (!(r = g.next()).done);
  const idS = (x) => S.paras.findIndex(p => p.text.indexOf(x) !== -1), idT = (x) => T.paras.findIndex(p => p.text.indexOf(x) !== -1);
  return {
    issues: r.value.issues, joins: ctx.joins, al: ctx.alignment,
    pair: (a, b) => ctx.alignment.srcToTgt.get(idS(a)) === idT(b) || ctx.alignment.tgtToSrc.get(idT(b)) === idS(a),
    alone: (a) => ctx.alignment.srcToTgt.get(idS(a)) === null
  };
}
const titles = (r) => r.issues.map(i => i.title).join(' | ');

const PRE_EN = ['Provisional programme of work', 'The Commission will meet from 8 to 19 March 2027 at Headquarters.', 'Documents are listed in E/CN.6/2027/1.', 'The programme is subject to change.'];
const PRE_ES = ['Programa de trabajo provisional', 'La Comisi\u00f3n se reunir\u00e1 del 8 al 19 de marzo de 2027 en la Sede.', 'Los documentos figuran en E/CN.6/2027/1.', 'El programa est\u00e1 sujeto a cambios.'];

// ---- One row of the original is several rows of the translation ----
const EN = [...PRE_EN, { rows: [
  ['Date', 'Item', 'Programme'],
  ['Monday, 8 March', '1', ['Opening of the session', 'Election of officers of the seventy-first session', 'Adoption of the agenda contained in E/CN.6/2027/1']],
  ['Tuesday, 9 March', '3', ['Ministerial round table on item 3', 'General discussion on document E/CN.6/2027/3']],
  ['Friday, 19 March', '7', ['Report of the Commission in E/CN.6/2027/L.1', 'Closure of the session']]
] }, 'The list of speakers closes on 5 March 2027.'];
const ES_ROWS = [
  ['Fecha', 'Tema', 'Programa'],
  ['Lunes 8 de marzo', '1', 'Apertura del per\u00edodo de sesiones'],
  ['', '', 'Elecci\u00f3n de la Mesa del 71\u00ba per\u00edodo de sesiones'],
  ['', '', 'Aprobaci\u00f3n del programa que figura en E/CN.6/2027/1'],
  ['Martes 9 de marzo', '3', 'Mesa redonda ministerial sobre el tema 3'],
  ['', '', 'Deliberaci\u00f3n general sobre el documento E/CN.6/2027/3'],
  ['Viernes 19 de marzo', '7', 'Informe de la Comisi\u00f3n en E/CN.6/2027/L.1'],
  ['', '', 'Clausura del per\u00edodo de sesiones']
];
const END_ES = 'La lista de oradores se cierra el 5 de marzo de 2027.';
{
  const r = run(EN, [...PRE_ES, { rows: ES_ROWS }, END_ES]);
  check('split rows: no finding', r.issues.length === 0, titles(r));
  check('each paragraph with its own', r.pair('Election of officers', 'Elecci\u00f3n de la Mesa') && r.pair('Closure', 'Clausura') && r.pair('General discussion', 'Deliberaci\u00f3n general'));
  const back = run([...PRE_ES, { rows: ES_ROWS }, END_ES], EN, { numbers: false });
  check('and the other way round', !/counterpart|Empty/.test(titles(back)), titles(back));
}
// ---- ... and an omission among them is still said ----
for (const [name, k, en] of [['Election', 2, 'Election of officers'], ['General discussion', 5, 'General discussion'], ['Report', 6, null]]) {
  const rows = ES_ROWS.map(x => x.slice());
  if (en) rows.splice(k, 1); else rows[k] = [rows[k][0], rows[k][1], ''];
  const r = run(EN, [...PRE_ES, { rows }, END_ES]);
  check('omission among split rows: ' + name, r.issues.some(i => /no target counterpart|Empty paragraph|no counterpart in the target|Different structure/.test(i.title)), titles(r));
}
// ---- A table written as paragraphs ----
{
  const flat = ES_ROWS.flatMap(x => x.filter(Boolean));
  const r = run(EN, [...PRE_ES, ...flat, END_ES]);
  check('table as paragraphs: no finding', r.issues.length === 0, titles(r));
}

// ---- Paragraphs joined and split ----
const P = [
  ['The Committee considered the report of the Secretary-General (A/79/306) at its 14th meeting.', 'La Comisi\u00f3n examin\u00f3 el informe del Secretario General (A/79/306) en su 14\u00aa sesi\u00f3n.'],
  ['It took note of the 25 recommendations contained in the annex to that report.', 'Tom\u00f3 nota de las 25 recomendaciones que figuran en el anexo de ese informe.'],
  ['The representative of Belgium made a statement on behalf of 27 States members of the European Union.', 'El representante de B\u00e9lgica formul\u00f3 una declaraci\u00f3n en nombre de los 27 Estados miembros de la Uni\u00f3n Europea.'],
  ['The Committee decided to resume its consideration of the matter in 2028.', 'La Comisi\u00f3n decidi\u00f3 reanudar su examen de la cuesti\u00f3n en 2028.'],
  ['The estimated cost amounts to $4,500 for the biennium.', 'El costo estimado asciende a 4.500 d\u00f3lares para el bienio.'],
  ['Consultations were held on 12 May with the regional commissions.', 'El 12 de mayo se celebraron consultas con las comisiones regionales.'],
  ['The meeting rose at 6.15 p.m. after the adoption of resolution 79/12.', 'La sesi\u00f3n se levant\u00f3 a las 18.15 horas tras aprobarse la resoluci\u00f3n 79/12.']
];
const en = P.map(x => x[0]), es = P.map(x => x[1]);
{
  const j = run(en, [es[0], es[1] + ' ' + es[2], ...es.slice(3)]);
  check('two joined in one: no finding', j.issues.length === 0, titles(j));
  check('read as one paragraph', j.joins.length === 1 && j.joins[0].side === 'src' && j.joins[0].ids.join() === '1,2', JSON.stringify(j.joins));
  const s = run([en[0], en[1] + ' ' + en[2], ...en.slice(3)], es);
  check('one split in two: no finding', s.issues.length === 0, titles(s));
  check('read as one paragraph, the other way', s.joins.length === 1 && s.joins[0].side === 'tgt', JSON.stringify(s.joins));
  const w = run(en, [es[0], es[1] + ' ' + es[2].replace('27', '28'), ...es.slice(3)]);
  check('a figure changed in the joined text is said', /27/.test(titles(w)), titles(w));
  for (let k = 0; k < es.length; k++) {
    const r = run(en, es.filter((_, x) => x !== k));
    check('omission of paragraph ' + (k + 1), r.issues.some(i => /no target counterpart/.test(i.title) && i.srcParaId === k), titles(r));
  }
}

// ---- Rows in another order ----
{
  const C = [['Belgium', 'B\u00e9lgica', '12.5'], ['Egypt', 'Egipto', '7.1'], ['France', 'Francia', '45.2'], ['Germany', 'Alemania', '61.9'], ['Italy', 'Italia', '31.4'], ['Switzerland', 'Suiza', '11.3'], ['United States', 'Estados Unidos', '220.8']];
  const s = [...PRE_EN, { rows: [['State', 'Amount']].concat(C.map(x => [x[0], x[2]])) }];
  const t = [...PRE_ES, { rows: [['Estado', 'Monto']].concat(C.slice().sort((a, b) => (a[1] < b[1] ? -1 : 1)).map(x => [x[1], x[2].replace('.', ',')])) }];
  const r = run(s, t);
  check('countries sorted in each language', C.every(x => r.pair(x[0], x[1])), JSON.stringify([...r.al.srcToTgt]));
  check('said once', r.issues.length === 1 && /rows in another order/.test(r.issues[0].title), titles(r));
}

// ---- The same structure: nothing is touched ----
{
  const r = run(en, es);
  check('same structure untouched', !r.joins.length && !(r.al.stretches || []).length && r.issues.length === 0, titles(r));
}

finish();
