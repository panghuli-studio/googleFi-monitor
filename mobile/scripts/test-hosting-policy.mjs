import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, request } from 'playwright';
import { createDemoServer, DEMO_PASSWORD } from '../demo-server.mjs';

const socket = createServer();
socket.listen(0, '127.0.0.1');
await new Promise(resolve => socket.once('listening', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const dataDir = await mkdtemp(join(tmpdir(), 'fi-hosting-policy-'));
const staticRoot = fileURLToPath(new URL('../../web/out', import.meta.url));
const output = fileURLToPath(new URL('../../.scratch/mobile-hosting-policy', import.meta.url));
await mkdir(output, { recursive: true });
const demo = await createDemoServer({ dataDir, staticRoot, port });
const origin = `http://localhost:${port}`;
const authContext = await request.newContext();
const auth = await authContext.post(origin + '/auth/login', { headers: { origin }, data: { password: DEMO_PASSWORD } });
assert.equal(auth.status(), 200);
const storageState = await authContext.storageState();
await authContext.dispose();
let count = 0;
try {
  for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const platform of ['ios', 'android', 'web']) for (const language of ['zh', 'en']) for (const width of [375, 1280]) {
        const theme = width === 375 ? 'dark' : 'light';
        const context = await browser.newContext({ storageState, locale: language === 'zh' ? 'zh-CN' : 'en-US', viewport: { width, height: 900 } });
        const page = await context.newPage();
        await page.addInitScript(({ platform, language, theme }) => {
          localStorage.setItem('googlefi-locale', language);
          localStorage.setItem('googlefi-theme', theme);
          if (platform === 'ios') Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: { postMessage() {} } } } });
          if (platform === 'android') window.androidBridge = { postMessage() {} };
        }, { platform, language, theme });
        await page.route('**/api/state', async route => {
          const response = await route.fetch();
          const state = await response.json();
          state.locale = { preference: language, language };
          await route.fulfill({ response, json: state });
        });
        let enabled = true;
        const hosting = [];
        await page.route('**/api/hosting', async route => {
          hosting.push(route.request().method());
          if (route.request().method() === 'PUT') enabled = route.request().postDataJSON().enabled;
          await route.fulfill({ json: { enabled } });
        });
        await page.route('**/api/telegram/relay/clients', route => route.fulfill({ json: [] }));
        await page.goto(origin);
        await page.getByTestId('monthlyFeeCents-data_a').waitFor();
        const label = language === 'zh' ? '托管' : 'Hosting';
        const hostingSwitch = page.getByRole('switch', { name: label, exact: true });
        if (platform === 'web') {
          await hostingSwitch.waitFor();
          await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute("aria-checked") === "true");
          await hostingSwitch.click();
          await page.getByRole('dialog').waitFor();
          await page.getByRole('button', { name: language === 'zh' ? '关闭托管' : 'Turn off hosting', exact: true }).click();
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
          assert.equal(enabled, false, 'browser hosting remains operable');
          assert.ok(hosting.includes('PUT'));
        } else {
          await page.getByRole('tab', { name: language === 'zh' ? '概览' : 'Overview', exact: true }).waitFor();
          assert.equal(await hostingSwitch.count(), 0, `${platform} must not expose a hosting switch`);
          await page.getByRole('status').filter({ hasText: language === 'zh' ? '服务器托管' : 'Server hosted' }).waitFor();
          assert.deepEqual(hosting, [], 'native clients must not query or mutate the hosting control');
        }
        await page.screenshot({ path: join(output, `${engineName}-${platform}-${language}-${width}-${theme}.png`), fullPage: false });
        await context.close();
        count++;
      }
    } finally { await browser.close(); }
  }
  console.log(`PASS: ${count} hosting policy cases across native platforms, languages, widths and browser engines`);
} finally {
  await demo.stop();
  await rm(dataDir, { recursive: true, force: true });
}
