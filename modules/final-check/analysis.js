/**
 * analysis.js - Final Check's analysis of a pair of files, from the two models to the findings. The SAME FILE in
 * COMeT and in the stand-alone Final Check app (COMeT-eLUNa/Final_Check): a change goes into both.
 *
 *   prepareAnalysis(src, tgt)      aligns the models and repairs the alignment (align-extra.js); works out what is
 *                                  left out of the checks (the contents) and the rows read as one paragraph;
 *   analysisStaged(ctx, opts)      a generator: runs checks.js and un-checks.js pausing between stages, places the
 *                                  findings on their cells and takes out those that say nothing:
 *      - the running page headers and footers (the title page's masthead is checked);
 *      - the contents (table of contents, list of annexes): page numbers differ by nature, and their titles are
 *        checked where they stand;
 *      - "Different number of tables" when the extra ones only lay out what the other side writes as paragraphs;
 *      - a part left in the original's language at the end (annexes "in the language of submission"): ONE
 *        finding says where it starts.
 *
 * The models come with their hidden text already masked (hidden-text.js). Pure: no DOM, no chrome.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

import { alignModels } from './align.js';
import { repairAlignment, joinedModel, placeOnCell, placeFixOnCell, inRunningHeaderFooter } from './align-extra.js';
import { runChecksStaged, CHECK_STAGES } from './checks.js';
import { runUnChecksStaged, UN_CHECK_STAGES, untranslatedPart, layoutTables, contentsParts } from './un-checks.js';
import { tableNoteIssues } from './table-notes.js';
import { followReadingOrder } from './reading-order.js';
import { langInfo } from './source-lang.js';

const _none = (v) => v === null || v === undefined;

/** The alignment of the two models and all the checks need around it. */
export function prepareAnalysis(src, tgt) {
  const alignment = alignModels(src, tgt);
  // Where the two files are laid out differently, the text is paired in reading order (reading-order.js).
  const joins = followReadingOrder(src, tgt, alignment, repairAlignment(src, tgt, alignment));
  alignment.joins = joins;
  const toc = { src: contentsParts(src), tgt: contentsParts(tgt) };
  // The checks read their own copy of the pairs; the previews keep the whole alignment.
  const checked = { ...alignment, srcToTgt: new Map(alignment.srcToTgt), tgtToSrc: new Map(alignment.tgtToSrc) };
  for (const id of toc.src.paraIds) checked.srcToTgt.delete(id);
  for (const id of toc.tgt.paraIds) checked.tgtToSrc.delete(id);
  for (const j of joins) for (const id of j.ids.slice(1)) (j.side === 'src' ? checked.srcToTgt : checked.tgtToSrc).delete(id);
  return { src, tgt, alignment, joins, toc, checked };
}

/**
 * Runs the checks `opts` switches on. Yields { label, done, total } before each stage; returns
 * { issues, part } (part: what untranslatedPart found, or null). Every issue has its own `id`.
 */
