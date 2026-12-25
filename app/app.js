/**
 * app.js - Final Check (stand-alone app): loads an original (English by default; French, Russian, Chinese or
 * Arabic) and its Spanish translation, runs the checks and reports every finding in a table.
 *
 * It only CHECKS: nothing is ever written into the files. Corrections are made by hand, outside the app.
 *
 * The engine is COMeT's Final Check (modules/final-check, core, services), plus the checks of
 * modules/final-check/un-checks.js. Everything runs in this browser; no file leaves it.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

import { parseDocxModel } from '../modules/final-check/docx-model.js';
import { prepareAnalysis, analysisStaged } from '../modules/final-check/analysis.js';
import { maskHiddenText } from '../modules/final-check/hidden-text.js';
import { renderPreview } from '../modules/final-check/preview-renderer.js';
import { inventory, locator } from '../modules/final-check/un-checks.js';
import { SOURCE_LANGS, DEFAULT_SOURCE_LANG, detectSourceLang, langInfo } from '../modules/final-check/source-lang.js';
import { CHECKS, GROUPS, AUDIT_CHECKS } from './check-catalog.js';
import { loadLists, saveLists, listFromFile, readSheetRows } from './reflists.js';
import { builtinCountryList, countryRows, COUNTRY_COLUMNS } from './countries.js';
import { exportExcel, exportHtml, exportLinks } from './export.js';
import { parseLinkTable, linkExportRows, linkTableStats, cleanLinkTable } from '../modules/final-check/link-table.js';
import { contentControlsWarning } from '../utils/docx-content-controls.js';
import { buildLinkRows, linkTableIssues, linkExportData, LINK_STATES } from './links.js';
import { drawLinks, comparePages } from './links-panel.js';
import { appWording } from './wording.js';
import { docKey, signatures, recall, remember } from './memory.js';
import { APP_VERSION } from './version.js';
import { readPdfPages, pagesOfModel } from './pdf-pages.js';

const $ = (id) => document.getElementById(id);
const CHECKS_KEY = 'fc_checks';

const state = {
  srcLang: DEFAULT_SOURCE_LANG,
  src: null, tgt: null,           // parsed models
  srcFile: null, tgtFile: null,
  alignment: null,
  findings: [],                   // rows shown in the table
  inventory: [],
  issues: [],                     // the engine's findings, before the link table's are added
  links: [], linkFilter: '',      // the tab "Links"
  linkTable: null,                // { name, entries } of this document, or null
  docKey: '',
  dismissed: new Set(),
  lists: [],
  pdf: null, srcPages: null,      // the original's PDF (optional) and the page of each of its paragraphs
  running: false,
  selected: null
};

// ------------------------------------------------------------------
// Checks panel
// ------------------------------------------------------------------

function _checkState() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}') || {}; } catch (_) { saved = {}; }
  const out = {};
  for (const id of Object.keys(CHECKS)) out[id] = saved[id] !== false;
  return out;
}

function _saveCheckState(st) { localStorage.setItem(CHECKS_KEY, JSON.stringify(st)); }

function renderChecksPanel() {
  const st = _checkState();
  const host = $('checksBody');
  host.textContent = '';
  for (const g of GROUPS) {
    const box = document.createElement('fieldset');
    box.className = 'chk-group';
    const lg = document.createElement('legend');
    lg.textContent = g.name;
    box.appendChild(lg);
    for (const id of g.checks) {
      const c = CHECKS[id];
      const lab = document.createElement('label');
      lab.className = 'chk';
      lab.title = c.tip;
      const inp = document.createElement('input');
      inp.type = 'checkbox';
      inp.checked = st[id];
      inp.dataset.check = id;
      inp.addEventListener('change', () => { const s = _checkState(); s[id] = inp.checked; _saveCheckState(s); updateChecksButton(); });
      const span = document.createElement('span');
      span.textContent = c.label;
      const info = document.createElement('small');
      info.textContent = c.tip;
      lab.append(inp, span, info);
      box.appendChild(lab);
    }
    host.appendChild(box);
  }
  updateChecksButton();
}

function updateChecksButton() {
  const st = _checkState();
  const on = Object.values(st).filter(Boolean).length;
  $('btnChecks').textContent = 'Checks (' + on + '/' + Object.keys(st).length + ')';
}

function setAllChecks(value) {
  const st = {};
  for (const id of Object.keys(CHECKS)) st[id] = value;
  _saveCheckState(st);
  renderChecksPanel();
}

// ------------------------------------------------------------------
// Reference lists panel
// ------------------------------------------------------------------

// The built-in list of Member States: on unless switched off (localStorage fc_builtin_countries = '0').
function builtinOn() {
  try { return localStorage.getItem('fc_builtin_countries') !== '0'; } catch (_) { return true; }
}

/** The lists the analysis uses: the built-in one (when on) and the user's own. */
function activeLists() {
  return (builtinOn() ? [builtinCountryList(true)] : []).concat(state.lists);
}

