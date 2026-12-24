/**
 * preview-renderer.js - Renders a docx-model.js document model as Word-like
 * HTML for the Final Check dual-pane preview.
 *
 * Every paragraph becomes an element with data-pid="<paraId>" so the
 * orchestrator can wire click-to-navigate in both directions. Fidelity kept:
 * a page "sheet", paragraph alignment/indentation/spacing (resolved through
 * styles.xml by the parser), bold/italic/underline/strike/small caps,
 * font sizes and colors, highlights, superscript/subscript, headings, tables
 * with borders, shading, column widths and merged cells, embedded images,
 * footnote reference marks and hyperlinks (shown as links, not clickable).
 *
 * Issue highlighting: paragraphs listed in paraDecor get a severity class and
 * character spans (issue.srcSpans) are wrapped in <mark> while emitting runs.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

// Labels for the tooltip of a coloured stretch. Covers both views: the match
// ORIGIN and the current eLUNa STATUS (validated / tentative).
const _ORIGIN_LABEL = {
  validated: 'validated in eLUNa', tentative: 'tentative in eLUNa',
  auto: 'autoreplaced (Draft)', full: '100% match', term: 'terminology',
  fuzzy: 'fuzzy match', none: 'no match (translated from scratch)',
  unpaired: 'NOT matched to any eLUNa segment - its state is unknown'
};

const HIGHLIGHT_COLORS = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff',
  blue: '#0000ff', red: '#ff0000', darkBlue: '#00008b', darkCyan: '#008b8b',
  darkGreen: '#006400', darkMagenta: '#8b008b', darkRed: '#8b0000',
  darkYellow: '#808000', darkGray: '#a9a9a9', lightGray: '#d3d3d3', black: '#000000'
};

/**
 * @param {Object} model     document model
 * @param {HTMLElement} host container to fill
 * @param {Map} paraDecor    paraId -> { severity: 'error'|'warn', spans: [{start,end}] }
 * @param {Map} linkSpans    paraId -> [{start,end,tfid}] transform URL spans to
 *                           wrap (so the panel can highlight/glow the exact URL,
 *                           including URLs inside footnote paragraphs)
 * @param {Object} [opts]    tracked: draw the file's own tracked changes
 *                           (insertions marked, deletions struck through).
 *                           Purely visual: deleted text is NOT part of the
 *                           model text and never enters any comparison;
 *                           showXE: draw a label where each index entry (XE
 *                           field) sits. Also purely visual: the field code is
 *                           not text and never enters any comparison either;
 *                           showDrift: stripe the stretches whose translation
 *                           differs from eLUNa's (originSpans `drift`).
 */
/**
 * The left and right indent (px, as the model gives them) that most of the BODY's text has: each value
 * weighed by the length of the text that carries it, the body's own paragraphs only (not tables, notes,
 * headers or text boxes). A document with no common indent gives 0. Exported for the tests.
 */
export function commonBodyIndent(model) {
  const tally = { left: new Map(), right: new Map() };
  const blocks = (model && Array.isArray(model.blocks)) ? model.blocks : [];
  for (const block of blocks) {
    if (!block || block.type !== 'p') continue;
    const para = model.paras[block.paraId];
    if (!para) continue;
    const w = String(para.text || '').trim().length;
    if (!w) continue;
    const f = para.fmt || {};
    const l = Math.max(0, Math.min(f.indLeft || 0, 240));
    const r = Math.max(0, Math.min(f.indRight || 0, 240));
    tally.left.set(l, (tally.left.get(l) || 0) + w);
    tally.right.set(r, (tally.right.get(r) || 0) + w);
  }
  const top = (m) => {
    let best = 0, bestW = -1;
    for (const [v, w] of m) if (w > bestW || (w === bestW && v < best)) { best = v; bestW = w; }
    return best;
  };
  return { left: top(tally.left), right: top(tally.right) };
}

