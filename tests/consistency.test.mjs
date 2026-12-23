/**
 * modules/final-check/consistency.js and its stage in checks.js - Analyze's two consistency checks (owner's
 * request, 2026-11-16): the same ORIGINAL sentence translated in two ways ("samesrc"), and the same
 * TRANSLATION used for two different originals ("sametgt"). Checks what is reported (one card per variant
 * that is not the main one, at its first place, with the counts), what is not (capitals / punctuation /
 * blanks only, very short texts, a target paragraph two originals map onto), the pairing by sentence and
 * by paragraph, and the issues checks.js builds from them. The texts are invented.
 */

import { suite, check, snap, finish } from './lib/harness.mjs';

const C = await import('../modules/final-check/consistency.js');
const K = await import('../modules/final-check/checks.js');

suite('consistency');

// A model and its alignment, paragraph i of the source <-> paragraph i of the target.
function docs(pairs) {
  const src = { paras: pairs.map((p, i) => ({ id: i, text: p[0] })) };
  const tgt = { paras: pairs.map((p, i) => ({ id: i, text: p[1] })) };
  const srcToTgt = new Map(pairs.map((p, i) => [i, i]));
  const tgtToSrc = new Map(pairs.map((p, i) => [i, i]));
  return { src, tgt, alignment: { srcToTgt, tgtToSrc, footnotePairs: [], tablePairs: [] } };
}

// ---------------------------------------------------------------- keys
check('strictKey: blanks and curly quotes', C.strictKey('  It\u2019s   \u201cdone\u201d ') === 'It\'s "done"');
check('looseKey: no capitals, no punctuation', C.looseKey('El Foro, aprob\u00f3.') === 'elforoaprob\u00f3');

// ---------------------------------------------------------------- pairing
const sent = C.pairUnits('The Forum met. It adopted the report.', 'El Foro se reuni\u00f3. Aprob\u00f3 el informe.');
check('two sentences each side: paired by position', sent.length === 2 && sent[1].srcText === 'It adopted the report.' && sent[1].tgtText === 'Aprob\u00f3 el informe.', JSON.stringify(sent));
const whole = C.pairUnits('The Forum met. It adopted the report.', 'El Foro se reuni\u00f3 y aprob\u00f3 el informe.');
check('sentences that do not pair: the paragraph', whole.length === 1 && whole[0].srcStart === 0, JSON.stringify(whole));
check('an empty side: nothing', C.pairUnits('Something here.', '  ').length === 0);

// ---------------------------------------------------------------- same source, different translation
const A = 'The Committee adopted the draft resolution.';
const A1 = 'El Comit\u00e9 aprob\u00f3 el proyecto de resoluci\u00f3n.';
const A2 = 'El Comit\u00e9 adopt\u00f3 el proyecto de resoluci\u00f3n.';
const d1 = docs([
  [A, A2],                                  // 0: the variant used once, FIRST in the document
  ['Other text that stands alone here.', 'Otro texto que est\u00e1 solo aqu\u00ed.'],
  [A, A1],                                  // 2
  [A, A1],                                  // 3
  [A, A1.toUpperCase().toLowerCase()],      // 4: same translation, only capitals: not a variant
  [A, 'El comit\u00e9 aprob\u00f3 el proyecto de resoluci\u00f3n'],  // 5: capitals and full stop only
  ['Total', 'Total'], ['Total', 'Suma'],    // 6, 7: too short
]);
const f1 = C.findInconsistencies(d1.src, d1.tgt, d1.alignment, { samesrc: true, sametgt: false });
check('one variant is reported', f1.length === 1, JSON.stringify(f1.map(f => [f.kind, f.unit.srcParaId, f.count])));
check('it is the variant used less (main = the most used)', f1[0].unit.tgtParaId === 0 && f1[0].count === 1 && f1[0].main.count === 4 && f1[0].main.unit.tgtParaId === 2, JSON.stringify(f1[0]));
check('the sentence is located in both paragraphs', f1[0].unit.tgtEnd === A2.length && f1[0].unit.srcEnd === A.length);
check('turned off, nothing', C.findInconsistencies(d1.src, d1.tgt, d1.alignment, {}).length === 0);

// A tie: the first in the document is the main one, the other is reported.
const d2 = docs([[A, A1], [A, A2]]);
const f2 = C.findInconsistencies(d2.src, d2.tgt, d2.alignment, { samesrc: true });
check('a tie: the later variant is reported', f2.length === 1 && f2[0].unit.tgtParaId === 1 && f2[0].main.unit.tgtParaId === 0, JSON.stringify(f2));

// Three versions: two cards.
const d3 = docs([[A, A1], [A, A1], [A, A2], [A, 'El Comit\u00e9 hizo suyo el proyecto de resoluci\u00f3n.']]);
const f3 = C.findInconsistencies(d3.src, d3.tgt, d3.alignment, { samesrc: true });
check('three versions: the two that are not the main', f3.length === 2 && f3[0].unit.tgtParaId === 2 && f3[1].unit.tgtParaId === 3, JSON.stringify(f3.map(f => f.unit.tgtParaId)));

