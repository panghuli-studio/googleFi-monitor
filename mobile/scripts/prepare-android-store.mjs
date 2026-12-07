import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Resvg} from '@resvg/resvg-js';

if (process.env.MOBILE_SERVER_URL) throw new Error('Store builds must not embed a customer URL');
const mobile=fileURLToPath(new URL('../',import.meta.url));
const run=(cmd,args,cwd=mobile)=>execFileSync(cmd,args,{cwd,stdio:'inherit'});
run('npm',['run','build'],`${mobile}/../web`);
if(!existsSync(`${mobile}/android/app`))run('npx',['cap','add','android']);
run('npx',['cap','copy','android']);
const app=`${mobile}/android/app`;
const packageName='tech.panghuli.googlefimonitor';
const configPath=`${app}/src/main/assets/capacitor.config.json`;
const config=JSON.parse(readFileSync(configPath,'utf8'));
config.appId=packageName;config.appName='Fi Usage Monitor';delete config.server.url;
writeFileSync(configPath,JSON.stringify(config,null,2)+'\n');
const java=`${app}/src/main/java/tech/panghuli/googlefimonitor`;
if(existsSync(`${java}/preview/MainActivity.java`))renameSync(`${java}/preview/MainActivity.java`,`${java}/MainActivity.java`);
writeFileSync(`${java}/MainActivity.java`,readFileSync(`${java}/MainActivity.java`,'utf8').replace('package tech.panghuli.googlefimonitor.preview;','package tech.panghuli.googlefimonitor;'));
const gradle=`${app}/build.gradle`;
let source=readFileSync(gradle,'utf8').replaceAll('tech.panghuli.googlefimonitor.preview',packageName);
if(!source.includes('android-store.gradle'))source+='\napply from: "../../scripts/android-store.gradle"\n';
writeFileSync(gradle,source);
const strings=`${app}/src/main/res/values/strings.xml`;
writeFileSync(strings,readFileSync(strings,'utf8').replaceAll('Fi Monitor Preview','Fi Usage Monitor').replaceAll('tech.panghuli.googlefimonitor.preview',packageName));
const icon='<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><path fill="#bd1458" d="M0 0h1024v1024H0z"/><circle cx="512" cy="512" r="352" fill="white"/><circle cx="512" cy="512" r="272" fill="#bd1458"/><circle cx="512" cy="512" r="128" fill="white"/></svg>';
for(const [density,size]of[['mdpi',48],['hdpi',72],['xhdpi',96],['xxhdpi',144],['xxxhdpi',192]]){
 const dir=`${app}/src/main/res/mipmap-${density}`;mkdirSync(dir,{recursive:true});
 for(const name of['ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png'])writeFileSync(`${dir}/${name}`,new Resvg(icon,{fitTo:{mode:'width',value:size}}).render().asPng());
}
const adaptive=`${app}/src/main/res/mipmap-anydpi-v26`;
mkdirSync(adaptive,{recursive:true});
for(const name of ['ic_launcher.xml','ic_launcher_round.xml'])writeFileSync(`${adaptive}/${name}`,'<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>');
writeFileSync(`${app}/src/main/res/values/ic_launcher_background.xml`,'<resources><color name="ic_launcher_background">#bd1458</color></resources>');
const sdk=process.env.ANDROID_HOME;if(sdk)writeFileSync(`${mobile}/android/local.properties`,`sdk.dir=${sdk}\n`);
console.log('Prepared formal Android project with explicit signing and no embedded server');
