/**
 * COMeT - EN -> ES number & time formatting (UN Spanish style)
 * =============================================================
 * Single source of truth for the numeric/time formatting rules, shared by:
 *   - QA Checker (modules/qa-checker/basic-checks.js): DETECTS wrong formats.
 *   - Editor numerals filter/converter (modules/paragraph-injector): FIXES them.
 *
 * Rules (all conservative -- when in doubt, do nothing):
 *   - Time      : EN 12h + a.m./p.m.  ->  ES 24h with '.' + "horas".
 *   - Decimal   : EN '.'  ->  ES ','.
 *   - Thousands : EN space -> ES space; EN ',' -> ES '.'; a plain integer of
 *                 4+ digits gets the ES '.' separator, except years (4-digit
 *                 1800-2199) and reference numbers (pages, legal/postal
 *                 numbering...). A space instead of the '.' is accepted only
 *                 when the target is that figure alone (a table cell).
 *
 * ASCII ONLY: any non-ASCII character is written as a \uXXXX escape.
 */

import { urlSpans } from './url-spans.js';

// True when two [start,end) spans overlap.
function _spansOverlap(spans, s, e) {
    return spans.some(sp => s < sp.end && e > sp.start);
}

// Group a digit string in threes from the right with the given character.
// "1000" + "." -> "1.000"; "75014" + " " -> "75 014".
function _group(digits, ch) {
    if (digits.length <= 3) return digits;
    let out = '', count = 0;
    for (let i = digits.length - 1; i >= 0; i--) {
        out = digits[i] + out;
        count++;
        if (count % 3 === 0 && i !== 0) out = ch + out;
    }
    return out;
}

// Build a regex source that matches a specific number string literally,
// treating any space as "any kind of space" and escaping the period.
function _numToRegex(numStr) {
    let r = '';
    for (const ch of numStr) {
        if (ch === ' ' || ch === '\u00a0' || ch === '\u202f') r += '[ \\u00a0\\u202f]';
        else if (ch === '.') r += '\\.';
        else r += ch;
    }
    return r;
}

// Spans in txt where numStr appears as a standalone number (not glued to
// other digits), skipping any span already consumed elsewhere.
function _standaloneSpans(txt, numStr, exclude) {
    const re = new RegExp('(?<![\\d.,])' + _numToRegex(numStr) + '(?![\\d])', 'g');
    const out = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        if (exclude && _spansOverlap(exclude, m.index, m.index + m[0].length)) continue;
        out.push({ start: m.index, end: m.index + m[0].length });
    }
    return out;
}

// Keywords (EN source + ES target) that mark a following number as an
// identifier (page, article, law, postal code, year label, SDG target/goal
// number...), NOT a quantity, so it needs no thousands separator, a kept '.'
// is not decimal, and it is never asked to be spelled out in words.
const _REF_KEYWORDS = /\b(?:notes?|notas?|art(?:icle|\.|\u00edculo|iculo)s?|arts|paragraphs?|par(?:a|r)?\.?|p\u00e1rrs?|p(?:\u00e1|a)gs?|p(?:\u00e1|a)rrafos?|sections?|secci(?:\u00f3n|ones)|rules?|reglas?|chapters?|cap(?:\u00ed|i)tulos?|resolution|resoluci(?:\u00f3|o)n|decision|decisi(?:\u00f3|o)n|annex|anexo|appendix|ap(?:\u00e9|e)ndice|figures?|figuras?|tables?|cuadros?|tablas?|items?|incisos?|clauses?|cl(?:\u00e1|a)usulas?|subparagraphs?|pages?|p(?:\u00e1|a)ginas?|verses?|versos?|columns?|columnas?|lines?|l(?:\u00ed|i)neas?|laws?|leyes?|ley|acts?|codes?|c(?:\u00f3|o)digos?|boxes?|apartados?|rooms?|salas?|conferencias|conference\s+rooms?|versions?|versi(?:\u00f3|o)n|standard|norma|iso|document|documento|no\.?|n(?:o|\u00fam|um)\.?|number|targets?|metas?|goals?|objetivos?|temas?|agenda\s+items?|series?|nivel(?:es)?|levels?|grados?|grades?|estadios?|stages?|fases?|phases?|categor(?:\u00eda|ia)s?|categor(?:y|ies)|tipos?|types?|clases?|class(?:es)?|variantes?|variants?|modelos?|models?|etapas?|steps?|ciclos?|cycles?|rondas?|rounds?|turnos?|shifts?|prioridad(?:es)?|priorit(?:y|ies)|opci(?:\u00f3n|on|ones)|options?|escenarios?|scenarios?|hip(?:\u00f3|o)tesis|hypothes(?:is|es)|grupos?|groups?|pilar(?:es)?|pillars?|bandas?|bands?|tramos?|plantas?|floors?|pisos?|vols?|volumes?|vol(?:\u00fa|u)men(?:es)?|tomos?|actions?|acci(?:\u00f3|o)n(?:es)?)\s*[:#.]?\s*$/i; // Volumes and numbered actions

// A plain figure joined by a HYPHEN to a short piece of a code -- an upper-case
// letter or a run of 1-3 digits -- is part of an IDENTIFIER, not a quantity:
// eLUNa job numbers ("25-14129"), phone numbers ("963-12345"), ISBNs
// ("978-92-1-101234-5"), "S-12345", "ISO-14001". It never takes a thousands
// separator. Deliberately narrow so a real figure is still checked: an en dash
// ("10000\u201320000") or a hyphen against another 4+ digit run ("10000-20000")
// reads as a RANGE, and a lower-case word ("10000-strong") as a compound.
const _HYPHENS = '[-\u2010\u2011]';
const _CODE_LEFT = new RegExp('(?:^|[^\\d.,])([A-Z]|\\d{1,3})' + _HYPHENS + '$');
const _CODE_RIGHT = new RegExp('^' + _HYPHENS + '([A-Z]|\\d{1,3})(?![\\d.,])');

function _isCodePiece(txt, start, end) {
    return _CODE_LEFT.test(txt.slice(Math.max(0, start - 6), start)) ||
           _CODE_RIGHT.test(txt.slice(end, end + 6));
}

function _isRefContext(txt, start) {
    const before = txt.slice(Math.max(0, start - 28), start);
    return _REF_KEYWORDS.test(before);
}

// A Security Council resolution cited by number and year, "1267 (1999)", "2253 (2015)": the
// figure followed by a year in brackets is an identifier, never a quantity, also with no
// "resolution" before it (lists and tables of resolutions).
function _isNumberYearRef(txt, end) {
    return /^[ \u00a0]?\((?:1[89]|2[01])\d{2}\)/.test(txt.slice(end, end + 8));
}

// A quantity word right after the figure: "3.5 million", "5.3 per cent". A
// numbering label is never followed by one of these, so this is what keeps a
// real decimal from being mistaken for a section number.
const _QUANTITY_TAIL = /^[ \u00a0\u202f]*(?:millions?|billions?|trillions?|per[ \u00a0\u202f]?cent|%|millones?|mill\u00f3n|billones?|bill\u00f3n|mil(?:es)?\b)/i;

/** Position right after `lit` when the text OPENS with it (only whitespace or
 *  a bullet before), else -1. */
function _openingTokenEnd(txt, lit) {
    const t = String(txt || '');
    const lead = /^[\s\u2022\u00b7-]*/.exec(t)[0].length;
    return t.slice(lead, lead + lit.length) === lit ? lead + lit.length : -1;
}

/**
 * True when "14.2" is a NUMBERING LABEL (a section, subsection or numbered
 * paragraph) rather than a decimal figure.
 *
 * Three conditions, all required, so a real decimal is never silenced:
 *   1. The token OPENS the text -- the position a label lives in. A decimal
 *      inside a sentence keeps being checked as always.
 *   2. BOTH sides open with the SAME literal. A label is copied across
 *      untranslated; a quantity is converted ("3.5 million" -> "3,5 millones"),
 *      so the target would not open with "3.5".
 *   3. What follows is a TITLE: nothing, or whitespace and a capital letter.
 *      A quantity word ("million", "per cent") or a lower-case continuation
 *      disqualifies it.
 */
function _isSectionLabel(source, target, n, lit) {
    if (!/^[\s\u2022\u00b7-]*$/.test(source.slice(0, n.start))) return false;
    const sEnd = _openingTokenEnd(source, lit);
    const tEnd = _openingTokenEnd(target, lit);
    if (sEnd === -1 || tEnd === -1) return false;
    const sTail = source.slice(sEnd), tTail = target.slice(tEnd);
    if (_QUANTITY_TAIL.test(sTail) || _QUANTITY_TAIL.test(tTail)) return false;
    const titleish = (s) => /^[\s\u00a0]*[.):]?[\s\u00a0]*$/.test(s) ||
                            /^[\s\u00a0]+[\p{Lu}\u00bf\u00a1"'\u201c\u00ab]/u.test(s);
    return titleish(sTail) && titleish(tTail);
}

/**
 * True when the number at position `start` follows a reference keyword
 * (article, paragraph, resolution, page, table, figure, note, chapter,
 * annex, No., number...), so it is an identifier, not a quantity. Shared with
 * the small-number style rule so "articulo 5" / "pagina 3" are never asked to
 * be spelled out.
 */
export function isReferenceNumber(txt, start) {
    return _isRefContext(txt, start);
}

// Find English clock times: "1:45 pm", "01.45 p. m.", "9am", "12:00 a.m."...
// Contemplates every spacing/casing/punctuation variant of a.m./p.m.
function _findEnTimes(txt) {
    const re = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\s*\.?\s*m\s*\.?(?![a-z\d\u00e1\u00e9\u00ed\u00f3\u00fa])/gi;
    const out = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        const h = parseInt(m[1], 10);
        if (h < 1 || h > 12) continue;
        const mm = (m[2] != null) ? m[2] : null;
        if (mm != null && parseInt(mm, 10) > 59) continue;
        out.push({ h, mm, rawH: m[1], mer: m[3].toLowerCase(), start: m.index, end: m.index + m[0].length });
    }
    return out;
}

