/**
 * Final Check - alignment repairs and filters run after alignModels. The SAME FILE in COMeT and in the
 * stand-alone Final Check app (COMeT-eLUNa/Final_Check): a change goes into both.
 *  - reconcileContainers: the same text in a table (or text box) on one side and in plain paragraphs on the other;
 *  - joinTableRows / joinedModel / placeOnCell: a table on one side whose ROWS are paragraphs on the other;
 *  - fillGaps: as many lone paragraphs on each side between two aligned ones, paired in order;
 *  - titlePage / inRunningHeaderFooter: the running headers and footers (not the title page's masthead).
 */
import { alignSequences } from './align.js';
import { foreignLabel } from './source-lang.js';

/**
 * Pairs the paragraphs the alignment left alone on BOTH sides when one of them is in a table (or a text
 * box) and the other is not: the title page laid out in a table in the translation and in plain paragraphs
 * in the original is layout, not an omission. The pairs found are written into the alignment (srcToTgt /
 * tgtToSrc), so the paragraph checks stop reporting them and the other checks compare them. Returns how
 * many pairs were added.
 */
export function reconcileContainers(src, tgt, alignment) {
  const order = (model) => {
    const out = [];
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') out.push(model.paras[b.paraId]);
      else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) for (const id of c.paraIds) out.push(model.paras[id]);
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) out.push(model.paras[id]);
    }
    return out.filter(Boolean);
  };
  const boxed = (p) => (p.loc.table !== null && p.loc.table !== undefined) || (p.loc.tb !== undefined && p.loc.tb !== null);
  const lone = (model, map) => order(model).filter(p => p.loc.area === 'body' && (p.text || '').trim() && map.get(p.id) === null);
  const sL = lone(src, alignment.srcToTgt), tL = lone(tgt, alignment.tgtToSrc);
  if (!sL.length || !tL.length) return 0;
  if (!sL.some(boxed) && !tL.some(boxed)) return 0;
  let n = 0;
  for (const mv of alignSequences(sL, tL)) {
    if (mv.srcIdx === null || mv.tgtIdx === null) continue;
    const sp = sL[mv.srcIdx], tp = tL[mv.tgtIdx];
    if (boxed(sp) === boxed(tp)) continue;          // same container: the alignment already said no
    alignment.srcToTgt.set(sp.id, tp.id);
    alignment.tgtToSrc.set(tp.id, sp.id);
    (alignment.layoutPairs = alignment.layoutPairs || []).push([sp.id, tp.id]);
    n++;
  }
  return n;
}

/**
 * A TABLE ON ONE SIDE ONLY that lays out, one ROW per paragraph, what the other side writes as plain paragraphs:
 * "Recommendation 6.<tab>To consider ..." in the original, a row "Recomendaci\u00f3n 6." | "Examinar ..." in the
 * translation (S/2024/914). The alignment paired the label cell with the paragraph and left the text cell alone
 * (an "omitted sentence" and a "paragraph with no counterpart" for every recommendation). Here the cells of a
 * row are read as ONE paragraph (joined by a tab) and aligned again with the paragraphs around: the label cell
 * keeps the one-to-one pair, every cell of the row points to the paragraph. Only tables with no counterpart and
 * at least two rows of several cells; only when it pairs more of the table than before. Returns the joins:
 * [{ side: 'src' | 'tgt' (where the table is), ids: [paragraph ids of the row's cells, in order], other }].
 */
