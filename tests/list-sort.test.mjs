/**
 * modules/final-check/list-sort.js - putting an enumeration of ONE paragraph in Spanish alphabetical order
 * (user's request, 2026-11-16). Checks what is a list and what is not, the order (articles aside, acronyms
 * as written, accents and capitals aside), what moves with each item (article, brackets, note calls), the
 * final conjunction (y/e, o/u), compound names whose "y" does not cut, a lead before a colon and the final
 * full stop. Texts invented or after the case the user showed.
 */

import { suite, check, snap, finish } from './lib/harness.mjs';

const L = await import('../modules/final-check/list-sort.js');

suite('list-sort');

const sorted = (t, lang) => { const r = L.sortList(t, lang); return r ? r.text : null; };

// The case of the screenshot, in Spanish.
const SHOT = 'OIEA, OACI, PNUD, UNESCO (proyecto), UNICEF, UNRWA (proyecto), Secretar\u00eda de las Naciones Unidas (que abarca el ITC, la UNCTAD, el PNUMA, ONU-H\u00e1bitat y la UNODC) y OMPI';
const s1 = sorted(SHOT);
check('the screenshot: sorted, the bracket kept whole', s1 === 'OACI, OIEA, OMPI, PNUD, Secretar\u00eda de las Naciones Unidas (que abarca el ITC, la UNCTAD, el PNUMA, ONU-H\u00e1bitat y la UNODC), UNESCO (proyecto), UNICEF y UNRWA (proyecto)', s1);
check('the screenshot: 8 items', L.analyzeList(SHOT).items.length === 8);

// Countries with their articles: ordered by the name, each keeping its article; y -> e before /i/.
check('articles aside', sorted('el Brasil, la Argentina, Chile y el Ecuador') === 'la Argentina, el Brasil, Chile y el Ecuador');
check('y -> e before Indonesia', sorted('Indonesia, Chile y el Brasil') === 'el Brasil, Chile e Indonesia');
check('e -> y when the new last item does not need it', sorted('Chile, Brasil e Indonesia') === 'Brasil, Chile e Indonesia' &&
  sorted('Indonesia, Brasil e India') === 'Brasil, India e Indonesia' && sorted('Chile, Peru e Italia') === 'Chile, Italia y Peru');
check('y before a diphthong: y hielo', L.conjFor('y', 'hielo') === 'y' && L.conjFor('y', 'Hispania') === 'e');
check('o -> u before /o/', sorted('Chile, Om\u00e1n o Brasil') === 'Brasil, Chile u Om\u00e1n');

// Compound names: their "y" does not cut.
check('Trinidad y Tabago stays whole', sorted('Trinidad y Tabago, Chile y Albania') === 'Albania, Chile y Trinidad y Tabago');
check('Bosnia y Herzegovina stays whole', sorted('Chile, Bosnia y Herzegovina, Albania') === 'Albania, Bosnia y Herzegovina, Chile');

// What moves with its item, and what stays.
check('a note call moves with its item', sorted('UNICEF[[n3]], FAO y OIT') === 'FAO, OIT y UNICEF[[n3]]');
check('the text before a colon and the full stop stay', sorted('Participaron: OMS, FAO y OIT.') === 'Participaron: FAO, OIT y OMS.');
check('ONU-Mujeres by its letters', sorted('PNUD, ONU-Mujeres y OMS') === 'OMS, ONU-Mujeres y PNUD');
check('accents and capitals aside, n tilde after n', sorted('\u00d1u\u00f1oa, Nicaragua y \u00c1frica') === '\u00c1frica, Nicaragua y \u00d1u\u00f1oa');

// Semicolons when the items carry commas.
check('semicolons', sorted('Ginebra, Suiza; Bonn, Alemania; y Accra, Ghana') === 'Accra, Ghana; Bonn, Alemania; y Ginebra, Suiza');

// Already in order: nothing changes.
const same = L.sortList('FAO, OIT y OMS');
check('already in order: unchanged', same && same.changed === false && same.text === 'FAO, OIT y OMS');