function downloadCountries() {
  if (typeof XLSX === 'undefined') { alert('The spreadsheet library did not load.'); return; }
  const head = ['English', 'French', 'Russian', 'Chinese', 'Arabic', 'Spanish', 'Wrong'];
  const ws = XLSX.utils.aoa_to_sheet([head].concat(countryRows()));
  ws['!cols'] = COUNTRY_COLUMNS.map(() => ({ wch: 34 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Member States');
  XLSX.writeFile(wb, 'FinalCheck_Member_States.xlsx');
}

async function renderListsPanel() {
  const host = $('listsBody');
  host.textContent = '';
  {
    const b = builtinCountryList(true);
    const row = document.createElement('div');
    row.className = 'list-row';
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = builtinOn();
    inp.title = 'Use this list';
    inp.addEventListener('change', () => {
      try { localStorage.setItem('fc_builtin_countries', inp.checked ? '1' : '0'); } catch (_) { /* private mode */ }
      updateListsButton();
    });
    const name = document.createElement('span');
    name.className = 'list-name';
    name.textContent = b.name;
    const info = document.createElement('small');
    info.textContent = b.entries.length + ' entries \u00b7 columns: ' + b.columns.join(', ') + ' \u00b7 Download it to correct it, then load it as your own list and switch this one off.';
    const dl = document.createElement('button');
    dl.className = 'btn small';
    dl.textContent = 'Download (Excel)';
    dl.addEventListener('click', downloadCountries);
    row.append(inp, name, info, dl);
    host.appendChild(row);
  }
  if (!state.lists.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No list of your own loaded yet.';
    host.appendChild(p);
  }
  for (const l of state.lists) {
    const row = document.createElement('div');
    row.className = 'list-row';
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = !!l.enabled;
    inp.title = 'Use this list';
    inp.addEventListener('change', async () => { l.enabled = inp.checked; await saveLists(state.lists); updateListsButton(); });
    const name = document.createElement('span');
    name.className = 'list-name';
    name.textContent = l.name;
    const info = document.createElement('small');
    const cols = (l.columns || []).map(c => c === 'src' ? 'original' : c).join(', ');
    info.textContent = l.entries.length + ' entries \u00b7 columns: ' + cols;
    const del = document.createElement('button');
    del.className = 'btn small';
    del.textContent = 'Remove';
    del.addEventListener('click', async () => {
      if (!confirm('Remove the list "' + l.name + '" from this browser?')) return;
      state.lists = state.lists.filter(x => x !== l);
      await saveLists(state.lists);
      renderListsPanel();
      updateListsButton();
    });
    row.append(inp, name, info, del);
    host.appendChild(row);
  }
  updateListsButton();
}

function updateListsButton() {
  const n = state.lists.filter(l => l.enabled).length + (builtinOn() ? 1 : 0);
  $('btnLists').textContent = 'Reference lists (' + n + '/' + (state.lists.length + 1) + ')';
}

async function addListFiles(files) {
  for (const f of files) {
    try {
      const list = await listFromFile(f);
      state.lists.push(list);
      setStatus('List "' + list.name + '" loaded: ' + list.entries.length + ' entries.');
    } catch (e) {
      alert('Could not read "' + f.name + '": ' + e.message);
    }
  }
  await saveLists(state.lists);
  renderListsPanel();
}

// ------------------------------------------------------------------
// Files
// ------------------------------------------------------------------

function setStatus(text, isError) {
  const el = $('status');
  el.textContent = text || '';
  el.classList.toggle('error', !!isError);
}

function _fileInfo(model) {
  const s = model.stats || {};
  return (s.wordCount || 0).toLocaleString('en') + ' words \u00b7 ' + (s.nonEmptyParas || 0) + ' paragraphs \u00b7 ' +
    (s.tableCount || 0) + ' tables \u00b7 ' + (s.footnoteCount || 0) + ' footnotes';
}

async function loadFile(side, file, parsed) {
  if (!file) return;
  if (!/\.docx$/i.test(file.name)) { setStatus('"' + file.name + '" is not a .docx file.', true); return; }
  const pane = _pane(side);
  pane.classList.add('busy');
  setStatus('Reading ' + file.name + '\u2026');
  try {
    const model = parsed || await parseDocxModel(file);
    model.fileName = file.name;
    if (side === 'src') { state.src = model; state.srcFile = file; await _recallDocument(model); computePages(); } else { state.tgt = model; state.tgtFile = file; }
    pane.querySelector('.file-name').textContent = file.name;
    pane.querySelector('.file-name').title = file.name;
    pane.querySelector('.file-info').textContent = _fileInfo(model);
    pane.querySelector('.pane-open').textContent = 'Replace\u2026';
    pane.classList.add('loaded');
    _contentControls(pane, (model.stats || {}).contentControlCount || 0);
    if (side === 'src') suggestLanguage(model);
    clearResults();
    setStatus((state.src && state.tgt ? 'Both files loaded. Click Analyze.' : 'Now load the ' + (state.src ? 'Spanish translation.' : 'original.')) +
      (side === 'src' && state.linkTable ? ' The link table "' + state.linkTable.name + '" used with this original last time is on (tab Links).' : ''));
  } catch (e) {
    console.error(e);
    setStatus('Could not read ' + file.name + ': ' + e.message, true);
  } finally {
    pane.classList.remove('busy');
    $('btnRun').disabled = state.running || !(state.src && state.tgt);
  }
}

/** What this browser remembers of the document: its dismissals and its link table (memory.js). */
async function _recallDocument(model) {
  state.docKey = docKey(model);
  const m = await recall(state.docKey);
  state.dismissed = m.dismissed;
  state.linkTable = cleanLinkTable(m.linkTable);
}
const _keep = () => remember(state.docKey, state.dismissed, state.linkTable);

/** Word content controls: their text is checked as any other, but eLUNa can lose it. */
function _contentControls(pane, n) {
  const chip = pane.querySelector('.cc-chip');
  chip.hidden = !n;
  chip.textContent = '\u26a0 Content controls: ' + n;
  chip.title = contentControlsWarning(n);
}

/** How much a document reads like Spanish (share of frequent Spanish words). */
function _spanishScore(model) {
  const text = model.paras.slice(0, 300).map(p => p.text || '').join(' ').toLowerCase();
  const words = text.match(/\p{L}+/gu) || [];
  if (!words.length) return 0;
  const es = new Set(['el', 'los', 'las', 'del', 'para', 'por', 'con', 'una', 'sus', 'como', 'y', 'al']);
  return words.filter(w => es.has(w)).length / words.length;
}

function suggestLanguage(model) {
  const text = model.paras.slice(0, 400).map(p => p.text || '').join('\n');
  const guess = detectSourceLang(text);
  const hint = $('langHint');
  if (guess && guess !== state.srcLang) {
    hint.querySelector('span').textContent = 'The original looks ' + langInfo(guess).name + ', and the language selected is ' + langInfo(state.srcLang).name + '.';
    const b = hint.querySelector('button');
    b.textContent = 'Use ' + langInfo(guess).name;
    b.onclick = () => { setSourceLang(guess); hint.hidden = true; };
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }
}

function setSourceLang(code) {
  state.srcLang = code;
  $('srcLang').value = code;
  document.querySelectorAll('.src-lang-name').forEach(el => { el.textContent = langInfo(code).name; });
  clearResults();
}

// ------------------------------------------------------------------
// Analysis
// ------------------------------------------------------------------

function clearResults() {
  state.findings = [];
  state.inventory = [];
  state.issues = [];
  state.links = [];
  state.linkFilter = '';
  state.alignment = null;
  state.selected = null;
  renderFindings();
  renderInventory();
  renderLinks();
  renderAudit();
  $('prevSrc').textContent = '';
  $('prevTgt').textContent = '';
  if (state.src) renderPreview(state.src, $('prevSrc'), new Map(), new Map(), null, {}); else renderEmptyPane('src');
  if (state.tgt) renderPreview(state.tgt, $('prevTgt'), new Map(), new Map(), null, {}); else renderEmptyPane('tgt');
}

const _frame = () => new Promise(r => setTimeout(r, 0));

async function runAnalysis() {
  if (!state.src || !state.tgt || state.running) return;
  const st = _checkState();
  const opts = { ...st, srcLang: state.srcLang, refLists: activeLists() };
  if (!Object.keys(CHECKS).some(id => st[id])) { setStatus('Select at least one check.', true); return; }
  state.running = true;
  $('btnRun').disabled = true;
  $('btnRun').textContent = 'Analyzing\u2026';
  const t0 = performance.now();
  const src0 = state.src, tgt0 = state.tgt, lang0 = state.srcLang;
  // A file or the language changed while it ran: what it found is about something else.
  const stale = () => state.src !== src0 || state.tgt !== tgt0 || state.srcLang !== lang0;
  try {
    setStatus('Aligning the documents\u2026');
    await _frame();
    const src = maskHiddenText(src0), tgt = maskHiddenText(tgt0);
    const ctx = prepareAnalysis(src, tgt);
    const gen = analysisStaged(ctx, opts);
    let r;
    while (!(r = gen.next()).done) {
      setStatus('Checking: ' + r.value.label + '\u2026 (' + Math.round(100 * r.value.done / r.value.total) + '%)');
      await _frame();
      if (stale()) { setStatus('The files changed during the analysis. Click Analyze again.'); return; }
    }
    state.alignment = ctx.alignment;
    // checks.js reports some groups together: only the checks switched on.
    state.issues = r.value.issues.filter(i => CHECKS[i.check] && st[i.check]);
    state.inventory = inventory(src, tgt, ctx.alignment);
    refreshFindings();
    renderInventory();
    renderPreviews();
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const active = state.findings.filter(f => !state.dismissed.has(f.sig));
    const off = state.findings.length - active.length;
    setStatus(active.length + ' finding(s), ' + active.filter(f => f.severity === 'error').length + ' error(s)' +
      (off ? ', and ' + off + ' dismissed before' : '') + ' \u00b7 ' + secs + ' s');
    showTab('findings');
  } catch (e) {
    console.error(e);
    setStatus('Error during the analysis: ' + e.message, true);
  } finally {
    state.running = false;
    $('btnRun').disabled = !(state.src && state.tgt);
    $('btnRun').textContent = 'Analyze';
  }
}

/** The findings and the links from what the analysis left: also after a link table is loaded or removed. */
function refreshFindings() {
  if (!state.alignment) return;
  const src = maskHiddenText(state.src), tgt = maskHiddenText(state.tgt);
  state.links = buildLinkRows(src, tgt, state.alignment, state.linkTable ? state.linkTable.entries : null);
  const own = _checkState().linktable ? linkTableIssues(state.links) : [];
  state.findings = buildRows(state.issues.concat(own), src, tgt);
  renderFindings();
  renderLinks();
  renderAudit();
}

/** The text a finding points at, on one side: the stretches it marks, or its own field, or the paragraph. */
function _sideText(model, pid, spans, own) {
  if (own) return own;
  if (pid === null || pid === undefined || !model.paras[pid]) return '';
  const text = model.paras[pid].text || '';
  const hard = (spans || []).filter(s => !s.soft);
  if (hard.length) {
    const parts = hard.slice(0, 4).map(s => text.slice(Math.max(0, s.start), s.end).trim()).filter(Boolean);
    if (parts.length) return parts.join(' \u2026 ');
  }
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length > 160 ? t.slice(0, 159) + '\u2026' : t;
}

function buildRows(issues, src, tgt) {
  const locS = locator(src), locT = locator(tgt);
  const sigs = signatures(issues, src, tgt);
  const rows = issues.map((i, n) => ({
    issue: i,
    sig: sigs[n],
    check: i.check,
    severity: i.severity === 'error' ? 'error' : 'warn',
    category: CHECKS[i.check] ? CHECKS[i.check].category : i.check,
    checkLabel: CHECKS[i.check] ? CHECKS[i.check].label : i.check,
    srcText: _sideText(src, i.srcParaId, i.srcSpans, i.srcText),
    tgtText: _sideText(tgt, i.tgtParaId, i.tgtSpans, i.tgtText),
    title: i.title || '',
    message: appWording(i.message),
    location: i.location || locS(i.srcParaId) || locT(i.tgtParaId) || '',
    tgtLocation: locT(i.tgtParaId) || '',
    page: _pageOf(i.srcParaId, i.tgtParaId),
    srcParaId: i.srcParaId, tgtParaId: i.tgtParaId
  }));
  // Document order: by the original's paragraph (or the translation's), errors first within a paragraph.
  const order = new Map();
  let k = 0;
  const walk = (model, prefix) => {
    for (const b of (model.blocks || [])) {
      if (b.type === 'p') order.set(prefix + b.paraId, k++);
      else if (b.type === 'table') { const t = model.tables[b.tIdx]; if (t) for (const r of t.rows) for (const c of r) for (const id of c.paraIds) order.set(prefix + id, k++); }
      else if (b.type === 'textbox') for (const id of (b.paraIds || [])) order.set(prefix + id, k++);
    }
    for (const p of model.paras) if (!order.has(prefix + p.id)) order.set(prefix + p.id, k++ + (p.loc.area === 'header' ? -1e6 : 0));
  };
  walk(src, 's');
  const posOf = (r) => {
    if (r.srcParaId !== null && r.srcParaId !== undefined) return order.get('s' + r.srcParaId) ?? 1e9;
    if (r.tgtParaId !== null && r.tgtParaId !== undefined && state.alignment) {
      const s = state.alignment.tgtToSrc.get(r.tgtParaId);
      if (s !== null && s !== undefined) return order.get('s' + s) ?? 1e9;
      return 1e9 + r.tgtParaId;
    }
    return -1;
  };
  rows.forEach(r => { r.pos = posOf(r); });
  rows.sort((a, b) => a.pos - b.pos || (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  rows.forEach((r, n) => { r.n = n + 1; });
  return rows;
}

// ------------------------------------------------------------------
// Findings table
// ------------------------------------------------------------------

function _filters() {
  return { sev: $('fltSev').value, cat: $('fltCat').value, q: $('fltText').value.trim().toLowerCase(), hidden: $('fltDismissed').checked };
}

function visibleRows() {
  const f = _filters();
  return state.findings.filter(r => {
    if (!f.hidden && state.dismissed.has(r.sig)) return false;
    if (f.sev && r.severity !== f.sev) return false;
    if (f.cat && r.category !== f.cat) return false;
    if (f.q && (r.title + ' ' + r.message + ' ' + r.srcText + ' ' + r.tgtText + ' ' + r.location).toLowerCase().indexOf(f.q) === -1) return false;
    return true;
  });
}

function renderCategoryFilter() {
  const sel = $('fltCat');
  const cur = sel.value;
  const cats = [...new Set(state.findings.map(r => r.category))].sort();
  sel.textContent = '';
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'All categories';
  sel.appendChild(all);
  for (const c of cats) {
    const o = document.createElement('option');
    o.value = c;
    o.textContent = c + ' (' + state.findings.filter(r => r.category === c && !state.dismissed.has(r.sig)).length + ')';
    sel.appendChild(o);
  }
  sel.value = cats.indexOf(cur) !== -1 ? cur : '';
}

function renderFindings() {
  renderCategoryFilter();
  const tbody = $('findingsBody');
  tbody.textContent = '';
  const rows = visibleRows();
  const active = state.findings.filter(r => !state.dismissed.has(r.sig));
  $('btnRestore').hidden = active.length === state.findings.length;
  $('tabFindingsCount').textContent = String(active.length);
  $('emptyFindings').hidden = !!rows.length;
  $('emptyFindings').textContent = state.findings.length
    ? 'No finding matches the filters.'
    : (state.alignment ? 'No findings: the checks found no discrepancy.' : 'Drop the original and the Spanish translation on the previews above, then click Analyze.');
  const frag = document.createDocumentFragment();
  for (const r of rows) {
    const tr = document.createElement('tr');
    tr.className = 'sev-' + r.severity + (state.dismissed.has(r.sig) ? ' dismissed' : '') + (state.selected === r ? ' selected' : '');
    tr._row = r;
    const td = (text, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = text; return c; };
    const sev = td('', 'c-sev');
    const dot = document.createElement('span');
    dot.className = 'sev-dot';
    dot.title = r.severity === 'error' ? 'Error' : 'Warning';
    sev.appendChild(dot);
    const issue = document.createElement('td');
    issue.className = 'c-issue';
    const b = document.createElement('div');
    b.className = 'issue-title';
    b.textContent = r.title;
    const m = document.createElement('div');
    m.className = 'issue-msg';
    m.textContent = r.message;
    issue.append(b, m);
    const act = document.createElement('td');
    act.className = 'c-act';
    const x = document.createElement('button');
    x.className = 'btn-icon';
    x.title = state.dismissed.has(r.sig) ? 'Restore this finding' : 'Dismiss this finding (not an error); dismissed findings are left out of the export';
    x.textContent = state.dismissed.has(r.sig) ? '\u21ba' : '\u2715';
    x.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleDismissed(r);
    });
    act.appendChild(x);
    tr.append(td(String(r.n), 'c-n'), sev, td(r.category, 'c-cat'), td(r.srcText, 'c-src'), td(r.tgtText, 'c-tgt'), issue, td(r.location, 'c-loc'), td(r.page, 'c-page'), act);
    tr.addEventListener('click', () => selectRow(r, tr));
    frag.appendChild(tr);
  }
  tbody.appendChild(frag);
}

function toggleDismissed(r) {
  if (state.dismissed.has(r.sig)) state.dismissed.delete(r.sig); else state.dismissed.add(r.sig);
  _keep();
  renderFindings();
  renderAudit();
}

function restoreDismissed() {
  const n = state.findings.filter(r => state.dismissed.has(r.sig)).length;
  if (!n || !confirm('Restore the ' + n + ' dismissed finding(s) of this document?')) return;
  for (const r of state.findings) state.dismissed.delete(r.sig);
  _keep();
  renderFindings();
  renderAudit();
}

const _trOf = (r) => [...document.querySelectorAll('#findingsBody tr')].find(x => x._row === r) || null;

/** Up and down go through the findings, Delete dismisses the one selected (and goes to the next). */
function onKey(ev) {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test((ev.target && ev.target.tagName) || '')) return;
  if ($('panel-findings').hidden || !state.findings.length) return;
  if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'Delete') return;
  const rows = visibleRows();
  if (!rows.length) return;
  const at = rows.indexOf(state.selected);
  let next = null;
  if (ev.key === 'Delete') {
    if (at === -1) return;
    next = rows[at + 1] || rows[at - 1] || null;
    toggleDismissed(rows[at]);
  } else next = rows[at === -1 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (ev.key === 'ArrowDown' ? 1 : -1)))];
  ev.preventDefault();
  if (next) { const tr = _trOf(next); if (tr) { selectRow(next, tr); tr.scrollIntoView({ block: 'nearest' }); } }
}

