'use strict';
// Synthetic light-meter logs. Expectations below name the actual civil days,
// independent of the source parser, the machine locale and the local time zone.
const test=require('node:test'),assert=require('node:assert/strict');
const {plan,collect,one,proofRun,proofPlan}=require('./core.cjs');
const keys=['meter','reading'];
const daily={keys,values:['lux'],numbers:['lux'],timeColumn:'reading',frequency:'day'};
const leap={...daily,start:'2024-02-28',end:'2024-03-02'};
const row=(reading,lux=0,meter='L')=>({meter,reading,lux});
const logs=dates=>dates.map(x=>typeof x==='string'?row(x):x);
const check=(start,end)=>plan([{...daily,start,end}]).checks[0];
async function compare(left,right,by){
  const join={a:1,b:2,left:keys,right:keys};
  if(by!==undefined)join.shift={unit:'day',by};
  const p=plan([daily,daily],[join]);
  const parts=await Promise.all(p.checks.map((c,i)=>collect(c,logs(i?right:left))));
  return proofRun.report({plan:p,index:[]},parts).joins[0];
}

for(const sep of ['-','/','.'])for(const [order,dates] of [
  ['DMY',['01-03-2024','02-03-2024','29-02-2024','28-02-2024','27-02-2024','03-03-2024']],
  ['MDY',['03-01-2024','03-02-2024','02-29-2024','02-28-2024','02-27-2024','03-03-2024']]
]){
  test('daily '+order+' '+sep+' uses later evidence, includes both bounds and preserves zero and original keys',async()=>{
    const raw=dates.map(d=>d.replaceAll('-',sep));
    const csv=['meter,reading,lux',...raw.map((d,i)=>['L',d,i].join(','))].join('\n');
    const {receipt:r,table}=await collect(plan([leap]).checks[0],csv);
    assert.deepEqual(table.rows.map(x=>x[1]),raw);
    assert.deepEqual([r.scoped,r.complete,r.time.dayOrder,r.time.granularity],[4,4,order,{day:4}]);
    assert.deepEqual(r.time.periods,{frequency:'day',expected:4,observed:4,complete:4,
      missing:[],missingComplete:[],unknown:0,grainMismatch:0});
    assert.deepEqual(r.periodPanel,{units:1,full:1,required:4,withDuplicates:0});
  });
}

test('the whole column decides, including late evidence outside the date and entity filters',async()=>{
  const request={...daily,start:'2024-03-01',end:'2024-03-02',where:[{column:'meter',values:['L']}]};
  const data=[row('1/3/2024'),row('2/3/2024'),...Array.from({length:270},(_,i)=>row('3/4/2024',i,'M')),row('31/1/2024',7,'M')];
  for(const rows of [data,data.slice().reverse()]){
    const r=await one(request,rows);
    assert.deepEqual([r.time.dayOrder,r.complete,r.periodPanel.full],['DMY',2,1]);
  }
  const conflict=await one(request,[...data,row('01.31.2024',4,'M')]);
  assert.deepEqual([conflict.complete,conflict.time.ambiguous,conflict.time.periods.unknown,conflict.periodPanel.full],[0,2,2,0]);
  assert.match(conflict.flags.join(' '),/冲突/);
});

test('a matching window, a language hint, an equal pair and impossible dates supply no evidence',async()=>{
  const data=logs(['03/01/2024','03/03/2024','31/04/2024','29/02/2023','02/30/2024','00/12/2024','01/02-2024','02/2024','2024-02-28']);
  const r=await one({...leap,source:'US light meters · 月日年'},data);
  assert.deepEqual([r.scoped,r.complete,r.time.invalid,r.time.ambiguous,r.time.periods.unknown],[1,1,6,2,8]);
  assert.deepEqual(r.time.periods.missingComplete,['2024-02-29','2024-03-01','2024-03-02']);
  assert.equal(r.periodPanel.full,0);
});

test('opposite decisive days never select an order by majority, row order or separator',async()=>{
  const data=logs(['28.02.2024','29.02.2024','01.03.2024','02.28.2024','2024-03-02']);
  for(const rows of [data,data.slice().reverse()]){
    const r=await one(leap,rows);
    assert.deepEqual([r.complete,r.time.ambiguous,r.time.periods.observed,r.time.periods.unknown],[1,4,1,4]);
    assert.deepEqual(r.time.periods.missing,['2024-02-28','2024-02-29','2024-03-01']);
  }
});

test('Gregorian century rules, an unreadable measure and coarse dates are checked separately',async()=>{
  const r=await one({...daily,start:'2000-02-28',end:'2000-03-01'},
    logs(['29.02.1900','29.02.2100','28.02.2000','29.02.2000',row('1.3.2000',null),'2000-02']));
  assert.deepEqual([r.time.invalid,r.time.ambiguous,r.time.periods.unknown],[2,1,3]);
  assert.deepEqual([r.time.periods.observed,r.time.periods.complete,r.time.periods.missingComplete],[3,2,['2000-03-01']]);
  const coarse=await one({...daily,start:'2024-02',end:'2024-02'},logs(['2024-02','202402','29.02.2024']));
  assert.deepEqual([coarse.time.periods.grainMismatch,coarse.time.periods.observed,coarse.time.periods.complete],[2,1,1]);
  assert.equal(coarse.periodPanel.full,0);
});

