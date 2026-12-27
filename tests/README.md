# Tests

Plain Node (18 or later), no dependencies:

    node tests/run-all.mjs

Each `*.test.mjs` runs in its own process. `lib/harness.mjs` gives `check()` (an assertion) and `snap()`
(a snapshot in `tests/snapshots/`, re-recorded with `--update`).

- `ascii.test.mjs` - every file of the app is ASCII (libs/ excepted).
- `source-lang.test.mjs` - the language of the original: detection, figures, labels, lengths, words left behind.
- `app-lists`, `app-links` - what only the app has: reference lists, the tab Links, what is remembered, the wording.
- `reading-order` - files laid out differently: split and joined rows and paragraphs, and the omissions among them.
- `drop` - files dragged onto the app: what the browser is told. In a real browser, test it with DevTools' own
  `Input.dispatchDragEvent` (dragEnter, dragOver, drop, with `files`): a drop event made by hand skips the refusal.
- `risk-areas` - the tab High-risk areas: the area of each finding and what an area with none says.
- `trial-round` - what the trial round corrected in the app, not yet in COMeT.
- `analysis`, `un-checks`, `align-extra`, `consistency`, `list-sort`, `link-table` - the engine: the same tests as COMeT.

The parsing of real .docx files needs a browser (DOMParser): it is tried in Chromium on published documents,
which are never committed to this public repository.
