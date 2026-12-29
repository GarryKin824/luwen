/* All handoffs are made from an allow-list. No files, assignment text, draft,
   prompt, chat, account or source quotes leave the page through these exports. */
const courseOutput=(()=>{
 const clean=s=>courseIntake.student(courseIntake.scrub(typeof s==='string'?s:''));
 const take=(v,names)=>Object.fromEntries(names.split(' ').map(k=>[k,clean(v[k])]));
 const labels={linked:'找到对应原句',amend:'修改建议',open:'需核对'};
 const trace={dictionary:'目录同名条目',unverified:'列名待核',unspecified:'实际列名待定',ambiguous:'多库同名'};
 const mapped={mapped:'手动对应',exact:'列名一致',missing:'未找到',suggest:'需确认',unspecified:'未指定'};
 const access={early:'试用早于计划交付日结束',expired:'目录中的试用已到期',unknown:'试用期限待确认',same_day:'试用最后一天交付',through:'目录中的试用期覆盖计划',listed:'馆藏目录已列出'};
 const days=t=>t.start===null?(t.day===null?'日期待确认':'起始日待定，至第 '+t.day+' 天'):t.day===null?'第 '+t.start+' 天起，截止日待定':'第 '+t.start+(t.day!==t.start?'–'+t.day:'')+' 天';
 const people=(t,p)=>!t.people.length?'负责人待定':p.members===1?'个人':'组员 '+t.people.join('、');
 const detail=p=>[p.mode==='auto'?'':DB.course.modes[p.mode].name,p.members===1?'个人作业':p.members?p.members+' 人':'',
   p.days?p.days+' 天':'',p.minutes===0?'无需汇报':p.minutes?'汇报 '+p.minutes+' 分钟':''].filter(Boolean).join(' · ');
 const manual={yes:'组员已核对',no:'组员反馈受阻',unknown:'尚未确认'};
 function sampleSummary(i,r){
   const o={material:i+1,origin:'reported'};
   for(const k of ['rows','columns','scopedRows','complete','badKeys','duplicateKeys','invalidYears','minimum'])
     o[k]=Number.isSafeInteger(r[k])?r[k]:null;
   o.fields=r.fields.map(f=>({...take(f,'name column actual status'),valid:f.valid,missing:f.missing,numeric:f.numeric}));
   return o;
 }
 // The checklist and schedule describe the same plan. Do not silently
 // drop its limitations in a handoff, or send private checklist notes.
 function cautions(p){
   const notes=[...p.warnings,...p.alerts];
   if(p.params.members>1&&p.tasks.length>1&&p.tasks.every(t=>t.people.length===p.params.members))
     notes.push('分工都列了全组，请按任务说明确认每人交哪一份、交给谁。');
   if(p.design?.length){
     const missing=courseReview.missingDesign(p.materials.filter(m=>m.kind==='collect').flatMap(m=>m.fields),p.design);
     if(missing.length)notes.unshift('采集表需先补齐每个情景的'+missing.join('、')+'，再比较实验结果。');
   }
   return [...new Set(notes.map(clean).filter(Boolean))];
 }
 function packet(s){
   const p=s.plan;
   const core={version:courseReview.spec.version,params:courseReview.parameters(p.params),...take(p,'title first pass fallback'),
     requirements:p.requirements.flatMap((r,i)=>{
        if(!r.fix||s.chosen?.has(i))return [take(r,'rule fix status')];
        if(!p.anchors[i]?.quote)return [];
        return [{rule:clean(r.rule),status:'open',fix:''}];
      }),
     materials:p.materials.map(m=>({...take(m,'name kind source lead scope test backup'),fields:m.fields.map(f=>take(f,'name column unit'))})),
     tasks:p.tasks.map(t=>({...take(t,'name work output'),start:t.start,day:t.day,people:[...t.people]})),
     alerts:cautions(p),
     samples:p.materials.flatMap((m,i)=>s.reports[i]?[sampleSummary(i,s.reports[i])]:[])};
   for(const fact of p.constraints||[]){
     if(!core.requirements.some(r=>r.rule===clean(fact)))core.requirements.push({rule:clean(fact),fix:'',status:'open'});
   }
   for(const [i,m] of core.materials.entries()){
     if(s.notes[i]?.state==='no'||s.notes[i]?.state==='yes')core.alerts.push(m.name+' · '+manual[s.notes[i].state]+(s.notes[i].note?'　'+clean(s.notes[i].note):''));
   }
   if(s.join)core.alerts.push('两表交集（提交人统计，需原表复验）　'+s.join.join('；'));
   if(s.references)core.user_sources=userSources.normalize(s.references);
   if(!modelSession.secretFree(JSON.stringify(core)))throw Error('交接内容含有密钥，请先移除。');
   return core;
 }
 function receipt(f){
   return f.matches.flatMap(x=>[
     [DB.verifySpec.labels[x.kind],x.title,x.column,x.label,x.date,x.url].filter(Boolean).join(' · '),
     x.sample?'样本快照　'+(x.sample.label||x.title)+'　'+x.sample.filled+'/'+x.sample.rows+' 行有值　'+(x.sample.date||'')+' '+(x.sample.url||''):''
   ]).filter(Boolean);
 }
 const gaps=a=>a.slice(0,12).join('、')+(a.length>12?' 等 '+a.length+' 年':'');
 function localReport(r){
   const c=r.coverage;
   const scope=c?'目标组合 '+c.expected+' 组，出现 '+c.observed+' 组'+(c.complete==null?'，完整性待核。':'，其中 '+c.complete+' 组有完整且唯一的记录。'):'未比对指定对象和类别组合。';
   const out=['本地表格　共 '+r.rows+' 行，'+r.columns+' 列，范围内 '+r.scopedRows+' 行。'+(r.complete==null?'完整可用行数待核。':'符合结构检查条件 '+r.complete+' 行。')+scope];
   if(c)out.push('组合依据　'+c.columns.map(clean).join(' × ')+'。未指定取值的列不参与目标组合核对。');
   if(r.keys.length)out.push('主键　'+r.keys.map(clean).join(' + ')+'　缺失 '+r.badKeys+'　重复 '+r.duplicateKeys+' 组');
   if(r.period)out.push('年份　'+r.period.start+'–'+r.period.end+'　'+(r.period.gaps.length?'缺 '+gaps(r.period.gaps):'区间内年份齐全')+'　无效年份 '+r.invalidYears);
   if(r.completeGaps?.length)out.push("没有完整记录的年份　"+gaps(r.completeGaps));
   out.push(...r.fields.map(f=>[clean(f.name),clean(f.actual||f.column),mapped[f.status],f.actual?'有值 '+f.valid+'，数值 '+f.numeric+'，缺失 '+f.missing:''].filter(Boolean).join(' · ')));
   return out.concat([...r.issues,...r.warnings].map(clean));
 }
 function sections(s){
   const c=packet(s),p=s.plan;
   const rows=[['试做建议',[[c.first||'试做方案待补充',c.pass?'通过条件　'+c.pass:'通过条件待补充',c.fallback?'如果受阻　'+c.fallback:''].filter(Boolean)]]];
   if(c.alerts.length)rows.push(['请核对',c.alerts.map(x=>[x])]);
   rows.push(['拟议分工与交付',c.tasks.map(t=>[days(t)+' · '+people(t,p.params)+' · '+t.name,t.work,'交付　'+t.output])]);
   rows.push(['逐项复核与建议',c.requirements.map(r=>[labels[r.status]+'　'+r.rule,r.fix].filter(Boolean))]);
   rows.push(['材料与证据',c.materials.map((m,i)=>{
     const e=p.evidence[i];
     const parts=[(i+1)+'. '+m.name+'　'+courseReview.spec.kinds[m.kind],
       m.source?'来源线索　'+m.source:'',m.lead?'获取方法　'+m.lead:'',m.scope?'范围与口径　'+m.scope:'',
       ...e.campus.map(h=>[h.name,access[h.access],h.until,h.requirement?.text,h.url].filter(Boolean).join(' · ')),
       ...e.registry.map(h=>[h.title,h.url,h.note].filter(Boolean).join(' · '))];
     for(const [j,f]of m.fields.entries()){
       const ef=e.fields[j];
       parts.push([f.name,f.column,f.unit,trace[ef.status]].filter(Boolean).join(' · '),...receipt(ef));
     }
     if(m.test)parts.push('检查　'+m.test);
     if(m.backup)parts.push('备选　'+m.backup);
     if(s.reports[i])parts.push(...localReport(s.reports[i]));
     return parts.filter(Boolean);
   })]);
   // The student's private checklist stays in courseView. Never include it in an export.
   return {title:c.title,meta:detail(c.params),rows:rows.filter(x=>x[1].length),
    foot:'来源与列名以材料原件为准。对应原句只表示文本可定位。目录和字典不代表账号有权限或本次样本可用。'};
 }
 // Group chat is a digest. Preserve the complete structured handoff,
 // original work and any selected corrections in the printable export.
 function message(s,concise=false){
   const p=packet(s),params=p.params;
   const line=v=>clean(v).replace(/\s+/g,' ').trim();
   const list=[line(p.title),detail(params)];
   const notes=cautions(s.plan);
   const blocking=notes.find(n=>/缺 [0-9]+ 个|分母|先补齐|超出|冲突|时长.{0,40}确认/.test(n));
   if(blocking)list.push('先核对　'+line(blocking));
   const assigned=sorted=>sorted.some(t=>t.people.length&&t.people.length!==params.members);
   // A multi-owner task has one deadline. Print it once, with its actual
   // assignees. Never cut a prerequisite in half or move it to the last day.
   const sorted=[...p.tasks].sort((a,b)=>(a.start??a.day??999)-(b.start??b.day??999)||(a.day??999)-(b.day??999));
   if(concise&&params.members>1&&assigned(sorted)){
     const items=new Map(),allWork=[];
     for(const t of sorted){
       const when=t.start===null&&t.day===null?'日期待定':(params.days?'':'建议')+days(t);
       const named=/(?:^|[，,；;。：:\s])组员\s*[0-9]/.test(t.work);
       const linked=t.people.length===params.members&&(named||/(?:^|[，；、;\s])[A-J](?![a-zA-Z0-9])/.test(t.work));
       if(t.people.length===params.members&&!linked){
         allWork.push(when+' '+line(t.name));continue;
       }
       const who=t.people.length===params.members?'全组':people(t,params);
       // A second teammate may have a handoff only in the action, not the deliverable.
       const note=named?[...new Set([line(t.work),line(t.output)].filter(Boolean))].join(' · '):
         linked?line(t.work):line(t.output)||line(t.work);
       const task=when+' '+(t.work.startsWith('建议主责')?'建议负责 ':'')+(note||line(t.name));
       if(!items.has(who))items.set(who,[]);
       items.get(who).push(task);
     }
     for(const [who,actions] of items)list.push(who+'　'+[...new Set(actions)].join('；'));
     if(allWork.length)list.push('共同完成　'+[...new Set(allWork)].join('；'));
     const keep=p.requirements.flatMap(r=>[r.fix||'',/^(?:提交　|展示　|评分　|讲述 )/.test(r.rule)?r.rule:'']).map(line).filter(Boolean);
     if(keep.length)list.push(...new Set(keep));
     if(notes.some(n=>n!==blocking))list.push('其他待核项见完整分工。');
     const short=list.filter(Boolean).join('\n');
     if(!modelSession.secretFree(short))throw Error('请先移除密钥。');
     return short;
   }
   for(const t of sorted){
     const all=params.members>1&&new Set(t.people).size===params.members;
     const who=t.people.length===0?'待分配':all?'全组':params.members===1?'':people(t,params);
     const when=t.start===null&&t.day===null?'':(params.days?'':'建议')+days(t);
     const name=line(t.name),out=line(t.output);
     const work=line(t.work);
     const action=work!==name&&(params.members>1||/\d+\s*(?:天|条|份|行|个?月)(?:的)?(?:试样|样例|样本)|分母|≥|≤/.test(work))?work:'';
     list.push([when,who,[...new Set([name,action,out].filter(Boolean))].join(' · ')].filter(Boolean).join('　'));
   }
   if(p.first)list.push(line(p.first).replace(/^(?!先做|第一步)/,notes.length?'拟先做：':'先做：'));
   const facts=p.requirements.filter(r=>/^(?:提交　|展示　|评分　|讲述 |.*(?:PDF|XLSX|分母|答疑|截止|提交时间|评分|分值))/.test(r.rule));
   if(facts.length)list.push(...new Set(facts.map(r=>line(r.rule))));
   const rest=notes.filter(n=>n!==blocking);
   if(rest.length)list.push('其他待核对项',...rest.map(n=>'· '+line(n)));
   const corrections=[...new Set(p.requirements.filter(r=>r.fix).map(r=>line(r.fix)))];
   if(corrections.length)list.push('注意：'+corrections.join('；'));
   if(s.trace?.result&&!s.trace.result.receipts.some(r=>r.role==='source'&&r.kind==='rows'))list.push('数据还未核实，先确认原表再作图。');
   if(p.pass)list.push('确认：'+line(p.pass));
   const text=list.filter(Boolean).join('\n');
   if(!modelSession.secretFree(text))throw Error('请先移除密钥。');
   return text;
 }
 function appendRefs(s,v){
   const refs=s.references&&userSources.safe(s.references);
   return refs?v+'\n\n【自行提供的出处与原值（待核对）】\n'+refs:v;
 }
 function note(s){
   const x=sections(s);
   const v=[x.title,x.meta,...x.rows.flatMap(([name,entries])=>['\n【'+name+'】',...entries.map(items=>items.join('\n'))]),'\n'+x.foot].join('\n');
   if(!modelSession.secretFree(v))throw Error('请先移除密钥。');
   return appendRefs(s,v);
 }
 function html(s){
   const x=sections(s);
   const refs=s.references&&userSources.render(s.references);
   const extra=refs?'<section><h2>自行提供的出处与原值（待核对）</h2><p>'+refs+'</p></section>':'';
   const inner=x.rows.map(([name,entries])=>`<section><h2>${esc(name)}</h2>${entries.map(([h,...body])=>`<article><h3>${esc(h)}</h3>${body.map(l=>`<p>${esc(l)}</p>`).join('')}</article>`).join('')}</section>`).join('');
   const v=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(x.title)}</title>
<style>body{margin:32px auto 80px;padding:0 5%;max-width:820px;color:#193449;font:16px/1.75 system-ui,"Microsoft Yahei",sans-serif;overflow-wrap:anywhere}h1{font:650 1.7em/1.4 Georgia,"Songti SC",serif}h2{color:#14675d;font-size:1.12em;border-bottom:2px solid #9ebbb9;padding:0 0 .4em;margin:2em 0 .25em}h3{margin:.5em 0 0;font-size:1em}article{padding:.25em 0 .8em;border-bottom:1px solid #dbe4e7}p{margin:.35em 0}small,footer{font-size:.89em;color:#526977}footer{margin-top:2em}@media print{body{font-size:10.5pt;margin:0;padding:0}h2,h3{break-after:avoid}article{break-inside:avoid}}</style>
<main><h1>${esc(x.title)}</h1><small>${esc(x.meta)}</small>${inner}${extra}<footer>${esc(x.foot)}</footer></main></html>`;
   if(!modelSession.secretFree(v))throw Error('请先移除密钥。');
   return v;
 }
 return {message,packet,note,html,cautions,detail,labels,trace,mapped,manual,access,days,people,localReport,gaps,appendRefs};
})();
