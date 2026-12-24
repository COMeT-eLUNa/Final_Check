/**
 * Final Check - what the trial round corrected (2026-12-24, E/CN.6/2027/1/Add.1): floating notes paired by what they
 * say, several times sharing one "horas", "siglo XXI", days of the week, calls of table notes. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { alignModels } from '../modules/final-check/align.js';
import { prepareAnalysis, analysisStaged } from '../modules/final-check/analysis.js';
import { checkFormatting } from '../core/number-format-es.js';
import { weekdaysOf } from '../modules/final-check/changed.js';
import { raisedLetters } from '../modules/final-check/table-notes.js';

suite('trial-round');

/** Items: a text; { t, frame }; { runs }; or { rows: [[cell, ...], ...] }, a cell being a list of texts / { runs }. */
function model(items) {
  const m = { paras: [], blocks: [], tables: [], footnotes: [], endnotes: [], headerFooters: [], comments: [], stats: {} };
  const para = (it, loc) => {
    const runs = it.runs || [{ t: typeof it === 'string' ? it : it.t }];
    const p = { id: m.paras.length, text: runs.map(r => r.t).join(''), runs, loc, listPrefix: '' };
    if (it.frame) p.frame = { bottom: true };
    m.paras.push(p);
    return p.id;
  };
  for (const it of items) {
    if (it.rows) {
      const idx = m.tables.length;
      m.tables.push({ idx, rows: it.rows.map((r, row) => r.map((c, col) => ({ paraIds: c.map(x => para(x, { area: 'body', table: idx, row, col })) }))) });
      m.blocks.push({ type: 'table', tIdx: idx });
    } else m.blocks.push({ type: 'p', paraId: para(it, { area: 'body', table: null }) });
  }
  return m;
}
function analyse(s, t, opts) {
  const g = analysisStaged(prepareAnalysis(model(s), model(t)), Object.assign({ srcLang: 'en', numbers: true, numformat: true, footnotes: true, docsymbols: true, samesrc: true, sametgt: true }, opts));
  let r;
  while (!(r = g.next()).done);
  return r.value.issues;
}
const titles = (l) => l.map(i => i.title).join(' | ');

// ---- Floating notes ----
{
  const NOTE = { t: '* E/CN.6/2027/1.', frame: true };
  const s = ['Commission on the Status of Women', 'New York, 8\u201319 March 2027', NOTE, 'Item 2 of the provisional agenda*', 'Adoption of the agenda and other organizational matters', 'Proposed organization of work', 'The Commission will meet twice.'];
  const t = ['Comisi\u00f3n de la Condici\u00f3n Jur\u00eddica y Social de la Mujer', 'Nueva York, 8 a 19 de marzo de 2027', 'Tema 2 del programa provisional*', 'Aprobaci\u00f3n del programa y otras cuestiones de organizaci\u00f3n', 'Propuesta de organizaci\u00f3n de los trabajos', NOTE, 'La Comisi\u00f3n se reunir\u00e1 dos veces.'];
  const al = alignModels(model(s), model(t));
  check('note with note, and nothing around shifts', [0, 1, 2, 3, 4, 5, 6].map(i => al.srcToTgt.get(i)).join(',') === '0,1,5,2,3,4,6', JSON.stringify([...al.srcToTgt]));
  check('no finding', analyse(s, t).length === 0, titles(analyse(s, t)));
  const lone = alignModels(model(s), model(t.map(x => (x === NOTE ? NOTE.t : x))));
  check('floating on one side only: aligned as before', [...lone.srcToTgt.values()].filter(v => v !== null).length >= 5);
  const two = [{ t: '* A/79/150.', frame: true }, { t: '** A/79/200.', frame: true }];
  const al2 = alignModels(model(['One', two[0], two[1]]), model([two[1], 'Uno', two[0]]));
  check('two notes in another order', al2.srcToTgt.get(1) === 2 && al2.srcToTgt.get(2) === 0, JSON.stringify([...al2.srcToTgt]));
}

