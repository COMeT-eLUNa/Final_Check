/**
 * Final Check - the checks the app adds (modules/final-check/un-checks.js), on small hand-made documents:
 * document symbols and their links, dates, Roman numerals, the numbering sequence, reference lists, the
 * title page, gap filling; and how a HYPERLINK field code is read (docx-model.js). ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { findSymbols, symbolOfUrl, findDates, romanNumerals, runUnChecks, fillGaps, untranslatedPart, contentsParts, linkSpans, nameBeforeRef, joinTableRows, joinedModel, placeOnCell, reconcileContainers } from '../modules/final-check/un-checks.js';
import { alignModels } from '../modules/final-check/align.js';
import { signsOf } from '../modules/final-check/checks.js';
import { _hyperlinkFieldUrl } from '../modules/final-check/docx-model.js';
import { listFromRows } from '../app/reflists.js';
import { builtinCountryList } from '../app/countries.js';

suite('un-checks');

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
const run = (src, tgt, opts) => runUnChecks(src, tgt, identity(src.paras.length), Object.assign({ srcLang: 'en' }, opts));
const titles = (issues) => issues.map(i => i.title);

// ---- Symbols ----
check('symbol found', findSymbols('see document A/79/306 and S/RES/2719 (2023).').map(s => s.sym).join('|') === 'A/79/306|S/RES/2719 (2023)');
check('no symbol in N/A', findSymbols('N/A, UNDP/UNFPA').length === 0);
check('no symbol inside a URL', findSymbols('https://undocs.org/en/A/79/306').length === 0);
{
  const u = symbolOfUrl('https://undocs.org/es/A/RES/70/1');
  check('undocs url', u && u.sym === 'A/RES/70/1' && u.lang === 'es', JSON.stringify(u));
  const d = symbolOfUrl('https://documents.un.org/api/symbol/access?s=S/2025/1&l=en&t=docx');
  check('documents.un.org url', d && d.sym === 'S/2025/1' && d.lang === 'en', JSON.stringify(d));
  check('other host', symbolOfUrl('https://example.org/A/79/306') === null);
}
{
  const src = model(['The report is contained in document A/79/306.']);
  const ok = run(src, model(['El informe figura en el documento A/79/306.']), { docsymbols: true });
  check('same symbol: nothing', ok.length === 0, JSON.stringify(titles(ok)));
  const bad = run(src, model(['El informe figura en el documento A/79/360.']), { docsymbols: true });
  check('changed symbol: error', bad.some(i => i.severity === 'error'), JSON.stringify(titles(bad)));
}
{
  const src = model([{ t: 'resolution 54/27', link: 'https://undocs.org/en/A/RES/54/27' }]);
  const tgt = model([{ t: 'resolucion 54/27', link: 'https://undocs.org/es/A/HRC/RES/54/27' }]);
  const r = run(src, tgt, { symlinks: true, hyperlinks: true });
  check('link opens another document', r.some(i => /Link opens another document/.test(i.title)), JSON.stringify(titles(r)));
  const tgt2 = model([{ t: 'A/CONF.157/24 (Part I)', link: 'https://undocs.org/es/A/CONF.157/24(PartI)' }]);
  const r2 = run(model([{ t: 'A/CONF.157/24 (Part I)', link: 'https://undocs.org/A/CONF.157/24(PartI)' }]), tgt2, { symlinks: true, hyperlinks: true });
  check('(Part I) is the same document', r2.length === 0, JSON.stringify(titles(r2)));
  const r3 = run(model([{ t: 'A/79/306', link: 'https://undocs.org/en/A/79/306' }]), model([{ t: 'A/79/306', link: 'https://undocs.org/en/A/79/306' }]), { symlinks: true, hyperlinks: true });
  check('Spanish text linking the English version', r3.some(i => /English version/.test(i.title)), JSON.stringify(titles(r3)));
}

// ---- HYPERLINK fields ----
check('field url', _hyperlinkFieldUrl(' HYPERLINK "https://undocs.org/es/A/RES/70/1" ') === 'https://undocs.org/es/A/RES/70/1');
check('field with switches', _hyperlinkFieldUrl('HYPERLINK "https://x.org/a" \\o "tip"') === 'https://x.org/a');
check('field bookmark', _hyperlinkFieldUrl('HYPERLINK \\l "_Toc1"') === '#_Toc1');
check('not a link field', _hyperlinkFieldUrl('PAGE \\* MERGEFORMAT') === null);

// ---- Dates ----
{
  const en = findDates('9 August 2024'), es = findDates('9 de agosto de 2024');
  check('dates en/es', en.length === 1 && es.length === 1 && en[0].d === es[0].d && en[0].m === es[0].m && en[0].y === es[0].y, JSON.stringify([en, es]));
}

// ---- Roman numerals ----
check('roman in a reference', romanNumerals('chapter IV and annex II').length === 2);
check('World War II is not a reference', run(model(['since World War II']), model(['desde la Segunda Guerra Mundial']), { romans: true }).length === 0);

// ---- Numbering sequence ----
{
  const p = (lp, t) => ({ t, lp });
  const src = model([p('1.', 'One.'), p('2.', 'Two.'), p('3.', 'Three.')]);
  const ok = run(src, model([p('1.', 'Uno.'), p('2.', 'Dos.'), p('3.', 'Tres.')]), { sequence: true });
  check('sequence ok', ok.length === 0, JSON.stringify(titles(ok)));
  const bad = run(src, model([p('1.', 'Uno.'), p('3.', 'Dos.'), p('4.', 'Tres.')]), { sequence: true });
  check('translation jump is an error', bad.some(i => i.severity === 'error' && /jumps/.test(i.title)), JSON.stringify(titles(bad)));
  // A list nested in the numbered paragraphs: "7." then "1."-"2." then "8.".
  const nested = model([p('7.', 'Objectives:'), p('1.', 'Close divides;'), p('2.', 'Expand inclusion.'), p('8.', 'Principles.')]);
  const n = run(nested, nested, { sequence: true });
  check('nested list does not break the sequence', n.length === 0, JSON.stringify(titles(n)));
  // A jump the original has too is reported once, on the original.
  const j = model([p('5.', 'A.'), p('8.', 'B.')]);
  const jr = run(j, j, { sequence: true });
  check('mirrored jump: original only', jr.length === 1 && /^Original/.test(jr[0].title), JSON.stringify(titles(jr)));
}

// ---- Reference lists ----
{
  const list = listFromRows([['English', 'Spanish', 'Wrong'], ['Cote d\'Ivoire', 'Cote d\'Ivoire', 'Costa de Marfil']]);
  const lists = [{ name: 'Countries', enabled: true, entries: list.entries }];
  const src = model(['Delegation of Cote d\'Ivoire']);
  const bad = run(src, model(['Delegacion de Costa de Marfil']), { reflists: true, refLists: lists });
  check('wrong form reported', bad.some(i => i.severity === 'error'), JSON.stringify(titles(bad)));
  const ok = run(src, model(['Delegacion de Cote d\'Ivoire']), { reflists: true, refLists: lists });
  check('right form accepted', ok.length === 0, JSON.stringify(titles(ok)));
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

// ---- A part left untranslated (annexes in the language of submission) ----
{
  const en = [], es = [];
  for (let i = 0; i < 30; i++) { en.push('The Council decided on item number ' + i + ' today.'); es.push('El Consejo decidio sobre el tema numero ' + i + ' hoy.'); }
  for (let i = 0; i < 25; i++) { en.push((i + 1) + '.\tAnnexed text that stays in English, line ' + i + '.'); es.push('Annexed text that stays in English, line ' + i + '.'); }
  const part = untranslatedPart(model(en), model(es), identity(55));
  check('untranslated part found (typed label on one side only)', part && part.count === 25 && part.srcFirst === 30, JSON.stringify(part && { c: part.count, f: part.srcFirst }));
  const none = untranslatedPart(model(en.slice(0, 30)), model(es.slice(0, 30)), identity(30));
  check('no untranslated part in a translated document', none === null);
}

// ---- Contents (table of contents) ----
{
  const m = model(['Contents', 'Introduction\t3', 'Background\t5', 'Findings\t9', 'First paragraph of the text.']);
  const c = contentsParts(m);
  check('contents lines found', c.paraIds.has(1) && c.paraIds.has(3) && !c.paraIds.has(4), JSON.stringify([...c.paraIds]));
  const two = contentsParts(model(['See paragraph\t3', 'Text.']));
  check('one line ending in a number is not a contents list', two.paraIds.size === 0);
}

// ---- Links one by one ----
{
  const p = { runs: [{ t: 'S/2022/427', link: 'u1' }, { t: ', para. 30 (see ' }, { t: 'S/2022/427', link: 'u1' }, { t: ')' }] };
  const l = linkSpans(p);
  check('same address twice = two links', l.length === 2 && l[0].text === 'S/2022/427' && l[1].start === 26, JSON.stringify(l));
}

// ---- The built-in list of Member States ----
{
  const L = builtinCountryList(true);
  check('built-in list: 195 States, each with a Spanish form', L.entries.length === 195 && L.entries.every(e => e.es.length && e.terms.en), String(L.entries.length));
  const lists = [L];
  const go = (lang, s, t) => titles(run(model(s), model(t), { srcLang: lang, reflists: true, refLists: lists }).filter(i => i.check === 'reflists'));
  check('wrong Spanish form reported once', go('en', ['Turkey and New Zealand.'], ['Turqu\u00eda y Nueva Zelandia.']).join('|') === 'Non-standard form: "Turqu\u00eda" -> "T\u00fcrkiye"');
  check('Russian declined name found', go('ru', ['\u0414\u0435\u043b\u0435\u0433\u0430\u0446\u0438\u044f \u0420\u043e\u0441\u0441\u0438\u0439\u0441\u043a\u043e\u0439 \u0424\u0435\u0434\u0435\u0440\u0430\u0446\u0438\u0438.'], ['La delegaci\u00f3n de Rusia.']).length === 1);
  check('Russian common words are not short country names', go('ru', ['\u043f\u0435\u0440\u0435\u0434 \u0442\u0435\u043c, \u0441\u0430\u043c\u043e \u0441\u043e\u0431\u043e\u0439.'], ['Antes de eso.']).length === 0);
  check('Chinese "developing countries" is not China', go('zh', ['\u53d1\u5c55\u4e2d\u56fd\u5bb6\u548c\u6492\u54c8\u62c9\u4ee5\u5357\u975e\u6d32'], ['Los pa\u00edses en desarrollo y \u00c1frica Subsahariana']).length === 0);
  check('name kept in the original and adjective accepted', go('en', ['The General Electric Company of Libya.', 'Fuel smuggled out of Libya.'], ['La General Electric Company of Libya.', 'El combustible libio de contrabando.']).length === 0);
  check('Chinese name before a noun is not checked', go('zh', ['\u5229\u6bd4\u4e9a\u6295\u8d44\u5c40\u548c\u5317\u7231\u5c14\u5170\u3002'], ['La Libyan Investment Authority y el Reino Unido.']).length === 0);
  check('Chinese name as a noun is checked', go('zh', ['\u4ed6\u4eec\u5728\u5229\u6bd4\u4e9a\u3002'], ['Estaban en Tr\u00edpoli.']).length === 1);
  check('Arabic Islamic Maghreb is not Morocco', go('ar', ['\u062a\u0646\u0638\u064a\u0645 \u0627\u0644\u0642\u0627\u0639\u062f\u0629 \u0641\u064a \u0628\u0644\u0627\u062f \u0627\u0644\u0645\u063a\u0631\u0628 \u0627\u0644\u0625\u0633\u0644\u0627\u0645\u064a'], ['Al-Qaida en el Magreb Isl\u00e1mico']).length === 0);
  check('article left out after "de" accepted', go('en', ['The El Salvador triangle.'], ['El tri\u00e1ngulo del Salvador.']).length === 0);
  check('English adjective of a name kept in English accepted', go('ar', ['\u0645\u062d\u0641\u0638\u0629 \u0644\u064a\u0628\u064a\u0627 \u0623\u0641\u0631\u064a\u0642\u064a\u0627 \u0644\u0644\u0627\u0633\u062a\u062b\u0645\u0627\u0631'], ['Libyan Africa Investment Portfolio']).length === 0);
}

// ---- Names on sanctions lists ----
{
  const t = 'B.\tAbd Al-Rahman Salim Ibrahim Al-Milad (LYi.026) was seen.';
  check('name before a sanctions reference', nameBeforeRef(t, t.indexOf('LYi')) === 'Abd Al-Rahman Salim Ibrahim Al-Milad', nameBeforeRef(t, t.indexOf('LYi')));
  const g = (s, tt) => titles(run(model([s]), model([tt]), { sanctions: true }));
  check('sanctions reference missing', g('Mutassim Qadhafi (LYi.014) travelled.', 'Mutassim Qadhafi viajo.').join('|') === 'Sanctions reference missing: "LYi.014" (Mutassim Qadhafi)');
  check('person name spelled otherwise', /written differently/.test(g('Mutassim Qadhafi (LYi.014) travelled.', 'Mutasim Gadafi (LYi.014) viajo.').join('|')));
  check('entity name translated is fine', g('Al-Qaida in the Islamic Maghreb (QDe.014) acted.', 'Al-Qaida en el Magreb Islamico (QDe.014) actuo.').length === 0);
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
  reconcileContainers(src, tgt, al);
  const joins = joinTableRows(src, tgt, al);
  check('each row joined to its paragraph', joins.map(j => j.ids.join('+') + '>' + j.other).join(' ') === '2+3>2 4+5>3 6+7>4', JSON.stringify(joins));
  check('the text cell points to the paragraph', al.tgtToSrc.get(5) === 3 && al.srcToTgt.get(3) === 4);
  const jm = joinedModel(tgt, joins, 'tgt');
  check('joined row read as one paragraph', jm.paras[2].text === 'Recomendaci\u00f3n 1.\tIncluir un criterio de designaci\u00f3n adicional para los grupos armados.' && jm.paras[2].runs.length === 3 && tgt.paras[2].text === 'Recomendaci\u00f3n 1.');
  const at = jm.paras[4].text.indexOf('2017');
  const pl = placeOnCell(tgt, joins, 'tgt', 4, [{ start: at, end: at + 4 }]);
  check('finding placed on the cell of its span', pl.paraId === 5 && tgt.paras[5].text.slice(pl.spans[0].start, pl.spans[0].end) === '2017', JSON.stringify(pl));
  check('whole-paragraph finding on the longest cell', placeOnCell(tgt, joins, 'tgt', 6, null).paraId === 7);
  check('other paragraphs untouched', placeOnCell(tgt, joins, 'tgt', 1, null).paraId === 1);
}

// ---- Empty paragraphs do not shift the alignment; the forms of a tick are one sign ----
{
  const src = model(['Letter', '(Signed) Jelena Plamenac', 'Coordinator', '', '(Signed) Georg Kerschischnig', 'Expert', '', '(Signed) Ilyas Oussedik', 'Expert', '', 'Final report of the Panel of Experts']);
  const tgt = model(['Carta', '(Firmado) Jelena Plamenac', 'Coordinadora', '(Firmado) Georg Kerschischnig', 'Experto', '(Firmado) Ilyas Oussedik', 'Experto', 'Informe final del Grupo de Expertos']);
  const al = alignModels(src, tgt);
  check('names paired with names despite the empty lines', al.srcToTgt.get(4) === 3 && al.srcToTgt.get(7) === 5 && al.srcToTgt.get(10) === 7, JSON.stringify([...al.srcToTgt]));
  check('empty paragraphs left alone', al.srcToTgt.get(3) === null);
  const t = signsOf('a \u221a b \u2714 c \u2713');
  check('tick forms counted as one sign', t.size === 1 && t.get('\u2713').length === 3);
}

finish();
