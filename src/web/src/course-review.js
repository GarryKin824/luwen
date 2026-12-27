/* The first request is plain text. Local checks never turn a model claim into a data receipt. */
const courseReview=(()=>{
 const spec=DB.courseReview,system=spec.audit.join('\n');
 const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const arr=x=>Array.isArray(x)?x:[];
 const norm=x=>String(x||'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
 const anchor=x=>norm(x).replace(/[\s*`_#]/g,'');
 const text=x=>typeof x==='string'?courseIntake.student(courseIntake.scrub(x)):'';
 // Translate protocol labels only in generated notices, never in the user's
 // instructions, the draft, column names, or an English title.
 const notice=value=>{
   const s=text(value);
   if(!/[\u4e00-\u9fff]/u.test(s))return s;
   return s.replace(/\b[A-Za-z]+\b/g,key=>Object.hasOwn(spec.noticeLabels,key)?spec.noticeLabels[key]:key);
 };
 const positive=(s,q)=>{
   const t=anchor(q);
   if(/^(?:[1-9]\d?|[一二两三四五六七八九十]+)(?:个人|人|天|分钟)$/.test(t))
     return new RegExp('(?:^|[^0-9一二三四五六七八九十])'+t+'(?!次)').test(anchor(s));
   return [...t].length>=4&&anchor(s).includes(t);
 };
 const use=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,text(obj?.[k])]));
 const safeCopy=raw=>String(raw||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim();
 function parameters(p){
   const {mode,members=null,days=null,minutes=null}=p;
   for(const [k,v]of Object.entries({members,days,minutes})){
     if(v===null)continue;
     const [lo,hi]=courseCore.bounds[k];
     if(!Number.isInteger(v)||v<lo||v>hi)throw Error('请先核对人数、天数和汇报时长。');
   }
   if(mode!=='auto'&&!Object.hasOwn(DB.course.modes,mode))throw Error('请核对作业类型。');
   return {mode,members,days,minutes};
 }
 function question(brief,p,direction=''){
   const v=parameters(p);
   const given=[];
   if(v.members!==null)given.push(v.members+'人');
   if(v.days!==null)given.push(v.days+'天');
   if(v.minutes!==null)given.push(v.minutes?'汇报'+v.minutes+'分钟':'无需汇报');
   return [brief.trim(),direction.trim()?'自己的想法：'+direction.trim():'',spec.prepare,
    given.length?'可用条件：'+given.join('，')+'。':''].filter(Boolean).join('\n');
 }
 // The second turn is ordinary chat. Preserve all whitespace in a clean reply.
 function transcript(raw){
   return safeCopy(raw).split('\n').map(line=>{
     const masked=courseIntake.scrub(line);
     return masked===line.trim()?line:masked;
   }).join('\n');
 }
 function followupInput(brief,draft){
   return JSON.stringify({brief:brief.trim(),draft:transcript(draft)});
 }
 function conversation(input){
   const row=JSON.parse(input);
   if(typeof row?.brief!=='string'||!row.brief.trim()||typeof row.draft!=='string'||!row.draft.trim()||
      row.brief.length>32000||row.draft.length>64000||!row.brief.includes(spec.prepare))throw Error('原方案过长或内容不全，请先核对。');
   return [{role:'user',content:row.brief},{role:'assistant',content:row.draft},{role:'user',content:spec.followup}];
 }
 function request(brief,params,draft,direction='',feedback=''){
   const {members,days,minutes}=parameters(params);
   return JSON.stringify({brief:courseIntake.privateText(brief),direction:courseIntake.privateText(direction),
     availability:Object.fromEntries(Object.entries({members,days,minutes}).filter(([,v])=>v!=null)),draft:courseIntake.privateText(draft),
     ...(feedback?{feedback:courseIntake.privateText(feedback)}:{})});
 }
  // Ignore framing chatter but never evaluate model output as executable code.
 function decode(reply){
   if(isObject(reply))return reply;
   const bad=()=>Error('核对结果暂时无法读取，首稿已保留。');
   if(typeof reply!=='string'||reply.length>320000)throw bad();
   const v=reply.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'');
   for(const candidate of [v,v.slice(v.indexOf('{'),v.lastIndexOf('}')+1)]){
     try{const obj=JSON.parse(candidate);if(isObject(obj))return obj}catch{}
   }
   throw bad();
 }
 function schedule(items,p,notes=[]){
   const {members,days}=parameters(p),tasks=[];
   const valid=n=>Number.isInteger(n)&&n>=1&&n<=(days??courseCore.bounds.days[1]);
   let incomplete=false;
   for(const [i,t]of arr(items).slice(0,100).entries()){
     if(!isObject(t)||(!text(t.work)&&!text(t.output))){incomplete=true;continue}
     // Accept old start/day. Never treat a short end value as a start, or
     // silently decide whether it meant an inclusive end or a duration.
     const a=Object.hasOwn(t,'startDay')?t.startDay:t.start;
     const b=Object.hasOwn(t,'endDay')?t.endDay:t.day;
     const start=valid(a)?a:null;
     const day=valid(b)&&(start===null||b>=start)?b:null;
     const people=[...new Set(arr(t.people).filter(n=>Number.isInteger(n)&&n>=1&&n<=(members??courseCore.bounds.members[1])))].sort((a,b)=>a-b);
     if(start===null||day===null||!people.length||people.length!==arr(t.people).length||!text(t.work)||!text(t.output))incomplete=true;
     tasks.push({name:text(t.name)||'任务 '+(i+1),start,day,people,work:text(t.work),output:text(t.output)});
   }
   if(tasks.every(t=>t.start!==null))tasks.sort((a,b)=>a.start-b.start);
   const assigned=new Set(tasks.flatMap(t=>t.people));
   if(!tasks.length)notes.push('未收到可执行的分工，请补充任务。');
   else if(members!==null&&assigned.size!==members)notes.push('分工未覆盖所有人，请确认剩余组员的任务。');
   if(arr(items).length>100)notes.push('只列前 100 项任务，请对照首稿。');
   if(incomplete)notes.push('分工有日期冲突或缺项，请在安排中补齐后再交接。');
   return tasks;
 }
 // A date in prose may identify a prerequisite. Only compare an explicit duration
 // in the work instruction with the inclusive schedule. Never change either date.
 function timing(tasks){
   const notes=[];
   for(const t of tasks){
     if(t.start===null||t.day===null)continue;
     const span=t.day-t.start+1;
     const duration=t.work.match(/(?:^|[，,。；;：:\n])\s*(?:须持续|至少用|至少需要|需持续|连续|持续)\s*([0-9]{1,3})\s*(?:个工作日|天)/u);
     if(duration&&+duration[1]>span)notes.push(t.name+'的说明中有 '+Number(duration[1])+' 天的工期，超出排期的 '+span+' 天，请核对日期。');
   }
   return notes;
 }
 // Look up explicit source names only. A catalog hit is not a field match.
 const latin=/^[a-z0-9][a-z0-9+ .:_/-]*$/;
 function explicit(alias,where,exact=''){
   const a=norm(alias);if(!a)return false;
   if(exact===a)return true;
   if([...a].length<3||!where.includes(a))return false;
   if(latin.test(a)){
     const escaped=a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
     return new RegExp('(^|[^a-z0-9])'+escaped+'(?=$|[^a-z0-9])').test(where);
   }
   return /[\u3400-\u9fff]/.test(a)&&where.includes(a);
 }
 function evidence(m,days){
   const {tables,books,samples,aliases}=DB.routing;
    const claimed=new Set(DB.sources.filter(s=>s.kind==='馆藏').flatMap(s=>arr(aliases[s.id])).map(norm));
   const source=norm(m.source);
   const raw=[m.source,m.name,...(['campus','publication'].includes(m.kind)?[m.lead]:[])].join(' ').normalize('NFKC');
    const w=norm(raw);
    const marked=new Set(raw.split(/[^a-zA-Z0-9]+/).filter(t=>(t.match(/[A-Z]/g)||[]).length>=2).map(norm));
   const allow=!['collect','make'].includes(m.kind);
   const rating=alias=>{
     const x=norm(alias);
     if(!x||!allow)return 0;
     if(x===source||x===norm(m.name))return 4;
     if(/^[a-z]+$/.test(x)&&!marked.has(x))return 0;
      if(explicit(x,source))return 3;
     if(explicit(x,w))return 1;
     return 0;
   };
   const ranking=[];
   if(allow)for(const src of DB.sources){
     if(src.kind!=='馆藏')continue;
     const names=[src.name,src.full,...arr(aliases[src.id]),...arr(src.tags).filter(t=>/^[A-Z]{3,}$/.test(t)&&!claimed.has(norm(t)))];
     const grade=Math.max(0,...names.map(rating));
     if(grade)ranking.push([grade,src.id]);
   }
   ranking.sort((a,b)=>b[0]-a[0]||String(a[1]).localeCompare(String(b[1])));
   const campus=courseCore.campus(ranking.slice(0,4).map(x=>x[1]),days??1);
   if(days==null)for(const hit of campus){
     hit.due=null;
     if(hit.status==='试用'&&hit.access!=='expired')hit.access='unknown';
   }
   let matched=allow?tables.map(t=>[t,Math.max(0,...[t.source,t.title,...arr(t.aliases),...arr(aliases[t.source])].map(rating))])
     .filter(x=>x[1]).sort((a,b)=>b[1]-a[1]||a[0].source.localeCompare(b[0].source)).map(x=>x[0]):[];
   const exact=matched.filter(t=>[t.source,t.title,...arr(t.aliases),...arr(aliases[t.source])].some(a=>source&&norm(a)===source));
    if(exact.length)matched=exact;
    const registry=matched.map(t=>({source:t.source,title:t.title,url:DB.sources.find(x=>x.id===t.source)?.url||'',note:t.note||''}));
   const fields=m.fields.map(f=>{
     const matches=[],col=f.column;
     if(col)for(const t of matched){
       for(const id of arr(t.books)){
         const b=books[id];
         if(!b?.fields||!Object.hasOwn(b.fields,col))continue;
         const sample=samples[t.source];
         const found={source:t.source,title:t.title,column:col,label:b.fields[col]||'',kind:DB.verifySpec.kinds[id]||'field',url:b.url+(id==='nbs'?col:''),date:b.date||''};
         if(sample?.counts&&Object.hasOwn(sample.counts,col))found.sample={filled:sample.counts[col],rows:sample.rows,date:sample.date,url:sample.url,label:sample.label};
         matches.push(found);
       }
     }
     const count=new Set(matches.map(x=>x.source)).size;
     return {name:f.name,column:col,status:!col?'unspecified':!count?'unverified':count>1?'ambiguous':'dictionary',matches};
   });
   return {campus,registry,fields};
 }
 function originalBrief(brief,p){
   const lines=String(brief||'').trim().split(/\r?\n/);
   const suffix=/^(?:作业类型|可用条件)：/.test(lines.at(-1))?2:1;
   if([spec.prepare,...(spec.previousPrepare||[])].includes(lines.at(-suffix))){
     lines.splice(-suffix);
     if(/^(?:已有方向|自己的想法)：/.test(lines.at(-1)||''))lines.pop();
   }
   return lines.join('\n');
 }
 function assess({brief,params,draft,review,sourceBrief=originalBrief(brief,params)}){
   const p=parameters(params),obj=decode(review);
   const warnings=[],anchors=[];
   if(!['requirements','materials','tasks'].some(key=>arr(obj[key]).some(isObject)))throw Error('没有读到核对明细，首稿已保留。');
   const requirements=[];
   for(const r of arr(obj.requirements).slice(0,120)){
     const rule=text(r?.rule),fix=text(r?.fix);
     if(!rule)continue;
     const q=positive(sourceBrief,r.quote)?text(r.quote):'',proof=positive(draft,r.proof)?text(r.proof):'';
     requirements.push({rule,fix,status:q?(fix?'amend':proof?'linked':'open'):'open'});
     anchors.push({quote:q,proof});
   }
   if(!requirements.length)warnings.push('未能逐项提取作业要求，请对照原文。');
   const materials=[];
   for(const it of arr(obj.materials).slice(0,60)){
      if(!isObject(it)||!text(it.name)&&!text(it.source))continue;
      const m=use(it,['name','source','lead','scope','test','backup']);m.name=m.name||m.source;
      m.kind=Object.hasOwn(spec.kinds,it.kind)?it.kind:'course';
      m.fields=arr(it.fields).slice(0,160).map(f=>use(f,['name','column','unit'])).filter(f=>f.name||f.column).map(f=>({...f,name:f.name||f.column}));
      if(m.fields.length!==arr(it.fields).length)warnings.push(m.name+'有字段说明不完整，请查看首稿。');
      materials.push(m);
   }
   if(!materials.length)warnings.push('未能提取材料清单，请检查首稿中的出处。');
   if(arr(obj.requirements).length!==requirements.length||arr(obj.materials).length!==materials.length)warnings.push('部分条目无法解析，请对照首稿。');
   const tasks=schedule(obj.tasks,p,warnings);
   warnings.push(...timing(tasks));
    if(arr(obj.alerts).length>40)warnings.push('只列前 40 条提醒，请对照首稿。');
    const alerts=arr(obj.alerts).map(notice).filter(Boolean).slice(0,40);
   const front=use(obj,['title','first','pass','fallback']);
   front.title=front.title||'课程作业';
   if(!front.first||!front.pass)warnings.push('先定好试做步骤和通过条件，再扩大工作量。');
   if(!front.fallback)warnings.push('缺少受阻时的备选，请确认是否需要向老师说明。');
   return {version:spec.version,params:p,...front,requirements,materials,tasks,alerts,anchors,
     warnings:[...new Set(warnings)],samples:[],evidence:materials.map(m=>evidence(m,p.days))};
 }
 return {spec,system,parameters,question,request,conversation,followupInput,followup:spec.followup,safeCopy,decode,schedule,timing,evidence,assess,positive};
})();