export function joinTableRows(src, tgt, alignment) {
  const joins = [];
  const none = (v) => v === null || v === undefined;
  for (const tp of (alignment.tablePairs || [])) {
    const side = tp.srcTable && !tp.tgtTable ? 'src' : (!tp.srcTable && tp.tgtTable ? 'tgt' : null);
    if (!side) continue;
    const table = side === 'src' ? tp.srcTable : tp.tgtTable;
    const B = side === 'src' ? src : tgt, A = side === 'src' ? tgt : src;
    const bToA = side === 'src' ? alignment.srcToTgt : alignment.tgtToSrc;
    const aToB = side === 'src' ? alignment.tgtToSrc : alignment.srcToTgt;
    const filled = (id) => !!(B.paras[id] && (B.paras[id].text || '').trim());
    const items = [], tableIds = new Set();
    let wide = 0;
    for (const row of table.rows) {
      const firsts = [], rest = [];
      for (const c of row) {
        for (const id of c.paraIds) tableIds.add(id);
        const ids = c.paraIds.filter(filled);
        if (ids.length) { firsts.push(ids[0]); rest.push(...ids.slice(1)); }
      }
      if (!firsts.length) continue;
      if (firsts.length > 1) wide++;
      items.push({ id: firsts[0], ids: firsts, text: firsts.map(id => B.paras[id].text.trim()).join('\t'), isHeading: false, listLabel: null });
      for (const id of rest) items.push({ id, ids: [id], text: B.paras[id].text, isHeading: B.paras[id].isHeading, listLabel: B.paras[id].listLabel });
    }
    if (wide < 2) continue;
    const aList = A.paras.filter(p => p.loc.area === 'body' && none(p.loc.table) && none(p.loc.tb) && (p.text || '').trim());
    const aPos = new Map(aList.map((p, i) => [p.id, i]));
    // Where the table's cells were paired, around the middle one: a cell paired far away (a lone paragraph of
    // another section) does not stretch the stretch.
    const at = [];
    for (const id of tableIds) { const a = bToA.get(id); if (!none(a) && aPos.has(a)) at.push(aPos.get(a)); }
    if (!at.length) continue;
    at.sort((x, y) => x - y);
    const mid = at[at.length >> 1], reach = items.length + 10;
    let lo = Infinity, hi = -1;
    for (const x of at) if (Math.abs(x - mid) <= reach) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    const lone = (p) => none(aToB.get(p.id));
    // Outwards over paragraphs left alone, or paired ACROSS the table (before it on one side, after it on the other).
    const tMin = Math.min(...tableIds), tMax = Math.max(...tableIds);
    const across = (p, after) => !lone(p) && (after ? aToB.get(p.id) < tMin : aToB.get(p.id) > tMax);
    for (let k = 0; k < 10 && lo > 0 && (lone(aList[lo - 1]) || across(aList[lo - 1], false)); k++) lo--;
    for (let k = 0; k < 10 && hi < aList.length - 1 && (lone(aList[hi + 1]) || across(aList[hi + 1], true)); k++) hi++;
    // A table whose cells were paired far and wide (the alignment lost its way elsewhere): left as it is.
    if (hi - lo > 2 * items.length + 10) continue;
    // Every paragraph between the first and the last one paired into the table: one paired there with the
    // lead-in before the table, or with an empty paragraph, was the alignment losing its way.
    const span = aList.slice(lo, hi + 1);
    const spanIds = new Set(span.map(p => p.id));
    // The paragraphs just before and after the table on its side ("El Grupo formula las siguientes
    // recomendaciones:") go into the sequence too, when they are alone or paired within the range.
    const bList = B.paras.filter(p => p.loc.area === 'body' && none(p.loc.table) && none(p.loc.tb) && (p.text || '').trim());
    const near = (p) => none(bToA.get(p.id)) || spanIds.has(bToA.get(p.id));
    const pre = [], post = [];
    for (let k = bList.length - 1; k >= 0 && pre.length < 10; k--) {
      if (bList[k].id > tMin) continue;
      if (!near(bList[k])) break;
      pre.unshift(bList[k]);
    }
    for (let k = 0; k < bList.length && post.length < 10; k++) {
      if (bList[k].id < tMax) continue;
      if (!near(bList[k])) break;
      post.push(bList[k]);
    }
    const one = (p) => ({ id: p.id, ids: [p.id], text: p.text, isHeading: p.isHeading, listLabel: p.listLabel });
    items.unshift(...pre.map(one));
    items.push(...post.map(one));
    // A paragraph of the span paired with one of text outside the table and its neighbours keeps its pair, when
    // the pair is a good one.
    const seq = new Set(pre.concat(post).map(p => p.id));
    const scores = alignment.pairScores || new Map();
    const range = span.filter(p => {
      const b = aToB.get(p.id);
      if (none(b) || tableIds.has(b) || seq.has(b) || !(B.paras[b] && (B.paras[b].text || '').trim())) return true;
      if (aPos.get(p.id) < mid ? b > tMax : b < tMin) return true;
      const sc = scores.get(side === 'tgt' ? p.id : b);
      return typeof sc === 'number' && sc < 0.45;
    });
    const inRange = new Set(range.map(p => p.id));
    const moves = (side === 'src' ? alignSequences(items, range) : alignSequences(range, items))
      .filter(m => !none(m.srcIdx) && !none(m.tgtIdx))
      .map(m => side === 'src' ? { item: items[m.srcIdx], a: range[m.tgtIdx] } : { item: items[m.tgtIdx], a: range[m.srcIdx] });
    const covered = moves.reduce((n, m) => n + m.item.ids.filter(id => tableIds.has(id)).length, 0);
    let before = 0;
    for (const id of tableIds) if (inRange.has(bToA.get(id))) before++;
    if (covered <= before) continue;
    const old = new Map(range.map(p => [p.id, aToB.get(p.id)]));
    for (const p of range) {
      const b = aToB.get(p.id);
      if (!none(b) && bToA.get(b) === p.id) bToA.set(b, null);
      aToB.set(p.id, null);
    }
    for (const id of tableIds) if (inRange.has(bToA.get(id))) bToA.set(id, null);
    for (const m of moves) {
      aToB.set(m.a.id, m.item.id);
      for (const id of m.item.ids) {
        const was = bToA.get(id);
        if (!none(was) && !inRange.has(was) && aToB.get(was) === id) aToB.set(was, null);
        bToA.set(id, m.a.id);
      }
      if (m.item.ids.length > 1) joins.push({ side, ids: m.item.ids.slice(), other: m.a.id });
    }
    // A paragraph paired outside the table before and left alone now gets its pair back, if that one is free.
    for (const p of range) {
      const b = old.get(p.id);
      if (none(aToB.get(p.id)) && !none(b) && !tableIds.has(b) && none(bToA.get(b))) { aToB.set(p.id, b); bToA.set(b, p.id); }
    }
  }
  return joins;
}

