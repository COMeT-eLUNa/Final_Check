# Tests

Plain Node (18 or later), no dependencies:

    node tests/run-all.mjs

Each `*.test.mjs` runs in its own process. `lib/harness.mjs` gives `check()` (an assertion) and `snap()`
(a snapshot in `tests/snapshots/`, re-recorded with `--update`).

- `ascii.test.mjs` - every file of the app is ASCII (libs/ excepted).
- `source-lang.test.mjs` - the language of the original: detection, figures, labels, lengths, words left behind.
- `un-checks.test.mjs` - the checks the app adds, on small hand-made documents, and HYPERLINK field codes.

The parsing of real .docx files needs a browser (DOMParser): it is tried in Chromium on published documents,
which are never committed to this public repository.
