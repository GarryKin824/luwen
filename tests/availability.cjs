const {open}=require('./chrome.cjs'),assert=require('node:assert/strict'),fs=require('node:fs');
fs.mkdirSync('qa',{recursive:true});
const sample={name:'WDI',table:'世界发展指标',reader:'wdi',fields:[{name:'人口',column:'SP.POP.TOTL',type:'number',unit:'人'}],keys:['countryiso3code','date'],areas:['CAN'],time:'date',start:2019,end:2021,scope:'加拿大 · 2019–2021',build:'按年核对',test:'先看缺年',route:'按指标检索，选国家和年'},
 second={name:'本机统计表',table:'分区原始记录',fields:[{name:'月均值',column:'v',type:'number'}],keys:['countryiso3code','absent'],time:'date',start:2019,end:2021,areas:['CAN'],where:[{column:'category',values:['A']}]},
 proposal={first:'先核对完整年份，再检查主键。',join:'按经济体与年份',risk:'口径待确认',sources:[sample,second]};
const dummy='offline-luwen-check-credential';
const file=process.argv[2]||'dist/course/index.html';
(async()=>{
 const {page:p,browser,logs}=await open(1250,890,file,false);
 const select=(op,id='')=>p.locator('[data-course="'+op+'"]'+(id!==''?'[data-value="'+id+'"]':'')).first(),click=(op,id)=>select(op,id).click(),act=(op,id)=>click('rv-v-'+op,id);
 const dl=async()=>{let [d]=await Promise.all([p.waitForEvent('download'),act('save')]);await d.saveAs('qa/receipt.json');return fs.readFileSync('qa/receipt.json','utf8')};
 let calls=0,gets=0,errors=[];
 await p.route(/^https?:\/\//,async r=>{
   const req=r.request();
   try{
    if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST','access-control-allow-origin':'*'}});
    if(req.url()==='https://api.deepseek.com/chat/completions'){
      const z=req.postDataJSON();assert.equal(req.headers().authorization,'Bearer '+dummy);
      ++calls;assert.equal(z.messages.length,calls);assert.equal(z.model,'deepseek-flash');assert.equal(z.reasoning_effort,'high');
      if(calls===2){assert.match(z.messages[0].content,/不受任何工具清单/);assert.match(z.messages[1].content,/原始想法/)}
      const reply=calls===1?'先试取公开记录，再确定方案。<img>':JSON.stringify(proposal);
      return r.fulfill({json:{choices:[{message:{content:reply},finish_reason:'stop'}]}});
    }
    assert.equal(req.url(),'https://api.worldbank.org/v2/country/CAN/indicator/SP.POP.TOTL?source=2&format=json&date=2019:2021&per_page=12000');
    assert.equal(req.method(),'GET');assert(!req.headers().authorization&&!req.headers().cookie&&!req.headers().referer&&!req.postData());++gets;
    return r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:[{pages:1,total:3},[1,null,3].map((value,i)=>({value,indicator:{id:'SP.POP.TOTL',value:'Population, total'},date:String(2019+i),countryiso3code:'CAN'}))]});
   }catch(e){errors.push(e.message);await r.abort().catch(()=>{})}
 });
 try {
   await p.fill('#c-brief','原始想法，比较不同地区的年度变化。');await click('review');
   await p.locator('[data-act="model"]:visible').first().click();
   await p.selectOption('#provider','deepseek');await p.fill('#providerKey',dummy);await p.selectOption('#modelLevel','high');
   await p.click('#connectModel [type=submit]');await p.waitForSelector('.modelBadge.connected');
   await click('firstOnly');await act('begin');await p.waitForSelector('#verify-0');
   assert.equal(gets,0);assert.equal(calls,2);assert.equal(JSON.parse(await dl()).receipts[0].result,null);
   await act('remote',0);await p.waitForSelector('.lv-path');assert.equal(gets,0);await act('go',0);
   await p.waitForSelector('#verify-0 .r-result');assert.equal(gets,1);
   const result=JSON.parse(await dl()).receipts[0].result;
   assert.equal(result.complete,2);assert.deepEqual(result.gaps,[2020]);assert.equal(result.origin.sha256.length,64);
   await act('upload',1);await p.setInputFiles('#lv-file',{name:'sensitive-name.csv',mimeType:'text/csv',buffer:Buffer.from('countryiso3code,date,v,category,testheader\nCAN,2019,4,A,hiddenValue\nCAN,2021,5,B,hiddenValue\nUSA,2021,8,A,hiddenValue\n')});
   await act('file',1);await p.waitForSelector('#verify-1 .r-result');
   await act('map',1);await act('apply',1);assert.equal(JSON.parse(await dl()).receipts[1].result.complete,null);
   await act('map',1);await p.selectOption('select[data-lv-key="1"]','date');await act('apply',1);
   const text=await dl(),d=JSON.parse(text);
   assert.doesNotMatch(text,/hiddenValue|testheader|sensitive-name|offline-luwen|原始想法/);
   assert.equal(d.receipts[1].result.complete,1);assert.equal(d.overlap[0].shared,1);
   assert.equal(calls,2);assert.equal(gets,1);
   await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'qa/verify-wide.png'});
   for(const width of [390,320]){
    await p.setViewportSize({width,height:820});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await p.screenshot({path:'qa/verify-'+width+'.png',fullPage:true});
   }
   const safe=await p.evaluate(async()=>{
     const t=await sourceData.parse(new TextEncoder().encode('[{"id":9007199254740993},{"id":9007199254740992}]'),{type:'json'},{});
     return t.rows;
   });assert.notEqual(safe[0][0],safe[1][0]);
   await act('discard',1);assert.equal(JSON.parse(await dl()).receipts[1].result,null);
   await act('close');await act('begin');assert.equal(calls,2);
   assert.deepEqual(errors,[]);assert.deepEqual(logs,[]);
   console.log('OK: synthetic two-step flow, consent, public and local evidence, manual keys, no secret/rows in export, safe IDs, 390/320 layouts.');
 }catch(e){console.log(errors,logs,(await p.locator('body').innerText()).slice(-350));throw e}finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});

