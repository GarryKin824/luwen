// A conversation belongs to one question in this tab. Only the active branch enters a follow-up.
function newThread(){
 return {versions:[],index:-1,trail:[],turns:[],draft:'',mode:'auto',error:'',recipient:null,
   original:'',team:{},unfinished:null};
}
function saveVersion(){
 const t=S.thread;
 if(!t)return;
 // A local result can become the starting version when a model is connected later.
 if(t.index<0)t.index=0;
 t.versions[t.index]={study:S.study,q:S.q,active:S.active,report:S.report,opts:S.opts,
  only:S.only,guide:S.guide,selection:{...S.selection},exclude:new Set(S.exclude),
  trail:t.trail,recipient:t.recipient,original:t.original||'',team:{...t.team},unfinished:t.unfinished||null};
}
function changeVersion(index){
 const t=S.thread;
 if(!t||S.researchJob||!Number.isInteger(index)||!t.versions[index])return;
 if(t.index===index){scrollTo(0,0);return}
 saveVersion();
 const {trail,recipient,original,team,unfinished,...snapshot}=t.versions[index];
 Object.assign(S,snapshot);
 S.version++;S.input=S.q;t.index=index;t.trail=trail;t.recipient=recipient;t.error='';
 t.original=original;t.team={...team};t.unfinished=unfinished;
 renderAnswer(true);
}
function recordTurn(text,answer,revision=false,modelName){
 const t=S.thread;
 const turn={text,answer,model:modelName||modelSession.name(),version:revision?t.versions.length+1:null,base:t.index+1};
 t.turns.push(turn);
 t.trail=[...t.trail.slice(-7),turn];
 t.recipient=modelSession.identity();t.draft='';t.error='';S.pending=null;
}
function saveResearch(text,follow,answer){
 if(!follow)S.thread=newThread();
 const t=S.thread;
 if(!follow)t.original=text;
 if(typeof courseIntake!=='undefined'){
  const h=courseIntake.analyze(text);
  t.team=t.team||{};
  if(!h.groupCheck&&h.members)t.team.members=h.members;
  if(!h.dayCheck&&h.days)t.team.days=h.days;
  if(!h.timeCheck&&Number.isFinite(h.minutes))t.team.minutes=h.minutes;
 }
 t.unfinished=null;
 if(follow)recordTurn(text,answer,true);
 t.index=t.versions.length;
 t.recipient=modelSession.identity();
 saveVersion();
}
// Only compare levels from the same table, in the same unit, over consecutive years.
function annualPair(r){
 if(r?.kind!=='xiamen'||r.empty||r.monthly||r.compare||r.labels.length!==2||r.points.length<2)return false;
 return r.points.every((row,i)=>row.length===3&&row.every(Number.isFinite)&&Number.isInteger(row[0])&&
   (!i||row[0]===r.points[i-1][0]+1));
}
function annualFacts(r,t){
 if(!annualPair(r))return [];
 const [base,...rest]=r.points;
 const facts=r.labels.map((label,i)=>{
  const col=i+1;
  const years=test=>rest.filter((row,j)=>test(row[col],r.points[j][col])).map(row=>row[0]).join('、')||'无';
  return `${label}：同比下降年份 ${years((a,b)=>a<b)}，同比持平年份 ${years((a,b)=>a===b)}，低于 ${base[0]} 年水平的年份 ${years(a=>a<base[col])}。`;
 });
 // Follow the parent of the selected version, never a later or sibling study.
 const parent=t.trail.find(turn=>turn.version===t.index+1)?.base;
 const old=t.versions[parent-1]?.report;
 if(annualPair(old)&&old.cityKey===r.cityKey&&old.unit===r.unit&&old.labels.every((s,i)=>s===r.labels[i])&&old.points[0][0]!==base[0]){
  const gap=([y,a,b])=>`${y} 年${r.labels[0]}和${r.labels[1]}相差 ${fmt(Math.abs(a-b))}${deltaUnit(r.unit)}`;
  facts.push(`第 ${parent} 版起点 ${gap(old.points[0])}，本版起点 ${gap(base)}。`);
 }
 return facts;
}
function checkAnnualReply(answer,r){
 if(!annualPair(r))return answer;
 const values=new Map(r.points.map(row=>[row[0],row.slice(1)]));
 const island=r.labels.includes('岛内')&&r.labels.includes('岛外');
 const literal=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 // Match an explicit year, column name and source unit. Derived amounts and conversions are separate.
 const amountPattern=new RegExp('((\\d{4})\\s*年\\s*('+r.labels.map(literal).join('|')+')(?:年末)?(?:常住人口|生产总值)?\\s*(?:为|是|达到|有|达|：)?\\s*)(\\d+(?:\\.\\d+)?)(\\s*'+literal(r.unit)+')','g');
 // Replace only unambiguous, contradicted statements. Questions and hypotheticals stay intact.
 return answer.split(/(?<=[。！？\n])/).map(sentence=>{
  if(/假设|如果|若|是否|预测|假如|设想|模拟|[？?]/.test(sentence))return sentence;
  if(r.unit&&!/并非|不是|不等于|误写|并不|举例|示例/.test(sentence)){
   sentence=sentence.replace(amountPattern,(match,prefix,year,label,number,unit)=>{
    const actual=values.get(+year)?.[r.labels.indexOf(label)];
    if(actual==null||+number===actual)return match;
    return prefix+fmt(actual)+unit;
   });
  }
  if(/并非|不曾|没有|并未|增速|增长率|同比增幅/.test(sentence))return sentence;
  const corrections=new Set();
  function check(year,base,sign,both){
   const from=values.get(base),to=values.get(year);
   if(!from||!to||year<=base)return;
   const matches=to.map((x,i)=>Math.sign(x-from[i])===sign);
   if(both?matches.every(Boolean):matches.some(Boolean))return;
   corrections.add(`${base} 至 ${year} 年，`+r.labels.map((label,i)=>to[i]===from[i]?
    `${label}保持在 ${fmt(to[i])}${r.unit}`:
    `${label}从 ${fmt(from[i])}${r.unit}${to[i]>from[i]?'升至':'降至'} ${fmt(to[i])}${r.unit}`).join('，')+'。');
  }
  for(const [,y,group,dir] of sentence.matchAll(/(\d{4})\s*年[，,\s]*(岛内外|岛内[与和、]岛外|两地|两组|两区)(?:常住人口|人口|生产总值)?(?:同时|均|都|双双|同步|一同)(?:同比)?(下降|减少|下跌|上升|增长|增加)/g)){
   if(group.startsWith('岛')&&!island)continue;
   check(+y,y-1,/下|减/.test(dir)?-1:1,true);
  }
  for(const [,years,dir,base] of sentence.matchAll(/((?:\d{4}年?[、和及])*\d{4})年(?:均|都|甚至)?(?:还|略|明显)?(低于|高于)\s*(\d{4})\s*年(?:水平|的水平)/g)){
   for(const year of years.match(/\d{4}/g))check(+year,+base,dir==='低于'?-1:1,false);
  }
  return corrections.size?[...corrections].join('')+(sentence.endsWith('\n')?'\n':''):sentence;
 }).join('');
}
// Keep the schema and the supplied observations aligned. Never shorten a row independently.
function sampleRows(rows,keys,budget=18000){
 const complete=rows.filter(row=>Array.isArray(row)&&row.length===keys.length);
 const copy=complete.length<=36?complete:[...complete.slice(0,8),...complete.slice(-8)];
 let selected=[],size=0;
 for(const row of copy){
  const n=JSON.stringify(row).length+1;
  if(size+n>budget)break;
  size+=n;selected.push(row.slice());
 }
 return selected;
}
// Only annual event counts can be added across years. Do not total stocks, rates, or missing cells.
function countPeriods(report,text){
 if(!report||!['museum','planet'].includes(report.kind)||!report.rows?.length||report.keys?.[0]!=='年份')return null;
 if(!report.rows.every(r=>r.length===report.keys.length&&r.every(Number.isFinite)))return null;
 const rows=report.rows,years=rows.map(r=>r[0]);
 const range=String(text||'').match(/((?:19|20)\d\d)\s*年?\s*(?:至|到|[-—–~])\s*((?:19|20)\d\d)/);
 const omit=[...String(text||'').matchAll(/(?:先?去掉|剔除|排除|不计入?|扣除|不算|除去)\s*((?:19|20)\d\d)(?!\d)/g)].map(m=>+m[1]);
 if(omit.some(y=>!years.includes(y))||range&&(!years.includes(+range[1])||!years.includes(+range[2])))return null;
 const narrower=rows.filter(r=>(!range||r[0]>=+range[1]&&r[0]<=+range[2])&&!omit.includes(r[0]));
 const describe=arr=>({from:arr[0][0],to:arr.at(-1)[0],n:arr.length,
  amounts:Object.fromEntries(report.keys.slice(1).map((name,i)=>[name,arr.reduce((sum,r)=>sum+r[i+1],0)]))});
 return {all:describe(rows),...(narrower.length&&narrower.length!==rows.length?{selected:describe(narrower),excluded:omit}:{})};
}
function countAnswer(report,text){
 if(!/(?:最多|最少|排名|排第一|总计|合计|求和|总和)/.test(text)||/原因|为什么|影响|年均|平均|预测|方案改|怎么改|列算式|增长|百分|比例|假设|对比组|及以前|及以后|之前的|每一年|分别是哪年|中位|趋势|最早|差额/.test(text))return '';
 const v=countPeriods(report,text);
 if(!v?.selected||/(?:排除|去掉|剔除|不算)(?:了)?\s*(?!\s|19|20)\D+/.test(text))return '';
 const explicitYears=String(text).match(/(?:19|20)\d{2}/g)||[];
 if(explicitYears.some(y=>!v.excluded.includes(+y)&&![v.selected.from,v.selected.to].includes(+y)))return '';
 const cols=report.keys.slice(1).filter(k=>!['合计','其他'].includes(k));
 const named=cols.filter(k=>text.includes(k));
 const order=/最多|最少|排名|排第一/.test(text);
 if(!order&&!named.length)return '';
 function describe(data,tag){
  const items=cols.map(k=>[k,data.amounts[k]]).sort((a,b)=>/最少/.test(text)?a[1]-b[1]:b[1]-a[1]);
  const lead=items.filter(x=>x[1]===items[0][1]).map(x=>x[0]);
  const labels=order?[...new Set([...lead,...named])]:named;
  const details=labels.map(k=>k+' '+fmt(data.amounts[k])+' '+report.unit);
  if(data.amounts['其他']!=null&&(order||text.includes('其他')))details.push('“其他”合计 '+fmt(data.amounts['其他'])+' '+report.unit+'（归并类，单列）');
  return tag+'（'+(data.from===data.to?data.from:data.from+'–'+data.to)+' 年，'+data.n+' 个年份）'+(order?'单一类别'+(/最少/.test(text)?'最少':'最多')+'的是':'')+details.join('，')+'。';
 }
 return describe(v.selected,v.excluded?.length?'去掉 '+v.excluded.join('、')+' 年后':'所选时段')+'\n'+describe(v.all,'原范围');
}
function preferDiscussion(text,mode){
 if(mode!=='auto')return mode;
 // A quoted instruction isn't a request to edit the student's current plan.
 const direct=text.replace(/[“「《][^”」》\n]*[”」》]/g,'').replace(/\s+/g,'');
 const preserve=/(?:不(?:用|必|要|需|想|再|去|做)?|无需|别)(?:再|对|去|帮我|重新|做任何)?(?:改动?|修改|更改|重写|更新|调整|动|变动|生成)(?:现有|这个|当前|原来|原有|之前|新|的|研究|一下|版本){0,3}(?:版|方案|原稿|内容|计划|原文|新稿|上一版|这版)|(?:原稿|原方案|方案|现有版本|这版)(?:先|暂时|暂|保持|留着|维持){0,3}(?:不动|不变|不做改动|不更新|不用改)|(?:只想|只要|单纯|先)(?:问(?:问|清楚|明白)|了解|听听|弄明白|听一下)(?!完)/g;
 if(preserve.test(direct)){
   const rest=direct.replace(preserve,'');
   if(!/(?:同时|然后|再给|顺便|但请|只需|不过|另请|直接|另外)(?:帮我)?(?:另做|把|加|改|换|更新|生成|修改|调整|补写|重做|重排|写进|写入)/.test(rest))return 'discuss';
 }
 const explain=/(?:怎么|如何|怎样)(?:理解|解释|回答|回复|读懂|解读|回应|区分)|什么意思|为什么|有何区别|不同在哪|怎么算出来|依据是什么|能举例|请举例|是否合理|有什么问题|该怎么说|算得对吗|哪里来的|会不会有偏|是指什么/;
 if(explain.test(direct)&&!/(?:改[成为稿]|修改|更换|调整|另做|重写|重做|替换|写进|纳入|加进|加入|删掉|增加|取消|换成|写入|加上|补上|补充到|安排分工|重新|按.{0,6}做一版)/.test(direct))return 'discuss';
 const req=text.replace(/(?:不必|不要|无需|不用|先不|别)(?:修改|改动|更改|改|调整|重做)(?:研究)?(?:方案|题目|版本|原稿|题)?/g,'');
 if(/(?:帮我|直接|请|改成|改为|换成|重写|调整|重做|更新|补入|加到|列入|删掉|写进|写到|重新设计|替换|重新生成).{0,18}(?:改|重写|做一版|调整|写入|改成|去掉|换成)|改[成为稿]|新版本|再来一版|撤回|写进|替换|重新设计|用.+代替/.test(req))return mode;
 if(/只(?:先)?(?:解释|讨论|想知道|想先|是想|回答|告诉|确认)|^(?:为什么|哪里|哪儿|能解释|说说|如何理解|这是什么|怎么理解)|(?:能不能|是否|是怎么).{0,32}(?:[？?]|回事)|先别改|别改(?:动|方案)|不要改/.test(text))return 'discuss';
 return mode;
}
function missingHeaders(text){
 const plan=S.study?.plan,source=plan?.constraints?.outside||[];
 if(!plan||source.length!==1||plan.constraints.include?.length||S.report||S.file)return false;
 const q=text.replace(/\s+/g,'');
 if(/表头[：:]|字段[：:]|列名[：:]|分别(?:为|是)|[“「\x60"]|和.+[列字段]|换成|修改|重写|不同的资料|一般来说|一般情况|通常|举例/.test(q))return false;
 if(/表头[：:]|列名[：:]|字段[：:]|原始列[：:]/.test(S.thread.original||''))return false;
 return /(?:哪一?|这|那|有|分成)?(?:两|二|2|几个|这几|多)(?:个|种|条|组|份)?[^？。，,；;]{0,14}(?:列|字段|表头)|(?:列|字段)(?:到底|为什么|有)?(?:两个|两种|几个)|哪一?列(?:才|对|是|应该|合适|可用)/.test(q);
}
function priorContext(question=''){
 const t=S.thread;
 const previous=S.study?activePlan():{question:(S.report&&Object.keys(S.opts||{}).length?S.report.name:S.q).slice(0,2400),request:recipe(S.report)};
 const evidence=publicEvidence(S.report);
 const sources=S.study?S.study.plan.variables.map(v=>sourceMap.get(v.source)).filter(Boolean):
  S.active?.direct?.length?S.active.direct.slice(0,5):S.guide?.refs?.slice(0,5)||[];
 const context={previous,public_only:S.only,evidence,
  ...(t.original&&S.study?{original_request:t.original.slice(0,2600),assignment:t.team}:{}),
  verified_fields:S.study?planFields().map(row=>[row.name,checkNote(row)]):undefined,
  joint_coverage:S.study?commonSample(planFields())||undefined:undefined,
  sources:[...new Set(sources.map(s=>s.name))],history:t.trail.map(turn=>({
   user:turn.text.slice(0,750),assistant:turn.answer.slice(0,1200),version:turn.version||undefined
  }))};
 if(evidence&&S.report.kind!=='table'){
  const rows=S.report.rows;
  const facts=annualFacts(S.report,t);
  if(facts.length)evidence.annual=facts;
  context.sample=sampleRows(rows,evidence.columns);
  evidence.sample_rows=context.sample.length;
  if(rows.length>context.sample.length)evidence.preview='仅抽取部分记录。不可把抽样行当成全集求和或外推。';
  const exact=countPeriods(S.report,question);
  if(exact)evidence.counts=exact;
 }
 return context;
}
function conversationInput(question,mode,context,first){
 const discuss='依据当前方案和证据回答本轮问题。尊重原始任务和已确认条件，本轮明确修改的部分优先。不要把猜测的旧口径说成已确认的事实。给定数字先核分母，直接回答；以程序计算的 evidence.counts 及实际原表为准。不可用截取的记录推断全表。仅在用户要求时讨论逐年变化，按 evidence.annual 核对。区分同比和相对基期增幅。替代方案必须仍符合老师的范围和频率；超出条件要明确需先取得同意。';
 const answerFormat={mode:'answer',answer:'先直接回答，再简述依据。通常两到四句，用户要求详细分析时再展开。'};
 if(mode==='discuss')return {...context,input:question,task:discuss+'只讨论，不修改已有方案。',format:answerFormat};
 const rule=mode==='revise'?'按本轮要求修改方案，返回符合 format 的完整新方案。':'本轮只选一种回答方式。若在询问原因、讨论可行性或比较选择，仅按 answer_format 直接回答并忽略设计要求。只有当用户要求改变方案、补充条件、重新设计或应用刚才建议时，才按 format 返回完整新方案。';
 return {...context,...first,task:rule+discuss,design_task:first.task,
  format:{...first.format,mode:'revise',reply:'用一两句话说明这次准备调整什么，不预告结果。'},
  ...(mode==='auto'?{answer_format:answerFormat}:{})};
}
function readTurn(raw,mode){
 let value;
 try{value=parseDesign(raw)}catch(e){
  if(mode!=='revise'&&!/^\s*[\x60{\[]/.test(raw)&&raw.trim().length>=4)value={mode:'answer',answer:raw};
  else throw e;
 }
 if(mode==='discuss'||(mode==='auto'&&(value.mode==='answer'||(!value.question&&typeof value.answer==='string')))){
  if(typeof value.answer!=='string'||!value.answer.trim()||value.answer.length>6500||!modelSession.secretFree(value.answer))throw new Error('这次没有收到完整的讨论回复，请重试。');
  const answer=value.answer.trim().replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g,' ')
   .replace(/(?:https?:\/\/|www\.)[^\s，。、）]+/gi,'（链接已省略）');
  return {answer:checkAnnualReply(alignMeasure(studyProse(answer),S.report),S.report)};
 }
 return {design:value,summary:typeof value.reply==='string'&&value.reply.trim()?shortText(value.reply,800):''};
}
function threadControls(){
 const t=S.thread;
 if(!t||!t.turns.length)return '';
 const jump=btn('jumpDiscussion',icon('chat',15)+'对话 '+t.turns.length,'','small','回到最近的讨论');
 const menu=t.versions.length>1?select('versionChoice',t.versions.map((_,i)=>[i,'第 '+(i+1)+' 版']),t.index,'选择方案版本'):'';
 return `<div class="versionTools">${jump}${t.index>0?btn('studyUndo',icon('back',14)+'上一版','','small'):''}${menu}
  ${t.index<t.versions.length-1?btn('studyNext',icon('arrow',15),'','square','下一版'):''}</div>`;
}
function discussion(){
 const t=S.thread;
 if(!t.turns.length)return '';
 return `<section id="discussion" aria-label="讨论记录">
  ${t.turns.map((turn,i)=>`<article class="exchange" data-turn="${i}">
   <p class="userTurn">${esc(turn.text)}</p>
   <div class="replyName">${esc(turn.model)}${turn.base&&t.versions.length>1?' · 基于第 '+turn.base+' 版':''}</div>
   <p class="assistantTurn">${esc(turn.answer)}</p>
    ${turn.needsHeaders&&turn.base===t.index+1?btn('verifyHeaders',icon('grid',15)+' 核对原始列名',i,'secondary'):''}
   <div class="replyExtras">${btn('copyReply','复制回答',i,'small')}<button type="button" data-act="attachReply" data-val="${i}" class="small" aria-pressed="${!!turn.include}">${turn.include?'已加入导出':'加入导出'}</button></div>
   ${turn.version?btn('showVersion','第 '+turn.version+' 版 '+(turn.version===t.index+1?'· 当前方案':'')+icon('right',14),turn.version-1,'turnVersion'):''}
  </article>`).join('')}
 </section>`;
}
function campusHelpLink(message){
 return message.includes('跨域')&&message.includes('南强智枢')?' '+downloadBundle('windows','Windows 免安装版')+' · '+downloadBundle('extension','下载鹭问扩展'):'';
}
function followComposer(){
 const t=S.thread;
 const tip=t.mode==='discuss'?'想讨论哪个细节？':t.mode==='revise'?'想把方案改成什么样？':S.study?'继续提问，或说说想怎么改…':'补充要求，或继续提问…';
 return `${discussion()}<form id="follow" class="chatComposer">
  <div id="followError" class="warn" role="alert" ${t.error?'':'hidden'}>${esc(t.error)}${campusHelpLink(t.error)}</div>
  ${t.unfinished?`<div class="replyExtras" id="recoverReply">${btn('readPending','查看本轮初稿','','small')}${btn('retryReview','只重试复核','','small')}${btn('ignorePending','保留原方案','','small')}</div>`:''}
  <textarea rows="1" id="followQ" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="4000" aria-label="继续提问" placeholder="${tip}">${esc(t.draft)}</textarea>
  <div class="followActions"><div data-model-slot>${modelSession.badge()}</div>
   ${select('followMode',[['auto','自动'],['discuss','只讨论'],['revise','改方案']],t.mode,'追问方式')}
   <button type="submit" class="square" title="发送" aria-label="发送追问">${icon('send',19)}</button>
  </div></form>`;
}
function fitFollow(){
 const el=$('followQ');if(!el||el.tagName!=='TEXTAREA')return;
 el.style.height='auto';el.style.height=Math.min(142,el.scrollHeight+1)+'px';
}
function bindFollow(){
 const el=$('followQ'),t=S.thread;
 if(!el||!t||!$('followMode'))return;
 const mode=$('followMode');
 mode.onchange=()=>{
  t.mode=mode.value;
  el.placeholder=t.mode==='discuss'?'想讨论哪个细节？':t.mode==='revise'?'想把方案改成什么样？':'继续提问，或说说想怎么改…';
  if(!mode.matches(':focus-visible'))el.focus({preventScroll:true});
 };
  el.oninput=()=>{t.draft=el.value;t.error='';$('followError').hidden=true;fitFollow()};
 el.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey&&(!matchMedia('(pointer:coarse)').matches||e.ctrlKey||e.metaKey)){
   e.preventDefault();$('follow').requestSubmit();
  }
 };
 if($('versionChoice'))$('versionChoice').onchange=e=>changeVersion(+e.target.value);
 fitFollow();
}
function focusDiscussion(focus=false){
 const el=$('followQ');
 if(!el)return;
 if(focus)el.focus({preventScroll:true});
 const last=document.querySelector('.exchange:last-child');
 const target=focus||!last?$('follow'):last;
 target?.scrollIntoView({block:focus?'end':'start',behavior:'instant'});
}
function waitForFollow(text){
 modelSession.closePicker();
 const form=$('follow');
 if(!form)return;
 S.thread.error='';
 form.setAttribute('aria-busy','true');
 form.innerHTML=`<div class="pendingText">${esc(text.length>130?text.slice(0,130)+'…':text)}</div>
  <div class="progressRow" role="status"><i></i><span id="modelProgress">${S.thread.mode==='revise'?'正在调整方案':'正在思考'}</span>
  ${btn('stopModel','停止','','secondary')}</div>`;
 form.onsubmit=e=>e.preventDefault();
 for(const part of form.parentElement.children)if(part!==form)part.inert=true;
 form.scrollIntoView({block:'nearest'});
}
function returnToFollow(text,error=''){
 const t=S.thread;t.draft=text;t.error=error;S.pending=null;
 renderAnswer();focusDiscussion(true);
}

function contextPreview(question=''){
 const {previous,sources,history,evidence,sample,original_request}=priorContext(question);
 const lines=[original_request&&original_request!==previous.question?'原任务　'+original_request:'',previous.question,previous.unit,previous.method,
  ...(previous.variables||[]).map(v=>[roleTitle(v.role),v.name,v.measure,sourceMap.get(v.source)?.name].filter(Boolean).join(' · ')),
  ...(previous.steps||[]),previous.limitation,previous.fallback,
  previous.request?.start&&previous.request?.end?previous.request.start+' 至 '+previous.request.end+' 年':'',sources.join('、')];
 if(evidence)lines.push(evidence.title,evidence.source,evidence.calculation,evidence.scope,evidence.description,
  ...(Array.isArray(evidence.notes)?evidence.notes:[evidence.notes]),...(evidence.annual||[]),evidence.columns.join(' · '),
  evidence.preview,...(sample||[]).map(row=>row.join(' · ')));
 for(const exchange of history)lines.push('你　'+exchange.user,'回复　'+exchange.assistant);
 return '<div>'+lines.filter(Boolean).map(value=>'<p>'+esc(value)+'</p>').join('')+'</div>';
}
