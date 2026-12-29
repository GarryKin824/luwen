'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'../../src',file),'utf8');
const asset=file=>JSON.parse(read('skill/assets/'+file+'.json'));
const DB={local:asset('local'),sources:asset('registry').sources};
const code=['proof-plan','proof-discover','proof-run','proof-dialogue'].map(s=>read('web/src/'+s+'.js')).join('\n');
const {proofDiscover,proofRun,proofDialogue}=new Function('DB',code+'\nreturn {proofDiscover,proofRun,proofDialogue}')(DB);
const spec=asset('course_proof'),routing={tables:asset('registry').tables,books:asset('dictionaries'),aliases:{}};
const catalog=proofDiscover.bundle(routing,asset('course_verify'));
const preview=(...checks)=>proofRun.preview({checks},spec,catalog);
test('round, respondent and construct constrain a shared survey code',()=>{
  const book={source:'PISA 2012 码本',terms:['teacher support','ST29Q01'],url:routing.books.pisa22.url};
  const work=preview(book);
  assert.equal(work.requests.some(v=>v.url.includes('2022')),false);
  assert.equal(work.requests.find(v=>v.role==='schema').url.endsWith('.pdf'),true);
  const hits=work.index[0].matches;
  assert.ok(hits.some(v=>v.code==='TEACHSUP'&&v.url.endsWith('#page=305')));
  assert.ok(!hits.some(v=>v.code==='ST29Q01'));
  const info=proofDialogue.slim({...work,receipts:[]},0).checks[0].catalogHints;
  assert.ok(info.every(v=>v.at(-1).period===2012&&v.at(-1).source.includes('2012')));
  for(const [year,book] of [[2018,'pisa18'],[2022,'pisa22']]){
    const hit=preview({source:'OECD PISA',start:year,end:year,values:['ESCS']}).index[0].matches;
    assert.deepEqual(hit.map(v=>v.book),[book]);
  }
  for(const source of ['PISA 2015','PISA 2018 家长问卷','PISA','OECD PISA 2022 学校问卷'])
    assert.deepEqual(preview({source,values:['ESCS']}).index[0].matches,[]);
});
test('a year-specific publication is a page, never an observed column',()=>{
  const p=preview({source:'厦门市统计局 2023年统计公报',covers:['社会消费品零售总额']},{source:'厦门统计年鉴 2023'});
  assert.deepEqual(p.requests.map(r=>[r.role,r.url]),[['page',DB.local.city.visits.links[2023]]]);
  assert.deepEqual(p.index[0].matches,[]);
});
test('wrong station and period cannot supply the requested observations',()=>{
  const source='NDBC 44009',url='https://www.ndbc.noaa.gov/data/historical/stdmet/44009h2020.txt.gz';
  const resolve=u=>preview({source,start:2020,end:2020,url:u}).requests.length;
  assert.deepEqual([resolve(url),resolve(url.replace('44009','44008')),resolve(url.replace('2020','2021'))],[1,0,0]);
});
test('local bindings and required columns are rechecked without a new URL',()=>{
  const row={source:'local',values:['A']},before=preview(row),next=preview(row);
  const t={id:'local',measure:'count',code:'1',t:{columns:['A','B'],rows:[[1,2]]}};
  next.tables=new Map([['S1',t]]);
  assert.equal(proofRun.unchanged(next,before,{receipts:[]}),false);
  before.tables=next.tables;
  const report={receipts:[{id:'S1',bundled:'local',kind:'rows'}]};
  assert.equal(proofRun.unchanged(next,before,report),true);
  next.plan.checks[0].values=['B'];
  assert.equal(proofRun.unchanged(next,before,report),false);
});
