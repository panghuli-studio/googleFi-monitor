import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('native previews start at a local absolute path without an embedded server', () => {
  const config = JSON.parse(readFileSync(new URL('./capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(config.server.url, undefined);
  assert.equal(new URL(`https://localhost${config.server.appStartPath}`).hostname, 'localhost');
  assert.equal(config.server.appStartPath, '/connect.html');
});

test('native connection failures return to the bundled server selection page', () => {
  const config = JSON.parse(readFileSync(new URL('./capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(config.server.errorPath, 'connect.html');
});
