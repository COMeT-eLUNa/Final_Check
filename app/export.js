/**
 * export.js - The report: an Excel workbook (Findings, Links, Audit log, Inventory) and a stand-alone HTML page.
 * Dismissed findings are left out. The page column is "n/a": a .docx has no fixed pagination.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

/** Excel takes 32,767 characters in a cell; a longer text would stop the whole export. */
const _sheet = (aoa) => XLSX.utils.aoa_to_sheet(aoa.map(row => row.map(c => (typeof c === 'string' && c.length > 32000) ? c.slice(0, 32000) + ' [...]' : c)));

const LINK_HEAD = (lang) => ['#', lang + ' words', lang + ' address', 'Spanish words', 'Spanish address', 'State', 'Address in the link table', 'Location'];

function _stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
}

function _base(data) {
  const n = (data.tgtFile || data.srcFile || 'document').replace(/\.docx$/i, '');
  return 'FinalCheck_' + n + '_' + _stamp(data.date);
}

function _findingRows(data) {
  return data.rows.map(r => [r.n, r.severity === 'error' ? 'Error' : 'Warning', r.category, r.checkLabel,
    r.srcText, r.tgtText, r.title, r.message, r.location, r.tgtLocation, r.page]);
}

function _findingHead(data) {
  return ['#', 'Severity', 'Category', 'Check', data.srcLangName + ' text', 'Spanish text', 'Issue', 'Details',
    'Location (Section/Paragraph)', 'Location in the translation', data.srcLangName + ' page'];
}

