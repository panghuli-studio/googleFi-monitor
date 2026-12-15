import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../',import.meta.url));
const directory = join(root,'.scratch/icon-device-test');
const sdk = process.env.ANDROID_HOME ?? join(homedir(),'Library/Android/sdk');
const serial = process.env.ANDROID_SERIAL;
if (!serial) throw new Error('Set ANDROID_SERIAL to the intended test device');
const adb = (args) => execFileSync(join(sdk,'platform-tools/adb'),['-s',serial,...args],{encoding:'utf8'});
const tools = join(sdk,'build-tools/37.0.0');
const android = join(sdk,'platforms/android-37.0/android.jar');
const runner = 'tech.panghuli.googlefimonitor.iconprobe';
mkdirSync(directory,{recursive:true});
writeFileSync(join(directory,'AndroidManifest.xml'),`<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${runner}"><uses-sdk android:minSdkVersion="26" android:targetSdkVersion="37"/><application android:testOnly="true" android:debuggable="true"/><instrumentation android:name=".IconProbe" android:targetPackage="tech.panghuli.googlefimonitor.preview"/></manifest>`);
execFileSync(process.env.JAVA_HOME ? join(process.env.JAVA_HOME,'bin/javac') : 'javac',['--release','17','-cp',android,'-d',directory,join(root,'mobile/native-tests/android/IconProbe.java')]);
execFileSync(join(tools,'d8'),['--lib',android,'--output',directory,join(directory,'tech/panghuli/googlefimonitor/iconprobe/IconProbe.class')]);
execFileSync(join(tools,'aapt2'),['link','-I',android,'--manifest',join(directory,'AndroidManifest.xml'),'-o',join(directory,'probe.apk')]);
execFileSync('zip',['-q','probe.apk','classes.dex'],{cwd:directory});
execFileSync(join(tools,'apksigner'),['sign','--ks',join(homedir(),'.android/debug.keystore'),'--ks-pass','pass:android',join(directory,'probe.apk')]);
try {
  console.log(adb(['install','--no-incremental','-r','-t',join(directory,'probe.apk')]));
  const result = adb(['shell','am','instrument','-w',`${runner}/.IconProbe`]);
  console.log(result);
  if (!result.includes('INSTRUMENTATION_CODE: -1')) throw new Error('Installed launcher icon differs from the iOS brand scale');
} finally {
  console.log(adb(['uninstall',runner]));
}
