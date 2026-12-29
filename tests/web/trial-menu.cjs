// Serve the built site in an isolated context. No external requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),path=require('node:path');
const origin='https://garrykin-luwen.ms.show',base=path.resolve(__dirname,'../../dist/site');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_FOR_TESTING,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:360,height:780}}),calls=[],errors=[];
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>errors.push(e.message));
  let state='ready',limited=false;
  await page.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url()),file={'/':'index.html','/course/':'course/index.html','/series.bin':'series.bin'}[u.pathname];
    if(u.origin===origin&&file)return r.fulfill({path:path.join(base,file)});
    if(u.origin==='https://garrykin-luwentrial.ms.show'){
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'content-type','access-control-allow-methods':'POST'};
     if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
     if(u.pathname==='/trial/status'){
      const now=Math.floor(Date.now()/1000);
      return r.fulfill({headers,json:{session:'a'.repeat(40),status:{now,state,daily:{low:10,high:3},limits:{low:10,high:3},dayReset:now+5400,retryAt:0,
        ...(limited?{tight:true,levelRetry:{low:now+600,high:now+1200}}:{})}}});
     }
     calls.push(u.pathname);return r.fulfill({headers,status:503,json:{error:'busy'}});
    }
    errors.push(u.origin);return r.abort();
  });
  const open=async()=>{await page.locator('[data-trial-button]:visible').first().click();await page.waitForSelector('.trial-panel')};
  const on=async url=>{await page.goto(origin+url);await page.waitForSelector('.trial-light:not([data-state=checking])')};
  await on('/');
  await page.evaluate(()=>{
    localStorage.setItem('luwen.trial.mode','local');
    localStorage.setItem('luwen.trial.level','high');
    sessionStorage.setItem('luwen.trial.consented','v1');
  });
  await on('/');
  assert.equal(await page.evaluate(()=>localStorage.getItem('luwen.trial.mode')),null);
  await open();
  assert.deepEqual(await page.locator('.trial-row').evaluateAll(nodes=>nodes.map(x=>x.dataset.choice)),['off','low','high']);
  assert.equal(await page.getAttribute('[data-choice=high]','aria-pressed'),'true');
  assert.equal(await page.locator('[data-choice=local]').count(),0);
  assert.doesNotMatch(await page.innerText('.trial-panel'),/OpenDesign|本页数据/);
  assert.equal(await page.innerText('.trial-model'),'DeepSeek V4.1 Flash 1214');
  assert.match(await page.getAttribute('.trial-model a','href'),/^https:\/\/api-docs\.deepseek\.com\//);
  await page.click('[data-choice=low]');
  const ask=async q=>{await page.fill('#q',q);await page.click('#ask .submit')};
  await ask('请设计一个关于社区公园和公共交通可达性的研究方案');
  await page.waitForSelector('.trial-disclosure');
  assert.match(await page.innerText('.trial-disclosure'),/OpenDesign/);
  assert.equal(calls.length,0);
  await page.click('.trial-disclosure [data-ok]');
  await page.waitForSelector('[data-act=offlineOnce]');
  assert.equal(await page.innerText('[data-act=offlineOnce]'),'继续查找已有数据');
  await page.click('[data-act=offlineOnce]');
  await page.waitForSelector('body[data-view=result]');
  assert.equal(calls.length,1);
  state='paused';
  await on('/');
  await ask('厦门岛内2025年每个月的降雨量是多少？请给出月度柱状图并标明出处。');
  await page.waitForSelector('#plot svg');
  await on('/course/');
  await page.fill('#c-brief','三人组做校园步行时间的观察计划。');
  await page.click('[data-course=review]');
  await page.click('[data-course=firstOnly]');
  await page.click('#c-model-error [data-act=finder]');
  await page.waitForSelector('#searchDB');
  await page.click('#nav [data-act=course]');
  assert.match(await page.inputValue('#c-send-text'),/校园步行/);
  await open();assert.equal(await page.getAttribute('[data-choice=low]','aria-pressed'),'true');
  state='ready';limited=true;
  await page.click('[data-choice=refresh]');
  await page.waitForFunction(()=>document.querySelector('[data-choice=high]').textContent.includes('后再试'));
  assert.match(await page.innerText('.trial-alert'),/快速回答/);
  await page.click('[data-choice=off]');
  assert.match(await page.locator('[data-trial-balance]:visible').first().innerText(),/余量少/);
  assert.doesNotMatch(await page.innerText('#c-model-error'),/共享试用暂停/);
  await open();limited=false;await page.click('[data-choice=refresh]');
  await page.waitForFunction(()=>document.querySelector('[data-choice=high]').textContent.includes('3 / 3'));
  assert.doesNotMatch(await page.innerText('.trial-panel'),/后再试|余量较少/);
  assert.deepEqual(calls,['/trial/run']);assert.deepEqual(errors,[]);
  console.log('Shared menu, legacy consent, fallback, automatic lookup and course draft passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,410));process.exitCode=1});
