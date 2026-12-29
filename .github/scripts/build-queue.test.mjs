import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const queue = fileURLToPath(new URL('../../tools/build.sh', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'build-slot-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const exe = join(dir, 'fake-lake');
  writeFileSync(exe, '#!/bin/sh\necho "$*" >> "$PEQUALNP_HOME/calls"\nif [ "$2" = hold ]; then exec sleep 20; fi\nexit 17\n', {mode: 0o755});
  const env = { ...process.env, PEQUALNP_HOME: dir, PEQUALNP_REAL_LAKE: exe, PEQUALNP_BUILD_SLOTS: '1' };
  return { dir, env, run: () => spawnSync(queue, ['sample'], { env, timeout: 4000 }) };
}

test('empty or ownerless legacy slots recover and propagate the command status', t => {
  const {dir, run} = fixture(t);
  const slot = join(dir, 'build-slots', '1');
  mkdirSync(slot, {recursive: true});
  assert.equal(run().status, 17);
  writeFileSync(join(slot, 'pid'), '2147483646\n');
  assert.equal(run().status, 17);
  assert.equal(readFileSync(join(dir, 'calls'), 'utf8'), 'build sample\nbuild sample\n');
});

test('one live holder excludes a second build and SIGKILL frees the lock', async t => {
  const {dir, env, run} = fixture(t);
  const calls = join(dir, 'calls');
  const first = spawn(queue, ['--lake', 'build', 'hold'], {env});
  t.after(() => first.kill('SIGKILL'));
  for (let i=0; i<200 && !existsSync(calls); i++) await wait(20);
  assert.equal(readFileSync(calls, 'utf8'), 'build hold\n');
  const blocked = spawnSync(queue, ['sample'], {env, timeout: 350, stdio: 'ignore'});
  assert.equal(blocked.error?.code, 'ETIMEDOUT');
  assert.equal(readFileSync(calls, 'utf8'), 'build hold\n');
  const exit = once(first, 'exit');
  first.kill('SIGKILL');
  await exit;
  assert.equal(run().status, 17);
});

test('a zero slot configuration fails instead of waiting indefinitely', t => {
  const {env,run} = fixture(t);
  env.PEQUALNP_BUILD_SLOTS = '0';
  assert.equal(run().status, 2);
});
