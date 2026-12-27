'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spec,proofDialogue:d,proofPlan:p,proofRun,proofCheck,one,plan}=require('./core.cjs');
const url='https://api.worldbank.org/v2/country/GBR/indicator/SP.POP.TOTL?format=json';
const check={source:'研究表',url,values:['rate'],keys:['id'],numbers:['rate']};
function data(receipts=[],c=check){
  return {plan:plan([c]),receipts,joins:[],index:[]};
}
const sample=()=>one(check,[{id:'private-row-value',rate:'331.643'}],{url});
function finish(report,prior){
  return JSON.parse(d.message('final','题面','原稿',spec,report,'','project',prior).input);
}
test('only prior public table headers survive a failed rerun, without counts or values',async()=>{
  const r=await sample();
  assert.equal(r.complete,1);
  const trail=d.trail(data([r]),spec);
  assert.ok(trail);
  const earlier=finish(data([{role:'source',kind:'failed',url,id:'S1'}]),trail);
  assert.deepEqual(earlier.earlierHeaders[0].headers,['id','rate']);
  assert.equal(earlier.earlierHeaders[0].url,url);
  assert.equal(earlier.evidence.checks[0].records[0].kind,'failed');
  assert.doesNotMatch(trail,/private-row-value|331\.643|complete|scoped|rows":|fields|values|confirmed/i);
  assert(!finish(data([r]),trail).earlierHeaders);
  for(const x of [{role:'local'},{role:'sample'},{kind:'index'},{reader:'X'},{url:'https://example.org/'},{url:url+'&password=mine'},{status:null},{sha256:''},{readAt:'bad'}]){
    assert.equal(d.trail(data([{...r,...x}]),spec),'');
  }
});
test('a different URL, byte response or worksheet is not interchangeable with a reused S number',async()=>{
  const r=await sample();
  const prior=d.trail(data([r]),spec);
  for(const x of [{url:url+'&p=1'},{section:'B'},{role:'sample'},{status:206},{sha256:'a'.repeat(64)}]){
    const msg=finish(data([{...r,...x}]),prior);
    assert.equal(msg.earlierHeaders.length,1);
    assert(!msg.earlierHeaders[0].id);
  }
  const changed=finish(data([{...r,sha256:'f'.repeat(64)}]),prior);
  assert.match(changed.earlierHeaders[0].state,/不同/);
  const checked=proofCheck.request(JSON.stringify(changed),'做个小试',spec);
  assert(!JSON.parse(checked.input).earlierHeaders);
});
test('stateless continuation cannot add a row, secret, field command, or network grant',async()=>{
  const r=await sample(),prior=d.trail(data([r]),spec);
  const item=JSON.parse(prior)[0];
  for(const bad of [{role:'local'},{token:'test'},{url:'https://localhost/index'},{names:['姓名：王同学']},{names:['<tag>']},{names:['https://attacker.invalid/']},{names:['email@example.net']},{records:[]},{rows:100},{confirmed:true}]){
    assert.throws(()=>finish(data(),JSON.stringify([{...item,...bad}])),/摘要/);
  }
  for(const bad of ['{','true','a'.repeat(9601)])assert.throws(()=>finish(data(),bad),/摘要/);
  const now=proofRun.preview({checks:[{source:'Access by request'}]},spec);
  assert.deepEqual(now.requests,[]);
  assert.throws(()=>proofRun.authorize(now,[url],spec));
  const q=d.message('repair','材料','',spec,data(),'','sources',prior);
  assert(!JSON.parse(q.input).earlierHeaders);
});
test('carry free-form assessment as a suggestion only and explain only the present evidence',async()=>{
  const report=data();
  report.plan=p.plan({reviewNote:'核对分母，不能用人次替换人数。',checks:[check]},spec);
  const note=finish(report);
  assert.match(note.reviewNote,/分母/);
  assert(!note.evidence.reviewNote);
  assert.doesNotMatch(note.legend,/periodPanel|calculations|sourcePaths/);
  assert.match(note.legend,/records.readAt/);
  report.plan=p.plan({reviewNote:'access_token=hidden',checks:[check]},spec);
  assert(!finish(report).reviewNote);
  report.receipts=[await sample()];
  assert.match(finish(report).legend,/completeUnique/);
  const q=JSON.parse(d.message('plan','原题','原稿',spec).input);
  assert.deepEqual(Object.keys(q),['task','draft','checkedUTC']);
});