// ---- Times sharing one "horas" ----
{
  const f = (s, t) => { const r = checkFormatting(s, t); return (r && r.message) || ''; };
  check('10.00 a 13.00 horas', f('10 a.m.\u20131 p.m.', '10.00 a 13.00 horas') === '');
  check('de las 10.00 a las 13.00 horas', f('from 10 a.m. to 1 p.m.', 'de las 10.00 a las 13.00 horas') === '');
  check('three times', f('at 10 a.m., 12.30 p.m. and 3 p.m.', 'a las 10.00, 12.30 y 15.00 horas') === '');
  check('a wrong hour is still said', /expected "10\.00/.test(f('10 a.m.\u20131 p.m.', '11.00 a 13.00 horas')));
  check('without "horas" it is still said', /expected "10\.00/.test(f('10 a.m.', 'a las 10.00 en punto')));
}

// ---- Centuries ----
{
  const n = (s, t) => titles(analyse([s], [t]));
  check('twenty-first century = siglo XXI', n('Peace for the twenty-first century', 'Paz para el siglo XXI') === '');
  check('two centuries', n('In the nineteenth and twentieth centuries.', 'En los siglos XIX y XX.') === '');
  check('another century is said', /twent/.test(n('Peace for the twenty-first century', 'Paz para el siglo XX')), n('Peace for the twenty-first century', 'Paz para el siglo XX'));
}

// ---- Days of the week ----
{
  const d = (s, t, lang) => analyse([s], [t], { srcLang: lang || 'en' }).filter(i => /^Day of the week/.test(i.title));
  const w = d('The deadline is 1 p.m. on Wednesday, 10 March 2027.', 'El plazo vence el martes 10 de marzo de 2027 a las 13.00 horas.');
  check('Wednesday -> martes, with the calendar', w.length === 1 && /That date is a Wednesday/.test(w[0].message), JSON.stringify(w));
  check('the same day', d('On Wednesday, 10 March 2027.', 'El mi\u00e9rcoles 10 de marzo de 2027.').length === 0);
  check('French', d('Le mercredi 10 mars 2027.', 'El martes 10 de marzo de 2027.', 'fr').length === 1);
  check('Russian', d('\u0412 \u0441\u0440\u0435\u0434\u0443, 10 \u043c\u0430\u0440\u0442\u0430 2027 \u0433\u043e\u0434\u0430.', 'El martes 10 de marzo de 2027.', 'ru').length === 1);
  check('Chinese', d('2027\u5e743\u670810\u65e5\u661f\u671f\u4e09', 'El martes 10 de marzo de 2027.', 'zh').length === 1);
  check('Arabic', d('\u064a\u0648\u0645 \u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621 10 \u0622\u0630\u0627\u0631 2027', 'El martes 10 de marzo de 2027.', 'ar').length === 1);
  check('Russian environment is no Wednesday', weekdaysOf('\u043e\u0445\u0440\u0430\u043d\u0430 \u043e\u043a\u0440\u0443\u0436\u0430\u044e\u0449\u0435\u0439 \u0441\u0440\u0435\u0434\u044b', 'ru').length === 0);
  check('Arabic "the two" is no Monday', weekdaysOf('\u0627\u0644\u0627\u062b\u0646\u064a\u0646 \u0645\u0639\u0627', 'ar').length === 0);
}

// ---- Calls of table notes ----
{
  const up = (a, b, c) => ({ runs: [{ t: a }, { t: b, sup: true }, { t: c || '' }] });
  const note = (l, t) => ({ runs: [{ t: l, sup: true }, { t: ' ' + t }] });
  const s = [{ rows: [[['Time'], ['Programme']], [['10 a.m.'], ['Opening statements', up('General discussion', 'a')]]] }, note('a', 'The deadline for registration is near.')];
  const T = (x) => [{ rows: [[['Hora'], ['Programa']], [['10.00 horas'], ['Declaraciones de apertura']], [[''], [x]]] }, note('a', 'El plazo para inscribirse vence pronto.')];
  const calls = (a, b) => analyse(a, b).filter(i => /^Table note call/.test(i.title));
  check('lost call', calls(s, T('Deliberaci\u00f3n general')).length === 1);
  check('call in another row of the table', calls(s, T(up('Deliberaci\u00f3n general', 'a'))).length === 0);
  check('no note, no call', calls([s[0]], [T('Deliberaci\u00f3n general')[0]]).length === 0);
  const lost = calls([up('Table 1: Costs', 'a'), note('a', 'In dollars of 2026.')], ['Cuadro 1: Gastos', note('a', 'En d\u00f3lares de 2026.')]);
  check('call of a title', lost.length === 1 && lost[0].tgtParaId === 0, JSON.stringify(lost));
  check('ordinals are no calls', raisedLetters({ text: 'el 71o per\u00edodo', runs: [{ t: 'el 71' }, { t: 'o', sup: true }, { t: ' per\u00edodo' }] }).length === 0);
  check('a figure alone calls a note', raisedLetters({ text: '1 234a', runs: [{ t: '1 234' }, { t: 'a', sup: true }] }).length === 1);
  check('raised words are no calls', raisedLetters({ text: '5th', runs: [{ t: '5' }, { t: 'th', sup: true }] }).length === 0);
}

finish();
