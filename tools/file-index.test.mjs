import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexSnapshot, renderIndex } from './file-index.mjs';

function readSnapshot(html) {
  return JSON.parse(html.match(/<script type="application\/json" id="snapshot">([\s\S]*?)<\/script>/)[1]);
}

test('the snapshot contains tracked files and the resolved revision', () => {
  const data = indexSnapshot();
  assert.match(data.commit, /^[0-9a-f]{40,64}$/);
  assert.ok(data.files.includes('README.md'));
  assert.ok(data.files.includes('lean/lean-toolchain'));
  assert.equal(data.files.length, new Set(data.files).size);
  assert.deepEqual(readSnapshot(renderIndex(data)), data);
});

test('unusual names round-trip as data without terminating the JSON block', () => {
  const data = { commit: 'a'.repeat(40), files: [
    'path with spaces/안녕.md', 'multi\nline', '$& $1', '</script><script>test()</script>',
  ] };
  const html = renderIndex(data);
  assert.ok(!html.includes('<script>test()'));
  assert.deepEqual(readSnapshot(html), data);
});

test('empty trees and identical inputs are deterministic', () => {
  const empty = { commit: 'b'.repeat(40), files: [] };
  assert.deepEqual(readSnapshot(renderIndex(empty)), empty);
  assert.equal(renderIndex(empty), renderIndex(empty));
});
