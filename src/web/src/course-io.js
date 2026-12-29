/* Extract text locally. No embedded links, commands, macros or external relationships are followed. */
const courseIO=(()=>{
 const MB=1024**2,limit=30000;
 const tooBig=()=>Error('材料太长，请只选作业要求那几页或粘贴相关段落。');
 function check(f,bytes=8*MB){if(!f||!f.size)throw Error('文件是空的。');if(f.size>bytes)throw tooBig()}
 function decode(buf){
   try{return new TextDecoder('utf-8',{fatal:true}).decode(buf)}
   catch{throw Error('请另存为 UTF-8 编码，或直接粘贴文字。')}
 }
 async function inflate(buffer,kind,max){
   const stream=new Blob([buffer]).stream().pipeThrough(new DecompressionStream(kind));
   const reader=stream.getReader();let chunks=[],size=0;
   try{
     for(;;){
       const {done,value}=await reader.read();if(done)break;
       size+=value.length;if(size>max){await reader.cancel();throw tooBig()}chunks.push(value);
     }
   }finally{reader.releaseLock()}
   return new Blob(chunks);
 }
 async function office(buf,kind){
   const v=new DataView(buf.buffer),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
   const bad=()=>Error('请使用未加密的 DOCX 或 PPTX 文件，或直接粘贴文字。');
   let end=buf.length-22;
   while(end>=Math.max(0,buf.length-65557)&&u32(end)!==0x06054b50)end--;
   if(end<Math.max(0,buf.length-65557)||u16(end+8)>4000||u16(end+4)||u16(end+6))throw bad();
   let p=u32(end+16),length=0;const parts=[];
   for(let i=0;i<u16(end+10);i++){
     if(p+46>end||u32(p)!==0x02014b50)throw bad();
     const count=u16(p+28),name=decode(buf.slice(p+46,p+46+count));
     if(kind==='docx'?name==='word/document.xml':/^ppt\/slides\/slide[1-9][0-9]*\.xml$/.test(name)){
       const m=u16(p+10),n=u32(p+42),bytes=u32(p+20),expect=u32(p+24);
       if(n+30>end||u32(n)!==0x04034b50||u16(p+8)&1||![0,8].includes(m))throw bad();
       const at=n+30+u16(n+26)+u16(n+28);
       if(at+bytes>end||bytes>8*MB)throw bad();
       length+=expect;if(length>12*MB||parts.length>=80)throw tooBig();
       parts.push({name,m,expect,zip:buf.subarray(at,at+bytes),order:Number(name.match(/[0-9]+/)?.[0]||1)});
     }
     p+=46+count+u16(p+30)+u16(p+32);
   }
   if(!parts.length||new Set(parts.map(x=>x.name)).size!==parts.length)throw bad();
   const result=[];
   for(const part of parts.sort((a,b)=>a.order-b.order)){
     const bytes=part.m?new Uint8Array(await (await inflate(part.zip,'deflate-raw',part.expect)).arrayBuffer()):part.zip;
     if(bytes.length!==part.expect)throw bad();
     const xml=decode(bytes);
     if(/<!(?:DOCTYPE|ENTITY)/i.test(xml))throw bad();
     const doc=new DOMParser().parseFromString(xml,'application/xml');
     if(doc.querySelector('parsererror'))throw bad();
     const lines=[];
     for(const el of doc.getElementsByTagNameNS('*','p')){
       const line=Array.from(el.getElementsByTagNameNS('*','t'),s=>s.textContent).join('').trim();
       if(line)lines.push(line);
     }
     if(lines.length)result.push((kind==='pptx'?'〔幻灯片 '+part.order+'〕\n':'')+lines.join('\n'));
   }
   return {text:result.join('\n\n'),skip:parts.length-result.length,total:parts.length};
 }
 async function pdf(blob){
   const urls=[];
   const moduleURL=async id=>{
     if(location.protocol==='chrome-extension:')return new URL(id==='courseWorker'?'pdf.worker.min.mjs':'pdf.min.mjs',location.href).href;
     const bytes=Uint8Array.from(atob(document.getElementById(id).textContent),s=>s.charCodeAt(0));
     const js=await inflate(bytes,'gzip',4*MB);
     const source=new Blob([js],{type:'text/javascript'});
     if(id==='courseWorker'&&location.protocol==='file:'){
       return await new Promise((ok,fail)=>{const r=new FileReader();r.onerror=()=>fail(r.error);r.onload=()=>ok(r.result);r.readAsDataURL(source)});
     }
     const url=URL.createObjectURL(source);urls.push(url);return url;
   };
   let worker,loading,timer;const run=async()=>{
     const lib=await import(await moduleURL('coursePDF'));
     worker=new Worker(await moduleURL('courseWorker'),{type:'module'});
     lib.GlobalWorkerOptions.workerPort=worker;
     loading=lib.getDocument({data:blob,disableAutoFetch:true,disableRange:true,disableStream:true,
       isEvalSupported:false,disableFontFace:true,useSystemFonts:false,useWorkerFetch:false,enableXfa:false,
       isOffscreenCanvasSupported:false,stopAtErrors:false,maxImageSize:1,verbosity:0});
     loading.onPassword=()=>{loading.destroy()};
     const doc=await loading.promise;
     if(doc.numPages>45)throw tooBig();
     const result=[];let size=0,skip=0;
     for(let n=1;n<=doc.numPages;n++){
       const page=await doc.getPage(n),packet=await page.getTextContent();
       let line='',last=0;
       for(const t of packet.items){
         if(!('str' in t))continue;
         let y=t.transform[5];if(last&&Math.abs(y-last)>Math.max(3,t.height*.8)&&!line.endsWith('\n'))line+='\n';
         line+=t.str+(t.hasEOL?'\n':'');last=y;
       }
       line=line.replace(/[\ue000-\uf8ff]/g,' ').replace(/(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'').replace(/[ \f\t]+/g,' ').trim();
       if(!line||!/[A-Za-z0-9\u3400-\u9fff]{2}/.test(line))skip++;
       else result.push('〔第 '+n+' 页〕\n'+line);
       size+=line.length;page.cleanup();if(size>limit)throw tooBig();
     }
     return {text:result.join('\n\n'),skip,total:doc.numPages};
   };
   try{
     return await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('读取超时，请粘贴作业要求。')),22000)})]);
   }catch(e){
     if(/材料太长|读取超时/.test(e.message))throw e;
     throw Error('未能提取 PDF 正文。请用未加密的文字版，或直接粘贴作业要求。');
   }finally{
     clearTimeout(timer);if(loading)loading.destroy().catch(()=>{});worker?.terminate();
     for(const u of urls)URL.revokeObjectURL(u);
   }
 }
 async function brief(file){
   check(file);const ext=file.name.toLowerCase().split('.').at(-1),buf=new Uint8Array(await file.arrayBuffer());
   let pack;
   if(['txt','md'].includes(ext))pack={text:decode(buf),skip:0,total:1};
   else if(['docx','pptx'].includes(ext))pack=await office(buf,ext);
   else if(ext==='pdf')pack=await pdf(buf);
   else throw Error('请用 PDF、DOCX、PPTX、TXT 或 Markdown 格式的题面。');
   pack.text=pack.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();
   if(!pack.text)throw Error('未读到正文。可把需要的页面截成图片，在在线版粘贴截图。');
   if(pack.text.length>limit)throw tooBig();
   return pack;
 }
 async function table(file){
   check(file);
   if(!/\.(csv|tsv)$/i.test(file.name))throw Error('请用 UTF-8 编码的 CSV 或 TSV 表格。');
   const {cols,rows}=splitRows(decode(await file.arrayBuffer()));
   if(!rows.length)throw Error('只有表头，请补充数据行。');
   return {columns:cols,rows};
 }
 return {brief,table};
})();

