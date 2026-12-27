'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {proofRun:run,proofPlan:plan,proofDialogue:chat,spec,basic,one}=require('./core.cjs');
const source='https://data.institute.edu.cn/release/20250101/table.html';
const original={checks:[{...basic,url:source,anchors:['定价数量','未公开']}],needs:['调查用表']};
const mail='student@example.invalid';
test('公开发布地址中的日期与附件号不应被脱敏打断',()=>{
  const sentence='附件 [A]('+source+')，另见 https://data.institute.edu.cn/docs/2023010177492109(1).pdf';
  assert.equal(chat.safeText(sentence,spec,true),sentence);
  assert.doesNotMatch(chat.safeText(sentence,spec),/https:/);
  assert.doesNotMatch(chat.safeText('邮箱 '+mail+' 姓名：某同学 学号：780000001',spec,true),/student@|某同学|780000001/);
});
test('给出链接不代表授予跨站读取，也不能换路径',async()=>{
  const work=run.preview(original,spec);let attempts=0;
  const read=async()=>{attempts++;return {status:403,error:'未获准'}};
  assert.ok(work.selected.includes(source));
  assert.throws(()=>run.authorize(work,[source+'?y=2010'],spec));
  await run.run(work,[],spec,{read});
  assert.equal(attempts,0);
  for(const u of ['https://portal.university.edu.cn.other.net/data','https://sso.university.edu.cn/file','https://intranet.university.edu.cn/file','https://user@example.edu.cn/','https://example.edu.cn/login','https://example.edu.cn/a?session=secret','https://localhost/','https://secure.gov.cn/../info']){
    assert.ok(!plan.publicURL(u,spec).url,u);
  }
});
test('网页代读文本不能当数据行，且程序不对拒绝访问的页面代读',async()=>{
  const work=run.preview(original,spec);let called=0;
  const reader=async url=>{
    called++;assert.equal(url,source);
    return {readerStatus:200,bytes:new TextEncoder().encode('id,value\n定价数量,28\n乙,30'),type:'text/markdown'};
  };
  const denied=await run.run(work,[source],spec,{read:async()=>({error:'拒绝',status:403}),reader});
  assert.equal(called,0);assert.equal(denied.report.receipts[0].kind,'failed');
  const result=await run.run(work,[source],spec,{read:async()=>({error:'直读失败',status:null}),reader});
  const r=result.report.receipts[0];
  assert.equal(called,1);assert.equal(r.kind,'page');assert.equal(r.status,null);
  assert.equal(r.readerStatus,200);assert.deepEqual(r.cues,['定价数量']);
  assert.ok(!r.complete&&!JSON.stringify(result.report).includes('乙,30'));
});
test('同一原文短语出现在导航或说明中，不证明字段可用',async()=>{
  const r=await one({anchors:['地区分布','年龄分布'],values:['年龄分布']},'<html><p>2025年 地区分布</p><script>年龄分布</script></html>');
  assert.deepEqual(r.cues,['地区分布']);assert.notEqual(r.kind,'rows');assert.ok(!r.complete);
});
test('本机表格完全排除在公开核对和模型证据之外',()=>{
  const work=run.preview(original,spec);
  const r=run.report(work,[{receipt:{id:'S1',role:'local',names:['ONLY_LOCAL'],complete:4937}}]);
  assert.equal(r.receipts.length,0);assert.doesNotMatch(JSON.stringify(chat.reduce(r,10000)),/ONLY_LOCAL|4937/);
});
test('页内解析、原始计数、试样和经筛选计数保持独立',async()=>{
  const r=await one({keys:['地区'],values:['数值'],anchors:['甲区','统计摘要'],where:[{column:'地区',values:['甲区']}]},'<p>统计摘要</p><table><tr><th>地区</th><th>数值</th></tr><tr><td>甲区</td><td>11</td></tr><tr><td>乙区</td><td>13</td></tr></table>');
  assert.ok(r.cues?.includes('统计摘要'));assert.deepEqual([r.rows,r.scoped,r.complete],[2,1,1]);
});