// What is NOT a list.
for (const t of ['La Asamblea aprob\u00f3 la resoluci\u00f3n, que se publicar\u00e1, y el informe del Secretario General.',
  'Chile y Peru', 'una cosa, otra cosa y la tercera', '']) {
  check('not a list: ' + JSON.stringify(t.slice(0, 30)), L.analyzeList(t) === null);
}

// English (the original side): "and", "the" aside; is it in order?
const EN = L.analyzeList('IAEA, ICAO, UNDP, UNESCO (draft), UNICEF and WIPO', 'en');
check('English list read', EN && EN.items.length === 6 && EN.conj === 'and');
check('English list in order', L.isAlphabetical(EN));
check('the Spanish one before sorting is not', !L.isAlphabetical(L.analyzeList(SHOT)));

// The pieces say where each item of the new text comes from (for its formatting).
const r = L.sortList('UNICEF, FAO y OIT');
check('pieces rebuild the text', r.pieces.map(p => p.lit !== undefined ? p.lit : 'UNICEF, FAO y OIT'.slice(p.from[0], p.from[1])).join('') === r.text);

const SRC = L.analyzeList('IAEA, ICAO, UNDP, UNESCO (draft), UNICEF, UNRWA (draft), United Nations Secretariat (covering ITC, UNCTAD, UNEP, UN-Habitat and UNODC) and WIPO', 'en');
check('the original of the screenshot: not in the ordinary order, but in an order (acronyms letter by letter)', !L.isAlphabetical(SRC) && L.isInSomeOrder(SRC));
check('a list in no order at all', !L.isInSomeOrder(L.analyzeList('WIPO, FAO and ILO', 'en')));

// A hand-made order: the conjunction follows the new last item, and the places say what to write.
const LI = L.analyzeList('Chile, Indonesia y el Brasil');
const hand = L.applyOrder('Chile, Indonesia y el Brasil', LI, [2, 0, 1]);
check('a hand-made order', hand.text === 'el Brasil, Chile e Indonesia' && hand.glue && hand.glue.old === ' y ' && hand.glue.now === ' e ' &&
  hand.slots.map(x => x.old + '>' + x.now).join('|') === 'Chile>el Brasil|Indonesia>Chile|el Brasil>Indonesia', JSON.stringify(hand));
check('the alphabetical order', L.alphabeticalOrder(LI).join() === '2,0,1');

// Articles: only a lower-case one is an article; with a capital it is part of the name.
check('El Salvador under E, La Haya under H', sorted('Honduras, El Salvador y Chile') === 'Chile, El Salvador y Honduras' && sorted('Lima, La Haya y Ginebra') === 'Ginebra, La Haya y Lima');
check('splitArticle', JSON.stringify(L.splitArticle('la Argentina')) === JSON.stringify({ article: 'la', rest: 'Argentina' }) && L.splitArticle('El Salvador').article === '');
check('withArticle', L.withArticle('India', 'la', false) === 'la India' && L.withArticle('Argentina', 'la', true) === 'La Argentina' && L.withArticle('Chile', '', false) === 'Chile');
// Articles taken out (an isolated list), or one changed: the conjunction follows the new text.
const LA = L.analyzeList('la India, el Brasil y la Argentina');
const noArt = L.applyOrder('la India, el Brasil y la Argentina', LA, L.alphabeticalOrder(LA), LA.items.map(it => L.splitArticle(it.text).rest));
check('without articles: y -> e before India', noArt.text === 'Argentina, Brasil e India', noArt.text);
const swap = L.applyOrder('Chile, Peru y el Brasil', L.analyzeList('Chile, Peru y el Brasil'), [0, 1, 2], { 1: 'el Peru' });
check('an article changed in place, nothing moved: still a change', swap.changed && swap.text === 'Chile, el Peru y el Brasil');

// A capital article opening a SENTENCE is the capital of the position; one carried by the name stays.
check('La FAO at the start: under F', L.alphabeticalOrder(L.analyzeList('La OMS, la FAO y la OIT'), { firstAtStart: true }).join() === '1,2,0');
check('El Salvador at the start: under E', L.alphabeticalOrder(L.analyzeList('El Salvador, Chile y Honduras'), { firstAtStart: true }).join() === '1,0,2');
check('splitArticle at the start', L.splitArticle('La FAO', true).article === 'la' && L.splitArticle('La Haya', true).article === '');