/** F4 / F9 on words selected in a preview: UNTERM and eLUNa Search, as in COMeT. */
function onSearchKey(ev) {
  if ((ev.key !== 'F4' && ev.key !== 'F9') || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  const q = String(window.getSelection() || '').replace(/\s+/g, ' ').trim();
  if (!q || q.length > 300) return;
  ev.preventDefault();
  const base = 'https://conferences.unite.un.org/';
  window.open(ev.key === 'F4' ? base + 'unterm/search?urlQuery=' + encodeURIComponent(q)
    : base + 'elunasearch/?query=' + encodeURIComponent(q) + '&sourceLanguage=' + langInfo(state.srcLang).name + '&targetLanguage=Spanish&sortBy=Date&SelectedLocation=New%20York', '_blank', 'noopener');
}

function selectRow(r, tr) {
  state.selected = r;
  document.querySelectorAll('#findingsBody tr.selected').forEach(el => el.classList.remove('selected'));
  if (tr) tr.classList.add('selected');
  revealPara($('prevSrc'), r.srcParaId);
  revealPara($('prevTgt'), r.tgtParaId);
}

function revealPara(host, pid) {
  host.querySelectorAll('.fc-flash').forEach(el => el.classList.remove('fc-flash'));
  if (pid === null || pid === undefined) return;
  const el = host.querySelector('[data-pid="' + pid + '"]');
  if (!el) return;
  el.classList.add('fc-flash');
  const box = host;
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 3;
  box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

// ------------------------------------------------------------------
// Inventory and audit log
// ------------------------------------------------------------------

function renderInventory() {
  const tbody = $('inventoryBody');
  tbody.textContent = '';
  const diffs = state.inventory.filter(r => r.differs).length;
  $('tabInventoryCount').textContent = state.inventory.length ? String(diffs) : '';
  $('emptyInventory').hidden = !!state.inventory.length;
  for (const r of state.inventory) {
    const tr = document.createElement('tr');
    if (r.differs) tr.className = 'differs';
    const td = (t, cls) => { const c = document.createElement('td'); c.textContent = t; if (cls) c.className = cls; return c; };
    tr.append(td(r.label), td(String(r.src), 'num'), td(String(r.tgt), 'num'),
      td(r.differs ? (r.tgt > r.src ? '+' : '') + (r.tgt - r.src) : (r.key === 'words' ? '' : '\u2713'), 'num'));
    tbody.appendChild(tr);
  }
}

// High-risk areas of the secondary pass: amounts of money and casualty counts.
const _MONEY_RE = /(\$|US\$|USD|EUR|\u20ac|\u00a3|dollars?|d\u00f3lares|euros?|francs?|francos|\u0434\u043e\u043b\u043b\u0430\u0440|\u7f8e\u5143|\u062f\u0648\u0644\u0627\u0631)/i;
const _CASUALTY_RE = /(killed|dead|deaths?|died|casualt|injur|wounded|fatalit|victims?|muert|fallec|herid|v\u00edctimas|bajas|tu\u00e9s|morts?|bless\u00e9s|\u0443\u0431\u0438\u0442|\u043f\u043e\u0433\u0438\u0431|\u0440\u0430\u043d\u0435\u043d|\u6b7b|\u4f24|\u0642\u062a\u0644|\u062c\u0631\u062d|\u0648\u0641\u0627\u0629)/i;

function auditSections() {
  const active = state.findings.filter(r => !state.dismissed.has(r.sig) && AUDIT_CHECKS.indexOf(r.check) !== -1);
  const paraText = (r) => [state.src && r.srcParaId != null && state.src.paras[r.srcParaId] ? state.src.paras[r.srcParaId].text : '',
    state.tgt && r.tgtParaId != null && state.tgt.paras[r.tgtParaId] ? state.tgt.paras[r.tgtParaId].text : ''].join(' ');
  const isNum = (r) => ['numbers', 'numformat', 'currency'].indexOf(r.check) !== -1;
  return [
    { name: 'Document symbols and links (S/..., A/..., E/...)', rows: active.filter(r => r.check === 'docsymbols' || r.check === 'symlinks' || r.check === 'linktable') },
    { name: 'Title page: masthead and corner notation', rows: active.filter(r => r.check === 'masthead') },
    { name: 'Names on sanctions lists', rows: active.filter(r => r.check === 'sanctions') },
    { name: 'Monetary amounts', rows: active.filter(r => isNum(r) && (r.check === 'currency' || _MONEY_RE.test(paraText(r)))) },
    { name: 'Casualty counts', rows: active.filter(r => isNum(r) && _CASUALTY_RE.test(paraText(r))) },
    { name: 'All figures', rows: active.filter(r => isNum(r)) },
    { name: 'Roman numerals and ordinal indicators', rows: active.filter(r => r.check === 'romans' || r.check === 'ordsigns') }
  ];
}

function renderAudit() {
  const host = $('auditBody');
  host.textContent = '';
  if (!state.alignment) { $('tabAuditCount').textContent = ''; const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'The audit log appears after the analysis.'; host.appendChild(p); return; }
  const secs = auditSections();
  const ids = new Set();
  secs.forEach(s => s.rows.forEach(r => ids.add(r.sig)));
  $('tabAuditCount').textContent = String(ids.size);
  for (const s of secs) {
    const h = document.createElement('h3');
    h.textContent = s.name + ' \u2014 ' + (s.rows.length ? s.rows.length + ' exception(s)' : 'no exceptions');
    host.appendChild(h);
    if (!s.rows.length) continue;
    const table = document.createElement('table');
    table.className = 'grid audit';
    const head = document.createElement('tr');
    for (const t of ['#', langInfo(state.srcLang).name, 'Spanish', 'Issue', 'Location']) { const th = document.createElement('th'); th.textContent = t; head.appendChild(th); }
    const thead = document.createElement('thead');
    thead.appendChild(head);
    const tb = document.createElement('tbody');
    for (const r of s.rows) {
      const tr = document.createElement('tr');
      tr.className = 'sev-' + r.severity;
      for (const t of [String(r.n), r.srcText, r.tgtText, r.title, r.location]) { const td = document.createElement('td'); td.textContent = t; tr.appendChild(td); }
      tr.addEventListener('click', () => { showTab('findings'); const el = [...document.querySelectorAll('#findingsBody tr')].find(x => x._row === r); selectRow(r, el); if (el) el.scrollIntoView({ block: 'center' }); });
      tb.appendChild(tr);
    }
    table.append(thead, tb);
    host.appendChild(table);
  }
}

// ------------------------------------------------------------------
// Links
// ------------------------------------------------------------------

let _locators = null;
function _linkWhere(s, t) {
  if (!_locators || _locators.src !== state.src || _locators.tgt !== state.tgt) _locators = { src: state.src, tgt: state.tgt, s: locator(state.src), t: locator(state.tgt) };
  return _locators.s(s) || _locators.t(t) || '';
}

function renderLinks() {
  const bad = state.links.filter(r => ['missing', 'nottable', 'other', 'extra'].indexOf(r.state) !== -1).length;
  $('tabLinksCount').textContent = state.alignment ? String(bad) : '';
  $('emptyLinks').textContent = !state.alignment ? 'The links appear after the analysis.' : state.links.length ? 'No link in this state.' : 'Neither file has links to web pages.';
  const t = state.linkTable;
  $('linkTableInfo').hidden = !t;
  if (t) $('linkTableName').textContent = 'Link table: ' + t.name + ' (' + t.entries.length + ')';
  drawLinks({
    host: $('linkCounts'), body: $('linksBody'), empty: $('emptyLinks'), rows: state.links, filter: state.linkFilter, where: _linkWhere,
    onFilter: (f) => { state.linkFilter = f; renderLinks(); },
    onRow: (r, tr) => {
      document.querySelectorAll('#linksBody tr.selected').forEach(x => x.classList.remove('selected'));
      tr.classList.add('selected');
      revealPara($('prevSrc'), r.srcParaId);
      revealPara($('prevTgt'), r.tgtParaId);
    },
    onCompare: (r) => {
      if (!comparePages(r.src.url, r.tgt.url)) setStatus('The browser stopped one of the two pages. Allow pop-ups for this site (icon in the address bar) and click Compare again.', true);
    }
  });
}

/** A spreadsheet with the Spanish address of each link: for this document only. */
async function importLinkTable(file) {
  if (!state.src) { setStatus('Load the original first: a link table belongs to one document.', true); return; }
  try {
    const t = parseLinkTable(await readSheetRows(file));
    if (t.error || !t.entries.length) throw new Error(t.error || 'No row has a web address.');
    state.linkTable = { name: file.name, entries: t.entries };
    _keep();
    refreshFindings();
    if (!state.alignment) renderLinks();
    const links = state.links.filter(r => r.src).map(r => ({ url: r.src.url, text: r.src.text }));
    const s = state.alignment ? linkTableStats(t.entries, links) : null;
    setStatus('Link table "' + file.name + '": ' + t.entries.length + ' link(s)' +
      (s ? ', ' + s.found + ' of them in this original' + (s.clashes ? '; ' + s.clashes + ' address(es) with two different Spanish ones' : '') : '') + '.' +
      (state.alignment ? '' : ' It is used when you click Analyze.'));
  } catch (e) {
    setStatus('Could not read the link table "' + file.name + '": ' + e.message, true);
  }
}

function removeLinkTable() {
  state.linkTable = null;
  _keep();
  refreshFindings();
  renderLinks();
  setStatus('Link table removed.');
}

function saveLinks() {
  if (!state.alignment) { setStatus('Run the analysis first.', true); return; }
  const aoa = linkExportRows(linkExportData(state.links, maskHiddenText(state.src), maskHiddenText(state.tgt), state.srcLang, (id) => _linkWhere(id, null)),
    state.linkTable ? state.linkTable.entries : null);
  if (aoa.length < 2) { setStatus('The original has no links to web pages.', true); return; }
  exportLinks(aoa, langInfo(state.srcLang).name, state.srcFile ? state.srcFile.name : 'original');
}

// ------------------------------------------------------------------
// Previews
// ------------------------------------------------------------------

function _decor(rows, side) {
  const m = new Map();
  for (const r of rows) {
    const pid = side === 'src' ? r.srcParaId : r.tgtParaId;
    if (pid === null || pid === undefined) continue;
    const spans = (side === 'src' ? r.issue.srcSpans : r.issue.tgtSpans) || [];
    const d = m.get(pid) || { severity: 'warn', spans: [], whole: false };
    if (r.severity === 'error') d.severity = 'error';
    if (spans.length) d.spans.push(...spans.map(s => ({ start: s.start, end: s.end, soft: !!s.soft })));
    else d.whole = true;
    m.set(pid, d);
  }
  for (const d of m.values()) if (d.spans.length) d.whole = false;
  return m;
}

function renderPreviews() {
  const rows = state.findings.filter(r => !state.dismissed.has(r.sig));
  renderPreview(state.src, $('prevSrc'), _decor(rows, 'src'), new Map(), null, {});
  renderPreview(state.tgt, $('prevTgt'), _decor(rows, 'tgt'), new Map(), null, {});
}

/** Clicking a paragraph in one preview shows its counterpart in the other. */
function wirePreviewClicks() {
  const wire = (host, other, side) => {
    host.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-pid]');
      if (!el || !state.alignment) return;
      const pid = parseInt(el.dataset.pid, 10);
      const map = side === 'src' ? state.alignment.srcToTgt : state.alignment.tgtToSrc;
      const to = map.get(pid);
      revealPara(host, pid);
      if (to !== null && to !== undefined) revealPara(other, to);
      // The first finding of that paragraph, if any.
      const r = visibleRows().find(x => (side === 'src' ? x.srcParaId : x.tgtParaId) === pid);
      const tr = r && _trOf(r);
      if (tr) {
        state.selected = r;
        document.querySelectorAll('#findingsBody tr.selected').forEach(x => x.classList.remove('selected'));
        tr.classList.add('selected');
        tr.scrollIntoView({ block: 'nearest' });
      }
    });
  };
  wire($('prevSrc'), $('prevTgt'), 'src');
  wire($('prevTgt'), $('prevSrc'), 'tgt');
}

