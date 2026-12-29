'use strict';
// Run after src/build.py. No provider, service or external datasets needed.
const {open}=require('../chrome.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const {page:p,browser,logs,http}=await open(1280,850,'dist/index.html');
 try{
  const download=async action=>{
   const [file]=await Promise.all([p.waitForEvent('download'),action()]);
   return fs.readFileSync(await file.path(),'utf8');
  };
  const graph=async (q,chartMode)=>p.evaluate(([sourceBrief,chartMode])=>{
   const s=window.testGraph={sourceBrief,chartMode};
   setPage('course','<div class="cw cr-view">'+courseResult.dataView(s,'')+'</div>');
   courseResult.mount(s);
   return document.querySelector('.cr-chartbar')?.textContent||'';
  },[q,chartMode]);
  const chartFile=type=>download(()=>p.evaluate(type=>courseResult.exportChart(window.testGraph,type),type));
  const parse=raw=>p.evaluate(raw=>splitRows(raw),raw);
  const values=async()=>parse(await chartFile('csv'));
  const title=await graph('2015 到 2024 年，厦门海沧区和翔安区谁的常住人口增加更多？');
  assert.match(title,/2015–2024 年/);
  assert.match(title,/下载图表数据 CSV/);
  assert.match(title,/下载完整原表/);
  assert.equal(await p.locator('#cr-plot circle').count(),20);
  const svg=await chartFile('svg');
  assert.match(svg,/2015–2024/);
  assert.match(svg,/海沧.*翔安/);
  assert.doesNotMatch(svg,/湖里|思明|集美|同安/);
  const selected=await values();
  assert.deepEqual(selected.cols,['年份','海沧（万人）','翔安（万人）']);
  const original=await download(()=>p.click('[data-act=courseCSV]'));
  const full=await parse(original);
  assert.equal(full.rows.length,16);
  assert.equal(full.cols.length,8);
  assert.equal(selected.rows.length,10);
  assert.deepEqual(selected.rows,full.rows.filter(([y])=>y>=2015&&y<=2024).map(r=>selected.cols.map(col=>r[full.cols.indexOf(col)])));
  assert.deepEqual(selected.rows[0],['2015','45.7','46.5']);
  assert.deepEqual(selected.rows.at(-1),['2024','62.6','65.1']);
  await p.click('[data-act=viewMaterial]');
  assert.equal(await download(()=>p.click('#previewDownload')),original);
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:360,height:790});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await graph('厦门湖里与集美2020—2021年各区GDP');
  assert.deepEqual((await values()).cols,['年份','湖里（亿元）','集美（亿元）']);
  await graph('厦门2025年岛内月降雨量');
  const month=await values();
  assert.deepEqual(month.cols,['年份','月份','降雨量（毫米）']);
  assert.equal(month.rows.length,12);
  assert.equal(await graph('厦门1990—1992年海沧区常住人口'),'');
  const island='厦门2016—2021年岛内外常住人口占比';
  await graph(island);
  const share=await values();
  await graph(island,'raw');
  const raw=await values();
  assert.deepEqual(raw.cols,['年份','岛内（万人）','岛外（万人）']);
  assert.equal(share.rows.length,6);
  raw.rows.forEach(([y,a,b],i)=>{
   assert.equal(share.rows[i][0],y);
   assert(Math.abs(+share.rows[i][1]-100*b/(+a + +b))<1e-9);
  });
  const cards=await p.evaluate(()=>{
   const source=sourceMap.get('xm-tour').name;
   return ['厦门市社会消费品零售总额','厦门市年度游客接待量','各区游客接待量','厦门市逐日游客量'].map(name=>
    courseBridge.tools({source,covers:[name]}));
  });
  assert.match(cards[1],/data-val="visits"/);
  for(const card of [cards[0],cards[2],cards[3]]){
   assert.match(card,/查公报原文/);assert.doesNotMatch(card,/游客|data-val="visits"/);
  }
  await p.evaluate(()=>{
   S.view='result';S.q='2024年厦门市逐日降水和客流量有什么关系？';
   toolDialog('geo-ghcn');
  });
  await p.waitForFunction(()=>$('station-coverage')?.textContent.includes('342/366'));
  assert.match(await p.innerText('#station-coverage'),/CHM00059134.*PRCP.*10.*毫米.*2024/);
  assert.match(await p.locator('.toolPage a.batchOpen').getAttribute('href'),/CHM00059134\.csv$/);
  await p.click('[data-act=openSet]');
  const annual=await parse(await download(()=>p.click('#previewDownload')));
  assert.deepEqual(annual.rows,[['2024','','342','366']]);
  await p.keyboard.press('Escape');
  await p.evaluate(()=>toolDialog('13543612'));
  assert.equal(await p.locator('[data-act=openSet]').count(),0);
  assert.match(await p.innerText('#modal'),/取数方法.*|打开说明/);
  await p.keyboard.press('Escape');
  await p.evaluate(()=>ask(samplesById['xm-book'][1],false,true));
  await p.selectOption('#cityKey','xmu');
  await p.waitForFunction(()=>S.report.cityKey==='xmu');
  const change=await p.evaluate(()=>[document.querySelector('.question h1').textContent,priorContext().previous]);
  assert.match(change[0],/厦门大学/);assert.match(change[1].question,/厦门大学/);
  assert.equal(change[1].request.measure,'xmu');
  const follow=async text=>{
   const version=await p.evaluate(()=>S.version);
   await p.fill('#followQ',text);
   await p.press('#followQ','Enter');
   await p.waitForFunction(old=>S.version>old&&S.view==='result'&&!!document.querySelector('#followQ'),version);
   return p.evaluate(()=>({title:document.querySelector('.question h1')?.textContent,
     head:S.report?.head,request:priorContext().previous.request,source:priorContext().evidence?.source}));
  };
  const single=await follow('只看2024年');
  assert.equal(single.request?.measure,'xmu');assert.match(single.head,/47,734/);
  const enrolled=await follow('只研究在校生人数');
  assert.equal(enrolled.request?.measure,'xmu');assert.match(enrolled.title,/厦门大学/);
  assert.match(enrolled.head,/2024 年.*在校生.*47,734/);assert.match(enrolled.source,/表 9-6/);
  const grads=await follow('只看2025年毕业生人数');
  assert.equal(grads.request?.measure,'xmu');assert.match(grads.head,/2025 年.*毕业生.*11,973/);
  const switched=await follow('只研究2024年厦门六区常住人口');
  assert.equal(switched.request?.measure,'pop');assert.doesNotMatch(switched.title,/厦门大学/);
  await p.selectOption('#cityKey','xmu');
  await p.waitForFunction(()=>S.report.cityKey==='xmu');
  const other=await follow('只研究2024年北京大学在校生人数');
  assert.notEqual(other.request?.measure,'xmu');assert.notEqual(other.request?.measure,'pop');
  assert.deepEqual(logs,[]);assert.deepEqual(http,[]);
  console.log('Chart CSV, original table, district and date selection, station coverage, source scope and handoff OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
