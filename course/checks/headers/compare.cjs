'use strict';
// Drive the public evidence pipeline on identical in-memory packets. The only
// subprocess in the native reader is the Python XLSX decoder with op=xlsx.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../../src');
const folder=path.join(root,'.agents/skills/research-database-catalog/scripts');
const read=file=>fs.readFileSync(file,'utf8');
const modules=['course-sheet','proof-plan','proof-json','proof-distributions','proof-html','proof-files','proof-audit','proof-run','proof-dialogue','proof-check'];
const source=modules.map(m=>read(path.join(root,'web/src',m+'.js'))).join('\n');
const jobs=JSON.parse(read(0));
async function exercise(job,spec,extra){
  const bytes=Uint8Array.from(atob(job.body),c=>c.charCodeAt(0));
  const plan=proofPlan.plan({checks:[job.check]},spec);
  const packet={bytes,status:200,time:'2024-01-01T00:00:00Z',partial:job.partial,
    type:job.ext==='csv'?'text/csv':job.ext==='tsv'?'text/tab-separated-values':'application/octet-stream'};
  const part=await proofRun.analyze({role:'source'},plan.checks[0],packet,spec,extra);
  const report=proofRun.report({plan,index:[]},[part]);
  const r=part.receipt;
  const summaries=[0,1,2].map(n=>proofDialogue.slim(report,n).checks[0].records[0]);
  if(JSON.stringify([report,summaries]).includes('PREAMBLE_PRIVATE'))throw Error('preamble leaked');
  if(summaries.some(s=>s.headerRow!==r.headerRow))throw Error('header row lost');
  return JSON.parse(JSON.stringify({kind:r.kind,line:r.headerRow,columns:r.names,rows:r.rows,complete:r.complete,scanned:r.scanned,preselected:r.preselected,scoped:r.scoped,excludedByDate:r.excludedByDate,
    last:part.table?.rows?.at(-1),isPartial:r.partial,flags:r.flags,
    error:r.error&&(/多处|^第 \d+ 行疑似另一张表的表头。/.test(r.error)?'多处':'unread')}));
}
const nodePath=path.join(folder,'node-proof.cjs');
const blocked=()=>{throw Error('offline only')};
const native=new Function('require','module','__dirname','fetch',source+'\n'+read(nodePath)+'\n'+exercise+
  '\nreturn {spec:terminalProof.spec,analyze:job=>exercise(job,terminalProof.spec,terminalProof.extra)};')(
  createRequire(nodePath),{},folder,blocked);
async function run(){
  const executablePath=[process.env.SHEET_CHROME,chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome']
    .find(x=>x&&fs.existsSync(x));
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
  const network=[],errors=[];
  try{
    const ctx=await browser.newContext({offline:true,serviceWorkers:'block'});
    await ctx.route('**/*',route=>{network.push(route.request().url());return route.abort()});
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.addScriptTag({content:source+'\n'+exercise});
    let failures=0;
    for(const job of jobs){
      const web=await page.evaluate(async ({job,spec})=>{
        let strict=null;
        if(job.ext==='xlsx'){
          const bytes=Uint8Array.from(atob(job.body),c=>c.charCodeAt(0));
          try{strict=(await courseSheet.load(new File([bytes],'sample.xlsx'))).columns}catch{}
        }
        return {strict,result:await exercise(job,spec)};
      },{job,spec:native.spec});
      const result=await native.analyze(job);
      try{
        assert.deepEqual(result,web.result);
        const {strict,flag,error,...expected}=job.expect;
        if(job.ext==='xlsx')assert.deepEqual(web.strict,strict);
        assert.equal(result.kind,expected.kind||(job.line?'rows':'unread'));
        assert.equal(result.line??null,job.line);
        if(error)assert.equal(result.error,error);
        if(flag)assert.ok(result.flags.some(s=>s.includes(flag)));
        if(job.line>1)assert.ok(result.flags.some(s=>s.includes('第 '+job.line+' 行')));
        for(const [k,v]of Object.entries(expected))assert.deepEqual(result[k],v,k);
      }catch(e){
        failures++;
        console.error(job.name,e.message,JSON.stringify(result).slice(0,420));
      }
    }
    assert.deepEqual(network,[]);
    assert.deepEqual(errors,[]);
    assert.equal(failures,0);
    console.log(jobs.length+' header cases passed in native and browser. Strict XLSX compared. No network requests.');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
