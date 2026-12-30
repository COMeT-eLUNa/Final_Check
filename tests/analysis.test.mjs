/**
 * Final Check - the whole analysis of a pair (modules/final-check/analysis.js) on small hand-made documents: what
 * it leaves out (contents, a part left in the original's language) and what it keeps; the links repeated in a
 * paragraph (checks.js linkTimes / linkBalance). SAME FILE in COMeT and in the stand-alone app. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { prepareAnalysis, analysisStaged } from '../modules/final-check/analysis.js';
import { contentsParts } from '../modules/final-check/un-checks.js';
import { linkBalance, linkTimes, paragraphLinks } from '../modules/final-check/checks.js';

suite('analysis');

function model(items) {
  const paras = items.map((it, id) => {
    const t = typeof it === 'string' ? it : (it.t || it.runs.map(r => r.t).join(''));
    const runs = typeof it === 'string' ? [{ t }] : (it.runs || [{ t, link: it.link || null }]);
    return { id, text: t, runs, loc: { area: 'body', table: null }, listPrefix: '' };
  });
  return { paras, blocks: paras.map(p => ({ type: 'p', paraId: p.id })), tables: [], footnotes: [], endnotes: [], headerFooters: [], comments: [], stats: {} };
}
const ON = {};
for (const k of ['paragraphs', 'sentences', 'footnotes', 'tables', 'numbers', 'numformat', 'untranslated', 'hyperlinks', 'symbols', 'docsymbols', 'symlinks', 'masthead', 'romans', 'ordsigns', 'sequence', 'sanctions']) ON[k] = true;
function analyse(s, t, opts) {
  const src = model(s), tgt = model(t);
  const g = analysisStaged(prepareAnalysis(src, tgt), Object.assign({ srcLang: 'en' }, ON, opts));
  const steps = [];
  let r;
  while (!(r = g.next()).done) steps.push(r.value);
  return { steps, issues: r.value.issues, part: r.value.part };
}

{
  const r = analyse(['The meeting was held in document A/79/306.'], ['La reuni\u00f3n figura en el documento A/79/360.']);
  check('every stage reports its progress', r.steps.length > 20 && r.steps.every(s => s.total >= r.steps.length && s.done < s.total && s.label), JSON.stringify(r.steps.slice(-2)));
  check('a changed symbol is found', r.issues.some(i => i.check === 'docsymbols' && i.severity === 'error'), JSON.stringify(r.issues.map(i => i.title)));
  check('each finding has its own id', new Set(r.issues.map(i => i.id)).size === r.issues.length);
  const off = analyse(['The meeting was held in document A/79/306.'], ['La reuni\u00f3n figura en el documento A/79/360.'], { docsymbols: false });
  check('a check switched off says nothing', !off.issues.some(i => i.check === 'docsymbols'));
}
{
  // The contents: page numbers differ by nature.
  const r = analyse(['Contents', 'Introduction\t3', 'Background\t5', 'Findings\t9', 'The Council met on 3 occasions in the year.'],
    ['\u00cdndice', 'Introducci\u00f3n\t4', 'Antecedentes\t7', 'Conclusiones\t12', 'El Consejo se reuni\u00f3 en 4 ocasiones en el a\u00f1o.']);
  check('page numbers of the contents are not figures', !r.issues.some(i => i.tgtParaId >= 1 && i.tgtParaId <= 3), JSON.stringify(r.issues.map(i => [i.title, i.tgtParaId])));
  check('the text after them is still checked', r.issues.some(i => i.check === 'numbers' && i.tgtParaId === 4));
}
{
  // Annexes left in the language of submission: one finding, not one per paragraph.
  const en = [], es = [];
  for (let i = 0; i < 30; i++) { en.push('The Council decided on item number ' + i + ' today.'); es.push('El Consejo decidi\u00f3 sobre el tema n\u00famero ' + i + ' hoy.'); }
  for (let i = 0; i < 25; i++) { const t = 'Annexed text that stays in English with the words of line ' + i + '.'; en.push(t); es.push(t); }
  const r = analyse(en, es);
  const un = r.issues.filter(i => i.check === 'untranslated');
  check('a part left in English is ONE finding', r.part && un.length === 1 && /Not translated from here on: 25/.test(un[0].title), JSON.stringify(un.map(i => i.title)));
}

// ---- The same address several times in a paragraph ----
const L = (t) => ({ t, link: 'https://undocs.org/en/A/79/1' });
{
  const times = (runs) => { const m = model([{ runs }]); return linkTimes(m.paras[0], paragraphLinks(m.paras[0])[0]); };
  check('two stretches with words between', times([L('A/79/1'), { t: ' and again ' }, L('A/79/1')]) === 2);
  check('the same words after a comma: twice', times([L('A/79/1'), { t: ', ' }, L('A/79/1')]) === 2);
  check('one link cut by a space without a link', times([L('A/79/1'), { t: ' ' }, L('(Part II)')]) === 1);
}
{
  const src = model([{ runs: [L('A/79/1'), { t: ' was issued; see also ' }, L('A/79/1'), { t: '.' }] }]);
  const one = model([{ runs: [{ t: 'Se public\u00f3 ' }, L('A/79/1'), { t: '; v\u00e9ase tambi\u00e9n A/79/1.' }] }]);
  const al = { srcToTgt: new Map([[0, 0]]), tgtToSrc: new Map([[0, 0]]) };
  const b = linkBalance(src, one, al);
  check('linked fewer times than the original', b.fewer.length === 1 && b.fewer[0].want === 2 && b.fewer[0].have === 1 && !b.missing.length, JSON.stringify(b));
  check('linked as often: nothing', linkBalance(src, src, al).fewer.length === 0);
}

// ---- What a translation changed (changed.js) ----
{
  const g = (s, t, lang) => analyse([s], [t], { srcLang: lang || 'en' }).issues.filter(i => i.check === 'numbers').map(i => i.title).join('|');
  check('small number changed', g('The Council met on 3 occasions in the year.', 'El Consejo se reuni\u00f3 en cuatro ocasiones en el a\u00f1o.') === 'Small number changed? "3" -> "cuatro"');
  check('small number in words: the same', g('The three pillars and both reports.', 'Los tres pilares y los dos informes.') === '');
  check('month changed', g('It ended in March 2024.', 'Termin\u00f3 en abril de 2024.') === 'Month changed? "March" -> "abril"');
  check('Chinese month changed', g('\u4f1a\u8bae\u4e8e2024\u5e743\u6708\u4e3e\u884c\u3002', 'La reuni\u00f3n se celebr\u00f3 en mayo de 2024.', 'zh') === 'Month changed? "3\u6708" -> "mayo"');
  check('reference changed', g('under article 4, paragraph 4, of the Agreement', 'en virtud del art\u00edculo 5, p\u00e1rrafo 4, del Acuerdo') === 'Reference changed? "4" -> "5"');
  check('articles in a list: the same', g('arts. 4, 5 and 6 of the Covenant', 'arts. 4, 5 y 6 del Pacto') === '');
  check('the same digits, a thousand times more', g('an order on \u20ac2.977 million owed', 'una orden sobre 2.977 millones de euros adeudados') === 'Same digits, another value: "2.977 million" -> "2.977 millones"');
  check('billion and thousand million are the same', g('about 2.977 billion dollars', 'unos 2.977 millones de d\u00f3lares') === '');
}
{
  // A sentence moved to the next paragraph: the figures around explain both.
  const r = analyse(['It had 25 members that year.', 'It had 31 members the next.'], ['Ten\u00eda 31 miembros ese a\u00f1o.', 'Ten\u00eda 25 miembros al siguiente.']);
  check('figures of neighbouring paragraphs exchanged: silent', !r.issues.some(i => /changed/.test(i.title)), JSON.stringify(r.issues.map(i => i.title)));
}
{
  const s = 'The Council decided to keep the matter under review and to ask the Secretary-General for a report on every measure taken by the parties concerned.';
  const full = 'El Consejo decidi\u00f3 mantener el asunto en examen y pedir al Secretario General un informe sobre todas las medidas adoptadas por las partes interesadas.';
  check('a paragraph cut in the middle', analyse([s], [full.slice(0, 74)]).issues.some(i => /unusually short/.test(i.title)));
  check('a whole one is not', !analyse([s], [full]).issues.some(i => /unusually short/.test(i.title)));
}
{
  // A table of data whose last column goes up and down is not a table of contents.
  const m = model(['Chile', '45', 'Peru', '12', 'Cuba', '30', 'Text.']);
  const cells = (a, b) => [{ paraIds: [a] }, { paraIds: [b] }];
  m.tables = [{ idx: 0, rows: [cells(0, 1), cells(2, 3), cells(4, 5)] }];
  check('a table of data is checked', contentsParts(m).tables.length === 0);
}

// ---- Quotation marks after a figure (user's report, 2026-12-30) ----
{
  const q = (s, t) => analyse([s], [t], { brackets: true }).issues.filter(i => i.check === 'brackets' && /quotation/.test(i.title));
  check('a title closed after a year is balanced', q('It published its Science and Technology Macro Trends Report 2025\u20132045, which examined trends.',
    'Public\u00f3 su informe \u201cScience and Technology Macro Trends Report 2025\u20132045\u201d, en el que se examinaron tendencias.').length === 0);
  check('a course closed after a year is balanced', q('RACVIAC held a Course on the Vienna Document 2011.',
    'El RACVIAC celebr\u00f3 un \u201cCurso sobre el Documento de Viena 2011\u201d.').length === 0);
  check('a quotation opened after a figure and a space', q('See report 2025 for details.', 'V\u00e9ase el informe 2025 \u201cTendencias\u201d para m\u00e1s detalles.').length === 0);
  check('coordinates keep their seconds sign', q('The site lies at 32\u00b006\u201918\u201dN.', 'El lugar est\u00e1 en 32\u00b006\u201918\u201dN.').length === 0);
  check('coordinates inside a quotation', q('He wrote \u201cthe site lies at 32\u00b006\u201918\u201dN\u201d in his notes.',
    'Escribi\u00f3 \u201cel lugar est\u00e1 en 32\u00b006\u201918\u201dN\u201d en sus notas.').length === 0);
  const open = q('It published its Macro Trends Report, which examined trends.', 'Public\u00f3 su informe \u201cMacro Trends Report, en el que se examinaron tendencias.');
  check('a quotation left open is still found, said plainly', open.length === 1 && /left open/.test(open[0].message) && /has none of these marks/.test(open[0].message),
    JSON.stringify(open.map(i => i.message)));
  const after = q('It published its Macro Trends Report 2025, which examined trends.', 'Public\u00f3 su informe \u201cMacro Trends Report 2025, en el que se examinaron tendencias.');
  check('a quotation left open before a figure is still found', after.length === 1, JSON.stringify(after.map(i => i.message)));
}

finish();
