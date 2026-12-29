// Exercise real navigation, files and drafts without sending the text to a service.
'use strict';
const {open}=require('../chrome.cjs'),assert=require('node:assert/strict'),fs=require('node:fs');
const selected='选取两类网站对照标题用词';
const topicDraft=`## 备选
**方向A：对照城市博览会的官方宣传语**
- 研究问题：各展会如何描述城市变迁？
- 材料来源：展会公开图文。
**方向B：${selected}**
- 研究问题：标题如何提示读者文体？
- 材料来源：新闻与文化门户公开首页。
我推荐方向 B。`;
const draft=`# 网站标题的比较研究
## 观察步骤
- 第1—2天：选取两类网站首页，记录报道标题及栏目。
- 第3—4天：两人各自编码，核对有分歧的记录。
- 第5天：比较两组频数，解释样本局限。
## 数据与材料
- 材料来源：主页公开报道。
- 记录内容：日期、栏目、标题和文体。
## 采集表
| 日期 | 栏目 | 标题 | 文体 | 备注 |
|---|---|---|---|---|
| | | | | |
`;
const payload={title:'不同类型的网站如何写标题？',first:'取两条报道核对栏目',pass:'栏目和标题齐全',materials:[],tasks:[
 {name:'抽样',startDay:1,endDay:2,people:[1],work:'选择首页',output:'样本表'},
 {name:'统计',startDay:3,endDay:5,people:[2],work:'对照分类',output:'频次表'}
],alerts:[],requirements:[],fallback:'减少频次'};
(async()=>{
 const {browser,page:p,logs}=await open(1250,838,undefined,false);
 const loc=(k,v)=>p.locator('[data-course="'+k+'"]'+(v==null?'':'[data-value="'+v+'"]')).first();
 const click=(k,v)=>loc(k,v).click(),rv=(k,v)=>click('rv-'+k,v),q=s=>p.locator(s).first();
 const rows=[],mode=process.env.LUWEN_SHOTS;
 const shot=async name=>{
   for(const width of [1330,390,320]){
     await p.setViewportSize({width,height:872});
     const excess=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
     assert(excess<2,name+' '+width+'px overflow by '+excess);
     if(mode&&width!==320)await p.screenshot({path:mode+'/'+name+'-'+width+'.png'});
   }
   await p.setViewportSize({width:1250,height:838});
 };
 const getfile=async trigger=>{
    const [download]=await Promise.all([p.waitForEvent('download'),trigger()]);
    return fs.readFileSync(await download.path(),'utf8');
 };
 let reply=topicDraft;
 try{
   await p.route(/^https?:\/\//,async r=>{
     if(r.request().url()!=='https://api.deepseek.com/chat/completions')return r.abort();
     if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST','access-control-allow-origin':'*'}});
     const body=r.request().postDataJSON();rows.push(body.messages);
     return r.fulfill({json:{choices:[{message:{content:body.messages.length>1?JSON.stringify(payload):reply},finish_reason:'stop'}]}});
   });
   await q('[data-act="model"]:visible').click();
   await p.selectOption('#provider','deepseek');await p.fill('#providerKey','offline-mock-for-course-flow');
   await p.click('#connectModel [type=submit]');
   await click('tab','topics');
   const brief='传播课程项目。只用手机，两人一组，剩一周，每组展示6分钟。我们想研究网站标题，请推荐选题。';
   await p.fill('#c-brief',brief);await click('options');
   await p.fill('#c-members','2');await p.fill('#c-days','7');await p.fill('#c-minutes','6');
   await p.fill('#c-title','仅使用公开资料');
   await click('criteria');await p.fill('#c-rule-text','交图并核对出处');await click('saveCriteria');
   await p.setInputFiles('#c-file',{name:'extra.txt',mimeType:'text/plain',buffer:Buffer.from('补充要求：限一幅图。')});
   await p.click('#c-append');assert((await p.inputValue('#c-brief')).includes(brief));
   assert.equal(await p.inputValue('#c-days'),'7');
   await click('criteria');assert.match(await p.inputValue('#c-rule-text'),/交图/);await p.keyboard.press('Escape');
   await click('undoImport');assert.equal(await p.inputValue('#c-brief'),brief);
   await click('review');await click('firstOnly');
   await p.waitForSelector('.cr-directions article');await shot('choose');
   assert.equal(await p.locator('.cr-directions article').count(),2);
   await rv('pickTopic',1);
   assert((await p.inputValue('#c-title')).includes(selected));
   assert((await p.inputValue('#c-title')).includes('仅使用公开资料'));
   assert((await p.inputValue('#c-title')).includes('新闻与文化门户公开首页'));
   await click('review');
   assert.doesNotMatch(await p.innerText('#c-send-meta'),/我还没选题|这一步先选题/);
   reply=draft;
   await click('firstOnly');await p.waitForSelector('.cr-steps');await shot('plan');
   assert.match(await p.innerText('.firstStep'),/选取|账号|抽样|手机/);
   assert.equal(await p.locator('header.cr-head .studyTabs button').count(),3);
   await rv('result-page','data');await shot('data');
   await rv('result-full');await p.waitForSelector('.cr-sheet');
   const raw=await getfile(()=>rv('result-template'));
   assert.equal(raw.trim().split(',').length,5);
   assert.match(raw,/"日期","栏目","标题","文体","备注"/);
   await rv('result-page','team');assert.equal(await p.inputValue('#cr-days'),'7');
   await rv('arrange');await p.waitForSelector('.r-jobs');await shot('team');
   await p.selectOption('#member-tasks','2');assert.equal(await p.locator('.r-task:visible').count(),1);
   assert.match(await p.locator('.r-task:visible').innerText(),/统计/);await p.selectOption('#member-tasks','');
   await rv('share');await p.fill('#c-message','组会发群前修改过的文字');await p.keyboard.press('Escape');
   await rv('share');assert.equal(await p.inputValue('#c-message'),'组会发群前修改过的文字');await p.keyboard.press('Escape');
   await click('disclose');await p.fill('#c-disclosure','只用来搭建框架');await p.keyboard.press('Escape');
   await click('disclose');assert.equal(await p.inputValue('#c-disclosure'),'只用来搭建框架');await p.keyboard.press('Escape');
   await rv('amend');assert((await p.inputValue('#c-title')).includes('仅使用公开资料'));
   await p.fill('#c-title','第二次调整，限制一幅图。');await click('review');
   await click('firstOnly');await p.waitForSelector('.cr-steps');
   await rv('older');await shot('versions');assert.equal(await p.locator('.c-versions>*').count(),3);
   await click('version',0);await p.waitForSelector('.cr-directions');await rv('older');await click('version',1);
   await p.waitForSelector('.r-jobs');
   const a='https://ctext.org/shiji/wu-di-ben-ji/zh',b='https://ctext.org/shiji/xia-ben-ji/zh';
   await rv('edit');await p.locator('.r-deliver').first().fill('公开原文 '+a+' '+b+' https://www.eia.gov/tmp?token=private');
   await rv('saveTasks');assert.match(await p.innerText('#ref-check'),/2 条公开网址/);
   await p.check('#include-refs');await rv('saveTasks');await p.waitForSelector('.r-jobs');
   await p.click('.manualRef summary');assert.equal(await p.locator('.manualRef a').count(),2);
   await rv('export');
   const html=await getfile(()=>rv('html')),txt=await getfile(()=>rv('text'));
   for(const out of [html,txt]){
     for(const url of [a,b])assert(out.includes(url));
     assert.doesNotMatch(out,/token=private|offline-mock-for-course-flow/);
   }
   await p.keyboard.press('Escape');
   const saved=await getfile(()=>click('saveProgress'));
   const data=JSON.parse(saved);
   assert.equal(data.version,'luwen.progress.v1');
   assert(saved.includes(a)&&saved.includes('用来搭建框架')&&saved.includes('发群前修改'));
   assert(!saved.includes('token=private')&&!saved.includes('offline-mock-for-course-flow'));
   await p.reload();await p.waitForSelector('#c-brief');
   await p.setInputFiles('#c-progress-file',{name:'resume.luwen.json',mimeType:'application/json',buffer:Buffer.from(saved)});
   await p.waitForSelector('.r-jobs');
   assert.equal(await p.locator('.manualRef a').count(),2);
   await rv('share');assert.equal(await p.inputValue('#c-message'),'组会发群前修改过的文字');await p.keyboard.press('Escape');
   await rv('amend');
   await p.setInputFiles('#c-progress-file',{name:'group-plan.html',mimeType:'text/html',buffer:Buffer.from(html)});
   await p.click('#c-open-progress');await p.waitForSelector('.r-jobs');
   assert.match(await p.innerText('#rv-title'),/公开分工|资料/);
   await rv('edit');assert.equal(await p.locator('.r-edit').count(),2);await p.keyboard.press('Escape');
   assert.equal(rows.length,4);assert.doesNotMatch(JSON.stringify(rows),/发群前修改|用来搭建框架|交图并核对出处/);
   assert.deepEqual(logs,[]);
   console.log('Course flow passed: document append + undo, topics, drafting, schedule, privacy, template, edits, versions, and 3 widths.');
 }catch(e){
   if(mode)await p.screenshot({path:mode+'/course-failure.png'});
   console.error((await p.locator('[role=alert],#c-error,.cr-head').allTextContents()).join(' ').slice(0,185),logs);
   throw e;
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
