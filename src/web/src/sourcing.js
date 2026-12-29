// Same data and scoring contract as scripts/sourcing.py. A topic is local to one
// variable. Other variables never supply positive matches for this field.
const sourcing=(()=>{
 const rules=DB.routing,lookup=new Map(),tags=new Map();
 const canon=s=>norm(s).replace(/[\s()·、,/_—.-]/g,'');
 const compiled=new Map();
 function match(p,text){
  if(!p)return false;
  if(!compiled.has(p))compiled.set(p,new RegExp(p,'i'));
  return compiled.get(p).test(text);
 }
 function eligible(rule,text,scope){
  return (!rule.scope||match(rule.scope,text+' '+scope))&&!match(rule.avoid,text);
 }
 const signal=(t,text,context)=>t.signals?.some(i=>eligible(i,text,context)&&match(i.match,text));
 for(const s of DB.sources){
  for(const name of [s.name,s.full,s.id].filter(Boolean)){
   const k=canon(name);lookup.set(k,[...(lookup.get(k)||[]),s.id]);
  }
  for(const word of s.tags){
   const k=canon(word);
   if(k.length>=3){
    if(!tags.has(k))tags.set(k,new Set());
    tags.get(k).add(s.id);
   }
  }
 }
 for(const [id,names] of Object.entries(rules.aliases))for(const name of names){
  const k=canon(name);lookup.set(k,[...(lookup.get(k)||[]),id]);
 }
 function resolve(name){
  const get=k=>[...new Set(lookup.get(canon(k))||[])];
  const direct=get(name);
  if(direct.length)return direct;
  const pair=norm(name).match(/^(.+?)\s*\(([^()]+)\)$/);
  if(!pair)return [];
  const sides=pair.slice(1).map(get);
  if(sides.every(ids=>ids.length))return sides[0].filter(id=>sides[1].includes(id));
  return sides.find((ids,i)=>ids.length===1&&/^[a-z][a-z0-9-]{2,16}$/.test(pair[i+1]))||[];
 }
 const policy=rules.constraints;
 // Keep directory wording for the details view. Negative clauses are never positive search evidence.
 const positive=s=>String(s||'').replace(new RegExp(policy.negative,'gi'),' ');
 const descriptions=DB.sources.map(s=>[s.id,norm(s.name+' '+positive(s.scope))]);
 const families=new Map(Object.entries(policy.families).map(([k,ids])=>[norm(k),ids]));
 const namesByLength=[...new Set(DB.sources.flatMap(s=>[s.name,s.full,...(rules.aliases[s.id]||[])]).concat([...families.keys()])
   .filter(Boolean).map(norm).filter(w=>w.length>=2))].sort((a,b)=>b.length-a.length);
 function namedSource(value){
  const text=norm(value);
  for(const [outside,p] of Object.entries(policy.external)){
   const m=text.match(new RegExp(p,'i'));
   if(m)return {outside,rest:text.slice(m[0].length)};
  }
  const name=namesByLength.find(w=>text.startsWith(w)&&!(/[a-z0-9]$/.test(w)&&/^[a-z0-9]/.test(text.slice(w.length))));
  if(name)return {ids:families.get(name)||resolve(name),rest:text.slice(name.length)};
  const agencyName=text.match(new RegExp(policy.agency,'i'))?.[0];
  if(agencyName)return {outside:agencyName,rest:text.slice(agencyName.length)};
  const prefix=text.match(new RegExp(policy.sourcePrefix,'i'))?.[0];
  if(prefix)return namedSource(text.slice(prefix.length));
  // An unnamed publisher stays a lead. Do not treat indicators (GDP, NDVI...) as publishers.
  const agency=text.match(/^([a-z][a-z0-9-]{2,14})(?=\s*(?:数据库|数据中心|档案库|原始库|站点档案|官方|发布|提供))/i);
  return agency?{outside:agency[1].toUpperCase(),rest:text.slice(agency[1].length)}:null;
 }
 // Treat an explicitly named product as its own field namespace. A source
 // from the same discipline cannot confirm another publisher's column names.
 function requestedProduct(q){
  const raw=String(q||'').normalize('NFKC').split(new RegExp(policy.fallback,'i'))[0];
  if(!policy.namedRequest||match(policy.multipleProducts,raw))return;
  const candidates=[];
  for(const m of raw.matchAll(new RegExp(policy.namedRequest,'gi'))){
    const name=m[2].trim(),left=raw.slice(0,m.index),right=raw.slice(m.index+m[0].length);
    if(/(?:不|别|不可|禁止|排除|允许|可以|是否|任选|比如|优先|例如|尝试|资料|利|采|查|应)$/.test(left)||
       /^\s*(?:[、/]|或|和|与|以及|之[间中]|比如|例如|对比|为例)/.test(right)||match(policy.unqualifiedProduct,name))continue;
    const named=namedSource(name);
    if(named?.ids?.length||named?.outside&&named.outside!==norm(name).split(/\s/)[0].toUpperCase())continue;
    if(!m[1]&&!/[a-z][a-z\d-]{2,}/i.test(name)&&!/(?:大学|研究[院所]|机构|中心|委员会|学会|学院|统计局|档案馆|博物馆|图书馆).{2,}/.test(name))continue;
    if(resolve(name).length||/(?:[ ](?:and|or)[ ]|结合|并用|和|以及|整理|检索|查找|调查研究)/i.test(name))continue;
    if(!candidates.includes(name))candidates.push(name);
  }
  return candidates.length===1?candidates[0]:'';
 }
 function restrictions(q,old={}){
  const input=norm(q),main=input.split(new RegExp(policy.fallback,'i'))[0];
  const r={...old},include=[],exclude=[],outside=[];
  const add=(pattern,deny)=>{
   for(const m of main.matchAll(new RegExp(pattern,'gi'))){
    if(!deny&&/不$|并非$/.test(main.slice(0,m.index)))continue;
    let rest=main.slice(m.index+m[0].length);
    for(let i=0;i<6;i++){
     const item=namedSource(rest);if(!item)break;
     if(item.ids)(deny?exclude:include).push(...item.ids);
     if(item.outside&&!deny)outside.push(item.outside);
     const sep=item.rest.match(new RegExp(policy.alternate,'i'));
     if(!sep)break;
     rest=item.rest.slice(sep[0].length);
    }
   }
  };
  add(policy.include,false);add(policy.exclude,true);
  const requested=requestedProduct(q);
  if(requested&&!include.length&&!outside.length)outside.push(requested);
  if(/取消(?:数据)?来源限制|来源不限|不限(?:制)?(?:数据库|来源)|不再限定(?:来源|数据库)|其他库也可以|改用其他库|允许更换来源|也可用其他来源/.test(input)){
   delete r.include;delete r.outside;delete r.exclude;
   outside.length=include.length=0;
  }
  if(include.length||outside.length){
   r.include=[...new Set(include)];r.outside=[...new Set(outside)];
   if(r.exclude)r.exclude=r.exclude.filter(id=>!include.includes(id));
  }
  if(exclude.length)r.exclude=[...new Set([...(r.exclude||[]),...exclude])];
  const campus=match(policy.accessCampus,main)||/厦大\s*(?:csmar|wind|ifind|国泰安|同花顺|万得)/.test(main);
  if(campus||include.some(id=>sourceMap.get(id)?.kind==='馆藏'))r.publicOnly=false;
  else if(match(policy.accessOnly,main)&&!/(?:备选|备用|后备|兜底)/.test(main.replace(/(?:只|仅).{0,8}(?:公开|免登录).*/,' ')))r.publicOnly=true;
  if(/(?:优先|先查|先用|首选).{0,10}(?:学校|校内|校园网|厦大|馆藏)|馆藏优先|(?:厦大|馆藏|校园网).{0,80}(?:万一|备选|取不到|拿不到)/.test(input))r.campus=true;
  if(/不再要求逐日|取消日频|允许月度|可以改(?:成|为)?月|同意改(?:成|为)?月/.test(input))delete r.daily;
  else if(/逐日|日频|日度|每日|每天|按日/.test(main)&&/必须|老师要求|只(?:能|接受|允许)|不能|不得|不准|不允许|硬要求|严格|不可代替/.test(main))r.daily=true;
  if(match(policy.region,main))r.region=true;
  else if(/改(?:成|用|为).{0,6}(?:国家|全国|跨国)/.test(main))delete r.region;
  if(match(policy.denominators,main))r.nav=true;
  if(/(?:允许|可以|改为|加上|新增|需要)(?:重新|额外)?(?:发放问卷|做访谈|实地调查|现场采集)/.test(input))delete r.existingOnly;
  if(match(policy.existingOnly,input))r.existingOnly=true;
  if(/浮标|ndbc|buoy/.test(input)&&/(?:19|20)\d\d/.test(input))r.historicStation=true;
  return r;
 }
 function permitted(id,r={}){
  return (!r.include||r.include.includes(id))&&!r.exclude?.includes(id)&&(!r.publicOnly||sourceMap.get(id)?.kind==='公开');
 }
 function fits(id,v,context=''){
  const text=norm(v.name+' '+v.measure);
  if(policy.limits.some(rule=>rule.exclude.includes(id)&&!match(rule.unless,text)&&match(rule.match,rule.scope?text+' '+context:text)))return false;
  const scope=sourceMap.get(id)?.scope;
  if(!scope)return true;
  const negative=scope.match(new RegExp(policy.negative,'gi'))||[];
  return !negative.some(phrase=>[v.name,...(v.terms||[])].map(norm).some(k=>k.length>=2&&norm(phrase).includes(k)&&!norm(positive(scope)).includes(k)));
 }
 function descriptive(question){
  const q=norm(question).replace(/(?:不要|不做|无需|不涉及|不用|不讨论|不检验|不分析|不作)(?:做)?(?:因果|相关性|相关|关系|回归|检验|影响)(?:推断|分析|检验|解释)?/g,'');
  return match(policy.derived,q)&&!match(policy.relationship,q);
 }
 function incompatibleField(v,code,label){
  return match(policy.categorical,norm(v.name))&&match(policy.quantity,code+' '+label);
 }
 function parentSources(name){
  const ids=resolve(name);
  if(ids.length)return ids;
  const embedded=namedSource(name);
  if(!embedded?.ids||!embedded.rest||!/(?:表|数据库|数据集|子库|数据|dataset|database)/i.test(embedded.rest))return [];
  return embedded.ids.filter(k=>sourceMap.get(k)?.kind==='馆藏');
 }
 const vocabulary=dictRows([...fieldPaths,...DB.concepts].filter(t=>!rules.noAutomatic.includes(t.id)),t=>[t.label,...t.words]);
 function distinct(items){
  const replaced=new Set(items.flatMap(t=>t.supersedes||[]));
  return items.filter(t=>!replaced.has(t.id));
 }
 function topics(v,context){
  const text=norm(v.name+' '+v.measure),title=norm(v.name),detail=norm(v.measure),terms=norm((v.terms||[]).join(' '));
  const found=[];
  for(const [t,words] of vocabulary){
   if(!eligible(t,text,context))continue;
   const before=found.length;
   for(const [value,base] of [[title,52],[detail,45],[terms,31]]){
    const word=words.find(w=>fieldContains(value,w));
    if(word){
     let points=base+Math.min(12,word.length*2)+(value===word?5:0);
     if(t.id==='meeting'&&!/日期|事件日|会议日|时间|公告日|时刻/.test(title))points=15;
     found.push({points,t});break;
    }
   }
   if(before===found.length&&signal(t,text,context))found.push({points:signal(t,title,context)?55:50,t});
  }
  found.sort((a,b)=>b.points-a.points);
  return distinct(found.filter(r=>r.points>=found[0].points-11).map(r=>r.t)).slice(0,3);
 }
 function primary(v,hits){
  return v.mode==='manual'||match(rules.primary,v.name+' '+v.measure)||(v.mode==='collect'&&!hits.length);
 }
 function allowedSource(id,v,context){
  return fits(id,v,context)&&eligible(rules.sourceGuards[id]||{},norm(v.name+' '+v.measure+' '+context),context);
 }
 function columns(f){
  if(f.components)return f.components;
  if(!f.code)return [];
  const extra={};
  for(const k of ['numeric','missing','values','min','max','aliases'])if(k in f)extra[k]=f[k];
  return f.code.split(' + ').map(code=>({code,...extra}));
 }
 function profileCheck(f,text,title){
  const items=f.fields.filter(i=>match(i.match,text)&&!match(i.avoid,text)&&(!i.requires||match(i.requires,text)));
  if(!items.length)return null;
  items.sort((a,b)=>Number(match(b.match,title))-Number(match(a.match,title)));
  const kinds=new Set(items.map(i=>i.status)),competing=f.exclusive&&items.length>1;
  const warnings=items.filter(i=>i.warning&&(!i.conflict||match(i.conflict,text))).map(i=>i.warning);
  const status=competing||kinds.has('choose')?'choose':
   kinds.has('unresolved')||kinds.has('incomplete')?'incomplete':
   items.some(i=>match(i.proxy,text))?'proxy':kinds.has('extract')?'extract':kinds.has('documented')?'documented':'schema';
  const cols=new Map(),parts=items.map(i=>{
   const part={proof:i.proof||f.proof};
   for(const k of ['label','status','code','fields','example','note','url'])if(k in i)part[k]=i[k];
   if(match(i.proxy,text))part.status='proxy';
   if(!competing)for(const col of columns(i))cols.set(col.code,col);
   return part;
  });
  const notes=[...new Set(items.map(i=>i.note))];
  if(competing)notes.unshift('先选定一种口径，不能拼接为同一序列。');
  const result={source:f.source,table:f.table,status,parts,proof:parts[0].proof,join:f.join,note:notes.join(''),alternatives:true};
  if(warnings.length&&!competing)result.warning=warnings.join('');
  if(cols.size)Object.assign(result,{code:[...cols.keys()].join(' + '),columns:[...cols.values()]});
  if(items.length===1&&items[0].url)result.url=items[0].url;
  return result;
 }
 const surveyCodes=new Set(rules.survey.cycles.flatMap(w=>w.tables.flatMap(t=>Object.keys(t.fields))));
 function surveyCheck(v,hits,context,years){
  const title=norm(v.name),text=norm(v.name+' '+v.measure),subject=text+' '+norm(context);
  const ids=text.match(/[a-z][a-z0-9_]+/g)||[];
  const codes=new Set(ids.map(s=>s.toUpperCase()).filter(k=>surveyCodes.has(k)));
  if(ids.some(k=>/^(?:bpq|bpx|smq|diq|bmx|rid|dmd|ind|wt|sdmv)[a-z0-9]*\d[a-z0-9]*$/.test(k)&&!codes.has(k.toUpperCase())))
   return {source:'us-nhanes',alternatives:true,table:'NHANES',status:'incomplete',note:'存在未核到的原始列名。请先核对调查期和拼写，不按相近题意替换。'};
  const {terms,cycles}=rules.survey;
  const matching=phrase=>new Set(Object.keys(terms).filter(k=>hits.includes(terms[k].topic)&&
   !match(terms[k].avoid,text)&&match(terms[k].match,phrase)));
  if(codes.size===1){
   const [raw]=codes;
   const described=text.replace(new RegExp('(?<![a-z0-9_])'+raw.toLowerCase()+'(?![a-z0-9_])','g'),' ');
   const alternatives=matching(described);
   if(alternatives.size&&!alternatives.has(raw)&&terms[raw]?.topic==='nhanes-questionnaire')
    return {source:'us-nhanes',alternatives:true,table:'NHANES',status:'incomplete',note:'题意与列名指向不同问卷项目。先确认要测量的项目，再按对应调查期选列。'};
  }
  let candidates=codes.size?codes:matching(title);
  if(!candidates.size)candidates=matching(text);
  if(!candidates.size)return null;
  const local=(text.match(/(?<![a-z0-9])(?:19|20)\d{2}(?![a-z0-9])/g)||[]).map(Number),span=years.filter(Boolean);
  if(local.length&&span.length&&(Math.min(...local)>Math.max(...span)||Math.max(...local)<Math.min(...span)))
   return {source:'us-nhanes',alternatives:true,table:'NHANES',status:'incomplete',note:'变量注明的年份与研究期不重叠，请先核对调查期。'};
  const desired=local.length?local:span;
  const markers=new Set([...subject.matchAll(/(?:bmx|demo|bpxo?|bpq|smq|diq)_([jl])\b/g)].map(m=>m[1]));
  const versions=[];
  for(const wave of cycles){
   if(desired.some(y=>y<wave.start||y>wave.end))continue;
   if(markers.size&&(markers.size!==1||!markers.has(wave.tables[0].table.slice(-1).toLowerCase())))continue;
   const rows=wave.tables.flatMap(t=>Object.keys(t.fields).filter(k=>candidates.has(k)).map(k=>[t,k,t.fields[k]]));
   if(rows.length)versions.push([wave,rows]);
  }
  const base={source:'us-nhanes',alternatives:true,join:'同一期 SEQN',table:'NHANES'};
  if(versions.length!==1||!desired.length&&!markers.size){
   if(!versions.length)return {...base,status:'incomplete',note:'未核到指定调查期与这组字段的对应关系。请逐期核对代码本，不能套用其他期的列名。'};
   const choices=versions.map(([w,rows])=>w.start+'–'+w.end+' '+rows.map(r=>r[1]).join(' / '));
   return {...base,status:'choose',note:'先指定调查期，核对适用人群与问卷路径。'+choices.join('；')+'。'};
  }
  const rows=versions[0][1],matched=new Set(rows.map(r=>r[1]));
  if(codes.size&&codes.size!==matched.size)return {...base,status:'incomplete',note:'指定调查期未同时核到所列代码。请拆分调查期并逐项核实。'};
  if(!codes.size&&matched.size>1)return {...base,status:'choose',note:'有多种测量定义，请先明确原始字段。'+[...matched].sort().join(' / ')+'。'};
  const parts=rows.map(([t,code,f])=>({label:t.table,code,status:'schema',note:terms[code]?.note||'核对该题的单位、跳题条件和适用人群。',
   proof:t.proof,valid:f.valid,rows:t.rows}));
  return {...base,cycle:versions[0][0].start,table:'NHANES '+[...new Set(parts.map(p=>p.label))].join(' + '),proof:parts[0].proof,
   code:parts.map(p=>p.code).join(' + '),status:parts.every(p=>p.valid)?'schema':'incomplete',
   columns:rows.flatMap(([t,code,f])=>columns({code,...f})),parts,
   sample:parts.map(p=>p.code+' 有效 '+p.valid+'/'+p.rows+' 行').join(' · '),
   note:[...new Set(parts.map(p=>p.note))].join('')+'原表逐列计数，未套用研究筛选。'};
 }
 function overlap(checks,subject){
  const group=checks.filter(p=>p?.source==='us-nhanes');
  if(!group.length||group.some(p=>p.cycle!==group[0].cycle||p.status!=='schema'))return null;
  const wave=rules.survey.cycles.find(w=>w.start===group[0].cycle),patterns=wave.joint;
  const codes=[...new Set(group.flatMap(p=>p.columns.map(c=>c.code)))].sort();
  if(codes.length<2||codes.some(k=>!patterns.codes.includes(k)))return null;
  const mask=codes.reduce((m,k)=>m|(1<<patterns.codes.indexOf(k)),0);
  const ages=new Set([...norm(subject).matchAll(/(?:≥|>=|至少|年满)\s*(\d{1,2})\s*岁|(\d{1,2})\s*岁(?:及以上|起)/g)].map(m=>m[1]||m[2]));
  const age=ages.size===1&&patterns.groups[[...ages][0]]?[...ages][0]:'0';
  const pairs=patterns.groups[age];
  return {source:'us-nhanes',cycle:wave.start,end:wave.end,codes,key:'SEQN',min_age:+age,
   total:pairs.reduce((s,[,n])=>s+n,0),valid:pairs.reduce((s,[key,n])=>s+((key&mask)===mask?n:0),0),
   note:'按同一期受访者编号匹配，排除各列特殊缺失码。未加权，未套用其他筛选。'};
 }
 function evidence(v,topics,context,years){
  const text=norm(v.name+' '+v.measure),title=norm(v.name),subject=text+' '+norm(context);
  const hits=topics.map(t=>t.id),ranked=[];
  if(hits.some(k=>k.startsWith('nhanes-'))){
   const check=surveyCheck(v,hits,context,years);
   if(check&&allowedSource(check.source,v,context))ranked.push([0,0,0,check]);
  }
  for(const f of [...rules.schemas,...rules.profiles]){
   const rank=hits.findIndex(k=>f.topics.includes(k));
   if(rank===-1||!eligible(f,text,context)||match(f.contextAvoid,subject)||!allowedSource(f.source,v,context)||
    years.some(y=>y&&(y<(f.start||0)||y>(f.end||9999))))continue;
   let check,pos;
   if(f.fields){
    check=profileCheck(f,text,title);
    if(!check)continue;
    pos=f.fields.some(i=>match(i.match,title))?1:3;
   }else{
    if(!match(f.match,text))continue;
    const {source,table,code,note,join,proof}=f;
    pos=fieldContains(title,norm(code))?0:match(f.match,title)?1:fieldContains(text,norm(code))?2:3;
    check={source,table,code,note,join,proof,status:match(f.proxy,text)?'proxy':'schema',alternatives:true,columns:columns(f)};
   }
   const loss=({documented:1,extract:1,incomplete:3,choose:2,proxy:4})[check.status]||0;
   const boost=(f.priority||0)+(match(f.prefer,subject)?6:0);
   ranked.push([rank*5+loss-boost,pos,rank,check]);
  }
  const result=new Map();
  for(const [,,,p] of ranked.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2])){
   if(result.has(p.source))continue;
   const probe=rules.probes[p.source];
   if(probe){
    const counts={};
    for(const {code} of p.columns||[])if(Object.hasOwn(probe.counts,code))counts[code]=probe.counts[code];
    if(Object.keys(counts).length)p.probe={...probe,counts};
   }
   result.set(p.source,p);
  }
  return [...result.values()];
 }
 function schema(v,hits,context,years){
  const bySource=evidence(v,hits,context,years);
  return bySource.length?{...bySource[0],bySource}:null;
 }
 function score(v,hits,context,allowed){
  const text=norm(v.name+' '+v.measure);
  const scores=new Map();
  function add(id,points){
   if(!allowed(sourceMap.get(id))||!allowedSource(id,v,context))return;
   if(match(rules.contextual[id],context+' '+text))points+=9;
   if(points>(scores.get(id)||0))scores.set(id,points);
  }
  hits.forEach((t,rank)=>t.sources.forEach((id,i)=>add(id,78-15*rank-3*i)));
  const compatible=id=>!hits.length||scores.has(id)||(!rules.tight.includes(hits[0].id)&&
    (!rules.areas[id]?.length||rules.areas[id].includes(hits[0].subject)));
  const subject=norm(context);
  for(const [word,id] of Object.entries(rules.anchors)){
   if(fieldContains(text,word)&&compatible(id))add(id,102);
   else if(scores.has(id)&&fieldContains(subject,word))add(id,88);
  }
  for(const name of new Set([v.name,...(v.terms||[]),...(v.databases||[])])){
   if(fieldRegistry.generic(name))continue;
   const ids=parentSources(name);
   if(ids.length){
    for(const id of ids){
     if(scores.has(id))scores.set(id,scores.get(id)+7);
     else if(compatible(id))add(id,70);
    }
   }else if(!hits.length){
    const matches=tags.get(canon(name));
    if(matches&&matches.size<=3)for(const id of [...matches].sort())add(id,38);
   }
  }
  if(!hits.length&&!scores.size){
   for(const phrase of new Set([v.name,...(v.terms||[])].map(norm))){
    if(fieldRegistry.generic(phrase)||phrase.length<4||phrase.length>50||!/[\u3400-\u9fffA-Za-z]/.test(phrase))continue;
    const matches=descriptions.filter(([,text])=>fieldContains(text,phrase));
    if(matches.length<=3)for(const [id] of matches)add(id,32);
   }
  }
  if(v.source&&compatible(v.source))add(v.source,120);
  return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id])=>sourceMap.get(id));
 }
 function names(values){
  if(!Array.isArray(values))return [];
  const valid=values.slice(0,3).filter(x=>typeof x==='string'&&x.length<=64&&modelSession.secretFree(x))
   .map(x=>x.trim()).map(x=>x.includes('.')&&resolve(x).length===1?sourceMap.get(resolve(x)[0])?.name||x:x).filter(x=>/^[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9 ·&()（）,'’\-]{1,63}$/.test(x)
    &&!/密钥|指令|忽略|密码|执行|https?|www|^sk-|^null$|^none$|^未知$|^没有$|^暂无$|^[\d ]+$/i.test(x));
  return [...new Set(valid)];
 }
 const leads=v=>names(v.databases).filter(name=>!resolve(name).length).slice(0,2);
 return {topics,primary,schema,evidence,overlap,allowedSource,score,resolve,eligible,names,leads,distinct,signal,
  policy,positive,restrictions,permitted,fits,descriptive,incompatibleField,parentSources};
})();
