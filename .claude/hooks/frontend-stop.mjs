#!/usr/bin/env node
// Stop：agent 准备收工时，打开改过的页面看一眼。退出码 2 让它继续干。
//
// 只判几样：页面能打开、没被重定向走（多半是要登录）、控制台没有报错、不是空白页或报错页、
// 窄屏没有横向滚动。不做像素比对、不跑 axe——那两样慢，在验收和 CI 跑。
// 只兜底一轮：已经是被本钩子叫回来的（stop_hook_active）直接放行，避免死循环。
//
// 配置在 .claude/frontend.json：
//   dev     启动命令；项目规定用容器等方式启动、不许钩子自己起的，写 false，钩子只提示去启动
//   url     开发服务器地址；端口会变的项目可用环境变量 FRONTEND_URL 覆盖
//   pages   总要看的页面；改过的 app/**/page.tsx 会自动加进来
//   exclude 不自动加的网址前缀，如服务端验会话、测试桩进不去的 ["/account", "/chart"]
//   widths  截图宽度，默认 [375, 1280]
//   setup   页面要登录时：一个 .mjs 模块，默认导出 async (context, { base }) => {}，
//           对每个浏览器上下文执行，用来塞会话 cookie、拦接口
// 临时关掉：环境变量 FRONTEND_CHECK=off。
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

// 钩子在 settings.json 里的超时是 300 秒，留余量；超时被杀时起的服务器也得关掉。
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

// 改过的前端文件。-z 输出不转义空格和中文路径；改名条目后面跟着原路径，跳过它；删掉的文件不看。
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

// 改过的 app/**/page.tsx 换算成网址；带 [参数] 的动态路由换算不了，靠 pages 配置补。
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
if (!pw) fail(`收工前检查需要 Playwright：在 ${relative(root, app) || '.'} 运行 pnpm add -D @playwright/test && npx playwright install chromium`)

mkdirSync(outDir, { recursive: true })
if (!(await reachable())) {
  if (cfg.dev === false) fail(`${base} 打不开：按项目说明启动开发服务器后再收工（端口变了就设 FRONTEND_URL）`)
  if (!cfg.dev || /TODO/.test(cfg.dev)) fail(`${base} 打不开，.claude/frontend.json 里的 dev 启动命令还没填`)
  const log = join(outDir, 'dev.log')
  writeFileSync(log, '')
  // 端口跟 url 对齐，免得开发服务器发现端口被占自己换了一个，钩子却去敲原来那个
  const port = new URL(base).port || '3000'
  server = spawn('sh', ['-c', `${cfg.dev} >> "${log}" 2>&1`], { cwd: app, detached: true, stdio: 'ignore', env: { ...process.env, PORT: port } })
  const until = Date.now() + 90_000
  while (!(await reachable())) {
    if (Date.now() > until) fail(`开发服务器 90 秒内没起来（${cfg.dev}）。日志末尾：\n${readFileSync(log, 'utf8').split('\n').slice(-20).join('\n')}`)
    await new Promise((r) => setTimeout(r, 1500))
  }
}

let setup = null
if (cfg.setup) {
  const file = resolve(root, cfg.setup)
  if (!existsSync(file)) fail(`.claude/frontend.json 的 setup 指向的 ${cfg.setup} 不存在`)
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
        // 不等 networkidle：有轮询或长连接的页面永远等不到
        const resp = await page.goto(base + path, { waitUntil: 'load', timeout: 30_000 })
        await page.waitForTimeout(800)
        if (resp && resp.status() >= 400) problems.push(`${where}：HTTP ${resp.status()}`)
        const landed = new URL(page.url())
        if (norm(landed.pathname) !== norm(new URL(base + path).pathname)) {
          problems.push(`${where}：被重定向到 ${landed.pathname}，改过的页面没看到（要登录的话在 .claude/frontend.json 配 setup）`)
        }
        await page.evaluate(() => document.fonts?.ready)
        const state = await page.evaluate(() => ({
          text: document.body?.innerText.trim().length ?? 0,
          // Next 开发模式下 nextjs-portal 一直在（左下角的开发工具图标），只有里面出现错误字样才算报错页
          overlay:
            /Build Error|Runtime Error|Unhandled|Failed to compile/.test(document.querySelector('nextjs-portal')?.shadowRoot?.textContent ?? '') ||
            !!document.querySelector('#webpack-dev-server-client-overlay'),
          crash: /Application error|Unhandled Runtime Error|Internal Server Error/.test(document.body?.innerText ?? ''),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }))
        if (!state.text) problems.push(`${where}：页面是空白的`)
        if (state.overlay || state.crash) problems.push(`${where}：显示的是报错页`)
        if (state.overflow > 1) problems.push(`${where}：页面比窗口宽 ${state.overflow}px，出现横向滚动`)
        const shot = join(outDir, `${path.replace(/\W+/g, '_') || 'root'}-${width}.png`)
        await page.screenshot({ path: shot, fullPage: true })
        shots.push(relative(root, shot))
      } catch (e) {
        problems.push(`${where}：打不开（${String(e.message ?? e).split('\n')[0]}）`)
      }
      for (const e of errors) problems.push(`${where}：控制台报错 ${e}`)
      await ctx.close()
    }
  }
} catch (e) {
  fail(`收工前检查没跑起来：${String(e.message ?? e).split('\n')[0]}（没装浏览器的话运行 npx playwright install chromium）`)
} finally {
  await browser?.close()
  cleanup()
}

const note = skipped.length ? `\n时间不够，这些没看：${skipped.join('、')}` : ''
if (problems.length) {
  fail(`收工前打开了改过的页面，有问题要先修：\n${problems.map((p) => `- ${p}`).join('\n')}\n\n截图：${shots.join('、')}（用 Read 看图）${note}`)
}
console.log(`✓ 收工前检查通过：${pages.join('、')} × ${widths.join('/')}；截图在 ${relative(root, outDir)}/${note}`)
