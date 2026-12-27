'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {one, paired, basic, annual, rows, proofView} = require('./core.cjs');

test('C01 · 重复键整组排除，包括一条缺值的重复组', async () => {
  const r = await one(basic,[{id:'A',value:1},{id:'A',value:null},{id:'B',value:0},{id:null,value:8},{id:'C',value:'N/A'}]);
  assert.deepEqual(r.keys,{distinct:3,missing:1,duplicateGroups:1,duplicateRows:2});
  assert.deepEqual([r.rows,r.scoped,r.filledRows,r.incomplete,r.complete],[5,5,3,2,1]);
});

test('C02 · 零、负数、科学计数保留，可空列不影响合格数', async () => {
  const r = await one({...basic,optional:['note']},
    'id,value,note\nA,0,\nB,-2.5,\nC,+3e-2,\nD,NaN,\nE,未报,\nF,--,\nG,,\nH,N/A,');
  assert.equal(r.complete,3);
  assert.equal(r.fields.find(x => x.column === 'value').numeric,3);
});

test('C03 · 先按对象和年份筛，面板只统计合格且唯一的记录', async () => {
  const r = await one({...annual,where:[{column:'id',values:['A','B','D']}]},
    'id,year,value\nA,2019,100\nA,2020,0\nA,2021,8\nB,2020,2\nB,2021,\nC,2020,10\nD,2022,13');
  assert.deepEqual([r.scoped,r.filledRows,r.complete],[4,3,3]);
  assert.deepEqual(r.panel,{observedUnits:2,requiredYears:2,withAllYears:1,withMultiple:0,unitYears:3});
  assert.deepEqual(r.filters[0].missing,['D']);
  assert.deepEqual(r.byFilter[0].counts.map(v=>[v.rows,v.filled,v.uniqueComplete]),[[2,2,2],[2,1,1],[0,0,0]]);
});

test('C04 · 起止日均计入，模糊月、无效日期和区间外日期不计', async () => {
  const r = await one({...annual,start:'2020-02-02',end:'2020-02-29',frequency:''},
    'id,year,value\nA,2020-02-01,3\nA,2020-02-02,4\nA,2020-02-29,5\nA,2020-02,6\nA,2020-02-30,7\nA,2020-03-01,8');
  assert.deepEqual([r.complete,r.time.ambiguous,r.time.invalid],[2,1,1]);
});

test('C05 · 缺筛选列时目标行数保持未核定', async () => {
  const r = await one({...basic,where:[{column:'zone',values:['West']}]}, rows);
  assert.deepEqual([r.scoped,r.complete,r.filledRows],[null,null,null]);
});

test('C06 · 相似列、嵌套同名字段及标题文字不能补齐缺失的原列', async () => {
  const r = await one(basic,{title:'value',records:[{id:'A',auction:{value:20},retail:{value:12},value_total:32}]});
  const v = r.fields.find(x => x.column === 'value');
  assert.equal(v.actual,'');
  assert.equal(r.complete,null);
  assert.ok(v.hints.includes('auction.value') && v.hints.includes('retail.value'));
});

test('C07 · 欲核派生比率，分母缺失时不能由分子或已有其他比率替代', async () => {
  const requested = {keys:['id'],values:['events','exposure'],numbers:['events','exposure']};
  const r = await one(requested,[{id:'A',events:4,rate:0.5}]);
  assert.equal(r.complete,null);
  const v = await one(requested,[{id:'A',events:4,exposure:8},{id:'B',events:8,exposure:null}]);
  assert.equal(v.complete,1);
  assert.ok(!v.names.includes('rate'));
});

test('C08 · 关联按原键文本，区分一对一、两种单边重复和多对多', async () => {
  const data = ids => ids.map((id,i) => ({id,value:i}));
  const p = await paired([basic,basic],[data(['A','B','B','C','D','D','01',null]),data(['A','B','C','C','D','D','1'])],[['id'],['id']]);
  const j = p.joins[0];
  assert.deepEqual([j.common,j.oneToOne,j.leftMany,j.rightMany,j.manyToMany],[4,1,1,1,1]);
  assert.deepEqual(j.distinct,[5,5]);
  assert.deepEqual(j.missing,[1,0]);
});

test('C09 · 标准分组和返回上限须同时标记', async () => {
  const url = 'https://data.cityofnewyork.us/resource/demo.json?$select=id,sum(value)&$group=id&$limit=2';
  const r = await one(basic,rows,{url});
  assert.equal(r.partial,true);
  assert.equal(r.aggregated,true);
  assert.match(proofView.status(r),/汇总/);
});

test('C10 · 声明总量、页数及稀疏 JSON-stat 的有值数', async () => {
  const p = await one(basic,[{page:1,pages:6,total:11},rows]);
  assert.equal(p.partial,true);
  assert.equal(p.page.total,11);
  const data = {id:['id','year'],size:[2,2],
    dimension:{id:{category:{index:['A','B']}},year:{category:{index:['2020','2021']}}},
    value:{0:0,2:12,3:13}};
  const q = await one(annual,data);
  assert.deepEqual([q.rows,q.cube.filled,q.cube.missing,q.complete,q.panel.withAllYears],[4,3,1,3,1]);
});

test('C11 · 单行标题和多行空白不应占据 CSV 表头', async () => {
  const r = await one(basic,'年度摘要,2024\n\nid,value\nA,1\nB,2');
  assert.deepEqual(r.names,['id','value']);
  assert.equal(r.complete,2);
});

test('C12 · 只有字段说明或正文提词的页面不证明观测存在', async () => {
  const a = await one(basic,{fields:[{name:'id',type:'text'},{name:'value',type:'integer'}]});
  const b = await one(basic,'<html><title>value</title><p>id value</p></html>');
  assert.deepEqual([a.kind,b.kind],['dictionary','page']);
  assert.ok(a.complete==null && b.complete==null);
});
