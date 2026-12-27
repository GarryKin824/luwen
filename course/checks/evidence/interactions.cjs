'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {one, paired, plan, collect, basic, spec, proofRun, proofView, proofDialogue} = require('./core.cjs');

test('M01 · 出现在数据行的搜索词不能盖过明确 CSV 表头', async () => {
  const r = await one({keys:['Code'],values:['Currency'],terms:['USD','million','A0','B0']},
    'Code,Currency,Unit\nA0,USD,million\nB0,CAD,million\nC0,EUR,million\nD0,CNY,million\nE0,GBP,million\nF0,AUD,million');
  assert.deepEqual(r.names,['Code','Currency','Unit']);
  assert.equal(r.complete,6);
});

test('M02 · 不能把同宽 CSV 第一条记录当成推测的字段定义', async () => {
  const r = await one({keys:['city'],values:['population']},
    'collection,field,year\ncity,population,2019\ncounty,weather,2020\ntown,education,2021\nmetro,traffic,2022');
  assert.ok(r.complete==null,'没有 city 或 population 原列，却报告合格数 '+r.complete);
});

test('M03 · 精确测量列优先于另一张表的标题和相似字段', async () => {
  const table = (title,col,values) => '<table><caption>'+title+'</caption><tr><th>地区</th><th>'+col+
    '</th></tr><tr><td>甲</td><td>'+values[0]+'</td></tr><tr><td>乙</td><td>'+values[1]+'</td></tr></table>';
  const exact = table('交通指标','公路里程',[12,14]);
  const near = table('统计年报 2024','公路里程增长率',[3.2,4.8]);
  for (const html of [exact+near,near+exact]) {
    const r = await one({keys:['地区'],values:['公路里程'],numbers:['公路里程'],terms:['统计年报','2024']},html);
    assert.deepEqual(r.names,['地区','公路里程']);
    assert.equal(r.complete,2);
  }
});

test('M04 · 可空字段齐全的 JSON 分组不能挤掉唯一具有必需列的分组', async () => {
  const r = await one({...basic,optional:['note','currency']},
    {rows:[{id:'A',note:'test',currency:'USD'}],records:[{id:'A',value:1}]});
  assert.equal(r.section,'records');
  assert.equal(r.complete,1);
});

test('M05 · 列矩阵和对象数组都按实际列匹配', async () => {
  const r = await one(basic,{columns:['country','note'],rows:[['US','1']],records:[{id:'A',value:1}]});
  assert.equal(r.section,'records');
  assert.equal(r.complete,1);
});

test('M06 · 多个记录组之间也要比较 where 所需的原列', async () => {
  const r = await one({...basic,where:[{column:'country',values:['CN']}]},
    {rows:[{id:'A',value:17}],records:[{id:'A',value:19,country:'CN'}]});
  assert.equal(r.section,'records');
  assert.equal(r.complete,1);
});

test('M07 · 合成的长草稿触发压缩后，分页和汇总标志仍保留', async () => {
  const checks = Array.from({length:6},(_,i) => ({source:'样本表'+i,find:'观察产量变化趋势和年均值'.repeat(15),
    keys:['id','year'],values:['value','denom','country','currency'],numbers:['value','denom'],time:'year',
    start:'2019',end:'2023',frequency:'year',url:'https://data.cityofnewyork.us/resource/demo.json?$group=id,year&$limit=2'}));
  const p = plan(checks);
  const data = [{id:'A',year:2021,value:3,denom:1,country:'A',currency:'USD'},{id:'B',year:2022,value:2,denom:1,country:'B',currency:'GBP'}];
  const parts = await Promise.all(p.checks.map(c => collect(c,data,{url:c.url})));
  const report = proofRun.report({plan:p,index:[]},parts);
  const msg = JSON.parse(proofDialogue.message('final','如何核对六张表的统计值？','统计'.repeat(8000),spec,report).input);
  for (const entry of msg.evidence.checks) {
    const r = entry.records[0];
    assert.equal(r.aggregate,true);
    assert.equal(r.part,true);
  }
});

test('M08 · 不同范围的独立辅助样本不能冒充正式取数的交集', async () => {
  const p = plan([basic,basic],[{a:1,b:2,left:['id'],right:['id']}]);
  const source = await collect(p.checks[0],[{id:'A',country:'CN',value:null}],
    {role:'source',url:'https://data.cityofnewyork.us/resource/demo.json?country=CN'});
  const example = await collect(p.checks[0],[{id:'B',country:'US',value:2}],
    {role:'sample',url:'https://data.cityofnewyork.us/resource/demo.json?$limit=10'});
  const second = await collect(p.checks[1],[{id:'B',country:'US',value:8}],
    {role:'source',url:'https://data.cityofnewyork.us/resource/another.json'});
  const report = proofRun.report({plan:p,index:[]},[source,example,second]);
  const j = report.joins[0];
  assert.ok(!j.common || (j.partial && /辅助|独立/.test(j.note)),JSON.stringify(j));
});

test('M09 · 公开凭据不能以缺少来源的形式携带本地样本推算的交集', async () => {
  const report = await paired([basic,basic],[[{id:'A',value:1}],[{id:'A',value:2}]],
    [['id'],['id']],[{role:'local'},{role:'source'}]);
  const publicEvidence = proofDialogue.slim(report,0);
  assert.ok(!publicEvidence.joins?.some(j=>j.common && !/本机|本地/.test(j.note)),JSON.stringify(publicEvidence.joins));
  const text = proofView.download({result:report});
  assert.ok(!/交集\s*1/.test(text) || /本机|本地/.test(text));
});

test('M10 · 导出的电子表格错误值不算成功采集的文本', async () => {
  const r = await one({keys:['id'],values:['status']},'id,status\nA,#DIV/0!\nB,#REF!\nC,#VALUE!\nD,#NAME?\nE,success');
  assert.equal(r.complete,1);
});

test('M11 · 冲突的显式总量不能被当作已完整核定', async () => {
  const r = await one(basic,{total:2,total_count:97,rows:[{id:'A',value:2},{id:'B',value:3}]});
  assert.ok(r.partial || r.page?.conflict);
  assert.notEqual(r.page?.total,2);
});
