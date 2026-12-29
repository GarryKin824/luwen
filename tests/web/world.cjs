'use strict';
// Build the offline web bundle first. Exercise its real dictionary and
// observations without a browser, provider, credential or network request.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.resolve(__dirname,'../..',p),'utf8');
const DB=JSON.parse(read('dist/index.html').split('id="bundle">')[1].split('</script>')[0]);
const data=JSON.parse(read('src/skill/assets/series.json'));
const scripts=['paths','engine','sourcing','probe','retrieval','registry','local','guide','analytics','tools','evidence','coverage','research','plan'];
const src=scripts.map(n=>read('src/web/src/'+n+'.js')).join('\n');
const api=vm.runInNewContext(src+'\nobs=data;({infer,compute,recipe,studyChecks,tryRequest,localCandidate,applyReview,cleanDesign,checkRequest})',
 {DB,data,document:{addEventListener(){}},modelSession:{secretFree:()=>true},S:{only:false,exclude:new Set()},
  seq:(a,b)=>Array.from({length:Math.max(0,b-a+1)},(_,i)=>a+i)});
const age='SP.POP.65UP.TO.ZS',total='SP.POP.TOTL',edu='SE.XPD.TOTL.GD.ZS',urban='SP.URB.TOTL.IN.ZS';
const run=q=>api.compute(api.infer(q),{},data);
const query='2023 年韩国和中国的 65 岁及以上人口占总人口的比重，哪国高？按韩国减中国，差几个百分点？只用世界银行 WDI，请给能复算的两国原数和指标。';
test('ratio wording, year rows and the two export columns agree',()=>{
 for(const q of [query,query.replace('65 岁','65岁'),query.replace('65 岁及以上人口占总人口的比重','65岁及以上人口占比')]){
  const r=run(q);
  assert.equal(r.keyX,age);assert.equal(r.keyY,undefined);assert.equal(r.view,'time');
  assert.equal(r.rows.length,1);assert.equal(r.keys.length,3);
  assert.match(r.head,/韩国比中国高 4\.02 个百分点/);
  assert.match(r.message,/韩国 − 中国 = \+4\.02/);
  assert.equal(r.comparison.diff,r.rows[0][1]-r.rows[0][2]);
  assert.equal(r.where.join(),'KOR,CHN');
  assert.equal(r.rows[0][1],data.world.series[age].data.KOR[2023-data.world.start]);
  assert.equal(r.rows[0][2],data.world.series[age].data.CHN[2023-data.world.start]);
 }
 const reversed=run(query.replace('按韩国减中国','按中国减韩国'));
 assert.equal(reversed.where.join(),'CHN,KOR');assert.match(reversed.keys[1],/^中国/);
 assert.match(reversed.message,/中国 − 韩国 = −4\.02/);
 assert.equal(reversed.comparison.diff,-run(query).comparison.diff);
 const jp=run('2023年中国与日本65岁及以上人口占总人口比例各为多少，两国相差几个百分点？');
 assert.match(jp.message,/中国 − 日本 = −15\.25/);assert.match(jp.head,/日本比中国高/);
 const trend=run('日本、韩国、葡萄牙2015—2023年每年65岁及以上人口占总人口的百分比');
 assert.equal(trend.rows.length,9);assert.equal(trend.keys.length,4);assert.equal(trend.where.join(),'JPN,KOR,PRT');
 for(const label of ['城镇化率','城镇人口占总人口的比例','城市人口占比']){
  const r=run('用世界银行数据比较 2023 年中国和印度，'+label+'相差多少个百分点？');
  assert.equal(r.keyX,urban);assert.match(r.head,/30\.46 个百分点/);
 }
 for(const label of ['教育支出占 GDP 比重','政府教育支出占国内生产总值的比重']){
  const r=run('2022 年法国和德国的'+label+'相差多少个百分点？');
  assert.equal(r.keyX,edu);assert.equal(r.where.join(),'FRA,DEU');assert.equal(r.rows.length,1);
 }
});
test('preserve independent series and explicit global analysis, reject out-of-scope comparisons',()=>{
 const global=run('2022 年各国教育支出占 GDP 比重与总人口是否相关？');
 assert.equal(global.view,'scatter');assert.equal(global.keyX,edu);assert.equal(global.keyY,total);
 assert.ok(global.rows.length>5);
 const single=run('2000—2023 年韩国65岁及以上人口占总人口的比重与总人口有什么关系？');
 assert.equal(single.view,'dual');assert.equal(single.keyX,age);assert.equal(single.keyY,total);
 const multi=run('2023年韩国与中国的总人口和城镇化率分别是多少？');
 assert.ok(multi.empty);assert.equal(multi.rows.length,0);assert.match(multi.message,/批量取数/);
 for(const text of ['60 岁以上人口占总人口比重','政府教育支出占财政支出的比重','可再生能源发电占总发电量的比例']){
  const a=api.infer('2023 年日本与中国'+text+'相差多少？');
  assert.equal(a.kind,'');assert.ok(a.coverageGap);
 }
});
test('wrong model selectors and reversed variable order cannot displace observed target',async()=>{
 const a=api.infer(query),req=await api.localCandidate(a);
 assert.equal(req.indicators.join(),age);
 const fields=[{name:'65 岁及以上人口占总人口比重',measure:'65 岁及以上人口占总人口的比例，%'},
  {name:'总人口',measure:'年中人口，人'}];
 for(const variables of [fields,[...fields].reverse()]){
  const plan=api.cleanDesign({question:query,unit:'每国一行',method:'取差',variables,steps:['每国一行'],limitation:'仅取到总人口',fallback:'另查占比'});
  const {checks}=api.studyChecks(plan,query,data.world);
  assert.equal(checks.find(v=>v?.code===age).status,'observed');
  for(const indicators of [[total],[total,age],null,[age]]){
   let trial=await api.tryRequest(indicators&&{...req,indicators},a,plan,true);
   if(!trial.report)trial=await api.tryRequest(req,a,plan,true);
   trial.query=query;
   assert.equal(trial.report.keyX,age);
   const result=api.applyReview({...plan,use_data:false,sources:[null,null]},plan,[[],[]],trial,checks);
   assert.ok(result.ok);assert.equal(result.plan.request.indicators.join(),age);
   assert.match(result.plan.unit,/每年一行.*年份、韩国、中国/);
   assert.match(result.plan.method,/韩国减中国/);assert.doesNotMatch(result.plan.limitation,/仅取到/);
  }
 }
 assert.throws(()=>api.checkRequest({...req,extra:'x'},query));
 assert.throws(()=>api.checkRequest({...req,indicators:[age,total]},query));
});
test('a missing value stays empty and never becomes a difference or another series',()=>{
 const a=api.infer(query),row=data.world.series[age].data.KOR,i=2023-data.world.start,original=row[i];
 try{
  row[i]=null;
  const r=api.compute(a,{},data);
  assert.match(r.head,/缺少韩国/);assert.equal(r.comparison,undefined);
  assert.equal(r.rows[0][1],null);assert.equal(r.keyX,age);
 }finally{row[i]=original}
});
