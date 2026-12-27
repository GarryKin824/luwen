// Compare the browser and native readers on identical local files, with the
// browser offline and every attempted fetch recorded and blocked.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const job = process.argv[2];
const cases = JSON.parse(fs.readFileSync(job,'utf8'));
const src = fs.readFileSync(path.join(__dirname,'../../src/web/src/course-sheet.js'),'utf8');
const chrome = [
  process.env.SHEET_CHROME,
  chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(p=>p && fs.existsSync(p));

async function run() {
  if (!chrome) throw Error('Set SHEET_CHROME to an installed Chromium executable');
  const browser = await chromium.launch({executablePath:chrome,headless:true});
  const attempts=[], errors=[];
  try {
    const ctx=await browser.newContext({offline:true,serviceWorkers:'block'});
    await ctx.route('**/*', route=>{ attempts.push(route.request().url()); return route.abort(); });
    const page=await ctx.newPage();
    page.on('pageerror', e=>errors.push(e.message));
    await page.addScriptTag({content:src});
    let passed=0;
    for (const {id,filename,fields,options,sheet,expected,table,preview} of cases) {
      const file=filename ? fs.readFileSync(path.join(path.dirname(job),filename)) : null;
      const size=file?.length;
      const body=size>8388608 ? null : file?.toString('base64');
      const result=await page.evaluate(async ({id,filename,fields,options,sheet,body,size,table,preview})=>{
        let stage='load';
        try {
          if (!table) {
            const bytes=body===null ? new Uint8Array(size) : Uint8Array.from(atob(body),s=>s.charCodeAt(0));
            const file=new File([bytes],filename);
            table=await courseSheet.load(file,sheet);
          }
          if (preview) {
            stage='preview';
            return {table,report:courseSheet.preview(table.columns,fields)};
          }
          stage='inspect';
          const before=JSON.stringify([table,fields,options]);
          const report=fields!==null ? courseSheet.inspect(table,fields,options) : null;
          if (before!==JSON.stringify([table,fields,options])) throw Error('input mutated');
          return {table,report};
        } catch (e) { return {stage,error:e.message}; }
      },{id,filename,fields,options,sheet,body,size,table,preview});
      try { assert.deepEqual(result,expected); passed++; }
      catch (e) { console.error('Mismatch:',id); throw e; }
    }
    assert.deepEqual(attempts,[]);
    assert.deepEqual(errors,[]);
    console.log('Browser cross-check:',passed,'cases passed.',browser.version(),'No network requests.');
  } finally { await browser.close(); }
}
run().catch(e=>{ console.error(e); process.exitCode=1; });

