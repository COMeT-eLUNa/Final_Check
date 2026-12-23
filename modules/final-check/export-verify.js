/**
 * export-verify.js - Checks the DOCX an export has just produced, BEFORE it is
 * saved, for the one thing a reviewer cannot see by looking at the text: that
 * every note call still points at its note, and every note is still there.
 *
 * WHY. The export rewrites paragraphs that carry note calls (corrections,
 * punctuation moved across a call, calls dragged to another place). A call is
 * only a pointer to a note by its id; a mistake there does not show on the
 * page until somebody accepts or rejects the changes in Word -- and then it is
 * a note gone missing, a call pointing at nothing, or the same note called
 * twice. This looks for exactly that, in the file itself.
 *
 * HOW. The exported file is read back and compared with the file that was
 * loaded, in the two states a reviser can bring it to:
 *   - with every change ACCEPTED (deletions dropped, insertions kept), and
 *   - with every change REJECTED (insertions dropped, deletions kept).
 * A correction may MOVE a call, but it never adds or removes one, so in each
 * state every note must be called exactly as many times as in the original.
 * On top of that, every called note must exist and keep its own number mark
 * and its text. Anything the ORIGINAL already had wrong is not blamed on the
 * export: only differences are reported.
 *
 * IMAGES TOO (imageCensus). The export only rewrites text parts and never
 * removes a picture, but an auditor once found a revised file "without
 * images". So the pictures are counted as well: per part of the file (body,
 * notes, headers, footers), the graphic objects (w:drawing, w:pict, w:object)
 * and the image files they point at. The census of the ORIGINAL is taken when
 * the file is loaded (docx-model.js, model._imageCensus), from the untouched
 * package; the exported file must have as many objects in every part, and
 * every image file it points at must be in it.
 *
 * EVERY PARAGRAPH TOO (rejectedEqualsOriginal). With every change of THIS
 * export rejected, each paragraph must be exactly the one the file had: same
 * characters, same formatting on each, same links, comments, bookmarks, fields
 * and pictures in the same places. That is what catches a change written that
 * the panel never showed (audit V-01).
 *
 * WHAT IT CANNOT DO. It reads the file; it does not run Word. It proves the
 * file is consistent in both states, not how Word will behave inside.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

// The address of a library: the extension's own (COMeT), or beside this file (the stand-alone app).
const _libUrl = (path) => (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
  ? chrome.runtime.getURL(path) : new URL('../../' + path, import.meta.url).href;

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const PARTS = {
  body: 'word/document.xml',
  footnote: 'word/footnotes.xml',
  endnote: 'word/endnotes.xml'
};

// The wrappers each state drops, with everything inside them.
const DROP = {
  accepted: ['del', 'moveFrom'],
  rejected: ['ins', 'moveTo']
};

/**
 * Walk `root` in document order, skipping the subtrees a state drops, and call
 * `visit(el)` on every element kept.
 */
function _walk(root, state, visit) {
  const drop = DROP[state];
  const stack = [root];
  while (stack.length) {
    const el = stack.pop();
    if (el.nodeType !== 1) continue;
    if (el !== root && el.namespaceURI === W_NS && drop.indexOf(el.localName) !== -1) continue;
    visit(el);
    for (let c = el.lastChild; c; c = c.previousSibling) if (c.nodeType === 1) stack.push(c);
  }
}

/**
 * What one file looks like in one state:
 *   calls: { fn: Map id -> count, en: Map id -> count }
 *   notes: { fn: Map id -> { marks, text }, en: ... }   (normal notes only)
 */
