import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFiles, browserMatrix } from './ci-browser-plan.mjs';

test('the full browser matrix covers every discovered acceptance script exactly once', () => {
  const files = browserFiles();
  const assigned = browserMatrix('full').include.flatMap(group => group.files);
  assert.equal(new Set(assigned).size, assigned.length);
  assert.deepEqual(assigned.toSorted(), files.toSorted());
  assert.equal(browserMatrix('full').include.length, 4);
  assert.ok(files.includes('server/test/mobile-layout-browser.mjs'));
  assert.ok(files.includes('mobile/scripts/test-hosting-policy.mjs'));
});

test('new browser scripts automatically enter the full matrix', () => {
  const files = [...browserFiles(), 'server/test/new-feature-browser.mjs'];
  assert.ok(browserMatrix('full', files).include.flatMap(group => group.files).includes(files.at(-1)));
  assert.deepEqual(browserMatrix('full', files), browserMatrix('full', files.toReversed()));
});

test('the local smoke matrix retains collection, pairing, persistence and native policy checks', () => {
  const files = browserMatrix('smoke').include.flatMap(group => group.files);
  for (const name of ['extension', 'account-refresh', 'popup-refresh', 'hide-disconnected', 'card-disconnect', 'card-settings', 'pairing', 'mobile-layout']) {
    assert.ok(files.includes(`server/test/${name}-browser.mjs`));
  }
  assert.ok(files.includes('mobile/scripts/test-hosting-policy.mjs'));
  assert.equal(browserMatrix('smoke').include.length, 2);
  assert.throws(() => browserMatrix('invalid'), /Choose smoke or full/);
});
