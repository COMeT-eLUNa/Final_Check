/**
 * COMeT - Spanish small-number STYLE rule (UN Spanish house style)
 * ================================================================
 * As a general rule, numbers ONE to TEN (inclusive), cardinal or ordinal, are
 * written out IN WORDS in Spanish, and ELEVEN onward IN FIGURES. This module
 * detects deviations IN THE TARGET (Spanish) and is shared by the QA Checker
 * and Final Check.
 *
 * CONSERVATIVE: many contexts legitimately use a figure for 1-10 and are
 * EXCLUDED. Besides dates, decimals, thousands groups and ranges, these are the
 * UN exceptions, which require the figure:
 *   1. Agenda items          "el tema 7 del programa"
 *   2. Ages                  "ni\u00f1os de 2 a 7 a\u00f1os de edad"   (a duration --
 *                            "durante cinco a\u00f1os" -- keeps the word style)
 *   3. Degrees, minutes and seconds (latitude/longitude), degrees of
 *      temperature or density      "4\u00b0 de latitud norte", "3 \u00b0C"
 *   4. Clock times           "a las 4.00 horas"
 *   5. Weights and measures  "9 kg", "2 m", "2 metros"
 *   6. Series, articles, sections, pages, paragraphs   "art\u00edculo 4, p\u00e1rrafo 6"
 *   7. Sums of money         "4 chelines", "5 francos"
 *   8. Rates, percentages, proportions and arithmetic  "1 %",
 *      "en la proporci\u00f3n de 5 a 1", "dividido por 4"
 *   9. Voting results        "por 25 votos contra 1 y ninguna abstenci\u00f3n"
 * plus the reference numbers of number-format-es.js (article, paragraph,
 * resolution, page, table, figure, note, chapter, annex, No., tema, serie...).
 * Findings are meant to be surfaced as a low-severity WARNING, never an error.
 *
 * Returns an array of { start, end, value, kind, ordinal } where kind is
 *   'word'  -> a figure 1-10 that should be spelled out, or
 *   'digit' -> a spelled number 11-99 that should be in figures.
 *
 * ASCII ONLY: any non-ASCII character is written as a \uXXXX escape.
 */

import { spelledNumberFacts } from './number-words.js';
import { isReferenceNumber } from './number-format-es.js';
import { urlSpans, overlapsUrl } from './url-spans.js';

