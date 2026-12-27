'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {plan,collect,proofRun,proofView}=require('./core.cjs');
async function shifted(L,R,unit='year',by=1,opts={}){
  const base={values:['v'],numbers:['v'],keys:['station','stamp'],timeColumn:'stamp',frequency:unit};
  const make=rows=>rows.map(x=>Array.isArray(x)?{station:x[0],stamp:x[1],v:x[2]}:{station:'hidden-point',stamp:x,v:9});
  const join={a:1,b:2,left:base.keys,right:base.keys,shift:{unit,by},...opts.join};
  const p=plan([{...base,...opts.left},{...base,...opts.right}],[join]);
  const parts=await Promise.all(p.checks.map((c,i)=>collect(c,make(i?R:L))));
  const report=proofRun.report({plan:p,index:[]},parts);
  const obj=report.joins[0];
  assert.doesNotMatch(JSON.stringify(obj),/hidden-point/);
  return obj;
}
test('match only explicitly shifted, calendar-aligned intervals',async()=>{
  let j=await shifted(['2015','2016','2019'],['2016','2018','2020']);
  assert.equal(j.oneToOne,2);assert.equal(j.uniqueIntersection,2);
  j=await shifted(['2019-11','2019-12'],['2019-12','2020-01'],'month');
  assert.equal(j.oneToOne,2);
  j=await shifted(['2017Q1','2018-Q1'],['2016-Q4','2017Q4'],'quarter',-1);
  assert.equal(j.uniqueIntersection,2);
  j=await shifted(['2020-02-28','2019-02-28'],['20200229','2019-03-01'],'day');
  assert.equal(j.oneToOne,2);
  j=await shifted(['2019-02-28'],['2019-03-02'],'day');
  assert.equal(j.oneToOne,0);
});
test('never guess irregular trading day, group or grain',async()=>{
  let j=await shifted([['A','2020',1]],[['B','2021',1]]);
  assert.equal(j.common,0);
  j=await shifted(['2008'],['2009'],'year',1,{right:{frequency:'month'}});
  assert.ok(j.reason&&!('common'in j));
  j=await shifted(['2008'],['2009-01']);
  assert.ok(j.reason&&!('common'in j));
  j=await shifted(['2020-02-31'],['2020-03-03'],'day');assert.ok(j.reason);
  for(const shift of [{by:1.5,unit:'year'},{by:'',unit:'year'},null,{},1,'1',{by:1,unit:'event'}, {by:1,unit:'year',extra:'x'}]){
    j=await shifted(['2019'],['2019'],'year',1,{join:{shift}});
    assert.ok(j.reason&&!('common'in j));
  }
  j=await shifted(['2008'],['2009'],'year',1,{join:{right:['stamp','station']}});
  assert.ok(j.reason&&!('common'in j));
});
test('collisions after parsing: exclude duplicate periods even with a missing measure',async()=>{
  const j=await shifted([['A','2018-9',5],['A','201809',null],['B','201809',2]],[['A','201810',7],['B','201810',9]],'month');
  assert.equal(j.oneToOne,2);assert.equal(j.uniqueIntersection,1);
});
test('self lag can be computed without treating a missing year as the preceding year',async()=>{
  const j=await shifted(['2011','2012','2014'],['2019'],'year',1,{join:{b:1}});
  assert.equal(j.common,1);
});
