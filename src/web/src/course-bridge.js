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
     const links=v.links.map(a=>`<div class="cb-entry">${a.chosen?'<small>已选</small>':''}${out(a.url,a.name,'openField')}${toolButton(sourceMap.get(a.id),true)}</div>`).join('');
     return `<section class="cb-var"><h3>${esc(v.name)}</h3>${v.measure?courseView.small(v.measure):''}
      ${v.columns.length?courseView.small('字段　'+v.columns.join('、')):''}
      ${links||courseView.small(v.own?'自行采集':'来源待核对')}${v.measureKey&&materialIndex.cityById.has(v.measureKey)?tableLink(materialIndex.cityById.get(v.measureKey)):''}</section>`;
   }).join('');
   const materials=s.plan&&!items?s.plan.materials.map((m,i)=>
     `<section class="cb-var">${action('openMaterial',esc(m.name),i,'c-link cb-name')}${courseView.small(m.source)}
      ${courseView.small(m.fields.map(v=>v.name).join('、'))}</section>`).join(''):'';
   return (items&&!s.trace?'':resources(s))+items+materials;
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

 // A title match can offer a table. Only an unambiguous publisher reference
 // can contribute row evidence to a specific source check.
 function attach(s,work){
   const allowed=approved(),hits=materialIndex.lookup(entry(s)).filter(r=>allowed.has(r.id)&&!r.conflict);
   const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
   work.tables=new Map();
   for(const c of work.plan.checks){
     if(c.sheet||c.asOf&&c.asOf<new Date().toISOString().slice(0,10)||!c.values.length)continue;
     const named=clean(c.source);
     const matches=hits.filter(r=>{
       if(c.frequency&&c.frequency!==r.grain)return false;
       if(c.url&&c.url!==r.url)return false;
       if(c.page&&r.url){try{if(new URL(c.page).hostname!==new URL(r.url).hostname)return false}catch{return false}}
       if(c.url&&c.url===r.url&&r.code&&hits.filter(x=>x.url===c.url).length===1)return true;
       if(!r.code||!named.includes(clean(r.title)))return false;
       // Match publication aliases registered on this source only. A location
       // or a subject tag on its own is not publisher evidence.
       const src=sourceMap.get(r.id);
       const edition=clean(src?.name||'').match(/(?:19|20)\d{2}/)?.[0];
       const specified=named.match(/(?:19|20)\d{2}(?=年?版|[)）])/i)?.[0];
       if(edition&&specified&&edition!==specified)return false;
       const labels=[materialIndex.tableName(r).split(' · ')[0],
         clean(src?.name||'').replace(/[(（]?(?:19|20)\d{2}年?版?[)）]?$/,''),
         ...(src?.tags||[]).filter(v=>/(?:年鉴|公报|统计局|数据库|yearbook|statistics)$/i.test(v)),
         ...(DB.routing.aliases[r.id]||[])].map(clean);
       const same=labels.some(v=>v.length>=4&&named.includes(v));
       const marker=named.match(/表(?:格|号)?[.:：·-]?(\d+(?:[-.]\d+)*)/);
       return same&&marker?.[1]===r.code&&c.values.some(field=>r.t.columns.includes(field));
     });
     if(matches.length===1)work.tables.set(c.id,matches[0]);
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
     if(hit.grain==='year'&&!c.time&&dimension){
       check.time=dimension;check.frequency='year';
       if(!c.keys.length)check.keys=[dimension];
     }
     const part=await proofRun.analyze({id:c.id,role:'source',url:hit.url},check,packet,spec);
     if(part.receipt.kind!=='rows')continue;
     part.receipt.bundled=materialIndex.tableName(hit);
     part.receipt.periodLabel=materialIndex.dates(hit);
     part.receipt.unit=hit.t.unit;
     part.receipt.format='随页原表 · '+part.receipt.format;
     part.receipt.flags.push('随页收录版本，单位为'+hit.t.unit+'。');
     result.parts.push(part);
   }
   if(work.tables?.size)result.report=proofRun.report(work,result.parts);
 }
 function tableLink(hit){
   return `<div class="cb-table">${btn('viewMaterial',icon('grid',15)+' 看原表',hit.measure,'small')}
    ${btn('courseCSV',icon('download',15)+' 下载 CSV',hit.measure,'small')}
    <small>${esc(materialIndex.dates(hit))} · ${hit.t.rows.length} 行</small></div>`;
 }
 function csv(measure){
   if(!materialIndex.cityById.has(measure))return;
   const report=bookReport({kind:'xiamen',cityKey:measure,query:'',range:[null,null]},{});
   if(report?.rows?.length)csvDownload(report.name.replace(/[\\/:*?"<>|]/g,''),report.keys,report.rows);
 }
 function tools(c){
   const n=proofPlan.norm(c.source);
   const ids=Object.keys(DB.tools).filter(id=>{
     const src=sourceMap.get(id);
     if(!src||expired(src))return false;
     const names=[src.name,...(DB.routing.aliases[id]||[])].map(proofPlan.norm);
     return names.some(a=>a&&(n===a||a.length>=4&&n.includes(a)));
   });
   return ids.length===1?toolButton(sourceMap.get(ids[0]),true):'';
 }
 function handoffFacts(result){
   return (result?.receipts||[]).filter(r=>r.role==='source'&&r.kind==='rows').map(r=>{
     const fields=(r.fields||[]).filter(f=>f.required&&!f.actual).map(f=>f.column);
     return [r.id,r.bundled,r.periodLabel,r.unit,proofView.status(r),...(r.names||[]).slice(0,14),
       fields.length?'缺列 '+fields.join('、'):null].filter(Boolean).join(' · ');
   }).join('；').slice(0,1700);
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
 return {paired,resources,jump,original,reference,snapshot,handoffFacts,switchVersion,attach,includeTables,tableLink,csv,tools};
})();
