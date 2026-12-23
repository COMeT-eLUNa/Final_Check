/**
 * memory.js - What the app remembers of each document, in this browser only (IndexedDB, key "memory"): the findings
 * dismissed and the link table in use. A document is known by the text of its ORIGINAL.
 *
 * A dismissal holds while BOTH paragraphs of the finding stay as they were: loading a corrected translation keeps
 * the dismissals of the paragraphs nobody touched, and asks again about the others.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { kvGet, kvSet } from './store.js';

const KEY = 'memory';
const MAX_DOCS = 60;

/** A short fingerprint of a text (53 bits). */
export function hashText(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The key of a document: its original's text. */
export function docKey(model) {
  return model ? hashText(model.paras.map(p => p.text || '').join('\n')) : '';
}

/**
 * The signature of each finding: what it says and the text of its two paragraphs, not where they stand. The same
 * finding on the same words again ("Total" in two tables) is told apart by its rank.
 */
export function signatures(issues, src, tgt) {
  const seen = new Map();
  const text = (m, id) => (id === null || id === undefined || !m.paras[id]) ? '' : m.paras[id].text || '';
  return issues.map(i => {
    const base = [i.check, i.sigKey || i.title, hashText(text(src, i.srcParaId) + '\n' + text(tgt, i.tgtParaId))].join('|');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? base + '|' + n : base;
  });
}

/** What is remembered of a document: { dismissed: Set, linkTable }. */
export async function recall(key) {
  let all = null;
  try { all = await kvGet(KEY); } catch (_) { all = null; }
  const d = (all && key && all[key]) || {};
  return { dismissed: new Set(Array.isArray(d.dismissed) ? d.dismissed : []), linkTable: d.linkTable || null };
}

let _queue = Promise.resolve();
/** Keeps it (nothing to keep: the document is forgotten). The oldest go beyond MAX_DOCS. Writes one after another. */
export function remember(key, dismissed, linkTable) {
  if (!key) return Promise.resolve();
  const list = [...(dismissed || [])];
  _queue = _queue.then(async () => {
    const all = (await kvGet(KEY)) || {};
    if (list.length || linkTable) all[key] = { at: Date.now(), dismissed: list, linkTable: linkTable || null };
    else delete all[key];
    const keys = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
    for (const k of keys.slice(MAX_DOCS)) delete all[k];
    await kvSet(KEY, all);
  }).catch(e => { console.warn('Not remembered:', e); });
  return _queue;
}
