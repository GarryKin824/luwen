/* One plan, two entry points. Source evidence stays local. Only the
   reviewed text is eligible to be sent when the user requests a new task. */
const courseBridge=(()=>{
 const action=(id,title,value='',cls='c-link')=>courseView.act(id,title,value,cls);
 const approved=()=>new Set(DB.sources.filter(x=>x.kind==='公开').map(x=>x.id));
 const entry=s=>s.sourceBrief||s.brief||'';
 const resources=(s,omit)=>observedData.listing(entry(s),approved(),omit);
 function paired(body,data){
   if(!data)return body;
   return `<div class="cb-grid"><section class="cb-body" id="cb-plan">${body}</section>
    <section class="cb-data" id="cb-data" aria-labelledby="cb-heading">
      <h2 id="cb-heading">变量与数据来源</h2>${data}</section></div>`;
 }
 function jump(label='方案'){
   return `<div class="cb-jump">${action('jump',label,'cb-plan')}${action('jump','变量与数据来源','cb-data')}</div>`;
 }
 function reference(s){
   if(s.trace?.current&&s.trace.result)return proofView.dataColumn(s);
   // Use the variable rows at the time of handoff, not a later research revision.
   const items=(s.imported||[]).map(v=>{
     const links=v.links.map(a=>`<div class="cb-entry">${a.chosen?'<small>已选</small>':''}${out(a.url,a.name,'openField')}${sourceTool(a.id,[v.name,v.measure,...v.columns].join(' '))}</div>`).join('');
     return `<section class="cb-var"><h3>${esc(v.name)}</h3>${v.measure?courseView.small(v.measure):''}
      ${v.columns.length?courseView.small('字段　'+v.columns.join('、')):''}
      ${links||courseView.small(v.own?'自行采集':'来源待核对')}${v.measureKey&&materialIndex.cityById.has(v.measureKey)?tableLink(materialIndex.cityById.get(v.measureKey)):''}</section>`;
   }).join('');
   const materials=s.plan&&!items?s.plan.materials.map((m,i)=>
     `<section class="cb-var">${action('openMaterial',esc(m.name),i,'c-link cb-name')}${courseView.small(m.source)}
      ${courseView.small(m.fields.map(v=>v.name).join('、'))}</section>`).join(''):'';
   const sample=!items&&!s.trace?questionTable(entry(s))?.sample:null;
   return (sample?courseView.small('已核 '+sampleText(sample)+'。可直接下载 CSV。'):'')+
     (items&&!s.trace?'':resources(s))+items+materials;
 }
 function original(s,body,label){
   const data=reference(s);
   return data?jump(label)+paired(body,data):body;
 }
 function snapshot(){
   const p=S.study.plan;
   const items=planFields().map(row=>({
      name:row.name,measure:row.measure,own:row.own,measureKey:row.evidence?.localMeasure,
      columns:[...new Set([...(row.columns||[]),row.evidence?.code].filter(Boolean))],
      links:shownSources(row).map(src=>{
        const {url,name}=seriesInfo(row,src);
        return {name:name||src.name,url,id:src.id,chosen:row.picked&&row.selected===src};
      })
   }));
   const steps=[p.question,p.unit,p.method,...p.steps.map((t,i)=>(i+1)+'. '+t)];
   const draft=[...steps,
      '变量与数据来源',...items.map(v=>[v.name,v.measure,v.columns.join('、'),v.links.map(l=>(l.chosen?'已选 ':'')+l.name).join('、')||(v.own?'自行采集':'来源待核对')].filter(Boolean).join(' · ')),
      p.limitation,p.fallback].filter(Boolean).join('\n');
   return {items,chart:!S.file&&S.report?.points?.length&&S.report?.rows?.length&&!S.report.empty?S.report:null,steps:p.steps.map(v=>courseIntake.privateText(v)),draft:courseIntake.privateText(draft),question:courseIntake.privateText(p.question),outline:courseIntake.privateText([...steps,p.limitation,p.fallback].filter(Boolean).join('\n'))};
 }

 const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
 function publication(hit){
   const src=sourceMap.get(hit.id);
   return [materialIndex.tableName(hit).split(' · ')[0],
     clean(src?.name).replace(/\(?(?:19|20)\d{2}年?版?\)?$/,''),
     ...(src?.tags||[]).filter(v=>/(?:年鉴|公报|统计局|数据库|yearbook|statistics)$/i.test(v)),
     ...(DB.routing.aliases[hit.id]||[])].map(clean).filter(v=>v.length>=4);
 }
 function compatible(hit,text){
   const q=clean(text),edition=clean(sourceMap.get(hit.id)?.name).match(/(?:19|20)\d{2}/)?.[0];
   const versions=q.matchAll(/((?:19|20)\d{2})(?=年?[版卷]|\)|年?《[^,。；\d]{0,8}年鉴)/g);
   if(edition&&[...versions].some(v=>v[1]!==edition))return false;
   return [...q.matchAll(/(?:表(?:格|号)?|table)[.:·-]?(\d+(?:[-.]\d+)*)/g)].every(v=>v[1]===hit.code);
 }
 // Read only literal columns from a unique annual table. Neither a model
 // suggestion nor a chart's default series is a measurement request.
 function questionTable(q){
   if(!q)return;
   const hits=materialIndex.lookup(q).filter(r=>!r.conflict&&r.code&&r.grain==='year');
   if(hits.length!==1)return;
   const hit=hits[0],{columns,rows,dimension,unit}=hit.t,src=sourceMap.get(hit.id);
   if(!src||!isPublic(src)||!compatible(hit,q)||!sourcing.permitted(hit.id,sourcing.restrictions(q)))return;
   const name=clean(q);
   if(/(?:须|要|请|要求|自行|仅|只用|用)(?:逐年|全程)?(?:手抄|手写|人工摘|手工摘|手动录入)|(?:禁用|不得|不能)(?:使用)?(?:电子版|电子表|下载)/.test(name))return;
   if(/(?:只|仅|必须|限)(?:能|可|允许)?(?:采用|使用|用|取自|依据)/.test(name)&&
     !publication(hit).some(label=>name.includes(label))&&!/(?:只|仅|必须)(?:能|可)?(?:使用|用)公开/.test(name))return;
   const [start,end]=hit.range;
   if(!start||!end||start>end||new Set(name.match(/(?:19|20)\d{2}/g)).size>2)return;
   const fields=columns.filter(v=>clean(v).length>=2&&name.includes(clean(v)));
   if(fields.some(v=>/(?:不含|排除|除去|不要|不选|不看|剔除|去掉)(?:了)?$/.test(name.slice(0,name.indexOf(clean(v))))))return;
   if(!fields.length||!name.includes(clean(hit.title))&&!fields.some(v=>hit.aliases.includes(clean(v))))return;
   const ids=fields.map(v=>columns.indexOf(v)+1);
   const values=rows.filter(([y])=>y>=start&&y<=end).map(row=>[row[0],...ids.map(i=>row[i])]);
   if(values.length!==end-start+1||values.some((row,i)=>row[0]!==start+i||!row.every(Number.isFinite)))return;
   const endpoints=start===end?[values[0]]:[values[0],values.at(-1)];
   const sample={publication:src.name,table:materialIndex.tableName(hit),unit,columns:[dimension,...fields],
     period:materialIndex.dates({...hit,years:[...new Set([start,end])]}),eligible:values.length,endpoints};
   if(start<end&&unit&&!/[%％]|指数/.test(unit+hit.title)&&/增幅|增长率|增量|增加|变化量|净增|增长了/.test(q)){
     sample.changes=fields.map((field,i)=>{
       const base=values[0][i+1],delta=values.at(-1)[i+1]-base;
       return {field,delta:Number(delta.toPrecision(12)),...(base>0?{growth:(100*delta/base).toFixed(1)+'%'}:{})};
     });
   }
   return {hit,start,end,fields,sample};
 }
 function sampleText(sample){
   if(!sample)return '';
   const {publication,table,columns,unit,period,eligible,endpoints,changes}=sample;
   const readings=columns.slice(1).map((v,i)=>{
     const change=changes?.[i];
     return v+' '+endpoints.map(r=>r[i+1]).join(' → ')+(change?'（差值 '+change.delta+' '+unit+(change.growth?'，增幅 '+change.growth:'')+'）':'');
   });
   return [publication,table.split(' · ').slice(1).join(' · '),period,eligible+' 行',unit,readings.join('，')].filter(Boolean).join(' · ');
 }
 const usage='只对上述原列和数据年份使用随页原表，下载 CSV 后核对来源页、单位和可比性，按题意复算。不要为这些列重复安排找表或逐年摘抄。另列缺项，其他数据库及网页仍须独立核实。';
 function prompt(q){
   const sample=questionTable(q)?.sample;
   return sample?'随页原表已逐年核对，所选列期初和期末值如下。\n'+sampleText(sample)+'\n'+usage:'';
 }
 function sameScope(c,hit,focus){
   return focus?.hit.measure===hit.measure&&!c.where.length&&!c.issues.length&&!c.ratios?.length&&
     (!c.start||+c.start===focus.start)&&(!c.end||+c.end===focus.end)&&
     (!c.time||c.time===hit.t.dimension)&&c.keys.every(k=>k===hit.t.dimension)&&
     c.values.every(v=>v===hit.t.dimension||focus.fields.includes(v));
 }
 // A separate source retains its own ID, URL and unresolved requirements.
 // An exact publication can use the question's unambiguous raw columns.
 function attach(s,work){
   const q=entry(s),allowed=approved(),limits=sourcing.restrictions(q);
   const hits=materialIndex.lookup(q).filter(r=>allowed.has(r.id)&&!r.conflict&&compatible(r,q)&&sourcing.permitted(r.id,limits));
   const focus=questionTable(q);
   work.tables=new Map();
   work.focus=focus;
   let covered=false;
   for(const c of work.plan.checks){
     if(c.sheet||c.asOf&&c.asOf<new Date().toISOString().slice(0,10))continue;
     const named=clean(c.source);
     const matches=hits.filter(r=>{
       if(!compatible(r,c.source)||c.frequency&&c.frequency!==r.grain)return false;
       if(c.url&&c.url!==r.url)return false;
       if(c.page&&r.url){try{if(new URL(c.page).hostname!==new URL(r.url).hostname)return false}catch{return false}}
       const exact=c.values.some(field=>r.t.columns.includes(field));
       if(c.url&&c.url===r.url&&r.code&&exact&&hits.filter(x=>x.url===c.url).length===1&&
          (!named||named===new URL(r.url).hostname||publication(r).some(v=>named.replace(/^《/,'').startsWith(v))))return true;
       if(!r.code||!named.includes(clean(r.title)))return false;
       const labels=publication(r);
       if(!labels.some(v=>named.replace(/^《/,'').startsWith(v)))return false;
       if(exact&&/表(?:格|号)?[.:·-]?\d/.test(named))return true;
       return !c.url&&!c.page&&sameScope(c,r,focus)&&labels.some(v=>/年鉴|yearbook/.test(v)&&named.includes(v));
     });
     if(matches.length!==1)continue;
     const hit=matches[0];
     work.tables.set(c.id,hit);
     if(sameScope(c,hit,focus)){
       covered=true;
       c.start??=String(focus.start);c.end??=String(focus.end);
       c.time=hit.t.dimension;c.keys=[c.time];c.frequency=hit.grain;
       c.values=proofPlan.unique([...c.values,...focus.fields]);
       c.numbers=proofPlan.unique([...c.numbers,...focus.fields]);
       c.optional=c.optional.filter(v=>v!==c.time&&!focus.fields.includes(v));
       if(!c.url)c.why='按题面列名核对随页原表，网页与纸本页码待核。';
     }
   }
   if(focus&&!covered&&work.plan.checks.length<8){
     const {hit,start,end,fields,sample}=focus;
     const c=proofPlan.plan({checks:[{source:sample.publication+' · '+sample.table,values:fields,numbers:fields,
       time:hit.t.dimension,keys:[hit.t.dimension],start,end,frequency:hit.grain}]},DB.proofSpec).checks[0];
     c.id='S'+(work.plan.checks.length+1);c.why='随页原表单独核对，其他来源按各自记录判断。';
     work.plan.checks.push(c);work.index.push({id:c.id,matches:[],campus:[]});
     work.tables.set(c.id,hit);
   }
 }
 async function includeTables(work,result,spec){
   for(const c of work.plan.checks){
     const hit=work.tables?.get(c.id);
     if(!hit||result.parts.some(p=>p.receipt.id===c.id&&p.receipt.role==='source'&&p.receipt.kind==='rows'))continue;
     const {dimension,columns,rows}=hit.t;
     const csv=[[dimension,...columns],...rows].map(row=>row.map(csvCell).join(',')).join('\r\n');
     const packet={type:'text/csv',bytes:new TextEncoder().encode(csv)};
     const check={...c};
     // The packaged table has one row per period. Never infer other
     // identifiers, translate field names, or relax requested filters.
     if(hit.grain==='year'&&(!c.time||c.time===dimension)&&dimension){
       check.time=dimension;check.frequency='year';
       if(!c.keys.length)check.keys=[dimension];
     }
     const part=await proofRun.analyze({id:c.id,role:'source',url:hit.url},check,packet,spec);
     if(part.receipt.kind!=='rows')continue;
     part.receipt.bundled=materialIndex.tableName(hit);
     part.receipt.periodLabel=materialIndex.dates(hit);
     part.receipt.unit=hit.t.unit;
     const f=work.focus;
     if(f?.hit.measure===hit.measure&&!c.where.length&&+c.start===f.start&&+c.end===f.end&&
        part.receipt.complete===f.sample.eligible&&part.receipt.complete===part.receipt.scoped&&
        f.fields.every(v=>part.receipt.fields.some(x=>x.actual===v&&x.required&&x.numeric===f.sample.eligible))){
       part.receipt.bundledSample=f.sample;
       part.receipt.flags.push(sampleText(f.sample));
     }
     part.receipt.format='随页原表 · '+part.receipt.format;
     part.receipt.flags.push('随页收录版本，单位为'+hit.t.unit+'。');
     result.parts.push(part);
   }
   if(work.tables?.size)result.report=proofRun.report(work,result.parts);
 }
 function tableLink(hit){
   return `<div class="cb-table">${btn('viewMaterial',icon('grid',15)+' 看原表',hit.measure,'small')}
    ${btn('courseCSV',icon('download',15)+' 下载完整原表',hit.measure,'small')}
    <small>${esc(materialIndex.dates(hit))} · ${hit.t.rows.length} 行</small></div>`;
 }
 function csv(measure){
   if(!materialIndex.cityById.has(measure))return;
   const report=bookReport({kind:'xiamen',cityKey:measure,query:'',range:[null,null]},{});
   if(report?.rows?.length)csvDownload(report.name.replace(/[\\/:*?"<>|]/g,''),report.keys,report.rows);
 }
 function sourceTool(id,topic,frequency=''){
   const src=sourceMap.get(id);
   if(!src)return '';
   if(!['xm-tour','xm-book'].includes(id))return toolButton(src,true);
   const hit=materialIndex.lookup('厦门 '+topic,{frequency}).find(r=>r.id===id&&!r.conflict);
   if(hit)return btn('viewMaterial',esc(hit.title)+' · 下载原表',hit.measure,'small');
   return out(src.url,id==='xm-tour'?'查公报原文':'查年鉴目录','small');
 }
 function tools(c){
   const n=proofPlan.norm(c.source);
   const ids=Object.keys(DB.tools).filter(id=>{
     const src=sourceMap.get(id);
     if(!src||expired(src))return false;
     const names=[src.name,...(DB.routing.aliases[id]||[])].map(proofPlan.norm);
     return names.some(a=>a&&(n===a||a.length>=4&&n.includes(a)));
   });
   const topic=[...(c.covers||[]),...(c.values||[]),...(c.terms||[])].join(' ');
   return ids.length===1?sourceTool(ids[0],topic,c.frequency):'';
 }
 function handoffFacts(result){
   return (result?.receipts||[]).filter(r=>r.role==='source'&&r.kind==='rows').map(r=>{
     const fields=(r.fields||[]).filter(f=>f.required&&!f.actual).map(f=>f.column);
     if(r.bundledSample)return '['+r.id+'] '+sampleText(r.bundledSample)+'。'+usage;
     return [r.id,r.bundled,r.periodLabel,r.unit,proofView.status(r),...(r.names||[]).slice(0,14),
       fields.length?'缺列 '+fields.join('、'):null].filter(Boolean).join(' · ');
   }).join('；').slice(0,1700);
 }
 // A stale draft can still be echoed by the scheduling model. Correct only
 // a repeated transcription task on the very same single-source table.
 function useCheckedTable(plan,s){
   const focus=questionTable(entry(s)),result=s.trace?.result;
   if(!focus||plan.materials.length!==1||result&&(result.plan.checks.length!==1||
      !result.receipts.some(r=>r.bundledSample)))return;
   const {hit,fields,sample}=focus,m=plan.materials[0];
   const name=clean(m.name).replace(/[《》]/g,'');
   if(!publication(hit).some(v=>name===v||name===v+clean(hit.title))||
      !fields.every(v=>m.fields.some(f=>f.column===v))||
      m.fields.some(f=>f.column&&!sample.columns.includes(f.column)))return;
   const copy=/(?:全量|逐[卷年]|手工|人工)?(?:摘录|抄录|抄数|誊录|抄写)/g;
   const tasks=plan.tasks.filter(t=>/^(?:全量|逐[卷年]|手工|人工)?(?:摘录|抄录|抄数|誊录|抄写)(?:数据|原表)?$/.test(t.name)&&
     /年份|[12]\d{3}|逐年/.test(t.work)&&[...t.work.matchAll(/(?:19|20)\d{2}/g)].every(v=>+v[0]>=focus.start&&+v[0]<=focus.end));
   if(!tasks.length)return;
   const next='下载「'+sample.table+'」CSV，按 '+sample.period+' 核对'+fields.join('、')+'列（'+sample.unit+'）和来源页。';
   plan.first=next;
   plan.pass=plan.pass.replace(copy,'用已核列复算');
   for(const task of tasks){
     task.name='核对原表数据';
     task.work=next+(/\d{4}年?卷/.test(task.work)?'按表内数据年份复核各年记录，标出与原页不一致的单元格。':task.work.replace(copy,'核对'));
     task.output=task.output.replace(copy,'核对');
   }
 }
 function switchVersion(s){
   const text=s.trace?.answer||s.draft;
   if(s.organizedText===text&&s.plan)return;
   const restore=s.savedWork?.organizedText===text?s.savedWork:null;
   if(s.plan){
     const {plan,notes,reports,join,chosen,open,organizedText}=s;
     s.savedWork={plan,notes,reports,join,chosen,open,organizedText};
   }else if(!restore)return;
   Object.assign(s,restore||{plan:null,notes:{},reports:{},chosen:new Set(),join:null,open:[0],organizedText:''});
   s.table=null;s.phase=s.plan?'ready':'draft';s.tab=s.plan?'work':'raw';
 }
 return {paired,resources,jump,original,reference,snapshot,handoffFacts,switchVersion,attach,includeTables,tableLink,csv,tools,
   questionTable,prompt,usage,sampleText,useCheckedTable};
})();
