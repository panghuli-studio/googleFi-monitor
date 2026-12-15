import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {Resvg} from '@resvg/resvg-js';

export function writeNativeIcons(platform, mobile = fileURLToPath(new URL('../', import.meta.url))) {
  const source = readFileSync(new URL('../assets/app-icon.svg', import.meta.url), 'utf8');
  const render = size => new Resvg(source, {fitTo:{mode:'width',value:size}}).render().asPng();
  if (platform === 'ios') {
    const icons = join(mobile, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
    mkdirSync(icons, {recursive:true});
    writeFileSync(join(icons,'AppIcon.png'), render(1024));
    writeFileSync(join(icons,'Contents.json'), JSON.stringify({images:[{filename:'AppIcon.png',idiom:'universal',platform:'ios',size:'1024x1024'}],info:{author:'xcode',version:1}},null,2)+'\n');
  } else if (platform === 'android') {
    const resources = join(mobile,'android/app/src/main/res');
    for (const [density,size] of [['mdpi',48],['hdpi',72],['xhdpi',96],['xxhdpi',144],['xxxhdpi',192]]) {
      const dir = join(resources,`mipmap-${density}`); mkdirSync(dir,{recursive:true});
      for (const name of ['ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png']) writeFileSync(join(dir,name),render(size));
    }
    const adaptive = join(resources,'mipmap-anydpi-v26'); mkdirSync(adaptive,{recursive:true});
    for (const name of ['ic_launcher.xml','ic_launcher_round.xml']) writeFileSync(join(adaptive,name),'<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground><inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="16.7%"/></foreground></adaptive-icon>');
    mkdirSync(join(resources,'values'),{recursive:true});
    writeFileSync(join(resources,'values/ic_launcher_background.xml'),'<resources><color name="ic_launcher_background">#bd1458</color></resources>');
  } else {
    throw new Error('Choose ios or android');
  }
}
