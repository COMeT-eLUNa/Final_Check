/**
 * COMeT - Spelled-out number parser (EN / ES cardinals and ordinals)
 * ==================================================================
 * Shared source of truth for numbers written in WORDS, used by:
 *   - Final Check (modules/final-check/checks.js): figures coverage.
 *   - QA Checker (modules/qa-checker/basic-checks.js): so a number spelled out
 *     on one side and in digits on the other is NOT flagged as a mismatch.
 *
 * A number is often written in words on one side and in digits on the other:
 * "the fifty-ninth session" -> "el 59o periodo de sesiones". A plain digit
 * scan misses the worded side, which could raise a spurious mismatch. This
 * parser turns a run of number-words into a { raw, start, end, value, key,
 * magnitude, spelled } fact, so the coverage logic works with words too, on
 * BOTH sides. It stays CONSERVATIVE: it only lets callers CANCEL a would-be
 * mismatch, never invent one.
 *
 * ASCII ONLY: any non-ASCII character is written as a \uXXXX escape.
 */

// Diacritic-insensitive, lower-case lookup key for a word token, so the ASCII
// maps below match accented Spanish words (an accented "millon" -> "millon").
function _normWord(w) {
  return w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// English cardinals and ordinals share a value. "hundred" is multiplicative
// inside a group; "thousand"/"million"/... start a new group.
const _EN_SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
  eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
  fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30, fortieth: 40,
  fiftieth: 50, sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90
};
const _EN_HUNDRED = { hundred: 100, hundredth: 100 };
const _EN_SCALE = {
  thousand: 1e3, thousandth: 1e3, million: 1e6, millionth: 1e6,
  billion: 1e9, billionth: 1e9, trillion: 1e12, trillionth: 1e12
};
const _EN_CONNECT = { and: true };

// Spanish cardinals and ordinals. Hundreds are distinct words (additive, no
// separate "hundred" multiplier); "mil"/"millon" start a new group.
const _ES_SMALL = {
  cero: 0, uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21,
  veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90,
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300,
  trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500,
  quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700,
  setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900,
  novecientas: 900,
  primero: 1, primer: 1, primera: 1, segundo: 2, segunda: 2, tercero: 3,
  tercer: 3, tercera: 3, cuarto: 4, cuarta: 4, quinto: 5, quinta: 5,
  sexto: 6, sexta: 6, septimo: 7, septima: 7, octavo: 8, octava: 8,
  noveno: 9, novena: 9, decimo: 10, decima: 10, undecimo: 11, duodecimo: 12,
  vigesimo: 20, vigesima: 20, trigesimo: 30, trigesima: 30, cuadragesimo: 40,
  quincuagesimo: 50, sexagesimo: 60, septuagesimo: 70, octogesimo: 80,
  nonagesimo: 90, centesimo: 100
};
const _ES_SCALE = { mil: 1e3, millon: 1e6, millones: 1e6, billon: 1e12, billones: 1e12 };
const _ES_CONNECT = { y: true };

// Turn every maximal run of number-words into one numeric fact. `hundred` may
// be null (Spanish, where hundreds live in `small`). `connectRule(current,
// lastWasHundredOrScale, nextWord, small)` decides whether the connector word
// right before `nextWord` continues THIS same compound number, so a mere
// enumeration ("one and two", "una y dos") is never misread as one summed
// value -- see the per-language rules below.
function _spelledFacts(text, small, hundred, scale, connect, connectRule) {
  const out = [];
  if (!text) return out;
  const toks = [];
  const tokRe = /[A-Za-z\u00c0-\u024f]+/g;
  let m;
  while ((m = tokRe.exec(text)) !== null) {
    toks.push({ w: _normWord(m[0]), start: m.index, end: m.index + m[0].length });
  }
  const isNum = (t) => !!t && (
    Object.prototype.hasOwnProperty.call(small, t.w) ||
    (hundred && Object.prototype.hasOwnProperty.call(hundred, t.w)) ||
    Object.prototype.hasOwnProperty.call(scale, t.w));

  let i = 0;
  while (i < toks.length) {
    if (!isNum(toks[i])) { i++; continue; }
    let result = 0, current = 0, seen = false, sawSmall = false, lastWasHundredOrScale = false;
    const firstStart = toks[i].start;
    let lastEnd = toks[i].start, j = i;
    while (j < toks.length) {
      const t = toks[j];
      if (isNum(t)) {
        const w = t.w;
        if (Object.prototype.hasOwnProperty.call(small, w)) {
          current += small[w];
          sawSmall = true;
          lastWasHundredOrScale = false;
        } else if (hundred && Object.prototype.hasOwnProperty.call(hundred, w)) {
          current = (current === 0 ? 1 : current) * hundred[w];
          lastWasHundredOrScale = true;
        } else {
          result += (current === 0 ? 1 : current) * scale[w];
          current = 0;
          lastWasHundredOrScale = true;
        }
        seen = true;
        lastEnd = t.end;
        j++;
      } else if (Object.prototype.hasOwnProperty.call(connect, t.w) &&
                 j + 1 < toks.length && isNum(toks[j + 1]) &&
                 connectRule(current, lastWasHundredOrScale, toks[j + 1].w, small)) {
        j++; // connector ("and" / "y") continuing THIS compound number
      } else {
        break;
      }
    }
    // A run made ONLY of scale/hundred words ("billion", "millones") is not a
    // spelled number: it is the magnitude of an adjacent digit ("$107 billion"),
    // already priced into that digit's fact. Emitting it caused false
    // "Missing figure: billion" reports.
    if (seen && !sawSmall) seen = false;
    if (seen) {
      const value = result + current;
      out.push({
        raw: text.slice(firstStart, lastEnd),
        start: firstStart,
        end: lastEnd,
        value: value,
        key: String(value),
        magnitude: 1,
        spelled: true
      });
    }
    i = j > i ? j : i + 1;
  }
  return out;
}

// ES "y" only continues a genuine COMPOUND tens+units ("treinta y dos" = 32,
// "doscientos treinta y dos" = 232): the value accumulated so far in this
// group must be a bare tens (20..90, a multiple of ten) and the word right
// after "y" a bare unit (1-9). This blocks an ENUMERATION like "una y dos"
// (one and two) from being misread as a single summed value (1+2=3).
function _esConnectRule(current, lastWasHundredOrScale, nextWord, small) {
  if (current < 20 || current % 10 !== 0) return false;
  const v = small[nextWord];
  return v >= 1 && v <= 9;
}

// EN "and" only continues right after a HUNDRED/scale word ("one hundred and
// five", "two thousand and five"): blocks an enumeration like "one and two"
// from being misread as a single summed value (1+2=3).
function _enConnectRule(current, lastWasHundredOrScale) {
  return lastWasHundredOrScale;
}

/**
 * Facts for numbers written out in words. Same shape as Final Check's
 * extractNumbers, plus spelled:true. lang 'en' for source text, 'es' for target.
 */
export function spelledNumberFacts(text, lang) {
  if (!text) return [];
  return lang === 'en'
    ? _spelledFacts(text, _EN_SMALL, _EN_HUNDRED, _EN_SCALE, _EN_CONNECT, _enConnectRule)
    : _spelledFacts(text, _ES_SMALL, null, _ES_SCALE, _ES_CONNECT, _esConnectRule);
}
