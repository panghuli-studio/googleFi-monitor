#!/usr/bin/env node
// Stop hook: when the agent is about to finish, open the changed pages once. Exit code 2 sends it back to work.
//
// Checks only: the page opens, is not redirected away (usually a login), has no console errors, is not blank or an
// error page, and has no horizontal scroll at narrow widths. No pixel diffs or axe: both are slow and run in acceptance and CI.
// One round only: if this hook already sent the agent back (stop_hook_active), let it stop to avoid a loop.
//
// Config lives in .claude/frontend.json:
//   dev     start command; set false when the project must be started another way (e.g. a container) and the hook only asks you to start it
//   url     dev server URL; projects with changing ports can override it with FRONTEND_URL
//   pages   pages always checked; changed app/**/page.tsx files are added automatically
//   exclude URL prefixes never added automatically, e.g. pages with server-side session checks that stubs cannot enter: ["/account", "/chart"]
//   widths  screenshot widths, default [375, 1280]
//   setup   for pages that need a login: an .mjs module whose default export is async (context, { base }) => {},
//           run for every browser context to add session cookies or intercept requests
// Disable temporarily with FRONTEND_CHECK=off.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
if (input.stop_hook_active || process.env.FRONTEND_CHECK === 'off') process.exit(0)

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()
const cfgFile = join(root, '.claude', 'frontend.json')
if (!existsSync(cfgFile)) process.exit(0)
const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'))
const app = resolve(root, cfg.app ?? '.')
const outDir = join(root, '.claude', 'frontend-check')
const base = (process.env.FRONTEND_URL || cfg.url || 'http://localhost:3000').replace(/\/$/, '')
const widths = cfg.widths ?? [375, 1280]

// The hook timeout in settings.json is 300 s, so leave a margin; a server we started must also be stopped if we get killed.
const started = Date.now()
const BUDGET = 240_000
let server = null
const cleanup = () => {
  if (!server) return
  try {
    process.kill(-server.pid, 'SIGTERM')
  } catch {}
  server = null
}
process.on('exit', cleanup)
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => process.exit(143))

const fail = (msg) => {
  console.error(msg)
  process.exit(2)
}

// Changed frontend files. -z keeps spaces and non-ASCII paths unescaped; a rename entry is followed by the old path, which we skip; deleted files are ignored.
const status = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root, encoding: 'utf8' })
const entries = status.stdout.split('\0')
const changed = []
for (let i = 0; i < entries.length; i++) {
  const e = entries[i]
  if (e.length < 4) continue
  const xy = e.slice(0, 2)
  if (xy[0] === 'R' || xy[0] === 'C') i++
  if (xy.includes('D')) continue
  const p = resolve(root, e.slice(3))
  if (p.startsWith(app + sep) && /\.(tsx|jsx|css)$/.test(p) && !p.includes(`${sep}node_modules${sep}`)) changed.push(p)
}
if (!changed.length) process.exit(0)

// Map changed app/**/page.tsx files to URLs; dynamic [param] routes cannot be mapped and must be listed in pages.
function routeOf(p) {
  const rel = relative(app, p).split(sep)
  const at = rel[0] === 'app' ? 1 : rel[0] === 'src' && rel[1] === 'app' ? 2 : -1
  if (at < 0 || !/^page\.(tsx|jsx)$/.test(rel.at(-1))) return null
  const segs = rel.slice(at, -1).filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@'))
  if (segs.some((s) => s.includes('['))) return null
  return `/${segs.join('/')}`
}
const excluded = (p) => (cfg.exclude ?? []).some((x) => p === x || p.startsWith(`${x.replace(/\/$/, '')}/`))
const auto = changed.map(routeOf).filter((p) => p && !excluded(p))
const pages = [...new Set([...(cfg.pages ?? ['/']), ...auto])].slice(0, 6)

function loadPlaywright() {
  for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
    try {
      return createRequire(join(app, 'package.json'))(name)
    } catch {}
  }
  return null
}

async function reachable() {
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(3000), redirect: 'manual' })
    return r.status < 500
  } catch {
    return false
  }
}

const pw = loadPlaywright()
if (!pw) fail(`The stop check needs Playwright: in ${relative(root, app) || '.'} run pnpm add -D @playwright/test && npx playwright install chromium`)