// Expected Spanish 24h rendering of a parsed English time, e.g. "13.45",
// "00.00" (midnight), "12.00" (noon), "9.00", "01.45" (leading zero mirrored).
function _toEs24(t) {
    let H;
    if (t.mer === 'p') H = (t.h === 12) ? 12 : t.h + 12;   // 12 pm -> 12
    else H = (t.h === 12) ? 0 : t.h;                        // 12 am -> 0
    let Hstr;
    if (H >= 10) {
        Hstr = String(H);
    } else {
        // Leading zero: mirror the source; midnight is always "00".
        const zero = (t.rawH.length === 2) || (t.h === 12 && t.mer === 'a');
        Hstr = zero ? ('0' + H) : String(H);
    }
    const MM = (t.mm != null) ? t.mm : '00';               // always with minutes
    return Hstr + '.' + MM;
}

// Find Spanish 24h times written as "13.45 horas". Several times share one "horas": "10.00 a 13.00 horas",
// "de las 10.00 a las 13.00 horas", "a las 10.00, 12.30 y 15.00 horas".
function _findEsTimes(txt) {
    const re = /\b(\d{1,2})\.(\d{2})(?=(?:\s*(?:,|[-\u2010-\u2013]|\b(?:a|y|e|o|u|hasta)\b)\s*(?:las?\s+)?\d{1,2}\.\d{2}){0,6}\s*horas?\b)/gi;
    const out = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        out.push({ key: m[1] + '.' + m[2], start: m.index, end: m.index + m[0].length });
    }
    return out;
}

// True when the target is nothing but this figure (a table cell): optional
// sign, brackets and closing punctuation around it. Only there may a plain
// source integer be grouped with a space instead of the Spanish period.
function _isFigureOnly(target, numStr) {
    const core = String(target || '')
        .replace(/^[\s(\[\-\u2212]+/, '')
        .replace(/[\s)\].,;:]+$/, '');
    return new RegExp('^' + _numToRegex(numStr) + '$').test(core);
}

// A plain 4-digit integer read as a year (no thousands separator in either
// language): 1800-2199.
function _isYearLike(digits) {
    if (digits.length !== 4) return false;
    const v = Number(digits);
    return v >= 1800 && v <= 2199;
}

// True when the number sits in a run of figures separated by spaces, as in a
// telephone number ("+41 22 917 1234"): a piece of it, not a quantity.
function _inDigitRun(txt, start, end) {
    return /\d[ \u00a0]$/.test(txt.slice(Math.max(0, start - 2), start))
        || /^[ \u00a0]\d/.test(txt.slice(end, end + 2));
}

// Find English number tokens (source), classifying the thousands separator
// (space / comma / none) and any decimal part.
function _findEnNumbers(txt, exclude) {
    const re = /(?<![\d.,A-Za-z\/])(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+|\d+)(?![\dA-Za-z\/])/g;
    const uSpans = urlSpans(txt);
    const out = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        const raw = m[0];
        const start = m.index, end = start + raw.length;
        if (exclude && _spansOverlap(exclude, start, end)) continue;
        if (_spansOverlap(uSpans, start, end)) continue;
        let sep = null, intPart, dec = null;
        if (/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:\.\d+)?$/.test(raw)) {
            sep = 'space';
            const dot = raw.indexOf('.');
            intPart = (dot === -1 ? raw : raw.slice(0, dot)).replace(/[ \u00a0\u202f]/g, '');
            dec = dot === -1 ? null : raw.slice(dot + 1);
        } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)) {
            sep = 'comma';
            const dot = raw.indexOf('.');
            intPart = (dot === -1 ? raw : raw.slice(0, dot)).replace(/,/g, '');
            dec = dot === -1 ? null : raw.slice(dot + 1);
        } else if (/^\d+\.\d+$/.test(raw)) {
            const dot = raw.indexOf('.');
            intPart = raw.slice(0, dot);
            dec = raw.slice(dot + 1);
        } else {
            intPart = raw;
        }
        out.push({ raw, start, end, sep, int: intPart, dec });
    }
    return out;
}

