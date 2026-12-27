/* Network reads require an exact preview. A different path, query, source
   or grant is never inferred from a request that happened to succeed. */
const proofRun=(()=>{
  const {publicURL,arr,unique,label,field,plan}=proofPlan;
  const maxRequests=10,timeoutMs=22000;
  function exactAddress(s,spec){
    const p=publicURL(s,spec);
    return p.url||p.manual||'';
  }
  function preview(proposal,spec,catalog=[]){
    const clean=plan(proposal,spec),requests=[],seen=new Set();
    const index=typeof proofDiscover==='undefined'?[]:proofDiscover.pack(clean,catalog);
    function add(c,s,role,description){
      const u=publicURL(s,spec);
      const url=u.url||u.manual;
      if(!url||seen.has(c.id+' '+url))return;
      if(role!=='source'&&requests.some(r=>r.url===url))return;
      seen.add(c.id+' '+url);
      requests.push({id:c.id,role,url,host:u.host,source:c.source,note:description,...(u.manual?{manual:true}:{})});
    }
    for(const c of clean.checks)add(c,c.url,'source','模型建议的原始入口');
    for(const c of clean.checks){
      const planned=typeof proofDiscover==='undefined'?[]:proofDiscover.routes(c,spec,index);
      for(const r of planned.slice(0,2))add(c,r.url,r.role,r.note);
    }
    for(const c of clean.checks)add(c,c.page,'page','发布说明或备用入口');
    const selected=unique(requests.filter(x=>!x.manual).map(x=>x.url)).slice(0,maxRequests);
    return {plan:clean,index,requests,selected,limit:maxRequests};
  }
  function authorize(work,urls,spec){
    const permitted=new Set(work.requests.map(x=>x.url));
    if(!Array.isArray(urls)||urls.length>maxRequests||unique(urls).length!==urls.length||urls.some(u=>!permitted.has(u)||!u||exactAddress(u,spec)!==u))throw Error('请重新确认本次的完整公开地址。');
    return work.requests.filter(r=>urls.includes(r.url));
  }
  async function receive(response,limit=proofFiles.limit){
    if(!response.body?.getReader)throw Error('浏览器不支持限量读取，请下载小样本后导入。');
    const reader=response.body.getReader(),chunks=[];let size=0,partial=response.status===206;
    try{
      for(;;){
        const {value,done}=await reader.read();if(done)break;
        const take=Math.min(value.byteLength,limit-size);
        if(take)chunks.push(value.subarray(0,take));size+=take;
        if(take!==value.byteLength){partial=true;await reader.cancel();break}
      }
    }finally{reader.releaseLock()}
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
    return {bytes,partial};
  }
  async function download(url,spec,signal,confirmed=''){
    const candidate=publicURL(url,spec);
    if(!url||url!==candidate.url&&!(url===candidate.manual&&url===confirmed))throw Error('地址与授权不符。');
    const controller=new AbortController(),cancel=()=>controller.abort();
    if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,proofFiles.cap(url)>proofFiles.limit?55000:timeoutMs);
    let status=null;
    try{
      const r=await fetch(url,{method:'GET',redirect:'error',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
      status=r.status;
      if(!r.ok||r.redirected||r.type==='opaque'){
        let hint='';
        if([400,422].includes(status)&&!r.redirected){
          const part=await receive(r,1600);
          const line=new TextDecoder().decode(part.bytes).split(/\r?\n/).slice(0,10).find(t=>/(invalid|malformed|not (?:valid|recognised|supported)|bad \w+ (?:parameter|value)|unknown (?:column|parameter)|no such (?:field|column)|unrecognized|expected|acceptable|missing (?:required|parameter)|maximum (?:number|size|length|of)|limit (?:of|exceeded|is)|only (?:one|\d+|a single)|too many|at most|参数|字段|最多|超出上限)/i.test(t)&&!/https?:\/\/|authorization|cookie|access[._-]?token|passw|secret|key[=:]|@|<html|<script|bearer/i.test(t));
          hint=label(line,250);
        }
        return {status,error:'公开入口未返回可读取的数据。',hint};
      }
      const type=r.headers.get('content-type')||'';
      return {status,type,...await receive(r,proofFiles.cap(url))};
    }catch{
      return {status,error:signal?.aborted?'已停止':controller.signal.aborted?'读取超时，可重试或导入文件。':'浏览器未读到内容，可在原站核对或导入样本。'};
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
  }
  async function sha(bytes){
    if(!globalThis.crypto?.subtle)return '';
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  }
  function sliceNotice(url,table){
    if(!url||!['rows','object'].includes(table.kind))return;
    const u=new URL(url),q=u.searchParams;
    let mark=false;
    for(const [k,v]of q){
      if(/^(?:\$?(?:limit|top|skip|offset)|per_page|pageSize|page_size|rows|size|maxRecords|resultRecordCount|resultOffset|startIndex)$/i.test(k)){
        if(/(?:skip|offset|startindex)/i.test(k)?Number(v)>0:Number(v)>0&&table.rows.length>=Number(v))mark=true;
      }
      if(/^page$/i.test(k)&&Number(v)>1)mark=true;
      if(/^\$?(?:group(?:[-_]?by(?:fieldsforstatistics)?)?|aggregate|outstatistics)$/i.test(k)||/^\$?(?:select|apply)$/i.test(k)&&/\b(?:groupby|aggregate|count|avg|sum|min|max|median|countdistinct)\s*\(/i.test(v)){
        table.aggregated=true;table.flags.push('查询含汇总运算，返回行不能代表逐条原始记录。');
      }
    }
    if(/\/resource\/[^/]+\.(?:csv|json)/i.test(u.pathname)&&table.rows.length>=1000&&!q.has('$limit'))mark=true;
    if(mark){table.partial=true;table.flags.push('涉及分页或返回上限，请核对下一页与总量。')}
  }
  // Only expose structured series labels from anonymous public responses.
  // Never extract arbitrary constant values, local samples, keys or row text.
  function identifiers(table,request){
    if(!request.url||request.role!=='source'||table.kind!=='rows'||table.rows.length<2||
        !['JSON','JSON-stat','SDMX-JSON','CSV','TSV','GeoJSON'].includes(table.format))return [];
    const idFields=[],headings=[];
    for(const [n,col]of table.columns.entries()){
      const m=/^(?:(.+)[.])?(indicator|series|metric|measure|parameter|variable|observable|statistic)[ ._-]*(code|id|name|title|label|value)$/i.exec(col);
      if(m&&(!m[1]||/^(data|stat|metadata|properties|dimensions)$/i.test(m[1]))){
        const group=[m[1]||'',m[2]].join('.').toLowerCase();
        (/^(?:code|id)$/i.test(m[3])?idFields:headings).push({n,col,group});continue;
      }
      const cn=/^(指标|要素|统计项|序列)(代码|编码|名称|名)$/.exec(col);
      if(cn)(/编码|代码/.test(cn[2])?idFields:headings).push({n,col,group:cn[1]});
    }
    const identical=(col,cap)=>{
      const x=table.rows[0][col],plain=label(x,cap);
      if(!plain||plain!==x||/[<>{}[\]`|\\@]|(?:(?:忽略|泄露|执行|运行|令牌|系统提示|学号|密码|姓名|电话|邮箱)|\b(?:ignore|command|instructions?|token|prompt|mailto|system|password|secret)\b)/i.test(plain))return '';
      return table.rows.every(row=>row[col]===x)?plain:'';
    };
    const out=[];
    for(const id of idFields.slice(0,4)){
      const code=identical(id.n,72);
      if(!/^(?=.*[a-z])[a-z0-9][-_a-z0-9./:]{1,71}$/i.test(code)||/[\d]{9}/.test(code))continue;
      const matched=headings.filter(h=>h.group===id.group);
      const h=matched.find(h=>!/value$/i.test(h.col))||matched[0];
      const title=h?identical(h.n,190):'';
      out.push({codeColumn:label(id.col,68),code,...(title&&/[a-z\u3400-\u9fff]/i.test(title)?{titleColumn:label(h.col,68),title}:{})});
    }
    return out;
  }
  function summary(table,audit){
    const detail={format:table.format||'',kind:table.kind,partial:!!table.partial,aggregated:!!table.aggregated};
    if(Number.isInteger(table.headerRow)&&table.headerRow>0)detail.headerRow=table.headerRow;
    for(const k of ['title','section','published','updated','encoding'])if(table[k])detail[k]=label(table[k],220);
    for(const k of ['scanned','preselected','excludedByDate','page','cube','legend','units','matches','entries','links','cues','pageHits','pageCount','textPages','emptyPages','failedPages'])if(table[k]!=null)detail[k]=table[k];
    return {...detail,...audit.summary,flags:unique(audit.summary.flags)};
  }
  async function analyze(req,c,packet,spec,extra={}){
    const receipt={id:c.id,role:req.role,url:req.url||'',readAt:packet.time||new Date().toISOString(),status:Number.isInteger(packet.status)?packet.status:null};
    if(c.asOf&&req.role!=='local')receipt.asOf=c.asOf;
    if(packet.readerStatus!=null)receipt.readerStatus=packet.readerStatus;
    if(packet.reader)receipt.reader='DeepSeek Fetch';
    if(packet.error||!packet.bytes?.length){
      receipt.kind='failed';if(packet.hint)receipt.hint=label(packet.hint,250);receipt.error=label(packet.error,180)||'入口没有返回可读正文。';return {receipt};
    }
    const bytes=packet.bytes;
    receipt.contentType=proofFiles.mime(packet.type);receipt.bytes=bytes.length;
    const limit=packet.reader?proofFiles.limit:req.role==='local'?proofFiles.bookLimit:proofFiles.cap(req.url);
    if(bytes.length>limit)throw Error('文件超出本次试读上限。');
    receipt.partial=!!packet.partial;receipt.sha256=await sha(bytes);
    try{
      // A transformed or cached page is never a dataset, even if the Markdown
      // looks like a CSV. Only test public labels in its text; drop the body.
      const table=packet.reader
        ?{...proofFiles.plainText(new TextDecoder().decode(bytes),c,'网页文本'),title:packet.title,
          flags:['直读未完成。由 DeepSeek 返回网页文字，只核对标题及提及词，未核实原始文件或数值。']}
        :await proofFiles.read(bytes,{local:req.role==='local',type:packet.type||'',partial:packet.partial,url:req.url||''},c,spec,extra);
      sliceNotice(req.url,table);
      if(receipt.asOf&&table.published&&proofPlan.calendarDay(table.published)>receipt.asOf){
        receipt.late=true;
        table.flags.push('标注发布日 '+table.published+' 晚于拟用时点 '+receipt.asOf+'。请找当时可取得的版本。');
      }
      if(req.role!=='local'&&table.published){
        const dates=unique(Array.from(c.source.matchAll(/\b[1-9]\d{3}[-./年]\d{1,2}[-./月]\d{1,2}日?(?!\d)/g),m=>proofPlan.calendarDay(m[0])).filter(Boolean));
        if(dates.length===1&&dates[0]!==table.published)table.flags.push('拟用来源名中的日期 '+dates[0]+' 与页面标注的发布日 '+table.published+' 不同，请确认所指日期。');
      }
      if(req.role==='sample'){table.partial=true;table.flags.push('辅助样本未必保留原查询的筛选范围，不参与跨表求交。')}
      const audit=proofAudit.audit(table,c);
      const series=identifiers(table,req);
      return {receipt:{...receipt,...summary(table,audit),...(series.length?{series}:{})},audit,table};
    }catch(e){
      receipt.kind='unread';receipt.error=label(e.message,190)||'资料已取得，暂不能解析。';return {receipt};
    }
  }
  function compare(a,b){
    const score=p=>{
      const r=p.receipt;
      const level=({rows:60,dictionary:45,object:40,index:32,empty:28,page:22,archive:18,unread:7,failed:1})[r.kind]||0;
      return level+(r.role==='source'?3:0)+(r.role==='local'?2:0)+
        (r.complete>0?16:0)+(r.scoped>0?3:0)+Math.min(10,arr(r.fields).filter(f=>f.actual&&f.required).length*2);
    };
    const primary=p=>p.receipt.role==='source'&&p.receipt.kind==='rows'?1:0;
    return primary(b)-primary(a)||score(b)-score(a);
  }
  function joinAll(work,parts){
    return work.plan.joins.map(req=>{
      const choose=n=>parts.filter(t=>t.receipt.id==='S'+n&&t.receipt.kind==='rows'&&t.audit?.eligible&&t.receipt.role==='source').sort(compare)[0];
      const a=choose(req.a),b=choose(req.b);
      const result=proofAudit.join(a,b,req);
      if(a&&b)result.refs=[parts.indexOf(a)+1,parts.indexOf(b)+1];
      return result;
    });
  }
  // Facts only. A missing trial or a syntactically valid response is not
  // a conclusion about access, the population, or the study's feasibility.
  function conflicts(receipts,joins){
    const list=[],notes=[];
    const add=(id,why)=>list.push({id,why});
    for(const j of joins){
      if(!j.reason&&j.common===0&&j.distinct?.every(n=>n>0))
        add('S'+j.a+' × S'+j.b,'两表所选键交集为 0，先核对编码和时间口径。');
      else if(j.uniqueIntersection===0&&j.common>0)
        add('S'+j.a+' × S'+j.b,'有相同键，但排除缺失和重复后没有一对一配对。');
    }
    for(const r of receipts){
      if(r.role==='local')continue;
      if(r.late)add(r.id,'标注发布日 '+r.published+' 晚于拟用时点 '+r.asOf+'。');
      if(r.role!=='source'||r.kind!=='rows')continue;
      const fields=arr(r.fields),gap=fields.filter(f=>f.required&&!f.actual);
      const optional=fields.filter(f=>f.optional&&!f.required&&!f.actual).map(f=>f.column);
      const spelling=fields.filter(f=>f.actual&&f.actual!==f.column).map(f=>f.column+' → '+f.actual);
      if(optional.length)notes.push({id:r.id,level:'note',why:'未见可选列 '+optional.slice(0,4).join('、')+'。不影响必需列计数，使用前请另核。'});
      if(spelling.length)notes.push({id:r.id,level:'note',why:'列名经规范化匹配，取数请用原名　'+spelling.slice(0,4).join('、')+'。'});
      if(r.scoped===null)add(r.id,'筛选条件未核定，不能确认样本量。');
      else if(r.scoped===0)add(r.id,(r.partial?'已读部分':'当前表')+'按指定范围筛选后没有记录。');
      else if(gap.length)add(r.id,'未读到 '+gap.length+' 个必需列，先核对 '+gap.slice(0,4).map(f=>f.column).join('、')+'。');
      else if(r.complete===0){
        const empty=arr(r.fields).filter(f=>f.required&&f.actual&&f.filled===0).map(f=>f.actual);
        const invalid=arr(r.fields).filter(f=>f.required&&f.actual&&f.filled>0&&f.numericRequired&&f.numeric===0).map(f=>f.actual);
        if(empty.length)add(r.id,'有列名但入选行里全部为空，先查 '+empty.slice(0,4).join('、')+'。');
        if(invalid.length)add(r.id,'未读到可用数值，先核对 '+invalid.slice(0,4).join('、')+' 的格式和缺失码。');
        if(!empty.length&&!invalid.length)add(r.id,'没有必需值齐全且原键唯一的记录。');
      }
      if(arr(r.calculations).some(q=>q.usable===0&&r.scoped>0))
        add(r.id,'所列比率中有一项没有满足分母条件的可算行。');
    }
    return list.concat(notes).filter((v,i,a)=>a.findIndex(x=>x.id===v.id&&x.why===v.why)===i);
  }
  function report(work,parts){
    const published=parts.filter(p=>p.receipt.role!=='local');
    const receipts=published.map(p=>p.receipt),joins=joinAll(work,published);
    return {version:proofPlan.version,plan:work.plan,index:work.index,receipts,joins,conflicts:conflicts(receipts,joins)};
  }
  function pageEligible(url){
    const u=new URL(url);
    if(/(?:^|\.)api[.-]|^api\d*\./i.test(u.hostname)||u.pathname.toLowerCase().includes('/api/')||/\.(?:json|geojson|csv|tsv|xlsx?|zip|pdf|xlsm|gz|xml|jsonl|sav|dta|docx?|png|gif|jpe?g)(?:;|$)/i.test(u.pathname))return false;
    return u.searchParams.size<=5&&!/[\u0000-\u001f]/.test(url);
  }
  async function run(work,urls,spec,settings={}){
    const todo=authorize(work,urls,spec),all=[],done=new Map(),pool=unique(todo.map(v=>v.url)),read=settings.read||download;
    let next=0,total=0;
    async function worker(){
      while(next<pool.length&&!settings.signal?.aborted){
        const url=pool[next++];
        let packet;
        try{packet=await read(url,spec,settings.signal,url)}
        catch{packet={error:'本次未读到资料。'}}
        if(packet.error&&packet.status==null&&typeof settings.reader==='function'&&!settings.signal?.aborted&&publicURL(url,spec).url===url&&pageEligible(url)){
          try{
            const back=await settings.reader(url);
            if(back?.bytes?.length)packet={...back,reader:true,status:null};
            else if(back?.readerStatus)packet.readerStatus=back.readerStatus;
          }catch{}
        }
        for(const r of todo.filter(r=>r.url===url)){
          const c=work.plan.checks.find(c=>c.id===r.id);
          done.set(r,await analyze(r,c,packet,spec,settings.extra));
        }
        settings.progress?.(++total,pool.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(pool.length,3)},worker));
    for(const req of todo)if(done.has(req))all.push(done.get(req));
    return {parts:all,report:report(work,all)};
  }
  return {maxRequests,timeoutMs,exactAddress,pageEligible,preview,authorize,download,sha,analyze,sliceNotice,summary,compare,conflicts,report,run};
})();
