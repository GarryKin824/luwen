const {open}=require('./chrome.cjs'),fs=require('node:fs'),assert=require('node:assert/strict');
const draft='## 候车时间的分布\n\n按站点整理高峰和非高峰，检查每一站点和年份的重复值。比较分布，再核对异常值。\n\n| 序号 | 任务 |\n| --- | --- |\n| 1 | 核对观测单位 |\n'+('保留原文中的细节，不丢掉既有方案。'.repeat(45))+'\n保留结尾。';
const brief='比较高峰与非高峰候车时间，提交可复算的图，说明单位及异常值处理。';
const review={
 title:'候车时间在高峰期和非高峰期有何差异？',first:'各抽取一个时段的三条到站记录，算两次相邻到站时刻的差。',pass:'两个时段都至少有两段可匹配的时间差，并能追溯到站点和日期。',
 requirements:[{rule:'比较两个时段',quote:'比较高峰与非高峰',proof:'按站点整理高峰和非高峰',fix:''},{rule:'提交可复算的图',quote:'提交可复算的图',proof:'',fix:'在图下附计算公式和分组计数。'},{rule:'提案还需确认',quote:'自己捏造的要求',proof:'不存在的证据',status:'verified',fix:''},{rule:'把默认时长当老师要求',quote:'汇报8分钟',proof:'按站点整理高峰和非高峰',fix:''},{rule:'把提示当老师要求',quote:'不要代写成品',proof:'按站点整理高峰和非高峰',fix:''}],
 materials:[{kind:'data',name:'站点到站记录',source:'交通服务中心',lead:'提取同一方向的车次，按站点核对到站时间。',scope:'每站点每年一行',fields:[{name:'站点编号',column:'stop',unit:''},{name:'年份',column:'year',unit:'年'},{name:'候车时间',column:'wait_time',unit:'分钟'}],test:'检查同站同年是否重复。',backup:'核对原始记录，再汇总。'},
 {kind:'publication',name:'交通研究相关文献',source:'中国知网',lead:'按主题查看原文',scope:'与所选时段相同的观测资料',fields:[],test:'核对原文',backup:'开放版本'},
 {kind:'collect',name:'人工计时',source:'观察记录',lead:'两人一组现场记录',fields:[],test:'两位记录员独立计时',backup:'核对留档'}],
 tasks:[{name:'挑选时段并试算',people:[1,2],start:1,day:2,work:'核对到站记录和重复值，再核口径。',output:'校对后的原表及一张试算表'},{name:'做图和汇报',people:[3,4],start:3,day:7,work:'算中位数，检查两组是否包含相同站点，排练 8 分钟讲解。',output:'图、计算文件和讲稿'}],
 alerts:['到站间隔与乘客实际等候时间要区分。'],fallback:'改为现场观察，保留两个时段。',evidence:[{url:'https://false.invalid'}]
};
const temp='offline-luwen-unit-test-credential';
const file=process.argv[2]||'dist/course/index.html';
fs.mkdirSync('qa',{recursive:true});
const shot=async(p,name)=>p.screenshot({path:'qa/'+name+'.png'});
(async()=>{
 const {page:p,browser,logs}=await open(1190,885,file,false);
 const where=(op,v='')=>p.locator('[data-course="'+op+'"]'+(v!==''?'[data-value="'+v+'"]':'')).first();
 const click=(op,v)=>where(op,v).click(),rv=(op,v)=>click('rv-'+op,v),loc=k=>p.locator(k).first();
 const ready=async s=>p.waitForSelector(s),dismiss=()=>p.keyboard.press('Escape'),tab=v=>rv('tab',v);
 const dl=async(op,file)=>{
  let [d]=await Promise.all([p.waitForEvent('download'),rv(op)]);
  await d.saveAs('qa/'+file);return fs.readFileSync('qa/'+file,'utf8');
 };
 const feedback='建议保留原制图要求，再检查分组计数。';
 let hintCalls=[],calls=[],mode='ok',release,errors=[];
 await p.route(/^https?:\/\//,async r=>{
  const request=r.request();
  try{
   assert.equal(request.url(),'https://api.deepseek.com/chat/completions');
   if(request.method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST','access-control-allow-origin':'*'}});
   assert.equal(request.headers().authorization,'Bearer '+temp);
   let body=request.postDataJSON();
   if(body.messages[0].content.startsWith('你在做表头对照')){
     assert.equal(body.messages.length,2);
     const options=JSON.parse(body.messages[1].content);
     assert.deepEqual(options.fields,[[1,'候车时间','分钟']]);
     assert.deepEqual(options.columns,[[1,'stop'],[2,'year'],[3,'WaitTime']]);
     assert.doesNotMatch(body.messages[1].content,/not-an-export|private|PRIVATE_CHECK|比较高峰|候车时间的分布|2021/);
     hintCalls.push(options);
     return r.fulfill({json:{choices:[{message:{content:'{"pairs":[[1,3]]}'},finish_reason:'stop'}]}});
   }
   calls.push(body);
   assert.equal(body.max_tokens,65536);assert.equal(body.reasoning_effort,'high');assert.equal(body.model,'deepseek-flash');
   if(body.messages.length===3){
     assert.deepEqual(body.messages.map(v=>v.role),['user','assistant','user']);
     assert(body.messages[0].content.startsWith(brief));assert.equal(body.messages[1].content,draft);
     assert.match(body.messages[2].content,/请再对照原作业/);
     if(mode==='plainFail')return r.fulfill({status:401,json:{}});
     if(mode==='plainWait')await new Promise(x=>release=x);
     return r.fulfill({json:{choices:[{message:{content:feedback},finish_reason:'stop'}]}});
   }
   let second=body.messages.length===2;
   if(mode==='wait'&&second)await new Promise(x=>release=x);
   if(mode==='fail'&&second)return r.fulfill({status:401,json:{}});
   let reply=second?(mode==='bad'?'{bad response':JSON.stringify(review)):draft;
   if(mode==='mal'&&second)reply=JSON.stringify({...review,title:'<img src="foo" onerror="alert(1)">',first:'https://unsafe.example/garbage'});
   await r.fulfill({json:{choices:[{message:{content:reply},finish_reason:mode==='length'?'length':'stop'}]}});
  }catch(e){errors.push(e.message);await r.abort().catch(()=>{})}
 });
 const start=async()=>{
  await p.fill('#c-brief',brief+'\n学号：13579999 学生姓名：校内姓名 邮箱：example@school.example');
  await click('criteria');await p.fill('#c-rule-text','只在本页的标记PRIVATE_CHECK_904');await click('saveCriteria');
  await click('review');await p.fill('#c-send-text',brief);await click('firstOnly');await ready('[data-course=rv-retry]');if(mode!=='length')await rv('retry');
 };
 const back=async()=>{await rv('back');await rv('return');await ready('#c-brief')};
 const width=async(w,label)=>{
  await p.setViewportSize({width:w,height:849});await p.evaluate(()=>scrollTo(0,0));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow');
  await shot(p,label);
 };
 try{
  assert.equal(logs.length,0);
  const timeNotes=await p.evaluate(()=>courseReview.timing([
   {name:'数据',work:'用第1天和第4天的日志复核持续7天的观测',start:8,day:8},
   {name:'记录',work:'至少需要 4 天，逐条记录',start:2,day:4},
   {name:'校正',work:'连续3天重复',start:2,day:4}
  ]));
  assert.deepEqual(timeNotes,['记录的说明中有 4 天的工期，超出排期的 3 天，请核对日期。']);
  assert.equal(await p.inputValue('#c-minutes'),'');
  await click('options');
  await p.check('#c-nospeak');assert(await p.isDisabled('#c-minutes'));
  await p.uncheck('#c-nospeak');assert(!await p.isDisabled('#c-minutes'));
  assert.equal(await p.inputValue('#c-members'),'');
  assert.equal(await p.inputValue('#c-days'),'');
  await p.fill('#c-members','4');await p.fill('#c-days','7');
  await p.fill('#c-minutes','8');
  await p.fill('#c-brief',brief+'\n学号：13579999 学生姓名：校内姓名 邮箱：example@school.example');
  await click('review');assert.doesNotMatch(await p.inputValue('#c-send-text'),/13579999|校内姓名|example@/);
  await p.locator('[data-act="model"]:visible').first().click();
  await p.selectOption('#provider','deepseek');await p.fill('#providerKey',temp);await p.selectOption('#modelLevel','high');
  await p.click('#connectModel [type=submit]');await ready('.modelBadge.connected');
  await click('editBrief');await start();await ready('#rv-panel');
  assert.equal(calls.length,2);assert.deepEqual(calls[0].messages,[{role:'user',content:brief+'\n请按这份作业实际需要，给出能执行的方案。保留指定方法和限制，写清要怎么做、用什么材料、怎样分工。不代写成品，不编造结果。\n可用条件：4人，7天，汇报8分钟。'}]);
  assert.equal(calls[1].messages[0].role,'system');assert.equal(JSON.parse(calls[1].messages[1].content).draft,draft.replace(/\n\n/g,"\n"));
  const payload=JSON.parse(calls[1].messages[1].content);
  assert.deepEqual(payload,{brief,direction:'',availability:{members:4,days:7,minutes:8},draft:draft.replace(/\n\n/g,'\n')});
  assert.equal(await p.locator('[data-course=rv-tab][aria-pressed=true]').getAttribute('data-value'),'work');
  assert(await p.locator('#rv-panel .r-task').count()>0);
  await width(1190,'primary');await width(390,'primary-m');
  await rv('share');assert.doesNotMatch(await p.inputValue('#c-message'),/在图下附计算公式/);await dismiss();
  await tab('work');await width(1190,'work');await width(390,'work-m');await tab('raw');assert((await loc('#rv-raw').textContent()).includes('保留结尾'));
  assert.equal(await dl('saveDraft','first.txt'),draft);
  await tab('checks');assert.deepEqual(await p.locator('.r-rule .r-tag').allTextContents(),['找到对应原句','修改建议','需核对','需核对','需核对']);assert.match(await p.locator('#rv-panel').innerText(),/PRIVATE_CHECK_904/);assert.doesNotMatch(JSON.stringify(calls),/PRIVATE_CHECK_904/);
  await p.check('[data-amend="1"]');
  await rv('share');assert.match(await p.inputValue('#c-message'),/在图下附计算公式/);await dismiss();
  await tab('materials');assert.equal(await p.locator('a[href*="false.invalid"]').count(),0);
  await width(390,'materials-m');await width(1190,'materials');
  await rv('table',0);
  const table='stop,year,WaitTime,private\nA,2020,18,not-an-export-901\nB,2020,6,X\nC,2021,N/A,X\nA,2022,9,X\nA,2022,10,X\nD,2023,xxx,X\nE,,2,X\nE,2019,7,X\n';
  await p.setInputFiles('#rv-file',{name:'private-path.csv',mimeType:'text/csv',buffer:Buffer.from(table)});
  await ready('#rv-map2');assert.equal(await p.inputValue('#rv-map2'),'');
  await rv('test');assert.match(await loc('#rv-result').innerText(),/待核/);
  await p.click('#rv-hints summary');
  await p.uncheck('#rv-hints [data-head="3"]');
  assert.equal(hintCalls.length,0);
  await width(390,'headers-mobile');
  await p.click('[data-h-action="run"]');await ready('[data-h-action="choose"]');
  assert.equal(hintCalls.length,1);
  assert.equal(await p.inputValue('#rv-map2'),'');
  await width(1190,'headers-suggest');
  await p.click('[data-h-action="choose"]');
  assert.equal(await p.inputValue('#rv-map2'),'WaitTime');assert.equal(await p.locator('#rv-result .r-result').count(),0);
  await p.check('#rv-num2');
  await p.selectOption('#rv-key0','stop');await p.selectOption('#rv-key1','year');await p.selectOption('#rv-year','year');
  await p.fill('#rv-start','2020');await p.fill('#rv-end','2023');await p.fill('#rv-min','3');await shot(p,'inspect');
  await rv('test');await ready('#rv-result .r-result');assert.match(await loc('#rv-result').innerText(),/检查条件 2 行/);await rv('keep');
  await ready('#rv-panel');await width(390,'receipt-m');await width(1190,'receipt');
  await rv('confirm',0);await p.selectOption('#rv-status','no');await p.fill('#rv-note','尝试过，不能拿到完整明细');await rv('mark',0);
  await rv('join');
  await p.setInputFiles('[data-table="0"]',{name:'one.csv',mimeType:'text/csv',buffer:Buffer.from('stop,t,count\nA,2022,3\nB,2022,4\nC,2022,1\nD,2022,\n')});
  await ready('#c-key-0-0');await p.setInputFiles('[data-table="1"]',{name:'two.csv',mimeType:'text/csv',buffer:Buffer.from('s,t,num\nA,2022,6\nB,2022,6\nB,2022,7\nD,2022,51\nE,2022,7\n')});
  await ready('#c-key-1-0');
  for(let n of [0,1]){await p.selectOption('#c-key-'+n+'-0',n?'s':'stop');await p.selectOption('#c-key-'+n+'-1','t');await p.selectOption('#c-year-'+n,'t');await p.selectOption('#c-col-'+n+'-2','number')}
  await click('audit');await ready('.r-result');assert.match(await loc('#rv-panel').innerText(),/共同键 3 个，双方都完整且唯一 1 行/);
  await tab('work');await rv('edit');await loc('.r-from').fill('9');await rv('saveTasks');
  assert.match(await loc('#c-modal-error').innerText(),/日期/);await loc('.r-from').fill('1');await loc('.r-deliver').fill('复算记录及作图底表');await rv('saveTasks');
  await rv('share');assert.doesNotMatch(await p.inputValue('#c-message'),/PRIVATE_CHECK_904/);assert.match(await p.inputValue('#c-message'),/复算记录及作图底表/);await dismiss();
  await rv('export');const packet=await dl('handoff','handoff.json'),html=await dl('html','handoff.html'),txt=await dl('text','handoff.txt');
  for(const x of [packet,html,txt]){
    assert.doesNotMatch(x,/PRIVATE_CHECK_904|not-an-export|校内姓名|13579999|offline-luwen|private-path|false.invalid|保留结尾/);
    assert.match(x,/双方都完整且唯一 1 行/);assert.match(x,/复算记录及作图底表/);assert.match(x,/不能拿到完整明细/);assert.match(x,/交通服务中心/);
  }
  const z=JSON.parse(packet);
  assert.equal(z.samples[0].complete,2);assert.equal(z.samples[0].duplicateKeys,1);assert.equal(z.samples[0].invalidYears,1);
  assert(!('anchors'in z||'draft'in z||'evidence'in z||'brief'in z));assert.equal(calls.length,2);
  await dismiss();await tab('materials');await rv('material',0);await rv('addField');
  await p.locator('#rv-fields [data-field="name"]').last().fill('线路');
  await p.locator('#rv-fields [data-field="column"]').last().fill('line_no');
  await rv('saveMaterial',0);
  assert.match(await loc('#rv-m-0').innerText(),/line_no/);assert.doesNotMatch(await loc('#rv-m-0').innerText(),/不能拿到完整明细|检查条件 2 行/);
  await rv('material',3);await p.fill('#rv-f-name','原始论文');await p.fill('#rv-f-source','Crossref');await rv('addField');
  await p.fill('#rv-fields [data-field="column"]','DOI');await rv('saveMaterial',3);
  assert.match(await loc('#rv-m-3').innerText(),/目录同名条目[\s\S]*字段字典/);
  await back();
  await p.fill('#c-minutes','');
  const initial=calls.length;
  await click('review');await p.fill('#c-send-text',brief);
  await click('firstOnly');await ready('#rv-raw');await ready('[data-course="rv-retry"]');
  assert.equal(calls.length,initial+1);
  assert.equal(await p.locator('#rv-panel').count(),0);
  assert.match(await loc('#rv-raw').innerText(),/保留结尾/);
  await rv('retry');await ready('#rv-panel');
  assert.match(calls.at(-2).messages[0].content,/可用条件：4人，7天。$/);
  assert.doesNotMatch(calls.at(-2).messages[0].content,/汇报|分钟/);
  assert.deepEqual(JSON.parse(calls.at(-1).messages[1].content).availability,{members:4,days:7});
  assert.equal(calls.length,initial+2);assert.equal(calls.at(-1).messages.length,2);
  await back();
  for(const v of ['bad','fail','wait','length','mal']){
   mode=v;const n=calls.length;await start();await ready(v==='mal'?'#rv-panel':'#rv-raw');
   if(v==='wait'){
    await rv('cancel');release?.();await ready('[data-course="rv-retry"]');assert.equal(await p.locator('#rv-panel').count(),0);
   }else if(v==='mal'){
    await ready('#rv-panel');assert.equal(await p.locator('#rv-title img').count(),0);assert.doesNotMatch(await loc('#rv-panel').innerText(),/unsafe.example/);
   }else{
    await ready('[data-course="rv-retry"]');assert.match(await loc('#rv-raw').innerText(),/保留结尾/);
    if(v==='bad'){mode='ok';await rv('retry');await ready('#rv-panel');assert.equal(calls.length,n+3)}
    if(v==='length')assert.equal(calls.length,n+1);
   }
   await back();
  }
  await click('review');await p.locator('#c-preview summary').click();await p.fill('#c-paste-ai',draft);await click('parse');
  await ready('#rv-raw');await back();
  mode='ok';
  const startPlain=async()=>{
   await p.fill('#c-brief',brief);await click('review');await p.fill('#c-send-text',brief);await click('firstOnly');await ready('[data-course=rv-followup]');await rv('followup');
  };
  let n=calls.length;
  await startPlain();await ready('[data-course=rv-focus]');
  assert.equal(calls.length,n+2);
  await width(1190,'plan');await width(390,'plan-m');
  await rv('focus','feedback');assert.equal(await dl('saveFeedback','notes.txt'),feedback);
  await width(390,'notes-m');await rv('focus','raw');
  assert.equal(await dl('saveDraft','saved.txt'),draft);
  await rv('retry');await ready('#rv-panel');
  assert.equal(calls.length,n+3);
  assert.equal(JSON.parse(calls.at(-1).messages[1].content).feedback,feedback);
  await tab('checks');assert((await loc('#rv-feedback').innerText()).includes(feedback));
  await tab('raw');assert.equal(await dl('saveDraft','organized.txt'),draft);
  await back();
  for(const v of ['plainFail','plainWait']){
   mode=v;n=calls.length;await startPlain();await ready('#rv-raw');
   if(v==='plainWait'){await rv('cancel');release?.()}
   await ready('[data-course=rv-followup]');
   assert.equal(calls.length,n+2);assert.equal(await dl('saveDraft','recovered.txt'),draft);
   await back();
  }
  const badLogs=logs.filter(t=>!t.includes('401')&&!t.includes('ERR_ABORTED'));
  assert.deepEqual(errors,[]);assert.deepEqual(badLogs,[]);
  console.log('Passed interface, model request shape, source evidence, manual correction, file semantics, exports, malicious inputs, cancellations and length/HTTP failures. Mocked network only.');
 }catch(e){
  console.error('feedback',await p.locator('#c-modal-error,#c-model-error,#c-error,#rv-progress,#connectionStatus').allTextContents(),logs,errors);
  await shot(p,'failure');throw e;
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
