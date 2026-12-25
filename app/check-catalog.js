/**
 * check-catalog.js - Every check the app offers: its label, its explanation (the tooltip), its group in the
 * Checks panel and the category it is reported under (the categories of the UN check-list).
 *
 * The explanations of the checks that come from COMeT's Final Check are COMeT's own (final-check-panel.html),
 * without what only COMeT does (Fix buttons, Transformations, eLUNa).
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

export const CHECKS = {
  numbers: { label: 'Figures', category: 'Numbers',
    tip: 'Every figure of the original must appear in the translation, with the conversions to Spanish applied: separators (EN 1,000.5 = FR/RU/AR 1 000,5 = ES 1.000,5), magnitudes (billion = mil millones, trillion = billon, FR milliard, RU mlrd, ZH wan / yi, AR milyar), and, for an English original, spelled-out numbers and times. Reports figures missing from the translation: a changed value, a transposed digit, a lost magnitude. It also names the figure that CHANGED (12 against 21, a small number written in letters against another, a month, a day of the week (with what the calendar says of the date), "paragraph 6" against "p\u00e1rrafo 66") and an amount with the same digits and another value: \u20ac2.977 million written "2.977 millones de euros" is a thousand times more.' },
  numformat: { label: 'Number format', category: 'Numbers',
    tip: 'Checks the Spanish number format of figures present in the target: thousands separator (1,234\u21921.234), decimal comma (3.5\u21923,5), 24-hour times (3 p.m.\u219215.00 horas), ordinals without a period and with the right raised letters (23.er\u219223er; 21\u00ba\u219221er; 11er\u219211\u00ba) percentages (4%\u21924 %) and composed references whose halves match but whose spacing does not (source "IV.VI", target "IV. VI"). A numbering label is NOT a decimal: a heading or a numbered paragraph that opens with the same "14.2" on both sides keeps its period' },
  currency: { label: 'Currency', category: 'Numbers',
    tip: 'English writes money with the symbol in front and the magnitude in English ("$266.5 million"); Spanish writes the currency out after the figure ("266,5 millones de d\u00f3lares"), and an English billion becomes thousands of millions ("$266.5 billion" -> "266.500 millones de d\u00f3lares"). Reports an amount the target still writes the English way. Accounting parentheses, which mark a negative amount, are kept.' },
  numstyle: { label: 'Number style (1-10)', category: 'Numbers',
    tip: 'Spanish house style in the target: numbers 1-10 (cardinal or ordinal) written out in words, 11+ in figures. Only in segments with real text. The UN exceptions are excluded: agenda items (tema 7), ages (ni\u00f1os de 7 a\u00f1os), degrees and coordinates (4\u00b0 de latitud, 3 \u00b0C, 15\' 30"), clock times (a las 4.00 horas), weights and measures (9 kg, 2 metros), series, articles, sections, pages and paragraphs (art\u00edculo 4, p\u00e1rrafo 6), sums of money (4 chelines, 5 francos), rates, percentages, proportions and arithmetic (1 %, de 5 a 1, dividido por 4), voting results (por 25 votos contra 1), plus dates, decimals, thousands with a space (9 608), ranges and numbers inside a URL. Reference numbers now include the words that CLASSIFY instead of counting: nivel, grado, estadio, fase, categoria, tipo, clase, variante, modelo, etapa, ciclo, ronda, turno, prioridad, opcion, escenario, hipotesis, grupo, pilar, banda, tramo, planta and piso, with their English equivalents ("Nivel 1" stays in figures; "5 grados" is still a quantity, because the word must come BEFORE the number).' },
  dates: { label: 'Date format', category: 'Dates & ordinals',
    tip: 'Dates still written the English way in the target: an English month name ("12 March 2025"), the English order ("marzo 12, 2025"), a missing "de" ("12 marzo 2025") or a month with a capital inside a date ("12 de Marzo de 2025"). Every rule needs a day or a year beside the month, so an ordinary sentence about the month of March, and a proper name like "Plaza de Mayo", are left alone.' },
  ordsigns: { label: 'Ordinal indicators (\u00ba, \u00aa)', category: 'Dates & ordinals',
    tip: 'A Spanish ordinal written with a character that only looks like the indicator: the degree sign (1\u00b0 instead of 1\u00ba), a ring or a modifier letter. A raised letter o / a (superscript formatting) is accepted, as the indicator is, but a translation that mixes the two ways is shown where it departs from the one it uses most. A real degree (an original that has degrees there, 25 \u00b0C, 4\u00b0 de latitud) is left alone.' },
  romans: { label: 'Roman numerals', category: 'Dates & ordinals',
    tip: 'Roman numerals of the original (Article II, annex IV, Part III, chapter XII) missing from the aligned paragraph of the translation. A single letter (I, V, X) counts only after a reference word (annex, article, chapter, part...), so the English pronoun "I" is never read as a numeral. Paragraph labels are left to Numbering labels.' },
  sequence: { label: 'Numbering sequence', category: 'Numbering',
    tip: 'Inside EACH document, the sequence of its labels: sections (I, II...), subsections (A, B...), numbered paragraphs (1, 2...) and subparagraphs ((a), (b)...), automatic numbering included. A label skipped, repeated or out of order is reported, in the translation as an error and in the ORIGINAL as a warning (the original is not assumed to be right). A restart at 1 or a (an annex, a new list) is not reported.' },
  anchors: { label: 'Numbering labels', category: 'Numbering',
    tip: 'Compares the leading paragraph numbers, roman numerals and letter labels of aligned paragraphs (e.g. XIII vs XII, or 95 vs 94): a symptom of an added or omitted item.' },
  subsections: { label: 'Sections & subsections', category: 'Numbering',
    tip: 'Section labels and references that must come across unchanged. (1) English encloses a subsection marker in a full pair of parentheses ("notes 2 (g)") and Spanish keeps only the closing one ("notas 2 g)"): a marker that kept the English parentheses is reported, only when the source writes it the same way, and figures are protected (a text with no words, a parenthesised figure in a table, a numeric marker without a reference context). (2) A paragraph label ("F.", "IV.", "a)", or the automatic numbering) on one side only, or of another kind; a label written twice. (3) A letter lost, added or changed after a figure or numeral ("27.F" -> "27"). (4) A section, chapter, part, annex, article, volume, table or figure ("chap. VIII", "annex I", "sect. B") changed or missing. (5) Subparagraph markers that differ: (a), (b), (c) against a), c), c).' },
  paragraphs: { label: 'Missing / added paragraphs', category: 'Structure',
    tip: 'BOTH directions. A source paragraph with no recognizable counterpart in the target: a candidate omission. And a TARGET paragraph with no counterpart in the source: text added in translation, a paragraph translated twice, or something pasted in by mistake (a warning, since an addition is sometimes deliberate). The two files may be laid out differently: paragraphs split or joined are compared together, and where nothing can be paired on either side one finding says to compare by hand. Empty paragraphs are formatting and are never reported.' },
  sentences: { label: 'Missing / added sentences', category: 'Structure',
    tip: 'A paragraph that IS translated but whose sentence count does not add up: fewer sentences and unusually short (a sentence dropped inside an otherwise correct paragraph), or MORE sentences and unusually long (a sentence added or translated twice). Both need the length and the count to agree, so an ordinary split of one long sentence stays quiet. And a paragraph much shorter than this document\u2019s translations usually are, whatever its sentences: text may be missing.' },
  footnotes: { label: 'Footnotes', category: 'Structure',
    tip: 'Footnotes and endnotes: a note present in the source with no counterpart in the target, a different number of notes, footnote indicators piled together, and an indicator left at the end of a sentence where the source hangs it off a word in the middle. Also the notes of a TABLE: a raised letter (a, b...) that calls a note of the original and is missing in the table of the translation.' },
  tables: { label: 'Tables & cells', category: 'Structure',
    tip: 'Tables: a row with no counterpart on the other side (an entirely empty spacer row is ignored), a row whose cell count differs, a different number of tables, and rows in another order (a list in alphabetical order in each language). A row of one file split into several in the other is not reported when its text is there.' },
  listorder: { label: 'List order', category: 'Numbering',
    tip: 'An enumeration the original gives in alphabetical order (entities, countries...) whose translation is not in Spanish alphabetical order (articles aside: \u201cla Argentina\u201d under A).' },
  docsymbols: { label: 'UN document symbols', category: 'Document symbols',
    tip: 'Every UN document symbol of the original (S/2026/208, A/RES/79/1, S/RES/2701 (2023), E/CN.6/2025/L.1, ST/AI/2019/1...) must appear in the aligned paragraph of the translation exactly, byte for byte: a transposed digit, a changed organ code, a truncated symbol, a blank added inside ("A/ 79/306") or a symbol missing is an error; a symbol only the translation cites is a warning. Figures, tables, text boxes and footnotes are included.' },
  symlinks: { label: 'Links to UN documents', category: 'Document symbols',
    tip: 'Hyperlinks that open a UN document (undocs.org, docs.un.org, documents.un.org): a link whose address is not the symbol its own text cites, an original link whose counterpart in the translation opens another document or is missing, and a link of the Spanish text that opens another language version (/en/ instead of /es/).' },
  masthead: { label: 'Title page & corner symbol', category: 'Title page',
    tip: 'The title page (the masthead in the first-page header, plus the body before the first numbered paragraph): the symbol in the corner must be identical, and repeated identically in the page headers; the date, the distribution (General, Limited, Restricted) and the "Original:" language must match the original; the organ (Asamblea General, Consejo de Seguridad, Consejo Econ\u00f3mico y Social) must be named; the asterisks of the masthead notes must be there.' },
  hyperlinks: { label: 'Hyperlinks', category: 'Hyperlinks',
    tip: 'A web link of the source whose address the aligned target paragraph has neither as a link nor written out: typically a cited title kept in English that lost its link. Not reported when the address is written as plain text or when the target links that paragraph to another address instead (the Spanish version of the same site).' },
  linktable: { label: 'Link table', category: 'Hyperlinks',
    tip: 'Only with a link table loaded (tab Links): a link of the translation that opens another address than the one the table gives for that link of the original. Without a table it reports nothing.' },
  symbols: { label: 'Symbols', category: 'Signs',
    tip: 'A sign of the original (\u2265, \u2264, \u00b1, \u2260, \u2248, arrows, ticks, crosses and boxes, including the ones inserted in Word with Insert > Symbol) that the translation does not have as many times, or one the translation has and the original does not: "\u2265 5" written "\u2264 5", or a sign lost when the sentence was rewritten. One card per paragraph, with every sign that differs. Bullets, the degree, per cent and currency signs are left to the other checks.' },
  reflists: { label: 'Reference lists', category: 'Names',
    tip: 'The lists loaded under Reference lists (country names, programme items, titles...): a term of the original must come out in the aligned paragraph as the Spanish form the list gives, and a form the list marks as wrong is reported wherever it is in the translation. Matching ignores capitals; accents count.' },
  sanctions: { label: 'Sanctions list names', category: 'Names',
    tip: 'A person or entity of a United Nations sanctions list, named with its reference number (LYi.026, QDe.159...): the reference must be in the aligned paragraph of the translation, and, for an English or French original, the name exactly as the original writes it, since the spelling of the list is not translated.' },
  untranslated: { label: 'Untranslated text', category: 'Untranslated text',
    tip: 'Text left in English. Two things: a target paragraph that is WORD FOR WORD the source (five words or more, so a name, an acronym or a reference is never reported), and a Spanish paragraph carrying three or more English function words that cannot be Spanish (the, and, of, which, shall...). Text inside quotation marks is not counted, so a quoted English title does not trip it.' },
  doubled: { label: 'Doubled words', category: 'Text',
    tip: 'The same word typed twice in a row in the target ("de de", "que que"). Case-sensitive on purpose: "el Estado Parte parte de" is two different words, and matching it case-insensitively would report the commonest phrase in the corpus. Reduplicated proper names ("Pago Pago") are not reported either.' },
  brackets: { label: 'Unclosed brackets / quotes', category: 'Text',
    tip: 'Brackets and quotation marks never closed. Only ever an UNCLOSED opener, never a stray closer, because Spanish UN style writes subsection markers with the closing parenthesis alone ("notas 2 g)"). Quotation marks are anchored on the source, so a quotation running across several paragraphs is not reported. It also flags a Spanish question or exclamation that closes with "?" or "!" but never opens with "\u00bf" or "\u00a1".' },
  spacing: { label: 'Spacing & punctuation', category: 'Text',
    tip: 'Spacing around punctuation in the target: two sentences run together ("del informe.El Comit\u00e9"), a comma, semicolon or colon glued to the next word, a space written BEFORE a punctuation mark, and double spaces. The exceptions are what make it usable: document symbols (A/RES/70/1, E/CN.4/2005/10), URLs, e-mail addresses and file names are protected whole, figures (1.234, 3,5, 12:30) are never touched, and a capitalized abbreviation (EE.UU., IV.VI) is recognized as such.' },
  samesrc: { label: 'Same source, different translation', category: 'Consistency',
    tip: 'The same original sentence translated in two different ways in the document. One finding for each version that is not the most used, at its first place. The finding lists every version with how many times it appears, how it differs from the main one (word by word). A difference of capitals, punctuation or blanks is not reported, and neither are originals of fewer than three words (headings, table cells).' },
  sametgt: { label: 'Same translation, different source', category: 'Consistency',
    tip: 'The same translation used for two different original sentences: often a sentence copied over another, or an original that lost a clause. One finding for each different original after the most used; the card lists every original with how many times it appears, how it differs from the main one (word by word). Translations of fewer than four words are not reported.' }
};

export const GROUPS = [
  { name: 'Figures, dates and numbering', checks: ['numbers', 'numformat', 'currency', 'numstyle', 'dates', 'ordsigns', 'romans', 'sequence', 'anchors', 'subsections'] },
  { name: 'Structure', checks: ['paragraphs', 'sentences', 'footnotes', 'tables', 'listorder'] },
  { name: 'Symbols, links and title page', checks: ['docsymbols', 'symlinks', 'masthead', 'hyperlinks', 'linktable', 'symbols'] },
  { name: 'Names and reference lists', checks: ['reflists', 'sanctions'] },
  { name: 'Text of the translation', checks: ['untranslated', 'doubled', 'brackets', 'spacing'] },
  { name: 'Consistency', checks: ['samesrc', 'sametgt'] }
];

/** Checks whose findings go into the symbol + number audit log. */
export const AUDIT_CHECKS = ['numbers', 'numformat', 'currency', 'docsymbols', 'symlinks', 'masthead', 'romans', 'ordsigns', 'sanctions'];
