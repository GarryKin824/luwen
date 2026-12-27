/* Disposable table data, never sent to a model. The export contains counts and public provenance only. */
const sourceData=(()=>{
 const cap=8388608;
 const bad=s=>{throw Error(s)};
 const arr=a=>Array.isArray(a)?a:[];
 function wdi(data,s){
   if(!Array.isArray(data)||!data[0]||!Array.isArray(data[1])||!data[1].length)bad('接口未返回可核查记录。请查指标代码和年份。');
   const rows=new Map(),names=new Map(),seen=new Set();
   for(const x of data[1]){
     const c=x.countryiso3code, d=x.date, ind=x.indicator?.id;
     if(!ind||!c||!d||!s.fields.some(f=>f.column===ind)||s.areas.length&&!s.areas.includes(c))bad('响应中的经济体或指标与请求不符。');
     const id=c+':'+d;
     if(seen.has(id+':'+ind))bad('同一经济体、年份与指标重复，不能自动透视。');
     seen.add(id+':'+ind);names.set(ind,String(x.indicator.value||''));
     if(!rows.has(id))rows.set(id,new Map([['countryiso3code',c],['date',String(d)]]));
     rows.get(id).set(ind,x.value==null?'':String(x.value));
   }
   const columns=['countryiso3code','date',...names.keys()];
   const raw=Array.from(rows.values());
   return {columns,rows:raw.map(r=>columns.map(k=>r.get(k)??'')),warnings:[],evidence:{
     labels:Object.fromEntries(names),partial:Number(data[0].pages)!==1||Number(data[0].total)!==data[1].length,
     note:'接口按经济体和年份对齐，指标代码为透视后的列。覆盖范围含汇总经济体时须另筛。'}};
 }
 function flatJson(x){
   const rows=Array.isArray(x)?x:Array.isArray(x.results)?x.results:Array.isArray(x.data)?x.data:
    x.type==='FeatureCollection'&&Array.isArray(x.features)?x.features.map(f=>f.properties):null;
   if(!rows?.length||!rows.every(r=>r&&typeof r==='object'&&!Array.isArray(r)))bad('响应不是记录列表。请导出表格后核对。');
   const names=new Set();
   for(const row of rows)for(const [k,v]of Object.entries(row))if(v===null||typeof v!=='object')names.add(k);
   const columns=[...names];
   if(!columns.length||columns.length>300||columns.length*rows.length>1800000)bad('表格为空或过大，请先缩小范围。');
   return {columns,rows:rows.map(r=>columns.map(k=>!Object.hasOwn(r,k)||r[k]==null||typeof r[k]==='object'?'':String(r[k]))),
    warnings:[],evidence:{partial:true,note:'仅检查响应内的平面字段。忽略嵌套对象和几何图形。',labels:{}}};
 }
 async function parse(bytes,q,s){
   if(!bytes.length||bytes.length>cap)bad('未读到文件或超过 8 MB，请导出小表后核对。');
   if(q.type==='xlsx'||q.type==='csv'||q.type==='tsv'){
     if(q.type!=='xlsx'&&/^\s*</.test(new TextDecoder().decode(bytes.subarray(0,256))))bad('收到网页，未读到数据表。请确认登录或下载入口。');
     const table=await courseSheet.load(new File([bytes],'public.'+q.type));
     table.evidence={labels:{},partial:true,note:q.mode==='socrata'?'只查返回的前 2,000 条，不能代表全表。':'仅核对此次返回的文件，未确认发布方是否另有分页或新版。'};
     return table;
   }
   let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),(_k,v,ctx)=>{
     if(typeof v!=='number')return v;
     if(ctx?.source)return ctx.source;
     if(!Number.isFinite(v)||Number.isInteger(v)&&!Number.isSafeInteger(v))bad('长编号请使用文本格式。');
     return v;
   })}catch{bad('没有收到可读的结构化数据。')}
   if(q.type==='catalog'){
     const domain=s.code.toLowerCase().replace(/\/$/,'');
     const options=arr(data?.results).filter(x=>x?.metadata?.domain===domain&&/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(x.resource?.id)&&x.resource?.type==='dataset').slice(0,3).map(x=>({code:domain+'/'+x.resource.id,title:String(x.resource.name).slice(0,210),
       columns:arr(x.resource.columns_field_name).filter(k=>typeof k==='string').slice(0,200)}));
     if(!options.length)bad('目录中没有可直接试读的数据表。请换用原表或修正检索词。');
     return {options};
   }
   return q.type==='wdi'?wdi(data,s):flatJson(data);
 }
 async function obtain(s,signal){
   const q=sourceCheck.endpoint(s);if(!q)bad('该来源需手动下载核实。');
   const c=new AbortController(),cancel=()=>c.abort(),timer=setTimeout(cancel,25000);
   if(signal?.aborted)c.abort();signal?.addEventListener('abort',cancel,{once:true});
   try{
     let r;
     try{
       r=await fetch(q.url,{method:'GET',signal:c.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
     }catch{bad(c.signal.aborted?'请求已停止或超时。':'网页未能读取。可能是跨域、跳转或网络限制，可下载原表后核对。')}
     if(!r.ok){await r.body?.cancel().catch(()=>{});bad('来源返回 HTTP '+r.status+'，未取得可核查数据。')}
     if(+r.headers.get('Content-Length')>cap){await r.body?.cancel();bad('文件超过 8 MB，请从来源导出小表。')}
     const reader=r.body?.getReader();if(!reader)bad('未获得有效响应内容。');
     let len=0;const chunks=[];
     for(;;){const {value,done}=await reader.read();if(done)break;
       len+=value.length;if(len>cap){await reader.cancel();bad('文件超过 8 MB，请从来源导出小表。')}chunks.push(value)}
     const data=new Uint8Array(len);let offset=0;for(const z of chunks){data.set(z,offset);offset+=z.length}
     const hash=globalThis.crypto?.subtle?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(x=>x.toString(16).padStart(2,'0')).join(''):'';
     const t=await parse(data,q,s);
     t.origin={url:q.url,at:new Date().toISOString(),sha256:hash,bytes:len};
     return t;
   }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }
 function annual(v){
   const h=v.trim().match(/^([12][0-9]{3})(?:年|[-/]([01]?[0-9])(?:[-/]([0-3]?[0-9])(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?)?)?$/);
   if(!h)return '';
   if(h[2]&&(+h[2]<1||+h[2]>12))return '';
   if(h[3]&&(+h[3]<1||+h[3]>new Date(Date.UTC(+h[1],+h[2],0)).getUTCDate()))return '';
   return h[1];
 }
 const missing=x=>/^(?:na|n\/a|nan|null|#n\/a|缺失|…|\.{3}|—|--|\.|)$/i.test(x.trim());
 const number=x=>/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(x.trim())&&Number.isFinite(Number(x));
 function verify(table,s,edits={}){
   if(s.blocked)bad(s.blocked);
   const {columns,rows}=table;
   if(!rows?.length||!columns?.length)bad('没有可检查的数据行。');
   if(columns.length>300||rows.length>100000||rows.length*columns.length>1800000)bad('表格超过本地检查上限。');
   const shape=s.fields.map(f=>({name:f.name||f.column,column:f.column}));
   const fields=courseSheet.preview(columns,shape).fields;
   const mapping=edits.mapping||[],changes=new Map();
   for(const [i,code]of mapping.entries()){
     if(code&&fields[i]?.column)changes.set(fields[i].column,code);
   }
   if(mapping.length&&mapping.length!==shape.length)bad('请逐项选择字段。');
   for(let i=0;i<mapping.length;i++)if(mapping[i]==='')shape[i].column='';
   const link=k=>changes.get(k)||k;
   const keys=edits.keys??s.keys.map(link),time=edits.time??link(s.time);
   const where=s.where.map(c=>({column:link(c.column),values:c.values}));
   const area=link('countryiso3code');
   if(s.areas.length)where.push({column:area,values:s.areas});
   const badScope=where.some(f=>!columns.includes(f.column))||!!(time&&!columns.includes(time))||!!((s.start||s.time)&&!time);
   const invalidKey=keys.length<s.keys.length||keys.some(k=>!columns.includes(k));
   const numeric=s.fields.flatMap((f,i)=>f.type==='number'&&(mapping[i]??fields[i].actual)?[mapping[i]??fields[i].actual]:[]);
   const optional=edits.optional??s.fields.map(f=>!!f.optional);
   if(!Array.isArray(optional)||optional.length!==s.fields.length||optional.some(x=>typeof x!=='boolean'))bad('请逐项核对字段是否必需。');
   const alerts=[];
   if(invalidKey)alerts.push('方案中的主键没有全部找到，不判断唯一行数。');
   if(badScope)alerts.push('时期列或筛选条件未对上。只看表头，不把全表行数算作目标样本。');
   let scoped=badScope?[]:rows.filter(row=>where.every(f=>f.values.includes(row[columns.indexOf(f.column)].trim())));
   const ti=time?columns.indexOf(time):-1, year=ti>=0?'__luwen_year__':'';
   if(year&&columns.includes(year))bad('本表使用了内部保留列名，请改名。');
   const normalized=year?scoped.map(row=>[...row,annual(row[ti])]):scoped;
   const period=year&&s.start?{start:s.start,end:s.end}:{};
   let report;
   if(normalized.length){
     report=courseSheet.inspect({columns:year?[...columns,year]:columns,rows:normalized,warnings:table.warnings||[]},shape,{keys:invalidKey?[]:keys,numeric,year,...period,mapping});
     if(optional.some(Boolean)){
       const all=report.fields;
       const req=all.map((f,i)=>!optional[i]?i:null).filter(i=>i!==null);
       const names=req.map(i=>all[i].actual);
       const data={columns:year?[...columns,year]:columns,rows:normalized,warnings:table.warnings||[]};
       report=courseSheet.inspect(data,req.map(i=>shape[i]),{keys:invalidKey?[]:keys,numeric:numeric.filter(k=>names.includes(k)),year,...period,mapping:mapping.length?req.map(i=>mapping[i]):[]});
       report.fields=all;
       if(req.length===0)alerts.push('没有必需的度量，请核对列的用途。');
     }
     alerts.push(...report.issues,...report.warnings);
   }else{
     const preview=courseSheet.inspect({columns,rows:rows.slice(0,1)},shape,{mapping});
     report={scopedRows:0,complete:null,fields:preview.fields.map(f=>({...f,valid:0,missing:0,numeric:0})),period:null,completeGaps:null,duplicateKeys:null,badKeys:null};
     if(!badScope)alerts.push('指定分类没有匹配的记录。');
   }
   const info=table.evidence||{partial:true,note:'只核对此次导入内容，来源与版本由使用者确认。',labels:{}};
   const counts=new Map(),valid=new Set(),found=new Set(),expected=s.areas;
   const checkRows=normalized.filter(r=>!year||r.at(-1)&&(!s.start||+r.at(-1)>=s.start&&+r.at(-1)<=s.end));
   for(const row of checkRows){
     if(expected.length&&columns.includes(area))found.add(row[columns.indexOf(area)].trim());
     if(report.complete===null)continue;
     const parts=keys.map(k=>row[columns.indexOf(k)].trim());if(parts.some(missing))continue;
     const id=JSON.stringify(parts);
     counts.set(id,(counts.get(id)||0)+1);
     if(report.fields.every((f,i)=>{if(optional[i])return true;const x=row[columns.indexOf(f.actual)];return !missing(x)&&(s.fields[i].type!=='number'||number(x))}))valid.add(id);
   }
   for(const k of valid)if(counts.get(k)!==1)valid.delete(k);
   if(report.complete!==null&&valid.size!==report.complete){alerts.push('键有特殊值，不计算跨表交集。');valid.clear()}
   if(!badScope&&expected.length&&columns.includes(area)&&expected.some(c=>!found.has(c)))alerts.push('要求的经济体没有全部出现。');
   if(info.partial)alerts.push('这次读到的记录不证明覆盖全量。');
   if(!time)alerts.push('没有核定时间列。');
   let panel=null;
   if(s.start&&keys.length>1&&time&&keys.includes(time)&&report.complete!==null&&valid.size===report.complete){
     const groups=new Map(),withoutTime=keys.filter(k=>k!==time),n=s.end-s.start+1;
     for(const row of checkRows){
       const parts=keys.map(k=>row[columns.indexOf(k)].trim());
       if(parts.some(missing))continue;
       const id=JSON.stringify(withoutTime.map(k=>row[columns.indexOf(k)].trim()));
       if(!groups.has(id))groups.set(id,new Map());
       if(!valid.has(JSON.stringify(parts)))continue;
       const year=row.at(-1),years=groups.get(id);
       years.set(year,(years.get(year)||0)+1);
     }
     const sets=[...groups.values()];
     panel={objects:sets.length,objectKeys:withoutTime,years:n,covered:sets.filter(g=>g.size===n).length,
       multiple:sets.filter(g=>[...g.values()].some(x=>x>1)).length,unitYears:sets.reduce((z,g)=>z+g.size,0)};
     if(panel.covered<panel.objects)alerts.push('部分已见对象未逐年取得完整记录。');
     if(panel.multiple)alerts.push('同一对象在一年内有多条记录，按年分析前须确定汇总方式。');
   }else if(s.start&&keys.length>1)alerts.push('年份按全表统计，不能证明各对象逐年都有数据。');
   const when=table.origin||{local:true};
   const result={origin:when,rows:rows.length,scoped:badScope?null:report.scopedRows,keys,time,where,panel,fields:report.fields.map((f,i)=>({...f,optional:optional[i],label:Object.hasOwn(info.labels,f.actual)?String(info.labels[f.actual]):''})),
    complete:report.complete,duplicateKeys:report.duplicateKeys,badKeys:report.badKeys,period:report.period,gaps:report.completeGaps,
    alerts:[...new Set(alerts)],note:info.note,partial:info.partial===true};
   return {result,valid};
 }
 function overlap(a,b){
   if(!a?.valid||!b?.valid)return null;
   const x=a.result,y=b.result;
   if(x.complete===null||y.complete===null||a.valid.size!==x.complete||b.valid.size!==y.complete||x.keys.length!==y.keys.length)return null;
   return {basis:'ordered-key-text',left:x.complete,right:y.complete,shared:[...a.valid].filter(k=>b.valid.has(k)).length};
 }
 return {parse,obtain,verify,overlap,annual};
})();
