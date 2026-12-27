'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {proofDialogue:d,proofRun,collect,one,spec,plan,panel}=require('./core.cjs');
const cfg={keys:['station'],numbers:['value'],values:['value','category','note'],optional:['note'],where:[{column:'keep',values:['yes']}]};
const data='station,value,category,note,keep\na,0,book,,yes\nb,x,glass,,yes\nc,2,,,yes\nd,,,,yes\ne,,,,no\nf,7,rock,,yes\nf,9,rock,,yes';
const trial=async()=>{
 const p=plan([cfg]);
 const part=await collect(p.checks[0],data);
 return proofRun.report({plan:p,index:[{id:p.checks[0].id,matches:[{kind:'catalog',code:'X',title:'Example',asof:'2014-03-02'}]}]},[part]);
};
test('count overlapping and exclusive failures separately from nonunique keys and filters',async()=>{
 const r=await one(cfg,data);
 assert.deepEqual([r.rows,r.scoped,r.filledRows,r.complete],[7,6,3,1]);
 assert.deepEqual(r.requiredGaps,{rows:3,multiple:1,fields:[
   {column:'value',numeric:true,failed:2,alone:1},{column:'category',numeric:false,failed:2,alone:1}
 ]});
 const html=await panel(cfg,data);
 assert.match(html,/3 行 未通过必填检查/);assert.match(html,/1 行 同时缺多列/);
});
test('unknown scope, unknown columns and complete records do not produce fabricated losses',async()=>{
 for(const check of [{...cfg,where:[{column:'unknown',values:['yes']}]},{...cfg,values:['unknown']},{...cfg,where:[{column:'keep',values:['empty']}]}]){
  const r=await one(check,data);assert.equal(r.requiredGaps,undefined);
 }
 const r=await one(cfg,'station,value,category,note,keep\na,0,water,,yes');
 assert.equal(r.complete,1);assert.equal(r.requiredGaps,undefined);
});
test('both UTC readers, dates with explicit provenance and fallback compression',async()=>{
 const rep=await trial(),r=rep.receipts[0];
 for(const stamp of ['2025-02-03T00:00:00.000Z','2024-02-29T23:59:59.123456+00:00']){
  r.readAt=stamp;
  for(const level of [0,1,2]){
   const v=d.slim(rep,level).checks[0];
   assert.ok(!v.snapshot);assert.equal(v.catalogHints[0][3],'2014-03-02');
   assert.equal(v.records[0].readAt,stamp);assert.equal(v.records[0].requiredGaps.rows,3);
  }
  const tiny=d.reduce({...rep,plan:{...rep.plan,checks:[{...rep.plan.checks[0],where:[{column:'code',values:Array(12).fill('a'.repeat(198))}]}]}},1800);
  assert.ok(!tiny.checks[0].proposal);assert.equal(tiny.checks[0].records[0].readAt,stamp);
  assert.equal(tiny.checks[0].records[0].requiredGaps.rows,3);
  const a=JSON.parse(d.message('final','task','draft',spec,rep).input);
  assert.equal(a.evidence.checks[0].records[0].readAt,stamp);
  assert.match(a.legend,/records.readAt/);
 }
});
test('untrusted or absent times cannot become observations and local evidence stays local',async()=>{
 const rep=await trial(),r=rep.receipts[0];
 for(const at of [null,{},'', '2021-02-29T12:30:00Z','2024-01-01T00:00:00Z extra','2022-01-02T00:00:00','2022-01-02T24:00:00Z']){
  r.readAt=at;
  const u=d.slim(rep,0).checks[0].records[0];
  assert.ok(!u.readAt&&!u.attemptedAt);
 }
 r.readAt='2025-01-01T03:04:05Z';r.kind='failed';
 let row=d.slim(rep,1).checks[0].records[0];
 assert.equal(row.attemptedAt,r.readAt);assert.ok(!row.readAt);
 r.role='local';assert.equal(d.reduce(rep,5000).checks[0].records,undefined);
});
test('all 256 patterns match an independent exclusion calculation',async()=>{
 for(let mask=0;mask<256;mask++){
  const rows=['site,leftVal,rightVal'];
  let union=0,both=0;
  for(let i=0;i<4;i++){
   const l=mask&(1<<(i*2)),r=mask&(2<<(i*2));
   rows.push([i,l?'':0,r?'':-2].join(','));
   if(l||r)union++;if(l&&r)both++;
  }
  const z=await one({keys:['site'],numbers:['leftVal','rightVal'],values:['leftVal','rightVal']},rows.join('\n'));
  assert.equal(z.complete,4-union);
  assert.equal(z.requiredGaps?.rows||0,union);assert.equal(z.requiredGaps?.multiple||0,both);
  assert.equal((z.requiredGaps?.fields||[]).reduce((n,v)=>n+v.alone,0),union-both);
 }
});
