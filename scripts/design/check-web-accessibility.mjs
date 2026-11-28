import assert from 'node:assert/strict';
import process from 'node:process';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
const base=process.env.PROTOTYPE_URL ?? 'http://127.0.0.1:8797';
const browser=await chromium.launch({channel:'chromium',headless:true});
const context=await browser.newContext({viewport:{width:375,height:1000}});
const page=await context.newPage(), findings=[];
try {
 for(const route of ['usage','contacts','events','hosting','settings','admin','admin-settings','admin-status','pair']) {
  await page.goto(`${base}/web/app.html?set=theme:dark,role:admin#/${route}`);
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  findings.push({route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))});
 }
 await mkdir('.scratch/web-design',{recursive:true});
 await writeFile('.scratch/web-design/accessibility.json',JSON.stringify(findings,null,2));
 assert.equal(findings.flatMap(f=>f.violations).length,0,JSON.stringify(findings));
} finally { await browser.close(); }