test('explicit shifts use each side independently, raw joins retain spelling and reject contradictory dates',async()=>{
  const left=['28/02/2024','29/02/2024','01/03/2024'],right=['02/29/2024','03/01/2024','03/02/2024'];
  assert.equal((await compare(left,right,1)).uniqueIntersection,3);
  assert.equal((await compare(left,right,0)).uniqueIntersection,2);
  assert.equal((await compare(left,['2024-02-28','2024-02-29','2024-03-01'])).common,0);
  const different=await compare(['28/02/2024','03/04/2024','05/05/2024'],['02/28/2024','03/04/2024','05/05/2024']);
  assert.deepEqual([different.common,different.uniqueIntersection],[1,1]);
});

test('duplicate civil days with a missing observation fail strict coverage and pairing',async()=>{
  const data=logs(['29-02-2024',row('2024-02-29',null),'01-03-2024']);
  const r=await one({...leap,start:'2024-02-29',end:'2024-03-01'},data);
  assert.deepEqual([r.keys.distinct,r.periodPanel.withDuplicates,r.periodPanel.full,r.time.periods.complete],[3,1,0,1]);
  assert.deepEqual(r.time.periods.missingComplete,['2024-02-29']);
  const j=await compare(data,['2024-03-01','2024-03-02'],1);
  assert.deepEqual([j.oneToOne,j.uniqueIntersection],[2,1]);
});

test('unresolved, mixed, invalid or non-daily inputs cannot produce a shifted pair',async()=>{
  for(const left of [['01-03-2024'],['01-03-2024','13-03-2024','03-14-2024'],
    ['29-02-2024','30-02-2024'],['29-02-2024','2024-02']]){
    const j=await compare(left,['2024-03-01','2024-03-02'],1);
    assert.ok(j.reason&&!('common' in j)&&!('uniqueIntersection' in j));
  }
});

test('a matching month or year cannot supply a raw daily pair even without window bounds',async()=>{
  const data=['2024-02','202402','2024','2024-02-29T14:50:00Z','29-02-2024'];
  const j=await compare(data,data);
  assert.deepEqual([j.common,j.oneToOne,j.uniqueIntersection,j.missing],[1,1,1,[4,4]]);
  assert.match(j.note,/非日粒度/);
});

test('the existing single-key legacy range repair still requires every nonempty date to be resolved',async()=>{
  const c={...daily,keys:['meter','date'],timeColumn:null,time:'2024-2024',start:'2024',end:'2024'};
  const rows=dates=>dates.map(date=>({meter:'L',date,lux:0}));
  const r=await one(c,rows(['01-03-2024','29-02-2024']));
  assert.deepEqual([r.time.inferred,r.time.column,r.time.periods.complete],[true,'date',2]);
  for(const dates of [['01-03-2024'],['29-02-2024','02-29-2024'],['29-02-2024','31-02-2024']]){
    const bad=await one(c,rows(dates));
    assert.deepEqual([bad.scoped,bad.complete,bad.time?.periods],[null,null,undefined]);
  }
});

test('range endpoints establish their own order without affecting metadata or the observed column',async()=>{
  for(const [start,end,a,b] of [
    ['03-04-2018','28-05-2018','2018-04-03','2018-05-28'],
    ['02/29/2024','03/01/2024','2024-02-29','2024-03-01'],
    ['29.2.2000',null,'2000-02-29',null],
    ['2024-02-01','02/29/2024','2024-02-01','2024-02-29']
  ]){
    const c=check(start,end);
    assert.deepEqual([c.start,c.end,c.issues],[a,b,[]]);
  }
  const r=await one({...daily,start:'28-02-2024',end:'02-03-2024'},logs(['02/29/2024','03/01/2024']));
  assert.deepEqual([r.time.dayOrder,r.complete,r.time.periods.expected],['MDY',2,4]);
  const unresolved=await one({...daily,start:'28-02-2024',end:'02-03-2024'},logs(['01-03-2024']));
  assert.deepEqual([unresolved.time.ambiguous,unresolved.complete],[1,0]);
  assert.equal(proofPlan.calendarDay('29-02-2024'),'');
});

test('ambiguous, conflicting or impossible bounds retain issues even when the response contains evidence',async()=>{
  for(const [a,b] of [['03/04/2024','04/01/2024'],['03/04/2024',null],['02/29/2024','31/03/2024'],
    ['03/04/2024','28-05-2024'],['29-02-2023','28-03-2023'],['03/04/2024','2024-05-28']]){
    assert.ok(check(a,b).issues.length);
    const r=await one({...daily,start:a,end:b},logs(['28/02/2024','29/02/2024']));
    assert.deepEqual([r.scoped,r.complete,r.time?.periods],[null,null,undefined]);
  }
});
