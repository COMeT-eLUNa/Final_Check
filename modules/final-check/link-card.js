/**
 * link-card.js - What the link cards of the transformations table say about a
 * link (user's request, 2026-12-17: the card showed a cut address in a box and
 * nothing about whether the Spanish link was the right one).
 *
 * Pure functions, no DOM and no chrome: the card (transform-review.js) draws
 * what these return, and tests/link-card.test.mjs checks them.
 *
 *  - linkAddressParts(a, b): the two addresses cut where they differ, the cut
 *    widened to whole words ("en" / "es", never "n" / "s"), so the card can
 *    paint the difference;
 *  - spanishVariant(url): the Spanish page of the same document, when the
 *    address names its language in a way we know (/en/, Lang=E, _E.pdf,
 *    undocs.org); '' when it does not;
 *  - isSpanishVariant(en, es): whether the Spanish address is the English one
 *    with its language changed to Spanish;
 *  - sentenceRange(spans, len, start, end): the sentence (or sentences) that
 *    hold a stretch;
 *  - linkVerdict(...): the one-word verdict at the top of the card.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

/** An address without its scheme, its "www.", its closing slash or dot, in lower case. */
export function bareAddress(u) {
  return String(u || '').trim()
    .replace(/^mailto:/i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[\/.#?]+$/, '')
    .toLowerCase();
}

/** Whether two addresses lead to the same place (scheme, "www." and a closing slash aside). */
export function sameAddress(a, b) {
  const x = bareAddress(a), y = bareAddress(b);
  return !!x && x === y;
}

const _ALNUM = /[A-Za-z0-9]/;

/**
 * The two addresses cut in three: what they share at the start, what differs,
 * what they share at the end. The middle is widened to whole words on both
 * sides, so "/en/" against "/es/" marks "en" and "es". With nothing in common
 * worth showing (another site), `whole` is true and nothing is marked.
 * @returns {{same:boolean, whole:boolean, a:string[], b:string[]}} a and b are [head, middle, tail]
 */
export function linkAddressParts(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a === b) return { same: true, whole: false, a: [a, '', ''], b: [b, '', ''] };
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  // Whole words: back to the start of the word the difference begins in,
  // forward to the end of the one it ends in.
  while (p > 0 && _ALNUM.test(a[p - 1]) && (_ALNUM.test(a[p] || '') || _ALNUM.test(b[p] || ''))) p--;
  while (q > 0 && _ALNUM.test(a[a.length - q]) &&
    (_ALNUM.test(a[a.length - q - 1] || '') || _ALNUM.test(b[b.length - q - 1] || ''))) q--;
  const cut = (s) => [s.slice(0, p), s.slice(p, s.length - q), s.slice(s.length - q)];
  const pa = cut(a), pb = cut(b);
  // Another site, or almost all of it different: marking it would mark everything.
  const share = (p + q) / Math.max(1, Math.max(a.length, b.length));
  const sameHost = bareAddress(a).split('/')[0] === bareAddress(b).split('/')[0];
  const whole = !sameHost || share < 0.4;
  return { same: false, whole, a: pa, b: pb };
}

// The ways an address names its language that we know how to turn to Spanish.
// Each rule changes ONE place; the first that applies wins.
const _VARIANT_RULES = [
  // undocs.org/en/A/79/552 -> undocs.org/es/A/79/552; undocs.org/A/79/552 -> undocs.org/es/A/79/552
  (u) => {
    const m = u.match(/^(https?:\/\/(?:www\.)?undocs\.org\/)(?:(ar|zh|en|fr|ru|es)\/)?(.+)$/i);
    if (!m || (m[2] && m[2].toLowerCase() === 'es')) return '';
    return m[1] + 'es/' + m[3];
  },
  // ?lang=en / &Lang=E / language=english / hl=en
  (u) => {
    const m = u.match(/([?&](?:lang|language|hl|lng|locale)=)(en|eng|english|e)(?=[&#]|$)/i);
    if (!m) return '';
    const v = m[2];
    const es = { en: 'es', eng: 'spa', english: 'spanish', e: 's' }[v.toLowerCase()];
    const out = v === v.toUpperCase() ? es.toUpperCase() : (v[0] === v[0].toUpperCase() ? es[0].toUpperCase() + es.slice(1) : es);
    return u.slice(0, m.index) + m[1] + out + u.slice(m.index + m[0].length);
  },
  // A path segment: /en/ /EN/ /en-us/ /english/
  (u) => {
    const m = u.match(/^(https?:\/\/[^\/?#]+(?:\/[^?#]*?)?\/)(en|EN|En|en-[a-z]{2}|en_[A-Z]{2}|english|English)(?=\/|$|[?#])/);
    if (!m) return '';
    const v = m[2];
    const es = /^en[-_]/i.test(v) ? 'es' : ({ en: 'es', EN: 'ES', En: 'Es', english: 'spanish', English: 'Spanish' }[v]);
    return m[1] + es + u.slice(m[0].length);
  },
  // A file of the document in English: A_79_552_E.pdf, report-en.pdf
  (u) => {
    const m = u.match(/([_-])(E|EN|en|e|Eng|ENG)(\.(?:pdf|docx?|html?|xlsx?))(?=$|[?#])/);
    if (!m) return '';
    const es = { E: 'S', EN: 'ES', en: 'es', e: 's', Eng: 'Spa', ENG: 'SPA' }[m[2]];
    return u.slice(0, m.index) + m[1] + es + m[3] + u.slice(m.index + m[0].length);
  }
];

/**
 * The Spanish page of the same document, when the address says its language
 * in a way we know; '' otherwise. A PROPOSAL: the card checks it before it is
 * trusted (a page that does not exist shows as broken).
 */
export function spanishVariant(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return '';
  for (const rule of _VARIANT_RULES) {
    let v = '';
    try { v = rule(u); } catch (_) { v = ''; }
    if (v && v !== u) return v;
  }
  return '';
}

// Pairs of words that name English and Spanish in an address.
const _LANG_PAIRS = [['en', 'es'], ['e', 's'], ['eng', 'spa'], ['english', 'spanish'], ['english', 'espanol']];

/**
 * Whether the Spanish address is the English one with its language changed to
 * Spanish: the only difference is a pair of language names (en/es, E/S,
 * english/spanish), or an "es/" added where the English one names no language.
 */
export function isSpanishVariant(en, es) {
  const a = String(en || '').trim(), b = String(es || '').trim();
  if (!a || !b || sameAddress(a, b)) return false;
  if (sameAddress(spanishVariant(a), b)) return true;
  const parts = linkAddressParts(a.replace(/^http:/i, 'https:'), b.replace(/^http:/i, 'https:'));
  if (parts.same || parts.whole) return false;
  const x = parts.a[1].toLowerCase(), y = parts.b[1].toLowerCase();
  if (_LANG_PAIRS.some(([l, r]) => x === l && y === r)) return true;
  // "es/" added where the English address names no language.
  if (!x && /^(?:es[\/_-]|[\/_-]es)$/.test(y)) return true;
  return false;
}

/**
 * The sentence that holds the stretch [start, end) of a paragraph, from the
 * paragraph's sentence spans: from the start of the first sentence it touches
 * to the end of the last. A stretch with no sentence (no spans) is the whole
 * paragraph. `end` equal to `start` (a place, not a stretch) takes the sentence
 * at that place.
 * @returns {{start:number, end:number}}
 */
export function sentenceRange(spans, len, start, end) {
  const n = Math.max(0, len | 0);
  if (!Array.isArray(spans) || !spans.length || !(start >= 0)) return { start: 0, end: n };
  const s = Math.max(0, Math.min(start, n));
  const e = Math.max(s, Math.min(typeof end === 'number' ? end : s, n));
  let from = -1, to = -1;
  for (const sp of spans) {
    const hits = e > s ? (sp.start < e && sp.end > s) : (s >= sp.start && s < sp.end);
    if (!hits) continue;
    if (from === -1 || sp.start < from) from = sp.start;
    if (sp.end > to) to = sp.end;
  }
  if (from === -1) {
    // Between two sentences (the spaces after a full stop): the next one.
    const next = spans.find(sp => sp.start >= s);
    const prev = [...spans].reverse().find(sp => sp.end <= s);
    const sp = next || prev;
    return sp ? { start: sp.start, end: sp.end } : { start: 0, end: n };
  }
  return { start: from, end: to };
}

/**
 * The state of an address once checked, for the dot in front of it:
 *  ok (the page answers), signin (asks to sign in), broken (does not exist, or
 *  the site does not answer), warn (the site refused or failed: not known),
 *  none (not checked).
 */
export function statusTone(status) {
  const s = status && status.state;
  if (s === 'ok') return 'ok';
  if (s === 'signin') return 'signin';
  if (s === 'broken' || s === 'down') return 'broken';
  if (s === 'refused' || s === 'error') return 'warn';
  if (s === 'reached') return 'unknown';
  return 'none';
}

/**
 * The verdict at the top of a card, in the order it matters:
 *  1. the words of the translation are still to be chosen;
 *  2. the Spanish address is broken;
 *  3. the Spanish address is the Spanish version of the English one;
 *  4. the same address as the original;
 *  5. another address;
 * and, when the Spanish one is fine, an English one that is broken.
 * @param {{needsText?:boolean, en?:string, es?:string, enStatus?:Object, esStatus?:Object}} o
 * @returns {{key:string, text:string, tone:'ok'|'warn'|'bad'|'plain', title:string}}
 */
export function linkVerdict(o) {
  const en = String((o && o.en) || ''), es = String((o && o.es) || '');
  const esTone = statusTone(o && o.esStatus), enTone = statusTone(o && o.enStatus);
  if (o && o.needsText) {
    return { key: 'choose', text: 'Choose the words', tone: 'warn',
      title: 'The original links words that the translation does not have as such (a translated title). Choose the words of the translation that take the link.' };
  }
  if (es && esTone === 'broken') {
    return { key: 'broken-es', text: 'Broken in ES', tone: 'bad',
      title: 'The Spanish address does not lead to a page (' + ((o.esStatus && o.esStatus.label) || 'broken') + ').' };
  }
  let v;
  if (en && es && isSpanishVariant(en, es)) {
    v = { key: 'variant', text: 'ES \u00b7 Spanish version', tone: 'ok',
      title: 'The Spanish address is the English one with its language changed to Spanish.' };
  } else if (!en) {
    v = { key: 'no-en', text: 'Not linked in EN', tone: 'plain',
      title: 'The original has no link at this place: the translation makes an address written as text a working link.' };
  } else if (sameAddress(en, es)) {
    v = { key: 'same', text: 'Same as EN', tone: 'plain',
      title: 'The translation links the same address as the original.' };
  } else {
    v = { key: 'different', text: '\u2260 Different address', tone: 'warn',
      title: 'The translation links another address than the original: check that it leads to the right page.' };
  }
  if (en && enTone === 'broken' && v.tone !== 'bad') {
    return { key: 'broken-en', text: 'Broken in EN', tone: 'warn',
      title: 'The address of the original does not lead to a page (' + ((o.enStatus && o.enStatus.label) || 'broken') + '). ' + v.title };
  }
  return v;
}

/**
 * The origins ("https://host/*") of a list of addresses, for the site
 * permission that checking them needs. Mail addresses and anything that is not
 * a web address are left out.
 */
export function originsOf(urls) {
  const out = new Set();
  for (const u of urls || []) {
    const h = siteOf(u);
    if (h) out.add(h.scheme + '://' + h.host + '/*');
  }
  return [...out];
}

/**
 * The scheme and host of a web address, as a site permission names them, or
 * null. A host Chrome would refuse in a permission (a space, a stray mark, a
 * user name in front) is left out: one such address used to make Chrome refuse
 * the whole question, so no link was checked. A host in another script is
 * written as Chrome writes it (punycode).
 */
export function siteOf(u) {
  const m = String(u || '').trim().match(/^(https?):\/\/(?:[^@\/?#]*@)?([^\/?#:]+)/i);
  if (!m) return null;
  let h = m[2].toLowerCase().replace(/\.$/, '');
  if (/[^\x00-\x7f]/.test(h)) {
    try { h = new URL('http://' + h).hostname; } catch (_) { return null; }
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(h) ? { scheme: m[1].toLowerCase(), host: h } : null;
}

// Where the sites of UN documents send an address on (undocs.org hands a
// symbol to the documents system): a check that follows the address needs
// these too, or it cannot read the answer.
const _SITE_COMPANIONS = {
  'undocs.org': ['documents.un.org', 'daccess-ods.un.org', 'documents-dds-ny.un.org'],
  'documents.un.org': ['daccess-ods.un.org', 'documents-dds-ny.un.org'],
  'daccess-ods.un.org': ['documents.un.org', 'documents-dds-ny.un.org']
};

/**
 * The origins to ASK FOR to check these addresses: each site with and without
 * "www.", on http and https (a site that moves http to https, or to its
 * "www." name, must be readable at both ends), and the sites the UN document
 * addresses are sent on to.
 */
export function originsToAsk(urls) {
  const hosts = new Set();
  for (const u of urls || []) {
    const site = siteOf(u);
    if (!site) continue;
    const h = site.host;
    const bare = h.replace(/^www\./, '');
    hosts.add(h);
    // "www." added or taken away, never on a name with another subdomain.
    if (bare.split('.').length === 2) { hosts.add(bare); hosts.add('www.' + bare); }
    for (const c of (_SITE_COMPANIONS[bare] || [])) hosts.add(c);
  }
  const out = [];
  for (const h of hosts) { out.push('https://' + h + '/*'); out.push('http://' + h + '/*'); }
  return out;
}

/**
 * What an answer says about a page: the state for the dot and a short label.
 * `res` is { status, finalUrl, error } (error: 'timeout' or another failure).
 */
export function classifyResponse(res, askedUrl) {
  // The site answered, but on the way to another site whose answer cannot be
  // read: it is not known whether the page exists. Never "broken".
  if (res && res.reached) return { state: 'reached', label: 'Answers \u00b7 page not readable' };
  if (!res || res.error) {
    return res && res.error === 'timeout'
      ? { state: 'down', label: 'No answer' }
      : { state: 'down', label: 'Site not reached' };
  }
  const code = res.status | 0;
  const fin = String(res.finalUrl || '');
  const asked = String(askedUrl || '');
  const SIGN = /(^|[\/.?&=_-])(login|log-in|signin|sign-in|sso|saml|adfs|oauth2?|idp|authenticate|auth)([\/.?&=_-]|$)/i;
  const movedToSignIn = fin && fin !== asked && SIGN.test(fin.replace(/^https?:\/\/[^\/]+/i, '') || '') && !SIGN.test(asked.replace(/^https?:\/\/[^\/]+/i, ''));
  if (code === 401 || code === 407 || movedToSignIn) return { state: 'signin', label: 'Needs sign-in', code };
  if (code >= 200 && code < 400) return { state: 'ok', label: 'Works', code };
  if (code === 404 || code === 410) return { state: 'broken', label: code + ' Not found', code };
  if (code === 403 || code === 429) return { state: 'refused', label: code + ' The site refused the check', code };
  return { state: 'error', label: (code || '?') + ' Site error', code };
}
