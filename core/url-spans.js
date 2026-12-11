/**
 * COMeT - URL span detector, shared by every numeric check (QA Checker, Final
 * Check). A number that is part of a URL -- a path segment, a query
 * parameter, a percent-encoded byte ("%20"), a page anchor ("#page=7") -- is
 * part of an identifier, never a quantity: none of the numeric rules
 * (thousands separator, decimals, ordinals, percentages, the 1-10 spelled-out
 * style, figure coverage) should ever apply to it.
 *
 * ASCII ONLY: any non-ASCII character is written as a \uXXXX escape.
 */

// Matches up to the first whitespace or a closing bracket/quote (never
// crosses into surrounding prose), so a URL cited mid-sentence stays bounded.
const _URL_RE = /\bhttps?:\/\/[^\s<>"'\u00ab\u00bb)\]]+/gi;

/** [{start,end}] spans of every URL found in `text`. */
export function urlSpans(text) {
    const out = [];
    if (!text) return out;
    const re = new RegExp(_URL_RE.source, _URL_RE.flags);
    let m;
    while ((m = re.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length });
    return out;
}

/** True when the [start,end) span overlaps any URL span in `spans`. */
export function overlapsUrl(spans, start, end) {
    return spans.some(sp => start < sp.end && end > sp.start);
}
