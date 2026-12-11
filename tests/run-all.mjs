/**
 * COMeT - runs every tests/*.test.mjs, each in its own Node process (so a test that replaces a
 * module's function never affects another), and exits with 1 if any of them failed.
 *
 *   node tests/run-all.mjs            compare with the recorded snapshots
 *   node tests/run-all.mjs --update   record the snapshots again (then review their diff)
 *
 * No dependencies: plain Node (18 or later).
 */

import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const dir = dirname(fileURLToPath(import.meta.url));
const extra = process.argv.slice(2);
const files = readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort();

let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [join(dir, f), ...extra], { stdio: 'inherit' });
  if (r.status !== 0) { bad++; console.log('  -> ' + f + ' FAILED (exit ' + r.status + ')'); }
}
console.log('\n' + files.length + ' test file(s), ' + (files.length - bad) + ' passed, ' + bad + ' failed');
process.exitCode = bad ? 1 : 0;
