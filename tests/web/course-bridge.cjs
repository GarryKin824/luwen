'use strict';
// No provider, cookies, or network required. Run after src/build.py.
const assert=require('node:assert/strict');
const {open}=require('../chrome.cjs');
(async()=>{
 const {page:p,browser,logs,http}=await open(1280,870);
 try{
  p.setDefaultTimeout(5000);
  const result=await p.evaluate(async()=>{
   const table=Array.from(materialIndex.cityById.values()).find(v=>v.code&&v.grain==='year'&&v.t.columns.length>3&&v.years.length>2);
   const title=materialIndex.tableName(table);
   const first=table.t.columns.at(-1),last=table.t.columns.at(-2);
   const spec=DB.proofSpec,session={sourceBrief:title};
   const fixture={source:title,covers:[table.title],values:[first,last],numbers:[first,last],frequency:'year'};
   const preview=changes=>{
    const job=proofRun.preview(JSON.stringify({checks:[{...fixture,...changes}]}),spec);
    courseBridge.attach(session,job);return job;
   };
   const alias=sourceMap.get(table.id).tags.find(v=>v.endsWith('年鉴'));
   const counts=[preview({}).tables.size,preview({source:alias+' 表 '+table.code+' '+table.title}).tables.size,preview({frequency:'month'}).tables.size,
     preview({source:title.replace(table.code,'000')}).tables.size,
     preview({asOf:'1900-01-01'}).tables.size,preview({source:'其他地区年度报告'}).tables.size];
   const verify=async changes=>{
    const work=preview(changes),result={parts:[]};
    await courseBridge.includeTables(work,result,spec);
    return result.report.receipts[0];
   };
   const present=await verify({}),missing=await verify({values:[first,'UNAVAILABLE_COLUMN']});
   const original='Draft',s={draft:original,organizedText:original,plan:{title:'task'},trace:{answer:'Edited'},notes:{1:'preserve'},reports:{},tab:'work'};
   courseBridge.switchVersion(s);
   const detached=!s.plan&&s.tab==='raw';
   s.trace.answer='';courseBridge.switchVersion(s);
   const restored=s.plan.title==='task'&&s.notes[1]==='preserve';
   const trace={current:preview({}),parts:[{receipt:present}],result:{plan:preview({}).plan,receipts:[present],joins:[],index:[],conflicts:[]},answer:'New outline',tab:'answer',refs:{}};
   const view={...session,trace,traceOpen:true,params:{members:4},draft:'Original outline',plan:null};
   courseView.show(view);
   return {counts,detached,restored,source:present.bundled,title,rows:present.rows,expected:table.t.rows.length,missing:missing.fields.some(f=>f.required&&!f.actual),cols:present.names.length};
  });
  assert.deepEqual(result.counts,[1,1,0,0,0,0]);
  assert.equal(result.source,result.title);
  assert.equal(result.rows,result.expected);
  assert(result.missing&&result.detached&&result.restored);
  await p.waitForSelector('#cb-data [data-act=courseCSV]');
  const csv=async selector=>{
   const [dl]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
   return require('node:fs').readFileSync(await dl.path());
  };
  const direct=await csv('#cb-data [data-act=courseCSV]');
  await p.click('#cb-data [data-act=viewMaterial]');
  const throughPreview=await csv('#previewDownload');
  assert(direct.equals(throughPreview));
  await p.keyboard.press('Escape');
  for(const width of [1280,768,390,320]){
   await p.setViewportSize({width,height:835});
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const [a,b]=await Promise.all(['#cb-plan','#cb-data'].map(id=>p.locator(id).boundingBox()));
   assert(width>=900?a.x+a.width<=b.x:a.y+a.height<=b.y+1);
   assert.equal(await p.innerText('#pv-answer'),'New outline');
  }
  // A narrow embedded application can have a desktop viewport.
  await p.setViewportSize({width:1280,height:830});
  await p.evaluate(()=>document.querySelector('.cb-wide').style.width='354px');
  assert.equal(await p.locator('.cb-grid').evaluate(el=>getComputedStyle(el).flexDirection),'column');
  assert(await p.evaluate(()=>document.getElementById('cb-data').getBoundingClientRect().top>=document.getElementById('cb-plan').getBoundingClientRect().bottom));
  assert.deepEqual(logs,[]);assert.deepEqual(http,[]);
  console.log('Course bridge, source binding, CSV parity, revision isolation and responsive layout OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