function _survey(doms, state, clones) {
  const calls = { fn: new Map(), en: new Map() };
  const notes = { fn: new Map(), en: new Map() };
  // A note copied for a moved call is counted as the note it copies.
  const bump = (m, id, kind) => {
    const alias = clones && clones[kind] ? clones[kind].get(String(id)) : null;
    const k = alias !== null && alias !== undefined ? alias : id;
    m.set(k, (m.get(k) || 0) + 1);
  };

  // Calls: in the body, and (endnote calls only) inside footnotes too.
  const countCalls = (dom) => {
    if (!dom) return;
    _walk(dom.documentElement, state, (el) => {
      if (el.namespaceURI !== W_NS) return;
      if (el.localName === 'footnoteReference') bump(calls.fn, el.getAttributeNS(W_NS, 'id'), 'fn');
      else if (el.localName === 'endnoteReference') bump(calls.en, el.getAttributeNS(W_NS, 'id'), 'en');
    });
  };
  countCalls(doms.body);
  countCalls(doms.footnote);

  const readNotes = (dom, tag, mark, out) => {
    if (!dom) return;
    for (const note of dom.getElementsByTagNameNS(W_NS, tag)) {
      const type = note.getAttributeNS(W_NS, 'type') || '';
      if (type && type !== 'normal') continue;           // separators
      let marks = 0, text = '';
      _walk(note, state, (el) => {
        if (el.namespaceURI !== W_NS) return;
        if (el.localName === mark) marks++;
        else if (el.localName === 't') text += el.textContent || '';
      });
      out.set(note.getAttributeNS(W_NS, 'id'), { marks, text: text.trim() });
    }
  };
  readNotes(doms.footnote, 'footnote', 'footnoteRef', notes.fn);
  readNotes(doms.endnote, 'endnote', 'endnoteRef', notes.en);
  return { calls, notes };
}

// ---- Images ---------------------------------------------------------------

/** A readable name for a part of the package ("header 2"). */
function _partLabel(path) {
  const name = String(path).replace(/^word\//, '').replace(/\.xml$/, '');
  if (name === 'document') return 'the body';
  if (name === 'footnotes') return 'the footnotes';
  if (name === 'endnotes') return 'the endnotes';
  const m = /^(header|footer)(\d*)$/.exec(name);
  if (m) return m[1] + (m[2] ? ' ' + m[2] : '');
  return name;
}

/** Relationship id -> { target, external } of one part, from its .rels file. */
async function _relsOf(zip, partPath) {
  const out = new Map();
  const relsPath = partPath.replace(/^(.*\/)?([^/]+)$/, (all, dir, file) => (dir || '') + '_rels/' + file + '.rels');
  const f = zip.file(relsPath);
  if (!f) return out;
  const xml = await f.async('string');
  const re = /<Relationship\b([^>]*)\/?>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attr = (name) => { const a = new RegExp('\\b' + name + '="([^"]*)"').exec(m[1]); return a ? a[1] : ''; };
    const id = attr('Id');
    if (!id) continue;
    const external = /^External$/i.test(attr('TargetMode'));
    let target = attr('Target');
    if (!external) {
      // Relative to the part's folder (word/), or absolute from the package root.
      const parts = (target.charAt(0) === '/' ? target.slice(1) : 'word/' + target).split('/');
      const norm = [];
      for (const p of parts) { if (p === '..') norm.pop(); else if (p && p !== '.') norm.push(p); }
      target = norm.join('/');
    }
    out.set(id, { target, external });
  }
  return out;
}

/**
 * The pictures of a DOCX package, per XML part of word/: { parts: { path: { objects, files } },
 * media: number of files under word/media }. `objects` counts the graphic objects (w:drawing,
 * w:pict, w:object); `files` lists the package files their images point at (linked images,
 * outside the package, are not listed). Read as text: a picture is the same element whatever
 * the paragraph around it says.
 */