/**
 * The model the checks read for one side: each joined row of joinTableRows is ONE paragraph, its cells' texts and
 * runs one after another with a tab between, in the place of its first cell. The model itself is not changed.
 */
export function joinedModel(model, joins, side) {
  const mine = (joins || []).filter(j => j.side === side);
  if (!mine.length) return model;
  const paras = model.paras.slice();
  for (const j of mine) {
    const parts = j.ids.map(id => model.paras[id]);
    const runs = [];
    parts.forEach((p, k) => {
      const rs = p.runs || [];
      if (k) runs.push(Object.assign({}, rs[0] || {}, { t: '\t', fnRef: null, enRef: null, cmRef: null, link: null, img: null, cmRanges: null }));
      runs.push(...rs);
    });
    paras[j.ids[0]] = Object.assign({}, parts[0], {
      text: parts.map(p => p.text || '').join('\t'), runs,
      fnRefs: [].concat(...parts.map(p => p.fnRefs || [])), enRefs: [].concat(...parts.map(p => p.enRefs || []))
    });
  }
  return Object.assign({}, model, { paras });
}

/**
 * Where a finding on a joined row is shown: the cell its first span falls in (spans moved to that cell's text), or
 * the longest cell when it marks the whole paragraph. Returns { paraId, spans }.
 */
