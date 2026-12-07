import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {writeNativeIcons} from './scripts/native-icons.mjs';

test('both native platforms receive the red brand icon at every launcher size', async () => {
  const mobile = await mkdtemp(join(tmpdir(), 'fi-icons-'));
  try {
    writeNativeIcons('ios', mobile);
    writeNativeIcons('android', mobile);
    const ios = join(mobile, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
    const catalog = JSON.parse(await readFile(join(ios, 'Contents.json'), 'utf8'));
    const png = await readFile(join(ios, catalog.images[0].filename));
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);
    for (const [density, size] of [['mdpi',48],['hdpi',72],['xhdpi',96],['xxhdpi',144],['xxxhdpi',192]]) {
      for (const name of ['ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png']) {
        const icon = await readFile(join(mobile, 'android/app/src/main/res', `mipmap-${density}`, name));
        assert.equal(icon.readUInt32BE(16), size);
        assert.equal(icon.readUInt32BE(20), size);
      }
    }
    const background = await readFile(join(mobile,'android/app/src/main/res/values/ic_launcher_background.xml'),'utf8');
    assert.match(background, /#bd1458/);
    const adaptive = await readFile(join(mobile,'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'),'utf8');
    assert.match(adaptive, /@mipmap\/ic_launcher_foreground/);
  } finally { await rm(mobile, {recursive:true,force:true}); }
});
