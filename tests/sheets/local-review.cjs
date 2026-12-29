'use strict';
// Run through test_local_ranges.py after building the offline page.
const {open}=require('../chrome.cjs'),path=require('node:path'),assert=require('node:assert/strict');
const fixture=name=>path.join(process.argv[2],name);
(async()=>{
  const {browser,page:p,logs,http}=await open(320,750,path.resolve(__dirname,'../../dist/course/index.html'));
  try{
    const inModal=action=>p.click('#modal [data-course="'+action+'"]');
    const small=async()=>assert(await p.evaluate(()=>['body','#detailBody','.c-modal'].every(q=>{
      const el=document.querySelector(q);return el.scrollWidth<=el.clientWidth+1;
    })));
    await p.setInputFiles('#c-file',fixture('groups.xlsx'));
    await p.waitForSelector('#q-count');
    assert.match(await p.innerText('#q-cell-1'),/合并续行 1.*另缺 2/);
    assert.match(await p.innerText('#q-count'),/5 行/);
    await p.check('[data-merge="q"]');
    assert.match(await p.innerText('#q-cell-1'),/缺 2/);
    await p.selectOption('[data-q-pos="1"]','required');
    await inModal('quickCheck');await small();
    assert.match(await p.innerText('#q-state'),/3 行通过字段检查/);
    await p.keyboard.press('Escape');
    await p.fill('#c-brief','根据我的任务做核对');
    await p.click('#c-local-tools [data-course="quickFile"]');
    assert.match(await p.innerText('#q-state'),/3 行通过字段检查/);
    assert.doesNotMatch(await p.evaluate(()=>course.localSummaryText()),/PRIVATE/);
    await p.click('.q-notes summary');await p.check('#q-notes');
    assert.match(await p.innerText('#q-count'),/7 行/);
    await inModal('clearLocal');
    assert.equal(await p.evaluate(()=>course.localStatus()),'');
    await p.setInputFiles('#c-file',fixture('panel.csv'));
    await p.waitForSelector('#q-count');
    for(const i of [1,2,3,4])await p.selectOption('[data-q-pos="'+i+'"]',i===4?'numeric':'keys');
    await p.selectOption('#q-year','2');await p.fill('#q-start','2020');await p.fill('#q-end','2021');
    await p.click('#q-targets summary');
    await p.selectOption('#q-axis-0','id');await p.fill('#q-values-0','PRIVATE-A\nPRIVATE-B');
    await p.click('[data-add-axis]');await p.selectOption('#q-axis-1','level');
    await p.fill('#q-values-1','I\nII');await inModal('quickCheck');await small();
    assert.match(await p.innerText('#q-state'),/未出现 4 组.*缺完整唯一记录 2 组/);
    assert.doesNotMatch(await p.evaluate(()=>course.localSummaryText()),/PRIVATE/);
    await inModal('clearLocal');
    await p.click('#c-local-tools [data-course="tables"]');
    for(const i of [0,1]){
      await p.setInputFiles('[data-table="'+i+'"]',i?{name:'right.csv',mimeType:'text/csv',
        buffer:Buffer.from('站点,批次,支出\nPRIVATE-A,1,3\nPRIVATE-A,2,\nPRIVATE-X,5,1\n')}:fixture('groups.xlsx'));
      await p.waitForSelector('#c-key-'+i+'-0');
      await p.selectOption('#c-key-'+i+'-0','站点');await p.selectOption('#c-key-'+i+'-1','批次');
      await p.selectOption('#c-col-'+i+'-2','number');
      if(!i)await p.check('[data-merge="pair0"]');
    }
    await inModal('audit');await small();
    const text=await p.innerText('#q-join');
    assert.match(text,/共同键 2 个，双方都完整且唯一 1 行/);
    assert.match(text,/PRIVATE-A \/ 2.*第二张缺值/);
    assert.match(text,/PRIVATE-X \/ 5.*第一张缺行/);
    assert.deepEqual(logs,[]);assert.deepEqual(http,[]);
    console.log('Local-only workbook, task reuse, coverage and two-file review passed.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
