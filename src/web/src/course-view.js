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
     const t=lines[i],v=t.trim(),m=v.match(/^#{1,6}\s+(.+)/),line=`data-line="${i}"`;
     if(v.startsWith('```')){fence=!fence;continue}
     if(fence){blocks.push('<div '+line+' class="r-code">'+esc(t)+'</div>');continue}
     if(m){blocks.push('<h3 '+line+'>'+fmt(m[1])+'</h3>');continue}
     const grid=courseOutline.table(lines,i);
     if(grid){
       const row=(values,tag)=>'<tr>'+values.map(x=>'<'+tag+'>'+fmt(x)+'</'+tag+'>').join('')+'</tr>';
       const table='<thead>'+row(grid.heads,'th')+'</thead><tbody>'+grid.rows.map(r=>row(r,'td')).join('')+'</tbody>';
       const blank=!grid.rows.length||grid.rows.every(r=>r.every(x=>!x||/^(?:[_—-]+|待填写?|…+|示例)$/.test(x)));
       const tools=grid.heads.every(Boolean)?`<div class="cr-table-actions">
         <span>${blank?'空白模板':'表格'} · ${grid.heads.length} 列</span>
         ${act('result-template',icon('download',15)+' 下载空表 CSV')}
         ${!blank&&grid.rows.every(r=>r.length===grid.heads.length)?act('result-exportGrid','下载含内容的表格'):''}</div>`:'';
       blocks.push(`<div class="cr-sheet" ${line}>${tools}<div class="r-scroll" tabindex="0" aria-label="表格，可横向滚动"><table>${table}</table></div></div>`);
       i=grid.end;continue;
     }
     if(/^[-*_]{3,}$/.test(v))blocks.push('<hr>');
     else if(/^\s*[-+*]\s/.test(t))blocks.push('<div '+line+' class="r-bullet">'+fmt(v.slice(2))+'</div>');
     else if(v)blocks.push('<p '+line+'>'+fmt(v)+'</p>');
   }
   return blocks.join('');
 }
 const original=s=>`<div class="c-between r-paper-tools"><h2>方案原文</h2><div class="c-bar">${act('copyDraft','复制')}${act('saveDraft','下载原文')}</div></div>
   <article class="r-prose" id="rv-raw">${prose(s.outline||s.draft)}</article>${proofView.referenceList(s,"first")}`;
 function utility(s){
   const active=['checking','reviewing'].includes(s.phase)||s.trace?.busy;
   if(active)return '';
   return `${userSources.preview(s,t=>act('refs',t))}<div class="cr-utility">${act('back',icon('back',14)+' 返回题面','','c-muted')}
     ${s.references?'':act('refs','补充出处','','c-muted')}
     <button type="button" data-course="disclose" class="c-muted">AI 使用记录</button></div>`;
 }
 const feedback=s=>`<div class="c-between r-paper-tools"><h2>复查意见</h2><div class="c-bar">${act('copyFeedback','复制')}${act('saveFeedback','下载意见')}</div></div>
   <article class="r-prose" id="rv-feedback">${prose(s.feedback)}</article>`;
 function waiting(s){
   const active=['checking','reviewing'].includes(s.phase);
   const pending=s.phase==='checking'?'正在按作业要求整理分工…':'正在复查原方案…';
   if(s.plan)return `<div class="r-load c-between" id="rv-progress"><span>已整理</span>${act('tab','查看小组计划','work','primary')}</div>`;
   if(active)return `<div class="r-prep" id="rv-progress"><div class="c-between r-load"><span role="status">${pending}</span>${act('cancel','停止')}</div></div>`;
   const notes=s.feedback?`<div class="r-tabs r-pre-tabs">${[['raw','原方案'],['feedback','复查意见']].map(([k,v])=>act('focus',v,k,s.tab===k?'here':'c-link')).join('')}</div>`:'';
   const buttons=s.topics&&courseOutline.build(s).choices.length?'':`<div class="c-bar r-next">
     <div data-model-slot>${modelSession.badge()}</div>
     ${proofView.button('begin',s.trace?.answer?'查看核验结果':s.trace?.current||s.trace?.pending?'继续核对数据':'查找数据','','primary')}
     ${act('retry',s.params.members===1?'整理个人安排':'整理分工','','secondary')}
     ${s.feedback?'':act('followup','复查方案','','c-link')}</div>`;
   return `<div class="r-prep" id="rv-progress">
    ${s.error?`<p role="alert" class="c-amber">${esc(s.error)}</p>`:''}${buttons}${notes}</div>`;
 }
 function work(s){
   const p=s.plan;
   const {members,days}=p.params;
   const who=t=>members>1&&t.people.length===members?'全组':o.people(t,p.params);
   const filter=members>1&&p.tasks.some(t=>t.people.length&&t.people.length<members);
   const unassigned=members?p.tasks.filter(t=>!t.people.length).length:0;
   const options=filter?select('member-tasks',[['','全组任务'],...Array.from({length:members},(_,i)=>[String(i+1),'组员 '+(i+1)])],'','按成员查看任务'):'';
   const windowBar=t=>days>1&&t.start>=1&&t.day>=t.start&&t.day<=days?
     `<i aria-hidden="true" class="cr-window"><b style="margin-left:${100*(t.start-1)/days}%;width:${100*(t.day-t.start+1)/days}%"></b></i>`:'';
   const tasks=p.tasks.map((t,i)=>`<li class="r-task" data-person="${t.people.join(' ')}"><div class="r-when">${o.days(t)}<small>${esc(who(t))}</small>${windowBar(t)}</div>
     <div><h3>${esc(t.name)}</h3><p>${esc(t.work)}</p><p class="r-give">交付　${esc(t.output)}</p></div></li>`).join('');
   const notes=o.cautions(p);
   const reminder=notes.length?`<section class="r-cautions"><div class="c-between"><strong>安排前请核对</strong>${notes.length>1?act('tab','查看全部 '+notes.length+' 项','checks'):''}</div>${warn(notes.slice(0,1))}</section>`:'';
   return `<div class="c-between cr-jobs-heading">${options||'<h2>'+(members===1?'个人安排':'分工草稿')+'</h2>'}${act('edit',icon('pen',15)+' 调整安排')}</div>
    ${unassigned?`<div class="c-between cr-open-jobs"><strong>${unassigned} 项待分配</strong>${act('fillOwners','补齐负责人','','secondary')}</div>`:''}
    <p id="cr-no-job" hidden role="status">这位组员还没有分配到任务。</p>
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
   const label=n?.state==='no'?'取材受阻':r?(r.coverage?'目标组合 '+(r.coverage.complete??'待核')+' / '+r.coverage.expected:r.complete===null?'已读表，待确认':r.complete+' 行符合结构检查条件'):n?.state==='yes'?'已自行核对':camp?'有馆藏入口':(ev.fields.some(f=>f.matches.length)?'有同名条目':'待核实');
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
    ${s.join?`<div class="r-result">${s.join.map(x=>`<p>${esc(x)}</p>`).join('')}${course.joinDetails(s.join)}</div>`:''}
    ${s.plan.materials.map((_,i)=>material(s,i)).join('')||small('没有读到材料清单，请先查看首稿。')}<div class="r-pad">${act('material','＋ 添加材料',s.plan.materials.length)}</div>`;
 }
 function setup(s){
   const sec=s.resultPage||'plan',inProgress=['checking','reviewing'].includes(s.phase);
   const top=courseResult.header(s,sec),status=waiting(s);
   const note=beforeRevision(s),paper=`<div class="cr-paper">${original(s)}</div>`;
   if(s.feedback&&s.tab==='feedback')return top+status+feedback(s);
   if(sec==='full')return top+note+status+paper;
   if(sec==='team')return top+(inProgress?status:courseResult.assign(s));
   const choices=s.topics?courseResult.topics(s):'';
   if(choices)return top+choices+`<details class="cr-other"><summary>查看完整建议</summary>${paper}</details>`;
   const fields=courseBridge.reference(s);
   const sourceActions=inProgress?'':`<div class="c-bar cr-input-tools">${act('quickFile',icon('grid',15)+' 核对已有表格','','c-link')}
     ${sourceView.btn('begin',s.findings?'查看核对项':'自选字段核对')}</div>`;
   if(sec==='data')return top+status+courseResult.dataView(s,(fields||courseResult.cardList(s))+sourceActions);
   const steps=courseResult.layout(s,[],fields);
   const hasData=fields||courseResult.cardList(s);
   return top+note+status+steps+(hasData?sourceActions:'')+paper;
 }
 function beforeRevision(s){
   if(!s.trace?.answer||s.traceOpen||s.plan||s.phase!=='draft')return '';
   return small('正在查看初稿，可回到核验后的方案。');
 }
 function show(s,top=true){
   if(s.traceOpen){
     setPage('course',`<div class="cw r-view pv-view ${!s.sourcesOnly?'researchView cr-view cb-wide':''}">${proofView.panel(s)}${s.sourcesOnly?'':utility(s)}${s.trace?.answer?luwenFeedback.rating('course'):''}<div id="c-error" role="alert" class="c-live"></div></div>`,top);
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
   if(s.verifying){setPage('course',`<div class="cw r-view lv-view">${sourceView.panel(s)}<div id="c-error" role="alert"></div></div>`,top);return}
   let content;
   if(s.plan){
     const sec=({checks:'checks',materials:'materials',raw:'full'})[s.tab]||s.resultPage||'team';
     const dataTools=sec==='materials'||sec==='data'?act('quickFile','核对已有表格')+proofView.button('begin',s.trace?.answer?'查看核验结果':'核实数据'):'';
     const tools=`<div class="cr-line cr-group-actions"><div class="c-bar">
       ${sec==='checks'?'':act('tab','对照作业要求','checks')}${sec==='materials'?'':act('tab','材料与字段','materials')}${dataTools}</div>
       <div class="c-bar">${act('export',icon('download',15)+' 导出与交接')}${act('share',icon('copy',16)+(s.params.members===1?' 预览安排':' 预览群消息'),'','primary')}</div></div>`;
     if(sec==='materials'||sec==='checks'||sec==='full'){
       const panel=sec==='full'?original(s):sec==='materials'?materials(s):checks(s);
       content=courseResult.header(s,sec)+tools+'<section id="rv-panel">'+panel+'</section>';
     }else content=courseResult.organized(s,work,original,tools);
   }else content=setup(s);
   setPage('course',`<div class="cw r-view researchView cb-wide cr-view">${content}${utility(s)}${luwenFeedback.rating('course')}<div id="c-error" role="alert" class="c-live"></div></div>`,top);
   courseResult.mount(s);modelSession.update();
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
