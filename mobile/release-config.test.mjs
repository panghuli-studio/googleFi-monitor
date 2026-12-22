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

test('internal invitations require one email and an existing eligible app user', () => {
  const email = 'puts ReleaseConfig.tester_email(JSON.parse(STDIN.read))';
  assert.equal(ruby(email, { TESTFLIGHT_TESTER_EMAIL: 'owner@example.com' }).status, 0);
  for (const value of ['', 'invalid', 'one@example.com,two@example.com', 'one@example.com\nother@example.com']) {
    assert.notEqual(ruby(email, { TESTFLIGHT_TESTER_EMAIL: value }).status, 0);
  }
  const script = `
s=JSON.parse(STDIN.read)
user=s && Struct.new(:roles,:all_apps_visible,:visible_apps).new(s['roles'],s['all'],s['apps'].map{|id| Struct.new(:id).new(id)})
ReleaseConfig.ensure_internal_tester!(user,'app')
`;
  for (const user of [{ roles: ['ADMIN'], all: true, apps: [] }, { roles: ['DEVELOPER'], all: false, apps: ['app'] }]) {
    assert.equal(ruby(script, user).status, 0);
  }
  for (const user of [null, { roles: ['FINANCE'], all: true, apps: [] }, { roles: ['ADMIN'], all: false, apps: ['other'] }]) {
    assert.notEqual(ruby(script, user).status, 0);
  }
});

test('internal acceptance cannot expose builds to other testers or future builds', () => {
  const script = `
s=JSON.parse(STDIN.read)
g=s && Struct.new(:is_internal_group,:has_access_to_all_builds,:beta_testers).new(s['internal'],s['all'],s['testers'].map{|email| Struct.new(:email).new(email)})
ReleaseConfig.ensure_testflight_group!(g,'owner@example.com')
`;
  for (const group of [null, { internal: true, all: false, testers: [] }, { internal: true, all: false, testers: ['OWNER@example.com'] }]) {
    assert.equal(ruby(script, group).status, 0);
  }
  for (const group of [{ internal: false, all: false, testers: [] }, { internal: true, all: true, testers: [] },
    { internal: true, all: false, testers: ['other@example.com'] }]) {
    assert.notEqual(ruby(script, group).status, 0);
  }
});

test('TestFlight reuses the tester for this app rather than the first matching email', () => {
  const script = `
testers=JSON.parse(STDIN.read).map{|item| Struct.new(:id,:apps).new(item[0],item[1].map{|id| Struct.new(:id).new(id)})}
puts ReleaseConfig.testflight_tester_for_app(testers,'target')&.id.to_json
`;
  assert.equal(ruby(script, [['other-tester', ['other-app']], ['target-tester', ['target']]]).stdout.trim(), '"target-tester"');
  assert.equal(ruby(script, [['other-tester', ['other-app']]]).stdout.trim(), 'null');
  assert.notEqual(ruby(script, [['one', ['target']], ['two', ['target']]]).status, 0);
});

test('new versions cannot bypass an active review or rename another draft', () => {
  const script = 'states=JSON.parse(STDIN.read); versions=states.map{|s| Struct.new(:app_store_state,:version_string).new(s,"1.0.0")}; ReleaseConfig.ensure_new_version!(versions)';
  for (const state of ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PREPARE_FOR_SUBMISSION', 'PENDING_DEVELOPER_RELEASE']) {
    assert.notEqual(ruby(script, [state]).status, 0, state);
  }
  assert.equal(ruby(script, ['READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION']).status, 0);
});

test('reused or older build numbers are refused before an upload', () => {
  const script = 'n=JSON.parse(STDIN.read); b=[Struct.new(:version).new("12")]; ReleaseConfig.ensure_new_build!(b,n)';
  assert.equal(ruby(script, '13').status, 0);
  for (const number of ['12', '1']) assert.notEqual(ruby(script, number).status, 0);
});