// ------------------------------------------------------------------
// Tabs, splitter, export
// ------------------------------------------------------------------

const TABS = ['findings', 'links', 'inventory', 'audit'];

function showTab(name) {
  for (const t of TABS) {
    $('tab-' + t).classList.toggle('active', t === name);
    $('panel-' + t).hidden = t !== name;
  }
  $('findingFilters').hidden = name !== 'findings';
}

function wireSplitter() {
  const sp = $('splitter');
  const box = $('results');   // under the splitter: dragging up makes it taller
  const saved = parseInt(localStorage.getItem('fc_split') || '', 10);
  if (saved > 120) box.style.height = saved + 'px';
  let y0 = 0, h0 = 0;
  const move = (e) => { const h = Math.max(120, Math.min(box.parentElement.clientHeight - 146, h0 - (e.clientY - y0))); box.style.height = h + 'px'; };
  const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); localStorage.setItem('fc_split', String(box.offsetHeight)); };
  sp.addEventListener('pointerdown', (e) => { y0 = e.clientY; h0 = box.offsetHeight; document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); e.preventDefault(); });
}

function reportData() {
  return {
    version: APP_VERSION,
    srcLangName: langInfo(state.srcLang).name,
    srcFile: state.srcFile ? state.srcFile.name : '',
    tgtFile: state.tgtFile ? state.tgtFile.name : '',
    date: new Date(),
    rows: state.findings.filter(r => !state.dismissed.has(r.sig)),
    inventory: state.inventory,
    links: state.links.map((r, n) => [n + 1, r.src ? r.src.text.trim() : '', r.src ? r.src.url : '', r.tgt ? r.tgt.text.trim() : '', r.tgt ? r.tgt.url : '', LINK_STATES[r.state].label, r.expected, _linkWhere(r.srcParaId, r.tgtParaId)]),
    audit: auditSections(),
    dismissedCount: state.findings.filter(r => state.dismissed.has(r.sig)).length
  };
}

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------

