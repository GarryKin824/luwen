// The checks consume a proposed plan. No network or user records.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const api=vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../src/web/src/design-check.js'),'utf8')+'\ndesignCheck');
const make=(fields={})=>({question:'现场观察',unit:'每行一次观察',variables:[{name:'人数',measure:'计数'}],method:'按组比较',steps:['先试记'],fallback:'换时段',...fields});
test('conditional and joint proportions differ',()=>{
 const method='室内人数为0且设备运行次数/该组巡查次数';
 const p=api.plan(make({question:'比较无人时设备运行的比例',unit:'每行一次巡查',method}));
 assert.match(p.method,/该组室内人数为0的巡查次数/);
 assert.match(p.method,/分母为零/);
 assert.equal(api.plan(make({question:'比较无人且设备运行占全部巡查的比例',method})).method,method);
});
test('site × day × visits, with sampled days and observed counts left intact',()=>{
 const unit='6家门店，连续4天，每天3次，共24次观察，每行是一家门店的一次观察';
 const p=api.plan(make({unit,steps:['核对班次，共24条','实际回收共24条']}));
 assert.match(p.unit,/计划72次观察/);assert.match(p.steps[0],/计划72条/);assert.match(p.steps[1],/共24条/);
 for(const except of ['轮换','预计','每次抽查','实际记录'])assert.equal(api.plan(make({unit:except+unit})).unit,except+unit);
});
test('ordered survey categories and ineligible responses',()=>{
 const survey=()=>make({question:'同班问卷调查',variables:[{name:'候车时间',measure:'<3分钟、3–6分钟、6–9分钟、>9分钟；可取组中值折算分钟'}],
   method:'按秩相关比较',steps:['按组中值（1.5、4.5、7.5、10.5分钟）折算','剔除关键题缺失'],fallback:'扩大到多个班，另找2个班'});
 const p=api.plan(survey(),'只调查同班');
 assert.match(p.variables[0].measure,/3分钟至不足6分钟、6分钟至9分钟、超过9分钟、未经历/);
 assert.doesNotMatch(p.steps[0],/中值/);assert.match(p.steps[1],/不含/);
 assert.match(p.fallback,/许可/);
 assert.deepEqual(api.plan(structuredClone(p),'只调查同班'),p);
 assert.match(api.plan(survey(),'近似换算作敏感性检查').variables[0].measure,/组中值/);
 assert.doesNotMatch(api.summary(p,make(),'变量与抽样不变'),/不变/);
 const multi=survey();multi.question='不同班问卷调查';assert.equal(api.plan(multi).fallback,survey().fallback);
});
test('a schedule is not a survey variable, requested diary studies survive',()=>{
 const create=()=>make({question:'在多个班级开展出行调查，并记录每人每天活动？',unit:'两天内每行一名学生',
   method:'抽取样本，再记录每人每天活动，汇总各班构成',
   variables:[{name:'人数',measure:'人数'},{name:'活动',measure:'每天记录'},{name:'调查组成员分工',measure:'排班'}],
   steps:['按各班人数分配名额','每人每天记录活动']});
 const p=api.plan(create(),'两个人各自哪天做什么',make());
 assert.equal(p.variables.length,1);assert.match(p.steps[1],/次日/);assert.doesNotMatch(p.method,/每天/);
 assert.equal(api.plan(create(),'同时补分工和每天记录活动',make()).variables.length,2);
});
test('capacity and stop rules are warnings, not mandatory recruitment',()=>{
 const raw='观察安排：5天 × 2时段 = 10个可用窗，每人最多3窗，预计12个窗。\n停收时仍在排队者记未完成。\n离场时仍在队列者记未完成。\n主分析剔除该时段记录。\n主分析剔除该时段A/D。';
 const d=api.draft(raw,'',3);assert.match(d,/至多覆盖 9/);assert.match(d,/只记一次/);assert.match(d,/分子和分母/);assert.equal(api.draft(d,'',3),d);
 assert.match(d,/若采用草稿/);
 assert.doesNotMatch(api.notes(raw,'每人最多4窗',3).join(''),/至多覆盖 9|若采用草稿/);
 assert.match(api.notes(raw,'每人最多2窗',3).join(''),/至多覆盖 6/);
 const valid='观察安排：5天 × 2时段 = 10个可用窗，每人最多3窗，预计8个窗。';
 assert.equal(api.draft(valid,'',3),valid);
});
test('do not imply an unobserved totals row',()=>{
 const p=make({question:'按原表核算',steps:['核对明细与表内合计一致，留存依据。','合计行不重复计入。']});
 assert.match(api.plan(p).steps[0],/^若/);assert.equal(p.steps[1],'合计行不重复计入。');
});
test('service start determines the wait independently of service end',()=>{
 const draft='现场排队观察。停收时仍在队列，离场时仍在排队。开始服务后需等到服务结束。';
 assert.match(api.notes(draft,'',2).join(''),/开始服务.*等待时长.*服务时长.*留空/);
 assert.equal(api.notes(draft,'停收即终止观察',2).length,0);
});
test('match a future outcome to the next exchange date without shifting same-day inputs',()=>{
 const raw={name:'次日收益',measure:'计算t+1日收益；与t日按交易日期匹配，单位%。'};
 const spot={name:'当日价格',measure:'收盘价与净值按交易日期匹配。'};
 const prior={name:'次日收益',measure:'已前移一日；与t日按交易日期匹配。'};
 const p=api.plan(make({question:'当日成交量与下一交易日收益有何关系？',variables:[{...raw},{...spot},{...prior}]}));
 assert.match(p.variables[0].measure,/交易所日历.*下一交易日/);
 assert.doesNotMatch(p.variables[0].measure,/与t日按交易日期匹配/);
 assert.equal(p.variables[1].measure,spot.measure);
 assert.equal(p.variables[2].measure,prior.measure);
 assert.deepEqual(api.plan(structuredClone(p)),p);
});

test('an inconsistent lower-bound formula follows independently confirmed bin widths',()=>{
 const makePlan=(method,measure)=>make({question:'统计各区间的频数。',method,variables:[{name:'分组',measure}]});
 const rule='宽度为 2.5 的左闭右开区间 [a, a+7.5)。';
 const confirmed='分箱按[5,7.5)、[7.5,10)继续。';
 assert.equal(api.plan(makePlan(rule,confirmed)).method,'宽度为 2.5 的左闭右开区间 [a, a + 2.5)。');
 for(const m of ['分箱按[5,7.5)','分箱按[5,7.5)、(7.5,10]','分组为[5,7.5)、[8,10.5)',confirmed+'另设箱宽 1。',confirmed+'其余不等宽。']){
   assert.equal(api.plan(makePlan(rule,m)).method,rule);
 }
});