export async function imageCensus(zip) {
  const parts = {};
  const names = Object.keys(zip.files || {});
  for (const path of names) {
    if (!/^word\/[^/]+\.xml$/.test(path) || zip.files[path].dir) continue;
    let xml = '';
    try { xml = await zip.file(path).async('string'); } catch (_) { continue; }
    const objects = (xml.match(/<w:(?:drawing|pict|object)\b/g) || []).length;
    if (!objects) continue;
    const ids = new Set();
    const re = /<(?:a:blip|v:imagedata|o:OLEObject)\b[^>]*?\br:(?:embed|link|id)="([^"]+)"/g;
    let m;
    while ((m = re.exec(xml))) ids.add(m[1]);
    const rels = await _relsOf(zip, path);
    const files = [];
    for (const id of ids) {
      const r = rels.get(id);
      if (r && !r.external && r.target) files.push(r.target);
    }
    parts[path] = { objects, files: [...new Set(files)] };
  }
  const media = names.filter(p => /^word\/media\//.test(p) && !zip.files[p].dir).length;
  return { parts, media };
}

/** What the exported package lost of the original's pictures, as messages (none = all there). */
async function _imageProblems(zip, before) {
  if (!before || !before.parts) return { problems: [], images: null };
  const after = await imageCensus(zip);
  const problems = [];
  let total = 0;
  for (const path of Object.keys(before.parts)) {
    const b = before.parts[path];
    const a = after.parts[path] || { objects: 0, files: [] };
    total += b.objects;
    if (a.objects < b.objects) {
      const lost = b.objects - a.objects;
      problems.push(_partLabel(path).replace(/^./, c => c.toUpperCase()) + ': ' + lost + ' image(s) missing (the original has ' +
        b.objects + ', the exported file ' + a.objects + ').');
    }
  }
  for (const path of Object.keys(after.parts)) {
    for (const file of after.parts[path].files) {
      if (!zip.file(file)) problems.push(_partLabel(path).replace(/^./, c => c.toUpperCase()) + ': an image points at ' + file + ', which is not in the exported file.');
    }
  }
  if (after.media < before.media) {
    problems.push('Image files: the original has ' + before.media + ', the exported file ' + after.media + '.');
  }
  return { problems, images: total };
}

// ---- Every paragraph: rejecting the export's changes gives the original back

// WHY. The checks above look at notes and pictures only, so the export could
// drop a line of text, take the wrong full stop or move a comment off its
// words and still say "Verified" (audit V-01). This one asks the question that
// covers all of them: with every change THIS export wrote rejected, is each
// paragraph exactly what the loaded file had -- the same characters, each with
// the same run properties and inside the same link, content control or
// somebody else's revision, with the same bookmarks, comment marks, fields,
// tabs, breaks and pictures in the same places? It does not matter how the
// runs were split: the comparison is character by character.
//
// THE EXPORT'S OWN CHANGES are told apart by their w:id, never by author: the
// file may already carry changes of the same "Translator". Every writer of the
// export draws its ids from one counter that starts above every id the file
// had, so the range [from, to) is exactly this export's.
//
// TWO THINGS DIFFER ON PURPOSE and are left out: the notes copied for moved
// calls (whole notes appended to their part, see note-moves.js) and the index
// entries (XE fields), which move as plain relocations with no revision --
// each paragraph must still hold the same entries, the same number of times.

const _SER = () => new XMLSerializer();
const _canon = (ser, el) => ser.serializeToString(el)
  .replace(/\s+xmlns(:[\w]+)?="[^"]*"/g, '').replace(/\s+w:rsid\w*="[^"]*"/g, '');
// An element that holds paragraphs of its own (a text box, a picture with
// text): those paragraphs are compared on their own, one by one, so here they
// count only as being there.
const _canonOwn = (ser, el) => {
  if (!el.getElementsByTagNameNS || !el.getElementsByTagNameNS(W_NS, 'p').length) return _canon(ser, el);
  const c = el.cloneNode(true);
  for (const p of Array.from(c.getElementsByTagNameNS(W_NS, 'p'))) {
    while (p.firstChild) p.removeChild(p.firstChild);
  }
  return _canon(ser, c);
};
const _kid = (el, name) => {
  for (const c of el.childNodes) if (c.nodeType === 1 && c.localName === name && c.namespaceURI === W_NS) return c;
  return null;
};
const _shallow = (el) => {
  let s = el.nodeName;
  const attrs = Array.from(el.attributes).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const a of attrs) { if (/^xmlns|rsid/.test(a.name)) continue; s += ' ' + a.name + '=' + a.value; }
  return s;
};
const _CONTAINERS = { hyperlink: 1, smartTag: 1, sdt: 1, sdtContent: 1, fldSimple: 1, ins: 1, del: 1,
  moveTo: 1, moveFrom: 1, customXml: 1, dir: 1, bdo: 1 };

