/**
 * sw.js - Service worker of the Final Check app: lets it be installed and open without a connection.
 *
 * NETWORK FIRST: while online every file comes fresh from the site, so a new version is used as soon as it
 * is published (no stale copy); the cache is only the fallback when offline. Raise CACHE with every
 * release (it matches APP_VERSION in app/version.js) so old copies are thrown away.
 *
 * ASCII ONLY.
 */

const CACHE = 'final-check-0.13.4';

const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'app/app.css', 'app/preview.css', 'app/app.js', 'app/check-catalog.js', 'app/export.js', 'app/reflists.js',
  'app/store.js', 'app/memory.js', 'app/links.js', 'app/links-panel.js', 'app/wording.js', 'app/risk-areas.js', 'app/drop.js', 'app/version.js', 'app/countries.js', 'app/pdf-pages.js', 'libs/pdfjs/pdf.min.mjs', 'libs/pdfjs/pdf.worker.min.mjs', 'libs/jszip.min.js', 'libs/xlsx.mini.min.js',
  'modules/final-check/analysis.js', 'modules/final-check/align-extra.js', 'modules/final-check/changed.js', 'modules/final-check/table-notes.js', 'modules/final-check/reading-order.js',
  'modules/final-check/link-card.js', 'modules/final-check/link-table.js', 'utils/docx-content-controls.js',
  'modules/final-check/align.js', 'modules/final-check/checks.js', 'modules/final-check/consistency.js',
  'modules/final-check/docx-model.js', 'modules/final-check/export-verify.js', 'modules/final-check/hidden-text.js',
  'modules/final-check/list-sort.js', 'modules/final-check/note-calls.js', 'modules/final-check/preview-renderer.js',
  'modules/final-check/source-lang.js', 'modules/final-check/sym-chars.js', 'modules/final-check/un-checks.js',
  'core/currency-es.js', 'core/number-format-es.js', 'core/number-style-es.js', 'core/number-words.js',
  'core/section-refs.js', 'core/subsection-marks-es.js', 'core/url-spans.js', 'services/srx-segmenter.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('final-check-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
