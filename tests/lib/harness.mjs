/**
 * COMeT - minimal test harness for the Node tests (no dependencies).
 *
 * check(name, cond, detail)   a plain assertion.
 * snap(key, value)            a SNAPSHOT: the value is compared with the one recorded in
 *                             tests/snapshots/<suite>.json. Run with --update to (re)write the file;
 *                             then review the diff of the snapshot before committing it. A snapshot
 *                             records what the code does TODAY, so a refactoring that must not change
 *                             behaviour has to leave every snapshot as it is.
 * finish()                    prints the summary and sets the exit code (1 when anything failed).
 *
 * Snapshots are written as ASCII JSON (every non-ASCII character as \uXXXX), like every file of
 * the repo, and compared by value: the order of an object's keys does not matter, the order of
 * an array's items does.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_DIR = join(TESTS_DIR, '..');
export const UPDATE = process.argv.includes('--update');

let _suite = 'tests';
let _passed = 0;
let _failed = 0;
const _snaps = new Map();

/** Names the suite: its snapshots go to tests/snapshots/<name>.json. */
export function suite(name) {
  _suite = String(name || 'tests');
  console.log('\n== ' + _suite);
}

/** JSON with every character above 0x7E written as \uXXXX (the repo is ASCII-only). */
export function asciiJson(value) {
  return JSON.stringify(value, null, 1)
    .replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** A fixture of tests/fixtures, parsed. */
export function fixture(name) {
  return JSON.parse(readFileSync(join(TESTS_DIR, 'fixtures', name), 'utf8'));
}

function _short(v) {
  let s;
  try { s = JSON.stringify(v); } catch (_) { s = String(v); }
  if (s === undefined) s = String(v);
  return s.length > 300 ? s.slice(0, 300) + '...' : s;
}

/**
 * The first place where a and b differ, as a path ("pieces[0].ref.pos"), or '' when they are
 * equal. Object keys in any order; array items in order.
 */
export function firstDifference(a, b, path) {
  const p = path || '(root)';
  if (a === b) return '';
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return '';
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return p + ': ' + _short(a) + ' != ' + _short(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return p + ': array vs object';
  if (Array.isArray(a)) {
    if (a.length !== b.length) return p + ': length ' + a.length + ' != ' + b.length;
    for (let i = 0; i < a.length; i++) {
      const d = firstDifference(a[i], b[i], p + '[' + i + ']');
      if (d) return d;
    }
    return '';
  }
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k)) return p + '.' + k + ': missing on the right';
  for (const k of kb) if (!Object.prototype.hasOwnProperty.call(a, k)) return p + '.' + k + ': missing on the left';
  for (const k of ka) {
    const d = firstDifference(a[k], b[k], p + '.' + k);
    if (d) return d;
  }
  return '';
}

export function check(name, cond, detail) {
  if (cond) {
    _passed++;
  } else {
    _failed++;
    console.log('  FAIL ' + name + (detail ? '\n       ' + detail : ''));
  }
}

/**
 * Records `value` under `key` for this suite's snapshot. Values go through JSON (Maps and Sets
 * must be turned into arrays by the caller; functions and undefined are dropped).
 */
export function snap(key, value) {
  if (_snaps.has(key)) throw new Error('Duplicate snapshot key: ' + key);
  _snaps.set(key, JSON.parse(JSON.stringify(value === undefined ? null : value)));
}

function _snapshotFile() {
  return join(TESTS_DIR, 'snapshots', basename(_suite) + '.json');
}

function _settleSnapshots() {
  if (!_snaps.size) return;
  const file = _snapshotFile();
  const now = Object.fromEntries(_snaps);
  if (UPDATE) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, asciiJson(now) + '\n');
    console.log('  snapshot written: tests/snapshots/' + basename(file) + ' (' + _snaps.size + ' entries)');
    return;
  }
  if (!existsSync(file)) {
    check('snapshot file exists', false, 'tests/snapshots/' + basename(file) + ' is missing: run with --update first');
    return;
  }
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  for (const [key, value] of _snaps) {
    if (!Object.prototype.hasOwnProperty.call(stored, key)) {
      check('snapshot ' + key, false, 'not recorded yet: run with --update and review it');
      continue;
    }
    const d = firstDifference(stored[key], value);
    check('snapshot ' + key, !d, d ? 'recorded vs now differ at ' + d : '');
  }
  for (const key of Object.keys(stored)) {
    if (!_snaps.has(key)) check('snapshot ' + key, false, 'recorded but no longer produced');
  }
}

export function finish() {
  _settleSnapshots();
  console.log('  ' + _passed + ' passed, ' + _failed + ' failed');
  process.exitCode = _failed ? 1 : 0;
}