/** The runs of the XE fields of a paragraph (they move without a revision). */
function _xeRuns(pEl) {
  const runs = new Set();
  const codes = [];
  let open = null;
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType !== 1) continue;
      if (c.namespaceURI === W_NS && c.localName === 'r') {
        let closes = false;
        for (const rc of c.childNodes) {
          if (rc.nodeType !== 1 || rc.namespaceURI !== W_NS) continue;
          if (rc.localName === 'fldChar') {
            const t = rc.getAttributeNS(W_NS, 'fldCharType');
            if (t === 'begin') open = { code: '', runs: [] };
            else if (t === 'end' && open) closes = true;
          } else if (rc.localName === 'instrText' && open) open.code += rc.textContent || '';
        }
        if (open) {
          open.runs.push(c);
          if (closes) {
            const code = open.code.trim();
            if (/^XE\b/i.test(code)) { for (const r of open.runs) runs.add(r); codes.push(code); }
            open = null;
          }
        }
        continue;
      }
      walk(c);
    }
  };
  walk(pEl);
  return { runs, codes: codes.sort() };
}

/**
 * A paragraph as a flat list: one entry per stretch of characters that share
 * the same run properties and the same wrappers, one per anything else.
 * `mine(el)` says whether a revision element is the export's own; with
 * `mine` null the paragraph is read as it is (the original).
 */
function _pStream(ser, pEl, mine) {
  const out = [];
  const xe = _xeRuns(pEl).runs;
  const rprSig = (runEl) => {
    let rPr = _kid(runEl, 'rPr');
    if (!rPr) return '';
    const chg = _kid(rPr, 'rPrChange');
    if (chg && mine && mine(chg)) {
      const old = _kid(chg, 'rPr');
      rPr = old || null;
      if (!rPr) return '';
    }
    let s = '';
    for (const c of rPr.childNodes) if (c.nodeType === 1) s += _canon(ser, c);
    return s;
  };
  let txt = '', txtKey = null;
  const flushTxt = () => { if (txt) out.push('c|' + txtKey + '|' + txt); txt = ''; txtKey = null; };
  // An empty <w:t/> holds nothing and must not cut a stretch in two.
  const pushChar = (s, key) => { if (!s) return; if (key !== txtKey) flushTxt(); txtKey = key; txt += s; };
  const pushOther = (s) => { flushTxt(); out.push(s); };
  const walk = (node, ctx, inDel) => {
    for (const c of node.childNodes) {
      if (c.nodeType !== 1) continue;
      const ln = c.localName, isW = c.namespaceURI === W_NS;
      if (isW && (ln === 'ins' || ln === 'del' || ln === 'moveTo' || ln === 'moveFrom') && mine && mine(c)) {
        // Rejected: an insertion of the export goes, a deletion of it comes back.
        if (ln === 'del' || ln === 'moveFrom') walk(c, ctx, true);
        continue;
      }
      if (isW && ln === 'r') {
        if (xe.has(c)) continue;
        const sig = rprSig(c);
        for (const rc of c.childNodes) {
          if (rc.nodeType !== 1 || (rc.namespaceURI === W_NS && rc.localName === 'rPr')) continue;
          if (rc.namespaceURI === W_NS && (rc.localName === 't' || (inDel && rc.localName === 'delText'))) {
            pushChar(rc.textContent || '', sig + '|' + ctx);
          } else {
            pushOther('a|' + _canonOwn(ser, rc) + '|' + sig + '|' + ctx);
          }
        }
        continue;
      }
      if (isW && ln === 'pPr' && node === pEl) { pushOther('pPr|' + _canon(ser, c)); continue; }
      if (isW && _CONTAINERS[ln]) { walk(c, ctx + '>' + _shallow(c), inDel); continue; }
      pushOther('m|' + _canonOwn(ser, c) + '|' + ctx);
    }
  };
  walk(pEl, '', false);
  flushTxt();
  return out;
}