mkdirSync(outDir, { recursive: true })
if (!(await reachable())) {
  if (cfg.dev === false) fail(`${base} is unreachable: start the dev server as the project describes before finishing (set FRONTEND_URL if the port changed)`)
  if (!cfg.dev || /TODO/.test(cfg.dev)) fail(`${base} is unreachable and the dev command in .claude/frontend.json is not filled in`)
  const log = join(outDir, 'dev.log')
  writeFileSync(log, '')
  // Pin the port to the url so a dev server that finds the port taken does not silently pick another one
  const port = new URL(base).port || '3000'
  server = spawn('sh', ['-c', `${cfg.dev} >> "${log}" 2>&1`], { cwd: app, detached: true, stdio: 'ignore', env: { ...process.env, PORT: port } })
  const until = Date.now() + 90_000
  while (!(await reachable())) {
    if (Date.now() > until) fail(`Dev server did not come up within 90 s (${cfg.dev}). Log tail:\n${readFileSync(log, 'utf8').split('\n').slice(-20).join('\n')}`)
    await new Promise((r) => setTimeout(r, 1500))
  }
}

let setup = null
if (cfg.setup) {
  const file = resolve(root, cfg.setup)
  if (!existsSync(file)) fail(`${cfg.setup}, referenced by setup in .claude/frontend.json, does not exist`)
  setup = (await import(pathToFileURL(file).href)).default
}

const problems = []
const shots = []
const skipped = []
const norm = (p) => p.replace(/\/+$/, '') || '/'
let browser
try {
  browser = await pw.chromium.launch()
  for (const path of pages) {
    for (const width of widths) {
      const where = `${path} @${width}`
      if (Date.now() - started > BUDGET) {
        skipped.push(where)
        continue
      }
      const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 800 } })
      if (setup) await setup(ctx, { base })
      const page = await ctx.newPage()
      const errors = []
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
      try {
        // Not networkidle: pages that poll or hold a long connection never reach it
        const resp = await page.goto(base + path, { waitUntil: 'load', timeout: 30_000 })
        await page.waitForTimeout(800)
        if (resp && resp.status() >= 400) problems.push(`${where}：HTTP ${resp.status()}`)
        const landed = new URL(page.url())
        if (norm(landed.pathname) !== norm(new URL(base + path).pathname)) {
          problems.push(`${where}: redirected to ${landed.pathname}, so the changed page was not seen (configure setup in .claude/frontend.json if it needs a login)`)
        }
        await page.evaluate(() => document.fonts?.ready)
        const state = await page.evaluate(() => ({
          text: document.body?.innerText.trim().length ?? 0,
          // In Next dev mode nextjs-portal is always present (the dev tools icon in the corner); it counts as an error page only when it contains error text
          overlay:
            /Build Error|Runtime Error|Unhandled|Failed to compile/.test(document.querySelector('nextjs-portal')?.shadowRoot?.textContent ?? '') ||
            !!document.querySelector('#webpack-dev-server-client-overlay'),
          crash: /Application error|Unhandled Runtime Error|Internal Server Error/.test(document.body?.innerText ?? ''),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }))
        if (!state.text) problems.push(`${where}: page is blank`)
        if (state.overlay || state.crash) problems.push(`${where}: shows an error page`)
        if (state.overflow > 1) problems.push(`${where}: page is ${state.overflow}px wider than the viewport and scrolls horizontally`)
        const shot = join(outDir, `${path.replace(/\W+/g, '_') || 'root'}-${width}.png`)
        await page.screenshot({ path: shot, fullPage: true })
        shots.push(relative(root, shot))
      } catch (e) {
        problems.push(`${where}: failed to open (${String(e.message ?? e).split('\n')[0]})`)
      }
      for (const e of errors) problems.push(`${where}: console error ${e}`)
      await ctx.close()
    }
  }
} catch (e) {
  fail(`The stop check failed to run: ${String(e.message ?? e).split('\n')[0]} (if the browser is missing, run npx playwright install chromium)`)
} finally {
  await browser?.close()
  cleanup()
}

const note = skipped.length ? `\nOut of time, not checked: ${skipped.join(', ')}` : ''
if (problems.length) {
  fail(`Opened the changed pages before finishing; fix these first:\n${problems.map((p) => `- ${p}`).join('\n')}\n\nScreenshots: ${shots.join(', ')} (view them with Read)${note}`)
}
console.log(`✓ Stop check passed: ${pages.join(', ')} × ${widths.join('/')}; screenshots in ${relative(root, outDir)}/${note}`)
