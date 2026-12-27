/**
 * Final Check - files dragged onto the app (app/drop.js): what the browser is told at the end of each event, on a
 * preview and elsewhere. ASCII ONLY.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { suite, check, finish, REPO_DIR } from './lib/harness.mjs';
import { dropEffectFor, wireDrops } from '../app/drop.js';

suite('drop');

const pane = (name) => {
  const cls = new Set();
  return { name, cls, contains: (x) => x === name || String(x).startsWith(name + '/'), classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } } };
};
const on = {}, got = [];
const src = pane('src'), tgt = pane('tgt');
wireDrops({ win: { addEventListener: (t, f) => { (on[t] = on[t] || []).push(f); } }, panes: [{ side: 'src', el: src }, { side: 'tgt', el: tgt }], idle: 30, onFiles: (side, files) => got.push([side, files.map(f => f.name).join()]) });
function fire(type, target, o) {
  const e = Object.assign({ target, prevented: false, preventDefault() { this.prevented = true; }, dataTransfer: Object.assign({ types: ['Files'], files: [], effectAllowed: 'all', dropEffect: 'none' }, o && o.dt) }, o && o.ev);
  for (const f of on[type] || []) f(e);
  return e;
}
for (const where of ['src/p', 'tgt/p', 'header', 'results']) for (const type of ['dragenter', 'dragover']) {
  const e = fire(type, where);
  check(type + ' on ' + where + ': accepted', e.prevented && e.dataTransfer.dropEffect === 'copy', e.dataTransfer.dropEffect);
}
fire('dragover', 'src/p'); check('the preview under the pointer is marked', src.cls.has('over') && !tgt.cls.has('over'));
fire('dragover', 'tgt/p'); check('and only that one', !src.cls.has('over') && tgt.cls.has('over'));
fire('dragleave', 'tgt/p', { ev: { relatedTarget: 'tgt/q' } }); check('moving inside it changes nothing', tgt.cls.has('over'));
fire('dragleave', 'tgt/p', { ev: { relatedTarget: null } }); check('out of the window: no mark', !tgt.cls.has('over'));
fire('dragover', 'src/p');
const d = fire('drop', 'src/p', { dt: { files: [{ name: 'a.docx' }] } });
check('dropped on the original', d.prevented && got.pop().join('|') === 'src|a.docx' && !src.cls.has('over'));
fire('drop', 'tgt/p', { dt: { files: [{ name: 'b.docx' }] } }); check('dropped on the translation', got.pop().join('|') === 'tgt|b.docx');
fire('drop', 'header', { dt: { files: [{ name: 'a.docx' }, { name: 'b.docx' }] } }); check('dropped elsewhere', got.pop().join('|') === '|a.docx,b.docx');
fire('drop', 'src/p'); check('a drag that brings no file is said too', got.pop().join('|') === 'src|');
const t = fire('dragover', 'src/p', { dt: { types: ['text/plain'] } }); fire('drop', 'src/p', { dt: { types: ['text/plain'] } });
check('text dragged: not ours', !t.prevented && !got.length);
check('never "move"', ['all', 'uninitialized', 'copy', 'copyMove', 'copyLink', 'move'].every(x => dropEffectFor(x) === 'copy') && dropEffectFor('link') === 'link' && dropEffectFor('linkMove') === 'link');
fire('dragover', 'src/p');
await new Promise(r => setTimeout(r, 90));
check('a drag cancelled without a word: no mark', !src.cls.has('over'));
// Two answers to the same drag were the bug: only drop.js may answer.
for (const f of readdirSync(join(REPO_DIR, 'app')).filter(x => /\.js$/.test(x) && x !== 'drop.js')) check('no other answer: ' + f, !/dropEffect|'drag(?:over|enter)'/.test(readFileSync(join(REPO_DIR, 'app', f), 'utf8')));

finish();