/** The text of a paragraph as the reader sees it, for a message. */
function _pLabel(pEl) {
  let t = '';
  for (const el of pEl.getElementsByTagNameNS(W_NS, 't')) {
    let own = true;
    for (let n = el.parentNode; n && n !== pEl; n = n.parentNode) if (n.localName === 'p') { own = false; break; }
    if (own) t += el.textContent || '';
  }
  t = t.replace(/\s+/g, ' ').trim();
  return t ? '"' + (t.length > 60 ? t.slice(0, 60) + '\u2026' : t) + '"' : '(an empty paragraph)';
}

/** The paragraphs of a part, without those inside the notes copied for moved calls. */
function _partParas(dom, area, cloneIds) {
  const all = Array.from(dom.getElementsByTagNameNS(W_NS, 'p'));
  if (!cloneIds || !cloneIds.size || area === 'body') return all;
  const tag = area === 'endnote' ? 'endnote' : 'footnote';
  return all.filter(p => {
    for (let n = p.parentNode; n; n = n.parentNode) {
      if (n.nodeType === 1 && n.localName === tag && n.namespaceURI === W_NS) {
        return !cloneIds.has(String(n.getAttributeNS(W_NS, 'id')));
      }
    }
    return true;
  });
}

/** Everything of a part outside its paragraphs, as a string (tables, sections, notes...). */
function _skeleton(ser, dom, area, cloneIds) {
  const c = dom.cloneNode(true);
  if (cloneIds && cloneIds.size && area !== 'body') {
    const tag = area === 'endnote' ? 'endnote' : 'footnote';
    for (const n of Array.from(c.getElementsByTagNameNS(W_NS, tag))) {
      if (cloneIds.has(String(n.getAttributeNS(W_NS, 'id')))) n.parentNode.removeChild(n);
    }
  }
  for (const p of Array.from(c.getElementsByTagNameNS(W_NS, 'p'))) {
    while (p.firstChild) p.removeChild(p.firstChild);
  }
  return _canon(ser, c.documentElement);
}

const _AREA_NAME = { body: 'the body', footnote: 'the footnotes', endnote: 'the endnotes' };
/** The name of a part in a message: "the body", or "header 2" for 'hf:word/header2.xml'. */
function _areaName(area) {
  if (_AREA_NAME[area]) return _AREA_NAME[area];
  return String(area).indexOf('hf:') === 0 ? _partLabel(String(area).slice(3)) : String(area);
}

/**
 * Paragraph by paragraph: the exported part, with this export's changes
 * rejected, against the part as it was loaded. Returns problem messages.
 */
