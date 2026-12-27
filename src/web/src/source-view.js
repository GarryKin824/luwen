/* Read-only verification workspace. The natural-language plan is retained separately. */
const sourceView=(()=>{
 const btn=(name,label,id='',cls='c-link')=>courseView.act('v-'+name,label,id,cls);
 const small=t=>courseView.small(t), line=(k,t)=>courseView.line(k,t),warn=items=>courseView.warn(items);
 const nr=n=>n===null||n===undefined?'待核':n.toLocaleString('zh-CN');
 const claim=(m)=>m.type==='number'?'数值':'非空';
 const title=(s,i)=>s.findings.plan.sources[i];
 const choice=(columns,val,blank='未指定')=>['',...columns].map(k=>`<option value="${esc(k)}" ${k===val?'selected':''}>${esc(k||blank)}</option>`).join('');
 const site=q=>q?.url?.split('/')[2]||'';
 const dbLink=(url,label)=>/^https:\/\//i.test(url||'')?out(url,label):esc(label);
 function hitRow(h){
   const kind=sourceCheck.spec.labels[h.kind]||'资料条目';
   return `<li>${h.exact?'同名':'候选'} · ${esc(kind)}　${dbLink(h.url,h.title)}<br><code>${esc(h.code)}</code>　${esc(h.label)}${small(h.asof)}</li>`;
 }
 function item(s,i){
   const m=title(s,i),v=s.findings.items[i],x=s.proofs[i]||{},r=x.audit?.result,c=v.catalog,q=v.request;
   const matched=c.fields.filter(y=>y.hits.length);
   const state=x.busy?'试读中…':x.error?(x.table?'已读表 · 待调整列或键':'本次未读到表'):r?r.complete===null?'已读表 · 待核对':nr(r.complete)+' 行完整且键唯一':x.options?'需选表':q?'可试读':matched.length?'有目录线索':'需取得原表';
   const route=[m.scope,m.grain,m.start!==null&&!(m.scope.includes(m.start)&&m.scope.includes(m.end))?(m.start===m.end?String(m.start):m.start+'–'+m.end):''].filter(Boolean).join(' · ');
   const grid=m.fields.map((f,k)=>{
     const z=r?.fields[k],hs=c.fields[k]?.hits||[];
     const archive=c.fields[k]?.snapshots?.map(z=>`<details><summary>历史样本 · ${z.filled} / ${z.rows} 有值</summary>${dbLink(z.url,z.label)}${small(z.asof+' · 仅供核对字段')}</details>`).join('')||'';
     const evidence=hs.length?`<details><summary>${esc(sourceCheck.spec.labels[hs[0].kind])} · ${hs[0].exact?'同名':'候选'}</summary><ul class="lv-hits">${hs.map(hitRow).join('')}</ul></details>`:'';
     return `<tr><td><b>${esc(f.name||f.column)}</b>${z?.optional??f.optional?small('允许空值'):''}${small(f.unit)}</td><td><code>${esc(f.column||'待确认')}</code>${evidence}${archive}</td>
       <td>${!z?'未读表':!z.actual?'<span class="c-amber">'+(z.suggestions.length?'候选 · '+esc(z.suggestions.join('、')):'未匹配')+'</span>':'<code>'+esc(z.actual)+'</code>'+small(z.label)+(r.scoped===null?small('范围待核'):small(claim(f)+' '+nr(f.type==='number'?z.numeric:z.valid)+' / '+nr(r.scoped)))}</td></tr>`;
   }).join('');
   const cols=(!x.busy?`${q?btn('remote',x.options?'重新检索':q.type==='catalog'?'查公开目录':r?'再次试读':'试读公开数据',i,'secondary'):''}
     ${btn('upload','用本机文件核对',i)}${x.table?btn('map','调整列和键',i):''}${x.table||x.options||x.error?btn('discard','清除结果',i,'c-muted'):''}`:btn('cancel','停止',i));
   const result=r?`<div class="r-result"><b>读到 ${nr(r.rows)} 行　筛选后 ${nr(r.scoped)} 行　按所选键完整唯一 ${nr(r.complete)} 行</b>
     ${r.panel?small('按 '+r.panel.objectKeys.join(' + ')+' 统计，已见 '+nr(r.panel.objects)+' 个对象，'+nr(r.panel.covered)+' 个在所选 '+r.panel.years+' 年中每年都有完整记录。'):''}
     ${r.gaps?.length?small('未见完整记录的年份 '+r.gaps.slice(0,12).join('、')+(r.gaps.length>12?'…':'')):''}
     ${warn(r.alerts.filter(a=>!/样本缺少年份|部分年份缺少完整|部分已见对象未逐年/.test(a)))}
     <details><summary>核对范围和凭据</summary>
     ${small(r.origin.local?'本机文件 · 未验证发布者身份':site(r.origin)+' · '+r.origin.at.slice(0,10))}
     ${r.time?small('时间列 '+r.time):''}${r.where.map(c=>small('精确筛选 '+c.column+' ∈ '+c.values.join('、'))).join('')}
     ${r.period?small('有记录的年份 '+r.period.start+'–'+r.period.end+' · '+r.period.count+' 个年份'):''}
     ${r.keys.length?small('键 '+r.keys.join(' + ')+' · 重复 '+nr(r.duplicateKeys)+' 组 · 缺键 '+nr(r.badKeys)+' 行'):''}
     ${small(r.note)}
     ${r.origin.url?`<code>${esc(r.origin.url)}</code>${small(r.origin.at+' · '+r.origin.bytes+' 字节')}${small(r.origin.sha256?'SHA-256 '+r.origin.sha256:'')}`:''}</details></div>`:'';
   return `<section id="verify-${i}" class="lv-item"><div class="c-between"><h2>${esc(m.table||m.name)}</h2><span class="r-tag">${esc(state)}</span></div>
    <div class="lv-muted">${esc(m.name)}${q?'　·　'+esc(site(q)):''}</div>
    ${line('取数',m.route)}${line('范围',route)}
    ${c.campus.length?`<div class="lv-links">厦大馆藏　${c.campus.map(h=>dbLink(h.url,h.name)+small([h.access,h.until?'试用至 '+h.until:h.status,h.asof?'目录日期 '+h.asof:''].filter(Boolean).join(' · '))).join('　')}</div>`:''}
         ${c.tables?.map(h=>`<div class="lv-links">表目录　${dbLink(h.url,h.code)} ${esc(h.label)}${small(h.asof)}</div>`).join('')||''}
${c.refs.map(h=>`<div class="lv-links">目录　${dbLink(h.url,h.title)}${small(h.note)}</div>`).join('')}
    ${m.page?`<details class="lv-url"><summary>模型提供的入口 · 待核</summary><code>${esc(m.page)}</code></details>`:''}
    ${m.blocked?warn([m.blocked]):''}
    <div class="c-bar lv-tools">${cols}</div>
    ${x.error?`<p class="c-amber" role="alert">${esc(x.error)}</p>`:''}
    ${x.options?x.options.map((o,k)=>`<div class="lv-choice"><b>${esc(o.title)}</b>${small(o.code+' · '+o.columns.slice(0,10).join('、'))}${btn('pick','选择此表',i+':'+k)}</div>`).join(''):''}
    ${result}
    ${grid?`<div class="r-scroll"><table class="r-grid"><thead><tr><th>所需数据</th><th>列名或指标</th><th>实读结果</th></tr></thead><tbody>${grid}</tbody></table></div>`:small('未提供确切的原始字段，需对照字典。')}
    ${line('整理',m.build)}${line('试做',m.test)}${line('备选',m.backup)}
    </section>`;
 }
 function pairs(s){
   const z=[];
   for(let i=0;i<s.proofs.length;i++)for(let j=0;j<i;j++){
     const a=s.proofs[j]?.audit,b=s.proofs[i]?.audit,r=sourceData.overlap(a,b);
     if(r)z.push({...r,leftIndex:j+1,rightIndex:i+1,leftKeys:a.result.keys,rightKeys:b.result.keys});
   }
   return z;
 }
 function panel(s){
   const p=s.findings?.plan,active=s.phase==='finding';
   const a=`<div class="r-head c-between">${btn('close',icon('back',15)+' 返回方案','','c-muted')}
     ${p?btn('save','导出核查结果','','secondary'):''}</div><h1>数据可得性</h1>`;
   if(active)return a+'<div class="r-load c-between"><span role="status">正在整理待核数据与取数步骤…</span>'+btn('stop','停止')+'</div>';
   if(!p)return a+`<p class="c-amber" role="alert">${esc(s.dataError||'未得到可读的结果。')}</p>${btn('begin','再次核对','','secondary')}`;
   const match=pairs(s);
   return a+`<p class="lv-first">${esc(p.first)}</p>${small('核查首稿中的数据。目录用于定位，试读只核记录、列名和键。定义与单位需对照原表。')}
     ${p.sources.length>1?`<nav class="lv-index" aria-label="跳到来源">${p.sources.map((t,i)=>btn('jump',esc((i+1)+'  '+(t.name||t.table)),i)).join('')}</nav>`:''}
     ${p.sources.map((_,i)=>item(s,i)).join('')}
     <section class="lv-item"><h2>合并与限制</h2>
     ${match.map(r=>`<div class="r-result">第 ${r.leftIndex} 表与第 ${r.rightIndex} 表，按顺序相同的键值 <b>${nr(r.shared)}</b> 组
       ${small(r.leftKeys.join(' + ')+' ↔ '+r.rightKeys.join(' + ')+' · 文本相同，先核对含义与排序。')}</div>`).join('')}
     ${line('处理',p.join)}${line('注意',p.risk)}</section>`;
 }
 function pack(s){
   return {version:'luwen.availability.report.1',plan:s.findings.plan,receipts:s.findings.items.map((it,i)=>({catalog:it.catalog,request:it.request,
     result:s.proofs[i]?.audit?.result||null,error:s.proofs[i]?.error||'',options:s.proofs[i]?.options||[]})),overlap:pairs(s)};
 }
 function mapping(m,x){
   const c=x.table.columns,f=m.fields,ed=x.edits||{};
   const fields=courseSheet.preview(c,f.map(z=>({name:z.name||z.column,column:z.column}))).fields;
   return `<div class="lv-edit">${f.map((z,i)=>`<div class="lv-field"><label class="r-label">${esc(z.name||z.column)}<select data-lv-col="${i}">${choice(c,ed.mapping?.[i]??fields[i].actual)}</select>${small(fields[i].suggestions.length?'候选 '+fields[i].suggestions.join('、'):'')}</label><label class="c-switch"><input type="checkbox" data-lv-optional="${i}" ${(ed.optional?.[i]??z.optional)?'checked':''}>允许空值</label></div>`).join('')}
    <label class="r-label">日期或年份<select id="lv-year">${choice(c,ed.time??m.time,'无时间列')}</select></label>
    <fieldset><legend>一行的唯一键 · 最多四列</legend>${[0,1,2,3].map(i=>`<select aria-label="键 ${i+1}" data-lv-key="${i}">${choice(c,(ed.keys||m.keys)[i],m.keys[i]?m.keys[i]+' 待指定':'未指定')}</select>`).join('')}</fieldset>
    ${small('请补齐方案中的各个键。调整后仅按所选列核对，缺键时不计算唯一行数。')}</div>`;
 }
 return {btn,panel,pack,item,mapping};
})();
