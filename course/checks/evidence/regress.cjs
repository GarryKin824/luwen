'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {one, panel, basic, annual, rows, proofView} = require('./core.cjs');

const ranges = [{id:'min',value:1},{id:'max',value:5},{id:'mean',value:3}];
const fields = [{name:'id',type:'text'},{name:'value',type:'integer'}];
const good = [{id:'A',value:20},{id:'B',value:24}];

for (const [name,data,expected] of [
  ['R01 · 同名元数据摘要不得抢占稀疏观测',{metadata:{ranges},data:rows},[2,1]],
  ['R02 · 并列时间和单位说明不得抢占实际数据',{meta:{time:['2020','2021'],units:['kg','kg']},data:rows},[2,1]],
  ['R03 · 字段字典和实际记录共存时读取观测',{fields,rows:good},[2,2]],
  ['R04 · 列名数组和二维矩阵',{columns:['id','value'],data:[['A',20],['B',24]]},[2,2]],
  ['R05 · 三条字段定义不能胜过一条实测',{result:{fields:[{id:'id',type:'text'},{id:'value',type:'numeric'},{id:'note',type:'text'}],records:[{id:'A',value:1}],total:1}},[1,1]],
  ['R06 · 预测数组较长不能胜过明确的观测数组',{predictions:ranges,observations:[{id:'A',value:null}]},[1,0]],
]) test(name, async () => {
  const r = await one(basic,data);
  assert.equal(r.kind,'rows');
  assert.deepEqual([r.rows,r.complete],expected);
});

test('R07 · 观测为空的响应不得按元数据计数', async () => {
  const r = await one(basic,{title:'Overview',metadata:ranges,records:[]});
  assert.ok(r.kind!=='rows' && !r.complete);
});

for (const [name,data,total] of [
  ['R08 · 当页 count 不能覆盖 total_count',{count:2,total_count:97,rows},97],
  ['R09 · 嵌套分页',{meta:{pagination:{total:97,page:1,pageSize:2}},data:rows},97],
  ['R10 · 续页链接',{'@odata.nextLink':'next-page',value:rows},null],
  ['R11 · 二维表总量',{fields:['id','value'],data:[['A',1],['B',2]],total:97},97]
]) test(name, async () => {
  const r = await one(basic,data);
  assert.equal(r.kind,'rows');
  assert.equal(r.partial,true);
  if (total != null) assert.equal(r.page.total,total);
});

const table = (header,body) => '<table><tr>' + header.map(x=>'<th>'+x+'</th>').join('') + '</tr>' +
  body.map(row => '<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('') + '</table>';
test('R12 · 数值列放在表头首、中、尾时一致', async () => {
  const named = [{id:'A',year:'2020',value:42},{id:'B',year:'2021',value:25}];
  for (const names of [['id','year','value'],['id','value','year'],['value','id','year']]) {
    const r = await one(annual,table(names,named.map(obj => names.map(n => obj[n]))));
    assert.equal(r.complete,2,names.join(','));
  }
});

test('R13 · 两个必需量不能共用一个大小写归一后的实际列', async () => {
  const r = await one({keys:['id'],values:['MW','mW'],numbers:['MW','mW']},[{id:'A',mW:7}]);
  assert.equal(r.complete,null);
});

test('R14 · 按发布地公历年核对，带时区的跨年记录不可既齐全又缺年', async () => {
  const r = await one({...annual,end:'2020'},[{id:'A',value:1,year:'2021-01-01T00:00:00+08:00'}]);
  assert.deepEqual([r.complete,r.time.missingComplete,r.panel.withAllYears],[0,[2020],0]);
});

test('R15 · 未见的列与字典列没有实测数，页面不能把布尔值显示为 1', async () => {
  for (const data of [[{id:'A',value_total:1}],{fields}]) {
    const r = await one(basic,data);
    assert.ok(r.fields.find(f=>f.column==='value').numeric==null);
    const html = await panel(basic,data);
    assert.doesNotMatch(html,/<td>—<\/td>\s*<td>[01]<\/td>/);
  }
});

test('R16 · 括号外的分组符和数学负号不会把整列误判为空', async () => {
  const r = await one(basic,table(['id','value'],[['A','1,234.56'],['B','&minus;42']]));
  assert.equal(r.complete,2);
  assert.ok(r.flags.length>0);
});

for (const [name,url] of [
  ['R17 · group_by','https://api.openalex.org/works?group_by=publication_year'],
  ['R18 · group-by','https://api.openalex.org/works?group-by=publication_year'],
  ['R19 · 分组统计字段','https://services.arcgis.com/measure/query?groupByFieldsForStatistics=key&outStatistics=SUM'],
  ['R20 · OData 分组求和','https://data.worldbank.org/observations?$apply=groupby((key),aggregate(value%20with%20sum%20as%20count))']
]) test(name, async () => {
  const r = await one({keys:['key'],values:['count'],numbers:['count']},[{key:'A',count:8},{key:'B',count:10}],{url});
  assert.equal(r.aggregated,true);
  assert.match(proofView.status(r),/汇总/);
});
