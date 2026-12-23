/**
 * links-panel.js - Draws the tab "Links" (links.js): the counts, which are also filters, and one row per link.
 * An address opens in a tab of its own when it is clicked; "Compare" opens both pages side by side.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { LINK_STATES, linkCounts } from './links.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const _href = (u) => (/^www\./i.test(u) ? 'http://' + u : u);

function _address(url) {
  const a = el('a', 'lk-url', url);
  a.href = _href(url);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.title = 'Open ' + url;
  a.addEventListener('click', ev => ev.stopPropagation());
  return a;
}

/** Opens both pages side by side, in two windows used again each time. Returns false when the browser stopped one. */
export function comparePages(srcUrl, tgtUrl) {
  const w = Math.floor(screen.availWidth / 2), h = screen.availHeight - 40;
  const left = screen.availLeft || 0, top = screen.availTop || 0;
  const open = (name, x, url) => {
    const win = window.open('', name, 'popup,width=' + w + ',height=' + h + ',left=' + x + ',top=' + top);
    if (!win) return false;
    try { win.opener = null; } catch (_) { /* it already shows a page of another site */ }
    win.location.href = _href(url);
    try { win.focus(); } catch (_) { /* not essential */ }
    return true;
  };
  const a = open('fc_link_original', left, srcUrl);
  const b = open('fc_link_spanish', left + w, tgtUrl);
  return a && b;
}

/**
 * @param {Object} o  host (the counts), body (the table's body), empty (the message), rows, filter (a state or ''),
 *   where(srcId, tgtId), onFilter(state), onRow(row, tr), onCompare(row)
 */
export function drawLinks(o) {
  const { host, body } = o;
  host.textContent = '';
  body.textContent = '';
  const c = linkCounts(o.rows);
  const chip = (state, label, n, tone, tip) => {
    const b = el('button', 'lk-chip tone-' + tone + (o.filter === state ? ' on' : ''), label + ' ');
    b.appendChild(el('strong', '', String(n)));
    b.title = tip;
    b.setAttribute('aria-pressed', String(o.filter === state));
    b.addEventListener('click', () => o.onFilter(o.filter === state ? '' : state));
    host.appendChild(b);
  };
  if (o.rows.length) {
    host.appendChild(el('span', 'muted', c.src + ' in the original \u00b7 ' + c.tgt + ' in the translation'));
    chip('', 'All', o.rows.length, 'plain', 'Every link');
    for (const [id, s] of Object.entries(LINK_STATES)) if (c.by[id]) chip(id, s.label, c.by[id], s.tone, s.tip);
  }
  const rows = o.rows.filter(r => !o.filter || r.state === o.filter);
  o.empty.hidden = !!rows.length;
  const frag = document.createDocumentFragment();
  rows.forEach((r) => {
    const s = LINK_STATES[r.state];
    const tr = el('tr', 'tone-' + s.tone);
    tr._link = r;
    const cell = (l) => {
      const td = el('td', 'lk-side');
      if (!l) { td.appendChild(el('span', 'muted', '\u2014')); return td; }
      td.append(el('div', 'lk-words', l.text.trim().replace(/\s+/g, ' ')), _address(l.url));
      return td;
    };
    const st = el('td', 'lk-state');
    const badge = el('span', 'lk-badge', s.label);
    badge.title = s.tip;
    st.appendChild(badge);
    if (r.expected && (r.state === 'nottable' || r.state === 'missing')) { const d = el('div', 'lk-expected', 'The table gives: '); d.appendChild(_address(r.expected)); st.appendChild(d); }
    const act = el('td', 'lk-act');
    if (r.src && r.tgt && r.state !== 'same') {
      const b = el('button', 'btn small', 'Compare');
      b.title = 'Open both pages side by side: the original on the left, the translation\u2019s on the right';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); o.onCompare(r); });
      act.appendChild(b);
    }
    tr.append(el('td', 'c-n', String(o.rows.indexOf(r) + 1)), cell(r.src), cell(r.tgt), st, el('td', 'c-loc', o.where(r.srcParaId, r.tgtParaId)), act);
    tr.addEventListener('click', () => o.onRow(r, tr));
    frag.appendChild(tr);
  });
  body.appendChild(frag);
}
