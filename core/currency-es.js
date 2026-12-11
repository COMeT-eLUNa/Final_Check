/**
 * currency-es.js - Money written the English way, rewritten the Spanish way.
 *
 * THE RULE. English puts the symbol in front of the figure and leaves the
 * magnitude in English: "$266.5 million". Spanish drops the symbol, writes the
 * currency out IN WORDS after the figure, and says the magnitude in Spanish:
 *
 *   $1,234            ->  1.234 dolares
 *   $1                ->  1 dolar                 (singular)
 *   $266.5 million    ->  266,5 millones de dolares
 *   $266.5 billion    ->  266.500 millones de dolares
 *   ($266.5)          ->  (266,5 dolares)         (the parentheses are KEPT)
 *
 * WHY "billion" IS NOT "billones". The English billion is 1e9, which Spanish
 * says as "mil millones" -- so it is written as the figure MULTIPLIED BY A
 * THOUSAND followed by "millones", which is how these documents read. The
 * English trillion (1e12) IS the Spanish "billon".
 *
 * WHY THE PARENTHESES MATTER. In a financial table "($266.5)" is not an aside:
 * the parentheses mean the amount is NEGATIVE. Dropping them would change the
 * figure's sign, so they are carried over exactly as they came.
 *
 * WHAT MAY SURROUND THE AMOUNT. A figure in a table rarely stands alone: it can
 * be preceded by a comparison ("> $5 million", "<= $2"), a sign ("-$3"), or an
 * approximation ("~ $4"), and followed by a superscript note call. None of that
 * belongs to the amount, so it is recognised and left exactly where it is.
 *
 * SEPARATORS follow the same convention as the rest of COMeT: a period for
 * thousands and a comma for decimals, which is what core/number-format-es.js
 * already writes.
 *
 * Shared by Final Check and the QA Checker so the two cannot disagree.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

/**
 * The currencies recognised. `sym` is what the source writes; `one`/`many` are
 * the Spanish words. Easy to extend: nothing else needs to change.
 */
export const CURRENCIES = [
  { id: 'usd', sym: '$', one: 'd\u00f3lar', many: 'd\u00f3lares' },
  { id: 'eur', sym: '\u20ac', one: 'euro', many: 'euros' },
  { id: 'gbp', sym: '\u00a3', one: 'libra esterlina', many: 'libras esterlinas' },
  { id: 'jpy', sym: '\u00a5', one: 'yen', many: 'yenes' },
  { id: 'chf', sym: '\u20a3', one: 'franco suizo', many: 'francos suizos' },
  { id: 'rub', sym: '\u20bd', one: 'rublo', many: 'rublos' },
  { id: 'inr', sym: '\u20b9', one: 'rupia', many: 'rupias' },
  { id: 'krw', sym: '\u20a9', one: 'won', many: 'wones' }
];

const _SYM_CLASS = '[' + CURRENCIES.map(c => '\\u' +
  c.sym.charCodeAt(0).toString(16).padStart(4, '0')).join('') + ']';

/** English magnitudes and how Spanish says them, as a multiplier of "millon". */
const MAGNITUDES = [
  { re: /^millions?\b/i, word: 'million', mMult: 1 },       // 1e6 -> millones
  { re: /^billions?\b/i, word: 'billion', mMult: 1000 },    // 1e9 -> mil millones
  { re: /^trillions?\b/i, word: 'trillion', mMult: 1e6 }    // 1e12 -> billones
];

/** Signs that may sit before an amount and are not part of it. */
const LEAD_SIGN = /[<>=\u2264\u2265\u2260\u00b1~\u2248+\u2212-]/;

/**
 * Format a number the way COMeT writes Spanish figures: a period every three
 * digits, a comma before the decimals.
 */
export function formatEsNumber(value, decimals) {
  if (!isFinite(value)) return '';
  const d = (decimals === undefined || decimals === null) ? _decimalsOf(value) : decimals;
  const fixed = Math.abs(value).toFixed(Math.max(0, Math.min(6, d)));
  const [int, dec] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = value < 0 ? '-' : '';
  return sign + grouped + (dec ? ',' + dec : '');
}

function _decimalsOf(v) {
  const s = String(v);
  const i = s.indexOf('.');
  return i === -1 ? 0 : Math.min(6, s.length - i - 1);
}

/** Read an English figure ("266.5", "1,234", "1,000,000.25") as a number. */
function _enValue(raw) {
  return parseFloat(String(raw).replace(/,/g, ''));
}

/**
 * Every amount of money written the English way in a text.
 *
 * @returns {Array<{start,end,raw,sym,currency,figure,magnitude,paren}>}
 *   start/end cover the amount ONLY -- the parentheses are reported in `paren`
 *   but are not part of the range, so a caller that highlights the amount does
 *   not swallow the sign they carry.
 */