export function placeOnCell(model, joins, side, paraId, spans) {
  const j = (joins || []).find(x => x.side === side && x.ids[0] === paraId);
  if (!j) return { paraId, spans };
  const texts = j.ids.map(id => (model.paras[id] && model.paras[id].text) || '');
  if (spans && spans.length) {
    let off = 0;
    for (let k = 0; k < texts.length; k++) {
      const end = off + texts[k].length;
      if (spans[0].start < end || k === texts.length - 1) {
        const mine = spans.filter(s => s.start >= off && s.start < end + 1)
          .map(s => Object.assign({}, s, { start: s.start - off, end: Math.min(s.end, end) - off }));
        return { paraId: j.ids[k], spans: mine };
      }
      off = end + 1;
    }
  }
  let best = 0;
  texts.forEach((t, k) => { if (t.trim().length > texts[best].trim().length) best = k; });
  return { paraId: j.ids[best], spans };
}

/**
 * Pairs the paragraphs the alignment left alone on BOTH sides in the same gap: between two aligned
 * paragraphs, as many lone paragraphs in the original as in the translation (up to four), taken in order.
 * Short headings ("Connectivity" / "\u8fde\u901a" / "Conectividad") carry too little for the aligner to be sure
 * of, and their neighbours already say where they go. Body paragraphs only. Returns how many were paired.
 */
export function fillGaps(src, tgt, alignment) {
  const order = (model) => {
    const out = [];
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') out.push(model.paras[b.paraId]);
      else if (b.type === 'table' && model.tables[b.tIdx]) for (const r of model.tables[b.tIdx].rows) for (const c of r) for (const id of c.paraIds) out.push(model.paras[id]);
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) out.push(model.paras[id]);
    }
    return out.filter(p => p && p.loc.area === 'body' && (p.text || '').trim());
  };
  // A floating paragraph already paired (align.js) is out of the order: it is no neighbour of anything.
  const settled = (map) => (p) => !(p.frame && map.get(p.id) !== null && map.get(p.id) !== undefined);
  const sOrd = order(src).filter(settled(alignment.srcToTgt)), tOrd = order(tgt).filter(settled(alignment.tgtToSrc));
  const tPos = new Map(tOrd.map((p, i) => [p.id, i]));
  const aligned = (id) => { const t = alignment.srcToTgt.get(id); return t !== null && t !== undefined && tPos.has(t); };
  let n = 0, i = 0;
  while (i < sOrd.length) {
    if (aligned(sOrd[i].id)) { i++; continue; }
    let j = i;
    while (j < sOrd.length && !aligned(sOrd[j].id)) j++;
    const lo = i > 0 ? tPos.get(alignment.srcToTgt.get(sOrd[i - 1].id)) : -1;
    const hi = j < sOrd.length ? tPos.get(alignment.srcToTgt.get(sOrd[j].id)) : tOrd.length;
    const run = sOrd.slice(i, j);
    if (lo !== undefined && hi !== undefined && hi > lo) {
      const cand = tOrd.slice(lo + 1, hi);
      const free = cand.filter(p => { const s0 = alignment.tgtToSrc.get(p.id); return s0 === null || s0 === undefined; });
      if (free.length === cand.length && free.length === run.length && run.length <= 4) {
        run.forEach((sp, k) => { alignment.srcToTgt.set(sp.id, free[k].id); alignment.tgtToSrc.set(free[k].id, sp.id); n++; });
      }
    }
    i = j;
  }
  return n;
}

/** The paragraphs of the title page: the first-page header (where the UN masthead lives) and, when there is
 *  none, the default header of the first section; plus the body paragraphs before the first heading or
 *  numbered paragraph (at most 25). */
