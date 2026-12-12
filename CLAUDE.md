# Final Check (PWA) - Project context for Claude Code

A stand-alone app that ONLY checks a pair of files: a UN original (.docx) and its Spanish translation
(.docx), and lists the findings in a table. It never edits the files (corrections are made by hand
outside the app). Built on the Final Check module of COMeT (`COMeT-eLUNa/COMeT_productividad`). Phase 1 is
a PWA on GitHub Pages (`main`, root): https://comet-eluna.github.io/Final_Check/ ; later it may become an
extension or a desktop app. Several colleagues use it.

The owner does not code. **Always answer in Spanish**, in plain terms.

## Rules
- Work on a branch, one focused PR per change. Read a file before editing it.
- **Vanilla JS ES modules, no build step.** Validate every JS change (`cp f.js /tmp/x.mjs && node --check /tmp/x.mjs`)
  and run `node tests/run-all.mjs`.
- **ASCII only** in code and UI strings (`\uXXXX` escapes); `libs/` is third-party and stays as it is.
- **Interface in English only**; every visible text starts with a capital letter.
- **Default pair EN -> ES.** The original's language is chosen by the user; the app may SUGGEST another
  (banner) but never switches by itself.
- **Every check can be switched off** (`app/check-catalog.js`, saved in localStorage `fc_checks`).
- **Never commit a document** (docx, pdf, xlsx) to this PUBLIC repo: test files live outside it.
- **Raise `APP_VERSION` (`app/version.js`) and `CACHE` (`sw.js`) together on every release**, and add any new
  file to `SHELL` in `sw.js`. Add one line to `VERSION.md` per change.
- Privacy: everything is local (IndexedDB "final-check", localStorage). No network calls with documents.

## Architecture
- `index.html` + `app/app.js` (orchestrator: files dropped on the previews, analysis, findings table,
  inventory, audit log, previews), `app/check-catalog.js` (checks, groups, tooltips), `app/reflists.js`
  (reference lists from xlsx/csv/txt), `app/countries.js` (built-in Member States list, on unless localStorage
  `fc_builtin_countries` = '0'), `app/pdf-pages.js` (optional PDF of the original -> page column; pdf.js in
  `libs/pdfjs`), `app/export.js` (Excel / HTML), `app/store.js` (IndexedDB).
- Engine copied from COMeT commit `fa534c9`, SAME PATHS: `modules/final-check/` (docx-model, align, checks,
  preview-renderer...), `core/`, `services/srx-segmenter.js`. New here: `modules/final-check/source-lang.js`
  (FR/RU/ZH/AR originals: figures, labels, untranslated words, lengths) and `modules/final-check/un-checks.js`
  (docsymbols, symlinks, masthead, romans, ordsigns, reflists, sequence, inventory, locator,
  `reconcileContainers` for layout tables).
- Analysis: `maskHiddenText` -> `alignModels` -> `reconcileContainers` -> `joinTableRows` -> `fillGaps` -> `runChecksStaged` (COMeT) +
  `runUnChecksStaged` (new) -> filters (disabled checks, running headers/footers, layout tables).
- Not ported (they depend on COMeT's transformations): `formatting`, `fmtlists`.

## Back-porting to COMeT
Every change to a copied file carries a `Final_Check:` comment. When one would help COMeT's Final Check
too, tell the user. Candidates so far: numbering counters per abstract list with lvlOverride/startOverride
(docx-model.js), HYPERLINK fields read as links (docx-model.js `_hyperlinkFieldUrl`), the small-number style judged
by the original (checks.js `_sourceFigures`), volumes/actions as reference words (number-format-es.js), sales numbers
in the run-together rule, labels ignored by the consistency check, `fillGaps`, `untranslatedPart`, `contentsParts`, `linkSpans`, `joinTableRows` (un-checks.js), empty paragraphs left out of the body DP, tables paired by DP and rows grouped by vMerge, a cell of one paragraph against several (align.js), characters typed in Symbol/Wingdings read as their signs (docx-model.js), the codes/times/billions/coordinates/goal numbers and figures grouped like the original left out of the number format and the tick forms as one sign, Arabic table notes against raised letters (checks.js), `effectiveLength`, `toEnNumerals`, `foreignLabel`, `reconcileContainers`, ignoring running
headers/footers, the new checks in un-checks.js. CARRIED TO COMeT on 2026-12-12 (COMeT PRs #786-#789): docx-model.js, align.js, source-lang.js, checks.js, consistency.js, number-format-es.js as they stand at Final_Check 0.11.0, and reconcileContainers / joinTableRows / joinedModel / placeOnCell / fillGaps / inRunningHeaderFooter (COMeT's `modules/final-check/align-extra.js`). A later change to those files is a new candidate. NOT carried: the checks of un-checks.js, untranslatedPart, contentsParts, layoutTables, the reflists. Loading JSZip uses `import.meta.url` instead of
`chrome.runtime.getURL` (docx-model.js, export-verify.js): do NOT carry that back.
