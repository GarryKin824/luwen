'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {one,proofRun,proofFiles,proofView,basic,panel}=require('./core.cjs');
test('A filtered-out row is not a missing entry',async()=>{
 const r=await one({...basic,where:[{column:'id',values:['a','b']}]},'id,value\na,0\nb,\nc,7\nd,4');
 assert.equal(r.complete,1);assert.equal(r.scoped,2);assert.equal(r.rows,4);
 assert.match(proofView.status(r),/1 \/ 2 行/);
 assert.match(proofView.scope(r),/读到 4 行，筛选后 2 行/);
});
test('Observed labels do not establish usable values',async()=>{
 const r=await one(basic,'id,value\na,\nb,');
 assert.equal(r.complete,0);
 assert.match(proofRun.conflicts([r],[])[0].why,/全部为空.*value/);
 const t=await one(basic,'id,value\na,left\nb,right');
 assert.match(proofRun.conflicts([t],[])[0].why,/数值.*value/);
 assert.deepEqual(proofRun.conflicts([{...t,role:'local'}],[]),[]);
});
test('Exact headings are not displayed twice and differences are explicit',async()=>{
 assert.match(await panel(basic,'id,value\na,1'),/原表字段/);
 assert.match(await panel(basic,'id,value2\na,1'),/实际原名/);
});
test('Large preview cap is specific to workbook paths',()=>{
 const MB=1048576;
 for(const [path,n]of [['data.XLSX',24],['abc.xlsx/content?part=1',24],['data.zip',8],['data.xlsx.zip',8],['data.csv?file=x.xlsx',8],['raw/data.xlsx/other',8],['data.xlsx#test',24]]){
  assert.equal(proofFiles.cap('https://example.edu/'+path),n*MB,path);
 }
 assert.equal(proofFiles.cap(''),8*MB);
});
test('Wrong content cannot claim a spreadsheet allowance',async()=>{
 await assert.rejects(proofFiles.read(new Uint8Array(8*1048576+1),{url:'https://example.edu/too.xlsx'},basic,{}),/下载内容/);
});

test('Only individually reviewed public links are eligible, never auto-selected',async()=>{
 const {proofPlan,spec}=require('./core.cjs');
 const allowed=['https://publicdata.regionaldata.fr/files/data.csv','https://collections.publicdata.org/api/objects/A123'];
 for(const url of allowed){
  const decision=proofPlan.publicURL(url,spec);
  assert.equal(decision.url,'');assert.equal(decision.manual,url);
  const work=proofRun.preview({checks:[{url,...basic}]},spec,[]);
  assert.deepEqual(work.selected,[]);
  assert.ok(work.requests.every(r=>r.manual));
  assert.deepEqual(proofRun.authorize(work,[],spec),[]);
  assert.equal(proofRun.authorize(work,[url],spec).length,1);
  assert.throws(()=>proofRun.authorize(work,[url+'2'],spec));
  await assert.rejects(proofRun.download(url,spec),/授权/);
  let hits=0,fallback=0;
  const settings={read:async u=>{hits++;assert.equal(u,url);return {error:'no data'}},reader:async()=>{fallback++}};
  await proofRun.run(work,[],spec,settings);assert.equal(hits,0);
  await proofRun.run(work,[url],spec,settings);assert.equal(hits,1);assert.equal(fallback,0);
 }
 for(const url of ['https://publicdata.regionaldata.fr/files/data.csv?id=5','https://publicdata.regionaldata.fr/admin/items.xlsx','https://collections.publicdata.org/api/orders/P123','https://publicdata.regionaldata.fr/file.docx','https://publicdata.regionaldata.fr/api/records/A1','https://data.internal/metrics.csv']){
  const decision=proofPlan.publicURL(url,spec);
  assert.ok(!decision.manual&&!decision.url,url);
 }
});
test('Public lookup retains an explicit source but redacts credentials and links in project text',()=>{
 const {proofDialogue,spec}=require('./core.cjs');
 const url='https://api.data.gov.sg/v1/environment/rainfall';
 const input='请核实 '+url+' 的列名。';
 const source=q=>JSON.parse(proofDialogue.message('plan',q,'',spec,null,'','sources').input).task;
 assert.equal(source(input),input);
 assert.equal(source(input+' '+url+'?id=5'),input+' [链接]');
 assert.equal(source(input+' https://publicdata.regionaldata.fr/sample.csv'),input+' [链接]');
 assert.equal(source(input+' 学号：12345678'),input+' [个人信息]');
 assert.ok(!JSON.parse(proofDialogue.message('plan',input,'Draft',spec).input).task.includes(url));
});
test('Differences in actual headings and absent optional columns survive export and repair',async()=>{
 const {proofDialogue,spec,plan,collect}=require('./core.cjs');
 const options={...basic,optional:['extra'],where:[{column:'id',values:['A']}],source:'River observations'};
 const p=plan([options]),part=await collect(p.checks[0],'id,Value\nA,4\nB,7');
 const report=proofRun.report({plan:p,index:[]},[part]);
 assert.equal(report.receipts[0].complete,1);
 assert.ok(report.conflicts.length===2&&report.conflicts.every(x=>x.level==='note'));
 const refs={plan:{refs:[{title:'数据入口',url:'https://api.data.gov.sg/v1/environment/rainfall'}]},repair:{refs:[{title:'观测说明',url:'https://api.data.gov.sg/v1/environment/air-temperature'}]}};
 const text=proofView.download({result:report,refs});
 for(const s of ['可选列 extra','value → Value','id = A','数据入口','观测说明'])assert.ok(text.includes(s),s);
 const msg=JSON.parse(proofDialogue.message('repair','Question','Draft',spec,report).input);
 assert.equal(msg.trialIssues.length,2);
 const row=msg.evidence.checks[0].records[0];
 assert.deepEqual(row.originalNames,[['value','Value']]);assert.deepEqual(row.missing,['extra']);
});
