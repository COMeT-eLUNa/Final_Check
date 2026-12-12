/**
 * Final Check - the language of the original (modules/final-check/source-lang.js): detection, figures
 * rewritten the English way, labels of other scripts, lengths, words of the original left in the Spanish.
 * ASCII ONLY.
 */

import { suite, check, finish } from './lib/harness.mjs';
import {
  detectSourceLang, toEnNumerals, numberProfile, sourceWordHits, effectiveLength, foreignLabel,
  chineseNumeralValue, DEFAULT_SOURCE_LANG
} from '../modules/final-check/source-lang.js';

suite('source-lang');

check('default pair is EN', DEFAULT_SOURCE_LANG === 'en');

// Detection: by script, and French vs English by frequent words (40 letters at least).
const x3 = (t) => [t, t, t].join(' ');
check('detect zh', detectSourceLang(x3('\u6211\u4eec\u91cd\u7533\u5728\u8054\u5408\u56fd\u6210\u7acb\u4e03\u5341\u4e94\u5468\u5e74\u4e4b\u9645\u4f5c\u51fa\u7684\u627f\u8bfa')) === 'zh');
check('detect ar', detectSourceLang(x3('\u0648\u0646\u0624\u0643\u062f \u0645\u0646 \u062c\u062f\u064a\u062f \u062a\u0639\u0647\u062f\u0646\u0627 \u0627\u0644\u0630\u064a \u0642\u0637\u0639\u0646\u0627\u0647 \u0628\u0645\u0646\u0627\u0633\u0628\u0629')) === 'ar');
check('detect ru', detectSourceLang(x3('\u041c\u044b \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u043c \u043d\u0430\u0448\u0435 \u043e\u0431\u044f\u0437\u0430\u0442\u0435\u043b\u044c\u0441\u0442\u0432\u043e')) === 'ru');
check('detect fr', detectSourceLang(x3('Nous r\u00e9affirmons les engagements pris dans le cadre des Nations Unies et nous sommes d\u00e9termin\u00e9s \u00e0 agir pour les g\u00e9n\u00e9rations futures avec une ambition nouvelle.')) === 'fr');
check('detect en', ['en', null, undefined, ''].includes(detectSourceLang(x3('We reaffirm the commitments made in the framework of the United Nations and we are determined to act for future generations.'))));

// Figures: same length, written the English way.
{
  const fr = toEnNumerals('soit 1 234,5 millions', 'fr');
  check('fr figure', fr.text === 'soit 1,234.5 millions', fr.text);
  check('fr length kept', fr.text.length === 'soit 1 234,5 millions'.length);
  const ru = toEnNumerals('\u0432\u0441\u0435\u0433\u043e 12 500,75', 'ru');
  check('ru figure', /12,500\.75/.test(ru.text), ru.text);
  const ar = toEnNumerals('\u0661\u0662\u0663', 'ar');
  check('arabic-indic digits', ar.text === '123', ar.text);
  const en = toEnNumerals('1,234.5', 'en');
  check('en untouched', en.text === '1,234.5');
}

check('ar session skip', (() => {
  const prof = numberProfile('ar');
  const t = '2625 (\u062f-25)';
  const re = new RegExp(prof.skipRe.source, 'g');
  const m = re.exec(t);
  return !!m && m[0] === '25';
})());

// Labels written the Chinese, Arabic and Russian way.
{
  const zh = foreignLabel('\u4e94. \u53d8\u9769\u5168\u7403\u6cbb\u7406');
  check('zh section label', zh && zh.kind === 'roman' && zh.value === 5 && zh.text === 'V', JSON.stringify(zh));
  { const q = foreignLabel('\u20192\u2018\t\u0634\u0628\u0643\u0629 \u0627\u0644\u0645\u0634\u0627\u064a'); check('Arabic quoted figure read as a Roman label', q && q.kind === 'roman' && q.text === 'II', JSON.stringify(q)); }
  const arN = foreignLabel('11 - \u0648\u0646\u0624\u0643\u062f \u0645\u0646 \u062c\u062f\u064a\u062f');
  check('ar paragraph label', arN && arN.kind === 'arabic' && arN.value === 11, JSON.stringify(arN));
  const arL = foreignLabel('(\u0628) \u0625\u0639\u0627\u062f\u0629 \u0627\u0644\u0627\u0644\u062a\u0632\u0627\u0645');
  check('ar letter label', arL && arL.kind === 'letter' && arL.value === 2, JSON.stringify(arL));
  const arO = foreignLabel('\u0623\u0648\u0644\u0627 - \u0627\u0644\u062a\u0646\u0645\u064a\u0629 \u0627\u0644\u0645\u0633\u062a\u062f\u0627\u0645\u0629');
  check('ar ordinal section', arO && arO.kind === 'roman' && arO.value === 1, JSON.stringify(arO));
  check('no label in prose', foreignLabel('We reaffirm our pledge') === null);
  check('zh numeral 21', chineseNumeralValue('\u4e8c\u5341\u4e00') === 21);
}

// Lengths: a Chinese character counts as four; Latin text as it is.
check('latin length', effectiveLength('abc def') === 7);
check('han length', effectiveLength('\u8054\u5408\u56fd') === 12);
check('arabic length', effectiveLength('\u0627\u0644\u0623\u0645\u0645') > 5);

// Words of the original left in the Spanish.
{
  const hits = sourceWordHits('Se reunieron con les repr\u00e9sentants des \u00c9tats dans la salle avec leurs conseillers', 'fr');
  check('fr words found', hits && (hits.count || hits.length || 0) >= 3, JSON.stringify(hits));
  const none = sourceWordHits('La cooperaci\u00f3n Sur-Sur y triangular', 'fr');
  check('"Sur" is Spanish', !none || (none.count || none.length || 0) === 0, JSON.stringify(none));
}

finish();