// ACCENTS. Every pattern below is written WITHOUT accents and matched against
// a de-accented copy of the text, so a target that dropped a tilde ("anos",
// "dolares") is treated exactly like the correct spelling. Only booleans are
// taken from these tests, never offsets.
function _flat(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const _MONTH = /^\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/i;
const _DAYPART = /^\s+de\s+la\s+(?:manana|tarde|noche|madrugada)\b/i;
// A measurement unit / currency ABBREVIATION right after the figure (optionally
// one space). Longer forms come first so "km/h" is not cut down to "km".
const _UNIT = /^[ \u00a0\u202f]?(?:km\/h|km2|km|cm|mm|kg|mg|g|ml|cl|dl|l|t|ha|min|kWh|kW|MW|GW|m2|m3|m|s|h|USD|EUR|GBP|CHF)\b/;
// SYMBOLS, matched without a word boundary: there can be no boundary after
// "4\u00b0" when a space follows, which is why "4\u00b0 de latitud norte" used to be
// flagged. Degrees (latitude, temperature, density) and the minutes/seconds of
// a coordinate are always written in figures.
const _SYMBOL = /^[ \u00a0\u202f]?(?:\u00b0|['\u2032\u2019]|["\u201d\u2033]|\u20ac|\$)/;
// A unit written OUT IN WORDS: "2 metros", "9 kilogramos", "3 grados".
const _UNIT_WORD = /^[ \u00a0\u202f]+(?:metros?|kilometros?|centimetros?|milimetros?|kilogramos?|gramos?|miligramos?|toneladas?|litros?|mililitros?|hectareas?|millas?|pies?|pulgadas?|grados?|nudos?|vatios?|kilovatios?|megavatios?|julios?|calorias?|bytes?|megabytes?|gigabytes?|terabytes?)\b/i;
// Money written out in words: "4 chelines", "5 francos", "3 dolares".
// A magnitude word after the figure: "2 millones" is written in figures, like any amount.
const _MAGNITUDE = /^[ \u00a0\u202f]+(?:millones?|millon|mil|billones?|billon|millardos?)\b/i;
const _MONEY_WORD = /^[ \u00a0\u202f]+(?:dolares?|dolar|euros?|euro|francos?|chelines?|chelin|libras?|pesos?|yenes?|yuanes?|rublos?|coronas?|dinares?|dinar|rupias?|centavos?|centimos?|marcos?|florines?)\b/i;
// Clock / "horas" right after the figure, and "a las 4" before it.
const _CLOCK = /^\s*(?:horas?\b|h\b)/i;
const _CLOCK_PRE = /\ba[ \u00a0]+las[ \u00a0]*$/i;
// AGE. "ninos de 7 anos" is an age (figures); "durante cinco anos" is a
// duration and keeps the word style, so the figure is only excused when an age
// marker introduces it or "de edad" follows.
const _YEARS = /^[ \u00a0\u202f]+anos?\b/i;
const _AGE_PRE = /\b(?:de|desde|hasta|entre|menores?[ \u00a0]+de|mayores?[ \u00a0]+de|edad[ \u00a0]+de|partir[ \u00a0]+de(?:[ \u00a0]+los)?)[ \u00a0]*$/i;
const _AGE_TAIL = /^[ \u00a0\u202f]+anos?[ \u00a0]+de[ \u00a0]+edad\b/i;
// VOTING RESULTS: "por 25 votos contra 1 y ninguna abstencion".
const _VOTE_TAIL = /^[ \u00a0\u202f]+(?:votos?|abstenciones?|abstencion|a[ \u00a0]+favor|en[ \u00a0]+contra)\b/i;
// The figure AFTER "contra" / "a favor" only counts as a vote tally when the
// same sentence already said "votos": "contra 3 paises" is not a tally.
const _VOTE_PRE = /votos?\b[^.;]*\b(?:contra|favor(?:[ \u00a0]+de)?|abstenciones?)[ \u00a0]*$/i;
// MATHEMATICAL EXPRESSIONS: "dividido por 4", "elevado a 3". The operator word
// is required -- a bare "por 3" is ordinary prose.
const _MATH_PRE = /\b(?:dividid[oa]s?|multiplicad[oa]s?|elevad[oa]s?|sumad[oa]s?|restad[oa]s?|potencia[ \u00a0]+de)[ \u00a0]*(?:por|a|entre)?[ \u00a0]*$/i;

// A LIST OF FIGURE + CODE pairs, as in a staffing table: "1 SGA, 1 SSG, 1 D-2,
// 4 D-1, 7 SG (CP) y 413 CL". Each code is upper case, optionally with a grade
// ("D-2", "P-2/1") and a bracketed category ("(CP)"). Three pairs or more make
// it a table written as a sentence, whose figures stay figures.
const _CODE = '[A-Z][A-Z0-9]*(?![a-z\\u00e0-\\u024f])(?:-\\d+(?:\\/\\d+)?)?(?:[ \\u00a0]\\([A-Z]{1,4}\\))?';
const _PAIR = '\\d+[ \\u00a0\\u202f]+' + _CODE;
const _CODE_LIST = new RegExp('(?:^|[\\s(])' + _PAIR + '(?:\\s*(?:,|;|\\by\\b|\\be\\b)\\s*' + _PAIR + '){2,}');

/**
 * @param {string} text  target (Spanish) text
 * @param {string} [source]  English source, when the caller has it: a figure that
 *   opens both texts ("1 See..." / "1 V\u00e9ase...") is a footnote or list number.
 * @returns {Array<{start:number,end:number,value:number,kind:string,ordinal:boolean}>}
 */
export function smallNumberStyleFindings(text, source) {
    const out = [];
    if (!text) return out;
    const isCodeList = _CODE_LIST.test(text);
    const srcLead = /^\s*(\d+)\s/.exec(source || '');

    // The rule is about PROSE: it only applies to alphanumeric segments that
    // actually carry text. A purely numeric segment (a table cell such as
    // "9 608", a figure on its own line, a code) is never asked to spell its
    // numbers out. Require at least one real word (2+ letters).
    if (!/[A-Za-z\u00c0-\u024f]{2,}/.test(text)) return out;

    // A number cited as part of a URL (a footnote link, "#page=7", "%20") is
    // an identifier, not a quantity: it is never asked to be spelled out or in
    // figures, in either direction.
    const uSpans = urlSpans(text);

    // ---- Direction 1: a FIGURE 1-10 that should be a WORD ----
    const re = /\d+/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        const start = m.index, end = start + m[0].length;
        const value = parseInt(m[0], 10);
        if (value < 1 || value > 10) continue;
        if (overlapsUrl(uSpans, start, end)) continue;

        // Leading digits of a LARGER grouped number ("2.600", "7,000"): this
        // token is not a standalone 1-10 value, it is the first group of a
        // bigger figure -> skip (also keeps the ordinal-suffix parser below
        // from ever seeing it).
        if (/^[.,]\d/.test(text.slice(end))) continue;

        // Same, but with the SPACE thousands separator used in UN Spanish
        // ("9 608", "2 793", "1 005 300"): the small token is the thousands
        // group of a bigger figure, never a standalone 1-10 value. Checked in
        // both directions: "9" in "9 608" and "005" in "1 005".
        if (/^[ \u00a0\u202f]\d{3}(?![\d])/.test(text.slice(end))) continue;
        if (/\d[ \u00a0\u202f]$/.test(text.slice(Math.max(0, start - 2), start))) continue;

        const before = start > 0 ? text[start - 1] : '';
        // Glued to another digit, a number separator, a range dash, a ratio/date
        // slash, a colon (time), a currency sign or a letter (code like "5G"):
        // not a bare small number -> skip.
        if (/[\d.,\/:\-\u2013\u2014$\u20ac%A-Za-z\u00c0-\u024f]/.test(before)) continue;

        // Optional ordinal suffix right after ("3er", "3.\u00ba", "3o", "3\u00aa").
        const rest = text.slice(end);
        const om = /^(\.?)(er|os|as|o|a|\u00ba|\u00aa)(?![A-Za-z\u00c0-\u024f])/.exec(rest);
        const ordinal = !!om;
        const sufLen = ordinal ? om[0].length : 0;
        const tail = text.slice(end + sufLen);

        if (!ordinal) {
            // A figure glued to a letter ("5G", "3D", "4K") is a code -> skip.
            if (/^[A-Za-z\u00c0-\u024f]/.test(tail)) continue;
            // Accent-insensitive copies for the word-based tests below.
            const tailF = _flat(tail);
            if (/^\s*%/.test(tail)) continue;                 // percentage: "1 %"
            if (_UNIT.test(tail)) continue;                    // "9 kg", "2 m"
            if (_SYMBOL.test(tail)) continue;                  // "4\u00b0", "3 \u00b0C", "15' 30\""
            if (_UNIT_WORD.test(tailF)) continue;              // "2 metros", "3 grados"
            if (_MONEY_WORD.test(tailF)) continue;             // "4 chelines", "5 francos"
            if (_MAGNITUDE.test(tailF)) continue;              // "2 millones", "3 mil"
            if (_VOTE_TAIL.test(tailF)) continue;              // "25 votos", "2 abstenciones"
            if (_CLOCK.test(tail)) continue;                   // "3 horas"
            if (_MONTH.test(tailF)) continue;                  // "5 de marzo"
            if (_DAYPART.test(tailF)) continue;                // "3 de la tarde"
            // Numeric series/range: "1, 2 y 3", "3 y 4", "de 3 a 5", "del 1 al 12
            // de julio" (a date range: its first day is a date too), and the
            // proportions of rule 9: "en la proporcion de 5 a 1".
            if (/^\s*(?:,|y|o|al|a|-|\u2013)\s*\d/.test(tail)) continue;
            const pre = text.slice(Math.max(0, start - 6), start);
            if (/\d\s*(?:,|y|o|al|a|-|\u2013)\s*$/.test(pre)) continue;
            // AGE: only when an age marker introduces it or "de edad" follows.
            if (_YEARS.test(tailF) &&
                (_AGE_TAIL.test(tailF) || _AGE_PRE.test(_flat(text.slice(Math.max(0, start - 24), start))))) continue;
            // A longer look-behind for the contexts that need one.
            const preLong = _flat(text.slice(Math.max(0, start - 60), start));
            if (_CLOCK_PRE.test(preLong)) continue;            // "a las 4"
            if (_MATH_PRE.test(preLong)) continue;             // "dividido por 4"
            if (_VOTE_PRE.test(preLong)) continue;             // "...votos contra 1"
        }

        if (isReferenceNumber(text, start)) continue;          // "articulo 5"

        // The number IS the whole segment (a bare paragraph/list number, with
        // or without trailing punctuation: "2.", "3)", "4"): not prose, so the
        // spell-out style does not apply. A number used mid-sentence keeps
        // being flagged ("hay 2 casos").
        const wholeBefore = text.slice(0, start);
        if (/^\s*$/.test(wholeBefore) && /^[.):]?\s*$/.test(tail)) continue;

        // The footnote (or list) number that opens the segment, followed by its
        // text: "1 V\u00e9ase...". Only when the source opens with the same figure.
        if (srcLead && srcLead[1] === m[0] && /^\s*$/.test(wholeBefore) &&
            /^[ \u00a0\u202f]+[A-Z\u00c0-\u00de\u00bf\u00a1"\u201c\u00ab(]/.test(tail)) continue;

        // A figure + code pair inside a staffing-table list ("1 SGA, 1 SSG, 1 D-2").
        if (isCodeList && new RegExp('^[ \\u00a0\\u202f]+' + _CODE).test(tail)) continue;

        out.push({ start, end: end + sufLen, value, kind: 'word', ordinal });
    }

    // ---- Direction 2: a spelled number 11-99 that should be a FIGURE ----
    for (const f of spelledNumberFacts(text, 'es')) {
        if (!Number.isInteger(f.value)) continue;
        if (f.value < 11 || f.value > 99) continue;            // 1-10 stay words; 100+ often spelled/approximate
        if (overlapsUrl(uSpans, f.start, f.end)) continue;
        const pre = text.slice(Math.max(0, f.start - 8), f.start);
        if (/siglo\s+$/i.test(pre)) continue;                  // "el siglo veinte" (centuries are spelled)
        // An ORDINAL is written in words: "septuagesimo noveno periodo de sesiones", "vigesimo aniversario".
        if (/[e\u00e9]sim[oa]|d[e\u00e9]cim[oa]/i.test(f.raw)) continue;
        // A sentence never OPENS with figures: "Veintidos Estados votaron..." is right as it is.
        if (/(?:^|[.!?]\s+)[\s"'\u00ab\u201c\u2018(\u00bf\u00a1]*$/.test(text.slice(0, f.start))) continue;
        out.push({ start: f.start, end: f.end, value: f.value, kind: 'digit', ordinal: false });
    }

    out.sort((a, b) => a.start - b.start);
    return out;
}
