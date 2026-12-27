'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {one,plan,collect,proofRun,proofView,proofDialogue,spec}=require('./core.cjs');

const check={values:['den','num'],keys:['region','date'],numbers:['num','den'],frequency:'year',timeColumn:'date'};
const sample=(region,date,den,num)=>({region,date,den,num});
async function compare(a,b,columns,lag){
  const j={a:1,b:2,left:columns,right:columns};
  if(lag)j.shift={unit:'year',by:1};
  const p=plan([check,check],[j]);
  const parts=await Promise.all([a,b].map((r,i)=>collect(p.checks[i],r)));
  return proofRun.report({plan:p,index:[]},parts).joins[0];
}
test('missing observation unit cannot create an apparent shifted pair',async()=>{
  const a=[sample('x',2001,3,0)],b=[sample('y',2002,7,4)];
  assert.match((await compare(a,b,['date'],true)).reason,/缺少原键/);
  assert.equal((await compare(a,b,check.keys,true)).uniqueIntersection,0);
  assert.equal((await compare(a,[sample('x',2002,7,4)],check.keys,true)).uniqueIntersection,1);
  const summary=await compare(a,[sample('y',2001,7,4)],['date'],false);
  assert.equal(summary.common,1);assert.equal(summary.uniqueIntersection,null);
  assert.match(summary.note,/未用完整原键/);
});
test('a negative or unsupported predicate never means include those codes',async()=>{
  const data=[sample('x',2020,3,1),sample('y',2020,2,null)];
  for(const op of [{operator:'!='},{op:'not in'},{operator:'>'},{exclude:true},{op:'eq',operator:'neq'},{operator:null,op:'!='}]){
    const r=await one({...check,where:[{column:'region',values:['x'],...op}]},data);
    assert.equal(r.scoped,null);assert.equal(r.complete,null);
    assert.ok(r.flags.some(x=>x.includes('筛选')));
  }
  const correct=await one({...check,where:[{column:'region',operator:'=',values:['y']}]},data);
  assert.equal(correct.scoped,1);assert.equal(correct.complete,0);
});
test('score and sector totals are distinct from observation series',async()=>{
  const totals=[sample('total',2021,8,3)],real=[sample('city',2021,8,3)];
  const a=await one(check,{rows:[],totals});
  assert.equal(a.kind,'empty');assert.notEqual(a.complete,1);
  const b=await one(check,{totals});assert.ok(b.aggregated);assert.notEqual(b.kind,'rows');
  const c=await one(check,{rows:real,totals});
  assert.equal(c.complete,1);assert.equal(c.section,'rows');
  const d=await one(check,totals);assert.equal(d.summaryRows,1);assert.ok(d.aggregated);
  const e=await one(check,[...real,...totals]);assert.equal(e.summaryRows,1);
  assert.equal((await compare(real,[...real,...totals],check.keys,false)).uniqueIntersection,null);
});
const specRatio={numerator:'num',denominator:'den',rule:'positive'};
const ratio={...check,ratios:[specRatio]};
test('computed availability checks a real denominator, unit key and declared missing code separately',async()=>{
  const req=plan([ratio]);
  const data={fields:[{name:'region'},{name:'date'},{name:'den',missingValue:-99},{name:'num'}],
    rows:[['x',2018,12,0],['x',2019,0,10],['x',2020,-99,1],['x',2021,null,2],['x',2022,-8,4]]};
  const v=await collect(req.checks[0],data),r=v.receipt;
  assert.equal(r.complete,3);
  assert.deepEqual(r.calculations[0],{...specRatio,usable:1,unique:1,eligible:1,zero:1,negative:1,missing:2});
  assert.ok(r.flags.some(x=>x.includes('缺失码')));
  const q=await one({...check,ratios:[{...specRatio,rule:'nonzero'}]},data);
  assert.equal(q.calculations[0].usable,2);
  const work={plan:req,index:[],requests:[]},result=proofRun.report(work,[v]);
  const brief=proofDialogue.message('final','课程题','首稿',spec,result);
  assert.deepEqual(JSON.parse(brief.input).evidence.checks[0].records[0].calculations,r.calculations);
  assert.doesNotMatch(JSON.stringify(result),/missingValue|"-99"/);
});
test('no guessed sentinels, no using fields from different, duplicate or filtered rows',async()=>{
  let r=await one(ratio,[sample('one',2021,1,0),sample('one',2021,1,0),sample('two',2022,3,null),sample('other',2022,null,9)]);
  assert.equal(r.calculations[0].usable,2);assert.equal(r.calculations[0].unique,0);
  r=await one({...ratio,where:[{column:'empty',values:['y']}]},[sample('x',2022,7,0)]);
  assert.equal(r.calculations[0].usable,null);
  r=await one(ratio,[sample('x',2022,3,-99)]);assert.equal(r.calculations[0].usable,1);
  r=await one(ratio,[sample('x',2022,'0%',2),sample('z',2023,'¥1',2)]);
  assert.equal(r.calculations[0].usable,0);
  r=await one(ratio,[{region:'x',date:2022,num:3,DEN:5}]);
  assert.equal(r.calculations[0].usable,null);
});
test('structured missing values are per field and suppress joins on a flagged identifier',async()=>{
  const data={fields:[{name:'region',missingValues:['0']},{name:'date'},{name:'den'},{name:'num'}],
    records:[sample('0',2001,1,0),sample('x',2002,8,0)]};
  const r=await one(ratio,data);
  assert.equal(r.complete,1);assert.equal(r.calculations[0].unique,1);assert.equal(r.calculations[0].usable,2);
  const j=await compare(data,[sample('0',2001,7,3)],check.keys,false);
  assert.equal(j.uniqueIntersection,0);assert.equal(j.common,0);
});