// Find ANY number token (works for EN source or ES target), returning the raw
// text, its span, and a "key" of just the digits (separators stripped) so a
// source number can be matched to its target counterpart regardless of format.
function _findNumberTokens(txt) {
    const re = /(?<![\d.,A-Za-z\/])(?:\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d+)?|\d+[.,]\d+|\d+)(?![\dA-Za-z\/])/g;
    const out = [];
    let m;
    while ((m = re.exec(txt)) !== null) {
        out.push({ raw: m[0], start: m.index, end: m.index + m[0].length, key: m[0].replace(/[^\d]/g, '') });
    }
    return out;
}

// Spanish ordinals written as figure + raised letters, in the target. Two
// checks:
//   (1) NO period before the raised letters: "23er", "50\u00ba" -- never
//       "23.er" / "50.\u00ba". (A decimal like "3.5" is not matched.)
//   (2) MASCULINE letter: an ordinal whose unit digit is 1 (except 11) or 3
//       apocopates ("primer"/"tercer"), so it takes the raised "er":
//       21er, 23er, 31er, 33er, 101er, 113er... Any OTHER masculine ordinal
//       takes "\u00ba" (2\u00ba, 11\u00ba, 20\u00ba, 22\u00ba). Feminine ordinals
//       (a / \u00aa) never apocopate and are left to rule (1) only.
function _checkOrdinalFormat(target) {
    if (!target) return null;
    const uSpans = urlSpans(target);
    const re = /(?<![A-Za-z\u00c0-\u024f\d])(\d+)(\.?)(er|os|as|o|a|\u00ba|\u00aa)(?![A-Za-z\u00c0-\u024f])/gi;
    let m;
    while ((m = re.exec(target)) !== null) {
        if (_spansOverlap(uSpans, m.index, m.index + m[0].length)) continue;
        const digits = m[1], dot = m[2], suf = m[3].toLowerCase();
        const actual = digits + dot + m[3];
        const n = parseInt(digits, 10);
        // The "er" apocope is SINGULAR masculine only. Plurals ("terceros" ->
        // "3.os") never apocopate, so "os" is excluded from the letter rule.
        const mascSingular = (suf === 'er' || suf === 'o' || suf === '\u00ba');

        // (2) Masculine "er" vs "\u00ba".
        if (mascSingular) {
            const needsEr = (n % 10 === 1 && n % 100 !== 11) || (n % 10 === 3);
            const isEr = (suf === 'er');
            if (needsEr && !isEr) {
                return {
                    message: "Ordinal: a masculine ordinal ending in 1 (except 11) or 3 takes the raised \"er\" (write '" + digits + "er', not '" + actual + "')",
                    sourceHighlights: [],
                    highlights: [{ start: m.index, end: m.index + m[0].length }]
                };
            }
            if (!needsEr && isEr) {
                return {
                    message: "Ordinal: this masculine ordinal does not take \"er\" (write '" + digits + "\u00ba', not '" + actual + "')",
                    sourceHighlights: [],
                    highlights: [{ start: m.index, end: m.index + m[0].length }]
                };
            }
        }

        // (1) No period before the raised letters.
        if (dot) {
            return {
                message: "Ordinal format: no period before the raised letters (write '" + digits + m[3] + "', not '" + actual + "')",
                sourceHighlights: [],
                highlights: [{ start: m.index, end: m.index + m[0].length }]
            };
        }
    }
    return null;
}

// Percentages in the target must be written "N %": the figure, ONE space
// (normal or non-breaking) and then '%'. Flag a figure glued to '%' ("4%" ->
// "4 %") and an untranslated "per cent" / "percent" after a figure. Spelled
// figures ("cinco por ciento") are handled by the small-number style rule.
function _checkPercent(target) {
    if (!target) return null;
    const uSpans = urlSpans(target);
    // (a) A '%' whose immediately preceding character is a digit (no space).
    let idx = -1;
    while ((idx = target.indexOf('%', idx + 1)) !== -1) {
        if (_spansOverlap(uSpans, idx, idx + 1)) continue;
        if (idx > 0 && /\d/.test(target[idx - 1])) {
            let s = idx;
            while (s > 0 && /[\d.,\u00a0\u202f]/.test(target[s - 1])) s--;
            const fig = target.slice(s, idx);
            return {
                message: "Percentage: put a space between the figure and the % sign (write '" + fig + " %', not '" + fig + "%')",
                sourceHighlights: [],
                highlights: [{ start: s, end: idx + 1 }]
            };
        }
    }
    // (b) "per cent" / "percent" left untranslated after a figure in the target.
    const pc = /(\d[\d.,\u00a0\u202f ]*)\s*per\s?cent\b/i.exec(target);
    if (pc && !_spansOverlap(uSpans, pc.index, pc.index + pc[0].length)) {
        const fig = pc[1].trim();
        return {
            message: "Percentage: use the '%' sign in Spanish (write '" + fig + " %', not '" + pc[0].trim() + "')",
            sourceHighlights: [],
            highlights: [{ start: pc.index, end: pc.index + pc[0].length }]
        };
    }
    return null;
}

/**
 * QA CHECKER entry point. Returns an error result ({message, highlights,
 * sourceHighlights}) on the first formatting problem found, or
 * {verifiedSrcSpans, verifiedTgtSpans} listing the time spans to hide from the
 * digit-count comparison when no formatting problem was found.
 */