export function* analysisStaged(ctx, opts) {
  const { src, tgt, alignment, joins, toc, checked } = ctx;
  const srcC = joinedModel(src, joins, 'src'), tgtC = joinedModel(tgt, joins, 'tgt');
  const total = CHECK_STAGES.length + UN_CHECK_STAGES.length;
  const raw = [];
  let done = 0;
  for (const gen of [runChecksStaged(srcC, tgtC, checked, opts), runUnChecksStaged(srcC, tgtC, checked, opts)]) {
    let r;
    while (!(r = gen.next()).done) yield { label: (r.value && r.value.label) || '', done: Math.min(done++, total - 1), total };
    raw.push(...(r.value || []));
  }
  const lay = { src: layoutTables(src, tgt, alignment.srcToTgt), tgt: layoutTables(tgt, src, alignment.tgtToSrc) };
  const nTables = (m, l, c) => m.tables.filter(t => l.indexOf(t.idx) === -1 && c.tables.indexOf(t.idx) === -1).length;
  const sameTables = nTables(src, lay.src, toc.src) === nTables(tgt, lay.tgt, toc.tgt);
  const part = untranslatedPart(src, tgt, alignment);
  const issues = [];
  // Where the structure is too different to pair (reading-order.js), ONE finding instead of one per paragraph.
  const unsure = opts.paragraphs ? (alignment.unsure || []) : [];
  const vague = { src: new Set(unsure.flatMap(z => z.src)), tgt: new Set(unsure.flatMap(z => z.tgt)) };
  for (const i of raw) {
    if (joins.length) _place(i, src, tgt, joins);
    if (inRunningHeaderFooter(src, i.srcParaId) || inRunningHeaderFooter(tgt, i.tgtParaId)) continue;
    if (toc.src.paraIds.has(i.srcParaId) || toc.tgt.paraIds.has(i.tgtParaId)) continue;
    if (sameTables && i.check === 'tables' && /^Different number of tables/.test(i.title || '')) continue;
    if (i.check === 'paragraphs' && /counterpart$/.test(i.title || '') && (_none(i.tgtParaId) ? vague.src.has(i.srcParaId) : _none(i.srcParaId) && vague.tgt.has(i.tgtParaId))) continue;
    if (part) {
      if (part.srcIds.has(i.srcParaId) || part.tgtIds.has(i.tgtParaId)) continue;
      if (_none(i.srcParaId) && _none(i.tgtParaId) && /^Different number of/.test(i.title || '')) continue;
    }
    issues.push(i);
  }
  for (const z of unsure) {
    const ids = { src: z.src.filter(id => !toc.src.paraIds.has(id) && !(part && part.srcIds.has(id))), tgt: z.tgt.filter(id => !toc.tgt.paraIds.has(id) && !(part && part.tgtIds.has(id))) };
    if (!ids.src.length && !ids.tgt.length) continue;
    const list = (m, l) => l.slice(0, 6).map(id => '"' + (m.paras[id].text || '').trim().replace(/\s+/g, ' ').slice(0, 50) + '"').join(', ') + (l.length > 6 ? ' and ' + (l.length - 6) + ' more' : '');
    issues.push({ check: 'paragraphs', severity: 'error', sigKey: 'unsure',
      title: 'Different structure here: compare it by hand',
      message: 'The two files are laid out so differently here that ' + ids.src.length + ' paragraph(s) of the source and ' + ids.tgt.length +
        ' of the target could not be paired. Something may be missing. Source: ' + list(src, ids.src) + '. Target: ' + list(tgt, ids.tgt) + '.',
      srcParaId: ids.src.length ? ids.src[0] : null, tgtParaId: ids.tgt.length ? ids.tgt[0] : null, srcSpans: null, tgtSpans: null, excerpt: '' });
  }
  if (opts.tables) for (const [si, ti] of (alignment.reordered || [])) {
    const first = (m, t) => { const ids = t.rows.flatMap(r => r.flatMap(c => c.paraIds)); return ids.find(id => (m.paras[id].text || '').trim()) ?? null; };
    issues.push({ check: 'tables', severity: 'warn', sigKey: 'row-order',
      title: 'Table ' + (si + 1) + ': rows in another order',
      message: 'The rows of this table are not in the order of the source. They are compared by what they say. It is right for a list in alphabetical order in each language; otherwise a row was moved.',
      srcParaId: first(src, src.tables[si]), tgtParaId: first(tgt, tgt.tables[ti]), srcSpans: null, tgtSpans: null, excerpt: '' });
  }
  // Counted table by table, on the documents as they are (no joined rows).
  if (opts.footnotes) for (const i of tableNoteIssues(src, tgt, alignment)) {
    if (!(part && part.srcIds.has(i.srcParaId)) && !toc.src.paraIds.has(i.srcParaId)) issues.push(i);
  }
  if (part && opts.untranslated) {
    const first = !_none(part.srcFirst) ? (src.paras[part.srcFirst].text || '').trim().slice(0, 60) : '';
    issues.push({ check: 'untranslated', severity: 'warn', sigKey: 'untranslated-part',
      title: 'Not translated from here on: ' + part.count + ' paragraph(s) left in ' + langInfo(opts.srcLang || 'en').name,
      message: 'From "' + first + '" to the end, the translation reproduces the original' +
        (part.noted ? ', as its note says (annexes circulated in the language of submission).'
          : '. If it is not meant to be so (annexes circulated in the language of submission), it was left untranslated.') +
        ' That part is not checked.',
      srcParaId: part.srcFirst, tgtParaId: part.tgtFirst, srcSpans: null, tgtSpans: null, excerpt: '' });
  }
  issues.forEach((i, n) => { i.id = n; });
  return { issues, part };
}

/**
 * A finding on a joined table row (joinTableRows) goes to the cell it falls in, and its one-click correction
 * with it (dropped when the text to replace runs over two cells).
 */
function _place(i, src, tgt, joins) {
  const s = placeOnCell(src, joins, 'src', i.srcParaId, i.srcSpans);
  const t = placeOnCell(tgt, joins, 'tgt', i.tgtParaId, i.tgtSpans);
  if (i.fix) {
    const f = placeFixOnCell(tgt, joins, 'tgt', i.tgtParaId, i.fix);
    if (!f) delete i.fix;
    else { i.fix = f.fix; if (f.paraId !== t.paraId) { t.paraId = f.paraId; t.spans = null; } }
  }
  i.srcParaId = s.paraId; i.srcSpans = s.spans; i.tgtParaId = t.paraId; i.tgtSpans = t.spans;
}
