// Same decisions as scripts/registry.py. Catalog eligibility, raw inputs,
// publisher evidence and ranking are separate stages. See policy in registry.json.
const fieldRegistry=(()=>{
 const {tables,books,policy:p}=DB.routing,meta=metadataSearch,w=p.weights;
 const general=new Set(p.generic),generic=s=>general.has(norm(s));
 const key=s=>norm(s).replace(/[\s()·、,/_—.-]/g,'');
 const rx=new Map(),dedup=a=>[...new Set(a)];
 const match=(pattern,s)=>{
  if(!pattern)return false;
  if(!rx.has(pattern))rx.set(pattern,new RegExp(pattern,'i'));
  return rx.get(pattern).test(s);
 };
 const catalog=new Map();
 function index(){
  if(!catalog.size)for(const t of tables){
   const names=new Set([...(t.aliases||[]),t.title,t.source].map(key)),lookup=new Map();
   for(const b of t.books||[])for(const [code,label] of Object.entries(books[b].fields))
    lookup.set(norm(code),[code,b,label]);
   catalog.set(t.source,{t,lookup,names});
  }
  return catalog;
 }
 function cohort(variables){
  const result=new Map();
  for(const v of variables){
   if(['manual','collect'].includes(v.mode))continue;
   for(const k of new Set((v.databases||[]).flatMap(n=>sourcing.resolve(n))))result.set(k,(result.get(k)||0)+1);
  }
  return result;
 }
 function named(t,names,db){
  for(let i=0;i<db.length;i++){
   const token=key(db[i]),clean=token.replace(/(?:database|catalog|dataset|api|数据库|数据集)$/,'');
   if(names.has(token)||names.has(clean)||sourcing.resolve(db[i]).includes(t.source))return i+1;
  }
  return 0;
 }
 function admissible(t,scope,years){
  if(match(t.avoid,scope)||t.stop&&!match(t.stop,scope))return false;
  if(t.wave&&!years.some(Boolean)&&t.end<Math.max(...tables.filter(x=>x.wave).map(x=>x.end)))return false;
  return !years.some(y=>y&&(y<(t.start||0)||y>(t.end||9999)));
 }
 function allowed(sid,v,context,years=[]){
  const t=index().get(sid)?.t;
  return !t||admissible(t,context,years)&&meta.compatible(t,meta.dimensions(v,context));
 }
 function rulesFor(t,name,body){
  for(const title of [true,false]){
   for(const [codes,positive,negative,required] of t.rules||[]){
    if(match(positive,title?name:body)&&!match(negative,body)&&(!required||match(required,body)))
     return [codes.split('+'),title];
   }
  }
  return [[],false];
 }
 function declarations(v){
  const body=v.measure;
  let coded=body.match(/(?<![A-Za-z0-9_])(?:[A-Za-z][A-Za-z0-9]*[._][A-Za-z0-9_.]*[A-Za-z0-9])(?![A-Za-z0-9_])/g)||[];
  for(const m of body.matchAll(/(?:元素|element|指标|代码|code)[^0-9]{0,9}([0-9]{3,6})(?![0-9])/gi))coded.push(m[1]);
  if(v.columns?.length)coded=coded.filter(c=>c.split('.').length>=3||/^\d+$/.test(c));
  return dedup([...(v.columns||[]),...coded.filter(x=>norm(x)!==norm(v.name))].filter(Boolean).map(norm));
 }
 function equivalents(k,lookup){
  if(lookup.has(k))return lookup.get(k)[0];
  for(const [name,aliases] of Object.entries(p.aliases)){
   const values=[name,...aliases.map(norm)];
   if(!values.includes(k))continue;
   const options=dedup(values.filter(a=>lookup.has(a)).map(a=>lookup.get(a)[0]));
   if(options.length===1)return options[0];
  }
  return null;
 }
 function expandFields(fields,t,lookup){
  const out=[];
  for(const c of fields){
   const end=t.ranges?.[c];
   if(typeof end==='string'){
    const series=Array.from({length:Number(end.match(/\d+/)[0])},(_,i)=>c.replace(/\d+/,String(i+1)));
    if(series.every(x=>lookup.has(norm(x)))){out.push(...series);continue}
   }
   out.push(c);
  }
  return dedup(out);
 }
 function evidence(t,lookup,fields,missing,body,hit){
  const sid=t.source,info={source:sid,table:t.title,join:t.join,note:t.note||'',status:'unchecked'};
  const parts=fields.map(code=>{
   const [c,b,label]=lookup.get(norm(code)),title=books[b].translations?.[c]||label;
   return {code:c,label:title||c,proof:meta.link(b,c),status:'columns',note:title||'原表列名。核对单位、时期及实际样本。'};
  });
  if(parts.length){
   let code=fields.join(' + ');
   for(const [begin,end] of Object.entries(t.ranges||{})){
    const seq=expandFields([begin],t,lookup);
    if(seq.length>1)code=code.replace(seq.join(' + '),begin+'–'+end);
   }
   Object.assign(info,{status:'columns',code,parts,proof:parts[0].proof});
   for(const field of fields){
    const b=lookup.get(norm(field))[1],template=p.dataLinks[b];
    if(template&&/^[A-Za-z0-9_.-]+$/.test(field)&&!field.includes('..')){
     (info.records??=[]).push({code:field,url:template[0]+field+template[1]});
    }
   }
   if(parts.length===1){
    const b=lookup.get(norm(fields[0]))[1];
    if(meta.kind(b)==='indicator'&&p.links[b])info.url=info.proof;
   }
   if(parts.length===1&&parts[0].label!==fields[0])info.note=parts[0].label+'。'+info.note;
   if(missing.length)Object.assign(info,{status:'incomplete',unmatched:missing,warning:'待核对输入：'+missing.slice(0,3).join('、')});
   const sample=fieldSample.sample(sid,fields);if(sample)info.probe=sample;
  }else if(hit){
   Object.assign(info,{status:'documented',reference:hit.code,proof:hit.proof,note:'目录条目 '+hit.code+' · '+hit.label+'。'+info.note});
   if(hit.kind==='index')info.url=hit.proof;
  }else{
   for(const [pat,ref,note,url] of t.data||[]){
    if(match(pat,body)){Object.assign(info,{status:'documented',table:t.title+' · '+ref,note:note+' '+info.note,proof:url});break}
   }
  }
  return info;
 }
 function collect(v,context,years=[],support=new Map()){
  if(['manual','collect'].includes(v.mode))return [];
  const name=v.name,body=name+' '+v.measure,ids=declarations(v),raw=v.terms||[],db=v.databases||[];
  const [level,freq]=meta.dimensions(v,context),bind=v.role==='id'||generic(name)||match(p.binding,name);
  const terms=[name,...raw,...(v.columns||[])].filter(x=>!generic(x)),anchor=new Map();
  for(const [sid,{t,lookup,names}] of index()){
   if(!admissible(t,context,years)||!meta.compatible(t,[level,freq]))continue;
   const position=named(t,names,db),focus=match(t.match,body),subject=match(t.match,context);
   const exact=ids.some(i=>lookup.has(i)&&!generic(i)&&!/^\d+$/.test(i)&&i.length>=4&&/[._]/.test(i));
   const shared=bind&&support.has(sid);
   if(position||focus||subject||exact||shared)anchor.set(sid,{position,focus,subject,exact,shared});
  }
  if(!anchor.size)return [];
  const labels=new Map(),regional=level==='region'||match(p.unitWords.region,context);
  for(const item of meta.lookup(terms,anchor,years,90)){
   const sid=item.source;
   if(item.score===100&&item.kind!=='index'||!item.label||sourcing.incompatibleField(v,item.code,item.label))continue;
   // Weak similarity belongs in review suggestions, not in the field evidence.
   if(item.kind!=='index'&&item.score<90)continue;
   const value=item.score+(item.kind==='index'&&regional&&/分地区|各地区|各省|省级|regional|NUTS/i.test(item.label)?14:0);
   if(value>=42&&value>(labels.get(sid)?.[0]||0))labels.set(sid,[value,item]);
  }
  const hits=[];
  for(const [sid,{position,focus,subject,exact,shared}] of anchor){
   const {t,lookup}=index().get(sid),[rule,title]=rulesFor(t,name,body);
   let [strength,hit]=labels.get(sid)||[0,null];
   if(hit&&!(focus||subject||shared)&&strength<90){strength=0;hit=null}
   let fields=[],missing=[];
   for(const id of ids){
    const c=equivalents(id,lookup);
    if(!c||meta.kind(lookup.get(norm(c))[1])==='index'){missing.push(id);continue}
    if(/^\d+$/.test(c)&&!position&&!title)continue;
    if(generic(c)&&!(position||bind||title||exact||norm(c)===id&&subject))continue;
    fields.push(c);
   }
   for(const word of fields.length?[]:[name,...raw]){
    const k=norm(word);
    if(lookup.has(k)&&k.length>=3&&!generic(k)&&!/^\d+$/.test(k)&&meta.kind(lookup.get(k)[1])!=='index'&&(position||focus||subject||exact))fields.push(lookup.get(k)[0]);
   }
   fields=fields.filter(code=>!sourcing.incompatibleField(v,code,lookup.get(norm(code))[2]));
   let strong=fields.filter(c=>!generic(c));
   if(!(position||title||strong.length||hit&&(focus||subject)||(shared||bind&&subject)&&fields.length))continue;
   if(!position&&!exact&&!(focus||strong.length||shared||bind&&fields.length&&subject||hit&&strength>=60))continue;
   if(!position&&!exact&&generic(name)&&!shared&&!(fields.length&&subject))continue;
   if(title&&rule.length&&strong.length&&!rule.some(c=>strong.includes(c))){
    const families=new Set(rule.map(c=>meta.kind(lookup.get(norm(c))[1])));
    if(families.has('element')||families.has('indicator')){
     const conflicts=strong.filter(c=>families.has(meta.kind(lookup.get(norm(c))[1])));
     missing.push(...conflicts);fields=fields.filter(c=>!conflicts.includes(c));strong=strong.filter(c=>!conflicts.includes(c));
    }
   }
   let semantic=!strong.length||title&&rule.some(c=>fields.includes(c))?rule:[];
   if(!fields.length&&semantic.length&&!bind&&(!title||!meta.tokens(name.replace(/数量|计数|总额|取值|总计|总量|均值|次数|比例|比率|人数|固定效应|估计|计算|分组|变量/g,'')).size))semantic=[];
   if(!fields.length&&semantic.length&&v.mode==='calculate'&&!bind){
    const pattern=t.rules?.find(r=>r[0]===semantic.join('+')&&match(r[1],name))?.[1];
    const titleHit=pattern&&name.match(new RegExp(pattern,'i'));
    if(titleHit&&!meta.tokens(titleHit[0]).size)semantic=[];
   }
   fields=expandFields(dedup([...semantic,...fields]).slice(0,8),t,lookup)
    .filter(code=>!sourcing.incompatibleField(v,code,lookup.get(norm(code))[2]));
   if(fields.length&&fields.every(generic)&&!bind&&!title&&!position)fields=[];
   if(!fields.length&&!position&&!hit)continue;
   const unknown=dedup(missing),record=evidence(t,lookup,fields,unknown,body,hit);
   const score=(position?Math.max(1,w.source-7*(position-1)):0)
    +(strong.length?w.field+w.otherField*Math.min(3,strong.length-1):0)
    +(title?w.name:0)+(focus||subject?w.context:0)+Math.floor(w.dictionary*strength/100)
    +(shared?w.cohort:0)+(t.level===level?w.level:0)+(t.frequency===freq?w.frequency:0)
    +(fields.length?w.input:0)+(unknown.length&&fields.length?w.incomplete:0);
   hits.push([score,record]);
  }
  return hits.sort((a,b)=>b[0]-a[0]);
 }

 function combine(v,context,years,current,allow,support){
  const entries=new Map();
  for(const [n,it] of collect(v,context,years,support))if(allow(it.source))entries.set(it.source,[n,it]);
  if(current&&!current.alternatives){
   if(current.status!=='gap'||!index().get(current.source)?.t.wave)return current;
   for(const k of entries.keys())if(!index().get(k).t.wave||k===current.source)entries.delete(k);
   if(!entries.size)return current;
  }else if(current){
   for(const [i,x] of (current.bySource||[current]).entries()){
    const sid=x.source;
    if(!allow(sid))continue;
    const [n,m]=entries.get(sid)||[0,null];
    if(m&&(v.columns?.length||v.level||v.frequency)&&['columns','incomplete'].includes(m.status)
      &&!['partial','observed','choose','proxy','extract'].includes(x.status))continue;
    entries.set(sid,[Math.max(n,w.legacy-i),x]);
   }
  }
  if(!entries.size)return current;
  const ordered=[...entries.values()].sort((a,b)=>b[0]-a[0]).map(x=>x[1]);
  return {...(ordered.find(it=>it.source===v.source)||ordered[0]),bySource:ordered,alternatives:true};
 }
 function ordering(v,proofs,ranked){
  let proven=proofs.map(r=>r.source);
  const namedSources=new Set((v.databases||[]).flatMap(n=>sourcing.resolve(n)));
  const supported=proofs.filter(r=>!['unchecked','filtered','gap'].includes(r.status)).map(r=>r.source);
  if(supported.length&&proven.some(k=>index().has(k))){
   proven=proven.filter(k=>supported.includes(k)||k===v.source);
   ranked=ranked.filter(k=>k===v.source);
  }
  const top=index().get(proven.find(k=>index().has(k)))?.t.level;
  if(top){
   if(proven.some(k=>namedSources.has(k)))proven=proven.filter(k=>namedSources.has(k)||!index().has(k)||index().get(k).t.level===top);
   ranked=ranked.filter(k=>namedSources.has(k)||k===v.source);
  }
  const values=dedup([...proven,...ranked]);
  if(values.includes(v.source))values.unshift(...values.splice(values.indexOf(v.source),1));
  return values.slice(0,4);
 }
 function search(query,source,limit=16){
  const term=norm(query);
  if(!term)return [];
  const years=period(term);
  const allow=t=>admissible(t,term,years)&&(!source||source===t.source);
  const eligible=new Set(tables.filter(allow).map(t=>t.source));
  const hits=meta.lookup([term],eligible,years,limit);
  const contains=s=>/^[a-z]{2,5}$/.test(term)?fieldContains(s,term):s.includes(term);
  for(const [sid,{t,lookup}] of index()){
   if(!eligible.has(sid))continue;
   if(hits.length>=limit)break;
   for(const [k,[c,b,title]] of lookup){
    if((contains(k)||contains(norm(title)))&&!hits.some(r=>r.source===sid&&r.code===c)){
     hits.push({source:sid,table:t.title,code:c,book:b,label:title,proof:meta.link(b,c),kind:meta.kind(b),score:0});
     if(hits.length>=limit)break;
    }
   }
  }
  return hits;
 }
 function suggest(query,years=[],allow=()=>true){
  const limits=sourcing.restrictions(query);
  const eligible=new Set(tables.filter(t=>allow(t.source)&&sourcing.permitted(t.source,limits)&&
   allowed(t.source,{name:query,measure:''},query,years)).map(t=>t.source));
  const matches=meta.lookup([query],eligible,years,36),selected=[];
  for(const [sid,{t,lookup}] of index()){
   if(!eligible.has(sid))continue;
   const direct=match(t.match,query);
   const entries=matches.filter(h=>h.source===sid&&h.score>=(direct?34:65));
   if(!direct&&!entries.length)continue;
   const fields=[];
   for(const [codes,pattern,neg,required] of t.rules||[]){
    if(match(pattern,query)&&!match(neg,query)&&(!required||match(required,query)))fields.push(...codes.split('+'));
   }
   fields.push(...entries.slice(0,5).map(x=>x.code));
   const choices=dedup(fields).slice(0,10).map(c=>{
    const [,b,label]=lookup.get(norm(c)),title=books[b].translations?.[c]||label;
    return c+(title?' '+title.slice(0,50):'');
   });
   selected.push([choices.length+(direct?3:0),[sid,t.title,t.join,choices]]);
  }
  for(const src of DB.sources){
   if(src.kind!=='馆藏'||!allow(src.id)||!sourcing.permitted(src.id,limits))continue;
   const named=(DB.routing.aliases[src.id]||[]).some(name=>name.length>=2&&fieldContains(norm(query),norm(name)));
   if(!named)continue;
   const notes=[src.requirement?.text,...(src.notes||[]).map(n=>n[0]),'具体表名、字段和个人导出权限待核。'].filter(Boolean);
   selected.push([20,[src.id,src.name,src.status,notes]]);
  }
  return selected.sort((a,b)=>b[0]-a[0]).slice(0,6).map(x=>x[1]);
 }
 function reviewOptions(v,records,years){
  const out=[],terms=[v.name,...(v.terms||[])].filter(s=>!generic(s));
  for(const r of records.slice(0,3)){
   const sid=r.source;
   if(!index().has(sid))continue;
   const definitions=(r.parts||[]).filter(q=>q.code&&q.label&&q.code!==q.label).slice(0,8).map(q=>[q.code,q.label]);
   const seen=new Set(definitions.map(a=>a[0]));
   const related=terms.length?meta.lookup(terms,new Set([sid]),years,10)
    .filter(z=>!seen.has(z.code)&&z.score>=34).slice(0,4).map(z=>[z.code,z.label]):[];
   if(definitions.length||related.length)out.push({source:sid,definitions,related});
  }
  return out;
 }
 return {collect,combine,search,generic,suggest,allowed,cohort,ordering,reviewOptions};
})();
