# Final Check

Quality checks of a United Nations document and its Spanish translation, in the browser.

Final Check compares an original (English by default; French, Russian, Chinese or Arabic too) with its
Spanish translation, both as `.docx`, and lists every finding in one table: figures and number formats,
dates and ordinals, Roman numerals, numbering sequences, structure (paragraphs, footnotes, tables),
document symbols and their links, the title page and masthead, reference lists (country names,
programme items...), untranslated text, spacing, consistency. It only checks: it never changes the
files. Everything runs in the browser; no document is sent anywhere.

## Use

1. Open https://comet-eluna.github.io/Final_Check/ (Chrome or Edge; "Install" from the address bar
   makes it an app that also opens offline).
2. Drop the original on the left preview and the translation on the right one (or both files at once
   on either side; or use Open...).
3. Click **Analyze**. Click a finding to see both paragraphs; export the report as Excel or HTML.

**Checks** chooses the checks to run; **Reference lists** loads lists of terms to check against.

## Origin

The engine (`modules/final-check/`, `core/`, `services/`) is a copy of the Final Check module of COMeT
(commit `fa534c9`). Changes made here are marked with `Final_Check:` comments so they can be carried
back to COMeT. See `CLAUDE.md`.
