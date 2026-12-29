/* Course results. Only bundled catalog URLs are interactive. Treat all other
   text, including model output and spreadsheet headings, as plain text. */
const courseView=(()=>{
 const o=courseOutput, rv=courseReview;
 const act=(id,label,value='',cls='c-link')=>`<button type="button" data-course="rv-${id}" data-value="${esc(value)}" class="${cls}">${label}</button>`;
 const line=(k,t)=>t?`<div class="r-line"><span>${k}</span><p>${esc(t)}</p></div>`:'';
 const small=(t,kind='')=>t?`<p class="c-footnote ${kind}">${esc(t)}</p>`:'';
 const warn=xs=>xs?.length?`<ul class="r-warnings">${xs.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
 const link=(v,t)=>/^https?:\/\//i.test(v||'')?out(v,t):esc(t);
 const mark=(text,type='')=>`<span class="r-tag ${type}">${esc(text)}</span>`;
 const fmt=s=>esc(s).replace(/\*\*([^*]{1,360})\*\*/g,'<strong>$1</strong>').replace(/\x60([^\x60]{1,360})\x60/g,'<code>$1</code>');
 function prose(text){
   const blocks=[],lines=text.split(/\r?\n/);
   let fence=false;
   for(let i=0;i<lines.length;i++){
     const t=lines[i],v=t.trim(),m=v.match(/^#{1,6}\s+(.+)/);
     if(v.startsWith('```')){fence=!fence;continue}
     if(fence){blocks.push('<div class="r-code">'+esc(t)+'</div>');continue}
     if(m){blocks.push('<h3>'+fmt(m[1])+'</h3>');continue}
     if(v.includes('|')&&/^\s*\|?\s*:?-{3,}:?\s*\|[\s:|-]+$/.test(lines[i+1]||'')){
       const row=(s,tag)=>'<tr>'+s.trim().replace(/^\||\|$/g,'').split('|').map(x=>'<'+tag+'>'+fmt(x.trim())+'</'+tag+'>').join('')+'</tr>';
       let table='<thead>'+row(v,'th')+'</thead>';i++;
       while(i+1<lines.length&&lines[i+1].includes('|'))table+=row(lines[++i],'td');
       blocks.push('<div class="r-scroll"><table>'+table+'</table></div>');continue;
     }
     if(/^[-*_]{3,}$/.test(v))blocks.push('<hr>');
     else if(/^\s*[-+*]\s/.test(t))blocks.push('<div class="r-bullet">'+fmt(v.slice(2))+'</div>');
     else if(v)blocks.push('<p>'+fmt(v)+'</p>');
   }
   return blocks.join('');
 }
 const original=s=>`<div class="c-between r-paper-tools"><h2>方案原文</h2><div class="c-bar">${act('copyDraft','复制')}${act('saveDraft','下载原文')}</div></div>
   <article class="r-prose" id="rv-raw">${prose(s.outline||s.draft)}</article>${proofView.referenceList(s,"first")}`;
 function header(s){
   return `<div class="r-head c-between">${act('back',icon('back',15)+' 修改作业','','c-muted')}
    <div class="c-bar">${s.canRestore?act('older','切换版本','','c-muted'):''}${act('amend','按新要求调整','','c-link')}${act('brief','查看题面','','c-muted')}<button type="button" data-course="disclose" class="c-muted">AI 使用记录</button></div></div>
    <h1>${esc(s.tab==='raw'?'课程方案':s.plan?.title||'课程方案')}</h1><small>${esc(o.detail(s.params))}</small>`;
 }
 const feedback=s=>`<div class="c-between r-paper-tools"><h2>复查意见</h2><div class="c-bar">${act('copyFeedback','复制')}${act('saveFeedback','下载意见')}</div></div>
   <article class="r-prose" id="rv-feedback">${prose(s.feedback)}</article>`;
 function waiting(s){
   const active=['checking','reviewing'].includes(s.phase),done=!!s.plan;
   const pending=s.phase==='checking'?'正在整理材料与分工…':'正在复查原方案…';
   if(done)return `<div class="r-load c-between" id="rv-progress"><span>已整理</span>${act('tab','查看小组计划','work','primary')}</div>`;
   const buttons=s.feedback?`<div class="r-tabs r-pre-tabs">${[['raw','原方案'],['feedback','复查意见']].map(([key,l])=>`<button type="button" data-course="rv-focus" data-value="${key}" aria-pressed="${s.tab===key}">${l}</button>`).join('')}
       <span class="r-pad-actions">${act(s.tab==='feedback'?'copyFeedback':'copyDraft','复制')}${act(s.tab==='feedback'?'saveFeedback':'saveDraft','下载')}</span></div>`:'';
   const options=`<div class="c-bar r-next"><div data-model-slot>${modelSession.badge()}</div>${proofView.button('begin',s.trace?.answer?'查看可行方案':s.trace?.current||s.trace?.pending?'继续核对数据':'核实数据','','primary')}${s.feedback?'':act('followup','复查方案','','secondary')}${act('retry',s.params.members===1?'整理个人安排':s.params.members?'安排小组分工':'安排进度','',s.imported?'primary':'secondary')}${act('quickFile','核对已有表格','','c-link')}${sourceView.btn('begin',s.findings?'手动核查结果':'用 AI 列出核对项')}</div>`;
   return `<div class="r-prep" id="rv-progress">
     ${s.error?`<p role="alert" class="c-amber">${esc(s.error)}</p>`:''}
     ${active?`<div class="c-between r-load"><span role="status">${pending}</span>${act('cancel','停止')}</div>`:options+small(s.findings?'可返回已有核查结果。':'已有表格可在本机核对，不调用 AI。')}
     ${buttons}</div>`;
 }
 function work(s){
   const p=s.plan;
   const tasks=p.tasks.map((t,i)=>`<li class="r-task"><div class="r-when">${o.days(t)}<small>${esc(o.people(t,p.params))}</small></div>
     <div><h3>${esc(t.name)}</h3><p>${esc(t.work)}</p><p class="r-give">交付　${esc(t.output)}</p></div></li>`).join('');
   const notes=o.cautions(p);
   const reminder=notes.length?`<section class="r-cautions"><div class="c-between"><strong>安排前请核对</strong>${notes.length>1?act('tab','查看全部 '+notes.length+' 项','checks'):''}</div>${warn(notes.slice(0,1))}</section>`:'';
   return `<div class="c-between"><h2>${p.params.members===1?'个人安排':'分工草稿'}</h2>${act('edit','调整分工与日期')}</div>
    <ol class="r-jobs">${tasks}</ol>${!tasks?small('暂未排出任务。请参照首稿添加。'):''}
    ${reminder}<section class="r-start"><div><h2>建议先试</h2><p>${esc(p.first||'请先对照作业要求。')}</p></div><div><h3>继续条件</h3><p>${esc(p.pass||'待确认。')}</p></div></section>
    ${p.fallback?`<div class="r-alt"><h3>遇到阻碍时</h3><p>${esc(p.fallback)}</p></div>`:''}`;
 }
 function checks(s){
   const p=s.plan;
   return `${s.feedback?feedback(s):''}<h2>逐项核对</h2>${small('原句只供定位。勾选的修改建议会随分工导出，原方案保持不变。')}
    ${warn(o.cautions(p))}
    ${p.requirements.map((r,i)=>{
       const a=p.anchors[i];
       return `<details class="r-rule" ${r.status!=='linked'?'open':''}>
        <summary>${mark(o.labels[r.status],r.status==='linked'?'':'notice')}<strong>${esc(r.rule)}</strong></summary>
        ${line('题面',a.quote||'未找到对应要求，请对照原文。')}${line('首稿',a.proof||'未定位到能对应的原句。')}
        ${line('修改建议',r.fix)}
        ${r.fix?`<label class="r-choose"><input type="checkbox" data-amend="${i}" ${s.chosen?.has(i)?'checked':''}>加入小组安排和交接</label>`:''}
       </details>`;
    }).join('')}
    ${s.personal.length?'<h3 class="r-pad">本组补充清单</h3>'+warn(s.personal):''}`;
 }
 function sampleInfo(f){
   return f.matches.map(h=>`<div class="r-match">${esc(DB.verifySpec.labels[h.kind])}　${link(h.url,h.title)}　${esc(h.label)}　${esc(h.date)}
    ${h.sample?`<div>${link(h.sample.url,h.sample.label||'样本快照')} · ${h.sample.filled}/${h.sample.rows} 行有值 · ${esc(h.sample.date)}</div>`:''}</div>`).join('');
 }
 function material(s,i){
   const p=s.plan,m=p.materials[i],ev=p.evidence[i],r=s.reports[i],n=s.notes[i];
   const camp=ev.campus.map(x=>`<div class="r-lib">${link(x.url,x.name)}　${esc(o.access[x.access])}${x.until?' · '+esc(x.until):''}
      ${small([x.requirement?.text,...x.cautions].filter(Boolean).join(' · '))}</div>`).join('');
   const reg=ev.registry.map(x=>`<div class="r-lib">${link(x.url,x.title)}　${small(x.note)}</div>`).join('');
   const fields=m.fields.map((f,j)=>{
     const q=ev.fields[j],t=r?.fields[j];
     return `<tr><td><b>${esc(f.name)}</b>${small(f.unit)}</td><td>${f.column?'<code>'+esc(f.column)+'</code>':'—'}${small(o.trace[q.status])}${sampleInfo(q)}</td>
       <td>${!t?'未核表':t.actual?esc(t.actual)+small(o.mapped[t.status]+' · 有值 '+t.valid+'/'+r.scopedRows+' · 数值 '+t.numeric):mark(o.mapped[t.status],'notice')}</td></tr>`;
   }).join('');
   const label=n?.state==='no'?'取材受阻':r?(r.complete===null?'已读表，待确认':r.complete+' 行符合检查条件'):n?.state==='yes'?'已自行核对':camp?'有馆藏入口':(ev.fields.some(f=>f.matches.length)?'有同名条目':'待核实');
   return `<details class="r-material" id="rv-m-${i}" ${(s.open||[0]).includes(i)?'open':''}>
    <summary><div><strong>${esc(m.name)}</strong>${small([rv.spec.kinds[m.kind],m.source].filter(Boolean).join(' · '))}</div>${mark(label,n?.state==='no'?'notice':'')}</summary>
    <div class="r-mbody">${line('去哪里',m.lead)}${line('口径',m.scope)}${camp}${reg}
     ${fields?`<div class="r-scroll"><table class="r-grid"><thead><tr><th>所需字段</th><th>建议列名与字典</th><th>本次文件</th></tr></thead><tbody>${fields}</tbody></table></div>`:''}
     ${line('怎么验',m.test)}${line('备选',m.backup)}
     ${r?`<div class="r-result"><b>${esc(o.localReport(r)[0])}</b>
       ${r.keys.length?small('主键　'+r.keys.join(' + ')+' · 空键 '+r.badKeys+' 行 · 重复 '+r.duplicateKeys+' 组'):''}
       ${r.period?small('实际年份 '+r.period.start+'–'+r.period.end+' · '+r.period.count+' 个年份'):''}
       ${r.completeGaps?.length?small('没有合格记录的年份　'+o.gaps(r.completeGaps)):''}
       ${r.minimum?small('最低 '+r.minimum+' 行'+(r.complete===null?' · 未判定':r.complete<r.minimum?' · 未达到':' · 数量达标')):''}
       ${warn([...r.issues,...r.warnings])}</div>`:''}
     ${n?small([o.manual[n.state],n.note].filter(Boolean).join(' · ')):''}
     <div class="c-bar r-actions">${m.fields.length?act('table',r?'重新核表':'用自己的表核对',i,'secondary'):''}
       ${act('material','修订材料与字段',i)}${act('confirm','记录核对结果',i)}${r?act('discard','移除表格结果',i,'c-muted'):''}</div>
    </div></details>`;
 }
 function materials(s){
   return `<div class="c-between"><h2>材料与字段</h2>${act('library',icon('search',15)+' 厦大馆藏')}</div>
    ${small('模型提供取材线索。馆藏入口、同名目录条目和你手上的记录分别核对。')}
    ${s.plan.materials.some(m=>m.fields.length)||s.params.mode==='data'?`<div class="c-bar">${act('join',icon('grid',15)+' 核对两表交集')}${s.join?act('unjoin','清除交集','','c-muted'):''}</div>`:''}
    ${s.join?`<div class="r-result">${s.join.map(x=>`<p>${esc(x)}</p>`).join('')}</div>`:''}
    ${s.plan.materials.map((_,i)=>material(s,i)).join('')||small('没有读到材料清单，请先查看首稿。')}<div class="r-pad">${act('material','＋ 添加材料',s.plan.materials.length)}</div>`;
 }
 function body(s){
   const p=s.plan;
   const count=p.requirements.filter(r=>r.fix).length+o.cautions(p).length;
   const tabs=[['raw','原方案'],['checks',s.feedback?'复查意见':'逐项核对'+(count?' · '+count:'')],['materials','材料与字段'],['work',p.params.members===1?'个人安排':'小组分工']];
   return `<div class="r-tabs">${tabs.map(([k,l])=>`<button type="button" data-course="rv-tab" data-value="${k}" aria-pressed="${s.tab===k}">${l}</button>`).join('')}</div>
    <section id="rv-panel">${s.tab==='raw'?courseBridge.original(s,original(s)):s.tab==='work'?courseBridge.original(s,work(s),p.params.members===1?'个人安排':'小组分工'):({checks,materials})[s.tab](s)}</section>`;
 }
 function beforeRevision(s){
   if(!s.trace?.answer||s.traceOpen||s.plan||s.phase!=='draft')return '';
   return '<p class="c-footnote">这是初稿。可行方案包含最近一次数据核验结果。</p>';
 }
 function show(s,top=true){
   if(s.traceOpen){
     setPage('course',`<div class="cw r-view pv-view ${!s.sourcesOnly?'researchView cr-view':''} ${!s.sourcesOnly&&(!s.trace?.answer||s.trace.tab==='answer')?'cb-wide':''}">${proofView.panel(s)}${s.trace?.answer?luwenFeedback.rating('course'):''}<div id="c-error" role="alert" class="c-live"></div></div>`,top);
     const index=$('pv-sections');
     if(index){
       const headings=[...document.querySelectorAll('#pv-answer h3')];
       if(headings.length>=3){
         headings.forEach((h,i)=>index.add(new Option(h.textContent.slice(0,85),i)));
         index.hidden=false;
         index.onchange=()=>{
           if(index.value==='')return;
           const h=headings[Number(index.value)];
           h.tabIndex=-1;h.focus({preventScroll:true});h.scrollIntoView({block:'start'});index.value='';
         };
       }
     }
     courseResult.mount(s);modelSession.update();return;
   }
   if(!s.verifying&&s.plan&&s.tab==='work'){
     const tools=`<div class="cr-line cr-group-actions"><div class="c-bar">
       ${act('tab','逐项核对','checks') }${act('tab','材料与字段','materials')}
       ${act('quickFile','核对已有表格')}${proofView.button('begin',s.trace?.answer?'查看核验结果':'核实数据')}</div>
       <div class="c-bar">${act('export','导出与交接')}${act('share',icon('copy',16)+(s.params.members===1?' 预览安排':' 预览分工'),'','primary')}</div></div>`;
     setPage('course',`<div class="cw r-view researchView cb-wide cr-view">${courseResult.organized(s,work,original,tools)}${luwenFeedback.rating('course')}<div id="c-error" role="alert" class="c-live"></div></div>`,top);
     courseResult.mount(s);modelSession.update();return;
   }
   if(s.verifying){setPage('course',`<div class="cw r-view lv-view">${sourceView.panel(s)}<div id="c-error" role="alert"></div></div>`,top);return}
   const bar=s.plan?`<div class="c-bar r-exports">${proofView.button('begin',s.trace?.answer?'查看可行方案':'核实数据','','primary')}${act('quickFile','核对已有表格','','c-link')}${sourceView.btn('begin',s.findings?'手动核查结果':'用 AI 列出核对项')}${act('share',icon('copy',16)+(s.params.members===1?' 预览安排':' 预览分工'),'','secondary')}${act('export','导出与交接')}</div>`:'';
   const data=!s.plan&&!s.feedback?courseBridge.reference(s):'';
   const initial=s.plan||s.feedback?'':data?courseBridge.jump()+courseBridge.paired(original(s),data):original(s);
   setPage('course',`<div class="cw r-view ${data||s.plan&&['raw','work'].includes(s.tab)?'cb-wide':''} ${s.trace?.current?'cb-verified':''}"><div id="rv-title">${header(s)}${bar}</div>
     ${beforeRevision(s)}
     ${s.plan?body(s):waiting(s)+(s.feedback?`<article class="r-prose" id="${s.tab==='feedback'?'rv-feedback':'rv-raw'}">${prose(s.tab==='feedback'?s.feedback:s.draft)}</article>`:initial)}${luwenFeedback.rating('course')}<div id="c-error" role="alert" class="c-live"></div></div>`,top);
   modelSession.update();
 }
 function preserve(s){
   // A background check must never move the paragraph being read.
   if($('rv-progress')&&window.scrollY>120){
     $('rv-progress').outerHTML=waiting(s);modelSession.update();
     if(s.plan)toast('已整理，可返回顶部查看计划');else if(s.feedback&&s.phase==='reviewed')toast('复查完成，可返回顶部查看意见');
   }else show(s,false);
 }
 return {act,line,warn,small,mark,show,preserve,prose};
})();
