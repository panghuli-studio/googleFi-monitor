import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const timings = JSON.parse(readFileSync(new URL('./ci-browser-timings.json', import.meta.url), 'utf8'));
const smoke = new Set(['environment', 'extension', 'account-refresh', 'popup-refresh', 'hide-disconnected', 'card-disconnect', 'card-settings', 'pairing', 'mobile-layout']);

export function browserFiles() {
  return readdirSync(resolve(root, 'server/test'))
    .filter(name => name.endsWith('-browser.mjs') && name !== 'plugin-approved-browser.mjs')
    .map(name => `server/test/${name}`)
    .concat('mobile/scripts/test-hosting-policy.mjs');
}

export function browserMatrix(mode, files = browserFiles()) {
  if (!['smoke', 'full'].includes(mode)) throw new Error('Choose smoke or full');
  const selected = mode === 'full' ? files : files.filter(file => smoke.has(file.split('/').at(-1).replace('-browser.mjs', '')) || file.startsWith('mobile/'));
  const cost = file => mode === 'smoke' && file.endsWith('/mobile-layout-browser.mjs') ? 6 : timings.seconds[file] ?? 15;
  const groups = Array.from({ length: mode === 'full' ? 4 : 2 }, (_, index) => ({ group: index + 1, files: [], seconds: 0 }));
  for (const file of selected.toSorted((a, b) => cost(b) - cost(a) || a.localeCompare(b))) {
    const group = groups.toSorted((a, b) => a.seconds - b.seconds || a.group - b.group)[0];
    group.files.push(file);
    group.seconds += cost(file);
  }
  return { include: groups.filter(group => group.files.length).map(group => ({ group: group.group, files: group.files })) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(browserMatrix(process.argv[2])));
}
