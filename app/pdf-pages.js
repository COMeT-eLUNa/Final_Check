/**
 * pdf-pages.js - The page of the original a finding is on, read from the original's PDF (optional): a .docx has
 * no fixed pagination, so the "page" column says "n/a" until the user gives the PDF of the original (dropped on the
 * original's preview, or "PDF for pages..."). The PDF is read in this browser with pdf.js (libs/pdfjs, Apache 2.0);
 * nothing is sent anywhere.
 *
 * Each paragraph is looked for by its LETTERS only (no digits, spaces or punctuation: note calls, line-end
 * hyphens and the PDF's line breaks do not break the match), a few short probes from its start, middle and end,
 * searching forward from the paragraph before it, so a heading repeated in the table of contents is found where
 * it stands. The page given is the PDF's own page label when it has them, else its page number.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

let _lib = null;
async function _pdfjs() {
  if (!_lib) {
    _lib = await import('../libs/pdfjs/pdf.min.mjs');
    _lib.GlobalWorkerOptions.workerSrc = new URL('../libs/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  }
  return _lib;
}

/** Only the letters of a text, folded: "Infor-\nmation, 12" -> "information". */
export function lettersOf(text) {
  return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}]+/gu, '');
}

/**
 * Reads a PDF into { name, pageCount, text, starts, labels }: the letters of every page one after the other,
 * where each page starts in that text, and the page labels (or null).
 */
export async function readPdfPages(file, onProgress) {
  const lib = await _pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  let labels = null;
  try { labels = await doc.getPageLabels(); } catch (_) { labels = null; }
  const parts = [], starts = [];
  let len = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const t = lettersOf(tc.items.map(it => it.str || '').join(' '));
    starts.push(len);
    parts.push(t);
    len += t.length;
    page.cleanup();
    if (onProgress && (i % 10 === 0 || i === doc.numPages)) onProgress(i, doc.numPages);
  }
  const pageCount = doc.numPages;
  await doc.destroy();
  return { name: file.name || 'original.pdf', pageCount, text: parts.join(''), starts, labels };
}

function _pageAt(pdf, offset) {
  let lo = 0, hi = pdf.starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pdf.starts[mid] <= offset) lo = mid; else hi = mid - 1; }
  return lo;
}

/** The page label of a 0-based page index. */
export function pageLabel(pdf, idx) {
  const l = pdf.labels && pdf.labels[idx];
  return l && String(l).trim() ? String(l).trim() : String(idx + 1);
}

/**
 * The page of each paragraph of a model: Map paraId -> page label. Paragraphs are walked in the order of the
 * document (body with its tables and text boxes, then notes); a paragraph too short to be told apart (fewer than
 * 12 letters) gets the page of the paragraph before it.
 */
export function pagesOfModel(pdf, model) {
  const out = new Map();
  if (!pdf || !model) return out;
  const order = [];
  for (const b of (model.blocks || [])) {
    if (b.type === 'p') order.push(b.paraId);
    else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) order.push(...c.paraIds);
    else if (b.type === 'textbox') order.push(...(b.paraIds || []));
  }
  const notes = [];
  for (const n of (model.footnotes || []).concat(model.endnotes || [])) notes.push(...n.paraIds);
  let cursor = 0, lastIdx = null;
  const find = (letters, from) => {
    if (letters.length < 12) return -1;
    const L = letters.length, w = Math.min(28, L);
    const probes = [letters.slice(0, w), letters.slice(Math.max(0, (L >> 1) - (w >> 1)), Math.max(0, (L >> 1) - (w >> 1)) + w), letters.slice(L - w)];
    for (const p of probes) {
      let at = pdf.text.indexOf(p, from);
      if (at === -1 && from > 0) at = pdf.text.indexOf(p);
      if (at !== -1) return p === probes[0] ? at : Math.max(0, at - (letters.indexOf(p)));
    }
    return -1;
  };
  let found = 0, total = 0;   // paragraphs long enough to be looked for, and those found (is it this document?)
  for (const id of order) {
    const p = model.paras[id];
    if (!p) continue;
    const letters = lettersOf(p.text);
    if (letters.length >= 12) total++;
    const at = find(letters, cursor);
    if (at !== -1) { lastIdx = _pageAt(pdf, at); cursor = at; found++; }
    if (lastIdx !== null) out.set(id, pageLabel(pdf, lastIdx));
  }
  for (const id of notes) {
    const p = model.paras[id];
    if (!p) continue;
    const at = find(lettersOf(p.text), 0);
    if (at !== -1) out.set(id, pageLabel(pdf, _pageAt(pdf, at)));
  }
  out.found = found;
  out.total = total;
  return out;
}