// Lists inside running text.
const FL = (t, l) => L.findLists(t, l).map(x => x.text);
check('findLists: words before and a clause after left out', FL('Los paises fueron la India, el Brasil y la Argentina, que participaron.')[0] === 'la India, el Brasil y la Argentina');
check('findLists: English with one comma', FL('The countries were Chile, Brazil and India.', 'en')[0] === 'Chile, Brazil and India');
check('findLists: a long name as one item', FL('Representantes de la Organizacion de las Naciones Unidas para la Alimentacion y la Agricultura, el PNUD y la OMS asistieron.')[0] ===
  'la Organizacion de las Naciones Unidas para la Alimentacion y la Agricultura, el PNUD y la OMS');
check('findLists: an opener is not an item', FL('Ademas, la Asamblea, el Consejo y la Secretaria trabajaron.')[0] === 'la Asamblea, el Consejo y la Secretaria');
// The reported case (2026-11-20): an item with an article in the middle of the list must not cut off the items
// before it -- the leftmost list wins unless it only starts the sentence.
const FI = (t, l) => { const r = L.findLists(t, l); return r.length ? r[0].list.items.map(i => i.text).join(' | ') : ''; };
check('findLists: an article mid-list keeps the items before it (English)',
  FI('In addition, the situations in South Sudan, Haiti, Mali, the Democratic Republic of the Congo, Myanmar, Nigeria and Yemen are alarming.', 'en') ===
  'South Sudan | Haiti | Mali | the Democratic Republic of the Congo | Myanmar | Nigeria | Yemen');
check('findLists: an article mid-list keeps the items before it (Spanish)',
  FI('Adem\u00e1s, en Sud\u00e1n del Sur, Hait\u00ed, Mal\u00ed, la Rep\u00fablica Democr\u00e1tica del Congo, Myanmar, Nigeria y el Yemen se viven situaciones alarmantes.', 'es') ===
  'Sud\u00e1n del Sur | Hait\u00ed | Mal\u00ed | la Rep\u00fablica Democr\u00e1tica del Congo | Myanmar | Nigeria | el Yemen');
check('findLists: plain prose has none', FL('El Comite, que se reunio en Ginebra, aprobo el informe, como se esperaba.').length === 0 &&
  FL('Se aprobaron, con enmiendas, los proyectos de resolucion.').length === 0);
check('findLists: atStart', L.findLists('La OMS, la FAO y la OIT asistieron.')[0].atStart === true && L.findLists('Asistieron la OMS, la FAO y la OIT.')[0].atStart === false);

// The Analyze check (checks.js, stage "Lists").
const K = await import('../modules/final-check/checks.js');
const mdl = (texts) => ({ paras: texts.map((text, id) => ({ id, text, runs: [{ t: text }], loc: { area: 'body', table: null, row: -1, col: -1, fnId: null } })), tables: [], footnotes: [], endnotes: [] });
const SRC_M = mdl(['Participating organizations: IAEA, ICAO, UNDP, UNESCO (draft), UNICEF and WIPO.', 'The countries were Chile, Brazil and India.', 'WIPO, FAO and ILO were there.', 'La OMS, la FAO y la OIT asistieron.']);
const TGT_M = mdl(['Organizaciones participantes: OIEA, OACI, PNUD, UNESCO (proyecto), UNICEF y OMPI.', 'Los paises fueron Chile, el Brasil y la India.', 'La OMPI, la FAO y la OIT estuvieron.', 'La OMS, la FAO y la OIT asistieron.']);
SRC_M.paras[3].text = 'FAO, ILO and WHO attended.'; SRC_M.paras[3].runs = [{ t: SRC_M.paras[3].text }];
const al = { srcToTgt: new Map([[0, 0], [1, 1], [2, 2], [3, 3]]), tgtToSrc: new Map([[0, 0], [1, 1], [2, 2], [3, 3]]), footnotePairs: [], endnotePairs: [], tablePairs: [] };
const iss = K.runChecks(SRC_M, TGT_M, al, { listorder: true }).filter(i => i.check === 'listorder');
check('Analyze: the out-of-order list is reported, with its FIX', iss.length === 2 && iss[0].tgtParaId === 0 &&
  iss[0].fix && iss[0].fix.find === 'OIEA, OACI, PNUD, UNESCO (proyecto), UNICEF y OMPI' && iss[0].fix.replace === 'OACI, OIEA, OMPI, PNUD, UNESCO (proyecto) y UNICEF', JSON.stringify(iss.map(i => [i.tgtParaId, i.fix])));
