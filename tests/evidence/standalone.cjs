'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {proofRun:r,spec,plan,one,basic,proofCheck:c,proofPlan}=require('./core.cjs');
const bytes=s=>new TextEncoder().encode(s);
const load=(s,sheet)=>r.openLocal(bytes(s),spec,sheet);
const source='id,value,city\nitemA,0,privateZ\nitemB,23,privateX\nitemB,17,privateX\nitemC,N/A,privateY\nitemD,text,\n,5,privateK';
test('A local count needs no model or proposal and never serializes cells',async()=>{
 const file=await load(source),summary=choice=>r.localSummary(file,choice,spec);
 const pre=summary({});
 a.equal(pre.rows,6);a.equal(pre.filled,null);a.equal(pre.complete,null);
 a.deepEqual(pre.columns.map(c=>[c.position,c.missing,c.numeric]),[[1,1,0],[2,1,4],[3,1,0]]);
 for(const req of [{keys:[1]},{numeric:[2]},{required:[2]},{keys:[1],numeric:[2],required:[3]}])
  a.doesNotMatch(JSON.stringify(summary(req)),/private|itemA|itemB|itemC|itemD|fileName|samples/);
 const before=summary({keys:[1],numeric:[2],required:[3]});
 a.deepEqual(before.keys,{missing:1,distinct:4,duplicateGroups:1,duplicateRows:2});
 a.equal(before.complete,1);a.equal(before.filled,4);
 a.equal(summary({required:[2]}).filled,5);a.equal(summary({numeric:[2]}).filled,4);
 a.equal(summary({keys:[1]}).filled,null);
 a.deepEqual(summary({keys:[1],numeric:[2],required:[3]}),before);
 for(const bad of [{keys:[1,1]},{keys:[2],required:[2]},{numeric:['2']},{keys:[0]},{required:[9]},
    {numeric:[NaN]},{keys:['id']},{required:4},{keys:[3],url:'https://example.org'},{values:[1]},null])
    a.throws(()=>r.localSummary(file,bad,spec));
 await a.rejects(load(source,'unknown'));
 await a.rejects(load('id,id,num\nA,1,5\nB,2,7'));
 await a.rejects(load('id,value\n'));
 await a.rejects(load(''));
});
test('Composite identifiers distinguish repeated locations and zero is a value',async()=>{
 const f=await load('place\tyear\tqty\nlocA\t2022\t0\nlocA\t2023\t12\nlocB\t2023\t3');
 const get=k=>r.localSummary(f,{keys:k,numeric:[3]},spec);
 a.equal(get([1]).complete,1);a.equal(get([1,2]).complete,3);
});
const table='<table><tr><th>id</th><th>value</th></tr><tr><td>A</td><td>12</td></tr></table>';
test('Access interstitials with sample tables cannot be evidence',async()=>{
 for(const title of ['仅限校内访问','该资源仅供授权用户查看','您当前IP无权访问','无权限下载','Access restricted to members','Available on campus only','Login required','Subscription required','Authentication required']){
  const x=await one(basic,'<html><title>Reports</title><h1>'+title+'</h1>'+table+'</html>');
  a.equal(x.kind,'unread',title);a.equal(x.accessRestricted,true);a.equal(x.complete,undefined);
 }
 for(const nav of ['登录','Sign in','Register']){
  const y=await one(basic,'<html><title>Public figures</title><nav><a href="/login">'+nav+'</a></nav>'+table+'</html>');
  a.equal(y.complete,1,nav);
 }
});
test('Do not promote a demonstration body with an error or a partial response',async()=>{
 const check=plan([basic]).checks[0],req={role:'source',url:''};
 for(const status of [202,204,302,401,403,404,429,500,503]){
  const part=await r.analyze(req,check,{status,bytes:bytes('id,value\nA,8'),type:'text/csv'},spec);
  a.equal(part.receipt.kind,'failed');a.equal(part.table,undefined);
 }
 const part=await r.analyze(req,check,{status:206,bytes:bytes('id,value\nA,8\nB,5'),type:'text/csv'},spec);
 a.equal(part.receipt.partial,true);
 const reader=await r.analyze(req,check,{reader:true,readerStatus:200,title:'Access restricted to members',bytes:bytes('id,value\nA,8')},spec);
 a.equal(reader.receipt.kind,'unread');
});
const input=JSON.stringify({task:'比较年度表',evidence:{checks:[]}});
const checkline=source=>'收集年报。\n'+source+'\n写好两个结论。';
test('Review omits configuration lines and edits only outside them',()=>{
 for(const sample of ['示例 api_key=YOUR_KEY&group=A','配置 API Key：https://example.org/register','request(token=ENV_TOKEN, year=2023)',
 'access_token = process.env.MY_VALUE','API-KEY = os.getenv("DATA")','{"api_key":"<YOUR_API_KEY>"}']){
  const x=checkline(sample),q=c.request(input,x,spec);
  a.equal(JSON.parse(q.input).answer,checkline('[配置示例已隐藏]'));
  const y=c.apply(x,JSON.stringify({edits:[
    {from:sample.slice(0,6),to:'这个不能修改',why:'被保护的片段'},
    {from:'写好两个结论',to:'写好三个结论',why:'题面明确要求三条。'}]}),spec);
  a.equal(y.answer,x.replace('两个结论','三个结论'));a.equal(y.ignored,1);
 }
});
test('Values, credentials, personal IDs and mixed examples in drafts are blocked',()=>{
 for(const raw of ['api_key=literalNotAVariable','access_token:abc123No','api key=','API_KEY=\nOpaqueTestValue',
   'API_KEY=YOUR_KEY&token=otherValue','api_key=https://example.org/login?key=123',
   '邮箱 user@example.org','手机号：13912345678','password="hunter2"','{"api_key":"ABCAAA9988"}',
   'api_key=YOUR_KEY Bearer abcdefghijklmnop','secret=key123456','api_key=key-real-literal']){
   const x=checkline(raw);a.throws(()=>c.request(input,x,spec),undefined,raw);a.throws(()=>c.apply(x,'{"edits":[]}',spec));
 }
 a.throws(()=>c.request(input,'api_key=YOUR_API_KEY',spec));
 a.ok(!proofPlan.publicURL('https://example.org/pub?api_key=YOUR_KEY',spec).url);
});
test('Existing rows can pass while a complete measurement grid is missing slots',async()=>{
 const parts=['site,week,slot,amount'];
 for(const site of ['north-private','south-private'])for(const week of [1,2,3])for(const slot of ['am','pm']){
   if(week===2&&slot==='pm')continue;
   parts.push([site,week,slot,site==='north-private'&&week===2?-1:0].join(','));
 }
 const file=await load(parts.join('\n'));
 let shown;
 const options={keys:[1,2,3],numeric:[4]};
 const x=r.localSummary(file,options,spec,out=>{shown=out});
 a.equal(x.complete,10);
 a.deepEqual(x.observedGrid,{levels:[2,3,2],expected:12,observed:10,unseen:2});
 a.deepEqual(x.signs,[{position:4,negative:1,zero:9,count:10}]);
 a.equal(shown.examples.length,3);a.equal(shown.examples.filter(row=>row[0]==='未出现').length,2);
 a.doesNotMatch(JSON.stringify(x),/private|north|south|examples/);
 const sample=r.localSummary({table:{...file.table,sampled:true}},options,spec);
 a.ok(!sample.observedGrid);
 const sparse=r.localSummary(await load('a,b,n\n1,1,1\n2,2,2\n3,3,3\n4,4,4'),{keys:[1,2],numeric:[3]},spec);
 a.ok(!sparse.observedGrid);
});