export function rejectedEqualsOriginal(origDoms, outDoms, opts) {
  const o = opts || {};
  const ser = _SER();
  const range = o.revRange || null;
  const mine = (el) => {
    if (!range) return false;
    const v = parseInt(el.getAttributeNS(W_NS, 'id'), 10);
    return !isNaN(v) && v >= range.from && v < range.to;
  };
  const clones = o.clones || null;
  const problems = [];
  const max = o.maxProblems || 12;
  let more = 0;
  // The headers and footers too ('hf:' + path, docx-model.js), since the export writes them (2026-11-16).
  const areas = ['body', 'footnote', 'endnote'].concat(Object.keys(origDoms).filter(k => k.indexOf('hf:') === 0));
  for (const area of areas) {
    const d0 = origDoms[area], d1 = outDoms[area];
    if (!d0 || !d1) continue;
    const cloneIds = new Set();
    const map = clones ? (area === 'footnote' ? clones.fn : (area === 'endnote' ? clones.en : null)) : null;
    if (map) for (const k of map.keys()) cloneIds.add(String(k));
    const p0 = _partParas(d0, area, null), p1 = _partParas(d1, area, cloneIds);
    if (p0.length !== p1.length) {
      problems.push('In ' + _areaName(area) + ' the exported file has ' + p1.length + ' paragraphs where the original has ' +
        p0.length + '.');
      continue;
    }
    for (let i = 0; i < p0.length; i++) {
      // The quick answer for the paragraphs nobody touched.
      if (_canon(ser, p0[i]) === _canon(ser, p1[i])) continue;
      const a = _pStream(ser, p0[i], null), b = _pStream(ser, p1[i], mine);
      let same = a.length === b.length;
      for (let k = 0; same && k < a.length; k++) if (a[k] !== b[k]) same = false;
      if (same) {
        const xa = _xeRuns(p0[i]).codes.join('\u0001'), xb = _xeRuns(p1[i]).codes.join('\u0001');
        if (xa === xb) continue;
      }
      if (problems.length >= max) { more++; continue; }
      problems.push('Paragraph ' + _pLabel(p0[i]) + ' (' + _areaName(area) + '): rejecting the changes does not give ' +
        'back the original -- something was changed that the panel does not show as a change.');
    }
    if (_skeleton(ser, d0, area, null) !== _skeleton(ser, d1, area, cloneIds)) {
      problems.push('In ' + _areaName(area) + ' the structure around the paragraphs (tables, sections, notes) is not the original one.');
    }
  }
  if (more) problems.push('... and ' + more + ' more paragraph(s) like these.');
  return problems;
}

// The same library the model was read with (docx-model.js loads it this way).
async function _jszip() {
  if (typeof JSZip !== 'undefined') return JSZip;
  const mod = await import(_libUrl('libs/jszip.min.js'));
  const lib = mod.default || (typeof window !== 'undefined' ? window.JSZip : null);
  if (!lib) throw new Error('The ZIP library is not available.');
  return lib;
}

async function _readDoms(zip, extra) {
  const out = {};
  const parts = Object.assign({}, PARTS, extra || {});
  for (const area of Object.keys(parts)) {
    const f = zip.file(parts[area]);
    if (!f) { out[area] = null; continue; }
    const dom = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    if (dom.getElementsByTagName('parsererror').length) {
      throw new Error(parts[area] + ' is not well-formed XML.');
    }
    out[area] = dom;
  }
  return out;
}

/**
 * @param {Blob|ArrayBuffer|Uint8Array} data  the exported DOCX
 * @param {Object} source  the target model as LOADED (its _parts are the
 *                         original part documents, never written by the export)
 * @returns {Promise<{ok:boolean, problems:string[], summary:Object}>}
 */