export function checkFormatting(source, target, opts) {
    const verifiedSrcSpans = [];
    const verifiedTgtSpans = [];
    // The caller may know this text is a LABEL CONTEXT, where a figure written
    // "14.2" is a section number and never a decimal. Final Check sets it from
    // the DOCX heading style; the QA Checker sets it for a READ-ONLY eLUNa
    // segment, which is how eLUNa presents a paragraph or section number (they
    // arrive as segments of their own and cannot be translated).
    const isLabelContext = !!(opts && (opts.isLabelContext || opts.isHeading));

    // 1. TIME: EN 12h + a.m./p.m. -> ES 24h '.' + "horas"
    const enTimes = _findEnTimes(source);
    if (enTimes.length) {
        const esTimes = _findEsTimes(target);
        const used = new Set();
        for (const t of enTimes) {
            const want = _toEs24(t);
            let hit = -1;
            for (let i = 0; i < esTimes.length; i++) {
                if (!used.has(i) && esTimes[i].key === want) { hit = i; break; }
            }
            if (hit === -1) {
                const remnants = _findEnTimes(target).map(r => ({ start: r.start, end: r.end }));
                return {
                    message: 'Time not converted to 24-hour Spanish format (expected "' + want + ' horas")',
                    sourceHighlights: [{ start: t.start, end: t.end }],
                    highlights: remnants
                };
            }
            used.add(hit);
            verifiedSrcSpans.push({ start: t.start, end: t.end });
            verifiedTgtSpans.push({ start: esTimes[hit].start, end: esTimes[hit].end });
        }
    }

    // 2. NUMBER FORMATTING (thousands & decimal separators)
    const enNums = _findEnNumbers(source, verifiedSrcSpans);
    for (const n of enNums) {
        if (_isRefContext(source, n.start)) continue;
        if (n.sep === null && !n.dec && _isNumberYearRef(source, n.end)) continue;

        // Decimal: EN '.' -> ES ',' (pure decimals, no thousands group).
        if (n.sep === null && n.dec) {
            const lit = n.int + '.' + n.dec;
            // "14.2 Other liabilities" is a SECTION NUMBER, not a decimal, and
            // must keep its period in Spanish. Skipped both when the caller
            // says this is a label context (a heading, a read-only segment) and
            // when the token itself opens the text as a label (_isSectionLabel).
            if (isLabelContext || _isSectionLabel(source, target, n, lit)) continue;
            const spans = _standaloneSpans(target, lit, verifiedTgtSpans);
            if (spans.length) {
                return {
                    message: "Decimal separator: Spanish uses a comma ('" + lit + "' -> '" + n.int + ',' + n.dec + "')",
                    sourceHighlights: [{ start: n.start, end: n.end }],
                    highlights: spans
                };
            }
            // A whole part of 4+ digits ("2500.75") also needs the thousands
            // period ("2.500,75"): go on to the thousands check below.
            if (n.int.length < 4) continue;
        }

        // Thousands separator.
        const digits = n.int;

        // Piece of a hyphenated code ("25-14129"): an identifier, no separator.
        if (n.sep === null && _isCodePiece(source, n.start, n.end)) continue;

        // Reference number ONLY visible in the TARGET: the source keyword may
        // differ or be absent ("Executive Order 14380" -> "decreto num. 14380",
        // "the resolution 1234" -> "la resolucion No. 1234"). If the bare
        // (ungrouped) digits appear in the target preceded there by a
        // reference keyword, it is an identifier in the Spanish rendering, not
        // a quantity, and needs no separator.
        const bareInTarget = _standaloneSpans(target, digits, verifiedTgtSpans);
        const refSpan = bareInTarget.find(sp => _isRefContext(target, sp.start));
        if (refSpan) {
            verifiedSrcSpans.push({ start: n.start, end: n.end });
            verifiedTgtSpans.push(refSpan);
            continue;
        }

        // A plain source integer of 4+ digits takes the Spanish period
        // ("2500" -> "2.500"), except a year. A space ("12 345") is accepted
        // instead only when the target is that figure alone (a table cell);
        // in running text the period is required.
        const decSuffix = n.dec ? (',' + n.dec) : '';
        let requiredChar = null, acceptSpace = false;
        if (n.sep === 'space') requiredChar = ' ';
        else if (n.sep === 'comma') requiredChar = '.';
        else if (n.sep === null && digits.length >= 4 && !(n.dec === null && _isYearLike(digits))
                 && !(digits.length === 4 && _inDigitRun(source, n.start, n.end))) {
            requiredChar = '.';
            acceptSpace = _isFigureOnly(target, _group(digits, ' ') + decSuffix);
        }
        else continue;

        const required = _group(digits, requiredChar) + decSuffix;
        let ok = _standaloneSpans(target, required, verifiedTgtSpans);
        if (!ok.length && acceptSpace) ok = _standaloneSpans(target, _group(digits, ' ') + decSuffix, verifiedTgtSpans);
        if (ok.length) {
            verifiedSrcSpans.push({ start: n.start, end: n.end });
            verifiedTgtSpans.push(ok[0]);
            continue;
        }

        // Thousands grouped right but the decimal kept a period ("1.234.56").
        if (n.dec) {
            const badDec = _group(digits, requiredChar) + '.' + n.dec;
            const spans = _standaloneSpans(target, badDec, verifiedTgtSpans);
            if (spans.length) {
                return {
                    message: "Decimal separator: Spanish uses a comma ('" + badDec + "' -> '" + _group(digits, requiredChar) + ',' + n.dec + "')",
                    sourceHighlights: [{ start: n.start, end: n.end }],
                    highlights: spans
                };
            }
        }

        // Required form absent: report the wrong form if it is present.
        let candidates;
        if (n.sep === 'space') candidates = [_group(digits, '.'), _group(digits, ','), digits];
        else if (n.sep === 'comma') candidates = [_group(digits, ','), _group(digits, ' '), digits];
        else candidates = [digits, _group(digits, ','), _group(digits, ' ')];

        for (const c of candidates) {
            // A bare figure inside a hyphenated code in the target ("25-14129")
            // is that code, not the quantity being checked.
            const spans = _standaloneSpans(target, c, verifiedTgtSpans)
                .filter(sp => !(c === digits && _isCodePiece(target, sp.start, sp.end)));
            if (spans.length) {
                let message;
                if (n.sep === 'space') {
                    message = "Thousands separator: source uses a space, keep it in Spanish (expected '" + _group(digits, ' ') + "')";
                } else if (n.sep === 'comma') {
                    message = "Thousands separator: source uses a comma, Spanish uses a period (expected '" + _group(digits, '.') + "')";
                } else if (/[ ,]/.test(c)) {
                    message = "Thousands separator: Spanish uses a period in running text (expected '" + _group(digits, '.') + "'; a space only for a figure on its own)";
                } else {
                    message = "Missing thousands separator in Spanish (expected '" + _group(digits, '.') + "')";
                }
                return {
                    message: message,
                    sourceHighlights: [{ start: n.start, end: n.end }],
                    highlights: spans
                };
            }
        }
    }

    // 3. ORDINAL FORMAT (target): "23.er" -> "23er" (no period before the
    //    raised letters). Reported after separators/decimals.
    const _ord = _checkOrdinalFormat(target);
    if (_ord) return _ord;

    // 4. PERCENTAGE (target): "4%" -> "4 %" (space before the sign); an
    //    untranslated "per cent" -> "%".
    const _pct = _checkPercent(target);
    if (_pct) return _pct;

    // 5. COMPOSED REFERENCES ("figure IV.VI", "section A.II", "annex 4.6").
    //    Their VALUE is identical on both sides, so no numeric comparison can
    //    see a difference: what changes is the SHAPE ("IV.VI" -> "IV. VI").
    //    Reported last, so it never masks a separator or a time problem.
    const _ref = _checkRefShape(source, target);
    if (_ref) return _ref;

    return { verifiedSrcSpans, verifiedTgtSpans };
}

/**
 * Composed references written differently in source and target.
 *
 * A reference like "IV.VI" is two numerals joined by a period. Both sides
 * carry the same two values, so every value-based comparison (the Numeric
 * Mismatch of the QA Checker, the number checks of Final Check) sees them as
 * equal even when the target slipped a space into the middle. This compares
 * the SHAPE of the join instead.
 *
 * It only ever reports a reference that exists on BOTH sides with the same
 * values: a reference the source does not have, or one whose two halves are
 * really two sentences ("annex IV. VII contains..."), is left alone as long as
 * both languages write it the same way. So what is reported is exactly a
 * source/target DISCREPANCY, never a judgement on how a reference should look.
 */
