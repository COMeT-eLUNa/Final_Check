/**
 * drop.js - Files dragged onto the app. ONE place answers the browser, for the whole page.
 *
 * Until 0.13.1 two did: the preview said "copy" and then the page, to which the same event goes up, said "none". The
 * last word wins, so the browser refused every file. A drop event made up by a test does not show it, because the
 * browser is not asked: see tests/README.md.
 *
 * ASCII ONLY: non-ASCII characters are written as \uXXXX escapes.
 */

const _hasFiles = (dt) => !!dt && [...(dt.types || [])].includes('Files');

/** What to answer to a drag: "copy", or "link" when its source allows no copy. Never "move": the source could delete the file. */
export function dropEffectFor(allowed) {
  return /^link/.test(allowed || '') && allowed !== 'copyLink' ? 'link' : 'copy';
}

/**
 * @param {Object} o
 * @param {Window} o.win
 * @param {Array<{ side, el }>} o.panes   the previews
 * @param {(side: string|null, files: File[]) => void} o.onFiles   side: the preview under the pointer, or null
 * @param {number} [o.idle]   ms without a sign of the drag after which nothing is marked
 */
export function wireDrops({ win, panes, onFiles, idle = 1000 }) {
  const paneOf = (target) => panes.find(p => target && p.el.contains(target)) || null;
  let timer = 0;
  // A drag over the page repeats itself all the time, and one cancelled does not always say so: silence ends it.
  const mark = (pane) => {
    clearTimeout(timer);
    for (const p of panes) p.el.classList.toggle('over', p === pane);
    if (pane) timer = setTimeout(() => mark(null), idle);
  };
  const over = (e) => {
    if (!_hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dropEffectFor(e.dataTransfer.effectAllowed);
    mark(paneOf(e.target));
  };
  win.addEventListener('dragenter', over);
  win.addEventListener('dragover', over);
  // Out of the window: there is nothing under the pointer.
  win.addEventListener('dragleave', (e) => { if (!e.relatedTarget) mark(null); });
  win.addEventListener('drop', (e) => {
    mark(null);
    if (!_hasFiles(e.dataTransfer)) return;
    // Wherever it falls, the browser must not open the file (and leave the app).
    e.preventDefault();
    const pane = paneOf(e.target);
    onFiles(pane ? pane.side : null, [...(e.dataTransfer.files || [])]);
  });
}
