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
 // A visitor who disabled AI must confirm again before sending anything.
 if(get('mode')==='local'){
   try{sessionStorage.removeItem('luwen.trial.consented')}catch{}
 }
 try{localStorage.removeItem('luwen.trial.mode')}catch{}
 let level=Object.hasOwn(names,get('level'))?get('level'):'off';
 let status=null,session='',stamp=0,loading=null,seq=0,menu,trigger,consent=false,resetTimer;
 // The preference belongs to this tab. Leave private keys, questions, and files out of storage.
 let browsing=false;
 try{browsing=sessionStorage.getItem('luwen.browseOnly')==='yes'}catch{}
 const displayName=()=>browsing?'只查数据':'共享 · '+names[level];
 const groups=new WeakMap();
 const clock=()=>status?status.now+Math.floor((Date.now()-stamp)/1000):Date.now()/1000;
 const when=at=>{
   if(!Number.isSafeInteger(at)||at<=clock())return '';
   const date=new Date((Math.ceil(at/60)*60+28800)*1000).toISOString(),now=new Date((clock()+28800)*1000).toISOString();
   return (date.slice(0,10)===now.slice(0,10)?'':date.slice(5,10).replace('-','月')+'日 ')+date.slice(11,16);
 };
 const extra=()=>status?.bonus;
 const infinite=()=>extra()?.unlimitedUntil>clock();
 const left=k=>status?.daily?.[k]+(k==='high'?(extra()?.remaining||0):0);
 const budgetTime=k=>{
   if(!status)return 0;
   const until=status.levelRetry?.[k];
   return Number.isSafeInteger(until)&&until>clock()?until:status.state==='budget'?status.retryAt:0;
 };
 const waitingFor=()=>budgetTime(level)||status?.retryAt;
 const tight=()=>status?.tight??status?.windows?.some(w=>w.remaining<=1);
 function allowance(k){
   const later=when(budgetTime(k));
   if(later)return later+' 后再试';
   if(k==='off')return '不设每日次数';
   if(infinite())return '不限个人次数';
   if(!status?.daily)return '—';
   if(k==='high'&&extra()?.remaining)return '共剩 '+left(k)+' 次';
   return '剩 '+status.daily[k]+' / '+status.limits[k]+' 次';
 }
 function credits(){
   const c=extra();if(!c)return '';
   const hints=[];
   const stamp=t=>{
     const date=new Date((t+28800)*1000);
     return (date.getUTCMonth()+1)+'/'+date.getUTCDate()+' '+date.toISOString().slice(11,16);
   };
   if(infinite())hints.push('不限次至 '+stamp(c.unlimitedUntil));
   else if(c.dailyUntil>clock())hints.push('深度每天 '+status.limits.high+' 次至 '+stamp(c.dailyUntil));
   if(c.remaining){
     const n='加赠 '+c.remaining;
     const mix=infinite()?n:'今日 '+status.daily.high+' + '+n;
     const batch=Array.isArray(c.expiries)?c.expiries.filter(b=>Array.isArray(b)&&b.length===2&&b.every(Number.isSafeInteger)):[];
     if(batch.length>1){
       hints.push(`<details class="trial-batches"><summary>${mix} · 分批到期</summary>${batch.map(([t,k])=>`<div><span>${k} 次</span><span>${stamp(t)} 到期</span></div>`).join('')}</details>`);
     }else hints.push(mix+'（'+(!batch.length&&c.remaining>1?'最早 ':'')+stamp(c.nextExpiry)+' 到期）');
   }
   return hints.length?'<div class="trial-credit">'+hints.join('<br>')+'</div>':'';
 }
 function state(){
   if(!status)return 'checking';
   if(status.state!=='ready')return status.state;
   if(budgetTime(level))return 'budget';
   return !infinite()&&left(level)===0?'daily':'ready';
 }
 function brief(){
   if(browsing)return '不用 AI';
   switch(state()){
    case 'checking':return '查询中';
    case 'ready':return tight()?'共享余量少':level==='off'?'可用':infinite()?'不限次':'剩 '+left(level)+' 次';
    case 'daily':return '今日已用完';
    case 'rapid':case 'busy':return '繁忙';
    case 'offline':return '连接中断';
    default:return when(waitingFor())?when(waitingFor())+' 后再试':'共享暂停';
   }
 }
 function problem(code,at){
   const until=when(at);
   const pause=until?'预计北京时间 '+until+' 恢复。':'恢复时间待确认。';
   return ({
    daily:'本浏览器今日的'+names[level]+'次数已用完。可改用快速回答，或等到北京时间 0 点。',
    rapid:'请求过于频繁，请稍后再试。',busy:'同时使用的人较多，请稍后再试。',
    budget:'共享试用暂时达到使用上限。'+pause+(level!=='off'&&status?.state==='ready'&&!budgetTime('off')?'也可尝试快速回答。':''),exhausted:'服务商可用额度不足。'+pause,
    paused:'共享试用暂停。'+pause,offline:'暂时连不上共享服务。请刷新状态或使用自己的 Key。',
    large:'这份材料超过共享试用的长度限制，请分段或使用自己的 Key。',
    sensitive:'材料里可能含有密钥，请先移除。',
    length:'思考和正文用满了单次额度。请改用快速回答，或缩小问题范围。',
    empty:'模型没有返回正文。请切换到快速回答后重试。',
    incomplete:'模型没有完整返回，请稍后重试。',format:'这次返回的内容不完整，无法整理成方案。',
    expired:'本轮研究已结束，请重新提问。',duplicate:'这一步已经完成，请查看已有结果。',
    session:'试用状态已过期，请刷新后重试。',invalid:'无法识别本次研究请求，请刷新页面后重试。',
    rejected:'模型未接受这份材料，请缩短要求后再试。',timeout:'模型响应超时，请改用快速回答或稍后再试。',
    upstream:'模型服务暂时不可用，请稍后重试。'
   })[code]||'未收到完整结果，请稍后再试。';
 }
 function valid(s){
   return s&&Number.isSafeInteger(s.now)&&Number.isSafeInteger(s.retryAt)&&
    ['ready','exhausted','budget','paused','busy'].includes(s.state)&&
    ['low','high'].every(k=>Number.isSafeInteger(s.daily?.[k])&&s.daily[k]>=0&&s.daily[k]<=s.limits?.[k]&&Number.isSafeInteger(s.limits[k]));
 }
 function accept(s){
   if(!valid(s))return;
   status=s;stamp=Date.now();paint();
   clearTimeout(resetTimer);
   const next=[s.dayReset,s.retryAt,...Object.values(s.levelRetry||{}),s.bonus?.unlimitedUntil,s.bonus?.dailyUntil,s.bonus?.nextExpiry].filter(t=>Number.isSafeInteger(t)&&t>s.now).sort((a,b)=>a-b)[0];
   if(next)resetTimer=setTimeout(()=>{
     if(!document.hidden&&document.querySelector('[data-trial-button]'))refresh(true);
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
   const text=displayName();
   return `<button type="button" class="trial-button" data-trial-button aria-label="共享试用、思考程度和个人模型" aria-expanded="false" aria-haspopup="dialog">
   <span class="trial-light" data-state="${browsing?'ready':state()}"></span><span data-trial-name>${text}</span><small data-trial-balance>${brief()}</small>${icon('down',14)}</button>`;
 }
 function paint(){
   document.querySelectorAll('[data-trial-button]').forEach(el=>{
     const s=browsing?'ready':state(),short=brief();
     el.toggleAttribute('data-tight',!browsing&&s==='ready'&&!!tight());
    el.querySelector('.trial-light').dataset.state=s;
    el.querySelector('[data-trial-balance]').textContent=short;
     el.querySelector('[data-trial-name]').textContent=displayName();
     el.title=browsing?'只查数据，不调用 AI':'共享试用 · '+full[level]+' · '+short;
    el.setAttribute('aria-label',el.title+'，查看额度和切换模型');
   });
    if(state()==='ready'||browsing)hooks.restored?.();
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
    <p class="trial-muted trial-model"><a href="https://api-docs.deepseek.com/zh-cn/quick_start/pricing/" target="_blank" rel="noopener noreferrer" aria-label="DeepSeek V4.1 Flash 1214 官方模型说明">DeepSeek V4.1 Flash 1214</a></p>
     ${Object.keys(names).map(k=>`<button type="button" class="trial-row" data-choice="${k}" aria-pressed="${!browsing&&k===level}">
      <span>${full[k]}</span><span>${allowance(k)}</span>${k===level?icon('check',15):'<i></i>'}</button>`).join('')}
    ${credits()}<p class="trial-muted">每日次数 0 点重置（北京时间）</p>
    ${!infinite()&&status?.daily&&left('high')===0&&extra()?.earned<extra()?.cap?'<button class="trial-get" data-choice="reward">反馈使用体验，领 1 次深度思考 →</button>':''}
    ${note==='checking'?'<p class="trial-muted">正在查询…</p>':block||note==='daily'?`<p class="trial-alert" role="status">${problem(note,waitingFor())}</p>`:tight()?'<p class="trial-alert" role="status">全站共享余量较少，长任务可能需要等待。</p>':''}
     <button type="button" class="trial-browse" data-choice="browse" aria-pressed="${browsing}">${icon('books',15)} 只查数据，不调用 AI${browsing?icon('check',15):''}</button>
     <div class="trial-foot"><button type="button" data-choice="personal">使用自己的 API Key ${icon('right',14)}</button><button type="button" data-choice="redeem">使用激活码</button></div>`;
   const batches=menu.querySelector('.trial-batches');
   if(batches)batches.ontoggle=position;
   if(focus)menu.querySelector('[data-choice="'+focus+'"]')?.focus({preventScroll:true});
   position();
 }
 function choose(value){
    if(value!=='browse'&&!Object.hasOwn(names,value))return;
   if(hooks.locked()){toast('请先完成或停止当前研究。');return}
    browsing=value==='browse';
    if(browsing){
      consent=false;
      try{sessionStorage.removeItem('luwen.trial.consented');sessionStorage.setItem('luwen.browseOnly','yes')}catch{}
    }else{
      try{sessionStorage.removeItem('luwen.browseOnly')}catch{}
      level=value;put('level',level);
    }
   close();hooks.changed();paint();
   refresh();
 }
 function open(el){
   if(el===trigger){close(true);return}
   close();trigger=el;el.setAttribute('aria-expanded','true');
   menu=document.createElement('div');menu.className='trial-panel';menu.setAttribute('role','dialog');
   menu.setAttribute('aria-label','共享试用与额度');(el.closest('dialog[open]')||document.body).append(menu);
   render();refresh(true);
   menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
   menu.onclick=e=>{
    const item=e.target.closest('[data-choice]');if(!item)return;
    const choice=item.dataset.choice;
    if(choice==='refresh'){refresh(true);return}
    if(choice==='reward'||choice==='redeem'){
     close();luwenFeedback.open('trial','',null,choice==='redeem');return;
    }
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
 window.addEventListener('pageshow',()=>{if(document.querySelector('[data-trial-button]'))refresh()});
 window.addEventListener('pagehide',()=>{close();seq++;session=''});
 document.addEventListener('visibilitychange',()=>{
   if(!document.hidden&&document.querySelector('[data-trial-button]'))refresh();
 });
 function hasConsent(){
  try{if(sessionStorage.getItem('luwen.trial.consented')==='v1')consent=true}catch{}
  return consent;
 }
 function grant(){
  consent=true;
  try{sessionStorage.setItem('luwen.trial.consented','v1')}catch{}
 }
 function confirmShared(signal){
  if(signal.aborted||browsing)return Promise.reject(Error('已取消，未发送研究材料。'));
  if(hasConsent())return Promise.resolve();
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
    grant();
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
      accept({...err.status,tight:true,levelRetry:{...err.status.levelRetry,[depth]:err.retryAt}});
     }
     if(err.error==='session'){
       session='';
       // Session rejection happens before any reservation or model call.
       if(renew&&!signal.aborted){
        await refresh(true);
        if(session)return call(job,stage,input,signal,depth,false);
       }
     }
     const failure=Error(problem(err.error,err.retryAt));
     // Only a reservation explicitly rejected before generation is retryable.
     if(r.status===429&&err.error==='budget'&&Number.isSafeInteger(err.retryAt))failure.waitForBudget=err.retryAt;
     throw failure;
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
 async function waitForQuota(at,signal,identity){
   const seconds=at-clock();
   if(!Number.isSafeInteger(seconds)||seconds<1||seconds>90||signal.aborted||document.hidden)return false;
   const statusLine=document.querySelector('#pv-progress,#modelProgress,#rv-progress [role=status]');
   if(!statusLine||!statusLine.getClientRects().length)return false;
   const original=statusLine.textContent;
   await new Promise((resolve,reject)=>{
     let timer;
     const end=()=>{
       signal.removeEventListener('abort',abort);clearTimeout(timer);
       if(statusLine.isConnected)statusLine.textContent=original;
     };
     const abort=()=>{end();reject(Error('已停止本次请求。'))};
     const update=()=>{
       if(signal.aborted||hooks.identity()!==identity){abort();return}
       const left=at-clock();
       if(left<=0){end();resolve();return}
       if(statusLine.isConnected)statusLine.textContent='共享余量不足，约 '+left+' 秒后继续核对。';
       timer=setTimeout(update,1000);
     };
     signal.addEventListener('abort',abort,{once:true});update();
   });
   await refresh(true);
   if(signal.aborted||identity!==hooks.identity())throw Error('已停止本次请求。');
   return !!session&&status?.state==='ready'&&!document.hidden;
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
    let waited=false;
    if(record.sent.size&&['ready','budget'].includes(status?.state)&&budgetTime(depth))
      waited=await waitForQuota(budgetTime(depth),signal,identity);
    if(status?.state!=='ready')throw Error(problem(status.state,status.retryAt));
    if(budgetTime(depth))throw Error(problem('budget',budgetTime(depth)));
    if(!record.sent.size&&!infinite()&&left(depth)===0){
     await refresh(true);
     if(!session||status?.state!=='ready')throw Error(problem(status?.state||'offline',status?.retryAt));
     if(!infinite()&&left(depth)===0)throw Error(problem('daily'));
    }
    await confirmShared(signal);
    if(signal.aborted||identity!==hooks.identity())throw Error('本次研究已停止或模型已切换。');
    let text;
    try{text=await call(record.id,stage,input,signal,depth)}
    catch(e){
      if(waited||!record.sent.size||!e?.waitForBudget)throw e;
      if(!await waitForQuota(e.waitForBudget,signal,identity)||budgetTime(depth))throw e;
      text=await call(record.id,stage,input,signal,depth);
    }
    record.sent.add(stage);
    return text;
   };
   run.bindTrial=s=>groups.set(s,record);
   return run;
 }
 async function submit(kind,value){
   if(!['redeem','submit'].includes(kind))throw Error('无法提交。');
   for(let tries=0;tries<2;tries++){
     await refresh(tries>0);
     if(!session)throw Error('暂时连不上鹭问，请稍后再试。');
     const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),value?.images?.length?45000:20000);
     let x;
     try{
       const r=await fetch(new URL('../feedback/'+kind,base),policy(ctrl.signal,{client,session,value}));
       x=r.status===413?{error:'large'}:await r.json();
     }catch{throw Error('网络不稳定，请重试。')}finally{clearTimeout(timer)}
     if(x.error==='session'&&!tries)continue;
     if(x.error||!x.result)throw Error(({image:'无法识别图片，请换用 JPG 或 PNG。',large:'图片较大，请减少张数再试。',image_size:'图片较大，请先裁剪再试。',image_space:'暂时无法保存图片，可移除图片后提交。',busy:'正在处理其他图片，请稍后重试。',code:'激活码无效、已使用或已过期。',rapid:'提交太频繁，请稍后再试。',sensitive:'请先删除密钥或激活码。',empty:'请选择一项或写下意见。'})[x.error]||'未提交，请稍后重试。');
     seq++;accept(x.status);
     try{localStorage.setItem('luwen.trial.sync',random())}catch{}
     return x.result;
   }
 }
 window.addEventListener('storage',e=>{
   if(e.key==='luwen.trial.sync'){
     stamp=0;
     if(!document.hidden&&document.querySelector('[data-trial-button]'))refresh(true);
   }
 });
 return {badge,close,start,refresh,choose,browsing:()=>browsing,hasConsent,grant,confirmShared,
         perks:{submit,extra,refresh:()=>refresh(true),available:()=>status?.daily?left('high'):null},
         label:()=> '共享试用 · OpenDesign · DeepSeek V4.1 Flash · '+names[level]};
}
