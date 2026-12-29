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
 // Split only complete lists of individual actions. Shared instructions after
 // the last action still apply to every member. Keep a common deliverable intact.
 function individualSteps(t,roles){
   const pieces=t.work.split(/[，,；;、\n]/).map(s=>s.trim()).filter(Boolean);
   const actions=pieces.slice(0,roles.length),outputs=t.output.split(/[、，,；;]/).map(s=>s.trim());
   const labels=actions.map(s=>s.match(/^(?:组员|成员|队员)?\s*([A-J]|一人|1人)\s*[：:]?\s*(?=负责|摘录|核|复核|校对|整理|记录|收集|查|撰写|写|计算|算|做|绘|制|起草|汇总|分析|讲|提交|交给|检查|设计|调研|采访|填写|填表)/u)?.[1]);
   const propose=labels.every(r=>r==='一人'||r==='1人');
   if(actions.length!==roles.length||(!propose&&!roles.every(r=>labels.includes(r)))||
      pieces.slice(roles.length).some(s=>/^(?:组员|成员|队员)?\s*(?:[A-J]|一人|1人)/.test(s)))return;
   return actions.map((a,i)=>{
     const action=propose?a.replace(/^(?:一人|1人)\s*[：:]?\s*/,''):a;
     const work=[action,...pieces.slice(roles.length)].join('，');
     // The table verifier can replace a transcription instruction. Retain
     // its volume/year range on the deliverable, without equating the two.
     const range=a.match(/\d{4}\s*[-—–~至到]\s*\d{4}\s*(?:年卷|卷|年)/)?.[0];
     const output=propose&&outputs.length===roles.length&&outputs.every(Boolean)?outputs[i]:
       range&&!t.output.includes(range)?t.output+'（'+range+'）':t.output;
     return {...t,people:[propose?i+1:roles.indexOf(labels[i])+1],work:(propose?'建议主责（可调整）：':'')+work,output};
   });
 }
 const refs=spec.taskReferences,customRoles=new RegExp(refs.custom);
 // A role must be named in the plan and be the subject of a task action.
 // Keep real column names, experiment labels and custom rosters intact.
 function taskReferences(tasks,members,context,materials){
   const roles=new Map();
   if(members>1&&!customRoles.test(context)){
     for(const [,a,b] of context.matchAll(new RegExp(refs.roster,'g'))){
       const key=a||b,n=key.charCodeAt(0)-64;
       if(n<=members)roles.set(key,n);
     }
   }
   const columns=materials.some(m=>m.fields.some(f=>[f.name,f.column].some(v=>/^(?:first|pass)$/i.test(v))));
   const actor=new RegExp(refs.actor,'g'),pilot=new RegExp(refs.pilot,'g');
   for(const t of tasks)for(const k of ['work','output']){
     if(!columns)t[k]=t[k].replace(pilot,'$1试做建议和通过条件');
     if(roles.size)t[k]=t[k].replace(actor,(raw,before,group)=>{
       const keys=group.match(/[A-J]/g);
       return keys.every(r=>roles.has(r))?before+'组员 '+keys.map(r=>roles.get(r)).join('、')+' ':raw;
     });
   }
 }
 // Run only on a fresh review, never on a saved schedule or manual edit.
 function reconcileOwners(tasks,members,draft,notes){
   if(!(members>1)||!draft||!tasks.length)return;
   const roles=Array.from({length:members},(_,i)=>String.fromCharCode(65+i));
   const custom=customRoles.test(draft);
   const all=tasks.length>1&&tasks.every(t=>t.people.length===members);
   if(!custom){
     let next=0,letters=false;
     const rows=tasks.flatMap(t=>{
       if(t.people.length!==members||/(?:全组|全员|共同|一起|每人|人人|各自|人各|试讲|排练|彩排|碰头|集体)/.test(t.name+t.work))return [t];
       const split=individualSteps(t,roles);
       if(split&&(all||!split[0].work.startsWith('建议主责'))){
         if(!split[0].work.startsWith('建议主责'))letters=true;
         return split;
       }
       if(!all||/(?:[A-J](?![A-Za-z])|组员|成员|队员|一人|1人|负责人|组长|互核|互审|互换|交叉|讨论|分头|待分配|待定)/.test(t.name+t.work))return [t];
       return [{...t,people:[next++%members+1],work:'建议主责（可调整）：'+t.work}];
     });
     if(rows.length<=100){
       tasks.splice(0,tasks.length,...rows);
       if(letters)notes.push('分工按'+roles.join('、')+'依次对应组员 1 至 '+members+' 拟排，请核对。');
     }
   }
   // Letters in alternatives, treatment arms and chart names are not people.
   const names=tasks.map(t=>{
     if(/全组|全员|共同|一起|每人|人人|集体/.test(t.name+t.work))return;
     return t.name.match(/^(?:队长|队员|组长|组员|成员|同学)?\s*([A-J])(?![A-Za-z0-9]|\s*[组类区站点方案超])/u)?.[1]||
       t.work.match(/^(?:队长|队员|组长|组员|成员|同学)?\s*([A-J])\s*(?:负责|主责|牵头)(?!.*[，,、；;]\s*[A-J])/u)?.[1];
   });
   if(!roles.every(r=>names.includes(r)&&new RegExp('(?:队长|队员|组长|组员|成员|同学)\\s*'+r+'(?![A-Za-z])|(?:^|[^A-Za-z])'+r+'\\s*(?:同学|负责|担任|队长|组长)','u').test(draft)))return;
   const tagged=tasks.filter((_,i)=>roles.includes(names[i]));
   if(!tagged.every(t=>t.people.length===members)&&
      (!tagged.every(t=>t.people.length===1)||new Set(tagged.flatMap(t=>t.people)).size!==1))return;
   if(custom){
     notes.push('分工中角色与编号重复，请按已约定的编号核对每项交付。');return;
   }
   tasks.forEach((t,i)=>{if(roles.includes(names[i]))t.people=[roles.indexOf(names[i])+1]});
   notes.push('分工按'+roles.join('、')+'依次对应组员 1 至 '+members+' 拟排，请核对。');
 }
 function schedule(items,p,notes=[],draft=''){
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
   reconcileOwners(tasks,members,draft,notes);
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
 function survey(m){
   const name=norm([m.source,m.name].join(' ')),p=arr(DB.verifySpec.surveys).find(x=>new RegExp(x.match,'i').test(name));
   if(!p)return;
   const yearList=s=>[...new Set(s.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g)||[])];
   const scope=norm(m.scope).split(/[;。]|(?:若|备选|改用|替代|fallback)/i)[0];
   const years=yearList(name+' '+scope);
   const source=years.length===1&&!new RegExp(p.exclude,'i').test(name+' '+scope)?p.years[years[0]]:'';
   const table=source&&[...DB.routing.tables,...arr(DB.verifySpec.supplement)].find(t=>t.source===source);
   const id=table?.books?.[0],book=DB.verifySpec.supplementBooks?.[id]||DB.routing.books[id];
   return {source,table,book,pattern:p.item};
 }
 function agrees(book,code,name){
   const rules=Object.entries(book?.concepts||{});
   const named=rules.filter(([pattern])=>new RegExp(pattern,'i').test(name));
   return !named.length||named.some(([,fields])=>fields.includes(code))||!rules.some(([,fields])=>fields.includes(code));
 }
 // Never turn an unverified questionnaire prefix into a selection instruction.
 function checkItems(materials,front,tasks,warnings){
   const scoped=materials.map(m=>[m,survey(m)]).filter(([,s])=>s);
   if(!scoped.length)return;
   let dropped=false;
   const clean=(value,which,name='')=>value.replace(new RegExp(which.pattern,'gi'),code=>{
     if(Object.hasOwn(which.book?.fields||{},code)&&agrees(which.book,code,name||value))return code;
     dropped=true;return '（按同轮码本核对题号）';
   });
   for(const [m,s]of scoped){
     for(const f of m.fields){
       if(clean(f.column,s,f.name)!==f.column)f.column='';
     }
     for(const key of ['lead','test'])m[key]=clean(m[key]||'',s);
   }
   if(new Set(scoped.map(([,s])=>s.source)).size===1){
     const s=scoped[0][1];
     for(const key of ['first','pass'])front[key]=clean(front[key],s);
     for(const t of tasks)for(const key of ['name','work','output'])t[key]=clean(t[key],s);
   }
   if(dropped)warnings.push('部分题号缺少同轮码本依据或题义不符，先按变量含义查原题，再选列。');
 }
 // A short name can identify unrelated publishers or several products of one
 // publisher. Resolve only that name; longer, independent matches still work.
 function catalogGate(m){
   const identity=norm([m.source,m.name].join(' '));
   const context=norm([identity,m.page,m.lead,m.scope,...arr(m.fields).map(f=>f.name)].join(' '));
   const selected=new Map();
   for(const [word,rule] of Object.entries(DB.routing.homonyms||{})){
     if(!explicit(word,context))continue;
     const hits=Object.keys(rule.hints).filter(id=>rule.hints[id].some(h=>
       /[\u3400-\u9fff]/.test(h)?context.includes(h):explicit(h,context)));
     selected.set(word,hits.length===1?hits[0]:!hits.length?rule.default:'');
   }
   const years=[...new Set(norm([identity,m.scope,m.start,m.end].join(' ')).match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g)||[])].map(Number);
   function period(t){
     if(!years.length||t.wave)return true;
     if(t.fixedPeriod)return years.includes(t.end)&&(years.length===1||years.includes(t.start));
     return (!t.start||Math.max(...years)>=t.start)&&(!t.end||Math.min(...years)<=t.end);
   }
   const allows=(id,word)=>!selected.has(norm(word))||selected.get(norm(word))===id;
   return {allows,period};
 }
 function evidence(m,days){
   const {tables,samples,aliases}=DB.routing;
   const gate=catalogGate(m);
   const books={...DB.routing.books,...DB.verifySpec.supplementBooks};
    const claimed=new Set(DB.sources.filter(s=>s.kind==='馆藏').flatMap(s=>arr(aliases[s.id])).map(norm));
   const source=norm(m.source);
   const raw=[m.source,m.name,...(['campus','publication'].includes(m.kind)?[m.lead]:[])].join(' ').normalize('NFKC');
    const w=norm(raw);
    const marked=new Set(raw.split(/[^a-zA-Z0-9]+/).filter(t=>(t.match(/[A-Z]/g)||[]).length>=2).map(norm));
   const allow=!['collect','make'].includes(m.kind);
   const rating=(alias,id)=>{
     const x=norm(alias);
     if(!x||!allow||!gate.allows(id,x))return 0;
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
     const grade=Math.max(0,...names.map(a=>rating(a,src.id)));
     if(grade)ranking.push([grade,src.id]);
   }
   ranking.sort((a,b)=>b[0]-a[0]||String(a[1]).localeCompare(String(b[1])));
   const campus=courseCore.campus(ranking.slice(0,4).map(x=>x[1]),days??1);
   if(days==null)for(const hit of campus){
     hit.due=null;
     if(hit.status==='试用'&&hit.access!=='expired')hit.access='unknown';
   }
   if(m.kind==='campus'&&!campus.length)m.kind=/现场|实地|拦访|当面询问|自行采集/.test([m.source,m.name,m.lead].join(' '))?'collect':'course';
   const wave=allow&&survey(m);
   let matched=allow&&m.kind!=='collect'?tables.filter(gate.period).map(t=>[t,Math.max(0,...[t.source,t.title,...arr(t.aliases),...arr(aliases[t.source])].map(a=>rating(a,t.source)))])
     .filter(x=>x[1]).sort((a,b)=>b[1]-a[1]||a[0].source.localeCompare(b[0].source)).map(x=>x[0]):[];
   const exact=matched.filter(t=>[t.source,t.title,...arr(t.aliases),...arr(aliases[t.source])].some(a=>source&&norm(a)===source));
    if(exact.length)matched=exact;
    if(wave)matched=wave.table?[wave.table]:[];
    const codebook=wave&&/码本|code[ -]?book|编码手册/i.test(m.name);
    const registry=matched.map(t=>({source:t.source,title:t.title+(codebook?' · 码本':''),url:codebook?wave.book.url:t.url||DB.sources.find(x=>x.id===t.source)?.url||'',note:t.note||''}));
   const fields=m.fields.map(f=>{
     const matches=[],col=f.column;
     if(col)for(const t of matched){
       for(const id of arr(t.books)){
         const b=books[id];
         if(!b?.fields||!Object.hasOwn(b.fields,col)||!agrees(b,col,f.name))continue;
         const sample=samples[t.source];
         const found={source:t.source,title:t.title,column:col,label:b.fields[col]||'',kind:DB.verifySpec.kinds[id]||'field',url:b.url+(id==='nbs'?col:''),date:b.date||''};
         if(b.pages?.[col])found.url+='#page='+b.pages[col];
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
     if(lines.at(-1)===spec.consistency)lines.pop();
     if(/^(?:已有方向|自己的想法)：/.test(lines.at(-1)||''))lines.pop();
   }
   return lines.join('\n');
 }
 // Attach only typed values, never a line copied from the brief, a source
 // quote or a private note. PDF tables often put the score at the end of a row.
 function submission(brief,draft){
   const src=brief.normalize('NFKC').replace(/[ \t*]/g,''),out=[];
   if(/评分|分值|赋分|计分/.test(src)){
     const table=src.slice(src.search(/评分|分值|赋分|计分/));
     const scores=[];
     for(const hit of draft.matchAll(/(?:^|[|，。；\n、：*])\s*([\u4e00-\u9fff]{2,14})\s*(\d{1,3})\s*分(?!钟)/gu)){
       const [,name,n]=hit;
       if(+n>100||/个人|姓名|成员|组长|老师|总计|合计/.test(name))continue;
       if(new RegExp(name+'(?:[：:|（(]*'+n+'分(?!钟)|[^\\n\\d]{0,90}[。|]'+n+'分?\\|?(?:\\n|$))').test(table))scores.push(name+' '+n+' 分');
     }
     if(scores.length)out.push('评分　'+[...new Set(scores)].join('、'));
   }
   const date=/(?:下周[一二三四五六日天]|(?:\d{4}年)?\d{1,2}月\d{1,2}日|周[一二三四五六日天])(?:上午|中午|下午|晚上)?(?:[012]?\d:[0-5]\d|\d{1,2}时(?:\d{1,2}分)?)?/gu;
   for(const clause of src.split(/[。\n；]/)){
     const found=[...clause.matchAll(date)];
     if(found.length!==1)continue;
     const when=found[0][0];
     if(/截止|提交|上交|上传|交稿/.test(clause))out.push('提交　'+when+(/北京时间/.test(clause)?'（北京时间）':''));
     else if(/展示|答辩|汇报|演讲/.test(clause))out.push('展示　'+when);
   }
   const talk=src.match(/(?:讲述|汇报|演讲|展示)(\d{1,3})分钟[,，]?(?:另有|另加|另)?(\d{1,3})分钟答疑/);
   if(talk)out.push('讲述 '+talk[1]+' 分钟，答疑 '+talk[2]+' 分钟');
   return [...new Set(out)].slice(0,10);
 }
 // A numerical cut-off in the verification plan is a proposed decision
 // criterion. Never infer that a file, a few rows or a trial sample passed it.
 function cutoffs(plan){
   const stop=text(plan?.stop).normalize('NFKC');
   const values=stop.match(/(?:连续\s*(?:至少|不少于|≥|>=)?|至少连续|至少|不少于|≥|>=)\s*\d{1,6}\s*(?:个?月|天|年|期|行|条|份|周)/gu)||[];
   return [...new Set(values)].slice(0,5);
 }
 // Keep the buffer fixed. Round cumulative boundaries so the suggested
 // segments always sum to the exact remaining number of seconds.
 function rehearsal(body,brief,notes){
   const talk=brief.match(/(?:讲述|汇报|演讲|展示)(\d{1,3})分钟[,，]?(?:另有|另加|另)?(\d{1,3})分钟答疑/);
   for(const block of body.split(/\r?\n\s*\r?\n/)){
     const heading=block.match(/(\d{1,3})分钟(?:讲述|展示|汇报|演讲)(?:时间)?(?:分配|安排|结构)/);
     if(!heading||/含(?:提问|答疑)|答疑计入/.test(block+brief))continue;
     const limit=Number(talk?.[1]||heading[1]),parts=[];
     let spare=0,ambiguous=false;
     for(const line of block.slice(heading.index).split(/\r?\n/).slice(1)){
       if(!/^(?:[-•]|\d+[.、])/.test(line)||/总计|合计|答疑[：:]?\d|\d(?:分钟|秒)答疑/.test(line))continue;
       const hits=[...line.matchAll(/(\d{1,3}(?:\.\d{1,2})?)(分钟|秒)/g)];
       if(!hits.length)continue;
       if(hits.length>1||/\d[-—至~]\d/.test(line)){ambiguous=true;break}
       const seconds=Math.round(+hits[0][1]*(hits[0][2]==='分钟'?60:1));
       if(/机动|预留/.test(line))spare+=seconds;
       else parts.push(seconds);
     }
     const spoken=parts.reduce((a,b)=>a+b,0),total=spoken+spare,budget=limit*60-spare;
     if(ambiguous||!spare||!parts.length||total<=limit*60)continue;
     let sum=0,end=0;
     const adjusted=parts.map(seconds=>{
       sum+=seconds;
       const start=end;end=Math.round(sum*budget/spoken);return end-start;
     });
     const fix=adjusted.every(v=>v>0)?'建议各段按原顺序改为 '+adjusted.join('、')+' 秒，机动 '+spare+' 秒，合计 '+limit*60+' 秒。':'请重新安排机动时间。';
     notes.push('讲述各段含机动共 '+total+' 秒，超出 '+limit+' 分钟上限 '+(total-limit*60)+' 秒。'+fix+(talk?'答疑另计 '+Number(talk[2])*60+' 秒。':''));
   }
 }
 function calendar(body,brief,notes){
   const release=brief.match(/发布日[：:]?(\d{4})年(\d{1,2})月(\d{1,2})日/);
   if(!release||!/发布日后第1天/.test(body)||/发布日(?:当天)?(?:为|算|是|=)第1天/.test(body))return;
   const start=new Date(Date.UTC(+release[1],+release[2]-1,+release[3]));
   if(start.getUTCFullYear()!==+release[1]||start.getUTCMonth()!==+release[2]-1||start.getUTCDate()!==+release[3])return;
   const week='日一二三四五六';
   const label=d=>d.toISOString().slice(0,10)+' 周'+week[d.getUTCDay()];
   for(const match of body.matchAll(/第(\d{1,3})天[（(](下周|周)([一二三四五六日天])[）)]/g)){
     const date=new Date(+start+Number(match[1])*86400000);
     if(week[date.getUTCDay()]===match[3].replace('天','日'))continue;
     const offset=7-(start.getUTCDay()+6)%7+(week.indexOf(match[3].replace('天','日'))+6)%7;
     const next=match[2]==='下周'?'，下周'+match[3]+'是 '+label(new Date(+start+offset*86400000)):'';
     notes.push('按发布日次日为第 1 天，第 '+match[1]+' 天是 '+label(date)+next+'，请核对排期。');
     break;
   }
 }
 // Only compare explicit totals for one collection activity. A numbered
 // deliverable can be one person's quota, and recovered rows are observations.
 function checkTotals(p,draft){
   const prefix='采集总量冲突';
   const old=p.warnings.findIndex(w=>w.startsWith(prefix));
   if(old>=0)p.warnings.splice(old,1);
   const compact=s=>String(s||'').replace(/[* \t]/g,'');
   const partial=/实际|实收|回收|已采|已收|有效|缺失|缺测|剔除|去重|抽查|试记|试扫|试采|试点|预试|子样本|其中|配额|每人|每组|各组|各自|人均|分批|第[一二三四五六七八九十\d]+(?:批|组|轮|阶段)|至少|最多|不超过/;
   const claims=(value,scope='')=>compact(value).split(/[。；;\n]/).flatMap(line=>{
     if(partial.test(scope+line))return [];
     return [...line.matchAll(/(计划(?:合计|共计?|采集|记录)?|合计|总计|共计?)约?([1-9]\d{0,7})(次(扫描|巡查|观察|观测|测量|采集|访谈)|[条行](?:(扫描|巡查|观察|观测|测量|采集|访谈)?记录)?)(?=$|[，,。；;、：:（(）)])/g)]
       .map(m=>({planned:m[1].startsWith('计划'),n:m[2],unit:m[3],kind:m[4]||m[5]||''}));
   });
   const plans=claims(draft).filter(c=>c.planned);
   const kinds=new Set(plans.map(c=>c.kind).filter(Boolean));
   if(new Set(plans.map(c=>c.n)).size!==1||kinds.size!==1)return;
   const [kind]=kinds,target=plans.find(c=>c.kind);
   const perRow=compact(draft).split(/[。；;\n]/).some(line=>line.includes(kind)&&
     /每(?:行|条记录).{0,32}(?:一次|一个.{0,6}时点)|每次.{0,18}一(?:行|条记录)/.test(line));
   const checks=[
     ...p.tasks.map(t=>['任务',t.name+t.work,t.work+'；'+t.output]),
     ...p.materials.filter(m=>m.kind==='collect').map(m=>['采集表',m.name,m.test])
   ];
   for(const [where,name,value]of checks){
     const other=claims(value,name).find(c=>c.n!==target.n&&(c.kind?c.kind===kind:name.includes(kind))&&
       (perRow||c.unit.startsWith('次')===target.unit.startsWith('次')));
     if(!other)continue;
     p.warnings.unshift(prefix+'。方案计划 '+target.n+' '+target.unit+'，分工中的'+where+'写了 '+other.n+' '+other.unit+'。请先统一全组交付总量，实际回收数另记。');
     return;
   }
 }
 // A second planning pass can lose restrictions that the first pass retained.
 // Keep quotes and assignments intact. Only qualify a newly proposed fallback.
 function surveyLimits(front,tasks,draft,instructions,warnings,fresh){
   if(!/问卷|调查/.test(instructions+draft))return;
   const restricted=/本班|同班|同一班|单班|一个班/.test(instructions)||/(?:只|仅)调查(?:本班|同班|一个班)|扩班.{0,8}(?:许可|同意)/.test(draft);
   const single=restricted&&
     !/不同班|多班|各班|不限(?:于)?(?:本班|同班|一个班)|(?<!不)(?:允许|可(?:以)?)(?:扩班|跨班|换班|扩到)/.test(instructions);
   const expands=s=>/(?:[2-9两二三四五六七八九]个(?:同年级)?班|其他班|另一个班|多个?班|扩班|换班|跨班)/.test(s)&&
     !/许可|同意|获批|不扩|禁止|不得|不跨|不换/.test(s);
   const assignments=tasks.map(t=>t.work+' '+t.output);
   const outside=single&&(expands(front.fallback)||assignments.some(s=>expands(s)&&/调查|招募|发放|抽样|扩班|换班/.test(s)));
   const midpoint=/秩相关|Spearman/i.test(draft)&&/按(?:档位顺序|等级)编码/.test(draft)&&
     !/(?:指定|要求|必须|改用).{0,6}(?:组中值|中点)/.test(instructions)&&assignments.some(s=>/组中值.{0,24}(?:折算|换算)/.test(s)&&!/不用|不按|不取|避免|敏感性|稳健性/.test(s));
   if(!outside&&!midpoint)return;
   const fixed=/禁止扩班|不得扩班|不允许扩班/.test(instructions);
   if(fresh&&single&&expands(front.fallback))
     front.fallback='先按本班实际回收数报告，样本不足时只列频数。'+(fixed?'':'以下扩班办法须经许可后再采用。'+front.fallback);
   warnings.unshift('分工与方案冲突。'+(single?(fixed?'只调查本班。':'只调查本班，扩班须先获许可。'):'')+
     (midpoint?'秩相关按档位顺序编码，不把组中值当作实测值。':''));
 }
 function studyChecks(draft,p,conditions,brief){
   const body=draft.replace(/[* \t]/g,''),notes=[],source=brief.replace(/[* \t]/g,'');
   rehearsal(body,source,notes);
   calendar(body,source,notes);
   const supplied=conditions.replace(/[* \t]/g,''),constraints=supplied+'\n'+body;
   const windows=constraints.match(/(?:共|合计|覆盖|[需须]排|安排|=)(\d{1,3})个?(?:可能的|可用的?|观察)?(?:窗(?:口)?|时段|班次)/);
   const limit=/每人(?:最多|不超过?|至多|≤)(\d{1,3})个?(?:观察)?(?:窗(?:口)?|时段|班次)/;
   const given=supplied.match(limit),cap=given||body.match(limit);
   if(p.members&&windows&&cap){
     const demand=+windows[1],supply=p.members*Number(cap[1]);
     if(demand>supply)notes.push((given?'按题面每人最多 '+cap[1]+' 个时段':'若采用草稿中每人最多 '+cap[1]+' 个时段的假设')+'，'+p.members+' 人至多覆盖 '+supply+' 个，距 '+demand+' 个还缺 '+(demand-supply)+' 个。'+(given?'':'请先确认个人上限。')+'试记和正式观察分开计数。');
   }
   if(/停收[^\n。]{0,16}仍在/.test(body)&&/(?:离场|收工)[^\n。]{0,16}仍在/.test(body)&&
      !/停收.{0,10}(?:终止观察|判定为|不再跟踪)/.test(supplied)){
     const queue=/排队|等待|等候/.test(body)&&/开始服务|服务开始|上机|开始办理|开始使用/.test(body);
     notes.push(queue?'停收后不再纳入新到者，已入组者跟到离场，每人只记一次。已知到达和开始服务的时刻，就能计算等待时长。离场时服务未完，服务时长留空。放弃者单列，仍在排队者只记等待下限。':
       '停收新到者和结束观察有两个时点。先统一在途记录的最终判定时点，同一人只归一类，再算分母。');
   }
   if(/剔除[^。\n]{0,10}时段记录/.test(body)&&/剔除[^。\n]{0,10}时段[A-Z]\/[A-Z]/.test(body))
     notes.push('剔除整个时段与只剔除部分状态会改变分母。请先统一采集表和分析规则。');
   for(const m of body.matchAll(/(?:^|[，、；：\n])([\u4e00-\u9fff]{1,8}率)[（(=]([A-Z]\/\([A-Z](?:\+[A-Z]){1,10}\))/gu))
     notes.push('核对'+m[1]+'的分母和纳入范围，方案中的算式为 '+m[2]+'。');
   return notes;
 }
 // The draft must specify both experimental conditions and the response.
 // Keep each proposed measure separate from an actual observed column name.
 function designFields(draft,materials){
   const s=draft.replace(/[* \t]/g,'');
   if(!/(?:情景|情境|场景)实验|析因实验/.test(s)||/(?:取消|不做|不用|放弃|删除)(?:情景|情境|场景|析因)实验/.test(s))return [];
   const factors=s.match(/[（(]([\u4e00-\u9fff]{1,8})([高低早晚大小长短强弱新旧]\/[高低早晚大小长短强弱新旧])×([\u4e00-\u9fff]{1,8})([高低早晚大小长短强弱新旧]\/[高低早晚大小长短强弱新旧])[）)]/);
   const outcome=s.match(/(?:每个|每种|各)(?:情景|情境|场景|条件)(?:给|下的?|的)?([\u4e00-\u9fff]{2,9})(?:打分|评分)/);
   if(!factors||!outcome||!/(?:受访者|被试|参与者|每人)/.test(s))return [];
   const required=['匿名编号',factors[1]+'条件',factors[3]+'条件',outcome[1]+'评分'];
   const units=['同一人使用同一匿名编号',factors[2],factors[4],'每人每个所评情景单独一行，量表以问卷为准'];
   const surveys=materials.filter(m=>m.kind==='collect'&&/问卷|受访|实验|情景|情境|场景/.test(m.name));
   if(surveys.length===1&&surveys[0].fields.length<=156){
     const m=surveys[0];
     for(const name of missingDesign(m.fields,required))m.fields.push({name,column:'',unit:units[required.indexOf(name)]});
   }
   return required;
 }
 function missingDesign(fields,required){
   return required.filter((name,i)=>!fields.some(f=>{
     const v=f.name+' '+f.column;
     if(!i)return /(?:匿名|配对|受访者|问卷|被试)(?:编号|代码|ID)/i.test(v);
     return v.includes(name.slice(0,-2))&&(i===3||/情景|情境|条件|分组|水平|档位/.test(v));
   }));
 }
 function assess({brief,params,draft,review,trace,direction='',sourceBrief=originalBrief(brief,params),restoredAnswer}){
   const p=parameters(params),obj=decode(review);
   const warnings=[],anchors=[];
   if(!['requirements','materials','tasks'].some(key=>arr(obj[key]).some(isObject)))throw Error('没有读到核对明细，首稿已保留。');
   const requirements=[];
   for(const r of arr(obj.requirements).slice(0,120)){
     const rule=text(r?.rule),fix=text(r?.fix);
     if(!rule)continue;
     const q=positive(sourceBrief,r.quote)?text(r.quote):'';
     const parts=typeof r.proof==='string'?r.proof.split(/(?:。|；|\n|…{2,})/).map(x=>x.trim()).filter(Boolean):[];
     const proof=positive(draft,r.proof)?text(r.proof):parts.length>1&&parts.length<=6&&parts.every(x=>positive(draft,x))?parts.map(text).join(' …… '):'';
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
   const fresh=!(restoredAnswer!==undefined&&isObject(review)),instructions=sourceBrief+'\n'+direction;
   const tasks=schedule(obj.tasks,p,warnings,fresh&&!customRoles.test(instructions)?draft:'');
   if(fresh)taskReferences(tasks,p.members,instructions+'\n'+draft,materials);
   warnings.push(...timing(tasks),...studyChecks(draft,p,direction+'\n'+sourceBrief,sourceBrief));
   const design=designFields(draft,materials);
    if(arr(obj.alerts).length>40)warnings.push('只列前 40 条提醒，请对照首稿。');
    const alerts=arr(obj.alerts).map(notice).filter(Boolean).filter(v=>{
      if(v.includes('[个人信息]')&&/占位/.test(v)&&!draft.includes('[个人信息]'))return false;
      return !(p.minutes===0&&/是否需要.{0,4}汇报|汇报时长.{0,8}(?:未定|待确认|未填)/.test(v)&&!/(?:需|须|要求).{0,4}汇报|汇报.{0,4}\d+\s*分钟/.test(sourceBrief));
    }).slice(0,40);
   const front=use(obj,['title','first','pass','fallback']);
   front.title=front.title||'课程作业';
   if(!front.first||!front.pass)warnings.push('先定好试做步骤和通过条件，再扩大工作量。');
   if(!front.fallback)warnings.push('缺少受阻时的备选，请确认是否需要向老师说明。');
   checkItems(materials,front,tasks,warnings);
   surveyLimits(front,tasks,draft,instructions,warnings,fresh);
   checkTotals({warnings,tasks,materials},draft);
   const gates=cutoffs(trace?.current?.plan).filter(x=>!anchor(front.pass).includes(anchor(x)));
   if(gates.length)front.pass=[front.pass,'正式样本另按核验计划检查覆盖条件（'+gates.join('、')+'）。试样通过后还要核对全量数据。'].filter(Boolean).join('　');
   const constraints=submission(sourceBrief,draft);
   return {version:spec.version,params:p,...front,requirements,materials,tasks,alerts,anchors,design,constraints,
     warnings:[...new Set(warnings)],samples:[],evidence:materials.map(m=>evidence(m,p.days))};
 }
 return {spec,system,parameters,question,request,conversation,followupInput,followup:spec.followup,safeCopy,decode,schedule,timing,checkTotals,evidence,assess,positive,missingDesign,survey,agrees,catalogGate};
})();

