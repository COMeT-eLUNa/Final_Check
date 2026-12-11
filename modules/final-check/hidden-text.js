/**
 * hidden-text.js - HIDDEN TEXT (Word's "Hidden" font effect, w:vanish) in Final Check (user's request,
 * 2026-11-16). Word neither shows nor prints it, and eLUNa does not offer it for translation, but the reader
 * used to take it as ordinary text: the preview showed it like any other, Analyze compared it (a hidden figure
 * reported as missing in the other file) and the eLUNa link looked for segments in a text eLUNa never had.
 *
 * The paragraph's TEXT keeps it (docx-model.js: the export projects every w:t, so text and XML must agree,
 * and the reviewer can still correct it); the preview draws it faded with a dotted underline, as Word does
 * when hidden text is shown; and Analyze and the eLUNa link read a copy of the model where every hidden
 * character is a ZERO-WIDTH SPACE: the same length, so every offset, span and highlight stays where it is.
 *
 * ASCII ONLY.
 */

const ZW = '\u200b';

/** Whether a model has hidden text anywhere. */
export function hasHiddenText(model) {
  return !!(model && Array.isArray(model.paras) &&
    model.paras.some(p => p && Array.isArray(p.runs) && p.runs.some(r => r && r.hidden && r.t)));
}

/**
 * The model as Analyze and the eLUNa link must read it: the same object when it has no hidden text; else a
 * shallow copy whose paragraphs with hidden runs have those characters as zero-width spaces. A paragraph whose
 * runs no longer spell its text (a correction rebuilt it) is left as it is.
 */
export function maskHiddenText(model) {
  if (!hasHiddenText(model)) return model;
  const paras = model.paras.map(p => {
    const runs = p && p.runs;
    if (!Array.isArray(runs) || !runs.some(r => r && r.hidden && r.t)) return p;
    if (runs.map(r => (r && r.t) || '').join('') !== (p.text || '')) return p;
    return { ...p, text: runs.map(r => (r.hidden && r.t) ? ZW.repeat(r.t.length) : (r.t || '')).join('') };
  });
  return { ...model, paras };
}
