'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {one,basic} = require('./core.cjs');

const region = {keys:['地区'],values:['产量'],numbers:['产量']};
const html = '<table><thead><tr><th>地区</th><th>产量</th></tr></thead>'+
  '<tbody><tr><td>甲区</td><td>10</td></tr><tr><td>乙区</td><td>20</td></tr></tbody>'+
  '<tfoot><tr><td>合计</td><td>30</td></tr></tfoot></table>';
const csv = '地区,产量\n甲区,10\n乙区,20\n合计,30';
for (const [format,data] of [['HTML',html],['CSV',csv]]) {
  test('I · '+format+' 地区明细和合计同时出现时需区分', async () => {
    const r = await one(region,data);
    assert.equal(r.kind,'rows');
    assert.ok(r.complete>=2,'明细仍应可读');
    const explained = r.aggregated || /合计|小计|总计|汇总|合并统计/.test(r.flags.join(' '));
    assert.ok(r.complete===2 || explained,'两条地区和一条合计被当作 '+r.complete+' 条普通明细');
  });
  test('I · '+format+' 明确筛选合计时保留合计值',async () => {
    const r = await one({...region,where:[{column:'地区',values:['合计']}]},data);
    assert.equal(r.complete,1);
  });
}

const forecasts = [{id:'A',value:30},{id:'B',value:90}];
const request = {...basic,find:'只核对已发生的观测值'};
function noSilentSubstitution(r) {
  const forecast = /^forecasts?$/.test(r.section || '');
  const explained = /预测|预报|拟合|推算|forecast|实测/.test((r.flags || []).join(' '));
  assert.ok(!forecast || !r.complete || explained,'实测组未核验，直接以 '+r.section+' 的 '+r.complete+' 条预测值作为合格记录');
}

test('I · 明确观测数组为空时，预测数据不能无提示补位',async () => {
  const r = await one(request,{observations:[],forecasts});
  noSilentSubstitution(r);
});

test('I · 首八条无值、第九条有值的观测组应可识别',async () => {
  const observations = Array.from({length:9},(_,i)=>i===8?{id:'Y8',value:7}:{id:'Y'+i});
  const r = await one(request,{observations,forecasts});
  noSilentSubstitution(r);
  if (r.section==='observations') assert.deepEqual([r.rows,r.complete],[9,1]);
});

test('I · 单独的预测产品仍可在明确请求预测时使用',async () => {
  const r = await one({...basic,find:'核查预测值',terms:['forecasts']},{forecasts});
  assert.equal(r.complete,2);
});

test('I · JSON 二维表允许字段定义通过 id 指定原列',async () => {
  const fields = [{id:'id',type:'text'},{id:'value',type:'numeric'}];
  const r = await one(basic,{fields,rows:[['A',11],['B',28]]});
  assert.equal(r.kind,'rows',r.error);
  assert.deepEqual(r.names,['id','value']);
  assert.equal(r.complete,2);
});