export function renderPreview(model, host, paraDecor, linkSpans, originSpans, opts) {
  // What the previews SHOW, as opposed to what the document says: the file's
  // own tracked changes and the index-entry marks. Both are off unless the
  // reviewer switches them on in the gear.
  const view = { tracked: !!(opts && opts.tracked), showXE: !!(opts && opts.showXE),
    xeDrag: !!(opts && opts.xeDrag), showDrift: !!(opts && opts.showDrift) };
  host.textContent = '';
  const sheet = document.createElement('div');
  sheet.className = 'fc-sheet';
  // The indent (left and right) most of the body's text shares: the reading margins slider can take it
  // away in its last half (final-check.js _applySheetMargin sets --fc-ind-k), so a style indented on
  // both sides stops wasting the width of the panel. Only the preview: the export keeps every w:ind.
  const base = commonBodyIndent(model);
  sheet.style.setProperty('--fc-ind-base-l', base.left + 'px');
  sheet.style.setProperty('--fc-ind-base-r', base.right + 'px');

  // HEADERS AND FOOTERS (docx-model.js headerFooters), read only: a band at the TOP of the sheet, where
  // the page shows its header, with one entry per variant the document shows. In a merged set, each file's
  // own band opens that file, under its separator.
  const hfAll = Array.isArray(model.headerFooters) ? model.headerFooters.filter(e => e && !e.empty) : [];
  const hfBand = (chunk) => {
    const list = hfAll.filter(e => (chunk === undefined) ? true : e.chunk === chunk);
    if (list.length) sheet.appendChild(_renderHeaderFooterBand(model, list, paraDecor, linkSpans, originSpans, view));
  };
  if (!model.merged) hfBand(undefined);

  // On a MERGED model (several chunk files read as one continuous document),
  // mark where each file starts. Without it the reviewer cannot tell whether a
  // jump in the text is a real discontinuity or just the seam between two
  // chunks -- which is exactly the confusion the merged view exists to remove.
  let lastChunk = null;
  for (const block of model.blocks) {
    if (model.merged) {
      const ch = block.type === 'table'
        ? (model.tables[block.tIdx] ? model.tables[block.tIdx].chunk : null)
        : (model.paras[block.paraId] ? model.paras[block.paraId].chunk : null);
      if (ch !== null && ch !== undefined && ch !== lastChunk) {
        sheet.appendChild(_renderChunkSeparator(model, ch));
        hfBand(ch);
        lastChunk = ch;
      }
    }
    if (block.type === 'p') {
      sheet.appendChild(_renderPara(model, model.paras[block.paraId], paraDecor, linkSpans, originSpans, view, true));
    } else if (block.type === 'table') {
      sheet.appendChild(_renderTable(model, model.tables[block.tIdx], paraDecor, linkSpans, originSpans, view));
    } else if (block.type === 'textbox') {
      sheet.appendChild(_renderTextBox(model, block, paraDecor, linkSpans, originSpans, view));
    }
  }

  if (model.footnotes.length) {
    sheet.appendChild(_renderNotesSection(model, model.footnotes, paraDecor, linkSpans, 'fn', originSpans, view));
  }
  if (model.endnotes.length) {
    sheet.appendChild(_renderNotesSection(model, model.endnotes, paraDecor, linkSpans, 'en', originSpans, view));
  }

  host.appendChild(sheet);
}

/**
 * A TEXT BOX of the body (docx-model.js _parseBodyTextBoxes), drawn right after the paragraph that holds it:
 * a framed box with a small label, its paragraphs drawn and edited as the text's are.
 */
function _renderTextBox(model, block, paraDecor, linkSpans, originSpans, view) {
  const box = document.createElement('div');
  box.className = 'fc-tbox';
  box.dataset.tb = String(block.tb);
  const label = document.createElement('div');
  label.className = 'fc-tbox-label';
  label.textContent = 'Text box';
  label.title = 'A text box of the document, shown after the paragraph it is anchored to (in Word it may sit elsewhere on the page). Double-click a paragraph to correct it, as in the text: the export writes it into the text box.';
  box.appendChild(label);
  for (const pid of (block.paraIds || [])) {
    const para = model.paras[pid];
    if (para) box.appendChild(_renderPara(model, para, paraDecor, linkSpans, originSpans, view, true));
  }
  return box;
}

/**
 * The band of headers and footers: each entry with its label ("Header", "Footer (first page)") and its
 * content drawn as the text is (paragraphs, tables, pictures, eLUNa colours, issue marks). Its paragraphs
 * are edited like any other (the export writes the part they belong to, docx-model.js loc.part).
 */