const _pane = (side) => $(side === 'src' ? 'paneSrc' : 'paneTgt');
const _pdfFiles = (dt) => [...((dt && dt.files) || [])].filter(f => /\.pdf$/i.test(f.name));
const _docxFiles = (dt) => [...((dt && dt.files) || [])].filter(f => /\.docx$/i.test(f.name));
const _hasFiles = (dt) => !!dt && [...(dt.types || [])].includes('Files');

/** An empty preview is the place to drop (or choose) its file. */
function renderEmptyPane(side) {
  const host = side === 'src' ? $('prevSrc') : $('prevTgt');
  host.textContent = '';
  const box = document.createElement('div');
  box.className = 'pane-empty';
  const icon = document.createElement('div');
  icon.className = 'pane-empty-icon';
  icon.textContent = '\u2b07';
  const title = document.createElement('strong');
  title.textContent = side === 'src' ? 'Drop the original here' : 'Drop the Spanish translation here';
  const how = document.createElement('span');
  how.textContent = 'A .docx file. Or click here to choose it.';
  const both = document.createElement('span');
  both.textContent = 'You can also drop both files at once, on either side.';
  box.append(icon, title, how, both);
  box.addEventListener('click', () => _pane(side).querySelector('input[type=file]').click());
  host.appendChild(box);
}

