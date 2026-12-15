import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {writeNativeIcons} from './scripts/native-icons.mjs';
import {Resvg} from '@resvg/resvg-js';

test('Android adaptive mask preserves the iOS mark diameter instead of clipping it', async () => {
  const mobile = await mkdtemp(join(tmpdir(), 'fi-icon-scale-'));
  const diameter = (png, scale) => {
    const size = 432, width = size * scale;
    const image = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><image href="data:image/png;base64,${png.toString('base64')}" width="${width}" height="${width}" x="${(size-width)/2}" y="${(size-width)/2}"/></svg>`).render();
    let first = size, last = -1;
    for (let x = 0; x < size; x++) {
      const i = ((size/2)*size+x)*4;
      if (image.pixels[i] > 240 && image.pixels[i+1] > 240 && image.pixels[i+2] > 240) { first = Math.min(first,x); last=x; }
    }
    return (last-first+1)/size;
  };
  try {
    writeNativeIcons('ios',mobile);
    writeNativeIcons('android',mobile);
    const ios = await readFile(join(mobile,'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon.png'));
    const foreground = await readFile(join(mobile,'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png'));
    const xml = await readFile(join(mobile,'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'),'utf8');
    const inset = Number(xml.match(/android:inset="([\d.]+)%"/)?.[1] ?? 0)/100;
    // AdaptiveIconDrawable expands foreground bounds by 25% on each side (108/72).
    const androidDiameter = diameter(foreground,1.5*(1-2*inset));
    const iosDiameter = diameter(ios,1);
    assert.ok(Math.abs(androidDiameter-iosDiameter)<0.015,`Android mark ${androidDiameter.toFixed(3)} vs iOS ${iosDiameter.toFixed(3)}`);
    assert.ok(androidDiameter<66/72,'mark must remain inside Android safe zone');
  } finally { await rm(mobile,{recursive:true,force:true}); }
});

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