function _renderHeaderFooterBand(model, entries, paraDecor, linkSpans, originSpans, view) {
  const band = document.createElement('div');
  band.className = 'fc-hf';
  for (const e of entries) {
    const item = document.createElement('div');
    item.className = 'fc-hf-item fc-hf-' + e.kind;
    item.dataset.hf = String(e.id);
    const label = document.createElement('div');
    label.className = 'fc-hf-label';
    label.textContent = e.label;
    label.title = 'Shown as the document has it. Double-click a paragraph to correct it, as in the text: the export writes it into this ' + e.kind + '.';
    item.appendChild(label);
    const body = document.createElement('div');
    body.className = 'fc-hf-body';
    for (const b of (e.blocks || [])) {
      if (b.type === 'p') {
        const para = model.paras[b.paraId];
        if (para) body.appendChild(_renderPara(model, para, paraDecor, linkSpans, originSpans, view));
      } else if (b.type === 'table' && b.table) {
        const tw = _renderTable(model, b.table, paraDecor, linkSpans, originSpans, view);
        // Not one of the document's tables: the "Go to > Tables" navigator leaves it out.
        if (tw && tw.classList) tw.classList.add('fc-hf-tw');
        body.appendChild(tw);
      }
    }
    item.appendChild(body);
    band.appendChild(item);
  }
  return band;
}

/** Seam between two chunk files of a merged preview: a rule with the file name.
 *  Not selectable, so it can never end up in a copied excerpt or in Read aloud. */
function _renderChunkSeparator(model, chunkIdx) {
  const ch = (model.chunks || [])[chunkIdx] || null;
  const el = document.createElement('div');
  el.className = 'fc-chunk-sep';
  el.dataset.chunk = String(chunkIdx);
  const label = document.createElement('span');
  label.className = 'fc-chunk-sep-label';
  label.textContent = (chunkIdx + 1) + ' \u00b7 ' + ((ch && ch.fileName) || 'file ' + (chunkIdx + 1));
  label.title = ch
    ? (ch.fileName + ' \u2014 ' + ch.paras + ' paragraphs of the merged document')
    : '';
  el.appendChild(label);
  return el;
}

function _renderNotesSection(model, notes, paraDecor, linkSpans, kind, originSpans, view) {
  const sec = document.createElement('div');
  sec.className = 'fc-notes-section';
  for (const note of notes) {
    const noteDiv = document.createElement('div');
    noteDiv.className = 'fc-note';
    noteDiv.dataset.noteid = String(note.id);
    noteDiv.dataset.notekind = kind || 'fn';
    const marker = document.createElement('span');
    marker.className = 'fc-note-num';
    // What WORD prints for this note (docx-model.js `label`), which is not
    // always the panel's own count: a chapter lifted out of a volume starts at
    // 47, and a document may number its notes with signs. `mark` is the
    // literal one the file carries; `num` is the last resort.
    marker.textContent = note.mark
      ? note.mark
      : String((note.label !== undefined && note.label !== null && note.label !== '')
        ? note.label
        : (note.num !== undefined && note.num !== null ? note.num : note.id));
    // Clicking the number jumps back to the note call in the body (Word-like).
    marker.title = 'Go to the footnote indicator';
    noteDiv.appendChild(marker);
    const body = document.createElement('div');
    body.className = 'fc-note-body';
    for (const pid of note.paraIds) {
      body.appendChild(_renderPara(model, model.paras[pid], paraDecor, linkSpans, originSpans, view));
    }
    noteDiv.appendChild(body);
    sec.appendChild(noteDiv);
  }
  return sec;
}

/** Grid-column index of each cell in a row (accounting for gridSpan). */
function _gridPositions(row) {
  const positions = [];
  let g = 0;
  for (const cell of row) {
    positions.push(g);
    g += cell.gridSpan || 1;
  }
  return positions;
}

function _renderTable(model, table, paraDecor, linkSpans, originSpans, view) {
  const wrap = document.createElement('div');
  wrap.className = 'fc-table-wrap';
  const tbl = document.createElement('table');
  tbl.className = 'fc-table' + (table.hasBorders ? ' fc-table-borders' : ' fc-table-noborders');

  // Column widths from the table grid (relative).
  if (table.gridCols && table.gridCols.length) {
    const total = table.gridCols.reduce((a, b) => a + b, 0);
    if (total > 0) {
      const colgroup = document.createElement('colgroup');
      for (const w of table.gridCols) {
        const col = document.createElement('col');
        col.style.width = (w / total * 100).toFixed(2) + '%';
        colgroup.appendChild(col);
      }
      tbl.appendChild(colgroup);
    }
  }

  const rowPositions = table.rows.map(_gridPositions);

  for (let r = 0; r < table.rows.length; r++) {
    const tr = document.createElement('tr');
    const row = table.rows[r];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell.vMerge === 'cont') continue; // covered by the rowspan above

      const td = document.createElement('td');
      if (cell.gridSpan > 1) td.colSpan = cell.gridSpan;

      // Row span: count consecutive 'cont' cells below at the same grid column.
      if (cell.vMerge === 'restart') {
        const myPos = rowPositions[r][c];
        let span = 1;
        for (let rr = r + 1; rr < table.rows.length; rr++) {
          const idx = rowPositions[rr].indexOf(myPos);
          if (idx === -1 || table.rows[rr][idx].vMerge !== 'cont') break;
          span++;
        }
        if (span > 1) td.rowSpan = span;
      }

      if (cell.shade) td.style.backgroundColor = cell.shade;

      for (const pid of cell.paraIds) {
        td.appendChild(_renderPara(model, model.paras[pid], paraDecor, linkSpans, originSpans, view));
      }
      tr.appendChild(td);
    }
    tbl.appendChild(tr);
  }
  wrap.appendChild(tbl);
  return wrap;
}

