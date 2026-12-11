/**
 * Final Check - the page of the original a finding is on, from the original's PDF (app/pdf-pages.js), on a PDF
 * already read (letters of each page). ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import { lettersOf, pagesOfModel } from '../app/pdf-pages.js';

suite('pdf-pages');

check('letters only', lettersOf('Infor-\nmation, 12 (a)') === 'informationa');
const pages = ['Contents Introduction 1 Background 2', 'Introduction The Council met on 3 May and decided to act now.', 'Background Further details on the decision taken by the Council12 in May.'];
const letters = pages.map(lettersOf);
const starts = [];
let n = 0;
for (const l of letters) { starts.push(n); n += l.length; }
const pdf = { name: 'x.pdf', pageCount: 3, text: letters.join(''), starts, labels: null };
const texts = ['Introduction', 'The Council met on 3 May and decided to act now.', 'Background', 'Further details on the decision taken by the Council in May.'];
const paras = texts.map((t, id) => ({ id, text: t, loc: { area: 'body', table: null } }));
const model = { paras, blocks: paras.map(p => ({ type: 'p', paraId: p.id })), tables: [], footnotes: [], endnotes: [] };
const map = pagesOfModel(pdf, model);
check('paragraph found on its page despite a note call', map.get(1) === '2' && map.get(3) === '3', JSON.stringify([...map]));
check('short heading takes the page of the paragraph before', map.get(2) === '2', String(map.get(2)));
check('found / total counted', map.total === 3 && map.found === 3, map.found + '/' + map.total);

finish();
