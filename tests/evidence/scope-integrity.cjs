'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {proofRun,proofDialogue,paired,collect,plan,spec}=require('./core.cjs');

const keys=['unit','stamp'], common={keys,timeColumn:'stamp',values:['amount'],numbers:['amount']};
function body(dates){return ['unit,stamp,amount',...dates.map(t=>'one,'+t+',2')].join('\n')}

test('Overlapping raw strings of different time grains never imply usable period pairs',async()=>{
 const dates=['2020','2020-Q1','2020-02','2020-02-01'];
 for(const [i,frequency] of ['year','quarter','month','day'].entries()){
   let c={...common,frequency};
   for(const bounds of [{},{start:'2020',end:'2020'}]){
     c={...c,...bounds};
     const out=await paired([c,c],[body(dates),body(dates)],[keys,keys]);
     const j=out.joins[0];
     assert.deepEqual([j.common,j.uniqueIntersection],[1,1],JSON.stringify(j));
     assert.equal(out.receipts[0].time.offGrain,3);
     const wrong=dates.filter((_,n)=>n!==i);
     const zero=await paired([c,c],[body(wrong),body(wrong)],[keys,keys]);
     assert.equal(zero.joins[0].uniqueIntersection,0);
   }
 }
 const x=await paired([{...common,frequency:'month'},{...common,frequency:'year'}],[body(dates),body(dates)],[keys,keys]);
 assert.match(x.joins[0].reason,/频率/);
});
test('Small evidence budgets preserve missing groups, time span and limits for each input',async()=>{
 const check={...common,start:'2020',end:'2020',frequency:'month',source:'test',
   where:[{column:'unit',values:['one','two',...Array.from({length:10},(_,i)=>('v'+i+'x'.repeat(90)))]}]};
 const p=plan(Array.from({length:6},()=>check)),results=[];
 for(const q of p.checks)results.push(await collect(q,body(['2020-02'])));
 const report=proofRun.report({plan:p,index:[]},results);
 assert.ok(report.conflicts.some(c=>c.why.includes('two')));
 for(const max of [6000,14000,42000]){
  const compressed=proofDialogue.reduce(report,max);
  assert.ok(JSON.stringify(compressed).length<=max);
  for(const x of compressed.checks){
   const r=x.records[0],periods=r.time?.periods||r.periods;
   assert.equal(periods.complete,1);
   assert.equal(periods.expected,12);
   assert.equal(r.filterMissing[0][1][0],'two');
   assert.equal(r.periodPanel.full,0);
  }
 }
});
test('Publisher metadata is passed to the next proposal. The file still needs a new preview and confirmation',async()=>{
 const url='https://data.gov.uk/dataset/coast',file='https://data.gov.uk/download/coast.csv';
 const work=proofRun.preview({checks:[{...common,source:'Public test',url}]},spec);
 const html='<html><head><title>Coastal change</title><script type="application/ld+json">'+
  JSON.stringify({'@context':'https://schema.org','@type':'Dataset',distribution:[{'@type':'DataDownload',name:'Series',contentUrl:file}]})+
  '</script></head><body><h1>Coastal change</h1></body></html>';
 let calls=0;
 const read=async address=>{calls++;assert.equal(address,url);return {status:200,type:'text/html',bytes:new TextEncoder().encode(html)}};
 assert.deepEqual(work.selected,[url]);
 const {report}=await proofRun.run(work,[url],spec,{read});
 assert.equal(calls,1);
 const rec=report.receipts[0];
 assert.equal(rec.distributions[0].url,file);
 assert.notEqual(rec.kind,'rows');assert.equal(rec.complete,undefined);
 const next=JSON.parse(proofDialogue.message('repair','request','draft',spec,report).input);
 assert.equal(next.evidence.checks[0].records[0].files[0][3],file);
 assert.throws(()=>proofRun.authorize(work,[file],spec));
 const local=await proofRun.analyze({role:'local',url:''},work.plan.checks[0],await read(url),spec);
 assert.equal(local.receipt.distributions,undefined);
});