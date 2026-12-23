/**
 * Final Check - what only the app has: the reference lists (app/reflists.js) and the built-in list of Member
 * States (app/countries.js), and how a HYPERLINK field code is read. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { runUnChecks } from '../modules/final-check/un-checks.js';
import { alignModels } from '../modules/final-check/align.js';
import { signsOf } from '../modules/final-check/checks.js';
import { _hyperlinkFieldUrl } from '../modules/final-check/docx-model.js';
import { listFromRows } from '../app/reflists.js';
import { builtinCountryList } from '../app/countries.js';

suite('app-lists');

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

// ---- HYPERLINK fields ----
check('field url', _hyperlinkFieldUrl(' HYPERLINK "https://undocs.org/es/A/RES/70/1" ') === 'https://undocs.org/es/A/RES/70/1');
check('field with switches', _hyperlinkFieldUrl('HYPERLINK "https://x.org/a" \\o "tip"') === 'https://x.org/a');
check('field bookmark', _hyperlinkFieldUrl('HYPERLINK \\l "_Toc1"') === '#_Toc1');
check('not a link field', _hyperlinkFieldUrl('PAGE \\* MERGEFORMAT') === null);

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

// ---- The built-in list of Member States ----
{
  const L = builtinCountryList(true);
  check('built-in list: 195 States, each with a Spanish form', L.entries.length === 195 && L.entries.every(e => e.es.length && e.terms.en), String(L.entries.length));
  const lists = [L];
  const go = (lang, s, t) => titles(run(model(s), model(t), { srcLang: lang, reflists: true, refLists: lists }).filter(i => i.check === 'reflists'));
  check('wrong Spanish form reported once', go('en', ['Turkey and New Zealand.'], ['Turqu\u00eda y Nueva Zelandia.']).join('|') === 'Non-standard form: "Turqu\u00eda" -> "T\u00fcrkiye"');
  check('Russian declined name found', go('ru', ['\u0414\u0435\u043b\u0435\u0433\u0430\u0446\u0438\u044f \u0420\u043e\u0441\u0441\u0438\u0439\u0441\u043a\u043e\u0439 \u0424\u0435\u0434\u0435\u0440\u0430\u0446\u0438\u0438.'], ['La delegaci\u00f3n de Rusia.']).length === 1);
  check('Russian cargo is not Georgia, declined Georgia is found', go('ru', ['\u0413\u0440\u0443\u0437 \u0438 \u0413\u0440\u0443\u0437\u044b.'], ['La carga.']).length === 0 && go('ru', ['\u0412 \u0413\u0440\u0443\u0437\u0438\u0438 \u0438 \u0441 \u0413\u0440\u0443\u0437\u0438\u0435\u0439.'], ['En Tiflis.']).length === 1);
  check('Russian common words are not short country names', go('ru', ['\u043f\u0435\u0440\u0435\u0434 \u0442\u0435\u043c, \u0441\u0430\u043c\u043e \u0441\u043e\u0431\u043e\u0439.'], ['Antes de eso.']).length === 0);
  check('Chinese "developing countries" is not China', go('zh', ['\u53d1\u5c55\u4e2d\u56fd\u5bb6\u548c\u6492\u54c8\u62c9\u4ee5\u5357\u975e\u6d32'], ['Los pa\u00edses en desarrollo y \u00c1frica Subsahariana']).length === 0);
  check('name kept in the original and adjective accepted', go('en', ['The General Electric Company of Libya.', 'Fuel smuggled out of Libya.'], ['La General Electric Company of Libya.', 'El combustible libio de contrabando.']).length === 0);
  check('Chinese name before a noun is not checked', go('zh', ['\u5229\u6bd4\u4e9a\u6295\u8d44\u5c40\u548c\u5317\u7231\u5c14\u5170\u3002'], ['La Libyan Investment Authority y el Reino Unido.']).length === 0);
  check('Chinese name as a noun is checked', go('zh', ['\u4ed6\u4eec\u5728\u5229\u6bd4\u4e9a\u3002'], ['Estaban en Tr\u00edpoli.']).length === 1);
  check('Arabic Islamic Maghreb is not Morocco', go('ar', ['\u062a\u0646\u0638\u064a\u0645 \u0627\u0644\u0642\u0627\u0639\u062f\u0629 \u0641\u064a \u0628\u0644\u0627\u062f \u0627\u0644\u0645\u063a\u0631\u0628 \u0627\u0644\u0625\u0633\u0644\u0627\u0645\u064a'], ['Al-Qaida en el Magreb Isl\u00e1mico']).length === 0);
  check('article left out after "de" accepted', go('en', ['The El Salvador triangle.'], ['El tri\u00e1ngulo del Salvador.']).length === 0);
  check('English adjective of a name kept in English accepted', go('ar', ['\u0645\u062d\u0641\u0638\u0629 \u0644\u064a\u0628\u064a\u0627 \u0623\u0641\u0631\u064a\u0642\u064a\u0627 \u0644\u0644\u0627\u0633\u062a\u062b\u0645\u0627\u0631'], ['Libyan Africa Investment Portfolio']).length === 0);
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