const _REF_RE = /(?<![\p{L}\d])((?:[IVXLCDM]{1,7}|[A-Za-z]|\d{1,3})[ \u00a0\u202f]*\.[ \u00a0\u202f]*(?:[IVXLCDM]{1,7}|[ivxlcdm]{1,7}|\d{1,3}))(?![\p{L}\d])/gu;

const _ABBREV_NOT_REF = new Set(['D.C', 'A.M', 'P.M', 'S.A']);

function _refShapes(text) {
  const out = new Map();               // key -> Map(shape -> {start, end, text})
  if (!text) return out;
  _REF_RE.lastIndex = 0;
  let m;
  while ((m = _REF_RE.exec(text)) !== null) {
    const lit = m[1];
    const start = m.index, end = start + lit.length;
    // Initials chains ("A.M.G.M.", "Y.I.R.") are not references: they are
    // spotted by the period that precedes or follows the pair.
    if (start > 0 && text[start - 1] === '.') continue;
    if (/^\.[\p{L}]/u.test(text.slice(end, end + 2))) continue;
    const key = lit.replace(/[\s\u00a0\u202f]/g, '').toUpperCase();
    // Abbreviations that look like a reference ("D.C." = letter + Roman C) and
    // that Spanish writes with a space ("Washington D. C.", "3 p. m.").
    if (_ABBREV_NOT_REF.has(key)) continue;
    // The SHAPE is what is compared: the period plus any space around it,
    // with every non-breaking variant read as a plain space.
    const shape = lit.replace(/[\u00a0\u202f]/g, ' ').replace(/[^\s.]/g, '');
    if (!out.has(key)) out.set(key, new Map());
    const shapes = out.get(key);
    if (!shapes.has(shape)) shapes.set(shape, { start, end, text: lit });
  }
  return out;
}

function _checkRefShape(source, target) {
  const s = _refShapes(source);
  if (!s.size) return null;
  const t = _refShapes(target);
  if (!t.size) return null;
  for (const [key, tShapes] of t) {
    const sShapes = s.get(key);
    if (!sShapes) continue;                       // not a shared reference
    for (const [shape, tInfo] of tShapes) {
      if (sShapes.has(shape)) continue;           // written alike: nothing to say
      const sInfo = sShapes.values().next().value;
      return {
        message: 'Reference written differently: source "' + sInfo.text +
                 '", target "' + tInfo.text + '" (same numbers, different spacing)',
        sourceHighlights: [{ start: sInfo.start, end: sInfo.end }],
        highlights: [{ start: tInfo.start, end: tInfo.end }]
      };
    }
  }
  return null;
}

/** True when the text carries a composed reference ("IV.VI", "A.II", "4.6").
 *  Callers that gate on the presence of digits need it: a Roman-only
 *  reference has none. */
export function hasComposedRef(text) {
  if (!text) return false;
  _REF_RE.lastIndex = 0;
  return _REF_RE.test(text);
}

/**
 * Presence detector for the Editor filter. Returns which numeral subtypes the
 * segment CONTAINS (regardless of whether they are already correct), so the
 * filter can "show all" segments that carry that kind of numeral. Scope is
 * aligned with what the converter can act on.
 */
export function analyzePresence(source, target) {
    const res = { thousands: false, decimal: false, hours: false };
    const enTimes = _findEnTimes(source);
    if (enTimes.length || _findEnTimes(target).length || /\d{1,2}[:.]\d{2}\s*horas?/i.test(target)) {
        res.hours = true;
    }
    // Exclude source clock times so "10.30 p.m." is counted as a time, not a
    // decimal / thousands number.
    const srcTimeSpans = enTimes.map(t => ({ start: t.start, end: t.end }));
    for (const n of _findEnNumbers(source, srcTimeSpans)) {
        if (_isRefContext(source, n.start)) continue;
        if (n.sep === null && !n.dec && _isCodePiece(source, n.start, n.end)) continue;
        if (n.dec) res.decimal = true;
        if (n.sep === 'comma' || n.sep === 'space' || n.int.length >= 5) res.thousands = true;
    }
    return res;
}

/**
 * True when the text CONSISTS solely of numeral elements: figures with their
 * separators, clock times, and the words that belong to those numeric patterns
 * (a.m./p.m. in any variant, "horas"/"hora", "h"/"hr(s)"), plus symbols and
 * punctuation (%, $, parens, dashes...). Any other word disqualifies it.
 * Used by the Editor's numerals filter to keep only numeral-only segments.
 */
export function isNumeralOnly(text) {
    let t = String(text == null ? '' : text);
    if (!/\d/.test(t)) return false;
    // Strip clock times including their a.m./p.m. marker (any variant).
    t = t.replace(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\s*\.?\s*m\s*\.?/gi, ' ');
    // Strip the time words that belong to the numeric patterns.
    t = t.replace(/\bhoras?\b/gi, ' ').replace(/\bhrs?\b/gi, ' ').replace(/\bh\b/gi, ' ');
    // Strip standalone a.m./p.m. leftovers (e.g. after a stripped time).
    t = t.replace(/\b[ap]\s*\.?\s*m\s*\.?(?![a-z])/gi, ' ');
    // Any remaining letter (Latin, incl. accented) means real text.
    return !/[A-Za-z\u00c0-\u024f]/.test(t);
}

/**
 * True when the text is made of FIGURES ONLY: digits plus punctuation,
 * whitespace and symbols (commas, dots, parentheses, %, dashes...), with no
 * letter of any script. Stricter than isNumeralOnly, which also tolerates the
 * words that belong to clock times ("horas", "a.m.").
 * Used by the Editor's "Exclude number-only segments" filter: table cells like
 * "1", "3.5", "(12)" or "1,200" carry nothing to translate.
 */
export function isNumberOnly(text, html) {
    let plain = String(text == null ? '' : text);
    const h = String(html == null ? '' : html);
    // SUPERSCRIPT LETTERS DO NOT COUNT: a raised letter next to a figure is a
    // footnote call ("12 a"), not translatable text. The Editor keeps <sup>
    // (and the footnote-marker images) in sourceHtml, while `text` is the flat
    // textContent, where the call letter looks like an ordinary letter.
    if (h && /<sup[\s>]/i.test(h)) {
        plain = h
            .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
            .replace(/&amp;/gi, '&');
    }
    plain = plain.trim();
    if (!plain) return false;
    if (!/\d/.test(plain)) return false;
    return !/\p{L}/u.test(plain);
}

/**
 * Converter for the Editor. Produces the correctly-formatted Spanish target.
 * Separator fixes are SOURCE-ALIGNED (each source number is matched to its
 * target counterpart by digits, then rewritten to its ES form); time fixes are
 * target-side. Anything ambiguous is left untouched.
 *
 * @param {string} source  English source text.
 * @param {string} target  Current Spanish target text.
 * @param {{thousands?:boolean, decimal?:boolean, hours?:boolean}} types
 *        Which subtypes to apply (default: all three).
 * @returns {{text:string, changes:Array<{type:string, from:string, to:string}>}}
 */
