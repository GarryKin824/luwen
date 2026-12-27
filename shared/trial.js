// Shared service is available only on the official deployment. BYOK never uses this transport.
function createSharedTrial(hooks) {
 if(location.origin!=='https://garrykin-luwen.ms.show')return null;
 const base='https://garrykin-luwentrial.ms.show/trial/', names={off:'快速',low:'轻度',high:'深度'};
 const full={off:'快速回答',low:'轻度思考',high:'深度思考'};
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 function get(key){try{return localStorage.getItem('luwen.trial.'+key)}catch{return null}}
 function put(key,value){try{localStorage.setItem('luwen.trial.'+key,value)}catch{}}
 let client=get('id');
 if(!/^[a-f0-9]{32}$/.test(client||'')){client=random();put('id',client)}
 let mode=get('mode')==='local'?'local':'shared';
 let level=Object.hasOwn(names,get('level'))?get('level'):'off';
 let status=null,session='',stamp=0,loading=null,seq=0,menu,trigger,consent=false,resetTimer;
 const groups=new WeakMap();
 const clock=()=>status?status.now+Math.floor((Date.now()-stamp)/1000):Date.now()/1000;
 const when=at=>{
   if(!Number.isSafeInteger(at)||at<=clock())return '';
   const date=new Date((at+28800)*1000).toISOString(),now=new Date((clock()+28800)*1000).toISOString();
   return (date.slice(0,10)===now.slice(0,10)?'':date.slice(5,10).replace('-','月')+'日 ')+date.slice(11,16);
 };
 const span=(n)=>n===18000?'5 小时':'7 天';
 function state(){
   if(!status)return 'checking';
   if(status.state!=='ready')return status.state;
   return status.daily[level]===0?'daily':'ready';
 }
 function brief(){
   switch(state()){
    case 'checking':return '查询中';
    case 'ready':return level==='off'?'可用':'剩 '+status.daily[level]+' 次';
    case 'daily':return '今日已用完';
    case 'rapid':case 'busy':return '繁忙';
    case 'offline':return '连接中断';
    default:return when(status.retryAt)?when(status.retryAt)+' 恢复':'共享暂停';
   }
 }
 function problem(code,at){
   const until=when(at);
   const pause=until?'预计北京时间 '+until+' 恢复。':'恢复时间待确认。';
   return ({
    daily:'本浏览器今日的'+names[level]+'次数已用完。可改用快速回答，或等到北京时间 0 点。',
    rapid:'请求过于频繁，请稍后再试。',busy:'同时使用的人较多，请稍后再试。',
    budget:'鹭问本轮共享预算已用完。'+pause,exhausted:'服务商可用额度不足。'+pause,
    paused:'共享试用暂停。'+pause,offline:'暂时连不上共享服务。请刷新状态或使用自己的 Key。',
    large:'这份材料超过共享试用的长度限制，请分段或使用自己的 Key。',
    sensitive:'材料里可能含有密钥，请先移除。',
    length:'思考和正文用满了单次额度。请改用快速回答，或缩小问题范围。',
    empty:'模型没有返回正文。请切换到快速回答后重试。',
    incomplete:'模型没有完整返回，请稍后重试。',format:'模型未给出可用的研究结果，请重试。',
    expired:'本轮研究已结束，请重新提问。',duplicate:'这一步已经完成，请查看已有结果。',
    session:'试用状态已过期，请刷新后重试。',invalid:'无法识别本次研究请求，请刷新页面后重试。',
    rejected:'模型未接受这份材料，请缩短要求后再试。',timeout:'模型响应超时，请改用快速回答或稍后再试。',
    upstream:'模型服务暂时不可用，请稍后重试。'
   })[code]||'未收到完整结果，请稍后再试。';
 }
 function valid(s){
   return s&&Number.isSafeInteger(s.now)&&Number.isSafeInteger(s.retryAt)&&
    ['ready','exhausted','budget','paused','busy'].includes(s.state)&&
    ['low','high'].every(k=>Number.isSafeInteger(s.daily?.[k])&&s.daily[k]>=0&&s.daily[k]<=s.limits?.[k]&&Number.isSafeInteger(s.limits[k]))&&
    Array.isArray(s.windows)&&s.windows.length===2&&s.windows.every(w=>[18000,604800].includes(w.seconds)&&Number.isInteger(w.remaining)&&w.remaining>=0&&w.remaining<=100);
 }
 function accept(s){
   if(!valid(s))return;
   status=s;stamp=Date.now();paint();
   clearTimeout(resetTimer);
   const next=[s.dayReset,s.retryAt].filter(t=>Number.isSafeInteger(t)&&t>s.now).sort((a,b)=>a-b)[0];
   if(next)resetTimer=setTimeout(()=>{
     if(mode==='shared'&&!document.hidden&&document.querySelector('[data-trial-button]'))refresh(true);
   },(next-s.now+1)*1000);
 }
 function policy(signal,data){
   return {method:'POST',signal,mode:'cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
     redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};
 }
 function refresh(force=false){
   if(loading)return loading;
   if(!force&&session&&Date.now()-stamp<45000&&status?.state==='ready'&&clock()<status.dayReset)return Promise.resolve();
   const round=++seq;
   loading=(async()=>{
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),18000);
    try{
     const r=await fetch(base+'status',policy(ctrl.signal,{client}));
     const x=await r.json();
     if(round!==seq)return;
     if(!r.ok||!valid(x.status)||!/^[0-9a-f]{40}$/.test(x.session||'')){
       throw Error(x.error==='paused'?'paused':x.error==='rapid'?'rapid':'offline');
     }
     session=x.session;accept(x.status);
    }catch(e){
     if(round!==seq)return;
     session='';stamp=Date.now();
     status={state:['paused','rapid'].includes(e.message)?e.message:'offline',now:Math.floor(stamp/1000),retryAt:0};paint();
    }finally{clearTimeout(timer);loading=null}
   })();
   return loading;
 }
 function badge(){
   const text=mode==='local'?'本页数据':'共享 · '+names[level];
   return `<button type="button" class="trial-button" data-trial-button aria-label="共享试用、思考程度和个人模型" aria-expanded="false" aria-haspopup="dialog">
   <span class="trial-light" data-state="${mode==='local'?'local':state()}"></span><span data-trial-name>${text}</span><small data-trial-balance>${mode==='local'?'':brief()}</small>${icon('down',14)}</button>`;
 }
 function paint(){
   document.querySelectorAll('[data-trial-button]').forEach(el=>{
    const s=mode==='local'?'local':state(),short=brief();
    el.querySelector('.trial-light').dataset.state=s;
    el.querySelector('[data-trial-balance]').textContent=mode==='local'?'':short;
    el.querySelector('[data-trial-name]').textContent=mode==='local'?'本页数据':'共享 · '+names[level];
    el.title=mode==='local'?'选择模型':'共享试用 · '+full[level]+' · '+short;
    el.setAttribute('aria-label',el.title+'，查看额度和切换模型');
   });
   if(menu)render();
 }
 function close(focus=false){
   if(!menu)return;
   const old=trigger;old?.setAttribute('aria-expanded','false');
   menu.remove();menu=null;trigger=null;
   if(focus)old?.focus({preventScroll:true});
 }
 function position(){
   if(!menu)return;
   if(!trigger?.isConnected){close();return}
   const r=trigger.getBoundingClientRect(),h=window.visualViewport?.height||innerHeight,w=document.documentElement.clientWidth;
   const above=r.top-12,below=h-r.bottom-12,up=above>below&&below<menu.scrollHeight+6;
   menu.style.maxHeight=Math.max(100,(up?above:below)-8)+'px';
   const box=menu.getBoundingClientRect();
   menu.style.left=Math.max(8,Math.min(r.left,w-box.width-8))+'px';
   menu.style.top=Math.max(6,up?r.top-box.height-6:r.bottom+6)+'px';
 }
 function render(){
   const note=state();
   const block=!['ready','checking','daily'].includes(note);
   const focus=menu.contains(document.activeElement)?document.activeElement.dataset.choice:null;
   menu.innerHTML=`<div class="trial-head"><strong>共享试用</strong><button type="button" data-choice="refresh">${icon('restore',15)}刷新</button></div>
    <p class="trial-muted">DeepSeek V4.1 Flash · OpenDesign</p>
    ${Object.keys(names).map(k=>`<button type="button" class="trial-row" data-choice="${k}" aria-pressed="${mode==='shared'&&k===level}">
      <span>${full[k]}</span><span>${k==='off'?'不设每日次数':status?.daily?'剩 '+status.daily[k]+' / '+status.limits[k]+' 次':'—'}</span>${mode==='shared'&&k===level?icon('check',15):'<i></i>'}</button>`).join('')}
    <p class="trial-muted">按本浏览器计次，每天北京时间 0 点重置。</p>
    ${status?.windows?`<section class="trial-budget"><div>鹭问共享预算 <small>剩余</small></div>
      ${status.windows.map(w=>`<div><span>${span(w.seconds)}</span><meter min="0" max="100" value="${w.remaining}" aria-label="${span(w.seconds)}剩余"></meter><span>${w.remaining}%</span></div>`).join('')}</section>`:''}
    ${note==='checking'?'<p class="trial-muted">正在查询…</p>':block||note==='daily'?`<p class="trial-alert" role="status">${problem(note,status?.retryAt)}</p>`:''}
    <div class="trial-foot"><button type="button" data-choice="personal">使用自己的 Key ${icon('right',14)}</button>
    <button type="button" data-choice="local" aria-pressed="${mode==='local'}">仅用本页数据</button></div>`;
   if(focus)menu.querySelector('[data-choice="'+focus+'"]')?.focus({preventScroll:true});
   position();
 }
 function choose(value){
   if(!Object.hasOwn(names,value)&&value!=='local')return;
   if(hooks.locked()){toast('请先完成或停止当前研究。');return}
   mode=value==='local'?'local':'shared';
   if(mode==='shared'){level=value;put('level',level)}
   put('mode',mode);
   close();hooks.changed();paint();
   if(mode==='shared')refresh();
 }
 function open(el){
   if(el===trigger){close(true);return}
   close();trigger=el;el.setAttribute('aria-expanded','true');
   menu=document.createElement('div');menu.className='trial-panel';menu.setAttribute('role','dialog');
   menu.setAttribute('aria-label','共享试用与额度');(el.closest('dialog[open]')||document.body).append(menu);
   render();refresh();
   menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
   menu.onclick=e=>{
    const item=e.target.closest('[data-choice]');if(!item)return;
    const choice=item.dataset.choice;
    if(choice==='refresh'){refresh(true);return}
    if(choice==='personal'){
     if(hooks.locked()){toast('请先完成或停止当前研究。');return}
     close();hooks.personal(el);return;
    }
    choose(choice);
   };
 }
 document.addEventListener('click',e=>{
   const b=e.target.closest('[data-trial-button]');
   if(b){e.preventDefault();e.stopPropagation();open(b)}
 },true);
 document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target)&&!trigger.contains(e.target))close()},true);
 document.addEventListener('focusin',e=>{if(menu&&!menu.contains(e.target)&&!trigger.contains(e.target))close()});
 document.addEventListener('keydown',e=>{if(menu&&e.key==='Escape'){e.preventDefault();close(true)}});
 window.addEventListener('resize',position);
 window.addEventListener('scroll',position,{passive:true});
 window.visualViewport?.addEventListener('resize',position);
 window.addEventListener('pageshow',()=>{if(mode==='shared'&&document.querySelector('[data-trial-button]'))refresh()});
 window.addEventListener('pagehide',()=>{close();seq++;session=''});
 document.addEventListener('visibilitychange',()=>{
   if(!document.hidden&&mode==='shared'&&document.querySelector('[data-trial-button]'))refresh();
 });
 function confirmShared(signal){
  try{if(sessionStorage.getItem('luwen.trial.consented')==='v1')consent=true}catch{}
  if(consent)return Promise.resolve();
  return new Promise((resolve,reject)=>{
   const d=document.createElement('dialog');
   d.className='trial-disclosure';d.setAttribute('aria-labelledby','trial-confirm-title');
   d.innerHTML=`<h2 id="trial-confirm-title">使用共享试用</h2>
    <p>问题、相关对话及选中的资料会经鹭问的魔搭服务发给 OpenDesign，由 DeepSeek 处理。请先移除私人信息和未公开材料。</p>
    <p>本次使用${full[level]}。首次生成失败不扣次数，同一方案的自动核对只计一次。</p>
    <div><button type="button" data-cancel>取消</button><button type="button" data-ok class="primary">继续研究</button></div>`;
   document.body.append(d);
   const cancel=()=>d.close('cancel');
   d.querySelector('[data-cancel]').onclick=cancel;
   d.querySelector('[data-ok]').onclick=()=>d.close('ok');
   d.onclose=()=>{
    signal.removeEventListener('abort',cancel);d.remove();
    if(d.returnValue!=='ok'||signal.aborted){reject(Error('已取消，未发送研究材料。'));return}
    consent=true;
    try{sessionStorage.setItem('luwen.trial.consented','v1')}catch{}
    resolve();
   };
   signal.addEventListener('abort',cancel,{once:true});
   d.showModal();d.querySelector('[data-ok]').focus();
  });
 }
 function classify(system,input){
  if(system===researchSystem){
   const data=JSON.parse(input),review=Array.isArray(data.candidates)&&!!data.plan;
   return typeof courseReview==='undefined'?(review?'review':'design'):(review?'courseReview':'courseDesign');
  }
  if(typeof courseReview!=='undefined'){
   if(!system)return 'draft';
   if(system===courseReview.followup)return 'revisit';
   if(system===courseReview.system)return 'audit';
   if(system===DB.courseColumns.system)return 'columns';
   if(system===sourceCheck.system)return 'source';
   if(system===proofCheck.system)return 'check';
   for(const k of ['plan','repair','final']){
    if(system===proofDialogue.system(k,DB.proofSpec))return k;
    if(k!=='final'&&system===proofDialogue.system(k,DB.proofSpec,'sources'))return k==='plan'?'lookup':'refine';
   }
  }
  throw Error('这一操作需要使用个人模型。');
 }
 function showActivity(code){
    const el=document.getElementById('modelProgress')||document.getElementById('pv-progress')||document.getElementById('c-model-error');
    if(!el||!el.isConnected||!el.getClientRects().length)return;
    if(code!=='thinking'&&code!=='writing')return;
    const old=el.querySelector('[data-trial-phase]');
    const words=code==='thinking'?' · 思考中':' · 正在生成';
    if(old){if(old.textContent!==words)old.textContent=words}
    else if(el.id==='modelProgress'||el.id==='pv-progress'||el.textContent.includes('…')){
     const span=document.createElement('span');span.dataset.trialPhase='';
     span.textContent=words;el.append(span);
    }
 }
 async function call(job,stage,input,signal,depth,renew=true){
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),285000);
   const stop=()=>ctrl.abort();signal.addEventListener('abort',stop,{once:true});
   try{
    if(signal.aborted)throw Error('已停止本次请求。');
    const r=await fetch(base+'run',policy(ctrl.signal,{session,client,job,stage,level:depth,input}));
    if(!r.ok){
     const err=await r.json().catch(()=>({error:'offline'}));
     if(err.status)accept(err.status);
     if(err.error==='budget'&&err.status&&Number.isSafeInteger(err.retryAt)){
      accept({...err.status,state:'budget',retryAt:err.retryAt});
     }
     if(err.error==='session'){
       session='';
       // Session rejection happens before any reservation or model call.
       if(renew&&!signal.aborted){
        await refresh(true);
        if(session)return call(job,stage,input,signal,depth,false);
       }
     }
     throw Error(problem(err.error,err.retryAt));
    }
    if(!r.body)throw Error(problem('incomplete'));
    const reader=r.body.getReader(),decoder=new TextDecoder();
    let pending='',text='',issue='',bytes=0,done=false;
    for(;;){
     const part=await reader.read();
     if(part.done)break;
     bytes+=part.value.length;
     if(bytes>800000){await reader.cancel();throw Error(problem('incomplete'))}
     pending+=decoder.decode(part.value,{stream:true});
     const lines=pending.split('\n');pending=lines.pop();
     for(const line of lines){
      if(!line)continue;
      const chunk=JSON.parse(line);
      if(chunk.progress)showActivity(chunk.progress);
      if(chunk.error)issue=problem(chunk.error,chunk.retryAt);
      if(typeof chunk.text==='string')text=chunk.text;
      if(chunk.done){done=true;accept(chunk.status)}
     }
    }
    if(issue)throw Error(issue);
    if(!done||!text)throw Error(problem('incomplete'));
    if(!hooks.safe(text))throw Error('已阻止含有密钥的回答。');
    return text;
   }catch(e){
    if(signal.aborted)throw Error('已停止本次请求。');
    if(ctrl.signal.aborted)throw Error(problem('timeout'));
    if(e instanceof TypeError||e instanceof SyntaxError){
     session='';refresh(true);throw Error(problem('offline'));
    }
    throw e;
   }finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
 }
 function start(signal,scope){
   const depth=level,identity=hooks.identity();
   let record=scope&&groups.get(scope);
   if(!record||record.depth!==level||record.identity!==identity||Date.now()-record.started>=7100000){
     record={id:random(),depth,identity,started:Date.now(),sent:new Set()};
     if(scope)groups.set(scope,record);
   }
   const run=async(system,input)=>{
    if(signal.aborted)throw Error('已停止本次请求。');
    if(!hooks.safe(input)||/(?:sk-|ghp_|github_pat_|ms-|Bearer\s+|AIza)[\w.-]{13,}/i.test(input))throw Error(problem('sensitive'));
    const stage=classify(system,input);
    if(record.sent.has(stage)){
      record={id:random(),depth,identity,started:Date.now(),sent:new Set()};
      if(scope)groups.set(scope,record);
    }
    await refresh();
    if(!session)throw Error(problem(status?.state||'offline',status?.retryAt));
    if(status?.state!=='ready')throw Error(problem(status.state,status.retryAt));
    if(!record.sent.size&&status.daily[depth]===0)throw Error(problem('daily'));
    await confirmShared(signal);
    if(signal.aborted||identity!==hooks.identity())throw Error('本次研究已停止或模型已切换。');
    const text=await call(record.id,stage,input,signal,depth);
    record.sent.add(stage);
    return text;
   };
   run.bindTrial=s=>groups.set(s,record);
   return run;
 }
 return {badge,close,start,refresh,enabled:()=>mode==='shared',choose,
         label:()=> '共享试用 · OpenDesign · DeepSeek V4.1 Flash · '+names[level]};
}
