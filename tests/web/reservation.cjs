// A refused preflight has no provider call. A short wait may resume only
// the same already requested review in this visible tab.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),path=require('node:path');
const {design,reviewed}=require('./responses.cjs');
const site='https://garrykin-luwen.ms.show',root=path.resolve(__dirname,'../../dist/site');
const status=()=>({now:Math.floor(Date.now()/1000),state:'ready',daily:{low:10,high:3},limits:{low:10,high:3},dayReset:Math.floor(Date.now()/1000)+2200,retryAt:0});
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_FOR_TESTING,headless:true});
 try{
  for(const stop of [false,true]){
    const p=await b.newPage(),calls=[],errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9000);
    await p.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site&&['/','/series.bin'].includes(u.pathname))return r.fulfill({path:path.join(root,u.pathname==='/'?'index.html':'series.bin')});
      if(u.origin!=='https://garrykin-luwentrial.ms.show')return r.abort();
      const headers={'access-control-allow-origin':site,'access-control-allow-headers':'content-type','access-control-allow-methods':'POST'};
      if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
      if(u.pathname==='/trial/status')return r.fulfill({headers,json:{session:'a'.repeat(40),status:status()}});
      const {stage,level,job,input}=req.postDataJSON();calls.push({stage,level,job,input});
      if(calls.length===2)return r.fulfill({headers,status:429,json:{status:status(),error:'budget',retryAt:status().now+2}});
      const response=/review/i.test(stage)?reviewed:design;
      await r.fulfill({headers,contentType:'application/x-ndjson',body:JSON.stringify({text:JSON.stringify(response)})+'\n'+JSON.stringify({done:true,status:status()})+'\n'});
    });
    await p.goto(site);
    await p.fill('#q','请给出2010至2025年厦门岛内外常住人口的比较方案。');
    await p.click('#ask .submit');await p.click('.trial-disclosure [data-ok]');
    await p.getByText(/秒后继续核对/).first().waitFor({state:'visible'});
    if(stop)await p.locator('[data-act=stopModel]:visible').first().click();
    await p.waitForSelector('.studyPlan');
    if(stop){
      await p.waitForTimeout(2300);
      assert.match(await p.innerText('.studyPlan'),/已保留初稿/);assert.equal(calls.length,2);
    }else{
      assert.equal(calls.length,3);assert.deepEqual(calls[1],calls[2]);assert.doesNotMatch(await p.innerText('.studyPlan'),/已保留初稿/);
    }
    assert.deepEqual(errors,[]);await p.close();
  }
  console.log('Short budget wait, identical continuation and stop without another call passed.');
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1});
