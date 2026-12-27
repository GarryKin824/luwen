'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {proofCheck:c,spec}=require('./core.cjs');
const edit=(from,to)=>({from,to,why:'两批各五天。'});
const apply=(answer,...edits)=>c.apply(answer,JSON.stringify({edits}),spec);
test('Corrections use the original positions, in either order, with a reversible record',()=>{
  const a='两批约六天。每批五天，一共六天。[S1]';
  const changes=[edit('两批约六天','两批约十天'),edit('一共六天','一共十天')];
  const out=apply(a,changes[1],changes[0]);
  assert.equal(out.answer,'两批约十天。每批五天，一共十天。[S1]');
  assert.deepEqual(out.changes,changes);assert.equal(out.ignored,0);
  assert.deepEqual(apply(a),{answer:a,changes:[],ignored:0});
});
test('Repeated, absent, overlapping and generated spans do not overwrite the source',()=>{
  const a='每批五天。每批五天。十天可用，第一天交付。';
  const out=apply(a,edit('每批五天','每批一天'),edit('第一天交付','第十天交付'),edit('一天交付','三天交付'),edit('第十天交付','第四天交付'));
  assert.equal(out.ignored,3);assert.equal(out.answer,a.replace('第一天','第十天'));
});
test('A reviewer cannot rewrite a link, split a reference, or inject an inline link',()=>{
  const a='资料 [S1] [说明](https://example.edu/annual/download.csv) 版本一。';
  const b='资料 [13] 详见[全文]与相应的说明';
  for(const [src,from,to]of [[a,'annual','recent'],[a,'download.csv','file.csv'],[a,'资料 [S1','资料 [S2'],[a,'版本一。','https://example.edu/c'],[b,'与相应的','(other.pdf)'],[b,'资料 [13','资料 [14']]){
    const o=apply(src,edit(from,to));assert.equal(o.answer,src);assert.equal(o.ignored,1);
  }
});
test('Invalid table, HTML and multiline changes keep the original answer',()=>{
  const a='|名称|总计|分组依据|';
  for(const to of ['名称改错','名称|十天|','<a>文本','名称\n总计'])assert.equal(apply(a,edit('名称|总计',to)).answer,a);
  assert.throws(()=>c.apply(a,'[]',spec));assert.throws(()=>apply(a,...Array(9).fill(edit('名称|总计','名称|两天'))));
  assert.throws(()=>apply('甲'.repeat(300)+'乙'.repeat(500),edit('甲'.repeat(300),'甲乙')));
  assert.throws(()=>c.apply(a,'invalid',spec));
});
test('The check request omits drafts, internal notes and unapproved data',()=>{
  const original={task:'调整汇报安排，姓名：测试者。',evidence:{checks:[]},draft:'不带到下一轮',notes:'测试注记',trialIssues:['区间不同']};
  const req=c.request(JSON.stringify(original),'十人四天，每人每天工作两小时。',spec);
  assert.equal(req.system,c.system);assert.doesNotMatch(req.input,/测试者|不带到下一轮|测试注记/);assert.match(req.input,/区间不同/);
  for(const obj of [{...original,sampleCounts:[1]},{...original,evidence:{checks:[{records:[{role:'local'}]}]}},{...original,task:''}]){
    assert.throws(()=>c.request(JSON.stringify(obj),'作业',spec));
  }
});
