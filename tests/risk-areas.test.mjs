/**
 * Final Check - the tab "High-risk areas" (app/risk-areas.js): which area each finding goes to, and what an area
 * with no findings says. ASCII ONLY.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suite, check, finish, REPO_DIR } from './lib/harness.mjs';
import { categoryOf, isCasualty, isInDate, isMoney, riskAreas } from '../app/risk-areas.js';
import { CHECKS } from '../app/check-catalog.js';

suite('risk-areas');

/** The stretch marked with [ ] in a text. */
function mark(t, lang) {
  const start = t.indexOf('['), end = t.indexOf(']') - 1;
  return { text: t.replace(/[[\]]/g, ''), start, end, lang: lang || 'en', para: { runs: [] } };
}
const all = (fn, want, list) => list.forEach(x => { const [t, lang] = [].concat(x); check((want ? 'yes: ' : 'no: ') + t, fn(mark(t, lang)) === want); });

// ---- Killed and injured: whole words, in the same sentence ----
all(isCasualty, true, ['At least [25] people were killed.', 'There were [12] casualties, 3 of them children.', 'The number of deaths rose to [1,200] in 2024.',
  ['Hubo al menos [25] muertos y heridos.', 'es'], ['Se registraron [12] bajas civiles.', 'es'], ['Les attaques ont fait [25] morts.', 'fr'],
  ['\u041d\u0435 \u043c\u0435\u043d\u0435\u0435 [25] \u0447\u0435\u043b\u043e\u0432\u0435\u043a \u0431\u044b\u043b\u0438 \u0443\u0431\u0438\u0442\u044b.', 'ru'], ['\u81f3\u5c11[25]\u4eba\u6b7b\u4ea1\u3002', 'zh'], ['\u0642\u062a\u0644 [25] \u0634\u062e\u0635\u0627.', 'ar']]);
all(isCasualty, false, ['The deadline for registration is [Wednesday], 10 March.', 'The [25] mortgages were repaid.', 'A total of [25] reports. Many people were killed.',
  ['Las tasas m\u00e1s bajas son del [25] %.', 'es'], ['Las [25] trabajadoras se adhirieron.', 'es'], ['La costa del mar Muerto mide [25] km.', 'es'], 'The Dead Sea lies [430] metres below.',
  ['Un buque de [5.700] toneladas de peso muerto.', 'es'], ['Tras [12] rondas, el proceso est\u00e1 en un punto muerto.', 'es'], ['Apr\u00e8s [12] s\u00e9ances, on est au point mort.', 'fr']]);

// ---- Money: beside the figure ----
all(isMoney, true, ['It costs $[4,500] a year.', 'It costs US$ [4,500] a year.', 'Between [20] and 30 million dollars.', 'It costs [$4.5 million].', 'USD [300] each.',
  ['Asciende a [4.500] d\u00f3lares.', 'es'], ['Unos [266,5] millones de d\u00f3lares.', 'es'], ['Environ [20] milliards d\u2019euros.', 'fr'], ['[25]\u4e07\u7f8e\u5143', 'zh']]);
all(isMoney, false, ['Europe has [27] States.', 'The [27] members of the European Union.', 'The [25] staff cost $4,500.', 'In [2024] the cost was $4,500.', ['Los [27] pa\u00edses de Europa.', 'es']]);

// ---- Dates ----
all(isInDate, true, ['From [8] to 19 March.', 'On [19] March 2027.', 'On March [19], 2027.', 'In March [2027].', ['El [19] de marzo de 2027.', 'es'], ['En marzo de [2027].', 'es'], ['3\u6708[19]\u65e5', 'zh'], ['Le [1]er mai 2024.', 'fr']]);
all(isInDate, false, ['The [27] members met in March.', 'In March the [27] members met.', ['Los [27] miembros se reunieron en marzo.', 'es'], 'It flew until 10:[48] 6 March 2024.', 'It flew until [10.48] 6 March 2024.']);

// ---- The areas ----
const doc = (texts) => ({ paras: texts.map((t, id) => ({ id, text: typeof t === 'string' ? t : t.map(r => r.t).join(''), runs: typeof t === 'string' ? [{ t }] : t })) });
const span = (m, id, x) => { const start = m.paras[id].text.indexOf(x); return [{ start, end: start + x.length }]; };
const src = doc(['The deadline is Wednesday, 10 March 2027.', [{ t: 'See ' }, { t: 'E/CN.6/2027/1', link: 'https://docs.un.org/en/E/CN.6/2027/1' }, { t: ' and ' }, { t: 'the site', link: 'https://www.unwomen.org/x' }], 'It costs $4,500 for 30 people.']);
const tgt = doc(['El plazo vence el martes 10 de marzo de 2027.', 'V\u00e9ase E/CN.6/2027/1 y el sitio', 'Cuesta 5.400 d\u00f3lares para 45 personas.']);
let n = 0;
const row = (check, id, s, t, sigKey) => { n++; const issue = { check, sigKey: sigKey || 'k' + n, srcParaId: id, tgtParaId: id, srcSpans: s ? span(src, id, s) : null, tgtSpans: t ? span(tgt, id, t) : null }; return { check, sig: 's' + n, issue }; };
const rows = [row('numbers', 0, 'Wednesday', 'martes', 'chg-weekday@16'), row('hyperlinks', 1, 'E/CN.6/2027/1', null), row('hyperlinks', 1, 'the site', null), row('numbers', 2, '4,500', '5.400'), row('numbers', 2, '30', '45'), row('spacing', 2, null, 'Cuesta')];
const run = (o) => riskAreas(Object.assign({ rows, dismissed: new Set(), checks: {}, src, tgt, srcLang: 'en' }, o));
const area = (list, re) => list.find(a => re.test(a.name));
{
  const r = run();
  const where = (k) => r.filter(a => a.rows.includes(rows[k])).map(a => a.name.split(' ')[0]).join();
  check('the day of the week: dates, once', where(0) === 'Dates', where(0));
  check('a link to a UN document', where(1) === 'UN', where(1));
  check('another link: in no area', where(2) === '', where(2));
  check('money', where(3) === 'Amounts', where(3));
  check('another figure of that sentence', where(4) === 'Other', where(4));
  check('the rest: in no area', where(5) === '', where(5));
  check('1 issue', area(r, /^Dates/).status === '1 issue', area(r, /^Dates/).status);
  check('nothing found', area(r, /^Title/).status === 'No issues detected');
  check('nothing of the kind', area(r, /killed/).status === 'None in these files' && area(r, /sanctions/).status === 'None in these files');
}
{
  const r = run({ checks: { masthead: false, numbers: false, dates: true }, rows: [] });
  check('switched off', area(r, /^Title/).status === 'Not checked (switched off in Checks)');
  check('partly switched off', area(r, /^Dates/).status === 'No issues detected (switched off: ' + CHECKS.numbers.label + ')', area(r, /^Dates/).status);
  const d = run({ dismissed: new Set([rows[0].sig]) });
  check('dismissed', area(d, /^Dates/).status === 'No issues left (1 dismissed)' && !area(d, /^Dates/).rows.length);
}

// ---- The category in the table of findings, and the words of the tab ----
check('category of a day changed', categoryOf(rows[0].issue) === CHECKS.dates.category && categoryOf(rows[3].issue) === CHECKS.numbers.category);
for (const f of ['app/app.js', 'app/export.js', 'app/risk-areas.js', 'index.html']) check('no "exceptions", no "audit log": ' + f, !/exceptions? only|exception\(s\)|no exceptions|audit log/i.test(readFileSync(join(REPO_DIR, f), 'utf8')));

finish();
