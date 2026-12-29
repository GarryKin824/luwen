// An outside data product cannot inherit another provider's names or evidence.
// Confirm headers manually. Nothing else in the pasted sample should escape.
'use strict';
const assert=require('node:assert/strict'),{open}=require('../chrome.cjs');
(async()=>{
 const {page:p,browser,logs}=await open(390,844,'dist/index.html',false);
 const draft={question:'对比每月湖水深度变化',unit:'逐次测量记录',method:'按月计算均值。',
  variables:[{name:'深度',measure:'测量深度，单位为米',databases:['全球海平面月值'],terms:['水深']}],
  steps:['先看同一位置的深度列。','统计各月记录。'],limitation:'读数要定标。',fallback:'核对说明。',request:null};
 const data=[],press=id=>p.locator('[data-act="'+id+'"]:visible').first().click();
 try{
  await p.route(/^https?:\/\//,async r=>{
    const body=r.request().postDataJSON(),query=JSON.parse(body.messages.at(-1).content);
    data.push(query);
    const response=query.format?.mode==='answer'?{mode:'answer',answer:'两列的基准不同，应查测量说明。'}:
      query.trial?{...draft,use_data:false,sources:[null]}:draft;
    return r.fulfill({json:{choices:[{message:{content:JSON.stringify(response)}}]}});
  });
  await press('model');await p.fill('#providerKey','offline-sample-fixture-01');await p.click('#connectModel [type=submit]');
  await p.fill('#q','使用北岸大学 LakeWatch 水文目录，整理2018年的测量深度月变化。');
  await p.click('#ask .submit');await p.waitForSelector('.studyPlan');
  assert.equal(data.length,2);
  assert.equal(data[0].source_guide,undefined);assert.deepEqual(data[0].constraints.include,[]);
  assert.deepEqual(data[1].candidates,[[]]);assert.match(await p.innerText('.measureRow'),/LakeWatch/);
  assert.doesNotMatch(await p.innerText('.measureRow'),/全球海平面月值/);
  await p.fill('#followQ','为什么会有两列深度？先不改方案。');
  await p.click('#follow [type=submit]');await press('verifyHeaders');
  assert.equal(data.length,2);
  await p.fill('#sampleHead','station\tdepthA\tdepthB\tPRIVATE-COL\nPRIVATE-SITE\t1024\t12\tSECRET-ROW');
  await p.click('#sampleUse');await p.selectOption('#headA','1');await p.selectOption('#headB','2');
  await p.click('#usePair');assert.equal(data.length,2);
  assert.match(await p.inputValue('#followQ'),/depthA.*depthB/);
  assert.equal(await p.inputValue('#followMode'),'discuss');
  await p.click('#follow [type=submit]');await press('approveDesign');
  await p.waitForFunction(()=>document.querySelectorAll('.exchange').length===2);
  assert.equal(data.length,3);assert.match(data.at(-1).input,/depthA.*depthB/);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE-|SECRET-ROW/);assert.deepEqual(logs,[]);
  console.log('Provider identity, two-field clarification and explicit selection without sample rows OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,421));process.exitCode=1});
