import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';

const ruby=(source)=>spawnSync('bundle',['exec','ruby','-r','./fastlane/android_release','-e',source],{cwd:new URL('.',import.meta.url),encoding:'utf8'});

test('Android release identity rejects missing, malformed and out-of-range version codes',()=>{
 const result=ruby(`AndroidRelease.identity({'ANDROID_VERSION'=>'1.0.0','ANDROID_VERSION_CODE'=>'1'}); ['', '0', '-1', '1x', '2100000001'].each { |code| begin; AndroidRelease.identity({'ANDROID_VERSION'=>'1.0.0','ANDROID_VERSION_CODE'=>code}); abort 'accepted invalid code'; rescue ArgumentError; end }; begin; AndroidRelease.identity({'ANDROID_VERSION'=>'1.0','ANDROID_VERSION_CODE'=>'1'}); abort 'accepted invalid version'; rescue ArgumentError; end`);
 assert.equal(result.status,0,result.stderr);
});

test('Google commit guard refuses to use the default review-cancel behavior',()=>{
 const result=ruby(`base=Class.new { def commit_edit(package, edit, **options); options; end }; guarded=Class.new(base) { prepend AndroidRelease::PreserveReview }; result=guarded.new.commit_edit('package','edit',changes_not_sent_for_review:false); abort 'missing atomic review guard' unless result[:changes_in_review_behavior]=='ERROR_IF_IN_REVIEW' && result[:changes_not_sent_for_review]==false`);
 assert.equal(result.status,0,result.stderr);
});

test('Android release files parse before credentials are used',()=>{
 for(const file of ['fastlane/android_release.rb','fastlane/AndroidFastfile']){const result=spawnSync('ruby',['-c',file],{cwd:new URL('.',import.meta.url),encoding:'utf8'});assert.equal(result.status,0,result.stderr)}
});

test('A receipt must contain the exact artifact version and a non-rejected lifecycle',()=>{
 const result=ruby(`valid={releases:[{active_artifacts:[{version_code:'2'}],release_lifecycle_state:'PUBLISHED'}]}; AndroidRelease.exact_release!(valid,2); begin; AndroidRelease.exact_release!(valid,1); abort 'accepted a different artifact'; rescue ArgumentError; end; rejected={releases:[{active_artifacts:[{version_code:'2'}],release_lifecycle_state:'NOT_APPROVED'}]}; begin; AndroidRelease.exact_release!(rejected,2); abort 'accepted rejection'; rescue ArgumentError; end`);
 assert.equal(result.status,0,result.stderr);
});
