import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const helper = new URL('fastlane/release_config.rb', import.meta.url).pathname;

function ruby(source, input = {}) {
  const result = spawnSync('ruby', ['-rjson', '-r', helper, '-e', source], {
    cwd: root,
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result;
}

test('team and individual keys require different issuer configuration', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fi-release-'));
  const key = join(directory, 'key.p8');
  writeFileSync(key, 'test fixture, not a private key', { mode: 0o600 });
  const env = { ASC_API_KEY_ID: 'EXAMPLE1234', ASC_API_KEY_PATH: key };
  const script = 'puts ReleaseConfig.api_key_options(JSON.parse(STDIN.read)).to_json';
  try {
    const missingIssuer = ruby(script, { ...env, ASC_API_KEY_TYPE: 'team' });
    assert.notEqual(missingIssuer.status, 0);
    assert.match(missingIssuer.stderr, /Team keys require/);
    const issuer = '00000000-0000-0000-0000-000000000001';
    const team = ruby(script, { ...env, ASC_API_KEY_TYPE: 'team', ASC_API_ISSUER_ID: issuer });
    assert.equal(team.status, 0, team.stderr);
    assert.equal(JSON.parse(team.stdout).issuer_id, issuer);
    const individual = ruby(script, { ...env, ASC_API_KEY_TYPE: 'individual' });
    assert.equal(individual.status, 0, individual.stderr);
    assert.equal(JSON.parse(individual.stdout).issuer_id, null);
    assert.notEqual(ruby(script, { ...env, ASC_API_KEY_TYPE: 'individual', ASC_API_ISSUER_ID: issuer }).status, 0);
    assert.notEqual(ruby(script, env).status, 0);
    chmodSync(key, 0o644);
    const publicKeyFile = ruby(script, { ...env, ASC_API_KEY_TYPE: 'individual' });
    assert.notEqual(publicKeyFile.status, 0);
    assert.match(publicKeyFile.stderr, /Private key permissions/);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test('release identity is explicit and rejects shell arguments and default build numbers', () => {
  const script = 'e=JSON.parse(STDIN.read); puts [ReleaseConfig.version(e), ReleaseConfig.build_number(e)].to_json';
  const valid = ruby(script, { IOS_VERSION: '1.2.3', IOS_BUILD_NUMBER: '42' });
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout), ['1.2.3', '42']);
  for (const env of [{}, { IOS_VERSION: '1.0.0' }, { IOS_VERSION: '1.0.0 -x', IOS_BUILD_NUMBER: '1' },
    { IOS_VERSION: '1.0.0', IOS_BUILD_NUMBER: '0' }]) {
    assert.notEqual(ruby(script, env).status, 0);
  }
});

test('submitted, approved and missing versions cannot be changed by a release command', () => {
  const script = 's=JSON.parse(STDIN.read); v=s && Struct.new(:app_store_state,:version_string).new(s,"1.0.0"); ReleaseConfig.ensure_editable!(v)';
  for (const state of ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE', 'READY_FOR_DISTRIBUTION', null]) {
    assert.notEqual(ruby(script, state).status, 0, String(state));
  }
  for (const state of ['PREPARE_FOR_SUBMISSION', 'REJECTED', 'METADATA_REJECTED', 'DEVELOPER_REJECTED']) {
    const result = ruby(script, state);
    assert.equal(result.status, 0, result.stderr);
  }
});

test('only processed, unexpired builds can be submitted', () => {
  const script = 's=JSON.parse(STDIN.read); b=s && Struct.new(:processing_state,:expired).new(s[0],s[1]); ReleaseConfig.ensure_valid_build!(b)';
  assert.equal(ruby(script, ['VALID', false]).status, 0);
  for (const build of [null, ['PROCESSING', false], ['INVALID', false], ['FAILED', false], ['VALID', true]]) {
    assert.notEqual(ruby(script, build).status, 0);
  }
});

test('Fastlane entry point is valid Ruby', () => {
  const result = spawnSync('ruby', ['-c', new URL('fastlane/Fastfile', import.meta.url).pathname], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