// A side margin of a paragraph. A BODY paragraph loses up to the indent the body shares, times the
// slider's --fc-ind-k (0 = as in Word, 1 = that common indent gone), never going below 0; its
// difference from the others (a quotation, a heading set further in) stays. Anything else as in Word.
function _sideMargin(px, side, body) {
  if (!body || px <= 0) return px + 'px';   // nothing to cut (a hanging first line may start left of 0)
  return 'max(0px, calc(' + px + 'px - var(--fc-ind-base-' + side + ', 0px) * var(--fc-ind-k, 0)))';
}

function _applyParaFmt(el, fmt, body) {
  if (!fmt) return;
  if (fmt.jc === 'center') el.style.textAlign = 'center';
  else if (fmt.jc === 'right') el.style.textAlign = 'right';
  else if (fmt.jc === 'both') el.style.textAlign = 'justify';
  const il = fmt.indLeft ? Math.min(fmt.indLeft, 240) : 0;
  const ir = fmt.indRight ? Math.max(0, Math.min(fmt.indRight, 240)) : 0;
  const ti = fmt.indFirstLine ? Math.max(-120, Math.min(fmt.indFirstLine, 240)) : 0;
  if (ir || body) el.style.marginRight = _sideMargin(ir, 'r', body);
  if (ti < 0) {
    // HANGING INDENT ("A. Decisiones...", a numbered heading): the first line
    // starts LEFT of the others. Drawn as margin + negative text-indent, that
    // first line stuck out of the paragraph's box, so the hover outline (and
    // any background) covered only part of the text. The box now starts where
    // the first line does, and a matching left padding puts the other lines
    // back where they were: the text sits exactly as before, inside the box.
    // 4px is the .fc-para padding this replaces.
    el.style.marginLeft = _sideMargin(il + ti, 'l', body);
    el.style.paddingLeft = (4 - ti) + 'px';
    el.style.textIndent = ti + 'px';
  } else {
    if (il || body) el.style.marginLeft = _sideMargin(il, 'l', body);
    if (ti) el.style.textIndent = ti + 'px';
  }
  if (fmt.spaceBefore) el.style.marginTop = Math.min(fmt.spaceBefore, 60) + 'px';
  if (fmt.spaceAfter !== undefined && fmt.spaceAfter !== null) {
    el.style.marginBottom = Math.min(fmt.spaceAfter, 60) + 'px';
  }
}