export function exportExcel(data) {
  if (typeof XLSX === 'undefined') { alert('The spreadsheet library did not load.'); return; }
  const wb = XLSX.utils.book_new();
  const info = [['Final Check report'], ['Original (' + data.srcLangName + ')', data.srcFile], ['Spanish translation', data.tgtFile],
    ['Date', data.date.toLocaleString('en-GB')], ['App version', data.version], ['Findings', data.rows.length],
    ['Dismissed (left out)', data.dismissedCount], [], ...[[ '' ]]];
  const ws = _sheet(info.concat([_findingHead(data)], _findingRows(data)));
  ws['!cols'] = [{ wch: 5 }, { wch: 9 }, { wch: 16 }, { wch: 20 }, { wch: 40 }, { wch: 40 }, { wch: 40 }, { wch: 70 }, { wch: 22 }, { wch: 22 }, { wch: 8 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Findings');

  if (data.links.length) {
    const wl = _sheet([LINK_HEAD(data.srcLangName)].concat(data.links));
    wl['!cols'] = [{ wch: 5 }, { wch: 34 }, { wch: 46 }, { wch: 34 }, { wch: 46 }, { wch: 22 }, { wch: 46 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, wl, 'Links');
  }

  const audit = [['Symbol + number audit log (exceptions only)']];
  for (const s of data.audit) {
    audit.push([], [s.name, s.rows.length ? s.rows.length + ' exception(s)' : 'no exceptions']);
    if (s.rows.length) {
      audit.push(['#', data.srcLangName + ' text', 'Spanish text', 'Issue', 'Location']);
      for (const r of s.rows) audit.push([r.n, r.srcText, r.tgtText, r.title, r.location]);
    }
  }
  const wa = _sheet(audit);
  wa['!cols'] = [{ wch: 6 }, { wch: 40 }, { wch: 40 }, { wch: 60 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wa, 'Audit log');

  const inv = [['Element', data.srcLangName, 'Spanish', 'Difference']].concat(
    data.inventory.map(r => [r.label, r.src, r.tgt, r.differs ? r.tgt - r.src : '']));
  const wi = _sheet(inv);
  wi['!cols'] = [{ wch: 36 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wi, 'Inventory');

  XLSX.writeFile(wb, _base(data) + '.xlsx');
}

function _esc(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0080-\uffff]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function exportHtml(data) {
  const row = (cells, tag, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + cells.map(c => '<' + tag + '>' + _esc(c) + '</' + tag + '>').join('') + '</tr>';
  let h = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Final Check report</title><style>' +
    'body{font:13px/1.4 system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#1f2937}h1{font-size:20px}h2{font-size:16px;margin-top:28px}h3{font-size:14px;margin:18px 0 6px}' +
    'table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #d1d5db;padding:4px 6px;vertical-align:top;text-align:left}th{background:#f3f4f6}' +
    'tr.error td:first-child{border-left:4px solid #dc2626}tr.warn td:first-child{border-left:4px solid #f59e0b}tr.differs td{background:#fef2f2}.meta td{border:0;padding:1px 8px 1px 0}' +
    '</style></head><body><h1>Final Check report</h1><table class="meta">' +
    row(['Original (' + data.srcLangName + ')', data.srcFile], 'td') + row(['Spanish translation', data.tgtFile], 'td') +
    row(['Date', data.date.toLocaleString('en-GB')], 'td') + row(['Findings', data.rows.length + (data.dismissedCount ? ' (' + data.dismissedCount + ' dismissed, left out)' : '')], 'td') +
    row(['App version', data.version], 'td') + '</table>';
  h += '<h2>Structural inventory</h2><table>' + row(['Element', data.srcLangName, 'Spanish', 'Difference'], 'th') +
    data.inventory.map(r => row([r.label, r.src, r.tgt, r.differs ? (r.tgt > r.src ? '+' : '') + (r.tgt - r.src) : ''], 'td', r.differs ? 'differs' : '')).join('') + '</table>';
  h += '<h2>Discrepancies</h2><table>' + row(['#', 'Category', data.srcLangName + ' text', 'Spanish text', 'Issue', 'Location (Section/Paragraph)', data.srcLangName + ' page'], 'th') +
    data.rows.map(r => row([r.n, r.category, r.srcText, r.tgtText, r.title + ' \u2014 ' + r.message, r.location, r.page], 'td', r.severity)).join('') + '</table>';
  if (data.links.length) h += '<h2>Links</h2><table>' + row(LINK_HEAD(data.srcLangName), 'th') + data.links.map(r => row(r, 'td')).join('') + '</table>';
  h += '<h2>Symbol + number audit log (exceptions only)</h2>';
  for (const s of data.audit) {
    h += '<h3>' + _esc(s.name) + ' \u2014 ' + (s.rows.length ? s.rows.length + ' exception(s)' : 'no exceptions') + '</h3>';
    if (s.rows.length) h += '<table>' + row(['#', data.srcLangName + ' text', 'Spanish text', 'Issue', 'Location'], 'th') +
      s.rows.map(r => row([r.n, r.srcText, r.tgtText, r.title, r.location], 'td', r.severity)).join('') + '</table>';
  }
  h += '</body></html>';
  const blob = new Blob([h], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = _base(data) + '.html';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** The link table to fill in: the workbook COMeT's Final Check writes ("Export links") and both read back. */
export function exportLinks(aoa, srcLangName, srcFile) {
  if (typeof XLSX === 'undefined') { alert('The spreadsheet library did not load.'); return; }
  const other = srcLangName !== 'English';
  // "Original address" is the other name the import knows for the column.
  const head = aoa[0].map(h => !other ? h : h === 'English address' ? 'Original address' : h === 'English sentence' ? 'Original sentence' : h);
  const wb = XLSX.utils.book_new();
  const ws = _sheet([head].concat(aoa.slice(1)));
  ws['!cols'] = [{ wch: 30 }, { wch: 45 }, { wch: 45 }, { wch: 60 }, { wch: 60 }, { wch: 18 }, { wch: 7 }, { wch: 12 }, { wch: 30 }];
  ws['!autofilter'] = { ref: 'A1:I' + aoa.length };
  XLSX.utils.book_append_sheet(wb, ws, 'Links');
  const help = _sheet([
    ['How to use this file'],
    ['1. Write the Spanish address of each link in the column "Spanish address".'],
    ['2. Leave the cell empty when the translation keeps the address of the original.'],
    ['3. In Final Check, open the tab Links and click "Import link table" (in COMeT: Transformations, "Import link table").'],
    ['The columns after "Spanish address" are there to help you find the Spanish page; they are not read.'],
    ['Do not rename the column headings of the sheet "Links".']
  ]);
  help['!cols'] = [{ wch: 100 }];
  XLSX.utils.book_append_sheet(wb, help, 'How to use');
  XLSX.writeFile(wb, srcFile.replace(/\.docx$/i, '') + '_links.xlsx');
}
