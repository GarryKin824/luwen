/* A progress file is a private, user-initiated download. Public handoffs
   remain separate. Never restore a request, a table or a verification result. */
const courseProgress=(()=>{
 const version='luwen.progress.v1',limit=1024*1024,rv=courseReview;
 const invalid=()=>Error('请选用鹭问保存的课程进度、课程交接 JSON 或离线计划 HTML。');
 const check=ok=>{if(!ok)throw invalid()};
 const object=x=>{check(x&&typeof x==='object'&&!Array.isArray(x));return x};
 const list=(a,n)=>{check(Array.isArray(a)&&a.length<=n);return a};
 const tooBig=()=>Error('课程进度文件限 1 MB，请缩短内容后再保存。');
 const size=(x,max)=>{if(x.length>max)throw Error('课程内容过长，请缩短后再试。')};
 const modes=DB.course.modes;
 const mode=k=>{check(typeof k==='string'&&Object.hasOwn(modes,k));return k};
 const number=(k,v)=>{
   const [lo,hi]=courseCore.bounds[k];
   check(Number.isInteger(v)&&v>=lo&&v<=hi);return v;
 };
 function text(x='',max=4096){
   check(typeof x==='string');size(x,max);
   if(!modelSession.secretFree(x))throw Error('课程内容含有密钥，请先移除。');
   // Keep blank lines and indentation in a plan. Scrub each line, including
   // pasted local paths and filenames, before saving and again on import.
   const lines=x.split(/\r\n?|\n/);size(lines,4096);
   const result=lines.map(line=>{
     const masked=courseIntake.scrub(line
       .replace(/(?:\b[a-z]:[\\/]|\\\\|\/(?:home|Users|private|tmp)\/)[^\n，。；]*/gi,'[路径]')
       .replace(/(?<![^\s，。；、：:"'<>《》【】（）()\\/])[^\s，。；、：:"'<>《》【】（）()\\/]{1,255}\.(?:xlsx?|xlsm|docx?|pptx?|csv|tsv|ods|pdf|json|txt|zip|png|jpe?g|webp|heic|md)\b/gi,'[文件]')
       .replace(/\b(?:api[_-]?key|access[_-]?token|session[_-]?token|authorization|password|secret|token)\b["']?\s*[:=：]\s*["']?(?:(?:bearer|basic)\s+)?[^\s，。；"']+/gi,'[密钥]')
       .replace(/(?:\b(?:mailto|javascript|data|blob|file):|(?<![:\d])\/\/)[^\s，。；]+/gi,'[链接]'))
       .replace(/\b(?:[a-z0-9-]{1,63}\.){1,8}(?:com|edu|org|net|cn|gov|io|ai|test|invalid)\b(?:\/[^\s，。；]*)?/gi,'[链接]');
     return masked===line.trim()?line:masked;
   }).join('\n').trim();
   size(result,max);return result;
 }
 const fields=(v,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,text(object(v)[k])]));
 function parameters(p){
   object(p);
   return rv.parameters({mode:p.mode==='auto'?'auto':mode(p.mode),members:p.members,days:p.days,minutes:p.minutes});
 }
 function task(t,p,manual=false){
   const value=fields(t,'name work output');
   check(value.name&&(value.work||value.output));
   const people=list(t.people,10).map(n=>number('members',n));
   check(new Set(people).size===people.length&&people.every(n=>p.members==null||n<=p.members));
   const day=n=>{
     if(n==null&&!manual)return null;
     check(!p.days||n<=p.days);return number('days',n);
   };
   if(manual){check(people.length&&value.work);return {name:value.name,work:value.work,people,day:day(t.day)}}
   const start=day(t.start),end=day(t.day);
   check(start===null||end===null||start<=end);
   return {...value,people,start,day:end};
 }
 // The same allow-list handles an in-memory plan and an untrusted file.
 // Only the private format has quotes, personal notes and amendment choices.
 function planData(p,params,session,shared=false){
   const front=fields(p,'title first pass fallback');
   check(front.title);
   const tasks=list(p.tasks,100).map(t=>task(t,params));
   const requirements=list(p.requirements,120).map((r,i)=>{
     const item=fields(r,'rule fix');check(item.rule);
     const anchor=shared?{}:session?session.plan.anchors?.[i]||{}:r;
     const chosen=shared||!!(session?session.chosen?.has(i):r.chosen===true);
     return {...item,...fields(anchor,'quote proof'),chosen:!!item.fix&&chosen};
   });
   let count=0;
   const materials=list(p.materials,60).map((m,i)=>{
     const item=fields(m,'name source lead scope test backup');
     check(item.name&&typeof m.kind==='string'&&Object.hasOwn(rv.spec.kinds,m.kind));
     const columns=list(m.fields,160).map(f=>{
       const col=fields(f,'name column unit');check(col.name||col.column);return col;
     });
     count+=columns.length;check(count<=1200);
     const note=shared?'':text(session?session.notes?.[i]?.note:m.note);
     return {...item,kind:m.kind,fields:columns,note};
   });
   check(tasks.length||requirements.length||materials.length);
   const alerts=shared?[]:list(p.alerts??[],40).map(t=>text(t));
   return {...front,tasks,requirements,materials,alerts};
 }
 // Manual plans refer to built-in samples by id. Recompute the sample using
 // this installation, even if the exporting user had checked a different file.
 function manualData(p,title,edits={}){
   const q=object(p.params),params=parameters(q);
   for(const k of ['members','days','minutes'])number(k,params[k]);
   for(const k of ['minimum','start','end'])if(q[k]!=null)params[k]=number(k,q[k]);
   if(q.topic!=null){check(typeof q.topic==='string'&&Object.hasOwn(DB.course.topics,q.topic));params.topic=q.topic}
   if(q.field_ids)params.field_ids=list(q.field_ids,5).map(k=>{check(typeof k==='string'&&Object.hasOwn(DB.course.fields,k));return k});
   if(q.resources)params.resources=list(q.resources,4).map(k=>{check(typeof k==='string'&&DB.sources.some(s=>s.kind==='馆藏'&&s.id===k));return k});
   const tasks=list(p.tasks,100).map((t,i)=>task(edits[i]?{...object(t),...edits[i]}:t,params,true));
   return {title:text(title),params,tasks};
 }
 function entry(d,saving=false){
   const s=saving?d.session:null;
   const tab=['ai','topics','own'].includes(d.tab)?d.tab:'ai';
   const values={},manual={};
   for(const k of ['members','days','minutes','minimum']){
     const n=d.values?.[k]??'';
     values[k]=n===''?(k==='minimum'?0:''):number(k,n);
     if(d.manual?.[k]===true)manual[k]=true;
   }
   const requirements=list(d.requirements??s?.personal??[],10).map(v=>text(v,220));
   const review={};
   requirements.forEach((_,i)=>{if(['ok','gap'].includes(d.review?.[i]))review[i]=d.review[i]});
   return {tab,mode:mode(d.mode??'data'),values,manual,requirements,review,
     brief:text(s?.sourceBrief??(saving?d.draft:null)??d.brief,30000),title:text(d.title,12000),
     chosenTopic:text(d.chosenTopic??s?.chosenTopic),notes:text(d.notes,18000)};
 }
 function save(d){
   const s=d.session,a={version,...entry(d,true)};
   if(d.messageDraft?.text)a.message=text(d.messageDraft.text,12000);
   if(s?.references||d.references)a.references=userSources.normalize(s?.references||d.references);
   if(s&&!s.sourcesOnly){
     const params=parameters(s.params);
     a.session={params,direction:text(s.direction,13000),draft:s.handoffOnly?'':text(s.draft,64000),
       answer:text(s.trace?.answer||s.restoredAnswer,64000),feedback:text(s.feedback,64000),
       handoffOnly:s.handoffOnly===true,plan:s.plan?planData(s.plan,params,s):null};
   }else if(d.plan)a.manualPlan=manualData(d.plan,d.head,d.editJobs);
   if(!a.session&&!a.manualPlan&&!a.brief&&!a.title&&!a.requirements.length&&!a.notes)throw Error('先写下作业要求或选题方向，再保存进度。');
   const json=JSON.stringify(a,null,2);
   if(!modelSession.secretFree(json))throw Error('课程内容含有密钥，请先移除。');
   if(new TextEncoder().encode(json).length>limit)throw tooBig();
   return json;
 }
 const handoff='已导入公开分工，未附原题面和首稿。请重新核对资料和排期。';
 const restored='已恢复本机进度。导入的文字和批注仅供参考，请重新核对资料和表格。';
 function restore(raw){
   const shared=object(raw).version!==version;
   const manual=shared?raw.version===DB.course.version:!!raw.manualPlan;
   check(!shared||manual||raw.version===rv.spec.version);
   const d=entry(shared?{title:raw.title}:raw);
   check(!(manual&&raw.session&&!shared));
   d.hint=courseIntake.analyze(d.brief);
   if(!shared&&raw.message)d.messageDraft={text:text(raw.message,12000),base:''};
   if(!shared&&raw.references)d.references=userSources.normalize(raw.references);
   d.note=shared?handoff:restored;
   if(manual){
     const m=shared?raw:raw.manualPlan;
     const {params,tasks,title}=manualData(m,m.title),plan=courseCore.plan(params);
     check(title&&plan.tasks.length===tasks.length&&plan.tasks.every((t,i)=>t.name===tasks[i].name));
     d.plan=plan;d.head=title;d.mode=params.mode;
     if(shared)d.tab='own';
     d.editJobs=Object.fromEntries(tasks.map(({people,day,work},i)=>[i,{people,day,work}]));
   }else if(shared||raw.session){
     const a=object(shared?{plan:raw,params:raw.params}:raw.session),params=parameters(a.params);
     const handoffOnly=shared||a.handoffOnly===true;
     const review=a.plan?planData(a.plan,params,null,shared):null;
     const direction=text(a.direction,13000),sourceBrief=d.brief;
     const draft=handoffOnly?'':text(a.draft,64000),answer=text(a.answer,64000),feedback=text(a.feedback,64000);
     check(handoffOnly?review:!!draft);
     if(handoffOnly)d.note=handoff;
     const s=d.session={params,sourceBrief,direction,chosenTopic:d.chosenTopic,topics:d.tab==='topics',
        references:shared?'':d.references||'',offered:shared&&raw.user_sources?userSources.safe(raw.user_sources):'',
       brief:handoffOnly?'':rv.question(sourceBrief,params,direction),
       draft,restoredAnswer:answer,feedback,handoffOnly,personal:[...d.requirements],
       chosen:new Set(),reports:{},notes:{},error:'',open:[0],table:null,plan:null,
       tab:'raw',phase:feedback?'reviewed':'draft'};
     if(answer)s.outline='## 导入的修订稿（数据待复核）\n'+answer+'\n\n## 原方案\n'+draft;
     if(review){
       const current=answer||draft;
       const plan=rv.assess({...s,draft:current,review});
       check(plan.requirements.length===review.requirements.length&&plan.materials.length===review.materials.length&&plan.tasks.length===review.tasks.length);
       // A fresh model plan can infer owners from A/B/C. Here the user may
       // already have reassigned those people by hand. Keep those edits.
       const scheduleNotes=[];
       plan.tasks=rv.schedule(review.tasks,params,scheduleNotes);
       plan.warnings=[...new Set([...plan.warnings.filter(t=>!t.startsWith('分工按')),...scheduleNotes])];
       plan.warnings.unshift('导入的安排需重新核对资料和表格。');
       review.requirements.forEach((r,i)=>{if(r.chosen)s.chosen.add(i)});
       review.materials.forEach((m,i)=>{if(m.note)s.notes[i]={state:'unknown',note:m.note}});
       if(handoffOnly)s.draft=['导入的公开分工（未附首稿）',plan.title,plan.first,...plan.tasks.map(t=>[courseOutput.days(t),courseOutput.people(t,params),t.name,t.work,t.output].filter(Boolean).join(' · '))].filter(Boolean).join('\n');
       Object.assign(s,{plan,organizedText:current||s.draft,phase:'ready',tab:'work',resultPage:'team'});
     }
   }else check(d.brief||d.title||d.requirements.length||d.notes);
   const params=d.session?.params||d.plan?.params;
   if(params)for(const k of ['members','days','minutes']){
     d.values[k]=params[k]??'';d.manual[k]=true;
   }
   if(d.plan)d.values.minimum=params.minimum;
   return d;
 }
 // Read the literal, escaped text layout produced by 3.2. Never attach
 // uploaded markup to a DOM, even in a hidden frame or a detached document.
 const entities={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"};
 function decode(value){
   check(!/[<>]/.test(value));
   return value.replace(/&(?:amp|lt|gt|quot|#39);/g,s=>entities[s]);
 }
 function metadata(value){
   const p={mode:'auto',members:null,days:null,minutes:null};
   for(const token of value.split(' · ').filter(Boolean)){
     const key=Object.keys(modes).find(k=>modes[k].name===token);
     if(key)p.mode=key;
     else if(token==='个人作业')p.members=1;
     else if(token==='无需汇报')p.minutes=0;
     else if(/^\d{1,2} 人$/.test(token))p.members=parseInt(token);
     else if(/^\d{1,3} 天$/.test(token))p.days=parseInt(token);
     else if(/^汇报 \d{1,3} 分钟$/.test(token))p.minutes=parseInt(token.slice(3));
     else throw invalid();
   }
   return p;
 }
 function fromTask([heading,work,output]){
   const [when,who,...name]=heading.split(' · ');
   check(name.length&&output?.startsWith('交付　'));
   let start=null,day=null,people=[],m;
   if((m=when.match(/^第 (\d{1,3})(?:–(\d{1,3}))? 天$/))){start=+m[1];day=+(m[2]||m[1])}
   else if((m=when.match(/^第 (\d{1,3}) 天起，截止日待定$/)))start=+m[1];
   else if((m=when.match(/^起始日待定，至第 (\d{1,3}) 天$/)))day=+m[1];
   else check(when==='日期待确认');
   if(who==='个人')people=[1];
   else if(/^组员 \d{1,2}(?:、\d{1,2}){0,9}$/.test(who))people=who.slice(3).split('、').map(Number);
   else check(who==='负责人待定');
   return {name:name.join(' · '),work,output:output.slice(3),start,day,people};
 }
 function fromMaterial([heading,...lines]){
   const cut=heading.lastIndexOf('　');
   const name=heading.slice(0,cut).replace(/^\d+\. /,''),label=heading.slice(cut+1);
   const kind=Object.keys(rv.spec.kinds).find(k=>rv.spec.kinds[k]===label);
   const item={name,kind,fields:[]},unlabelled=[];
   // Older exports placed up to two unlabelled lines after the source.
   // Stop at the first receipt or field row. Never infer a verification.
   let preamble=true;
   for(const line of lines){
     if(line.startsWith('本地表格　'))break;
     if(line.startsWith('来源线索　'))item.source=line.slice(5);
     else if(line.startsWith('获取方法　'))item.lead=line.slice(5);
     else if(line.startsWith('范围与口径　'))item.scope=line.slice(6);
     else if(line.startsWith('检查　'))item.test=line.slice(3);
     else if(line.startsWith('备选　'))item.backup=line.slice(3);
     else{
       if(preamble&&!item.lead&&!item.scope&&unlabelled.length<2&&
           !/ · |https?:|www\.|^(?:本机|样本|表内|核验|交集|数据行|已核|抽查|读取)/i.test(line)){
         unlabelled.push(line);continue;
       }
       preamble=false;
       const cells=line.split(' · '),status=cells.pop();
       if(!Object.values(courseOutput.trace).includes(status)||!cells.length||cells.length>3)continue;
       const field={name:cells.shift()};
       if(status!==courseOutput.trace.unspecified)field.column=cells.shift();
       field.unit=cells.shift();item.fields.push(field);
     }
   }
   if(!item.lead&&!item.scope&&unlabelled.length){
     item.lead=unlabelled[0];
     if(unlabelled.length===2)item.scope=unlabelled[1];
   }
   return item;
 }
 function fromHTML(raw){
   const head=raw.match(/^<!doctype html><html lang="zh-CN">(?:<meta [^<>]*>\s*){3,4}<title>[^<>]*<\/title>\s*<style>[^<>]*<\/style>\s*<(main|body)>/);
   check(head);
   let pos=head[0].length;
   const has=s=>raw.startsWith(s,pos);
   const eat=s=>{check(has(s));pos+=s.length};
   const read=tag=>{
     eat('<'+tag+'>');const end=raw.indexOf('</'+tag+'>',pos);check(end>=0);
     const value=raw.slice(pos,end);pos=end+tag.length+3;size(value,32768);
     return decode(tag==='p'?value.replaceAll('<br>','\n'):value);
   };
   if(head[1]==='body'){
     check(read('small')==='鹭问　/　课程项目');
     const title=read('h1'),params=metadata(read('p')),tasks=[];
     check(read('h2')==='先核对');
     while(has('<p>'))read('p');
     check(read('h2')==='分工');
     while(has('<p>')){
       const m=read('p').match(/^第 (\d{1,3}) 天 \/ (组员 \d{1,2}(?:、组员 \d{1,2}){0,9}) \/ ([^\n]+)\n([\s\S]+)$/);
       check(m);tasks.push({day:+m[1],people:m[2].match(/\d+/g).map(Number),name:m[3],work:m[4]});
     }
     const tail=raw.slice(pos);
     check(tail.endsWith('</body></html>')&&!/<(?!\/?(?:h2|p|br|footer)>|a href="[^<>"]*">|\/a>|\/body>|\/html>)/.test(tail));
     params.mode=Object.keys(modes).find(k=>modes[k].steps.length===tasks.length&&modes[k].steps.every(([name],i)=>tasks[i].name===name));
     params.minutes??=0;
     return {version:DB.course.version,title,params,tasks};
   }
   const p={version:rv.spec.version,title:read('h1'),params:metadata(read('small')),tasks:[],materials:[],requirements:[]};
   const seen=new Set();
   while(has('<section>')){
     eat('<section>');const label=read('h2');
     check(!seen.has(label)&&['试做建议','请核对','拟议分工与交付','逐项复核与建议','材料与证据','自行提供的出处与原值（待核对）'].includes(label));
     seen.add(label);
     if(label==='自行提供的出处与原值（待核对）'){
       eat('<p>');const end=raw.indexOf('</p>',pos);check(end>=pos&&end-pos<=32768);
       const source=raw.slice(pos,end);
       const plain=decode(source.replace(/<a href="[^"<>]+" target="_blank" rel="noopener noreferrer nofollow">([^<>]*)<\/a>/g,'$1').replaceAll('<br>','\n'));
       check(plain&&userSources.render(plain)===source);
       p.user_sources=plain;pos=end;eat('</p>');
     }
     while(has('<article>')){
       eat('<article>');const row=[read('h3')];
       while(has('<p>')){check(row.length<4096);row.push(read('p'))}
       eat('</article>');
       if(label==='试做建议'){
         if(row[0]!=='试做方案待补充')p.first=row[0];
         if(row[1]?.startsWith('通过条件　'))p.pass=row[1].slice(5);
         if(row[2]?.startsWith('如果受阻　'))p.fallback=row[2].slice(5);
       }else if(label==='拟议分工与交付')p.tasks.push(fromTask(row));
       else if(label==='逐项复核与建议')p.requirements.push({rule:row[0].replace(/^(?:找到对应原句|修改建议|需核对)　/,''),fix:row[1]});
       else if(label==='材料与证据')p.materials.push(fromMaterial(row));
     }
     eat('</section>');
   }
   read('footer');eat('</main></html>');check(pos===raw.length&&seen.has('试做建议'));
   return p;
 }
 function parse(source){
   if(source.startsWith('<'))return fromHTML(source);
   if(!source.startsWith('{'))throw invalid();
   // Bound the parser even when a deeply nested property would be ignored.
   let depth=0,quoted=false;
   for(let i=0;i<source.length;i++){
     const c=source[i];
     if(quoted&&c==='\\')i++;
     else if(c==='"')quoted=!quoted;
     else if(!quoted){
       if(c==='['||c==='{')check(++depth<=12);
       if(c===']'||c==='}')depth--;
     }
   }
   try{return JSON.parse(source)}catch{throw invalid()}
 }
 async function read(file){
   check(file&&file.size>0);
   if(file.size>limit)throw tooBig();
   let source;
   try{source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).trim()}
   catch{throw Error('未能读取课程文件，请使用鹭问导出的 UTF-8 原文件。')}
   return restore(parse(source));
 }
 function html(s,publicHtml=courseOutput.html(s)){
   const help='继续编辑分工时，请在鹭问「课程与项目」中导入本文件。文件不含原始题面、首稿或表格明细。';
   return publicHtml.includes('<footer>')?publicHtml.replace('<footer>','<footer>'+help+' '):
     publicHtml.replace('</body>','<footer>'+help+'</footer></body>');
 }
 return {save,read,html};
})();