export function convertTarget(source, target, types) {
    const T = types || { thousands: true, decimal: true, hours: true };
    const replacements = []; // { start, end, to, from, type }

    // ---- HOURS (target-side) ----
    if (T.hours) {
        // (a) English am/pm times -> "HH.MM horas".
        for (const t of _findEnTimes(target)) {
            let end = t.end;
            // The trailing '.' of "p.m." can double as a sentence period. If it
            // sits at a sentence boundary (end of text, or before whitespace +
            // an opening/uppercase char), keep it so the sentence period is not
            // swallowed by the conversion ("...5:10 pm. A total" must not lose
            // the period).
            if (target[end - 1] === '.') {
                const after = target.slice(end);
                if (after === '' || /^\s+["'\u00bf\u00a1\u201c\u2013\u2014A-Z\u00c0-\u00dd\u00d1]/.test(after)) {
                    end -= 1;
                }
            }
            const to = _toEs24(t) + ' horas';
            const from = target.slice(t.start, end);
            if (from !== to) replacements.push({ start: t.start, end, to, from, type: 'hours' });
        }
        // (b) 24h time with a colon before "horas": "13:45 horas" -> "13.45 horas".
        const reColon = /\b(\d{1,2}):(\d{2})(\s*horas?\b)/gi;
        let cm;
        while ((cm = reColon.exec(target)) !== null) {
            const s = cm.index, e = cm.index + cm[0].length;
            if (replacements.some(r => s < r.end && e > r.start)) continue;
            replacements.push({ start: s, end: e, to: cm[1] + '.' + cm[2] + cm[3], from: cm[0], type: 'hours' });
        }
    }

    // Spans to keep clear of the separator pass: converted times, plus any
    // am/pm time still present in the target (protected even when 'hours' is
    // off, so "10.30 p.m." is never mistaken for a decimal "10.30").
    const tgtProtected = replacements.map(r => ({ start: r.start, end: r.end }))
        .concat(_findEnTimes(target).map(t => ({ start: t.start, end: t.end })));
    // Source clock times must not be read as decimals/thousands either.
    const srcTimeSpans = _findEnTimes(source).map(t => ({ start: t.start, end: t.end }));

    // ---- SEPARATORS (source-aligned) ----
    if (T.thousands || T.decimal) {
        const tgtTokens = _findNumberTokens(target);
        const usedTok = new Set();
        for (const n of _findEnNumbers(source, srcTimeSpans)) {
            if (_isRefContext(source, n.start)) continue;
            // Piece of a hyphenated code ("25-14129"): leave it as written.
            if (n.sep === null && !n.dec && _isCodePiece(source, n.start, n.end)) continue;

            const isDecimal = !!n.dec;
            const isThousands = (n.sep === 'comma' || n.sep === 'space' || (n.sep === null && n.int.length >= 5));
            if (!isDecimal && !isThousands) continue;                 // trivial plain integer
            if (!((isThousands && T.thousands) || (isDecimal && T.decimal))) continue;

            let groupChar = null;
            if (n.sep === 'space') groupChar = ' ';
            else if (n.sep === 'comma') groupChar = '.';
            else if (n.sep === null && n.int.length >= 5) groupChar = '.';
            const groupedInt = groupChar ? _group(n.int, groupChar) : n.int;
            const esForm = groupedInt + (n.dec ? (',' + n.dec) : '');
            const key = n.int + (n.dec || '');

            let hit = -1;
            for (let i = 0; i < tgtTokens.length; i++) {
                if (usedTok.has(i)) continue;
                const tk = tgtTokens[i];
                if (tk.key !== key) continue;
                if (/^\d+$/.test(tk.raw) && _isCodePiece(target, tk.start, tk.end)) continue; // "25-14129"
                if (tgtProtected.some(h => tk.start < h.end && tk.end > h.start)) continue; // inside a time
                hit = i;
                break;
            }
            if (hit === -1) continue;
            usedTok.add(hit);

            const tk = tgtTokens[hit];
            const normRaw = tk.raw.replace(/[\u00a0\u202f]/g, ' ');
            if (normRaw === esForm) continue;                         // already correct
            const type = (isThousands && isDecimal) ? 'both' : (isThousands ? 'thousands' : 'decimal');
            replacements.push({ start: tk.start, end: tk.end, to: esForm, from: tk.raw, type });
        }
    }

    // Apply right-to-left so earlier indices stay valid.
    replacements.sort((a, b) => b.start - a.start);
    let text = target;
    for (const r of replacements) {
        text = text.slice(0, r.start) + r.to + text.slice(r.end);
    }
    // Report changes in reading order.
    const changes = replacements
        .slice()
        .sort((a, b) => a.start - b.start)
        .map(r => ({ type: r.type, from: r.from, to: r.to }));

    return { text, changes };
}

/**
 * SCOPED REFORMATTER (Final Check). Rewrites the FORMAT of the numbers in a
 * text WITHOUT looking at any source and WITHOUT ever changing their value.
 *
 * Why it exists: convertTarget() is SOURCE-ANCHORED (each target number is
 * matched to its source counterpart), which is useless when the source
 * received is a draft with wrong number formats. Here the user declares, for a
 * selected region, HOW the numbers are currently written and HOW they must be
 * written, so the conversion is deterministic instead of guessed: without a
 * declared reading, "1,234" is genuinely ambiguous (1234 or 1.234?).
 *
 * TWO HARD SAFETY RULES:
 *  1. Only a token that FULLY conforms to the declared reading is touched.
 *     A number already written another way (e.g. "1.234.567,89" in a region
 *     declared as English) is LEFT ALONE instead of being misparsed - that
 *     would silently corrupt a correct figure.
 *  2. The digits are assumed correct: a replacement is emitted only when the
 *     digit sequence is identical before and after, so this reformats a figure
 *     but can never alter its value or its number of decimals.
 *
 * @param {string} text  the text to reformat (a target paragraph).
 * @param {Object} rule
 *   readThousands  'comma'|'dot'|'space'|'none'   how numbers ARE written now
 *   readDecimal    'dot'|'comma'
 *   writeThousands 'dot'|'space'|'none'           how they MUST be written
 *   writeDecimal   'comma'|'dot'
 *   protect        boolean  keep years (4 digits) and reference numbers as they are
 *   percent        boolean  "4%" -> "4 %" (non-breaking space)
 *   hours          boolean  "3 p.m." -> "15.00 horas"; "13:45 horas" -> "13.45 horas"
 * @returns {{text:string, changes:Array<{start,end,from,to,type}>}}
 */
export function reformatNumbers(text, rule) {
    const src = String(text || '');
    if (!src) return { text: src, changes: [] };
    const R = rule || {};
    const readTh = R.readThousands || 'comma';
    const readDec = R.readDecimal || 'dot';
    const writeTh = R.writeThousands || 'dot';
    const writeDec = R.writeDecimal || 'comma';
    const protect = R.protect !== false;
    const NBSP = '\u00a0';

    const replacements = [];
    const uSpans = urlSpans(src);
    const taken = () => replacements.map(r => ({ start: r.start, end: r.end }));

    // ---- HOURS (target-side, same semantics as convertTarget) ----
    if (R.hours) {
        for (const t of _findEnTimes(src)) {
            let end = t.end;
            if (src[end - 1] === '.') {
                const after = src.slice(end);
                if (after === '' || /^\s+["'\u00bf\u00a1\u201c\u2013\u2014A-Z\u00c0-\u00dd\u00d1]/.test(after)) end -= 1;
            }
            const to = _toEs24(t) + ' horas';
            const from = src.slice(t.start, end);
            if (from !== to) replacements.push({ start: t.start, end, from, to, type: 'hours' });
        }
        const reColon = /\b(\d{1,2}):(\d{2})(\s*horas?\b)/gi;
        let cm;
        while ((cm = reColon.exec(src)) !== null) {
            const s = cm.index, e = s + cm[0].length;
            if (_spansOverlap(taken(), s, e)) continue;
            replacements.push({ start: s, end: e, from: cm[0], to: cm[1] + '.' + cm[2] + cm[3], type: 'hours' });
        }
    }

    // Clock times (converted or still present) are never read as figures.
    const timeSpans = taken().concat(_findEnTimes(src).map(t => ({ start: t.start, end: t.end })));

    // ---- SEPARATORS (declared reading -> declared writing) ----
    // Whole-token patterns for the DECLARED reading. A token is rewritten only
    // if it matches one of them; anything else is left untouched (safety 1).
    const THS = { comma: ',', dot: '\\.', space: '[ \\u00a0\\u202f]', none: null };
    const thPat = THS[readTh];
    const decPat = readDec === 'comma' ? ',' : '\\.';
    const grouped = thPat ? new RegExp('^\\d{1,3}(?:' + thPat + '\\d{3})+(?:' + decPat + '(\\d+))?$') : null;
    const plain = new RegExp('^\\d+(?:' + decPat + '(\\d+))?$');

    for (const tk of _findNumberTokens(src)) {
        if (_spansOverlap(uSpans, tk.start, tk.end)) continue;
        if (_spansOverlap(timeSpans, tk.start, tk.end)) continue;
        if (_spansOverlap(taken(), tk.start, tk.end)) continue;

        const raw = tk.raw;
        let intDigits = null, decDigits = null, wasGrouped = false;
        let mm = grouped ? grouped.exec(raw) : null;
        if (mm) {
            wasGrouped = true;
            decDigits = mm[1] || null;
            intDigits = (decDigits ? raw.slice(0, raw.length - decDigits.length - 1) : raw).replace(/[^\d]/g, '');
        } else {
            mm = plain.exec(raw);
            if (!mm) continue;                      // does not conform: leave it alone
            decDigits = mm[1] || null;
            intDigits = (decDigits ? raw.slice(0, raw.length - decDigits.length - 1) : raw).replace(/[^\d]/g, '');
        }
        if (!intDigits) continue;

        if (protect) {
            if (isReferenceNumber(src, tk.start)) continue;
            // A bare 4-digit number is a year/code far more often than a figure.
            if (!decDigits && intDigits.length === 4 && raw === intDigits) continue;
            // Piece of a hyphenated code ("25-14129"): an identifier.
            if (!decDigits && !wasGrouped && _isCodePiece(src, tk.start, tk.end)) continue;
        }

        // A figure that ARRIVES grouped is a quantity whose thousands unit is
        // already marked, so it KEEPS its separator whatever its size: reading
        // "4.357,5" and writing it "4357,5" loses a separator the document had.
        // The 5-digit threshold only guards figures that arrive with NO
        // separator, where "4357" is a year or a code far more often than a
        // quantity. This is the same criterion the source-anchored check uses
        // (checkFormatting requires a separator whenever the source has one,
        // and applies the 5-digit rule only when it does not).
        let outInt = intDigits;
        if (writeTh !== 'none' && (wasGrouped || intDigits.length >= 5)) {
            outInt = _group(intDigits, writeTh === 'space' ? NBSP : '.');
        }
        const to = outInt + (decDigits ? ((writeDec === 'dot' ? '.' : ',') + decDigits) : '');

        // Safety 2: only the format may change, never the digits themselves.
        if (to.replace(/[^\d]/g, '') !== intDigits + (decDigits || '')) continue;
        if (to === raw) continue;
        replacements.push({ start: tk.start, end: tk.end, from: raw, to, type: 'separator' });
    }

    // ---- PERCENTAGES: figure glued to the sign -> non-breaking space ----
    if (R.percent) {
        let idx = -1;
        while ((idx = src.indexOf('%', idx + 1)) !== -1) {
            if (_spansOverlap(uSpans, idx, idx + 1)) continue;
            if (idx === 0 || !/\d/.test(src[idx - 1])) continue;
            // Take the whole figure with the sign, so the card reads "4%" -> "4 %".
            let s = idx;
            while (s > 0 && /[\d.,\u00a0\u202f ]/.test(src[s - 1])) s--;
            while (s < idx && /[\s\u00a0\u202f]/.test(src[s])) s++; // do not swallow the leading space
            if (_spansOverlap(taken(), s, idx + 1)) continue;
            const from = src.slice(s, idx + 1);
            replacements.push({ start: s, end: idx + 1, from, to: src.slice(s, idx) + NBSP + '%', type: 'percent' });
        }
    }

    // Apply right-to-left so earlier indices stay valid.
    const ordered = replacements.slice().sort((a, b) => b.start - a.start);
    let out = src;
    for (const r of ordered) out = out.slice(0, r.start) + r.to + out.slice(r.end);

    return { text: out, changes: replacements.slice().sort((a, b) => a.start - b.start) };
}


/**
 * HARD SPACE between a figure and the symbol that follows it.
 * ==========================================================
 * UN Spanish writes the figure and its symbol separated, and the separator must
 * be a NON-BREAKING space so the pair never splits across two lines: "50 %",
 * "25 \u00b0C", "9 kg". This finds every place in a Spanish text where that
 * separator is missing or is an ordinary space.
 *
 * It returns the corrected text AND the individual changes, with the same
 * shape reformatNumbers uses, because Final Check turns each one into a Word
 * TRACKED CHANGE the reviser accepts or rejects on its own.
 *
 * TWO FAMILIES, ON PURPOSE -- this is the whole safety design:
 *
 *   1. SIGNS (%, \u2030, \u00b0C/\u00b0F/\u00b0K, currency symbols placed AFTER the figure).
 *      A digit followed by one of these is ALWAYS a quantity, so the space is
 *      INSERTED when it is missing and normalized when it is a plain one.
 *
 *   2. UNIT ABBREVIATIONS (kg, km, min, kWh...). Here the space is only
 *      NORMALIZED when it ALREADY exists; it is never inserted. Inserting one
 *      would rewrite "el anexo 5A" into "el anexo 5 A" and "la vitamina B12"
 *      into something else -- an actual change of the text, not a change of
 *      the separator. Normalizing, in contrast, cannot corrupt anything: a
 *      non-breaking space renders exactly like the space it replaces.
 *
 * WHY THE UNIT LIST EXCLUDES SINGLE UPPERCASE LETTERS (A, V, W, K, N, B...):
 * in UN documents "el anexo 5 A" or "el cuadro 3 B" are far more frequent than
 * "230 V", and although binding those two would be harmless on the page, it
 * would still reach the reviser as a tracked change to read and accept. For the
 * same reason a SINGLE-letter lowercase unit is skipped when a ')' follows it:
 * "el p\u00e1rrafo 3 t)" is a cross-reference, not 3 tonnes.
 *
 * The bare degree sign is deliberately NOT touched: RAE writes degrees of arc
 * glued to the figure ("45\u00b0") and only separates them when the scale follows
 * ("25 \u00b0C"), which is the case handled above.
 *
 * URLs are skipped through the shared detector: "%" inside a URL is a
 * percent-encoded byte ("...file1%20name"), and a digit right before it is
 * common. Inserting a space there would break the link.
 *
 * @param {string} text  Spanish text (a paragraph)
 * @returns {{text:string, changes:Array<{start,end,from,to,kind}>}} where kind is
 *   'insert' -> there was NO space at all ("50%"  -> "50 %")
 *   'nbsp'   -> there was an ordinary space   ("50 %" -> same, now unbreakable)
 *   A pair that already carries a non-breaking space produces NO change.
 */
// Every space that may already sit between the figure and the symbol.
const _HS_SEP = '[ \\t\\u00a0\\u202f\\u2009\\u2007]';
// Family 1: signs that unambiguously follow a figure. '\u00b0C' requires the
// scale letter and no further letter after it, so "45\u00b0 de latitud" is left alone.
// Groups: 1 = last digit, 2 = separator (may be empty), 3 = sign.
const _HS_SIGN_RE = new RegExp(
    '(\\d)(' + _HS_SEP + '*)(%|\\u2030|\\u2031|\\u00b0[CFK](?![A-Za-z\\u00c0-\\u024f])|[\\u20ac\\u00a3\\u00a5$])',
    'g'
);
// Family 2: unit abbreviations. Longest first, so "km/h" is not cut down to
// "km" and "m2" is not cut down to "m". Kept separate from the _UNIT list of
// number-style-es.js on purpose: that one DETECTS a context, this one REWRITES
// a separator, and they must be free to disagree.
const _HS_UNIT_MULTI = 'km/h|m/s|kWh|MWh|GWh|kbps|Mbps|Gbps|kcal|hPa|kPa|MPa|kHz|MHz|GHz|mSv|ppm|ppb|min|ms|mol|bar|rpm|cal|kW|MW|GW|TW|kV|mV|mA|kA|kB|MB|GB|TB|km|cm|mm|nm|kg|mg|ml|cl|dl|hl|ha|Hz|Pa|dB|kJ|MJ|Sv|Gy|Bq|lm|lx|cd|USD|EUR|GBP|CHF|JPY|CNY|RUB' +
    '|km2|km\\u00b2|cm2|cm\\u00b2|cm3|cm\\u00b3|m2|m\\u00b2|m3|m\\u00b3';
// The characters a figure is made of, for the walk-back that puts the whole
// number in the change: digits, decimal comma/period and the thousands groups,
// which in Spanish are written with a space.
const _HS_FIGURE_CH = /[\d.,\u00a0\u202f\u2009 ]/;
const _HS_WS_CH = /[\s\u00a0\u202f\u2009]/;
// Single-letter units: lowercase only (see the header), and never before ')'.
const _HS_UNIT_SINGLE = '[mgltsh](?!\\))';
// Groups: 1 = last digit, 2 = separator (at least one), 3 or 4 = unit.
const _HS_UNIT_RE = new RegExp(
    '(\\d)(' + _HS_SEP + '+)(?:(' + _HS_UNIT_MULTI + ')|(' + _HS_UNIT_SINGLE + '))(?![A-Za-z\\u00c0-\\u024f0-9\\u00b2\\u00b3])',
    'g'
);

// "ha" is the hectare AND the most common Spanish auxiliary ("el a\u00f1o 2025 ha sido...": a hard
// space was offered there, user's report 2026-11-19). It is read as hectares only when what follows
// is what follows a quantity: the end, punctuation, or one of a few linking words ("5.000 ha de
// bosque", "200 ha en total", "10 ha y 5 ha", "30 ha por familia"). Anything else - a participle
// ("ha sido", "ha aumentado"), an adverb ("ha ya superado") - is the verb, and nothing is offered:
// a missed hard space is harmless, a wrong one is a tracked change the reviser has to undo.
const _HA_AFTER_WORDS = new Set(['de', 'del', 'en', 'y', 'e', 'o', 'u', 'para', 'por', 'con', 'cada',
    'al', 'a', 'entre', 'sin', 'bajo', 'frente', 'aprox', 'aproximadamente']);
function _haIsHectares(src, end) {
    const rest = src.slice(end);
    const m = /^[ \t\u00a0\u202f\u2009\u2007]*([^\s\u00a0\u202f\u2009\u2007]*)/.exec(rest);
    const next = m ? m[1] : '';
    if (!next) return true;                                   // end of the paragraph
    if (/^[.,;:)\]}\u201d\u00bb"'\u2019\u2026\-\u2013\u2014/]/.test(next)) return true;
    const word = next.replace(/[^A-Za-z\u00c0-\u024f]+$/, '').toLowerCase();
    return _HA_AFTER_WORDS.has(word);
}

export function hardSpaceSymbols(text) {
    const src = String(text || '');
    if (!src) return { text: src, changes: [] };
    const NBSP = '\u00a0';
    const uSpans = urlSpans(src);
    const changes = [];

    const scan = (re) => {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(src)) !== null) {
            const end = m.index + m[0].length;
            // The change must carry the WHOLE figure, not just the digit the
            // pattern anchored on: the reviser reads a card that says
            // "50%" -> "50 %", and a lone "0%" would be both puzzling and far
            // easier to confuse with another occurrence in the same paragraph.
            // Walk back over the figure (its decimals and its thousands
            // groups, which in Spanish may be spaces) and then give back any
            // whitespace, so the preceding word's space is never swallowed.
            let start = m.index;
            while (start > 0 && _HS_FIGURE_CH.test(src[start - 1])) start--;
            while (start < m.index && _HS_WS_CH.test(src[start])) start++;
            if (_spansOverlap(uSpans, start, end)) continue;
            if (_spansOverlap(changes, start, end)) continue;
            const sep = m[2], sym = m[3] || m[4];
            if (sym === 'ha' && !_haIsHectares(src, end)) continue;   // the verb, not hectares
            const figure = src.slice(start, m.index + 1);
            const fromText = src.slice(start, end);
            const toText = figure + NBSP + sym;
            if (toText === fromText) continue;              // already a hard space
            changes.push({ start, end, from: fromText, to: toText, kind: sep.length ? 'nbsp' : 'insert' });
        }
    };
    scan(_HS_SIGN_RE);
    scan(_HS_UNIT_RE);
    changes.sort((a, b) => a.start - b.start);

    // Right to left, so the earlier offsets stay valid.
    let out = src;
    for (let i = changes.length - 1; i >= 0; i--) {
        out = out.slice(0, changes[i].start) + changes[i].to + out.slice(changes[i].end);
    }
    return { text: out, changes };
}