test('a paper can be available today and late for a historical task',async()=>{
  const raw=m=>'<html><head><title>公告</title>'+m+'</head><body><p>摘要</p></body></html>';
  const dated=await one({asOf:'2023-04-30'},raw('<meta name="PubDate" content="2023-05-01">'));
  assert.equal(dated.late,true);assert.equal(dated.asOf,'2023-04-30');
  assert.ok(dated.flags.some(t=>t.includes('晚于')));
  const updated=await one({asOf:'2023-04-30'},raw('<meta name="PubDate" content="2023-04-11"><meta property="article:modified_time" content="2023-05-04">'));
  assert.ok(!updated.late);
  const absent=await one({asOf:'2023-04-30'},raw('<meta property="article:modified_time" content="2023-05-04">'));
  assert.ok(!absent.late&&!absent.published&&!('available' in absent));
});
test('integer-valued JSON survey years retain their spelling while fractional periods stay unresolved',async()=>{
  const data='[{"region":"A","date":1994.0,"num":4,"den":5},{"region":"B","date":1994.50,"num":2,"den":9},{"region":"A","date":1995.000,"num":6,"den":6}]';
  const r=await one({...check,start:1994,end:1995},data);
  assert.equal(r.complete,2);assert.equal(r.time.invalid,1);
  assert.ok(r.flags.some(x=>x.includes('小数零')));
  const seq=await compare([sample('A','1994.000',7,8)],[sample('A','1995',9,8)],check.keys,true);
  assert.equal(seq.uniqueIntersection,1);
  const exact=await compare([sample('A','1994.000',7,8)],[sample('A','1994',9,8)],check.keys,false);
  assert.equal(exact.uniqueIntersection,0);
});

test('verified empty crosswalk reaches display and guidance even if the draft suggests a match',async()=>{
  const p=plan([{...check,source:'登记'},{...check,source:'外业'}],[{a:1,b:2,left:check.keys,right:check.keys}]);
  const parts=await Promise.all(p.checks.map((c,i)=>collect(c,[sample(i?'A':'00A',2021,5,1)])));
  const work={plan:p,index:[],requests:[]},result=proofRun.report(work,parts);
  const trace={current:work,result,parts,answer:'两边都有一行',tab:'answer'};
  const msg=JSON.parse(proofDialogue.message('final','配对','全部可以配对',spec,result).input);
  assert.equal(result.joins[0].uniqueIntersection,0);
  assert.match(msg.trialIssues[0].why,/交集为 0/);
  assert.match(proofView.panel({trace}),/所选键交集为 0/);
  assert.match(proofView.download(trace),/所选键交集为 0/);
  assert.deepEqual(proofRun.conflicts([{role:'local',late:true,kind:'rows',complete:0}],[]),[]);
});
