'use strict';
// Node 24. Synthetic records only. No model, filesystem fixtures or requests.
// Run from the project root with node --test dev/period-tests/period.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const {one} = require('./core.cjs');

const config = (key, time, value, frequency, start, end) => ({
  keys:[key,time],values:[value],numbers:[value],time,frequency,start,end
});
function comparePart(actual, expected, name) {
  assert.ok(actual, name+' 未返回');
  const keys = Object.keys(expected);
  assert.deepEqual(Object.fromEntries(keys.map(k=>[k,actual[k]])),expected,name);
}
function periods(result,frequency,expected,observed,complete,missing,missingComplete,extra={}) {
  assert.equal(result.kind,'rows',result.error);
  comparePart(result.time?.periods,{frequency,expected,observed,complete,missing,missingComplete,
    unknown:0,grainMismatch:0,...extra},'time.periods');
}
function panel(result,units,full,required,withDuplicates=0) {
  comparePart(result.periodPanel,{units,full,required,withDuplicates},'periodPanel');
}
function unresolved(result) {
  assert.ok(result.scoped==null && result.complete==null,'未确定时间列，却给出目标计数');
  assert.ok(result.time?.periods==null && result.periodPanel==null,'未确定时间列，却判定期间覆盖');
}

const weather = {keys:['station','year'],values:['rain'],numbers:['rain'],time:'2020-2022',start:'2020',end:'2022',frequency:'year'};
const rain = [
  {station:'F',year:'2019',rain:50}, {station:'F',year:'2020',rain:0},
  {station:'F',year:'2021',rain:13}, {station:'F',year:'2022',rain:8},
  {station:'F',year:'2023',rain:12}
];

test('T01 气象调查 · 将期间误写在 time 中，唯一原年列且已列为真实键',async () => {
  const r = await one(weather,rain);
  assert.equal(r.time?.column,'year');
  assert.equal(r.time?.inferred,true);
  assert.equal(r.scoped,3);
  assert.equal(r.complete,3);
  periods(r,'year',3,3,3,[],[]);
  panel(r,1,1,3);
  unresolved(await one({...weather,start:null,end:null},rain));
  unresolved(await one({...weather,end:'2023'},rain));
});

test('T02 观测年和发布年并存 · 两个可解释时间列时不自动选择',async () => {
  const data = rain.map(row=>({...row,date:String(+row.year+1)}));
  const r = await one({...weather,keys:['station','year','date']},data);
  unresolved(r);
});

test('T03 误写原列名或没有其他真实键时不能按相似名称换列',async () => {
  const badColumn = await one({...weather,time:'observed_year',start:'2020',end:'2022'},rain);
  unresolved(badColumn);
  unresolved(await one({...weather,keys:['station']},rain));
  unresolved(await one({...weather,timeColumn:'2020-2022'},rain));
  const noKey = await one({...weather,keys:['station','year','instrument']},rain);
  assert.ok(noKey.complete==null && noKey.periodPanel==null,'缺真实键时不能判定完整记录或对象覆盖');
});

test('T04 数字 timeColumn 是原表列名，不能被当成选取的年份',async () => {
  const check = {...config('site','2021','depth','year','2019','2020'),timeColumn:'2021'};
  delete check.time;
  const raw = [{site:'L',year:2021,'2021':2019,depth:3},{site:'L',year:2022,'2021':2020,depth:6}];
  const r = await one(check,raw);
  assert.equal(r.complete,2);
  periods(r,'year',2,2,2,[],[]);
  panel(r,1,1,2);
  const absent = await one({...check,keys:['site','year']},raw.map(({site,year,depth})=>({site,year,depth})));
  unresolved(absent);
});

test('T05 古籍数字化 · 见到年份但没有数值，区别于完全缺年',async () => {
  const check = config('馆','年度','卷数','year','2019','2023');
  const r = await one(check,'馆,年度,卷数\n甲,2023,21\n甲,2020,\n甲,2019,0\n甲,2022,11');
  periods(r,'year',5,4,3,['2021'],['2020','2021']);
  assert.deepEqual(r.time.missing,[2021]);
  assert.deepEqual(r.time.missingComplete,[2020,2021]);
  panel(r,1,0,5);
});

