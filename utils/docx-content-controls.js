/**
 * utils/docx-content-controls.js - Word CONTENT CONTROLS in a DOCX (user's request, 2026-12-11).
 *
 * WHY. Some originals come with content controls (Developer > Controls; in the XML a <w:sdt>
 * around words, paragraphs or tables). eLUNa does not process files that carry them, and their
 * text can go missing from the exported translation. So COMeT says so when such a file is loaded:
 * the side panel's Source Document (toolbar.js loadDocxComments) and Final Check (both files).
 *
 * WHAT IS COUNTED: every <w:sdt> of the main document, its headers and footers, footnotes and
 * endnotes. The <w:sdtPr> / <w:sdtContent> / <w:sdtEndPr> inside each one are not counted (the
 * pattern requires a blank, '>' or '/' right after "w:sdt"). Nothing is changed in the file.
 *
 * ASCII ONLY: non-ASCII characters in strings are written as \uXXXX escapes.
 */

const SDT_RE = /<w:sdt[\s>\/]/g;

/** How many content controls an XML part holds. */
export function countContentControlsInXml(xml) {
  const m = String(xml || '').match(SDT_RE);
  return m ? m.length : 0;
}

/** The parts of a DOCX where a content control can sit. */
function _partNames(zip) {
  const out = [];
  zip.forEach((path) => {
    if (/^word\/(document|footnotes|endnotes)\.xml$/.test(path) || /^word\/(header|footer)\d*\.xml$/.test(path)) out.push(path);
  });
  return out;
}

/** How many content controls a loaded DOCX (a JSZip) holds; 0 when it cannot be read. */
export async function countContentControlsInZip(zip) {
  if (!zip || typeof zip.forEach !== 'function') return 0;
  let n = 0;
  for (const path of _partNames(zip)) {
    try {
      const f = zip.file(path);
      if (f) n += countContentControlsInXml(await f.async('string'));
    } catch (_) { /* a part that cannot be read counts nothing */ }
  }
  return n;
}

/** The warning, in one line (toasts, tooltips). */
export function contentControlsWarning(n) {
  const what = n === 1 ? 'a content control' : n + ' content controls';
  return 'This document has ' + what + '. eLUNa does not process them, and their text can go missing ' +
    'from the exported translation. Remove them in Word before you continue: right-click the control ' +
    '(or press Ctrl+A to select the whole text first) and choose Remove Content Control. To see them ' +
    'clearly, turn on Design Mode in the Developer tab (no Developer tab? File > Options > Customize ' +
    'Ribbon > tick Developer).';
}

/** The same warning as HTML, for a dialog. */
export function contentControlsWarningHtml(n) {
  const what = n === 1 ? 'a <b>content control</b>' : '<b>' + n + ' content controls</b>';
  return '<p style="margin:0 0 8px;">This document has ' + what + '. eLUNa does not process them, and their text ' +
    'can go missing from the exported translation.</p>' +
    '<p style="margin:0 0 4px;"><b>Remove them in Word before you continue:</b></p>' +
    '<ul style="margin:0 0 8px; padding-left:18px;">' +
    '<li>Right-click the control (or press <b>Ctrl+A</b> to select the whole text first) and choose ' +
    '<b>Remove Content Control</b>.</li>' +
    '<li>To see them clearly, turn on <b>Design Mode</b> in the <b>Developer</b> tab. No Developer tab? ' +
    '<b>File &gt; Options &gt; Customize Ribbon</b> &gt; tick <b>Developer</b>.</li>' +
    '</ul>';
}