/** Two files dropped together: the one that reads most like Spanish is the translation. */
function loadPair(files) {
  setStatus('Reading both files\u2026');
  Promise.all(files.map(f => parseDocxModel(f).then(m => ({ f, m, es: _spanishScore(m) }))))
    .then(([a, b]) => {
      const [o, t] = a.es > b.es ? [b, a] : [a, b];
      return loadFile('src', o.f, o.m).then(() => loadFile('tgt', t.f, t.m));
    })
    .catch(err => setStatus('Could not read the files: ' + err.message, true));
}

function _dropped(side, dt) {
  const pdfs = _pdfFiles(dt);
  if (pdfs.length) loadPdf(pdfs[0]);
  const files = _docxFiles(dt);
  if (!files.length && pdfs.length) return;
  if (!files.length) {
    if (dt && dt.files && dt.files.length) setStatus('Only .docx files can be checked.', true);
    return;
  }
  if (files.length >= 2) {
    if (files.length > 2) setStatus('Drop at most two files: the original and the translation.', true);
    else loadPair(files);
    return;
  }
  loadFile(side, files[0]);
}

// ------------------------------------------------------------------
// The original's PDF (optional): the page column
// ------------------------------------------------------------------

/**
 * The page of the original a finding is on: its paragraph's, or, for a finding of the translation only, that of
 * the nearest paragraph before it that has a counterpart ("~48": near page 48). "n/a" without a PDF.
 */
