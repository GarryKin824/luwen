/* Local, page-level PDF mentions only. Also copy this file verbatim to
   proof-pdf-worker.cjs beside the CLI and its bundled pdfjs/ directory. */
const proofPDF=(()=>{
  const node=typeof require==='function'&&typeof __dirname==='string'&&
    typeof process==='object'&&!!process?.versions?.node;
  const timeout=20000,limit=8*1048576,maxPages=240,maxChars=2000000;
  const unavailable='本地 PDF 解析器不可用，请打开原文件核对。';
  const expired='PDF 解析超时，请按页拆分后重试。';
  function result(flag){
    return {kind:'page',format:'PDF',columns:[],rows:[],matches:[],pageHits:[],
      pageCount:null,textPages:[],emptyPages:[],failedPages:[],partial:!!flag,flags:flag?[flag]:[]};
  }
  const norm=s=>s.normalize('NFKC').replace(/[\u0000-\u0009\u000b-\u001f\ue000-\uf8ff\ufffd]/g,' ')
    .replace(/[^\S\n]+/g,' ').replace(/(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])/g,'').trim();
  const list=a=>Array.isArray(a)?a.slice(0,64):[a];
  function words(check){
    const w=[];
    for(const k of ['units','anchors','titles','values','keys','numbers','time','terms','where']){
      for(const item of list(check[k])){
        const term=k==='where'?item?.column:item;
        if(typeof term!=='string'||term.length>140)continue;
        const raw=term.trim(),key=norm(raw),exact=k==='units';
        if(!key||/[\r\n]/.test(raw)||w.some(z=>z.term===raw))continue;
        if(key.length===1&&!['units','anchors','keys','values','numbers','where'].includes(k))continue;
        w.push({term:raw,key:exact?key:key.toLowerCase(),exact});
        if(w.length===64)return w;
      }
    }
    return w;
  }
  function has(s,key,unit){
    const edge=unit?/[\p{L}_]/u:/[a-zA-Z0-9_]/;
    for(let i=s.indexOf(key);i>=0;i=s.indexOf(key,i+1)){
      if(i&&edge.test(key[0])&&edge.test(s[i-1]))continue;
      if(edge.test(key.at(-1))&&edge.test(s[i+key.length]||''))continue;
      return true;
    }
    return false;
  }
  async function pageText(page,budget){
    const reader=page.streamTextContent().getReader();
    let text='',items=0,done=false;
    try{
      while(true){
        const chunk=await reader.read();
        if(chunk.done){done=true;return text}
        for(const t of chunk.value.items){
          if(++items>60000)throw Error();
          if(typeof t.str!=='string')continue;
          budget.left-=t.str.length+(t.hasEOL?1:0);
          if(budget.left<0||text.length+t.str.length>160000)throw Error();
          text+=t.str+(t.hasEOL?'\n':'');
        }
      }
    }finally{
      if(!done)reader.cancel(Error('limit')).catch(()=>{});
    }
  }
  async function scan(lib,data,terms,state){
    const out=result(),hits=terms.map(()=>[]);
    let mapping=false,locked=false;
    try{
      const task=state.task=lib.getDocument({data,worker:state.port,
        disableAutoFetch:true,disableRange:true,disableStream:true,isEvalSupported:false,
        disableFontFace:true,useSystemFonts:false,useWorkerFetch:false,enableXfa:false,
        disableWorkerRendering:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,
        useWasm:false,maxImageSize:1,verbosity:0,
        BinaryDataFactory:class{async fetch({kind}){if(kind==='cMapUrl')mapping=true;throw Error('offline')}}
      });
      task.onPassword=reply=>{locked=true;reply(Error('locked'))};
      const doc=await task.promise;
      if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1)throw Error();
      out.pageCount=doc.numPages;
      const budget={left:maxChars};let n=0;
      while(n<Math.min(doc.numPages,maxPages)&&budget.left>0&&!state.closed){
        let page;
        try{
          page=await doc.getPage(++n);
          const raw=await pageText(page,budget);
          const text=norm(raw),lower=text.toLowerCase();
          if(!/[\p{L}\p{N}]/u.test(text)){out.emptyPages.push(n);continue}
          out.textPages.push(n);
          terms.forEach(({key,exact},i)=>{if(has(exact?text:lower,key,exact))hits[i].push(n)});
        }catch{out.failedPages.push(n)}
        finally{page?.cleanup()}
      }
      hits.forEach((pages,i)=>{
        if(pages.length){const term=terms[i].term;out.matches.push(term);out.pageHits.push({term,pages})}
      });
      if(n<doc.numPages)out.flags.push('PDF 共 '+doc.numPages+' 页，受读取上限限制，仅检查了前 '+n+' 页。');
      if(mapping)out.flags.push('缺少部分字体的字符映射，相关文字可能无法识别。');
      if(out.emptyPages.length)out.flags.push(out.emptyPages.length+' 页未检出可用文字，可能是扫描件、空白页或文字无法解码。');
      if(out.failedPages.length)out.flags.push(out.failedPages.length+' 页解析失败或超出单页读取上限。');
      out.partial=!!out.flags.length;
      out.flags.push('页码按 PDF 文件顺序计算。词语出现只证明提及，未核验表格数值或覆盖范围。');
      return out;
    }catch{
      return result(locked?'PDF 需要密码，请提供可公开读取的版本。':'PDF 解析失败，未取得可核对的正文。');
    }
  }
  function close(state){
    state.closed=true;
    state.task?.destroy().catch(()=>{});
    state.port?.destroy();
    state.worker?.terminate();
    for(const url of state.urls||[])URL.revokeObjectURL(url);
  }
  async function webURL(id,state){
    if(location.protocol==='chrome-extension:')
      return new URL(id==='courseWorker'?'pdf.worker.min.mjs':'pdf.min.mjs',location.href).href;
    const bytes=Uint8Array.from(atob(document.getElementById(id).textContent),c=>c.charCodeAt(0));
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks=[];let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.length)>4194304||state.closed){reader.cancel().catch(()=>{});throw Error()}
      chunks.push(value);
    }
    const source=new Blob(chunks,{type:'text/javascript'});
    if(id==='courseWorker'&&location.protocol==='file:'){
      return new Promise((ok,fail)=>{
        const r=new FileReader();r.onerror=()=>fail(Error());r.onload=()=>ok(r.result);r.readAsDataURL(source);
      });
    }
    if(state.closed)throw Error();
    const url=URL.createObjectURL(source);state.urls.push(url);return url;
  }
  async function web(data,terms){
    const state={urls:[]};let timer;
    try{
      const run=async()=>{
        const lib=await import(await webURL('coursePDF',state));
        const src=await webURL('courseWorker',state);
        if(state.closed)throw Error();
        const worker=state.worker=new Worker(src,{type:'module'});
        const error=new Promise((_,fail)=>{worker.onerror=()=>fail(Error())});
        state.port=new lib.PDFWorker({port:worker,verbosity:0});
        return Promise.race([scan(lib,data,terms,state),error]);
      };
      return await Promise.race([run(),new Promise(ok=>{timer=setTimeout(()=>ok(result(expired)),timeout)})]);
    }catch{return result(unavailable)}
    finally{clearTimeout(timer);close(state)}
  }
  function native(data,terms){
    return new Promise(ok=>{
      const {Worker}=require('node:worker_threads');
      const worker=new Worker(require('node:path').join(__dirname,'proof-pdf-worker.cjs'),{
        workerData:{pdfProbe:true,data,terms},transferList:[data.buffer],
        execArgv:[],env:{},stdout:true,stderr:true,resourceLimits:{maxOldGenerationSizeMb:192}
      });
      worker.stdout.resume();worker.stderr.resume();
      const timer=setTimeout(()=>finish(result(expired)),timeout);
      let done=false;
      function finish(out){
        if(done)return;
        done=true;clearTimeout(timer);worker.terminate().catch(()=>{});ok(out);
      }
      worker.once('message',finish);
      worker.once('error',()=>finish(result(unavailable)));
      worker.once('exit',()=>finish(result(unavailable)));
    });
  }
  // Only the isolated Node worker installs missing text-path builtins.
  async function inWorker({data,terms}){
    globalThis.Iterator??={prototype:Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()))};
    Promise.withResolvers??=()=>{
      let resolve,reject;
      const promise=new Promise((a,b)=>{resolve=a;reject=b});
      return {promise,resolve,reject};
    };
    Promise.try??=(fn,...args)=>new Promise(resolve=>resolve(fn(...args)));
    URL.parse??=(...a)=>{try{return new URL(...a)}catch{return null}};
    Uint8Array.prototype.toHex??=function(){return Buffer.from(this).toString('hex')};
    for(const M of [Map,WeakMap]){
      M.prototype.getOrInsertComputed??=function(k,fn){if(!this.has(k))this.set(k,fn(k));return this.get(k)};
      M.prototype.getOrInsert??=function(k,v){if(!this.has(k))this.set(k,v);return this.get(k)};
    }
    Math.sumPrecise??=values=>{let n=0;for(const x of values)n+=x;return n};
    const lib=await import('./pdfjs/pdf.min.mjs');
    await import('./pdfjs/pdf.worker.min.mjs');
    const state={};
    try{return await scan(lib,data,terms,state)}finally{close(state)}
  }
  if(node&&typeof __filename==='string'&&/[\\/]proof-pdf-worker\.cjs$/.test(__filename)){
    const {parentPort,workerData}=require('node:worker_threads');
    if(parentPort&&workerData?.pdfProbe)
      inWorker(workerData).catch(()=>result(unavailable)).then(out=>parentPort.postMessage(out));
  }
  async function read(bytes,check={}){
    try{
      if(!(bytes instanceof Uint8Array)||bytes.length>limit||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')
        return result('PDF 文件头不完整或文件超出读取上限。');
      return await (node?native:web)(new Uint8Array(bytes),words(check||{}));
    }catch{return result(unavailable)}
  }
  return {read};
})();
