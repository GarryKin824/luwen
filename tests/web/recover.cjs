// Keep a readable proposal through an interrupted review. A review retry
// reuses the stage and the original request, without generating a new draft.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),path=require('node:path');
const {design,reviewed}=require('./responses.cjs');
const site='https://garrykin-luwen.ms.show',root=path.resolve(__dirname,'../../dist/site');
const base=Date.now(),today=Math.floor(base/1000);
const status={now:today,state:'ready',daily:{low:10,high:3},limits:{low:10,high:3},dayReset:today+3600,retryAt:0};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_FOR_TESTING,headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1080,height:848}}),calls=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6900);
  let hold,phase='hold';
  const click=k=>p.locator('[data-act="'+k+'"]:visible').last().click();
  await p.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin===site&&['/','/series.bin'].includes(u.pathname))return r.fulfill({path:path.join(root,u.pathname==='/'?'index.html':'series.bin')});
   if(u.origin!=='https://garrykin-luwentrial.ms.show')return r.abort();
   const headers={'access-control-allow-origin':site,'access-control-allow-headers':'content-type','access-control-allow-methods':'POST'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   if(u.pathname==='/trial/status')return r.fulfill({headers,json:{session:'a'.repeat(40),status}});
   const {stage,level,job,input}=req.postDataJSON();
   calls.push({stage,level,job,input});assert.equal(level,'low');
   if(calls.filter(x=>x.job===job).length===1)status.daily.low--;
   const check=/review/i.test(stage);
   if(check&&phase==='hold')await new Promise(resolve=>hold=resolve);
   const turn=JSON.parse(input);
   const response=check?reviewed:{...design,...(turn.previous?{mode:'revise',reply:'保留原有数据，完善说明。'}:{})};
   const obj=check&&phase==='broken'?{error:'format'}:{text:JSON.stringify(response)};
   await r.fulfill({headers,contentType:'application/x-ndjson',body:JSON.stringify(obj)+'\n'+JSON.stringify({done:true,status})+'\n'}).catch(()=>{});
  });
  await p.goto(site);
  const wait=sel=>p.waitForSelector(sel);
  await p.locator('[data-trial-button]').first().click();await p.click('[data-choice="low"]');
  await p.fill('#q','我们三人，剩下四天，汇报6分钟。请设计一个2010至2025年厦门岛内外常住人口增速的比较方案。');
  await p.click('#ask .submit');await wait('.trial-disclosure');
  assert.equal(await p.locator('#modelProgress').count(),0);assert.equal(calls.length,0);
  await p.click('.trial-disclosure [data-ok]');
  for(let i=0;i<200&&!hold;i++)await p.waitForTimeout(20);
  assert(hold);assert.equal(calls.length,2);
  await click('stopModel');hold();await wait('.studyPlan');
  const first=await p.innerText('.studyPlan');
  assert.match(first,/初稿/);assert.match(first,/常住人口/);
  phase='ready';await click('retryReview');await wait('#followQ');
  assert.equal(calls.length,3);assert.equal(calls[1].job,calls[2].job);assert.equal(calls[1].input,calls[2].input);
  assert.equal(status.daily.low,9);assert.doesNotMatch(await p.innerText('.studyPlan'),/已保留初稿/);
  phase='broken';await p.selectOption('#followMode','revise');
  await p.fill('#followQ','保持年份不变，给我补上休息日后的分工。');await p.click('#follow [type=submit]');
  await wait('#recoverReply');await click('retryReview');await wait('#recoverReply');
  assert.equal(calls.length,6);assert.equal(calls[4].job,calls[5].job);assert.equal(calls[4].input,calls[5].input);
  phase='ready';await click('retryReview');await p.waitForFunction(()=>document.querySelectorAll('#versionChoice option').length===2);
  assert.equal(calls.length,7);assert.equal(calls[4].job,calls[6].job);
  assert.equal(new Set(calls.map(x=>x.job)).size,2);assert.equal(status.daily.low,8);assert.deepEqual(errors,[]);
  console.log('Stopped review, repeated format failures and recovery passed. Two jobs, two drafts, five review attempts. Mocked trial.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,380));process.exitCode=1});
