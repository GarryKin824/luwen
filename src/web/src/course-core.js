/* Course constraints and data verification. No model-generated evidence is accepted by this layer. */
const courseCore=(()=>{
 const {fields,topics,modes,library,sources,weights}=DB.course;
 const own=(o,k)=>Object.hasOwn(o,k);
 const bounds={members:[1,10],minutes:[0,180],days:[1,180],minimum:[0,9999999],start:[1800,2200],end:[1800,2200]};
 function numbers(p){
   for(const [k,[lo,hi]] of Object.entries(bounds))if(own(p,k)&&(!Number.isInteger(p[k])||p[k]<lo||p[k]>hi))throw Error('请检查人数、天数、年份和时长。');
   if(p.start>p.end)throw Error('起始年份不能晚于结束年份。');
 }
 function measure(q,ev){
   if(ev.blocked.length)return null;
   const op=q.metric,rows=ev.rows.filter(r=>!r.includes(null));
   if(['delta','pct','parallel'].includes(op)){
     const byId=new Map();
     for(const [y,id,...v] of rows){if(!byId.has(id))byId.set(id,new Map());byId.get(id).set(y,v)}
     const result=[];
     for(const [id,vals] of byId){
       if(vals.size!==ev.end-ev.start+1)continue;
       const a=vals.get(ev.start),b=vals.get(ev.end);
       if(op==='delta')result.push([id,b[0]-a[0]]);
       else if(a[0]!==0&&!(op==='parallel'&&a[1]===0))result.push([id,...a.slice(0,op==='parallel'?2:1).map((x,i)=>(b[i]/x-1)*100)]);
     }
     return result.sort((a,b)=>b[1]-a[1]);
   }
   if(op==='peaks')return ev.fields.map((f,i)=>{const top=Math.max(...rows.map(r=>r[i+2]));return [f.label,top,rows.filter(r=>r[i+2]===top).map(r=>r[1])]});
   if(op==='below')return ev.fields.map((f,i)=>[f.label,rows.filter(r=>r[i+2]<100).length]);
   if(['ratio','share'].includes(op))return rows.filter(r=>r[2]!==0).map(r=>[r[0],r[1]/r[2]*(op==='share'?100:q.factor)]);
   throw Error('不支持的指标。');
 }
 function evidence(topic,start,end,minimum=0,field_ids){
   const q=field_ids?fieldView(field_ids):topics[topic], fs=q.fields.map(k=>fields[k]),main=fs[0];
   start??=Math.min(...main.rows.map(r=>r[0]));
   end??=Math.max(...main.rows.map(r=>r[0]));
   const meta=[],sets=[],keys=new Map(),used={};
   for(const f of fs){
     if(f.grain!==main.grain||JSON.stringify(f.keys)!==JSON.stringify(main.keys))throw Error('对象或粒度不一致。');
     const ix=new Map();let filled=0;
     for(const r of f.rows){
       if(r[0]<start||r[0]>end)continue;
       const key=r.slice(0,-1),id=JSON.stringify(key);
       if(ix.has(id))throw Error('存在重复键。');
       keys.set(id,key);ix.set(id,r.at(-1));
       if(r.at(-1)!==null)filled++;
     }
     sets.push(ix);meta.push({label:f.label,unit:f.unit,source:f.source,filled});used[f.source]=sources[f.source];
   }
   const missing=[],groups=new Map(),years=new Set();let complete=0;
   const rows=[...keys.entries()].sort(([,a],[,b])=>a[0]-b[0]||(a[1]<b[1]?-1:a[1]>b[1]?1:0)).map(([id,key])=>{
     const vals=sets.map(d=>d.get(id)??null);
     if(vals.includes(null))missing.push({key,fields:meta.filter((_,i)=>vals[i]===null).map(f=>f.label)});
     else{complete++;years.add(key[0]);if(key.length===2)groups.set(key[1],(groups.get(key[1])||0)+1)}
     return [...key,...vals];
   });
   const balanced=[...groups.values()].filter(n=>n===end-start+1).length;
   const gaps=Array.from({length:end-start+1},(_,i)=>i+start).filter(y=>!years.has(y));
   const blocked=[];
   if(!complete)blocked.push('no_records');
   if(gaps.length)blocked.push('years');
   if(q.metric!=='custom'&&(['peaks','below'].includes(q.metric)?complete<2:start===end))blocked.push('contrast');
   if(q.metric!=='custom'&&main.keys.length===2&&balanced<2)blocked.push('groups');
   if(complete<minimum)blocked.push('minimum');
   const ev={title:q.title,keys:main.keys,scope:main.grain,start,end,columns:[...main.keys,...fs.map(f=>f.label+'（'+f.unit+'）')],fields:meta,records:rows.length,complete,balanced,missing,gaps,blocked,sources:used,publisher:DB.course.title,rows,chart:q.chart,caution:q.caution,change:blocked.includes('contrast')?q.reduce:q.fallback};
   ev.values=q.metric==='custom'?null:measure(q,ev);return ev;
 }


 function fieldView(ids){
   if(!Array.isArray(ids)||ids.length<1||ids.length>5||ids.some(x=>typeof x!=='string'||!own(fields,x))||new Set(ids).size!==ids.length)throw Error('请选 1 到 5 个互不重复的原表字段。');
   return {title:'自选字段',fields:ids,main:ids[0],metric:'custom',
     chart:'先按研究对象和时间逐项核对。用一行原值试算目标指标，再检查分母、单位与缺失。',
     caution:'只核对所选原表和共同记录。指标能否代表研究概念、是否满足作业要求，仍需自行确认。',
     fallback:'先核对所选时间和共同键，必要时补另一份符合相同口径的材料。'};
 }
 function libraryMatches(raw){
   const norm=x=>String(x).normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
   const q=norm(raw);if(!q||q.length>240)return [];
   const words=q.split(' '),token=/^[a-z0-9]+$/;
   const found=[];
   for(const s of DB.sources){
     if(s.kind!=='馆藏')continue;
     const parts=[s.id,s.name,s.full||'',...(s.tags||[])].map(norm);
     const title=parts.join(' '),extra=[title,norm(s.subject),norm(s.scope)].join(' ');
     const fits=text=>words.every(t=>token.test(t)?text.split(/[^a-z0-9]+/).includes(t):text.includes(t));
     const score=parts.slice(0,3).includes(q)?4:parts.includes(q)?3:fits(title)?2:fits(extra)?1:0;
     if(score)found.push({s,score});
   }
   return found.sort((a,b)=>b.score-a.score||a.s.id.localeCompare(b.s.id)).map(x=>x.s);
 }

 function campus(resources,days,day=new Date()){
   if(!resources?.length)return [];
   if(!Array.isArray(resources)||resources.length>4||new Set(resources).size!==resources.length)throw Error('可选 1 到 4 个不同的馆藏入口。');
   function label(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
   const planned=new Date(day.getTime());planned.setDate(planned.getDate()+days-1);
   const due=label(planned),today=label(day);
   return resources.map(id=>{
     const s=DB.sources.find(s=>s.kind==='馆藏'&&s.id===id);
     if(!s)throw Error('请选用馆方目录中的编号。');
     const until=s.until||'';
     const access=s.status!=='试用'?'listed':!until?'unknown':until<today?'expired':until<due?'early':until===due?'same_day':'through';
     return {id,name:s.name,url:s.url,status:s.status,until,due,access,requirement:s.requirement||null,cautions:(s.notes||[]).map(n=>n[0])};
   });
 }

 function plan(params){
   const p={mode:'data',members:4,days:7,minutes:0,material:'unknown',minimum:0,...params};
   numbers(p);
   if(Object.keys(p).some(k=>!own(bounds,k)&&!['topic','mode','material','resources','field_ids'].includes(k))||!own(modes,p.mode)||!['unknown','ready','blocked'].includes(p.material))throw Error('请确认任务与材料状态。');
   if(own(p,'topic')&&(!own(topics,p.topic)||p.mode!=='data'||p.material!=='unknown'))throw Error('请确认所选样本和方式。');
   if(own(p,'field_ids')){
     if(own(p,'topic')||p.mode!=='data'||p.material!=='unknown')throw Error('只能选择固定样本或自选同一粒度的字段。');
     fieldView(p.field_ids);
   }
   if(!p.topic&&!p.field_ids&&(own(p,'start')||own(p,'end'))||p.minimum&&p.mode!=='data')throw Error('请确认年份和样本要求。');
   const v=modes[p.mode],ev=p.topic||p.field_ids?evidence(p.topic,p.start,p.end,p.minimum,p.field_ids):null;
   if(ev){p.start=ev.start;p.end=ev.end}
   const state=ev?(ev.blocked.length?'gap':(p.field_ids?'fields_checked':'table_checked')):({unknown:'unverified',ready:'user_reported',blocked:'gap'})[p.material];
   const tasks=v.steps.map(([name,work],i)=>{
     const people=Array.from({length:p.members},(_,n)=>n+1).filter(n=>(n-1)%v.steps.length===i);
     if(!people.length)people.push(1+i%p.members);
     return {day:1+Math.floor((p.days-1)*i/(v.steps.length-1)),people,name,work};
   });
   if(ev){
     tasks[1].work='查表 '+Object.keys(ev.sources).join('、')+'，按'+ev.keys.join('和')+'核对'+ev.fields.map(f=>f.label).join('、')+'。';
     tasks[2].work=ev.blocked.length?'把样本缺口和补充办法交给组员核实，先不作比较。':ev.chart;
     tasks[3].work='回到原表复算一组数字。'+ev.caution;
   }
   let prev=0,tot=weights.reduce((a,b)=>a+b,0);
   const slides=p.minutes?v.slides.map((label,i)=>{
     const unit=p.minutes>=4?30:p.minutes>=2?15:5;
     const cut=unit*Math.round(p.minutes*60/unit*weights.slice(0,i+1).reduce((a,b)=>a+b,0)/tot);
     const seconds=cut-prev;prev=cut;return {label,seconds};
   }):[];
   return {version:DB.course.version,params:p,state,evidence:ev,campus:campus(p.resources||[],p.days),need:v.requires,check:v.check,backup:v.backup,template:v.cols,library_entries:ev?[]:v.lib.map(k=>library[k]),tasks,slides};
 }
 function audit({tables,minimum=0,start,end},onGap){
   if(!Array.isArray(tables)||tables.length<1||tables.length>2)throw Error('需要一到两张表。');
   if((start===undefined)!==(end===undefined))throw Error('请同时填写起止年份。');
   numbers(start===undefined?{minimum}:{minimum,start,end});
   if(new Set(tables.map(t=>t.keys.length)).size!==1)throw Error('两张表的键数量不一致。');
   const stats=[],full=[],all=[],yearIds=[],duplicates=[];
   const hidden=/[\t\n\r\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
   const emptyCell=x=>/^(?:|na|n\/a|nan|null|#n\/a|缺失|…|\.\.\.|—|--|\.)$/i.test(x)||x.split('').every(c=>hidden.test(c)||!c.trim());
   const isReal=x=>/^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(x)&&Number.isFinite(Number(x));
   for(const t of tables){
     const {columns,keys,fields:fs,numeric=[],rows,year}=t, chosen=keys.concat(fs);
     if(!columns.length||keys.length<1||keys.length>4||!fs.length||new Set(columns).size!==columns.length||columns.some(k=>!k.trim())||chosen.some(k=>!columns.includes(k))||new Set(chosen).size!==chosen.length||numeric.some(x=>!fs.includes(x)))throw Error('每表分别选合并键和至少一个检查字段，不能重复。');
     if((start!==undefined||year!==undefined)&&!keys.includes(year))throw Error('按年核对时，两张表的键都需含年份。');
     if(year)yearIds.push(keys.indexOf(year));
     const ids=keys.map(k=>columns.indexOf(k)),idxs=fs.map(k=>columns.indexOf(k)),counts=new Map(),valid=new Set();
     const incomplete=fs.map(()=>0),invalid=fs.map(()=>0);
     let badKey=0,outside=0;
     for(const r of rows){
       if(r.length!==columns.length)throw Error('列数不一致。');
       const k=ids.map(i=>String(r[i]).trim());
       if(k.some(c=>emptyCell(c)||hidden.test(c))){badKey++;continue}
       if(year){
         const y=k[keys.indexOf(year)];
         if(!/^[1-9][0-9]{3}$/.test(y)){badKey++;continue}
         if(start!==undefined&&(+y<start||+y>end)){outside++;continue}
       }
       const id=JSON.stringify(k);
       counts.set(id,1+(counts.get(id)||0));
       let ok=true;
       idxs.forEach((ix,j)=>{
         const x=String(r[ix]).trim();
         if(emptyCell(x)){incomplete[j]++;ok=false}
         else if(numeric.includes(fs[j])&&!isReal(x)){invalid[j]++;ok=false}
       });
       if(ok)valid.add(id);
     }
     let duplicateKeys=0;
     const repeated=new Set();
     for(const [k,n] of counts)if(n>1){duplicateKeys++;valid.delete(k);if(onGap)repeated.add(k)}
     duplicates.push(repeated);
     stats.push({rows:rows.length,badKey,outside,duplicateKeys,incomplete,invalid,unique:counts.size-duplicateKeys,complete:valid.size});
     full.push(valid);all.push(new Set(counts.keys()));
   }
   if(yearIds.length&&yearIds.length!==tables.length)throw Error('两张表需同时选择年份列，或都留空。');
   if(new Set(yearIds).size>1)throw Error('两表的年份键位置必须一致。');
   const intersection=a=>[...a[0]].filter(x=>a.every(s=>s.has(x)));
   const common=intersection(full),commonKeys=intersection(all).length;
   // Local review is opt-in. Raw identifiers never become report fields.
   if(typeof onGap==='function'&&tables.length===2){
     const report=k=>{
       const issues=[];
       for(let i=0;i<2;i++){
         const label=i?'第二张':'第一张';
         if(!all[i].has(k))issues.push(label+'缺行');
         else if(duplicates[i].has(k))issues.push(label+'键重复');
         else if(!full[i].has(k))issues.push(label+'缺值或格式不符');
       }
       if(issues.length)onGap(k,issues);
     };
     for(const k of all[0])report(k);
     for(const k of all[1])if(!all[0].has(k))report(k);
   }
   const years=start===undefined?new Set():new Set(common.map(k=>+JSON.parse(k)[yearIds[0]]));
   const gaps=start===undefined?[]:Array.from({length:end-start+1},(_,i)=>i+start).filter(y=>!years.has(y));
   const blocked=[];
   if(stats.some(x=>x.badKey))blocked.push('keys');
   if(stats.some(x=>x.duplicateKeys))blocked.push('duplicates');
   if(!common.length)blocked.push('no_records');
   if(gaps.length)blocked.push('years');
   if(common.length<minimum)blocked.push('minimum');
   return {tables:stats,commonKeys,complete:common.length,gaps,blocked,unmatched:all.map(t=>t.size-commonKeys)};
 }
 return {plan,audit,bounds,campus,libraryMatches};
})();

