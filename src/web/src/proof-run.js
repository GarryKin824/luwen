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
    if(typeof proofDiscover!=='undefined')for(const c of clean.checks)proofDiscover.publication(c,spec,catalog,clean.needs);
    const index=typeof proofDiscover==='undefined'?[]:proofDiscover.pack(clean,catalog);
    function add(c,s,role,description){
      const u=publicURL(s,spec);
      const url=u.url||u.manual;
      if(!url||seen.has(c.id+' '+url))return;
      // A publisher's landing page is a manual lead, not a tabular endpoint.
      const target=new URL(url);
      if(target.pathname==='/'&&!target.search)return;
      // Deduplicate transport in run(), not evidence. One publication can
      // serve distinct checks with different anchors or column requirements.
      seen.add(c.id+' '+url);
      requests.push({id:c.id,role,url,host:u.host,source:c.source,note:description,...(u.manual?{manual:true}:{})});
    }
    for(const c of clean.checks)add(c,c.url,c.catalogURL?'schema':'source',c.catalogURL?'同轮问卷码本，核对题项含义':'模型建议的原始入口');
    for(const c of clean.checks){
      const planned=typeof proofDiscover==='undefined'?[]:proofDiscover.routes(c,spec,index);
      for(const r of planned.slice(0,2))add(c,r.url,r.role,r.note);
    }
    for(const c of clean.checks)add(c,c.page,'page','发布说明或备用入口');
    const selected=unique(requests.filter(x=>!x.manual).map(x=>x.url)).slice(0,maxRequests);
    return {plan:clean,index,requests,selected,limit:maxRequests};
  }
  function routeKey(url){
    const u=new URL(url);u.hash='';u.searchParams.sort();
    return u.href.replace(/\/$/,'');
  }
  function unchanged(next,before,report){
    const old=new Set(before.requests.map(r=>routeKey(r.url)));
    if(next.requests.some(r=>!old.has(routeKey(r.url))))return false;
    // If an original file was parsed, different columns or filters warrant
    // another check on that file. A changed description is not a new source.
    const attrs=c=>JSON.stringify([c.sheet,c.values,c.numbers,c.keys,c.time,c.frequency,c.start,c.end,c.where,c.ratios,c.optional,c.asOf,c.anchors]);
    for(const [id,hit]of next.tables||[]){
      const prev=before.tables?.get(id),binding=t=>JSON.stringify([t.id,t.measure,t.code,t.url,t.t?.unit,t.t?.columns,t.t?.rows]);
      const check=work=>work.plan.checks.find(c=>c.id===id);
      if(!prev||binding(hit)!==binding(prev)||attrs(check(next))!==attrs(check(before))||
        !(report?.receipts||[]).some(r=>r.id===id&&r.bundled&&r.kind==='rows'))return false;
    }
    const usable=(report?.receipts||[]).filter(r=>r.url&&['rows','columns','sheet','workbook','object','dictionary','page','index'].includes(r.kind));
    if(!usable.length)return true;
    return next.requests.every(r=>{
      if(!usable.some(x=>routeKey(x.url)===routeKey(r.url)))return true;
      const current=next.plan.checks.find(c=>c.id===r.id);
      return before.requests.some(b=>b.role===r.role&&routeKey(b.url)===routeKey(r.url)&&attrs(before.plan.checks.find(c=>c.id===b.id))===attrs(current));
    });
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
  // If the proposed schema does not bind, expose the observed shape of
  // other columns. Counts describe the response, not the target sample.
  // No values, labels inferred from values, joins or semantic substitutions.
  function alternatives(table,receipt){
    if(table.kind!=='rows'||!table.rows.length)return;
    const fields=arr(receipt.fields),unknown=fields.filter(f=>!f.actual&&!f.optional);
    if(!unknown.length&&fields.some(f=>f.key&&f.actual)&&fields.some(f=>f.required&&f.actual)&&receipt.scoped!==0)return;
    const used=new Set(fields.filter(f=>f.actual).map(f=>f.actual)),hinted=new Set(unknown.flatMap(f=>arr(f.hints)));
    const options=table.columns.map((v,i)=>({v,i})).filter(({v})=>!used.has(v))
      .sort((x,y)=>Number(hinted.has(y.v))-Number(hinted.has(x.v))||x.i-y.i);
    if(!options.length)return;
    const n=Math.min(10000,table.rows.length),summary=[];
    for(const {v,i} of options.slice(0,24)){
      let filled=0,numeric=0,distinct=new Set();
      for(let k=0;k<n;k++){
        const cell=table.rows[k][i];
        if(!proofAudit.present(cell))continue;
        filled++;
        if(proofAudit.number(cell))numeric++;
        if(distinct&&String(cell).length<=200)distinct.add(String(cell));
        else distinct=null;
      }
      summary.push([v,filled,numeric,distinct?.size??null]);
    }
    return {firstRows:n,columns:summary};
  }
  function summary(table,audit){
    const detail={format:table.format||'',kind:table.kind,partial:!!table.partial,aggregated:!!table.aggregated};
    if(Number.isInteger(table.headerRow)&&table.headerRow>0)detail.headerRow=table.headerRow;
    for(const k of ['title','section','published','updated','encoding'])if(table[k])detail[k]=label(table[k],220);
    for(const k of ['sourcePaths','sheetOptions','scanned','preselected','excludedByDate','page','cube','legend','units','matches','entries','links','distributions','cues','lineHits','pageHits','pageCount','textPages','emptyPages','failedPages'])if(table[k]!=null)detail[k]=table[k];
    return {...detail,...audit.summary,flags:unique(audit.summary.flags)};
  }
  async function analyze(req,c,packet,spec,extra={}){
    const receipt={id:c.id,role:req.role,url:req.url||'',readAt:packet.time||new Date().toISOString(),status:Number.isInteger(packet.status)?packet.status:null};
    if(c.asOf&&req.role!=='local')receipt.asOf=c.asOf;
    if(packet.readerStatus!=null)receipt.readerStatus=packet.readerStatus;
    if(packet.reader)receipt.reader='DeepSeek Fetch';
    const unsuccessful=x=>Number.isInteger(x)&&(x<200||x>=300||[202,204,205].includes(x));
    if(packet.error||!packet.bytes?.length||unsuccessful(packet.status)||unsuccessful(packet.readerStatus)){
      receipt.kind='failed';if(packet.hint)receipt.hint=label(packet.hint,250);
      const status=receipt.status;
      receipt.error=[404,410].includes(status)?'HTTP '+status+'，原地址未找到资料，请回到发布机构目录检索。':
        [401,403].includes(status)?'HTTP '+status+'，入口限制访问，请核对公开查阅条件。':
        label(packet.error,180)||'入口没有返回可读正文。';
      return {receipt};
    }
    const bytes=packet.bytes;
    receipt.contentType=proofFiles.mime(packet.type);receipt.bytes=bytes.length;
    const limit=packet.reader?proofFiles.limit:req.role==='local'?proofFiles.bookLimit:proofFiles.cap(req.url);
    if(bytes.length>limit)throw Error('文件超出本次试读上限。');
    receipt.partial=!!packet.partial||packet.status===206||packet.readerStatus===206;receipt.sha256=await sha(bytes);
    try{
      // A transformed or cached page is never a dataset, even if the Markdown
      // looks like a CSV. Only test public labels in its text; drop the body.
      const table=packet.reader
        ?{...proofFiles.plainText(new TextDecoder().decode(bytes),c,'网页文本'),title:packet.title,
          flags:['直读未完成。由 DeepSeek 返回网页文字，只核对标题及提及词，未核实原始文件或数值。']}
        :await proofFiles.read(bytes,{local:req.role==='local',pickSheet:req.role==='local'&&!!req.pickSheet,type:packet.type||'',partial:receipt.partial,url:req.url||''},c,spec,extra);
      if(table.accessRestricted||(packet.reader&&typeof proofHTML!=='undefined'&&proofHTML.restricted?.(
        (packet.title||'')+' '+new TextDecoder().decode(bytes.subarray(0,900))))){
        return {receipt:{...receipt,kind:'unread',accessRestricted:true,
          error:'入口返回访问提示或错误页。请打开原始资料检查访问条件。'}};
      }
      if(c.sheet&&req.role==='source'&&table.kind==='rows'&&table.sheet!==c.sheet)
        throw Error('返回的数据与指定的工作表不符。请核对原文件或工作表名。');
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
      const other=req.role==='source'&&req.url?alternatives(table,audit.summary):null;
      return {receipt:{...receipt,...summary(table,audit),...(series.length?{series}:{}),...(other?{otherColumns:other}:{})},audit,table};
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
      const windows=r.time?.periods,units=r.periodPanel;
      const holes=arr(r.filters).filter(f=>f.missing?.length);
      if(holes.length)add(r.id,'目标范围缺项，'+holes.slice(0,2).map(f=>f.column+' 未见 '+f.missing.slice(0,3).join('、')).join('，')+'。');
      if(r.time?.offGrain)add(r.id,'有 '+r.time.offGrain+' 行时间粒度不符，不能用键唯一行数推断逐期样本。');
      if(windows&&Number.isInteger(windows.complete)&&windows.complete<windows.expected)
        add(r.id,'所需 '+windows.expected+' 期中只在 '+windows.complete+' 期见到合格记录。');
      else if(units&&units.full<units.units)
        add(r.id,'合并看有各期记录，但逐期完整的对象为 '+units.full+' / '+units.units+'。');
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
    if(/(?:^|\.)api[.-]|^api\d*\./i.test(u.hostname)||u.pathname.toLowerCase().includes('/api/')||/\.(?:json|geojson|csv|tsv|xlsx?|ods|zip|pdf|xlsm|gz|xml|jsonl|sav|dta|docx?|png|gif|jpe?g)(?:;|$)/i.test(u.pathname))return false;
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
  // Standalone file checks deliberately have no proposal, provider or URL.
  // Browser callers may reuse a table in the same in-memory task.
  function localTable(table){
    if(!table?.columns?.length||table.columns.length>512)throw Error('未读到可核对的表头，请只保留要核对的列。');
    const seen=new Map(),trimmed=[];
    const columns=table.columns.map((name,i)=>{
      const at='第 '+(table.headerRow||1)+' 行表头的第 '+(i+1)+' 列';
      const s=proofPlan.field(name);
      if(!s||proofPlan.label(s,200)!==s)throw Error(at+'为空、过长或含敏感信息，请改用简短列名。');
      const id=proofPlan.norm(s);
      if(seen.has(id))throw Error(at+'与第 '+seen.get(id)+' 列重名，请区分列名。');
      seen.set(id,i+1);
      if(name!==s)trimmed.push(i+1);
      return s;
    });
    return {table:{...table,columns,...(trimmed.length?{trimmed}:{})}};
  }
  async function openLocal(bytes,spec,sheet='',extra={}){
    if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>proofFiles.bookLimit)
      throw Error('请选择非空表格，XLSX 不超过 24 MB，其他文件不超过 8 MB。');
    const check=plan({checks:[{sheet,source:'本机表格'}]},spec).checks[0];
    if(typeof sheet!=='string'||(sheet&&sheet!==check.sheet))throw Error('请核对工作表原名。');
    const part=await analyze({role:'local',url:'',pickSheet:!sheet},check,{bytes},spec,extra);
    const r=part.receipt;
    if(r.kind==='index'&&r.sheetOptions?.length)return {sheets:r.sheetOptions};
    if(r.kind!=='rows'||!part.table?.rows?.length)throw Error(r.error||'没有读到数据行。请确认第一行是表头，下面只放一张明细表。');
    if(sheet&&part.table.sheet!==sheet)throw Error('文件里没有选定的工作表。');
    return localTable(part.table);
  }
  function previewYears(t){
    const columns=t.columns.map((s,i)=>/^(?:year|年度|年份|年)$/i.test(s)?i:-1).filter(i=>i>=0);
    if(columns.length!==1)return null;
    const seen=new Set();
    for(const row of t.rows){
      const year=String(row[columns[0]]).trim();
      if(/^[1-9]\d{3}$/.test(year))seen.add(+year);
    }
    return seen.size?{first:Math.min(...seen),last:Math.max(...seen),count:seen.size}:null;
  }
  // Column positions are one-based. Missing/duplicate keys are excluded
  // as groups, even when one of the duplicates also has an invalid value.
  // Completeness of existing rows differs from coverage of a repeated
  // measurement schedule. Compute a comparison grid only on observed levels,
  // never imply which combinations the assignment actually requires.
  function observedGrid(table,keys,numbers,show){
    const {rows,columns}=table;
    if(!rows.length||table.sampled||table.aggregated)return {};
    const indices=keys.map(k=>columns.indexOf(k)),special=[],names=[];
    const examples=[];
    const describe=(type,parts)=>{
      if(show&&parts.length&&examples.length<20)
        examples.push([type,...parts.map(v=>String(v??'').trim().slice(0,96))]);
    };
    for(const field of numbers){
      const index=columns.indexOf(field);
      let zero=0,negative=0,nonempty=0;
      for(const row of rows){
        const raw=row[index];
        if(!proofAudit.number(raw))continue;
        const value=Number(String(raw).normalize('NFKC').replace(/^−/,'-').replace(/[\s,$£¥€%‰]/g,''));
        if(!Number.isFinite(value))continue;
        nonempty++;
        if(value===0)zero++;
        else if(value<0){
          negative++;
          if(negative<=3)describe(field+' · 负值',indices.map(k=>row[k]));
        }
      }
      if(negative||nonempty>1&&zero===nonempty){
        special.push({position:index+1,negative,zero,count:nonempty});
      }
    }
    const result=special.length?{signs:special}:{};
    const finish=()=>{if(show&&examples.length)show({keys,examples});return result};
    if(indices.length<2||rows.length>250000)return finish();
    let size=1;
    for(const i of indices){
      const axis=new Map();
      for(const row of rows){
        if(!proofAudit.present(row[i]))return finish();
        const val=String(row[i]).trim();
        if(!axis.has(val))axis.set(val,axis.size);
        if(size*axis.size>Math.min(400000,rows.length*3))return finish();
      }
      size*=axis.size;names.push(axis);
    }
    if(names.filter(v=>v.size>1).length<2)return finish();
    const marks=new Uint8Array(size);
    let distinct=0;
    for(const row of rows){
      let pos=0;
      for(const [j,i]of indices.entries())pos=pos*names[j].size+names[j].get(String(row[i]).trim());
      if(!marks[pos]){marks[pos]=1;distinct++}
    }
    result.observedGrid={levels:names.map(x=>x.size),expected:size,observed:distinct,unseen:size-distinct};
    if(show&&size!==distinct){
      const labels=names.map(axis=>Array.from(axis.keys()));
      for(let ix=0;ix<marks.length&&examples.length<20;ix++)if(!marks[ix]){
        const parts=[];let value=ix;
        for(let i=labels.length-1;i>=0;i--){
          parts.unshift(labels[i][value%labels[i].length]);value=Math.floor(value/labels[i].length);
        }
        describe('未出现',parts);
      }
    }
    return finish();
  }
  function localSummary(file,choice={},spec,show=null){
    if(file.sheets)return {sheets:file.sheets};
    if(!proofPlan.obj(choice)||Object.keys(choice).some(k=>!['keys','numeric','required','groups','includeNotes','targets','year','start','end'].includes(k)))
      throw Error('请检查列号和核对范围。');
    let t=courseSheet.selectedRows(file.table,choice.groups,choice.includeNotes);
    const seen=new Set();
    function cols(k,max){
      const positions=choice[k]===undefined?[]:choice[k];
      if(!Array.isArray(positions)||positions.length>max)throw Error('最多选择 8 个标识列和 24 个指标。');
      return positions.map(i=>{
        if(!Number.isSafeInteger(i)||i<1||i>t.columns.length||seen.has(i))throw Error('列序号无效或重复，第一列的序号是 1。');
        seen.add(i);return t.columns[i-1];
      });
    }
    const keys=cols('keys',8),numbers=cols('numeric',24),values=[...numbers,...cols('required',24)];
    if(choice.groups?.some(i=>numbers.includes(t.columns[i-1])))throw Error('纵向合并仅可用于分组标识。请取消数值列的合并选项。');
    if(values.length>24)throw Error('最多核对 24 个指标。');
    const proposal={source:'本机表格',values,numbers,keys};
    const c=plan({checks:[proposal]},spec).checks[0];
    if(c.issues.length||c.keys.length!==keys.length||c.values.length!==values.length||
       c.numbers.length!==numbers.length)throw Error('请选择不重复且有具体列名的字段。');
    const {year,start,end}=choice,read=t.rows.length;
    if([year,start,end].some(v=>v!==undefined)&&
        (!Number.isInteger(year)||year<1||year>t.columns.length||!Number.isInteger(start)||!Number.isInteger(end)||start<1000||end>9999||start>end))
      throw Error('请选择年份列，并同时填写四位起止年份。');
    const scope=courseSheet.targetScope(t.columns,choice.targets,t.columns[year-1],start,end);
    const observed=new Set();
    if(scope||year){
      const rows=t.rows.filter(row=>{
        if(year){
          const y=String(row[year-1]).trim();
          if(!/^[1-9]\d{3}$/.test(y)||+y<start||+y>end)return false;
        }
        if(scope&&!scope.accept(row))return false;
        if(year)observed.add(+row[year-1]);
        return true;
      });
      t={...t,rows,scanned:read,preselected:read,excludedByDate:read-rows.length};
    }
    const sample={...t};
    const audit=proofAudit.audit(sample,c),stats=audit.summary;
    if(scope&&audit.complete)for(const i of audit.complete)scope.pass(t.rows[i]);
    const ranges=new Map();
    for(const [j,a,b] of file.table.merges||[]){
      if(!ranges.has(j))ranges.set(j,{runs:0,rows:0,examples:[]});
      const item=ranges.get(j);item.rows+=b-a;item.runs++;
      if(item.examples.length<3)item.examples.push([a,b]);
    }
    const rows=t.rows.length,columns=t.columns.map((name,i)=>{
      let present=0,numeric=0;
      for(const row of t.rows){
        if(!proofAudit.present(row[i]))continue;
        present++;
        if(proofAudit.number(row[i]))numeric++;
      }
      const range=ranges.get(i);
      return {position:i+1,name,missing:rows-present,numeric,...(range?{merged:{...range,confirmed:!!choice.groups?.includes(i+1)}}:{}),
        role:keys.includes(name)?'keys':numbers.includes(name)?'numeric':values.includes(name)?'required':''};
    });
    if((keys.length&&!stats.keys)||(values.length&&stats.filledRows==null))
      throw Error('无法唯一定位选中的列。请先检查原表中是否有近似列名。');
    // Don't return source bytes, file paths, observation values or examples.
    const lines=file.table.rowNumbers;
    const profile=(!scope&&!year&&!stats.summaryRows)?observedGrid(t,keys,numbers,show):{};
    return {format:t.format,section:t.sheet||'',headerRow:t.headerRow||1,rows,partial:!!t.partial,...profile,
      ...(t.sampled?{sampled:true,previewYears:previewYears(file.table)}:{}),...(t.trimmed?{trimmed:t.trimmed}:{}),
      ...(lines?.length?{firstRow:lines[0],lastRow:lines.at(-1)}:{}),
      ...(file.table.notes?.length?{noteRows:file.table.notes.length,includeNotes:!!choice.includeNotes}:{}),
      ...(scope?{coverage:scope.summary(stats.complete!=null)}:{}),
      ...(year||scope?{beforeFilter:read}:{}),
      ...(year?{start,end,missingYears:Array.from({length:end-start+1},(_,i)=>start+i).filter(y=>!observed.has(y))}:{}),
      aggregate:!!sample.aggregated,summaryRows:stats.summaryRows||0,columns,
      keys:stats.keys||null,filled:stats.filledRows??null,complete:stats.complete??null};
  }
  return {unchanged,openLocal,localTable,localSummary,previewYears,maxRequests,timeoutMs,exactAddress,pageEligible,preview,authorize,download,sha,analyze,sliceNotice,summary,compare,conflicts,report,run};
})();
