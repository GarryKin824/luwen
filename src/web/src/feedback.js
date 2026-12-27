/* Only the explicit selection and optional comment go to the inbox. */
const luwenFeedback=(()=>{
 const url='https://garrykin-luwen.ms.show/feedback.html';
 const moods={good:'有帮助',fair:'一般',poor:'没帮上'};
 const topics={sources:'来源不匹配',field:'字段有误',access:'数据拿不到',plan:'方案不适用',group:'分工或进度',usability:'操作不便',speed:'响应慢',idea:'改进建议',other:'其他'};
 const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const bubble='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M20 13.5a4 4 0 0 1-4 4h-5L5 21v-4a4 4 0 0 1-2-3.8V7a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4Z"/><path d="M7 8h9M7 12h6"/></svg>';
 const date=t=>{const d=new Date((t+28800)*1000);return (d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日 '+d.toISOString().slice(11,16)};
 let api,dialog,draft;
 function entry(area,label='反馈',id=''){
   return `<button type="button" data-fb="${area}" data-source-id="${safe(id)}" class="fb-entry">${label}</button>`;
 }
 function rating(area){
   if(!api)return '';
   return `<div class="fb-rate"><span>这次有帮助吗？</span>${Object.entries(moods).map(([k,v])=>`<button type="button" data-fb="${area}" data-mood="${k}">${v}</button>`).join('')}</div>`;
 }
 function mount(transport){
   api=transport;
   const head=document.querySelector('header .topline');
   if(head)head.insertAdjacentHTML('beforeend',`<button type="button" class="fb-top" data-fb="auto" aria-label="意见反馈" title="意见反馈">${bubble}<span>反馈</span></button>`);
   document.addEventListener('click',e=>{
     const b=e.target.closest('[data-fb]');if(!b)return;
     const area=b.dataset.fb==='auto'?({result:'research',course:'course',finder:'database',saved:'database',home:'home',modelError:'research'}[S.view]||'other'):b.dataset.fb;
     const source=b.dataset.sourceId?sourceMap.get(b.dataset.sourceId):null;
     open(area,b.dataset.mood||'',source);
   });
 }
 function open(area,mood='',source=null,redeem=false){
   if(!api){window.open(url,'_blank','noopener,noreferrer');return}
   if(dialog?.open)return;
   const d=document.createElement('dialog');
   dialog=d;
   d.className='fb-dialog';d.setAttribute('aria-labelledby','fb-title');
   const ref=source?source.name.slice(0,110):'';
   const hosted=document.body.hasAttribute('data-feedback-page');
   const box=selector=>d.querySelector(selector);
   const labels=(items,name)=>Object.entries(items).map(([k,v])=>`<button type="button" data-${name}="${k}" aria-pressed="${name==='rate'&&mood===k}">${v}</button>`).join('');
   d.innerHTML=`<form class="fb-form"><div class="fb-head"><h2 id="fb-title">${redeem?'使用激活码':'意见反馈'}</h2>
    ${hosted?'<a href="./">返回鹭问</a>':'<button type="button" data-close aria-label="关闭">×</button>'}</div>
    <div class="fb-body">${redeem?`<label>激活码<input type="text" autocomplete="off" spellcheck="false" maxlength="64" placeholder="粘贴激活码" required></label>
    <small>仅可兑换一次，权益保留在当前浏览器。请在常用设备上兑换。</small>`:`
    ${ref?`<div class="fb-source">${safe(ref)}</div>`:''}
    <div class="fb-tip" role="status"></div>
    <div class="fb-options fb-moods" aria-label="评价">${labels(moods,'rate')}</div>
    <div class="fb-options" aria-label="问题类型">${labels(topics,'tag')}</div>
    <label for="fb-text">补充说明 <span>选填</span></label>
    <textarea id="fb-text" autocomplete="off" rows="3" maxlength="1200" placeholder="哪一步不方便？你希望怎么改？"></textarea>
    <small>不会附带原题、对话或文件。请勿填写个人信息和密钥。</small>`}</div>
    <p class="fb-error" role="alert"></p>
    <button type="submit" class="fb-go">${redeem?'确认兑换':'提交反馈'}</button></form>`;
   document.body.append(d);
   const form=box('form'),submit=box('[type=submit]'),error=box('.fb-error');
   let submitting=false,done=false;
   const close=()=>{if(!submitting){d.close();if(hosted)location.assign('./')}};
   d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null},{once:true});
   d.addEventListener('cancel',e=>{if(submitting||hosted)e.preventDefault()});
   if(box('[data-close]'))box('[data-close]').onclick=close;
   d.onclick=e=>{
     if(submitting||done)return;
     if(e.target===d&&!hosted){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}
     const b=e.target.closest('[data-rate],[data-tag]');if(!b)return;
     const pressed=b.getAttribute('aria-pressed')==='true';
     if(b.dataset.rate)d.querySelectorAll('[data-rate]').forEach(x=>x.setAttribute('aria-pressed','false'));
     b.setAttribute('aria-pressed',String(!pressed));error.textContent='';
   };
   const tip=()=>{
    if(!box('.fb-tip'))return;
    const count=api.extra()?.earned||0;
    box('.fb-tip').textContent=count>=3?'今日已领满 3 次，仍可提交反馈。':('提交送 1 次深度思考 · 有效 7 天 · 今日可领 '+(3-count)+' 次。');
   };
   tip();d.showModal();
   if(hosted)document.title='意见反馈 · 鹭问';
   api.refresh().then(tip);
   form.onsubmit=async e=>{
     e.preventDefault();if(done){close();return}if(submitting)return;
     let value;
     if(redeem)value=box('input').value.trim();
     else{
       const rating=box('[data-rate][aria-pressed=true]')?.dataset.rate||'';
       const tags=[...d.querySelectorAll('[data-tag][aria-pressed=true]')].map(x=>x.dataset.tag);
       const text=box('textarea').value.trim();
       if(!rating&&!tags.length&&!text){error.textContent='选一项或写下意见就能提交。';return}
       if((!hosted&&!modelSession.secretFree(text))||/(?:sk-|ghp_|github_pat_|ms-|bearer\s+)[\w.-]{10,}|\bLW-(?:[A-Z2-7]{4}-){5}[A-Z2-7]{4}/i.test(text)){error.textContent='请先移除密钥和激活码。';return}
       const content={area,rating,tags,text,source:ref},sig=JSON.stringify(content);
       if(!draft||draft.sig!==sig)draft={sig,id:uid()};
       value={...content,id:draft.id};
     }
     submitting=true;error.textContent='';
     form.querySelectorAll('button,textarea,input').forEach(x=>x.disabled=true);
     const original=submit.textContent;submit.textContent=redeem?'兑换中…':'提交中…';
     try{
       const receipt=await api.submit(redeem?'redeem':'submit',value);
       done=true;draft=null;
       const bonus=api.extra(),n=api.available();
       const headline=redeem?(receipt.already?'此浏览器已激活':'激活成功'):receipt.rewarded?'已加赠 1 次深度思考':'感谢你的反馈';
       const summary=redeem?(bonus?.unlimitedUntil?'个人不限次至 '+date(bonus.unlimitedUntil):'当前可用深度思考 '+n+' 次，详情见共享菜单。'):
        receipt.rewarded?'有效期至 '+date(receipt.expires)+'（北京时间）。'+(bonus?.unlimitedUntil?'':'当前共剩 '+n+' 次。'):'反馈已收到，今天的 3 次奖励已领完。';
       box('.fb-body').innerHTML=`<div class="fb-success"><strong>${headline}</strong><p>${safe(summary)}</p></div>`;
       submit.textContent=hosted?'打开鹭问':'完成';
       submit.disabled=false;if(box('[data-close]'))box('[data-close]').disabled=false;submit.focus();
     }catch(err){
       form.querySelectorAll('button,textarea,input').forEach(x=>x.disabled=false);
       submit.textContent=original;error.textContent=err.message||'暂时无法提交，请稍后重试。';
     }finally{submitting=false}
   };
 }
 return {mount,open,entry,rating};
})();