test('CI signing requires the exact app, team, and an unexpired App Store profile', () => {
  const script = 'require "time"; p=JSON.parse(STDIN.read); p["ExpirationDate"]=Time.parse(p["ExpirationDate"]); ReleaseConfig.ensure_profile!(p,"TEAM123456")';
  const profile = {
    TeamIdentifier: ['TEAM123456'], ApplicationIdentifierPrefix: ['PREFIX1234'],
    Entitlements: { 'application-identifier': 'PREFIX1234.tech.panghuli.googlefimonitor', 'get-task-allow': false },
    ExpirationDate: '2099-01-01T00:00:00Z',
  };
  assert.equal(ruby(script, profile).status, 0);
  for (const change of [
    { TeamIdentifier: ['OTHER12345'] }, { ExpirationDate: '2000-01-01T00:00:00Z' },
    { ProvisionedDevices: ['device'] }, { ProvisionsAllDevices: true },
    { Entitlements: { 'application-identifier': 'PREFIX1234.tech.panghuli.other' } },
    { Entitlements: { ...profile.Entitlements, 'get-task-allow': true } },
  ]) assert.notEqual(ruby(script, { ...profile, ...change }).status, 0);
});

test('CI credential restore creates private files and cleanup removes them', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fi-ci-'));
  const githubEnv = join(directory, 'env');
  const script = new URL('scripts/ci-credentials.py', import.meta.url).pathname;
  const env = { ...process.env, RUNNER_TEMP: directory, GITHUB_ENV: githubEnv,
    RELEASE_STAGE: 'status', ASC_API_KEY_BASE64: Buffer.from('fixture').toString('base64'),
    ASC_API_KEY_ID: 'fixture', ASC_API_ISSUER_ID: 'fixture', DEVELOPMENT_TEAM: 'fixture' };
  try {
    const result = spawnSync('python3', [script, 'restore'], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const check = spawnSync('python3', ['-c', 'import os,sys; p=sys.argv[1]; assert os.stat(p).st_mode & 0o777 == 0o600; assert open(p).read()=="fixture"', join(directory, 'fi-ios-credentials/api.p8')]);
    assert.equal(check.status, 0);
    assert.equal(spawnSync('python3', [script, 'cleanup'], { env }).status, 0);
    assert.notEqual(spawnSync('python3', ['-c', 'import os,sys; assert os.path.exists(sys.argv[1])', join(directory, 'fi-ios-credentials')]).status, 0);
    const missing = spawnSync('python3', [script, 'restore'], { env: { ...env, RELEASE_STAGE: 'testflight', IOS_CERTIFICATE_PASSWORD: '' } });
    assert.notEqual(missing.status, 0);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test('review preparation requires contact details and any required demo login', () => {
  const script = 'ReleaseConfig.ensure_review_details!(JSON.parse(STDIN.read))';
  const details = { contact_first_name: 'Example', contact_last_name: 'Tester', contact_phone: '+10000000000', contact_email: 'example@example.com', notes: 'Demo server instructions', demo_account_required: true, demo_account_name: 'demo', demo_account_password: 'fixture' };
  assert.equal(ruby(script, details).status, 0);
  for (const key of ['contact_phone', 'contact_email', 'demo_account_password', 'notes']) {
    assert.notEqual(ruby(script, { ...details, [key]: '' }).status, 0);
  }
});

test('a store release requires notes in both supported languages', () => {
  const script = 'ReleaseConfig.ensure_release_notes!(JSON.parse(STDIN.read))';
  assert.equal(ruby(script, { IOS_NOTES_EN: 'Updated.', IOS_NOTES_ZH: '更新。' }).status, 0);
  assert.notEqual(ruby(script, { IOS_NOTES_EN: 'Updated.' }).status, 0);
});

test('profile expiration accepts the DateTime returned by Fastlane', () => {
  const result = ruby('require "date"; profile={"TeamIdentifier"=>["TEAM123456"],"ApplicationIdentifierPrefix"=>["PREFIX1234"],"Entitlements"=>{"application-identifier"=>"PREFIX1234.tech.panghuli.googlefimonitor"},"ExpirationDate"=>DateTime.new(2099,1,1)}; ReleaseConfig.ensure_profile!(profile,"TEAM123456")');
  assert.equal(result.status, 0, result.stderr);
});

test('the frozen CI lockfile has checksums for every dependency', async () => {
  const { readFileSync } = await import('node:fs');
  const lock = readFileSync(new URL('Gemfile.lock', import.meta.url), 'utf8');
  const checksums = lock.split('CHECKSUMS\n')[1]?.split('\n\n')[0];
  assert.ok(checksums, 'Bundler checksums must be present');
  for (const entry of checksums.split('\n').filter(line => line.trim())) {
    assert.match(entry, /sha256=[a-f0-9]{64}$/, entry);
  }
});

test('public release requires Apple approval and the exact approved build', () => {
  const script = 's=JSON.parse(STDIN.read); b=Struct.new(:version).new(s[1]); v=Struct.new(:app_store_state,:build).new(s[0],b); ReleaseConfig.ensure_publishable!(v,"3")';
  assert.equal(ruby(script, ['PENDING_DEVELOPER_RELEASE', '3']).status, 0);
  for (const input of [['WAITING_FOR_REVIEW', '3'], ['READY_FOR_DISTRIBUTION', '3'], ['PENDING_DEVELOPER_RELEASE', '2']]) {
    assert.notEqual(ruby(script, input).status, 0);
  }
});

test('store uploads reject SDKs that trigger the upcoming Apple requirement', () => {
  const script = 'ReleaseConfig.ensure_sdk!(JSON.parse(STDIN.read))';
  for (const sdk of ['iphoneos27.0', 'iphoneos27.2', 'iphoneos28.0']) assert.equal(ruby(script, sdk).status, 0);
  for (const sdk of ['iphoneos26.5', 'iphonesimulator27.2', '', null]) assert.notEqual(ruby(script, sdk).status, 0);
});

test('store metadata copy keeps locale files at the upload root', () => {
  const script = `
require 'fileutils'
require 'tmpdir'
fastfile = File.expand_path('mobile/fastlane/Fastfile')
copy = File.readlines(fastfile).find { |line| line.include?('FileUtils.cp_r(') }
Dir.mktmpdir do |directory|
  metadata_directory = File.join(directory, 'out')
  FileUtils.mkdir_p(metadata_directory)
  eval(copy.gsub('__dir__', File.dirname(fastfile).inspect), binding)
  %w[en-US zh-Hans].each do |locale|
    raise "Missing locale #{locale}" unless File.file?(File.join(metadata_directory, locale, 'name.txt'))
    File.write(File.join(metadata_directory, locale, 'release_notes.txt'), 'Initial release')
  end
end
`;
  const result = ruby(script);
  assert.equal(result.status, 0, result.stderr);
});

test('resubmission only resolves one rejected item for the exact app version', () => {
  const script = `
s=JSON.parse(STDIN.read)
submission=Struct.new(:state).new(s.fetch('state'))
items=s.fetch('items').map{|i| Struct.new(:state,:app_store_version).new(i[0],i[1] && Struct.new(:id).new(i[1]))}
ReleaseConfig.ensure_resubmission!(submission,items,'expected-version')
`;
  for (const state of ['REJECTED', 'READY_FOR_REVIEW']) {
    assert.equal(ruby(script, { state: 'UNRESOLVED_ISSUES', items: [[state, 'expected-version']] }).status, 0);
  }
  for (const input of [
    { state: 'IN_REVIEW', items: [['REJECTED', 'expected-version']] },
    { state: 'UNRESOLVED_ISSUES', items: [] },
    { state: 'UNRESOLVED_ISSUES', items: [['REJECTED', 'other-version']] },
    { state: 'UNRESOLVED_ISSUES', items: [['REJECTED', 'expected-version'], ['REJECTED', null]] },
    { state: 'UNRESOLVED_ISSUES', items: [['ACCEPTED', 'expected-version']] },
  ]) assert.notEqual(ruby(script, input).status, 0);
});

test('submission receipt requires Apple review state and the exact selected build', () => {
  const script = `
s=JSON.parse(STDIN.read)
v=Struct.new(:app_store_state,:build).new(s[0],Struct.new(:version).new(s[1]))
ReleaseConfig.ensure_submitted!(v,'5')
`;
  for (const state of ['WAITING_FOR_REVIEW', 'IN_REVIEW']) assert.equal(ruby(script, [state, '5']).status, 0);
  for (const value of [['REJECTED', '5'], ['WAITING_FOR_REVIEW', '1'], ['PREPARE_FOR_SUBMISSION', '5']]) {
    assert.notEqual(ruby(script, value).status, 0);
  }
});

test('ASC CLI refuses altered downloads and unsupported platforms', async () => {
  const { verifyBinary } = await import('./scripts/asc-cli.mjs');
  assert.throws(() => verifyBinary(Buffer.from('altered'), 'darwin', 'arm64'), /checksum mismatch/);
  assert.throws(() => verifyBinary(Buffer.from('altered'), 'win32', 'arm64'), /Unsupported/);
});