// Inside a paragraph of two sentences paired by position.
const d4 = docs([
  ['The Forum met. ' + A, 'El Foro se reuni\u00f3. ' + A1],
  ['Another day. ' + A, 'Otro d\u00eda. ' + A2]
]);
const f4 = C.findInconsistencies(d4.src, d4.tgt, d4.alignment, { samesrc: true });
check('by sentence, inside two paragraphs', f4.length === 1 && f4[0].unit.tgtParaId === 1 && f4[0].unit.srcStart === 'Another day. '.length, JSON.stringify(f4));

// ---------------------------------------------------------------- same translation, different source
const B1 = 'The Council approved the annual budget.';
const B2 = 'The Council reviewed the annual budget.';
const BT = 'El Consejo aprob\u00f3 el presupuesto anual.';
const d5 = docs([
  [B1, BT], [B1, BT], [B2, BT],             // the second original, once
  ['Yes', 'S\u00ed'], ['Of course', 'S\u00ed'],   // too short
  ['Annex I to the report.', 'Anexo I del informe.'], ['ANNEX I TO THE REPORT', 'Anexo I del informe']  // the same original read loosely
]);
const f5 = C.findInconsistencies(d5.src, d5.tgt, d5.alignment, { sametgt: true });
check('the other original is reported', f5.length === 1 && f5[0].kind === 'sametgt' && f5[0].unit.srcParaId === 2 && f5[0].main.count === 2, JSON.stringify(f5));

// Two originals that map onto ONE target paragraph say nothing.
const d6 = docs([[B1, BT], [B2, BT]]);
d6.alignment.srcToTgt.set(1, 0);
check('two originals on one target paragraph: left out', C.findInconsistencies(d6.src, d6.tgt, d6.alignment, { samesrc: true, sametgt: true }).length === 0);

// ---------------------------------------------------------------- the stage of checks.js
const both = docs([[A, A1], [A, A2], [B1, BT], [B2, BT]]);
const issues = K.runChecks(both.src, both.tgt, both.alignment, { samesrc: true, sametgt: true });
check('the issues have their check, title and places', issues.length === 2 &&
  issues[0].check === 'samesrc' && issues[0].title === 'Same source, different translation' &&
  issues[1].check === 'sametgt' && issues[1].tgtParaId === 3 &&
  issues[1].srcSpans[0].start === 0 && issues[1].tgtSpans[0].end === BT.length, JSON.stringify(issues));
check('other checks off: nothing', K.runChecks(both.src, both.tgt, both.alignment, { paragraphs: true }).filter(i => /^same/.test(i.check)).length === 0);
check('a stage label for it', K.CHECK_STAGES.indexOf('Consistency') !== -1);

// ---------------------------------------------------------------- every version, every place (2026-11-16)
check('a finding carries every version, the main one first, and which is its own', f1[0].variants.length === 2 && f1[0].here === 1 &&
  f1[0].variants[0].count === 4 && f1[0].variants[1].count === 1 && f1[0].variants[0].units.map(u => u.tgtParaId).join(',') === '2,3,4,5',
  JSON.stringify(f1[0].variants.map(v => v.units.map(u => u.tgtParaId))));
check('three versions: both cards share the list, each knows its own', f3[0].variants.length === 3 && f3[0].here === 1 && f3[1].here === 2);
const ci = issues[0].consistency;
check('the card data: kind, texts (the translations) and places', ci && ci.kind === 'samesrc' && ci.variants.length === 2 &&
  ci.variants[0].text === A1 && ci.variants[1].text === A2 && ci.variants[1].places[0].tgtParaId === 1 && ci.variants[1].places[0].tgtEnd === A2.length,
  JSON.stringify(ci));
const ct = issues[1].consistency;
check('Same translation: the texts are the originals', ct && ct.kind === 'sametgt' && ct.variants[0].text === B1 && ct.variants[1].text === B2 && ct.here === 1);

snap('issues', issues.map(i => ({ check: i.check, severity: i.severity, title: i.title, message: i.message, sigKey: i.sigKey,
  srcParaId: i.srcParaId, tgtParaId: i.tgtParaId, srcSpans: i.srcSpans, tgtSpans: i.tgtSpans })));
snap('findings', [f1, f3, f4, f5].map(list => list.map(f => ({ kind: f.kind, count: f.count, total: f.total, main: f.main.count,
  at: f.unit.srcParaId + ':' + f.unit.srcStart, mainAt: f.main.unit.srcParaId + ':' + f.main.unit.srcStart }))));
// ---- A document symbol alone facing other words (a header out of place) is not a translation ----
{
  const para = (id, text) => ({ id, text });
  const m = (l) => ({ paras: l.map((t, id) => para(id, t)) });
  const src = m(['A/RES/79/1', 'A/RES/79/1', 'The Pact for the Future']);
  const tgt = m(['A/RES/79/1', 'El Pacto para el Futuro', 'El Pacto para el Futuro']);
  const al = { srcToTgt: new Map([[0, 0], [1, 1], [2, 2]]) };
  check('a symbol alone is left out', C.findInconsistencies(src, tgt, al, { samesrc: true, sametgt: true }).length === 0);
}

finish();
