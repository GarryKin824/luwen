/* Shared view of materialized tables, schema-only catalog rows and request constraints.
   Presence in a catalog never proves that observations exist. No user text is cached. */
const materialIndex=(()=>{
 const compact=s=>norm(s).replace(/[\s·•《》()（）,，;；\-_]/g,'');
 const clean=s=>compact(s).replace(/降水/g,'降雨').replace(/温度/g,'气温').replace(/总人口/g,'人口').replace(/(?:月均|月平均|平均)(气温|温度)/g,'$1');
 const matches=(s,pat)=>pat&&new RegExp(pat,'i').test(s);
 const grainName={year:'年度',quarter:'季度',month:'月度',week:'周度',day:'日度',hour:'小时'};
 function grain(q){
   const s=compact(q);
   if(/每小时|逐小时|时度|小时级|按小时|小时数据|hourly/.test(s))return 'hour';
   if(/逐日|每日|每天|日度|日频|按日|日级|日数据|daily/.test(s))return 'day';
   if(/每周|逐周|周频|周度|按周|weekly/.test(s))return 'week';
   if(/淡旺季|季节分布|旺季|季节性|分季节/.test(s)&&!/月|逐日|每日/.test(s))return 'month';
   if(/按季(度)?|每个?季度|逐季|季频|分季度|季度数据|quarterly/.test(s))return 'quarter';
   if(/每个?月|按年月|年月[份键列]|年月至|年月度|月[级游客]|月气温|逐月|月频|月度|按月|分月|哪个月|各月|单月|月份|月均|月数据|月值|月表|月报|月[降雨气温销]|monthly/.test(s))return 'month';
   if(/按年|逐年|每年|各年|年度|年频|年均|年数据|annual|yearly/.test(s))return 'year';
   return '';
 }
 const cities=Object.entries(DB.local.city).map(([measure,t])=>{
   const monthly=t.dimension==='月份',edition=Number(DB.date.slice(0,4));
   const year=Number((t.note||'').match(/(?:19|20)\d{2}/)?.[0]||edition-1);
   const years=monthly?[year]:t.rows.map(r=>r[0]);
   const rule=DB.terms.city.find(row=>row[0]===measure);
   return {id:t.tid?'xm-book':'xm-tour',measure,t,rule,monthly,years,grain:monthly?'month':'year',
     title:t.name,code:t.tid||'',aliases:[t.name,...t.columns,...(monthly?[t.name.replace(/^(?:岛内|全市)?月均?/, '')]:[])].map(clean).filter(v=>v.length>=2&&!/^(全市|市区|其它|其他|城区|思明|湖里|集美|同安|海沧|翔安|岛内|岛外|全省|合计|总计|指标|时间|年份|月份|地区|其他地区)$/.test(v)),
     url:t.tid?DB.local.base+t.tid+'.html':sourceMap.get('xm-tour')?.url};
 });
 const cityById=new Map(cities.map(r=>[r.measure,r]));
 function localArea(s){return matches(s,DB.terms.xm)&&!matches(s,DB.terms.other)}
 function unsupported(r,q,requested,range){
   if(!r)return '';
   const {years,t}=r,first=years[0],last=years.at(-1);
   if(requested&&requested!==r.grain){
     return '原表为'+grainName[r.grain]+'，不能直接用于'+grainName[requested]+'分析。';
   }
   if(/岛内/.test(r.title)&&!/岛内外/.test(r.title)&&/岛外|全市(?:范围|口径|合计|平均)?|全域/.test(q))return '范围仅为岛内，不能代替全市或岛外。';
   if(matches(q,DB.terms.unit)&&!t.columns.some(n=>matches(n,DB.terms.unit))&&!/分区/.test(r.title))return '原表没有所需分区。';
   if(/不变价|实际价格|可比价/.test(q)&&/当年价/.test(t.note||''))return '原表为当年价，不能替代不变价。';
   if(range?.[0]>last||range?.[1]&&range[1]<first)return '所需年份不在这张表内。';
   if(range?.[0]&&range[0]<first||range?.[1]>last)return '仅覆盖所需时段的一部分。';
   return '';
 }
 function lookup(q,{part='',range=null,frequency='',directory=false}={}){
   const subject=norm(q).slice(0,12000),focus=norm(part||subject).slice(0,3000);
   const scoped=localArea(subject)&&!matches(focus,DB.terms.other);
   const hasCity=matches(subject,DB.terms.xm),other=matches(subject,DB.terms.other);
   const library=matches(focus,DB.routing?.constraints?.library);
   if(!scoped&&!(directory||library)||!scoped&&other&&!hasCity)return [];
   const s=clean(focus),wanted=frequency||grain(focus)||grain(subject),time=range||period(subject);
   const hits=[];
   for(const r of cities){
     const namedTable=r.code&&new RegExp('(?:表|table\\s*)'+r.code+'(?![.\\d-])','i').test(focus);
     const exact=r.aliases.filter(alias=>s.includes(alias));
     const isName=s.includes(clean(r.title));
     const denied=r.rule&&matches(focus,r.rule[2]);
     const match=r.rule&&matches(focus,r.rule[1]);
     if(!scoped&&!(r.measure==='books'&&library)&&!(directory&&!other&&clean(r.title)===s&&s.length>=5))continue;
     if(denied&&(!wanted||wanted===r.grain)&&!namedTable)continue;
     if(!namedTable&&!exact.length&&!match&&!(library&&r.measure==='books'))continue;
     if(['xmu','college'].includes(r.measure)&&!matches(focus,DB.terms.studentCount)&&!namedTable)continue;
     let conflict=unsupported(r,part?focus+' '+subject:subject,wanted,time);
     if(!conflict&&(!scoped||r.measure==='books'&&/纸质|电子书|实物|纸本|纸张|电子图书/.test(focus))){
      const others=other?[...new Set(subject.match(new RegExp(DB.terms.other,'g'))||[])].join('、'):'';
      conflict='仅覆盖厦门市'+(others?'，未覆盖'+others:'')+'。'+(r.measure==='books'?'需另核纸质与电子图书口径。':'');
     }
     if(!part&&!namedTable&&/岛外/.test(s)&&r.title.includes('岛内')&&!s.includes('岛内')&&!r.title.includes('岛内外'))continue;
     const years=r.years.filter(y=>(!time[0]||y>=time[0])&&(!time[1]||y<=time[1]));
     const score=(namedTable?200:0)+(isName?40:0)+Math.max(0,...exact.map(m=>m.length*5))+(match?9:0)+(wanted===r.grain?5:0);
     hits.push({...r,range:time,selectedYears:years,conflict,score});
   }
   return hits.sort((a,b)=>Number(!!a.conflict)-Number(!!b.conflict)||b.score-a.score);
 }
 const dates=r=>r.years.length===1?r.years[0]+' 年':r.years[0]+'–'+r.years.at(-1)+' 年';
 const tableName=r=>(r.code?'厦门年鉴 · 表 '+r.code:'厦门统计公报')+' · '+r.title;
 function describe(r){
   const years=r.selectedYears||r.years;
   const n=r.monthly?r.t.rows.length:years.length;
   return [tableName(r),dates(r),grainName[r.grain],r.t.unit,!r.conflict&&n?n+' 行':'',r.conflict||''].filter(Boolean).join(' · ');
 }
 // A broad match can suggest a source but can never authorize a numeric answer.
 function matchInfo(q,a){
   const rows=lookup(q),local=rows.find(r=>r.measure===a?.cityKey)||rows[0];
   return {rows,local};
 }
 function conflict(req,a){
   const wanted=grain(a.query);
   if(req.dataset==='xiamen'){
     for(const k of [req.measure,req.compare].filter(Boolean)){
       const r=cityById.get(k);if(!r)continue;
       const why=unsupported(r,a.query,wanted,a.range);
       if(why&&!why.startsWith('仅覆盖'))return describe({...r,conflict:why});
     }
   }
   if(['sea','world','planet','museum','weather'].includes(req.dataset)&&wanted&&wanted!=='year')
     return '这份试算按年汇总，不能当作'+grainName[wanted]+'原始值。';
   return '';
 }
 function facts(q){
   return lookup(q).slice(0,5).map(r=>({table:tableName(r),columns:r.t.columns,unit:r.t.unit,
      period:dates(r),frequency:grainName[r.grain],scope:r.t.note,rows:r.t.rows.length,
      restriction:r.conflict||'仅能说明该表所列的范围；不得外推到其他地区、期间或更细时间粒度。'}));
 }
 const definitions=new Map((DB.routing?.tables||[]).map(t=>[t.source,t]));
 const intervals=['hour','day','week','month','quarter','year'];
 function incompatible(id,q,v=null){
   const t=definitions.get(id);
   if(!t)return '';
   const text=norm(q),name=v?String(v.name||''):'';
   const natural=grain(text),detected=grain(name);
   const want=detected||(intervals.includes(v?.frequency)?v.frequency:'')||natural||grain(v?.measure||'');
   const have=t.frequency,rank=intervals.indexOf(want);
   if(rank>=0&&intervals.indexOf(have)>rank)return '收录的表是'+grainName[have]+'，不支持直接提取'+grainName[want]+'值。';
   if(typeof metadataSearch!=='undefined'){
     const [level]=metadataSearch.dimensions({name:name||text,terms:v?.terms||[],measure:v?.measure||text,level:v?.level});
     if(DB.routing.policy.exclusions[t.level]?.includes(level))return '所需观察单位和该表不一致。';
   }
   return '';
 }
 function specificFields(q){
   if(typeof metadataSearch==='undefined'||!q||q.length>600||compact(q).length<3)return [];
   const years=period(q);
   return metadataSearch.lookup([q],null,years,14).filter(f=>{
     if(incompatible(f.source,q))return false;
     if(fieldRegistry.generic(f.code)&&norm(f.code)!==norm(q))return false;
     if(!fieldRegistry.allowed(f.source,{name:q,measure:'',terms:[]},q,years))return false;
     return f.score>=71||f.score>=45&&clean(f.label).length>3&&clean(q).includes(clean(f.label));
   }).slice(0,5);
 }
 function sourceScores(q){
   const result=new Map();
   if(!q||q.length>1000)return result;
   const s=compact(q);
   for(const f of specificFields(q))result.set(f.source,Math.max(result.get(f.source)||0,f.score>=95?148:91));
   if(s.length>=4&&s.length<=22){
    // Permit an omitted middle descriptor in publication names, not arbitrary fuzzy substrings.
    for(const row of sourceInfo){
      const name=compact(row.s.name).replace(/(?:19|20)\d{2}(?:年|版)?$/,'');
      if(!name||s.length>=name.length||name.length-s.length>12)continue;
      for(let i=2;i<=s.length-2;i++){
        if(name.startsWith(s.slice(0,i))&&name.endsWith(s.slice(i))){result.set(row.s.id,93);break}
      }
    }
   }
   for(const r of lookup(q,{directory:true})){
     result.set(r.id,Math.max(result.get(r.id)||0,r.conflict&&!r.conflict.startsWith('仅覆盖厦门')?9:115+Math.min(20,r.score)));
   }
   if(!localArea(norm(q))&&!matches(q,DB.terms.other)){
     const indicators=detect(norm(q),metricList,4);
     const geo=places(norm(q)).length||/世界|跨国|全球|国家|经济体|wdi|world bank/i.test(q);
     if(indicators.length&&geo)result.set('ext-world-bank-wdi',grain(q)&&grain(q)!=='year'?12:98);
   }
   for(const id of result.keys())if(incompatible(id,q))result.delete(id);
   return result;
 }
 function direct(q,a){
   if(!a?.kind||!Object.hasOwn(DB.research.fields,a.kind)||q.length>175)return false;
   if(/论文|研究方案|分工|任务书|作业|报告|汇报|方法|模型|选题|回归|机制|设计|如何研究|怎么做|推断|趋势预测|预测|假设|效应|因果|影响|关系|关联|相关|解释|控制变量|替代方案|抽样|为什么|原因|研究思路|搜集资料|证据|链接是否|可行性/.test(q))return false;
   if(/和|以及|与|比较|对比|分别|同时/.test(q)&&!a.compare&&!(a.loc?.length>1||a.metrics?.length>1)&&!(/岛内.{0,3}岛外|岛外.{0,3}岛内/.test(q)))return false;
   if(!/多少|列出|给出|月度|年度|各月|每个?月|年均|各区|月降|月均|年鉴|逐[年日月]|每个?[月年]|哪[些个]|统计|查[一下询看]|最高|最低|趋势|[柱条折散].?图|数据|原表|下载|明细|数值|变化|增长|对比|比较|走势|[0-9]{4}年|[0-9]到[0-9]/.test(q))return false;
   if(a.kind==='xiamen'){
     const r=cityById.get(a.cityKey);
     if(!r||unsupported(r,q,grain(q),a.range))return false;
     if(lookup(q).some(v=>v.conflict&&v.measure!==a.cityKey&&v.measure!==a.compare&&v.score>5))return false;
   }else if(a.kind==='world'){
     if(!a.metrics?.length||!a.loc?.length||/省|地区内|市辖区|区县|地级市|城市|学校|班级|个体|公司|每户/.test(q))return false;
   }
   return true;
 }
 function evidence(q,v){
   if(!v||/^(?:id|group)$/.test(v.role)||['manual','collect'].includes(v.mode))return null;
   const main=[v.name,...(v.terms||[])].join(' ');
   let found=lookup(q,{part:main,frequency:grain(v.name)||grain(q)||grain(v.measure||'')});
   if(!found.length&&v.measure&&!/[比率变化]|分组|类型|标签/.test(v.name))found=lookup(q,{part:v.measure});
   if(!found.length)return null;
   const best=found[0];
   return best;
 }
 function makeRecord(hit,v){
   // Search terms can recall a table. Only the requested variable or measurement
   // can identify a column, and multiple independent columns need separate checks.
   const names=[clean(v.name),clean(v.measure)];
   const found=hit.t.columns.filter(s=>clean(s).length>1&&names.some(n=>n.includes(clean(s))));
   const specific=found.filter(s=>!found.some(other=>other!==s&&clean(other).includes(clean(s))));
   const directColumn=specific.length===1?specific[0]:null;
   const raw=directColumn||hit.t.columns.length===1&&hit.t.columns[0];
   const selected=hit.selectedYears||hit.years,rows=hit.t.rows.filter(row=>hit.monthly||selected.includes(row[0]));
   const ix=hit.t.columns.indexOf(raw)+1;
   const valid=rows.filter(row=>(ix?[row[ix]]:row.slice(1)).some(n=>typeof n==='number'&&Number.isFinite(n))).length;
   if(!valid||hit.conflict)return null;
   const exact=!!raw&&!!directColumn&&v.mode!=='calculate'&&!/增速|同比|变动率|增量|对数|比值|标准差|平均值|占比|折算|代理|变化量/.test(v.name);
   return {status:exact?(valid===rows.length?'observed':'partial'):'columns',source:hit.id,url:hit.url,table:tableName(hit),code:raw||hit.t.columns.slice(0,4).join('、'),
     sample:dates({...hit,years:selected})+' · '+grainName[hit.grain]+' · '+valid+'/'+rows.length+' 行含数值',note:[hit.t.note,!exact?'先核对原列与计算方法。':''].filter(Boolean).join(' '),
     join:hit.t.dimension,alternatives:true,localMeasure:hit.measure};
 }
 return {grain,grainName,lookup,conflict,matchInfo,incompatible,specificFields,direct,facts,evidence,makeRecord,describe,sourceScores,cityById,dates,tableName};
})();