export async function verifyExportedDocx(data, source, opts) {
  const clones = opts && opts.clones ? opts.clones : null;
  const JSZipLib = await _jszip();
  const zip = await JSZipLib.loadAsync(data);
  // The headers and footers the model keeps (docx-model.js, 'hf:' + path): read back and compared too.
  const hfParts = {};
  for (const k of Object.keys((source && source._partPath) || {})) {
    if (k.indexOf('hf:') === 0) hfParts[k] = source._partPath[k];
  }
  const outDoms = await _readDoms(zip, hfParts);
  const origDoms = {
    body: source._parts ? source._parts.body : null,
    footnote: source._parts ? source._parts.footnote : null,
    endnote: source._parts ? source._parts.endnote : null
  };
  for (const k of Object.keys(hfParts)) origDoms[k] = source._parts ? source._parts[k] || null : null;

  // What Word prints for a note, so the message names the number the reviewer
  // sees ("note 27"), not an internal id.
  const label = (kind, id) => {
    const byId = kind === 'fn' ? source.fnById : source.enById;
    const n = byId ? byId.get(String(id)) : null;
    const lab = (n && n.label !== undefined && n.label !== null && n.label !== '') ? n.label
      : (n && n.num !== undefined && n.num !== null ? n.num : null);
    return (kind === 'fn' ? 'Footnote ' : 'Endnote ') + (lab !== null ? lab : '(internal id ' + id + ')');
  };

  const problems = [];
  const seen = new Set();
  const report = (msg) => { if (!seen.has(msg)) { seen.add(msg); problems.push(msg); } };
  let summary = null;

  for (const state of ['accepted', 'rejected']) {
    const o = _survey(origDoms, state, null);
    const x = _survey(outDoms, state, clones);
    const when = state === 'accepted' ? 'once the changes are ACCEPTED' : 'if the changes are REJECTED';
    if (state === 'accepted') {
      let fnCalls = 0, enCalls = 0;
      for (const v of x.calls.fn.values()) fnCalls += v;
      for (const v of x.calls.en.values()) enCalls += v;
      summary = { fnCalls, enCalls, fnNotes: x.calls.fn.size, enNotes: x.calls.en.size };
    }
    for (const kind of ['fn', 'en']) {
      const ids = new Set([...o.calls[kind].keys(), ...x.calls[kind].keys()]);
      for (const id of ids) {
        const before = o.calls[kind].get(id) || 0;
        const after = x.calls[kind].get(id) || 0;
        if (after === before) continue;
        if (after === 0) report(label(kind, id) + ': its indicator is missing ' + when + '.');
        else if (before === 0) report(label(kind, id) + ': an indicator to it appears that the original did not have, ' + when + '.');
        else if (after > before) report(label(kind, id) + ': called ' + after + ' times ' + when + ' (the original calls it ' + before + ').');
        else report(label(kind, id) + ': called ' + after + ' time(s) ' + when + ' instead of ' + before + '.');
      }
      for (const id of x.calls[kind].keys()) {
        const xn = x.notes[kind].get(id);
        const on = o.notes[kind].get(id);
        if (!xn) {
          if (on) report(label(kind, id) + ': the indicator is there but the note itself is gone ' + when + '.');
          continue;
        }
        if (on && on.marks === 1 && xn.marks !== 1) {
          report(label(kind, id) + ': the note has lost its own number mark ' + when + '.');
        }
        if (on && on.text && !xn.text) {
          report(label(kind, id) + ': the note is empty ' + when + '.');
        }
      }
      // A NOTE COPIED FOR A MOVED CALL must say what the note it copies says,
      // in both states: the moved call shows the copy, so a correction that
      // reached only the original would be lost without a trace (audit A-01).
      const map = clones && clones[kind];
      if (map) {
        for (const [copyId, srcId] of map) {
          const c = x.notes[kind].get(String(copyId));
          const s = x.notes[kind].get(String(srcId));
          if (!c) { report(label(kind, srcId) + ': the copy made for its moved indicator is missing ' + when + '.'); continue; }
          if (s && c.text !== s.text) {
            report(label(kind, srcId) + ': the copy made for its moved indicator does not read like the note ' + when + '.');
          }
        }
      }
    }
  }
  // Every paragraph: rejecting this export's changes gives the original back.
  // Only with the export's revision range: without it nothing tells the
  // export's own changes from the ones the file already had.
  if (opts && opts.revRange) {
    try {
      for (const p of rejectedEqualsOriginal(origDoms, outDoms, { revRange: opts.revRange, clones })) report(p);
    } catch (e) {
      report('The paragraphs could not be compared with the original: ' + (e && e.message ? e.message : e) + '.');
    }
  }
  // The pictures: as many in every part as the original had, each with its file.
  try {
    const img = await _imageProblems(zip, source._imageCensus);
    for (const p of img.problems) report(p);
    if (summary && img.images !== null) summary.images = img.images;
  } catch (e) {
    report('The images could not be checked: ' + (e && e.message ? e.message : e) + '.');
  }
  return { ok: problems.length === 0, problems, summary };
}