export function findCurrencyAmounts(text) {
  const s = String(text || '');
  const out = [];
  if (!s || !new RegExp(_SYM_CLASS).test(s)) return out;

  // symbol, optional space, figure, optional magnitude word.
  const re = new RegExp(_SYM_CLASS + '[ \\u00a0\\u202f]?(\\d[\\d,. \\u00a0\\u202f]*\\d|\\d)' +
    '([ \\u00a0\\u202f]*(?:millions?|billions?|trillions?)\\b)?', 'gi');
  let m;
  while ((m = re.exec(s)) !== null) {
    const sym = m[0][0];
    const cur = CURRENCIES.find(c => c.sym === sym);
    if (!cur) continue;
    // Trim a trailing separator that belongs to the sentence, not the figure
    // ("$1,234." at the end of a line).
    let figure = m[1].replace(/[.,\s]+$/, '');
    if (!/\d/.test(figure)) continue;
    const value = _enValue(figure);
    if (!isFinite(value)) continue;

    let magnitude = null;
    if (m[2]) {
      const word = m[2].trim();
      magnitude = MAGNITUDES.find(g => g.re.test(word)) || null;
    }
    const start = m.index;
    const end = m.index + m[0].length -
      (m[1].length - figure.length);        // give back the trimmed characters

    // Accounting parentheses: a negative amount. They must survive.
    const before = s.slice(0, start);
    const after = s.slice(end);
    const paren = /\([ \u00a0]*$/.test(before) && /^[ \u00a0]*\)/.test(after);

    out.push({
      start, end, raw: s.slice(start, end),
      sym, currency: cur, figure, value, magnitude, paren
    });
  }
  return out;
}

/**
 * How that amount reads in Spanish.
 * The parentheses are NOT included: they are already in the text, on either
 * side of the range, and stay where they are.
 */
export function amountToSpanish(a) {
  if (!a || !a.currency) return '';
  let value = a.value;
  let magWord = '';
  if (a.magnitude) {
    if (a.magnitude.mMult === 1e6) {
      // trillion: the Spanish "billon" takes the figure unchanged.
      magWord = value === 1 ? 'bill\u00f3n' : 'billones';
    } else {
      value = value * a.magnitude.mMult;    // billion -> thousands of millions
      magWord = value === 1 ? 'mill\u00f3n' : 'millones';
    }
  }
  const shown = formatEsNumber(value);
  const one = !magWord && Math.abs(value) === 1;
  const cur = one ? a.currency.one : a.currency.many;
  return magWord
    ? shown + ' ' + magWord + ' de ' + cur
    : shown + ' ' + cur;
}

/**
 * Rewrite every English amount in a text the Spanish way.
 * @returns {{text:string, changes:Array<{from,to,start,end}>}}
 */
export function convertCurrency(text) {
  const s = String(text || '');
  const found = findCurrencyAmounts(s);
  if (!found.length) return { text: s, changes: [] };
  let out = '', read = 0;
  const changes = [];
  for (const a of found) {
    const es = amountToSpanish(a);
    if (!es) continue;
    out += s.slice(read, a.start);
    changes.push({ from: a.raw, to: es, start: out.length, end: out.length + es.length });
    out += es;
    read = a.end;
  }
  out += s.slice(read);
  return { text: out, changes };
}

/**
 * A target that still writes money the English way, when the source does too.
 *
 * Both sides are required, as with the subsection markers: a symbol the source
 * does not have is the translator's own writing, not something left
 * untranslated. Returns null when there is nothing to report.
 */
export function checkCurrency(source, target) {
  const src = findCurrencyAmounts(source);
  if (!src.length) return null;
  const tgt = findCurrencyAmounts(target);
  if (!tgt.length) return null;

  const shown = [];
  for (const a of tgt) if (shown.indexOf(a.raw) === -1) shown.push(a.raw);
  const first = tgt[0];
  return {
    message: 'Money written the English way: ' + shown.slice(0, 4).join(', ') +
      (shown.length > 4 ? '\u2026' : '') + '. In Spanish the symbol is replaced by the ' +
      'currency in words after the figure ("' + first.raw + '" -> "' + amountToSpanish(first) + '").',
    amounts: shown,
    highlights: tgt.map(a => ({ start: a.start, end: a.end })),
    sourceHighlights: src.map(a => ({ start: a.start, end: a.end }))
  };
}

/**
 * Does this stretch read as a FIGURE rather than as text?
 *
 * A figure in a table is rarely bare: it can carry a currency symbol, the
 * accounting parentheses, a comparison or a sign, and a superscript note call.
 * None of that makes it translatable text, and the checks that skip numeric
 * cells must not be thrown off by it.
 */
export function isNumericExpression(text) {
  const t = String(text || '').trim();
  if (!t || !/\d/.test(t)) return false;
  const bare = t
    .replace(new RegExp(_SYM_CLASS, 'g'), ' ')
    .replace(/[()\[\]]/g, ' ')
    .replace(/[<>=\u2264\u2265\u2260\u00b1~\u2248+\u2212\u2013\u2014*\u00d7\u00f7/%-]/g, ' ')
    .replace(/[\d.,\s\u00a0\u202f]/g, '');
  return bare.length === 0;
}
