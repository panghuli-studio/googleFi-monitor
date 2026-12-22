/* global console, window, document, localStorage, innerWidth */
import assert from 'node:assert/strict';
import process from 'node:process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { chromium, webkit, firefox } from 'playwright';
import { createApp } from '../src/api.ts';
import { createMetrics } from '../src/metrics.ts';
import { Service } from '../src/service.ts';
import { writeLocale } from '../src/locale-store.ts';
import { loadConfig } from '../src/store.ts';
import { configuredDb, fakeFetcher, FIXTURE } from './helpers.ts';

const db = configuredDb();
const dataDir = await mkdtemp(join(tmpdir(), 'fi-mobile-layout-'));
const service = new Service({ db, dataDir, fetcher: fakeFetcher([FIXTURE]), sender: { async send() { assert.fail('No delivery in UI acceptance'); } }, telegram: true });
await service.collectNow();
const server = serve({ fetch: createApp(service, service.login, createMetrics(db), resolve('web/out')).fetch, hostname: '127.0.0.1', port: 0 });
await new Promise(resolve => server.once('listening', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const output = resolve('.scratch/mobile-layout/implementation'); await mkdir(output, { recursive: true });
let cases = 0;
const smoke = process.env.CI_BROWSER_MODE === 'smoke';
try {
  for (const [engineName, engine] of smoke ? [['chromium', chromium]] : [['chromium', chromium], ['webkit', webkit], ['firefox', firefox]]) {
    const browser = await engine.launch();
    try {
      for (const platform of ['ios', 'android']) for (const language of smoke ? ['zh'] : ['zh', 'en']) for (const width of smoke ? [375] : [375, 1280]) for (const theme of smoke ? ['dark'] : ['dark', 'light']) {
        writeLocale(db, { preference: language, language });
        const context = await browser.newContext({ viewport: { width, height: 900 }, locale: language === 'zh' ? 'zh-CN' : 'en-US' });
        await context.addInitScript(({ platform, theme }) => {
          localStorage.setItem('googlefi-theme', theme);
          if (platform === 'android') window.androidBridge = { postMessage() {} };
          else Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: { postMessage() {} } } } });
        }, { platform, theme });
        const page = await context.newPage(); page.setDefaultTimeout(10000);
        const errors = []; page.on('pageerror', error => errors.push(error.message));
        const hosting = []; page.on('request', req => { if (req.url().includes('/api/hosting')) hosting.push(req.method()); });
        await page.goto(origin);
        await page.locator('html[data-native-client]').waitFor();
        const fee = page.getByTestId('monthlyFeeCents-data_a'); await fee.waitFor();
        await fee.click(); assert.equal(await page.getByRole('dialog').count(), 0, 'single tap must not edit');
        await fee.dblclick(); await page.getByRole('dialog').waitFor();
        await page.locator('#monthly-fee').fill('30.50'); await page.locator('#lim').fill('12');
        await page.getByRole('button', { name: language === 'zh' ? '保存' : 'Save', exact: true }).click();
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await page.waitForFunction(() => document.querySelector('[data-testid="limitGb-data_a"]')?.textContent === '12 GB');
        assert.equal(loadConfig(db).cards.find(c => c.id === 'data_a').monthlyFeeCents, 3050);
        assert.equal(loadConfig(db).cards.find(c => c.id === 'data_a').limitGb, 12);
        await page.reload(); await fee.waitFor(); assert.match(await fee.innerText(), /30.5/);
        const row = page.locator('[data-card="data_a"]');
        const geometry = await row.evaluate(e => ({ height: e.getBoundingClientRect().height, overflow: document.documentElement.scrollWidth > innerWidth }));
        assert.equal(geometry.overflow, false); assert.ok(geometry.height < 175, `SIM row height ${geometry.height}`);
        await page.screenshot({ path: join(output, `${engineName}-${platform}-${language}-${width}-${theme}-overview.png`) });
        await page.getByRole('tab', { name: language === 'zh' ? '联系人' : 'Contacts', exact: true }).click();
        const contact = page.getByTestId('contact-row-c1'); await contact.click(); assert.equal(await page.getByRole('dialog').count(), 0);
        await contact.dblclick(); await page.locator('#contact-wechat').fill('mobile-fi-demo');
        await page.getByRole('button', { name: language === 'zh' ? '保存' : 'Save', exact: true }).click();
        await page.getByRole('dialog').waitFor({ state: 'hidden' }); await page.reload();
        await page.getByTestId('contact-row-c1').getByText(/mobile-fi-demo/).waitFor();
        await page.screenshot({ path: join(output, `${engineName}-${platform}-${language}-${width}-${theme}-contacts.png`) });
        await page.getByRole('tab', { name: language === 'zh' ? '提醒' : 'Alerts', exact: true }).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: join(output, `${engineName}-${platform}-${language}-${width}-${theme}-events.png`) });
        await page.getByRole('tab', { name: language === 'zh' ? '设置' : 'Settings', exact: true }).click();
        await page.getByRole('button', { name: language === 'zh' ? '常见问题' : 'FAQ', exact: true }).waitFor();
        assert.equal(await page.getByRole('switch', { name: language === 'zh' ? '托管' : 'Hosting', exact: true }).count(), 0);
        await page.screenshot({ path: join(output, `${engineName}-${platform}-${language}-${width}-${theme}-settings.png`) });
        assert.deepEqual(hosting, []); assert.deepEqual(errors, []);
        await context.close(); cases++;
      }
    } finally { await browser.close(); }
    console.log(`PASS ${engineName}: shared native layout, double-click edits, SQLite persistence, hosting policy`);
  }
  console.log(`PASS ${cases} native layout cases`);
} finally {
  service.stop(); server.closeAllConnections();
  await new Promise(resolve => server.close(resolve)); db.close(); await rm(dataDir, { recursive: true, force: true });
}
