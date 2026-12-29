'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'../../src',f),'utf8');
const asset=n=>JSON.parse(read('skill/assets/'+n+'.json'));
const DB={course:asset('course'),verifySpec:asset('course_verify'),courseReview:asset('course_review'),
 sources:[],routing:{tables:[],books:{},samples:{},aliases:{}}};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const {progress,rv,out,core}=vm.runInNewContext(['course-core','course-intake','course-review','course-output','course-progress']
 .map(f=>read('web/src/'+f+'.js')).join('\n')+'\n;({progress:courseProgress,rv:courseReview,out:courseOutput,core:courseCore})',
 {DB,esc,TextDecoder,TextEncoder,modelSession:{secretFree:s=>!s.includes('MOCK_ACTIVE_KEY')}});
const open=data=>progress.read(new Blob([typeof data==='string'?data:JSON.stringify(data)]));
const plain=x=>JSON.parse(JSON.stringify(x));
function example(){
 const params={mode:'auto',members:2,minutes:0,days:5};
 const sourceBrief='两人完成调研，周五提交。',draft='访谈观察\n\n  按组整理。',answer='修订的方案\n按组试访。';
 const review={title:'观察 <甲> & 乙',first:'先试访',pass:'字段完整',fallback:'换时间',
   tasks:[{name:'访谈 · 记录',people:[2],start:1,day:3,work:'面谈',output:'原稿'},
     {name:'复核',people:[1],start:4,day:5,work:'核对摘录',output:'交付稿'}],
   requirements:[{rule:'先试访',quote:'两人完成调研',proof:'按组试访',fix:'预留两天'},{rule:'交稿',fix:'最后复核'}],
   materials:[{name:'问题清单',kind:'collect',lead:'现场采集',source:'自拟',fields:[{name:'主题',unit:'项'}]}]};
 const plan=rv.assess({sourceBrief,draft:answer,review,params});
 const secret={key:'MOCK_ACTIVE_KEY',filename:'private-file.csv',rows:[['private-row']],url:'https://invalid.test/data'};
 return {brief:'未脱敏原件',note:'private-file.csv',title:'主题',notes:'查过文献',requirements:['补充个人清单'],
    table:secret,modelInfo:secret,trialGroup:secret,undoImport:secret,
    session:{sourceBrief,params,draft,plan,trace:{answer,current:secret,result:secret},feedback:'检查证据',
      chosen:new Set([0]),notes:{0:{state:'yes',note:'第二页表头需改'}},reports:{0:secret},table:secret,refs:secret,imported:[secret],useWeb:true}};
}
test('local save resumes edited work without restoring credentials, reports, raw assignment or verification claims',async()=>{
 const d=example(),serialized=progress.save(d);
 assert.doesNotMatch(serialized,/MOCK_ACTIVE_KEY|private-|invalid\.test|未脱敏原件|useWeb|trialGroup|reports|evidence|receipts/);
 const next=await open(serialized),s=next.session;
 assert.equal(next.brief,d.session.sourceBrief);
 assert.equal(next.notes,d.notes);assert.equal(s.personal[0],d.requirements[0]);
 assert.equal(s.draft,d.session.draft);assert.equal(s.restoredAnswer,d.session.trace.answer);
 assert.equal(s.feedback,'检查证据');assert.equal(s.params.minutes,0);
 assert.equal(s.notes[0].state,'unknown');assert.equal(s.notes[0].note,'第二页表头需改');
 assert.equal(s.trace,undefined);assert.equal(s.useWeb,undefined);assert.deepEqual(plain(s.reports),{});
 assert.equal(s.plan.anchors[0].proof,'按组试访');
 assert.deepEqual([...s.chosen],[0]);assert.deepEqual(plain(s.plan.tasks),plain(d.session.plan.tasks));
 s.plan.tasks[0].day=2;s.chosen.add(1);
 const again=await open(progress.save(next));
 assert.equal(again.session.plan.tasks[0].day,2);assert.equal(again.session.restoredAnswer,d.session.trace.answer);
 assert.deepEqual([...again.session.chosen],[0,1]);assert.equal(out.packet(again.session).tasks[0].day,2);
});
test('the public HTML and JSON round trip visible assignments only, including unknown dates',async()=>{
 const d=example(),s=d.session;
 s.reports={};s.plan.tasks[0].start=null;s.plan.tasks[1].day=null;
 s.plan.materials[0].lead='先筛选同方向，再按站点核对记录。';
 s.plan.materials[0].scope='每站点每年一行';
 const legacy=out.html(s),newHtml=progress.html(s,legacy);
 assert.match(newHtml,/继续编辑分工/);
 assert.doesNotMatch(newHtml,/补充个人清单|未脱敏原件|修订的方案|访谈观察|luwen\.progress/);
 for(const data of [out.packet(s),legacy,newHtml,legacy.replaceAll('获取方法　','').replaceAll('范围与口径　','')]){
   const result=await open(data),v=result.session;
   assert.equal(result.brief,'');assert.equal(v.sourceBrief,'');assert.equal(v.handoffOnly,true);
   assert.equal(v.plan.title,s.plan.title);assert.equal(v.params.minutes,0);
   assert.deepEqual(plain(v.plan.tasks),plain(s.plan.tasks));assert.deepEqual([...v.chosen],[0]);
   assert.equal(v.plan.materials[0].fields[0].unit,'项');
   assert.equal(v.plan.materials[0].lead,s.plan.materials[0].lead);
   assert.equal(v.plan.materials[0].scope,s.plan.materials[0].scope);
   assert.equal(v.plan.requirements[0].status,'open');assert.deepEqual(plain(v.notes),{});
   assert.doesNotMatch(progress.save(result),/第二页表头需改|组员已核对/);
   assert.equal((await open(progress.save(result))).session.plan.tasks[1].day,null);
 }
});
test('manual plans keep deadlines and edits and re-evaluate built-in facts only',async()=>{
 const plan=core.plan({members:2,days:4,minutes:6,mode:'case',material:'ready'});
 const d={plan,tab:'own',head:'案例研究',brief:'对照老师安排',requirements:['一组一份'],review:{0:'ok'},editJobs:{0:{day:2,people:[1,2],work:'梳理问题'}}};
 const a=await open(progress.save(d));
 assert.equal(a.plan.state,'unverified');assert.equal(a.editJobs[0].day,2);assert.equal(a.editJobs[0].work,'梳理问题');assert.equal(a.review[0],'ok');
 const publicPlan=await open({...plan,title:'案例研究',brief:'不应读取'});
 assert.equal(publicPlan.brief,'');assert.equal(publicPlan.plan.state,'unverified');
});
test('3.2 manual HTML keeps multi-owner tasks without retaining embedded URLs or status reports',async()=>{
 const original=core.plan({members:6,days:7,minutes:0,mode:'data'});
 const rows=original.tasks.map(t=>'<p>第 '+t.day+' 天 / '+t.people.map(n=>'组员 '+n).join('、')+' / '+esc(t.name)+'<br>'+esc(t.work)+'</p>').join('');
 const html='<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport"><meta name="referrer"><meta http-equiv="Content-Security-Policy"><title>案例 · 小组计划</title><style>body{color:black}</style>'+
  '<body><small>鹭问　/　课程项目</small><h1>案例</h1><p>6 人 · 7 天</p><h2>先核对</h2><p>自称已检查</p><h2>分工</h2>'+rows+
  '<h2>原表</h2><p><a href="https://invalid.test">表 1</a></p></body></html>';
 for(const data of [html,progress.html(null,html)]){
   const state=await open(data);
   assert.equal(state.plan.state,'unverified');assert.equal(state.values.minutes,0);
   assert.deepEqual(plain(state.editJobs[0].people),[1,6]);assert.equal(state.editJobs[4].day,7);
   assert.doesNotMatch(progress.save(state),/自称已检查|invalid\.test/);
 }
});
test('a later hand edit is authoritative even where automatic role matching suggests other owners',async()=>{
 const d=example(),s=d.session;
 s.trace.answer='队长A，队员B。';s.plan.tasks[0].name='A 访谈';s.plan.tasks[1].name='B 复核';
 for(const t of s.plan.tasks)t.people=[1];
 const next=(await open(progress.save(d))).session;
 assert.equal(next.plan.tasks[1].people[0],1);
 assert.match(next.plan.warnings.join(' '),/未覆盖所有人/);
});
test('draft-only work is scrubbed and editable, including a zero presentation time',async()=>{
 const d=await open(progress.save({tab:'topics',brief:'姓名：示例\n查表 private-file.csv\nhttps://invalid.test/data\n学号：212345678\n邮箱：foo@example.org\n保存作业',manual:{minutes:true},values:{minutes:0}}));
 assert.doesNotMatch(d.brief,/示例|private-file|invalid\.test|212345678|example\.org/);
 assert.equal(d.values.minutes,0);assert.equal(d.tab,'topics');assert.equal(d.session,undefined);
 const json=progress.save({brief:'MOCK_ACTIVE_KEY',draft:'编辑后只保留这一段',notes:'Authorization: Bearer TEST_NEVER_SAVED\nC:\\Users\\private-user\\example.docx\nexample.org/file'});
 assert.doesNotMatch(json,/MOCK_ACTIVE_KEY|private-user|TEST_NEVER_SAVED|example\./);
 assert.equal((await open(json)).brief,'编辑后只保留这一段');
 assert.throws(()=>progress.save({brief:'发现 MOCK_ACTIVE_KEY'}),/密钥/);
 const e=example();e.session.plan=null;
 const s=(await open(progress.save(e))).session;
 assert.equal(s.phase,'reviewed');assert.equal(s.plan,null);assert.match(s.outline,/修订的方案/);
});
test('reject unsafe or oversized files, ignore injected state and never rehydrate user-supplied evidence',async()=>{
 const d=example();d.session.reports={};
 const json=out.packet(d.session),html=out.html(d.session);
 for(const input of [html.replace('<h1>','<h1><img src="https://invalid.test/x">'),
   html.replace('</title>','</title><script>throw 1</script>'),'<html><body>other</body></html>',
   {version:json.version,params:json.params,title:'empty',tasks:[],materials:[],requirements:[]},
   {...json,params:{...json.params,mode:'__proto__'}},{...json,params:{...json.params,days:1}},
   {...json,tasks:Array(101).fill(json.tasks[0])},{...json,version:'luwen.unknown.v1'},
   '{"key":'+'['.repeat(150)+']'.repeat(150)+'}','not JSON',' '.repeat(1024*1024+1)])
   await assert.rejects(open(input));
 const polluted=JSON.parse(progress.save(d));
 polluted.session.plan.materials[0].url='https://invalid.test/bad';
 polluted.session.plan.evidence=[{registry:['bad']}];
 polluted.session.trace={result:{verified:true}};polluted.session.useWeb=true;
 polluted.session.plan.tasks[0].name='<img src="bad" onerror="alert(1)">';
 const clean=(await open(polluted)).session;
 assert.equal(clean.trace,undefined);assert.equal(clean.useWeb,undefined);
 assert.equal(clean.plan.evidence[0].registry.length,0);
 assert.doesNotMatch(out.html(clean),/<img|invalid\.test/);
});
