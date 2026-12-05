import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = new URL('../../web/out/', import.meta.url);
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const content = await readFile(new URL(`.${path}`, root));
    res.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.route('https://customer.example/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Customer sign in</h1>' }));
  await page.goto(`${origin}/connect.html`);
  const input = page.getByLabel('服务器地址');
  await input.fill('http://customer.example');
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await page.getByText('请输入完整的 HTTPS').waitFor();
  assert.equal(page.url(), `${origin}/connect.html`);
  await input.fill('https://customer.example');
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await page.getByRole('heading', { name: 'Customer sign in' }).waitFor();
  assert.equal(page.url(), 'https://customer.example/');
  await page.goto(`${origin}/connect.html`);
  await page.waitForFunction(() => document.querySelector('#server-address')?.value === 'https://customer.example');
  assert.equal(await input.inputValue(), 'https://customer.example');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: fileURLToPath(new URL('../../.scratch/mobile-preview/connect-page.png', import.meta.url)) });
  const english = await browser.newPage({ locale: 'en-US' });
  await english.goto(`${origin}/connect.html`);
  await english.getByLabel('Server address').waitFor();
  await english.getByRole('button', { name: 'Connect', exact: true }).waitFor();
  console.log('PASS: HTTPS validation, customer navigation, saved address, narrow layout, English UI');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
