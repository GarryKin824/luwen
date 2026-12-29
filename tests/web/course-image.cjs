// Build the optional asset with src/web/build_course_image.py --site dist/site
// and run node --test tests/web/course-image.cjs. No remote service is used.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const script=path.resolve(__dirname,'../../src/web/src/course-image.js');
const dir=process.env.LUWEN_OCR_SITE||path.resolve(__dirname,'../../dist/site');
const bin='course-ocr-72fa3f7f.bin',file=path.join(dir,bin);
const base='http://localhost/luwen/';
const source=fs.readFileSync(script,'utf8');
const {chromium}=require('playwright-core');
const cases=[
 {type:'png',size:32,lines:['课程作业要求','每组4人，7天后提交作业。','调研厦门市的公共交通，汇报10分钟。','报告需说明数据来源和样本范围。'],
  expected:['每组4人','7天后','汇报10分钟','数据来源']},
 {type:'jpeg',size:16,lines:['小组展示','每组 5 人，剩余 6 天，课堂汇报 12 分钟。','请比较 2019—2024 年两个城区的就业情况。','评分标准：数据 30%，分析 50%，汇报 20%。'],
  expected:['每组5人','剩余6天','汇报12分钟','2019','2024','30%','50%','20%']},
 {type:'webp',dark:true,size:24,lines:['Course assignment','Teams of 4. Deadline in 7 days.','Give a 10-minute presentation.','Report data sources for 2019 to 2024.'],
  expected:['Courseassignment','Teamsof4','Deadlinein7days','10-minutepresentation','2019to2024']},
 {type:'png',size:22,paste:true,lines:['计量经济学 / Economics','使用 GDP 和 CPI 数据，提交 PDF 和 Excel。','每组 3 人，2027 年 1 月 8 日 18:00 截止。','Presentation: 10 minutes.'],
  expected:['GDP','CPI','PDF','Excel','每组3人','2027年1月8日18:00','10minutes']}
];
async function draw(page,sample){
 return page.evaluate(async({size,lines,type,dark,paste})=>{
   const c=document.createElement('canvas'),ctx=c.getContext('2d');
   const font=size+'px Microsoft YaHei, sans-serif';ctx.font=font;
   c.width=Math.ceil(Math.max(...lines.map(l=>ctx.measureText(l).width))+size*2);
   c.height=size*2*lines.length+size;
   ctx.fillStyle=dark?'#212932':'white';ctx.fillRect(0,0,c.width,c.height);
   ctx.font=font;ctx.fillStyle=dark?'white':'#212932';
   lines.forEach((l,i)=>ctx.fillText(l,size,(i*2+1.5)*size));
   const data=await new Promise(r=>c.toBlob(r,'image/'+type,.96));
   const f=new File([data],'do-not-upload.'+type,{type:data.type});
   const dt=new DataTransfer();dt.items.add(f);
   if(paste){
     const event=new ClipboardEvent('paste',{clipboardData:dt});
     window.inputFile=event.clipboardData.items[0].getAsFile();
   }else{
     const input=document.querySelector('input');input.files=dt.files;
     window.inputFile=input.files[0];
   }
   return {width:c.width,height:c.height,type:inputFile.type,accepted:courseImage.isImage(inputFile)};
 },sample);
}
async function attempt(page,cancelAt=''){
 return page.evaluate(async stop=>{
   const controller=new AbortController(),events=[],start=performance.now();
   try{
     if(stop==='before')controller.abort();
     const result=await courseImage.recognize(inputFile,{signal:controller.signal,
       progress:message=>{events.push(message);if(stop&&message.includes(stop))controller.abort()}});
     return {...result,ms:Math.round(performance.now()-start),events};
   }catch(e){return {error:e.message,name:e.name,events}}
 },cancelAt);
}
test('screenshot import stays local and requires review',{timeout:60000},async t=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_FOR_TESTING||process.env.SHEET_CHROME||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:375,height:812},locale:'zh-CN',hasTouch:true});
 const requests=[],errors=[];
 let mode='normal';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const r=route.request(),url=r.url();
   if([base,base+'course/'].includes(url)&&r.isNavigationRequest())
     return route.fulfill({contentType:'text/html',body:'<meta charset=utf-8>'+(url===base?'':'<meta name="course-preview" content="1">')+'<input type="file"><textarea></textarea>'});
   requests.push({url,method:r.method(),body:r.postData(),referer:r.headers().referer,cookie:r.headers().cookie});
   if(url!==base+bin||mode==='offline')return route.abort();
   if(mode==='redirect')return route.fulfill({status:302,headers:{location:base+'should-never-load'}});
   let bytes=fs.readFileSync(file);
   if(mode==='tampered'){
     const data=zlib.gunzipSync(bytes);data[data.length-1]^=1;bytes=zlib.gzipSync(data);
   }
   if(mode==='oversize')bytes=zlib.gzipSync(Buffer.alloc(5562324));
   return route.fulfill({contentType:'application/octet-stream',body:bytes});
 });
 async function open(url){
   await page.goto(url);
   await page.addScriptTag({content:source});
   await page.evaluate(()=>{
     document.cookie='test=local; path=/';
     document.querySelector('textarea').value='保留原草稿';
     window.started=0;
     const Native=Worker;
     window.Worker=class extends Native{constructor(...a){super(...a);window.started++}};
   });
 }
 await t.test('non-web copies offer a local text fallback without contacting any host',async()=>{
   await page.addScriptTag({content:source});
   const message=await page.evaluate(async()=>{
     try{await courseImage.recognize(new File(['abc'],'test.png'))}catch(e){return e.message}
   });
   assert.match(message,/粘贴/);assert.deepEqual(requests,[]);
 });
 await open(base+'course/');
 await t.test('invalid files and pre-cancel are rejected before fetching anything',async()=>{
   assert.deepEqual(requests,[]);
   const invalid=await page.evaluate(async()=>{
     const wrong=new Uint8Array(100);
     wrong.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,255,255,0,0,255,255]);
     const results=[];
     for(const f of [new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],'bad.png',{type:'image/png'}),
        new File([wrong],'big.png'),new Blob([new Uint8Array(12*1024**2+1)])]){
       try{await courseImage.recognize(f)}catch(e){results.push(e.message)}
     }
     return results;
   });
   assert.match(invalid[0],/PNG/);assert.match(invalid[1],/过大/);assert.match(invalid[2],/过大/);
   await draw(page,{...cases[0],lines:['  ']});assert.match((await attempt(page)).error,/没能读到/);
   await draw(page,cases[0]);assert.equal((await attempt(page,'before')).name,'AbortError');
   assert.deepEqual(requests,[]);
 });
 if(!fs.existsSync(file)){
   await t.test('real OCR needs optional assets',{skip:'First build the assets via src/web/build_course_image.py --site dist/site'},()=>{});
   return;
 }
 await t.test('rejects offline, redirect, altered and oversized responses before worker execution',async()=>{
   for(mode of ['offline','redirect','tampered','oversize']){
     const res=await attempt(page);assert.match(res.error,/资源不可用/);
     assert.equal(await page.evaluate(()=>window.started),0);
   }
   mode='normal';
 });
 await t.test('cancellation works during resource load and recognition',async()=>{
   assert.equal((await attempt(page,'加载')).name,'AbortError');
   assert.equal((await attempt(page,'%')).name,'AbortError');
 });
 for(const sample of cases)await t.test(sample.type+' '+sample.lines[0],async()=>{
   if(sample.paste){await page.setViewportSize({width:1360,height:850});await open(base)}
   const info=await draw(page,sample);assert.ok(info.accepted);
   assert.equal(info.type,'image/'+sample.type);
   const result=await attempt(page);
   t.diagnostic(JSON.stringify({info,text:result.text,confidence:result.confidence,ms:result.ms}));
   assert.equal(result.error,undefined);assert.equal(result.review,true);
   assert.match(result.note,/核对|对照/);
   assert.equal(await page.inputValue('textarea'),'保留原草稿');
   for(const word of sample.expected)assert.ok(result.text.replace(/\s/g,'').includes(word),word);
 });
 await t.test('only same-site, credential-free GET of the pinned asset',async()=>{
   assert.ok(requests.length>=8);
   for(const r of requests)assert.deepEqual(r,{url:base+bin,method:'GET',body:null,referer:undefined,cookie:undefined});
   assert.deepEqual(errors,[]);
   t.diagnostic(JSON.stringify({browser:browser.version(),requests:requests.length,asset:bin}));
 });
});