function _pageOf(srcId, tgtId) {
  if (!state.srcPages) return 'n/a';
  if (srcId !== null && srcId !== undefined) return state.srcPages.get(srcId) || 'n/a';
  if (tgtId === null || tgtId === undefined || !state.alignment || !state.tgt) return 'n/a';
  const t2s = state.alignment.tgtToSrc;
  for (let id = tgtId; id >= 0 && id > tgtId - 400; id--) {
    const s = t2s.get(id);
    if (s !== null && s !== undefined && state.srcPages.get(s)) return '~' + state.srcPages.get(s);
  }
  return 'n/a';
}

/** The page of each paragraph of the original, from its PDF; the findings table shows it at once. */
function computePages() {
  state.srcPages = null;
  if (state.pdf && state.src) {
    const map = pagesOfModel(state.pdf, state.src);
    if (map.total && map.found / map.total < 0.3) {
      setStatus('The PDF "' + state.pdf.name + '" does not seem to be this original (' + map.found + ' of ' + map.total + ' paragraphs found): pages not shown.', true);
    } else state.srcPages = map;
  }
  _pdfLabel();
  if (state.findings && state.findings.length) {
    for (const r of state.findings) r.page = _pageOf(r.srcParaId, r.tgtParaId);
    renderFindings();
  }
}

