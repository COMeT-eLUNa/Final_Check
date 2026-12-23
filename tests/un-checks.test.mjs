/**
 * Final Check - the checks for UN documents (modules/final-check/un-checks.js), on small hand-made documents:
 * document symbols and their links, dates, Roman numerals, the numbering sequence, reference lists, contents,
 * a part left untranslated, sanctions references. SAME FILE in COMeT and in the stand-alone app. ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { findSymbols, symbolOfUrl, findDates, romanNumerals, runUnChecks, untranslatedPart, contentsParts, linkSpans, nameBeforeRef } from '../modules/final-check/un-checks.js';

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
  const lists = [{ name: 'Countries', enabled: true, entries: [{ terms: { en: ['Cote d\'Ivoire'] }, es: ['Cote d\'Ivoire'], wrong: ['Costa de Marfil'] }] }];
  const src = model(['Delegation of Cote d\'Ivoire']);
  const bad = run(src, model(['Delegacion de Costa de Marfil']), { reflists: true, refLists: lists });
  check('wrong form reported', bad.some(i => i.severity === 'error'), JSON.stringify(titles(bad)));
  const ok = run(src, model(['Delegacion de Cote d\'Ivoire']), { reflists: true, refLists: lists });
  check('right form accepted', ok.length === 0, JSON.stringify(titles(ok)));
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

// ---- Names on sanctions lists ----
{
  const t = 'B.\tAbd Al-Rahman Salim Ibrahim Al-Milad (LYi.026) was seen.';
  check('name before a sanctions reference', nameBeforeRef(t, t.indexOf('LYi')) === 'Abd Al-Rahman Salim Ibrahim Al-Milad', nameBeforeRef(t, t.indexOf('LYi')));
  const g = (s, tt) => titles(run(model([s]), model([tt]), { sanctions: true }));
  check('sanctions reference missing', g('Mutassim Qadhafi (LYi.014) travelled.', 'Mutassim Qadhafi viajo.').join('|') === 'Sanctions reference missing: "LYi.014" (Mutassim Qadhafi)');
  check('person name spelled otherwise', /written differently/.test(g('Mutassim Qadhafi (LYi.014) travelled.', 'Mutasim Gadafi (LYi.014) viajo.').join('|')));
  check('entity name translated is fine', g('Al-Qaida in the Islamic Maghreb (QDe.014) acted.', 'Al-Qaida en el Magreb Islamico (QDe.014) actuo.').length === 0);
}

finish();
