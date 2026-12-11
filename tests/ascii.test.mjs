/**
 * Final Check - every file of the app is ASCII (a non-ASCII character is written as \uXXXX); libs/ is
 * third-party and stays as it is. ASCII ONLY.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { suite, check, finish, REPO_DIR } from './lib/harness.mjs';

suite('ascii');

const SKIP = new Set(['libs', '.git', 'node_modules', 'icons']);
const EXT = /\.(js|mjs|css|html|md|json|webmanifest)$/;
function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (EXT.test(name)) out.push(p);
  }
  return out;
}
for (const f of walk(REPO_DIR, [])) {
  const text = readFileSync(f, 'utf8');
  const at = text.search(/[^\x00-\x7f]/);
  check(relative(REPO_DIR, f), at === -1, at === -1 ? '' : 'non-ASCII at offset ' + at + ': ' + JSON.stringify(text.slice(Math.max(0, at - 20), at + 5)));
}

finish();
