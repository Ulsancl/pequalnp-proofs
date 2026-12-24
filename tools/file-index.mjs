import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '..');

export function indexSnapshot(cwd = root) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const commit = git('rev-parse', '--verify', 'HEAD').trim();
  const files = git('ls-tree', '-rz', '--name-only', commit).split('\0').filter(Boolean);
  return { commit, files };
}

export function renderIndex(data) {
  const template = readFileSync(new URL('./file-index.template.html', import.meta.url), 'utf8');
  // A file name can contain markup, line breaks and replacement patterns.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return template.replace('<!-- FILE_INDEX -->', () => json);
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  const snapshot = indexSnapshot();
  const result = renderIndex(snapshot);
  const target = join(root, `file-index-${snapshot.commit.slice(0, 10)}.html`);
  if (process.argv.includes('--stdout')) {
    process.stdout.write(result);
  } else {
    try {
      writeFileSync(target, result, { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST' || readFileSync(target, 'utf8') !== result) throw error;
    }
    console.log(`Indexed ${snapshot.files.length} tracked files. Open ${target} in a browser.`);
  }
}