check('Analyze: a list already in order, or an original in no order, says nothing', !iss.some(i => i.tgtParaId === 1 || i.tgtParaId === 2));
check('Analyze: the capital goes with the position', iss[1] && iss[1].tgtParaId === 3 && iss[1].fix.replace === 'La FAO, la OIT y la OMS', JSON.stringify(iss[1] && iss[1].fix));

// The user's example (2026-11-16): a list that starts AFTER a comma of the sentence ("..., including the CBD, ...").
const EN_X = 'Many of these actions also further progress towards other international commitments, including the CBD, the United Nations Convention to Combat Desertification (UNCCD) and the United Nations Framework Convention on Climate Change (UNFCCC).';
const ES_X = 'Muchas de estas medidas tambien contribuyen a otros compromisos internacionales, como el CDB, la Convencion Marco de las Naciones Unidas sobre el Cambio Climatico (CMNUCC) y la Convencion de las Naciones Unidas de Lucha contra la Desertificacion (CNULD).';
const fx = L.findLists(EN_X, 'en');
check('a list after a comma: found, from "the CBD"', fx.length === 1 && fx[0].list.items.length === 3 && fx[0].text.startsWith('the CBD') && L.isInSomeOrder(fx[0].list));
const fy = L.findLists(ES_X, 'es');
check('its Spanish: found, out of order, sorted by the full names', fy.length === 1 && !L.isAlphabetical(fy[0].list) &&
  L.sortList(fy[0].text).text === 'el CDB, la Convencion de las Naciones Unidas de Lucha contra la Desertificacion (CNULD) y la Convencion Marco de las Naciones Unidas sobre el Cambio Climatico (CMNUCC)');
const kx = K.runChecks(mdl([EN_X]), mdl([ES_X]), { srcToTgt: new Map([[0, 0]]), tgtToSrc: new Map([[0, 0]]), footnotePairs: [], endnotePairs: [], tablePairs: [] }, { listorder: true });
check('its Analyze card', kx.filter(i => i.check === 'listorder').length === 1);

// A SELECTED list with a short item without a capital among names (user's report, 2026-11-16: "la secretaria del
// FNUB" hid the Sort A-Z button for a whole list of entities in a note). Loose for a selection only.
const ENT = 'la ACB el CDB, el Centro para la Investigacion Forestal Internacional-Centro Internacional de Investigacion Agroforestal (CIFOR-ICRAF), la CITES, la CLD, la FAO, el PNUMA, la secretaria del FNUB y la UICN';
const loose = L.analyzeList(ENT, 'es', { loose: true });
check('a selection: a short lowercase item among names is a list', !!loose && loose.items.length === 8 && L.isAlphabetical(loose, {}));
check('Analyze stays strict: the same text is not a list', L.analyzeList(ENT, 'es') === null);
check('a selection of ordinary words is still not a list', L.analyzeList('nos reunimos, hablamos de todo y nos fuimos a casa', 'es', { loose: true }) === null);
check('more than one item in three without a capital: not a list', L.analyzeList('la FAO, la secretaria, el consejo y la junta', 'es', { loose: true }) === null);
const shuffled = L.analyzeList('la UICN, la secretaria del FNUB, la FAO y la CITES', 'es', { loose: true });
check('the lowercase item takes its place in the order', !!shuffled &&
  L.alphabeticalOrder(shuffled, {}).map(i => shuffled.items[i].text).join(' | ') === 'la CITES | la FAO | la secretaria del FNUB | la UICN',
  shuffled ? L.alphabeticalOrder(shuffled, {}).map(i => shuffled.items[i].text).join(' | ') : 'null');

snap('sorted', { s1, sem: sorted('Ginebra, Suiza; Bonn, Alemania; y Accra, Ghana'), pieces: r.pieces, order: r.order });
finish();