// body: a paragraph of the text or of a text box (not of a table, note or header): its side margins
// follow the slider's common-indent cut (_sideMargin).
function _renderPara(model, para, paraDecor, linkSpans, originSpans, view, body) {
  const tracked = !!(view && view.tracked);
  const showXE = !!(view && view.showXE);
  const xeDrag = !!(view && view.xeDrag);
  const el = document.createElement('div');
  el.className = 'fc-para' + (para.isHeading ? ' fc-heading' : '');
  el.dataset.pid = String(para.id);
  // A floating paragraph (Word's frame) is shown where the file anchors it: said so, since Word draws it elsewhere.
  if (para.frame && (para.text || '').trim()) {
    el.classList.add('fc-floating');
    el.dataset.floating = para.frame.bottom ? 'Floating note: Word shows it at the foot of the page' : 'Floating text: Word shows it where its frame says';
  }
  _applyParaFmt(el, para.fmt, !!body);

  const decor = paraDecor ? paraDecor.get(para.id) : null;
  if (decor) {
    el.classList.add(decor.severity === 'error' ? 'fc-issue-error' : 'fc-issue-warn');
    // The paragraph is FILLED only when one of its issues cannot say where it
    // is; otherwise the bar at its edge says "look here" and the marks inside
    // say exactly where.
    if (decor.whole) el.classList.add('fc-issue-whole');
  }
  const spans = decor && decor.spans && decor.spans.length ? decor.spans : null;
  const lspans = linkSpans ? linkSpans.get(para.id) : null;
  const ospans = originSpans ? originSpans.get(para.id) : null;
  const linked = !!originSpans;

  const hasVisibleContent = para.listPrefix ||
    para.runs.some(r => (r.t && r.t.trim()) || r.fnRef || r.enRef || r.img || r.obj) ||
    // A paragraph whose text was ENTIRELY deleted is empty once the changes are
    // accepted -- which is why it renders as blank -- but it does have
    // something to show while the tracked changes are on screen.
    (tracked && para.runs.some(r => r.del && r.dt && r.dt.trim()));
  if (!hasVisibleContent) {
    el.classList.add('fc-para-empty');
    el.appendChild(document.createElement('br'));
    return el;
  }

  // Automatic list number/bullet (Word generates it; it is not in the runs).
  if (para.listPrefix) {
    const numEl = document.createElement('span');
    numEl.className = 'fc-listnum';
    numEl.textContent = para.listPrefix + '\u00a0';
    el.appendChild(numEl);
  }

  let offset = 0; // char offset within the run text
  for (const run of para.runs) {
    if (run.brk) {
      // Soft line break kept inside the paragraph. It contributes a single
      // space to the comparison text, so advance the offset to keep issue
      // span highlighting aligned with the text the checks measured.
      el.appendChild(document.createElement('br'));
      offset += run.t ? run.t.length : 0;
      continue;
    }
    if (run.img) {
      const dataUrl = model.media[run.img.path];
      if (dataUrl) {
        const img = document.createElement('img');
        img.className = 'fc-img';
        img.src = dataUrl;
        if (run.img.wPx) img.style.width = Math.min(run.img.wPx, 640) + 'px';
        el.appendChild(img);
      } else {
        const ph = document.createElement('span');
        ph.className = 'fc-img-placeholder';
        ph.textContent = '[imagen]';
        el.appendChild(ph);
      }
      continue;
    }
    if (run.obj) {
      // A CHART or a SMARTART (docx-model.js _graphicObject): its text is not read, so the box says so.
      const ob = document.createElement('span');
      ob.className = 'fc-obj-ph';
      if (run.obj.kind === 'equation') {
        // An EQUATION (docx-model.js, m:oMath): not read; a small inline box in its place.
        ob.className = 'fc-obj-ph fc-obj-eq';
        ob.textContent = 'Equation';
        ob.title = 'An equation of the document (Word\u2019s equation editor). Final Check cannot read it, so Analyze does not ' +
          'compare it and it is not corrected from here: check it in Word. Corrections to the rest of the paragraph are exported ' +
          'and leave the equation exactly as it is.';
        el.appendChild(ob);
        continue;
      }
      const what = run.obj.kind === 'smartart' ? 'SmartArt graphic' : 'Chart';
      ob.textContent = what + ' \u00b7 Its text is not shown or checked here: review it in Word';
      ob.title = 'A ' + what.toLowerCase() + ' of the document. Final Check cannot read its text (titles, labels, legends), so ' +
        'Analyze does not compare it and nothing in it is corrected or exported from here: check it in the file itself, in Word. ' +
        'The export leaves it exactly as it is.';
      if (run.obj.wPx) ob.style.minWidth = Math.min(Math.max(run.obj.wPx * 0.5, 180), 520) + 'px';
      el.appendChild(ob);
      continue;
    }
    if (run.cmRef !== null && run.cmRef !== undefined) {
      // Word comment anchor. When the comment HIGHLIGHTS a range of text (the
      // common case) the highlight itself is the indicator, so no icon is drawn
      // here (Word-like). Only a POINT comment (reference with no range) keeps a
      // small bubble so it stays findable.
      const hasRange = model.commentRangeIds && model.commentRangeIds.has(run.cmRef);
      if (!hasRange) {
        const cm = model.commentById ? model.commentById.get(run.cmRef) : null;
        const bubble = document.createElement('sup');
        bubble.className = 'fc-cmref';
        bubble.setAttribute('data-cmid', String(run.cmRef));
        bubble.textContent = '\ud83d\udcac';
        bubble.title = cm
          ? (cm.author ? cm.author : 'Comment') + (cm.date ? ' (' + cm.date.slice(0, 10) + ')' : '') + ': ' + cm.text
          : 'Comment';
        el.appendChild(bubble);
      }
      continue;
    }
    if (run.xe) {
      // INDEX ENTRY. Hidden in Word and weightless here: it is drawn only when
      // the reviewer asks for it, and it is the ONLY thing on screen that
      // represents the field -- so the label carries the whole code in its
      // tooltip and can be picked up and dropped somewhere else in the same
      // paragraph (the panel wires that; the renderer only marks it as
      // draggable and says which entry it is).
      if (showXE) {
        const tag = document.createElement('span');
        tag.className = 'fc-xe';
        tag.dataset.xe = String(run.xeIdx);
        // Only the TARGET is written on export, so only its flags can be moved.
        tag.draggable = xeDrag;
        if (!xeDrag) tag.classList.add('fc-xe-fixed');
        tag.textContent = '\u2691';
        tag.title = 'Index entry: ' + run.xe +
          (xeDrag ? '\nDrag it to move it within this paragraph.' : '');
        el.appendChild(tag);
      }
      continue;
    }
    if (run.fnRef !== null || run.enRef !== null) {
      const sup = document.createElement('sup');
      sup.className = 'fc-fnref';
      // Draggable so a call that did not travel with its clause can be put
      // back where it belongs. Only the target pane listens for the drop; in
      // the source a drag simply goes nowhere.
      sup.draggable = true;
      let num = null, note = null;
      if (run.fnRef !== null) {
        sup.dataset.fnid = String(run.fnRef);
        if (model.fnNumById) num = model.fnNumById.get(run.fnRef);
        note = model.fnById ? model.fnById.get(run.fnRef) : null;
      } else if (run.enRef !== null) {
        sup.dataset.enid = String(run.enRef);
        if (model.enNumById) num = model.enNumById.get(run.enRef);
        note = model.enById ? model.enById.get(run.enRef) : null;
      }
      // WHAT WORD PRINTS. `note.label` carries the document's own numbering
      // (first number, format, signs); `num` is only the panel's count of the
      // calls, and showing it was telling the reviewer "1" where the file, the
      // revision and the index all say "47". A custom-marked call
      // (w:customMarkFollows) has no automatic number at all: the literal mark
      // absorbed by the parser IS the call.
      const printed = (note && note.label !== undefined && note.label !== null && note.label !== '')
        ? String(note.label)
        : (num !== null && num !== undefined ? String(num) : '*');
      sup.textContent = (run.customMark !== undefined && run.customMark !== null)
        ? run.customMark
        : printed;
      // Interactive note call: hover shows the note text (Word-like screen tip),
      // click jumps to the note (wired in the panel).
      if (note && note.text) {
        sup.classList.add('fc-fnref-int');
        sup.title = note.text;
      }
      // A call an issue names is marked ON the call (see _buildDecor).
      const callKey = (run.fnRef !== null ? 'fn:' + String(run.fnRef) : 'en:' + String(run.enRef));
      const callIssue = decor && decor.calls ? decor.calls.get(callKey) : undefined;
      if (callIssue !== undefined) {
        sup.classList.add('fc-mark', 'fc-mark-call');
        sup.dataset.issue = String(callIssue);
      }
      el.appendChild(sup);
      continue;
    }
    // TRACKED DELETION. It carries no `t`, so it never moves `offset`: every
    // character span computed against the model text (issues, transform links,
    // eLUNa colours) keeps pointing exactly where it did. With the toggle off
    // this run does not exist as far as the preview is concerned.
    if (run.del) {
      if (tracked && run.dt) {
        const dl = document.createElement('span');
        dl.className = 'fc-trk-del' + (run.moved ? ' fc-trk-moved' : '');
        dl.textContent = run.dt;
        dl.title = (run.moved ? 'Moved from here' : 'Deleted') +
          (run.author ? ' by ' + run.author : '') +
          (run.date ? ' (' + String(run.date).slice(0, 10) + ')' : '');
        el.appendChild(dl);
      }
      continue;
    }

    if (!run.t) continue;

    const runStart = offset;
    const runEnd = offset + run.t.length;
    offset = runEnd;

    const pieces = _splitBySpans(run.t, runStart, spans, lspans, ospans, linked);

    // One styled span per run; semantic wrappers inside for b/i/u/sup/sub.
    const outer = document.createElement('span');
    if (run.sz) outer.style.fontSize = (run.sz * 4 / 3).toFixed(1) + 'px';
    // A symbol known only by its code in a symbol font (docx-model.js, sym-chars.js): drawn in that font.
    if (run.symFont) outer.style.fontFamily = '"' + String(run.symFont).replace(/["\\]/g, '') + '", sans-serif';
    if (run.color) outer.style.color = run.color;
    // HIDDEN TEXT (w:vanish): Word neither shows nor prints it; drawn faded with a dotted underline, as Word does
    // when hidden text is shown (hidden-text.js).
    if (run.hidden) {
      outer.classList.add('fc-hidden-text');
      outer.title = 'Hidden text: Word neither shows nor prints it, and eLUNa does not offer it for translation. Analyze leaves it out. It is kept in the exported file as it is (or as you correct it).';
    }
    if (run.highlight && HIGHLIGHT_COLORS[run.highlight]) {
      outer.style.backgroundColor = HIGHLIGHT_COLORS[run.highlight];
    }
    if (run.caps) outer.style.textTransform = 'uppercase';
    else if (run.smallCaps) outer.style.fontVariant = 'small-caps';
    if (run.strike) outer.style.textDecoration = 'line-through';
    if (run.link) { outer.classList.add('fc-link'); outer.title = run.link; outer.dataset.href = run.link; }
    // TRACKED INSERTION. The text is already part of the document (the change
    // is accepted), so this only MARKS it -- nothing about the run changes.
    if (tracked && run.ins) {
      outer.classList.add('fc-trk-ins');
      if (run.moved) outer.classList.add('fc-trk-moved');
      outer.title = (run.moved ? 'Moved here' : 'Inserted') +
        (run.author ? ' by ' + run.author : '') +
        (run.date ? ' (' + String(run.date).slice(0, 10) + ')' : '');
    }
    // Word comment range: highlight the covered text (Word-like) and carry the
    // comment(s) in the tooltip; data-cmids lets the panel blink it on click.
    if (run.cmRanges && run.cmRanges.length) {
      outer.classList.add('fc-comment-hl');
      outer.dataset.cmids = run.cmRanges.join(' ');
      if (!run.highlight) outer.style.backgroundColor = '#fff2a8';
      const tips = run.cmRanges.map((id) => {
        const cm = model.commentById ? model.commentById.get(id) : null;
        return cm
          ? (cm.author ? cm.author : 'Comment') + (cm.date ? ' (' + cm.date.slice(0, 10) + ')' : '') + ': ' + cm.text
          : 'Comment';
      });
      outer.title = tips.join('\n');
    }

    let container = outer;
    const wrappers = [];
    if (run.b) wrappers.push(document.createElement('b'));
    if (run.i) wrappers.push(document.createElement('i'));
    if (run.u) wrappers.push(document.createElement('u'));
    if (run.sup) wrappers.push(document.createElement('sup'));
    if (run.sub) wrappers.push(document.createElement('sub'));
    for (const w of wrappers) { container.appendChild(w); container = w; }

    for (const piece of pieces) {
      let node = document.createTextNode(piece.text);
      if (piece.marked) {
        const mark = document.createElement('mark');
        mark.className = piece.soft ? 'fc-mark fc-mark-soft' : 'fc-mark';
        // Which issue this stretch belongs to, so selecting its card can put a
        // steady glow on exactly this text.
        if (piece.iid !== null && piece.iid !== undefined) mark.dataset.issue = String(piece.iid);
        mark.appendChild(node);
        node = mark;
      }
      if (piece.tfid !== null && piece.tfid !== undefined) {
        // Transform URL span: a locatable wrapper the panel can scroll to and
        // "glow" on click (no visual change until then).
        const ls = document.createElement('span');
        ls.className = 'fc-tf-link';
        ls.dataset.tfid = String(piece.tfid);
        ls.appendChild(node);
        node = ls;
      }
      if (piece.origin) {
        // eLUNa match origin of the SEGMENT this stretch belongs to. Painted on
        // sub-ranges because one paragraph is normally several segments, each
        // pretranslated from a different source.
        const os = document.createElement('span');
        // The stripes of a translation that differs from eLUNa only when the reviewer asks for them
        // (gear > View, off by default, 2026-11-16); otherwise the stretch is an ordinary one.
        const drift = (view && view.showDrift && piece.drift) ? piece.drift : null;
        os.className = 'fc-mo fc-mo-' + piece.origin +
          (drift ? ' fc-mo-drift fc-mo-drift-' + drift : '');
        if (piece.segNum) os.dataset.seg = String(piece.segNum);
        if (piece.segId) os.dataset.segid = String(piece.segId);
        // The selection key is always present, so every stretch belonging to a
        // segment can be selected even when eLUNa gave it no id or number.
        if (piece.segKey) os.dataset.segkey = String(piece.segKey);
        // A stretch whose translation differs from eLUNa has no browser tooltip: hovering it opens the
        // panel's own pop-up with the differences (final-check.js _onDriftHover).
        if (!drift) {
          os.title = piece.origin === 'unpaired'
            ? _ORIGIN_LABEL.unpaired
            : ('eLUNa segment ' + (piece.segNum || '') + ' \u00b7 ' + (_ORIGIN_LABEL[piece.origin] || piece.origin) +
               '\nRight-click to open it in eLUNa');
        }
        os.appendChild(node);
        node = os;
      }
      container.appendChild(node);
    }
    el.appendChild(outer);
  }
  return el;
}

/** 'unpaired' only when eLUNa is linked AND the stretch actually has text.
 *  The whitespace BETWEEN two segments belongs to no segment by definition, so
 *  striping it made every inter-sentence gap look like an unmatched segment. */
function _unpairedFor(text, linked) {
  if (!linked) return null;
  return /\S/.test(text || '') ? 'unpaired' : null;
}

/** Split a run's text into pieces carrying issue-mark and/or transform-link
 *  membership. `spans` = issue spans (rendered as <mark>); `lspans` = transform
 *  URL spans {start,end,tfid} (wrapped so the panel can glow them). Both use the
 *  same paragraph offset space as the checks and the transform detector. */
function _splitBySpans(text, runStart, spans, lspans, ospans, linked) {
  const hasIssue = spans && spans.length;
  const hasLink = lspans && lspans.length;
  const hasOrigin = ospans && ospans.length;
  if (!hasIssue && !hasLink && !hasOrigin) {
    return [{ text, marked: false, iid: null, tfid: null, origin: _unpairedFor(text, linked), segNum: null, segId: null }];
  }

  const runEnd = runStart + text.length;
  // Cut positions (relative to the run) at every span boundary.
  const bounds = new Set([0, text.length]);
  const add = (list) => {
    if (!list) return;
    for (const s of list) {
      const a = Math.max(s.start, runStart) - runStart;
      const b = Math.min(s.end, runEnd) - runStart;
      if (a < b) { bounds.add(a); bounds.add(b); }
    }
  };
  add(spans); add(lspans); add(ospans);
  const cuts = [...bounds].sort((x, y) => x - y);

  const inSpans = (list, absPos) => list && list.some(s => absPos >= s.start && absPos < s.end);
  // The issue a marked stretch came from. A paragraph normally carries several,
  // and all of them are painted the same soft red: without this the panel could
  // only highlight the whole paragraph, leaving the reader to guess which of
  // the red stretches belongs to the card they just clicked.
  // Soft only when EVERY issue span over this point is soft: a defect inside
  // the tinted sentence of another issue still shows in full.
  const softAt = (list, absPos) => {
    if (!list) return false;
    let any = false;
    for (const s of list) {
      if (absPos >= s.start && absPos < s.end) { if (!s.soft) return false; any = true; }
    }
    return any;
  };
  const iidAt = (list, absPos) => {
    if (!list) return null;
    for (const s of list) {
      if (absPos >= s.start && absPos < s.end && s.iid !== undefined && s.iid !== null) return s.iid;
    }
    return null;
  };
  const linkAt = (list, absPos) => {
    if (!list) return null;
    for (const s of list) if (absPos >= s.start && absPos < s.end) return s.tfid;
    return null;
  };

  const originAt = (list, absPos) => {
    if (!list) return null;
    for (const s of list) if (absPos >= s.start && absPos < s.end) return s;
    return null;
  };

  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    if (a >= b) continue;
    const mid = runStart + (a + b) / 2;
    const os = originAt(ospans, mid);
    out.push({
      text: text.slice(a, b),
      marked: inSpans(spans, mid),
      soft: softAt(spans, mid),
      iid: iidAt(spans, mid),
      tfid: linkAt(lspans, mid),
      origin: os ? os.origin : _unpairedFor(text.slice(a, b), linked),
      segNum: os ? os.segNum : null,
      segId: os ? os.segId : null,
      segKey: os ? (os.segKey || os.segId || os.segNum || null) : null,
      drift: os ? (os.drift || null) : null,
      group: os ? (os.group || null) : null
    });
  }
  return out.length ? out : [{ text, marked: false, iid: null, tfid: null, origin: _unpairedFor(text, linked) }];
}