/* Previews are read-only. In particular they never call ask(), reset an
   in-flight conversation, or make a model request. */
const observedData=(()=>{
 const dataTitle=r=>[r.name,r.owner].filter(Boolean).join(' · ');
 const reportReady=r=>r&&!r.empty&&r.rows?.length>0;
 function display(r,q){
   if(!reportReady(r))return r;
   if(/柱状图|柱形图|条形图|条状图|\bbar (?:graph|chart)/i.test(q)&&r.shape==='line'&&
      r.labels?.length===1&&r.points?.length<=36&&r.points.every(p=>valid(p[1])))r.shape='bars';
   return r;
 }
 const matchesUnsafe=q=>/(?:回归|为什么|预测|影响|关联|相关|关系|气象站|微观|部门|区县|地级市|假设|数据源|学校|住宅租金|全市|岛外|指定|站号|空气质量|实时|实测|原始记录)/.test(q);
 async function tryRead(q,allowComplex=false){
   const a=infer(q);
   const hits=materialIndex.lookup(q),clean=hits.filter(r=>!r.conflict);
   if((!a.kind||a.kind==='weather')&&clean.length===1&&clean[0].monthly&&
       materialIndex.grain(q)==='month'&&!matchesUnsafe(q)){
     a.kind='xiamen';a.cityKey=clean[0].measure;delete a.compare;
   }
   if(!a.kind||!allowComplex&&!materialIndex.direct(q,a))return null;
   if(!['xiamen','world','weather','sea','museum','planet','student'].includes(a.kind))return null;
   try{
     const r=compute(a,{},await dataFor(a.kind)),req=recipe(r);
     if(!reportReady(r)||!req||materialIndex.conflict(req,a)||r.sourceIds?.some(id=>S.exclude?.has(id)||!sourcing.permitted(id,a.limits)))return null;
     if(a.kind==='world'&&(!a.loc?.length||!a.metrics?.length||a.metrics.some(k=>!req.indicators.includes(k))||
         a.loc.some(c=>!req.countries.includes(c))))return null;
     if(a.range?.[0]&&a.range[0]<r.limits?.start||a.range?.[1]>r.limits?.end)return null;
     if(!r.rows.some(row=>row.slice(1).some(x=>typeof x==='number'&&Number.isFinite(x))))return null;
     return {a,r:display(r,q),req};
   }catch{return null}
 }
 const csvTitle=r=>r.name.replace(/[\\/:*?"<>|]/g,'').slice(0,58);
 const cell=(r,v,i)=>v===null||v===undefined?'—':!valid(v)||/^(?:年份|年度|年|year|学年|月份|日期|代码|编码|编号|标识符)$/i.test(r.keys[i])?String(v):fmt(v,6);
 function table(r){
   return `<div class="table-wrap"><table><thead><tr>${r.keys.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>
    ${r.rows.slice(0,300).map(row=>'<tr>'+row.map((v,i)=>'<td>'+esc(cell(r,v,i))+'</td>').join('')+'</tr>').join('')}
    </tbody></table></div>${r.rows.length>300?'<p class="muted">预览前 300 行，下载包含所有行。</p>':''}`;
 }
 function preview(r,title='',reason='',choose=''){
   if(!reportReady(r)){toast('这一步没有可预览的数据，请查看原始来源。');return}
   const links=[...(r.url?[out(r.url,r.owner||'原始来源','small')]:[]),...(r.refs||[]).filter(x=>x[1]!==r.url).map(x=>out(x[1],x[0],'small'))];
   showDialog(title||'数据表 · '+r.rows.length+' 行',`<section class="evidence-preview">
    ${choose}${reason?'<p class="warn">'+esc(reason)+'</p>':''}
    <p>${esc(r.name)} · ${r.rows.length} 行</p>
    ${r.foot?'<p class="muted">'+esc(r.foot)+'</p>':''}${table(r)}
    <div class="source-links">${links.join(' ')}</div>
    <div class="dialog-tail">${btn('dismiss','返回','','ghost')}<button id="previewDownload" class="primary" type="button">下载 CSV</button></div></section>`,$('modal').open&&!$('previewDownload'));
   $('previewDownload').onclick=()=>csvDownload(csvTitle(r),r.keys,r.rows);
 }
 function openTable(item,reason='',offerChoices=false){
   const fact=materialIndex.cityById.get(item);if(!fact)return;
   const r=bookReport({kind:'xiamen',cityKey:item,query:'',range:[null,null]},{});
   const related=offerChoices?[...materialIndex.cityById.values()].filter(c=>c.id===fact.id):[];
   const choose=related.length>1?select('previewMeasure',related.map(c=>[c.measure,c.title+' · '+materialIndex.dates(c)]),item,'所选原表'):'';
   preview(r,materialIndex.tableName(fact),reason,choose);
   if($('previewMeasure'))$('previewMeasure').onchange=e=>openTable(e.currentTarget.value,'',true);
 }
 async function sample(id,catalog=false){
   const q=sampleTopic(),current=S.view!=='course'&&S.report?.sourceIds?.includes(id)?S.report:null;
   if(reportReady(current)&&!catalog&&id!=='geo-ghcn')return preview(current);
   if(id==='xm-book'||id==='xm-tour'){
    const hit=materialIndex.lookup(q).find(r=>r.id===id&&!r.conflict);
    if(hit)return openTable(hit.measure,'',true);
    if(catalog||!q||S.view==='finder'||S.view==='saved'){
      const first=[...materialIndex.cityById.values()].find(r=>r.id===id);
      if(first)return openTable(first.measure,'来源样表，可核对表名和字段。',true);
    }
    return toolDialog(id);
   }
   const a=infer(samplesById[id][1]);
   try{
    if(id==='geo-ghcn'){
     const r=await stationSample();
     if(!$('modal').open)return;
     if(!r.rows.length){toast('年度汇总未覆盖所选年份。');return}
     return preview({...r,empty:false},'年度汇总样本','每年一行。有效日数不足时，年度值留空。逐日分析请用逐日原始 CSV。');
    }
    const r=compute(a,{},await dataFor(a.kind));
    if(!$('modal').open)return;
    preview(r,'样本数据','仅预览来源样本，未替换当前研究。');
   }catch{toast('暂时读不到样本，请查看原始来源。')}
 }
 function listing(q,allowed,omit=new Set()){
   if(!q)return '';
   const hits=materialIndex.lookup(q,{directory:true}).filter(v=>allowed.has(v.id)&&!omit.has(v.measure)).slice(0,3);
   const fields=hits.length||omit.size?[]:materialIndex.specificFields(q).filter(f=>allowed.has(f.source)).slice(0,3);
   if(fields.length)return '<div class="source-matches">'+fields.map(f=>{
     const src=sourceMap.get(f.source);
     return `<div>${btn('source',esc(f.table||src.name)+icon('right',14),f.source,'evidence-open')}<small>字段目录 · ${esc(f.code)} · ${esc(f.label)}</small></div>`;
   }).join('')+'</div>';
   return hits.length?'<div class="source-matches">'+hits.map(r=>`<div>${btn('viewMaterial',esc(materialIndex.tableName(r))+icon('right',14),r.measure,'evidence-open')}
     <small class="${r.conflict?'warn':''}">${esc(r.conflict||[materialIndex.dates(r),materialIndex.grainName[r.grain],r.t.unit,r.t.rows.length+' 行'].join(' · '))}</small></div>`).join('')+'</div>':'';
 }
 function references(q){
   const facts=materialIndex.facts(q);
   if(typeof fieldRegistry!=='undefined'&&q){
     const suggestions=fieldRegistry.suggest(q,period(q),id=>{const s=sourceMap.get(id);return s&&!expired(s)&&!S.exclude.has(id)});
     const catalog=suggestions.filter(row=>row[3].length).slice(0,5).map(([id,title,join,fields])=>({title,join,fields:fields.slice(0,6),type:'字段目录，不能证明样本可用'}));
     return {facts,catalog};
   }
   return {facts,catalog:[]};
 }
 function support(q,plan,checks,routes,only){
   const warnings=[];
   plan.variables.forEach((v,i)=>{
    const hit=materialIndex.evidence(q,v);
    delete v.intervalGap;
    const wrong=new Map();
    for(const id of new Set([...(routes[i]||[]).map(r=>r.id),...sourceRecords(checks[i]).map(r=>r.source)])){
      const why=materialIndex.incompatible(id,q,v);
      if(why)wrong.set(id,why);
    }
    if(wrong.size){
      routes[i]=routes[i].filter(s=>!wrong.has(s.id));
      const other=sourceRecords(checks[i]).filter(p=>!wrong.has(p.source));
      if(other.length)checks[i]={...other[0],bySource:other};
      else if(checks[i]&&wrong.has(checks[i].source))checks[i]=null;
      if(wrong.has(v.source))delete v.source;
      if(!routes[i].length&&!hit){
        const [sid,reason]=[...wrong][0];
        v.intervalGap=sourceMap.get(sid).name+' · '+reason;warnings.push(v.name+'：'+v.intervalGap);
      }
    }
    if(!hit||!sourceMap.has(hit.id)||S.exclude.has(hit.id)||only&&!isPublic(sourceMap.get(hit.id))||
       !sourcing.permitted(hit.id,plan.constraints||sourcing.restrictions(q)))return;
    const filter=id=>{
     routes[i]=routes[i].filter(s=>s.id!==id);
     if(v.source===id)delete v.source;
    };
    if(hit.conflict?.startsWith('仅覆盖厦门')){
     const rec={source:hit.id,status:'incomplete',table:materialIndex.tableName(hit),url:hit.url,
       proof:hit.url,note:hit.conflict,warning:hit.conflict,localMeasure:hit.measure,alternatives:true};
     const rest=sourceRecords(checks[i]).filter(p=>p.source!==hit.id);
     if(!rest.length||rest.every(p=>p.status==='unchecked')){
       checks[i]={...rec,bySource:[rec,...rest]};
       routes[i]=[sourceMap.get(hit.id),...routes[i].filter(s=>s.id!==hit.id)];
     }
     return;
    }
    if(hit.conflict){
     if(materialIndex.lookup(q,{part:v.name+' '+(v.terms||[]).join(' ')}).some(r=>!r.conflict&&r.id===hit.id))return;
     filter(hit.id);
     const issue=v.name+'：'+materialIndex.tableName(hit)+'，'+hit.conflict;
     warnings.push(issue);
     if(!checks[i]||checks[i].source===hit.id||!checks[i].source){
       checks[i]={status:'gap',warning:issue,alternatives:true};
     }
     v.intervalGap='已排除 '+materialIndex.tableName(hit)+' · '+hit.conflict;return;
    }
    const rec=materialIndex.makeRecord(hit,v);
    if(!rec||checks[i]?.status==='gap'&&checks[i].source&&checks[i].source!==hit.id)return;
    if(checks[i]?.status==='observed'&&checks[i].source!==hit.id)return;
    const rest=sourceRecords(checks[i]).filter(p=>p.source!==hit.id);
    checks[i]={...rec,bySource:[rec,...rest]};
    routes[i]=[sourceMap.get(hit.id),...routes[i].filter(s=>s.id!==hit.id)];
   });
   return [...new Set(warnings)];
 }
 return {tryRead,display,cell,preview,openTable,sample,listing,support,dataTitle,references};
})();