function _pdfLabel() {
  const b = $('btnPdf');
  if (!b) return;
  b.textContent = state.pdf ? 'PDF: ' + (state.srcPages ? state.pdf.pageCount + ' pages' : 'not this document') : 'PDF for pages\u2026';
  b.title = state.pdf ? state.pdf.name + ' \u2014 Click to choose another PDF of the original.' : 'Optional: the PDF of the original, to show the page of each finding (read in this browser).';
}

async function loadPdf(file) {
  setStatus('Reading ' + file.name + '\u2026');
  try {
    state.pdf = await readPdfPages(file, (i, n) => setStatus('Reading ' + file.name + ': page ' + i + ' of ' + n + '\u2026'));
    computePages();
    if (state.srcPages) setStatus('PDF of the original read: ' + state.pdf.pageCount + ' pages. The page column shows where each finding is.');
    else if (!state.src) setStatus('PDF read. Now load the original (.docx).');
  } catch (e) {
    console.error(e);
    state.pdf = null;
    _pdfLabel();
    setStatus('Could not read the PDF "' + file.name + '": ' + e.message, true);
  }
}

function wirePane(side) {
  const pane = _pane(side);
  const input = pane.querySelector('input[type=file]');
  pane.querySelector('.pane-open').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { if (input.files[0]) loadFile(side, input.files[0]); input.value = ''; });
  let depth = 0; // dragenter/dragleave also fire for every child crossed
  pane.addEventListener('dragenter', (e) => { if (!_hasFiles(e.dataTransfer)) return; e.preventDefault(); depth++; pane.classList.add('over'); });
  pane.addEventListener('dragover', (e) => { if (!_hasFiles(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  pane.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; pane.classList.remove('over'); } });
  pane.addEventListener('drop', (e) => {
    if (!_hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    pane.classList.remove('over');
    _dropped(side, e.dataTransfer);
  });
}

/** A file dropped anywhere else must not make the browser open it (and leave the app). */
function wirePageDrop() {
  window.addEventListener('dragover', (e) => { if (_hasFiles(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } });
  window.addEventListener('drop', (e) => {
    if (!_hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    const pdfs = _pdfFiles(e.dataTransfer);
    if (pdfs.length) loadPdf(pdfs[0]);
    const files = _docxFiles(e.dataTransfer);
    if (files.length === 2) loadPair(files);
    else if (!files.length && pdfs.length) return;
    else if (files.length) setStatus('Drop the file on the preview of the original or on that of the translation.', true);
  });
}

async function init() {
  $('appVersion').textContent = 'v' + APP_VERSION;
  const sel = $('srcLang');
  for (const l of SOURCE_LANGS) {
    const o = document.createElement('option');
    o.value = l.code;
    o.textContent = l.name;
    sel.appendChild(o);
  }
  sel.value = state.srcLang;
  sel.addEventListener('change', () => { setSourceLang(sel.value); $('langHint').hidden = true; });
  setSourceLang(state.srcLang);

  wirePane('src');
  wirePane('tgt');
  $('btnHelp').addEventListener('click', () => $('dlgHelp').showModal());
  $('btnPdf').addEventListener('click', () => $('pdfFile').click());
  $('pdfFile').addEventListener('change', () => { const f = $('pdfFile').files[0]; $('pdfFile').value = ''; if (f) loadPdf(f); });
  _pdfLabel();
  wirePageDrop();
  renderEmptyPane('src');
  renderEmptyPane('tgt');
  $('btnRun').addEventListener('click', runAnalysis);
  $('btnChecks').addEventListener('click', () => $('dlgChecks').showModal());
  $('btnChecksAll').addEventListener('click', () => setAllChecks(true));
  $('btnChecksNone').addEventListener('click', () => setAllChecks(false));
  $('btnLists').addEventListener('click', () => { renderListsPanel(); $('dlgLists').showModal(); });
  $('listFile').addEventListener('change', (e) => { addListFiles([...e.target.files]); e.target.value = ''; });
  document.querySelectorAll('dialog .btn-close').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  for (const t of TABS) $('tab-' + t).addEventListener('click', () => showTab(t));
  for (const id of ['fltSev', 'fltCat', 'fltDismissed']) $(id).addEventListener('change', renderFindings);
  $('fltText').addEventListener('input', () => { clearTimeout(state._q); state._q = setTimeout(renderFindings, 200); });
  $('btnXlsx').addEventListener('click', () => { if (!state.alignment) return setStatus('Run the analysis first.', true); exportExcel(reportData()); });
  $('btnHtml').addEventListener('click', () => { if (!state.alignment) return setStatus('Run the analysis first.', true); exportHtml(reportData()); });
  $('btnRestore').addEventListener('click', restoreDismissed);
  $('btnLinksExport').addEventListener('click', saveLinks);
  $('btnLinkTable').addEventListener('click', () => $('linkTableFile').click());
  $('linkTableFile').addEventListener('change', () => { const f = $('linkTableFile').files[0]; $('linkTableFile').value = ''; if (f) importLinkTable(f); });
  $('btnLinkTableOff').addEventListener('click', removeLinkTable);
  document.addEventListener('keydown', onKey);
  document.addEventListener('keydown', onSearchKey);
  wireSplitter();
  wirePreviewClicks();
  renderChecksPanel();
  state.lists = await loadLists();
  updateListsButton();
  showTab('findings');
  renderFindings();
  renderAudit();
  renderInventory();
  renderLinks();
}

init();
