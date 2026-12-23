/**
 * wording.js - The engine's messages are COMeT's Final Check's, which also corrects (Fix, Sort A-Z, the Transformations
 * table) and has an "Ignore" switch. This app only checks and has "Dismiss": here its messages are said its way.
 * tests/wording.test.mjs reads the engine's files and fails when a message with one of COMeT's tools has no rule.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

const RULES = [
  [/\bUse Ignore\b/g, 'Dismiss it'],
  [/\buse Ignore\b/g, 'dismiss it'],
  [/ introduced by the eLUNa export\b/g, ''],
  [/: the Transformations tab offers to link it as in the source\./g, ', without the link.'],
  [/: choose the words of the translation that take it in the Transformations table\./g, ': link the words that translate it.'],
  [/ \(the "Footnote indicators vs punctuation" transformation\)/g, ''],
  [/ The places that could be worked out are suggested below\./g, ''],
  [/, so place them by hand: while you drag one, its place in the original lights up\./g, ': look at the original.'],
  [/\bDrag (it|them) to the right place/g, 'Move $1 to the right place'],
  [/ FIX writes it with the articles as they are; to change an article or the order, select the list and use Sort A\u2013Z\./g, ''],
  [/ Select the list and use Sort A\u2013Z \(no FIX here: ([^)]*)\)\./g, ' Mind $1.']
];

/** A message of the engine as this app says it. */
export function appWording(message) {
  let s = String(message || '');
  for (const [re, to] of RULES) s = s.replace(re, to);
  return s;
}
