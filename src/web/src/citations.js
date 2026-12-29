/* Only the user's deliberate edits can create an external citation. These
   notes are outside automated evidence, model history and file previews. */
const userSources=(()=>{
 const tokens=/https?:\/\/[^\s<>"“”‘’'（）【】《》，。；、！？]+/gi;
 const trim=s=>s.replace(/[.,:;!?]+$/,'').replace(/(?:\)|\])+$/g,m=>m[0]===')'&&(s.match(/\(/g)||[]).length>=(s.match(/\)/g)||[]).length?m:'');
 const secret=/(?:[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|(?:authorization|token|auth|access[-_]?key|api[-_]?key|secret|signature|password|sid|session|code)[\s=\/:]+[\w+.-]{5,}|(?:sk-|ghp_|github_pat_|ms-|bearer\s+|AIza)[\w+.-]{10,}|(?:^|\/)[a-z0-9_-]{38,}(?=$|[./]))/i;
 function address(value){
   const raw=String(value);
   if(!/^https?:\/\/[^/]/i.test(raw)||raw.length>1200||/[\\\s?@<>"']/.test(raw)||secret.test(raw))return '';
   try{
     const url=new URL(raw),h=url.hostname;
     if(!h.includes('.')||url.username||url.password||url.port||url.search||
         !/^[a-z0-9.-]+\.[a-z]{2,32}$/i.test(h)||/(?:^|\.)(?:localhost|test|local|invalid|internal|home|lan|onion|example)$/i.test(h))return '';
     if(url.hash&&!/^#page=[1-9]\d{0,4}$/.test(url.hash))return '';
     const path=decodeURIComponent(url.pathname);
     if(/[\\?&#@=<>"]|%[\dA-Fa-f]{2}|(?:^|\/)\.\.?(?:\/|$)/.test(path)||secret.test(path)||
        /(?:^|\/)(?:share|shar(e|ing)link|private|personal|user|users|account|invite|auth|login|oauth|signin|register|reset|profile|session|token|secret|密钥)(?:\/|$)/i.test(path)||
        /(?:^|\D)(?:1[3-9]\d{9}|\d{17}[\dXx])(?:\D|$)/.test(path)||!modelSession.secretFree(path)||!modelSession.secretFree(url.href))return '';
     return url.href;
   }catch{return ''}
 }
 function inspect(value){
   const urls=[],rejected=[];
   const text=String(value||'').replace(tokens,chunk=>{
     const raw=trim(chunk),url=address(raw);
     if(url){if(!urls.includes(url))urls.push(url)}else rejected.push(raw);
     return chunk.slice(raw.length);
   });
   return {urls,rejected,text};
 }
 function normalize(value){
   if(!value||typeof value!=='string')return '';
   const lines=value.replace(/\r\n?/g,'\n').replace(/\t/g,'　').split('\n').map(s=>s.trim()).filter(Boolean);
   const text=lines.join('\n');
   if(text.length>6000||!modelSession.secretFree(text))throw Error('请只保留公开的出处和原值，不能包含密钥，最多 6000 字。');
   const checked=inspect(text);
   if(checked.rejected.length||checked.urls.length>20)throw Error('请只保留不带参数的公开网址，最多 20 条。');
   if(checked.text.split('\n').some(t=>secret.test(t)||/\b(?:file|data|javascript|ftp|mailto|blob):|(?:^|\s)(?:[a-z]:[\\/]|\\\\)|\bwww\./i.test(t)||
      courseIntake.scrub(t)!==t.trim()))throw Error('请移除联系方式、账号、私人路径或可疑号码后再保存。');
   return text;
 }
 function safe(s){
   try{return normalize(s)}catch{return ''}
 }
 function propose(input){
   const raw=String(input||''),checked=inspect(raw),links=checked.urls.slice(0,20);
   const data=/原(?:始)?(?:数|值|表)|补(?:上|入|充)|已(?:查到|拿到|有|找到|实测|取得|下载|读取|核实|知)|实测|附表|字段|表头|来源|出处|以下(?:是|为).*数据|[.](?:xlsx?|csv|pdf)\b/i.test(raw);
   if(!links.length&&(!data||!/(?:原[值数]|手填|我(?:查|找|拿|抄|填|录|提供|给|补)|已(?:有|取得|下载|拿到|实测|读到)|以下是|补(?:上|入|充)|列名[：:]|表头[：:]|[.](?:xlsx?|csv)\b)/i.test(raw)))return '';
   const lines=checked.text.split(/\n/).map(t=>courseIntake.scrub(t)).filter(t=>
     t&&t.length<=1024&&!secret.test(t)&&!/\[(?:链接|个人信息|邮箱|号码|密钥)\]|[\\]|^[：:、，。]+$/.test(t)&&
     (/(?:\d[\d,.]*).{1,80}\d/.test(t)||/表头|字段|列名|单位|计量口径|[.](?:xlsx?|csv|pdf)\b/i.test(t)));
   return safe([...new Set([...links,...lines])].join('\n'))||safe(links.join('\n'));
 }
 function combine(...texts){
   const parts=texts.filter(Boolean).flatMap(t=>t.trim().split('\n'));
   return [...new Set(parts.filter(Boolean))].join('\n');
 }
 function render(text,markdown=false){
   const v=safe(text);if(!v)return '';
   const md=t=>t.replace(/[\\\x60*_{}\[\]()<>!|#]/g,'\\$&').replace(/^\s*(?=[=+@\->])/,'\\');
   const rows=v.split('\n').map(line=>{
     let end=0,result='';
     for(const m of line.matchAll(tokens)){
       const raw=trim(m[0]),url=address(raw);if(!url)continue;
       const h=line.slice(end,m.index);
       result+=markdown?md(h)+'<'+url+'>':esc(h)+'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer nofollow">'+esc(url)+'</a>';
       end=m.index+raw.length;
     }
     return result+(markdown?md:esc)(line.slice(end));
   });
   return rows.join(markdown?'  \n':'<br>');
 }
 function editor(initial,save,{heading='补充出处与原值',skip=null,label='保留到本版',info='仅随本版方案导出。请确认来源可以公开，原值和口径由你核对。'}={}){
   showDialog(heading,`<section class="referenceEdit">
     <p>${esc(info)}</p><textarea class="pastetext" id="sourceNote" aria-label="公开网址、出处和原值" placeholder="粘贴公开网址、表名、字段或原值…" maxlength="6000">${esc(initial||'')}</textarea>
     <p id="sourceNoteError" role="alert"></p><div class="dialog-tail">
     ${skip?'<button type="button" id="skipNote" class="ghost">不附材料</button>':''}
     <button type="button" id="keepNote" class="primary">${esc(label)}</button></div></section>`);
   const input=$('sourceNote');input.focus();input.setSelectionRange(0,0);
   $('keepNote').onclick=()=>{
     let value;
     try{value=normalize(input.value)}catch(e){$('sourceNoteError').textContent=e.message;return}
     $('modal').close();save(value);
   };
   if(skip)$('skipNote').onclick=()=>{$('modal').close();skip()};
 }
 function preview(state,action){
   if(!state?.references&&!state?.offered)return '';
   return `<aside class="manualRef">${state.references?`<details><summary>已附自己提供的出处与原值</summary><p>${render(state.references)}</p></details>`:''}
    ${action(state.offered?'核对并加入补充材料':'编辑出处')}</aside>`;
 }
 function review(state,after,whenExport=false){
   if(!state)return;
   if(whenExport&&!state.offered){after();return}
   const skip=whenExport?()=>after():null;
   editor(combine(state.references,state.offered),value=>{
     state.references=value;state.offered='';after();
   },{skip,info:'仅保留你确认可分享的文字和公开网址，随方案导出。手填材料仍需核对。'});
 }
 function confirmation(value){
   const {urls,rejected}=inspect(value);
   const prompt=urls.length?`<label class="keep-refs"><input type="checkbox" id="include-refs"> 将 ${urls.length} 条公开网址作为出处随方案导出</label>
     <div class="ref-preview">${urls.map(x=>esc(x)).join('<br>')}</div>`:'';
   const blocked=rejected.length?`<p>另有 ${rejected.length} 条含参数或私人路径的网址已省略。</p>`:'';
   return prompt||blocked?`<section class="referenceConfirm">${prompt}${blocked}</section>`:'';
 }
 function capture(state,value){
   const {urls,rejected}=inspect(value);
   if(!urls.length&&!rejected.length)return true;
   let block=$('ref-check');
   if(!block||block.source!==value){
     block?.remove();
     block=document.createElement('div');block.id='ref-check';block.source=value;
     block.innerHTML=confirmation(value)+'<p>正文中的网址会替换为「[链接]」。确认后请再次保存。</p>';
     $('c-modal-error').before(block);block.scrollIntoView({block:'center'});return false;
   }
   if(block.querySelector('input')?.checked)state.references=normalize(combine(state.references,urls.join('\n')));
   return true;
 }
 return {address,inspect,normalize,safe,propose,combine,render,editor,preview,review,confirmation,capture};
})();
