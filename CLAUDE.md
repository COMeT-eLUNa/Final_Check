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
- `index.html` + `app/app.js` (orchestrator: files dropped on the previews, analysis, findings table, links, inventory,
  audit log, previews, keys), `app/check-catalog.js` (checks, groups, tooltips), `app/reflists.js` (reference lists from
  xlsx/csv/txt), `app/countries.js` (built-in Member States list, on unless localStorage `fc_builtin_countries` = '0'),
  `app/pdf-pages.js` (optional PDF of the original -> page column; pdf.js in `libs/pdfjs`), `app/export.js` (Excel / HTML /
  link table), `app/store.js` (IndexedDB).
- `app/links.js` (pure) + `app/links-panel.js`: the tab Links. **An address is NEVER guessed** (user's rule): the Spanish one
  comes only from the link table imported; an EMPTY cell in it means "the same", and a link the translation already has is
  then left alone, as in COMeT. The check `linktable` is the app's own. A web page cannot test whether other sites answer
  (CORS): that is COMeT's "Check links", do not try it here.
- `app/memory.js`: dismissed findings and link table per document (known by its ORIGINAL's text; IndexedDB key "memory",
  60 documents). A finding's signature is what it says + the text of its two paragraphs, never their numbers.
- `app/wording.js`: the engine's messages name COMeT's tools (Transformations, FIX, Sort A-Z, Ignore); they are reworded
  here, never in the shared files. `tests/app-links.test.mjs` fails when a new message has no rule.
- Analysis: `maskHiddenText` -> `prepareAnalysis` -> `analysisStaged` (`modules/final-check/analysis.js`) -> disabled checks
  taken out -> link table. An analysis whose files changed meanwhile is dropped.
- Not in the app (they depend on COMeT's transformations): `formatting`, `fmtlists`, the corrections.

## The engine is COMeT's, byte for byte
`COMeT-eLUNa/COMeT_productividad` holds THE SAME FILES at the same paths; a change goes into BOTH repositories (one PR in
each) and is measured on real documents before: in `modules/final-check/` analysis, align, align-extra, changed, checks,
consistency, docx-model, export-verify, hidden-text, link-card, link-table, list-sort, note-calls, preview-renderer,
source-lang, sym-chars, un-checks; every file of `core/`; `services/srx-segmenter.js`; `utils/docx-content-controls.js`;
`tests/` analysis, un-checks, align-extra, list-sort, consistency. To see whether they drifted: `cmp` each pair. They
never use `chrome.*` directly. `tests/link-table.test.mjs` is COMeT's without its Transformations part.