test('T06 交通调查 · 跨年四个季度，边界外季度排除，零值有效',async () => {
  const check = config('port','quarter','arrivals','quarter','2022-Q3','2023-Q2');
  const r = await one(check,'port,quarter,arrivals\nP,2022Q2,13\nP,2022Q3,0\nP,2022-Q4,\nP,2023-Q2,18\nP,2023Q3,22');
  periods(r,'quarter',4,3,2,['2023-Q1'],['2022-Q4','2023-Q1']);
  panel(r,1,0,4);
});

test('T07 用电调查 · 全表季度齐全，两个地区各只覆盖两个季度',async () => {
  const check = config('region','period','mwh','quarter','2021','2021');
  const r = await one(check,'region,period,mwh\nN,2021Q1,2\nN,2021Q3,1\nS,2021Q2,3\nS,2021Q4,4');
  periods(r,'quarter',4,4,4,[],[]);
  panel(r,2,0,4);
});

test('T08 水质监测 · 跨年含闰月，筛选外的站点不能填补缺月',async () => {
  const check = {...config('station','month','oxygen','month','2023-11','2024-03'),
    where:[{column:'station',values:['A']}]};
  const r = await one(check,'station,month,oxygen\nA,2023-11,4\nB,2023-12,5\nA,2024-01,6\nA,202402,4\nA,2024-03,NA\nA,2024-04,7');
  periods(r,'month',5,4,3,['2023-12'],['2023-12','2024-03']);
  panel(r,1,0,5);
});

test('T09 月频 · 闰日、季度、年度记录均不能冒充月份，非法日期单独计',async () => {
  const check = config('station','period','temperature','month','2024','2024');
  const r = await one(check,'station,period,temperature\nS,2024-01,-2\nS,2024-02-29,5\nS,2024Q2,6\nS,2024,6\nS,2024-13,2');
  const gaps = ['2024-02','2024-03','2024-04','2024-05','2024-06','2024-07','2024-08','2024-09','2024-10','2024-11','2024-12'];
  periods(r,'month',12,1,1,gaps,gaps,{grainMismatch:3,unknown:1});
  panel(r,1,0,12);
});

test('T10 季频 · 月初、日和半年记录不能替代季度',async () => {
  const check = config('lab','period','tests','quarter','2023','2023');
  const r = await one(check,'lab,period,tests\nL,2023-01,6\nL,2023-04-01,3\nL,2023H2,22\nL,2023Q4,7');
  const gaps = ['2023-Q1','2023-Q2','2023-Q3'];
  periods(r,'quarter',4,1,1,gaps,gaps,{grainMismatch:3});
  panel(r,1,0,4);
});

test('T11 年频 · 公历年内出现单月和单季不代表年度实测',async () => {
  const check = config('site','period','yield','year','2022','2024');
  const r = await one(check,'site,period,yield\nS,2022,2\nS,2023-12,3\nS,2024Q1,4');
  periods(r,'year',3,1,1,['2023','2024'],['2023','2024'],{grainMismatch:2});
  panel(r,1,0,3);
  assert.ok(!r.panel?.withAllYears,'非年度记录不能被旧面板判为逐年合格');
  for (const [start,end,a,b] of [
    ['2023-Q4','2024-Q1','2023Q4','2024Q1'],
    ['2023-07','2024-06','2023-12','2024-01']
  ]) {
    const short = await one({...check,start,end},[{site:'A',period:a,yield:7},{site:'A',period:b,yield:4}]);
    assert.ok(!short.panel?.withAllYears && !short.periodPanel?.full,
      start+' 至 '+end+' 只覆盖部分年度，旧面板不应判定完整');
  }
});

test('T12 设备巡检 · 按时间以外的复合键核对象，重复的月份不算齐全',async () => {
  const check = {...config('site','period','hours','month','2024-01','2024-02'),keys:['site','period','device']};
  const raw = 'site,period,device,hours\nN,2024-01,A,9\nN,2024-02,A,8\nN,2024-01,B,5\nN,2024-02,B,2\nN,2024-02,B,7';
  const r = await one(check,raw);
  assert.equal(r.complete,3);
  periods(r,'month',2,2,2,[],[]);
  panel(r,2,1,2,1);
  // Different spellings of one period for one series are still duplicates.
  for (const [freq,canonical,alternate] of [['month','2024-01','202401'],['quarter','2024-Q1','2024Q1']]) {
    const c = config('site','period','hours',freq,canonical,canonical);
    const d = await one(c,[{site:'N',period:canonical,hours:1},{site:'N',period:alternate,hours:2}]);
    panel(d,1,0,1,1);
    periods(d,freq,1,1,0,[],[canonical]);
  }
});
