/* global console, document, innerWidth */
import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium, firefox } from 'playwright';
const base=process.env.PROTOTYPE_URL ?? 'http://127.0.0.1:8796';
const output=resolve('.scratch/web-design'); await mkdir(output,{recursive:true});
const routes=[['overview','app.html','#/usage'],['contacts','app.html','#/contacts'],['events','app.html','#/events'],['hosting','app.html','#/hosting'],['settings','app.html','#/settings'],['admin','app.html','#/admin'],['platform-settings','app.html','#/admin-settings'],['platform-status','app.html','#/admin-status'],['pair','app.html','#/pair'],['login','site.html',''],['notes','ux.html','']];
const results=[];
for (const [engine,name] of [[chromium,'chromium'],[firefox,'firefox']]) {
 const browser=await engine.launch({headless:true,...(name==='chromium'?{channel:'chromium'}:{})});
 try {
 for (const width of name==='chromium'?[375,1280]:[375]) for(const theme of ['light','dark']) {
  const page=await browser.newPage({viewport:{width,height:1000}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
  for(const [key,file,hash] of routes) {
   await page.goto(`${base}/web/${file}?set=role:admin,theme:${theme},login:verified${hash}`);
   await page.locator('main').waitFor();
   assert.deepEqual(errors,[],`${name}/${key} 控制台错误`);
   const metrics=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth,avatar:document.querySelector('.avatar')?.getBoundingClientRect().width}));
   assert.ok(metrics.scroll<=width,`${key} 横向溢出 ${JSON.stringify(metrics)}`);
   if(metrics.avatar)assert.ok(metrics.avatar>=36);
   await page.screenshot({path:join(output,`${name}-${key}-${width}-${theme}.png`),fullPage:true,animations:'disabled'});
   results.push({name,key,width,theme,...metrics});
  }
  await page.goto(`${base}/web/app.html?set=role:member,theme:${theme}#/usage`);
  assert.equal(await page.getByRole('link',{name:'成员',exact:true}).count(),0);
  await page.locator('.updsel').first().click();
  await page.locator('[data-act=upd-set][data-v="15m"]').first().click();
  assert.equal(await page.locator('.menupanel:not([hidden])').count(),0);
  await page.goto(`${base}/web/app.html?set=role:member,theme:${theme}#/pair`);
  await page.locator('[data-act=pair-yes]').click();
  await page.getByRole('heading',{name:'插件已连接'}).waitFor();
  await page.goto(`${base}/web/app.html?set=role:admin,theme:${theme}#/admin`);
  assert.deepEqual(await page.locator('.nav a').allTextContents(),['白名单','平台设置','运行状态']);
  assert.equal(await page.locator('[data-tip-id=hd_m_cards], [data-tip-id=hd_m_ok], [data-tip-id=hd_m_bad], [data-tip-id=hd_m_last]').count(),0);
  await page.locator('[data-act=add-member-start]').click();
  await page.locator('#me-in').fill('broken'); await page.locator('[data-act=add-member] button').first().click();
  await page.getByRole('alert').waitFor();
  await page.locator('#me-in').fill('new@example.net'); await page.locator('[data-act=add-member] button').first().click();
  await page.getByText('new@example.net',{exact:true}).waitFor();
  await page.goto(`${base}/web/app.html?set=role:member,theme:${theme}#/settings`);
  await page.locator('[data-act=bot-mode][data-v=custom]').click();
  await page.locator('dialog [value=ok]').click();
  await page.locator('[data-act=tg-open]').click();
  await page.locator('#web-token').fill('bad'); await page.locator('[data-act=web-token] button').click();
  await page.locator('dialog [role=alert]:not([hidden])').waitFor();
  await page.keyboard.press('Escape');
  await page.goto(`${base}/web/app.html?set=role:member,setup:fresh,theme:${theme}#/usage`);
  await page.locator('[data-act=add-acct]').click(); await page.getByRole('img',{name:'Google Fi 登录窗口（原型占位）'}).waitFor();
  await page.keyboard.press('Escape');
  const states=[['fresh','setup:fresh'],['scan','setup:scanning'],['loading','data:loading'],['error','data:error'],['login-expired','health:login'],['collect-error','health:collect'],['no-plugins','exts:0'],['pair-expired','pairreq:expired'],['forbidden','role:member']];
  for(const [key,state] of states) {
   const hash=key==='pair-expired'?'pair':key==='no-plugins'?'hosting':key==='forbidden'?'admin':'usage';
   await page.goto(`${base}/web/app.html?set=theme:${theme},${state}#/${hash}`);
   await page.locator('main').waitFor();
   assert.deepEqual(errors,[],`${key} 控制台错误`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${key} 横向溢出`);
   await page.screenshot({path:join(output,`${name}-${key}-${width}-${theme}.png`),fullPage:true,animations:'disabled'});
  }
  await page.close(); console.log(`${name} ${width} ${theme}: 页面、状态、配对、名单、机器人校验与菜单通过`);
 }
 }finally{await browser.close();}
}
await writeFile(join(output,'measurements.json'),JSON.stringify(results,null,2));