export function titlePage(model) {
  const hfs = (model.headerFooters || []).filter(e => e && e.kind === 'header');
  const first = hfs.filter(e => e.type === 'first');
  const mast = (first.length ? first : hfs.filter(e => (e.section || 0) === 0 && e.type === 'default')).slice(0, 1);
  const headerIds = [];
  for (const e of mast) for (const id of (e.paraIds || [])) headerIds.push(id);
  // The body before the first numbered paragraph or section heading, tables included (a translation often
  // lays its title page out in a table where the original uses plain paragraphs).
  const bodyIds = [];
  const ends = (p) => (p.listPrefix && /\d|^[IVX]+\.?$/.test(p.listPrefix.trim())) ||
    /^\s*\d{1,3}[.\t]/.test(p.text || '') || !!foreignLabel(p.text || '') || /^\s*[IVX]{1,4}[.)]/.test(p.text || '');
  outer:
  for (const b of (model.blocks || [])) {
    const ids = b.type === 'p' ? [b.paraId]
      : b.type === 'table' && model.tables[b.tIdx] ? model.tables[b.tIdx].rows.flatMap(r => r.flatMap(c => c.paraIds))
      : b.type === 'textbox' ? (b.paraIds || []) : [];
    for (const id of ids) {
      const p = model.paras[id];
      if (!p) continue;
      if (b.type === 'p' && ends(p)) break outer;
      bodyIds.push(p.id);
      if (bodyIds.length >= 40) break outer;
    }
  }
  return { headerIds, bodyIds, mastEntries: mast };
}

const _mastOf = new WeakMap();

/** True for a paragraph of a page header or footer that is not the title page's masthead. */
export function inRunningHeaderFooter(model, pid) {
  if (pid === null || pid === undefined || !model.paras[pid]) return false;
  const p = model.paras[pid];
  if (p.loc.area !== 'header' && p.loc.area !== 'footer') return false;
  // The masthead is worked out once per model (this is asked for every finding).
  let mast = _mastOf.get(model);
  if (!mast) { mast = titlePage(model).headerIds; _mastOf.set(model, mast); }
  return mast.indexOf(pid) === -1;
}

/**
 * The repairs above, in the order the stand-alone app runs them, on an alignment just made by alignModels:
 * layout containers, table rows joined, gaps filled. The joins are kept on the alignment (`alignment.joins`) and
 * returned.
 */
export function repairAlignment(src, tgt, alignment) {
  reconcileContainers(src, tgt, alignment);
  const joins = joinTableRows(src, tgt, alignment);
  fillGaps(src, tgt, alignment);
  alignment.joins = joins;
  return joins;
}

/**
 * A one-click correction (`fix` = { find, replace, occ }) computed on a joined row of joinTableRows, moved to the
 * cell it falls in: { paraId, fix } with `occ` counted in that cell's text, or null when the text to replace
 * runs over two cells (or is not found). A paragraph that was not joined comes back as it is.
 */
export function placeFixOnCell(model, joins, side, paraId, fix) {
  const j = (joins || []).find(x => x.side === side && x.ids[0] === paraId);
  if (!j || !fix) return { paraId, fix };
  const texts = j.ids.map(id => (model.paras[id] && model.paras[id].text) || '');
  const joined = texts.join('\t');
  let at = -1, from = 0;
  for (let n = 0; n <= (fix.occ || 0); n++) {
    at = joined.indexOf(fix.find, from);
    if (at === -1) return null;
    from = at + 1;
  }
  let off = 0;
  for (let k = 0; k < texts.length; k++) {
    const end = off + texts[k].length;
    if (at < end || (at === end && !fix.find.length)) {
      if (at + fix.find.length > end) return null;
      const local = at - off;
      let occ = 0, f = 0, i;
      while ((i = texts[k].indexOf(fix.find, f)) !== -1 && i < local) { occ++; f = i + 1; }
      return { paraId: j.ids[k], fix: Object.assign({}, fix, { occ }) };
    }
    off = end + 1;
  }
  return null;
}
