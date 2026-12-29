/* Keep the assignment, proposed routes and observations separate. A visually
   prominent count always names what is being counted. */
const proofView=(()=>{
  const {arr,unique,publicURL}=proofPlan;
  const button=(op,title,id='',cls='c-link')=>courseView.act('p-'+op,title,id,cls);
  const small=t=>courseView.small(t);
  const nr=n=>n==null?'未核定':Number(n).toLocaleString('zh-CN');
  const item=(r,t)=>r?`<div class="pv-note"><b>${t}</b>${esc(r)}</div>`:'';
  const official=(url,title)=>{
    const x=publicURL(url,DB.proofSpec);
    return x.url?`<a class="pv-url" href="${esc(x.url)}" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">${esc(title||x.host)} ↗</a>`:esc(title||x.host);
  };
  function referenceList(trace,which='final'){
    const entries=arr(trace?.refs?.[which]?.refs);
    if(!entries.length)return '';
    return `<details class="pv-references"><summary>模型引用的网页 · ${entries.length}</summary>
      <ol>${entries.map(x=>`<li>${official(x.url,x.title)}${publicURL(x.url,DB.proofSpec).url?'':small(x.url)}</li>`).join('')}</ol></details>`;
  }
  function evidenceLines(r){
    const values=[];
    if(r.sheetOptions?.length)values.push('可见工作表　'+r.sheetOptions.join('、'));
    for(const x of arr(r.lineHits))values.push('“'+x.term+'” 出现在文本第 '+x.lines.join('、')+' 行，最多列前 4 处。');
    const count=n=>n==null?'未核定':nr(n)+' 行';
    const g=r.requiredGaps;
    if(g?.rows>0){
      const brief=arr(g.fields).slice(0,5).map(f=>f.column+(f.numeric?' 缺数值 ':' 缺值 ')+count(f.failed));
      const more=g.fields.length>5?'等 '+g.fields.length+' 列':'';
      const overlap=g.multiple?'其中 '+count(g.multiple)+' 同时缺多列。':'';
      values.push('筛选后有 '+count(g.rows)+' 未通过必填检查。'+brief.join('，')+more+'。'+overlap+'请核对哪些列确实要一起使用。');
    }
    for(const a of arr(r.calculations)){
      const rule=a.rule==='positive'?'分母 > 0':a.rule==='nonzero'?'分母 ≠ 0':'分母条件待核';
      const extra=[['分母为零',a.zero],['分母为负',a.negative],['缺数或格式待核',a.missing]]
        .filter(([,n])=>n>0).map(([name,n])=>name+' '+count(n));
      values.push(a.numerator+' ÷ '+a.denominator+'（'+rule+'）　筛选后可相除 '+count(a.usable)+'，其中必填齐全且键唯一 '+count(a.unique)+'。'+(extra.length?extra.join('，')+'。':''));
    }
    for(const a of arr(r.series))values.push('原表指标　'+[a.code,a.title].filter(Boolean).join(' · '));
    if(r.headerRow)values.push('表头在原文件第 '+r.headerRow+' 行'+(r.headerRow>1?'，注意上方单位和口径。':''));
    if(r.published)values.push('资料标注的发布日　'+r.published);
    if(r.updated)values.push('资料标注的更新日　'+r.updated);
    if(r.reader)values.push('网页转录 · '+r.reader+'。指纹对应转录文本。');
    if(!r.reader&&r.readerStatus)values.push('网页转录未成功，服务返回 '+r.readerStatus+'。');
    if(r.cues?.length)values.push('原文提及　'+r.cues.join('、'));
    if(r.pageCount)values.push('文件共 '+r.pageCount+' 页，'+nr(arr(r.textPages).length)+' 页可提取文字。');
    if(r.pageHits?.length)values.push(...r.pageHits.map(x=>x.term+'　文件第 '+x.pages.join('、')+' 页'));
    return values;
  }
  const notes=(lines)=>unique(arr(lines).filter(Boolean)).map(x=>small(x)).join('');
  const kinds={source:'建议入口',schema:'字段目录',page:'发布页',sample:'辅助样本',local:'本机样本'};
  // A returned table alone says nothing about the requested values. Keep
  // an untested column distinct from a measured zero, even on narrow screens.
  function rowIssue(r){
    const needed=arr(r.fields).filter(f=>f.required);
    if(r.rows===0&&!(r.scanned>0))return '未读到记录';
    if(needed.some(f=>!f.actual))return '缺少必需列';
    if(r.scoped===0)return '筛选后无记录';
    if(r.cube?.filled===0)return '无值';
    if(needed.some(f=>f.filled===0))return '有必需列无值';
    if(needed.some(f=>f.numericRequired&&f.numeric===0))return '必需列无数值';
    if(r.time?.offGrain||r.time?.periods?.grainMismatch)return '时间粒度待核';
    if(arr(r.fields).some(f=>f.key&&!f.actual))return '缺少键列';
    if(r.complete===0&&r.keys?.duplicateRows)return '键有重复';
    if(arr(r.calculations).some(x=>x.usable===0))return r.calculations.length===1?'无可相除的记录':'部分比值无可相除的记录';
    if(r.scoped!=null&&arr(r.calculations).some(x=>x.usable==null))return '可相除行数未核定';
    if(r.complete==null)return r.scoped==null?'':'待核口径';
    if(gaps(r).length)return '覆盖有缺口';
    return '';
  }
  const status=r=>{
    if(!r)return '待核对';
    if(r.kind==='rows'){
      const filtered=r.scoped!=null&&(r.scoped!==r.rows||r.scanned>r.rows);
      const base=(filtered?'入选 ':'读到 ')+nr(r.scoped??r.rows)+' 行';
      const count=r.scoped>0&&r.complete!=null?
        (r.complete===r.scoped?nr(r.complete)+' 行必填齐全、键唯一':
          (filtered?'入选 ':'')+nr(r.complete)+' / '+nr(r.scoped)+' 行必填齐全、键唯一'):base;
      const onlyTotals=r.summaryRows===(r.scoped??r.rows);
      const totals=r.summaryRows>0?(onlyTotals?'筛选后仅见合计':'含 '+nr(r.summaryRows)+' 行合计'):r.aggregated?'汇总记录':'';
      return [r.bundled?'内置原表':'',r.partial&&r.role!=='sample'?'部分记录':'',totals,r.scoped==null?'筛选未核':'',rowIssue(r),count].filter(Boolean).join(' · ');
    }
    if(r.format==='PDF'&&r.pageHits?.length)return '已定位 '+r.pageHits.length+' 个原词，未核数值';
    if(r.format==='PDF')return arr(r.textPages).length?'已读 PDF 文字':'待核 PDF 原文';
    if(r.reader)return '仅见网页文字';
    return {failed:'未读到',unread:'未解析',object:'已读到单个对象',page:'仅见发布页',empty:'未读到记录',archive:'仅见文件目录',index:'仅见目录',dictionary:'字典列出 '+nr(r.columnCount)+' 个字段'}[r.kind]||'待核对';
  };
  const active=t=>t.pending||t.current;
  function scope(r){
    const p=[];
    if(r.scanned!=null&&r.scanned!==r.rows)p.push('扫描 '+nr(r.scanned)+' 行'+(r.preselected!==r.scanned?'，等值筛选命中 '+nr(r.preselected)+' 行':'')+(r.excludedByDate?'，按日期排除 '+nr(r.excludedByDate)+' 行':''));
    if(r.scoped!=null&&r.rows!==r.scoped)p.push('读到 '+nr(r.rows)+' 行，筛选后 '+nr(r.scoped)+' 行');
    if(r.filledRows!=null&&r.filledRows!==r.complete)p.push(nr(r.filledRows)+' 行必填项齐全');
    if(r.keys?.duplicateRows)p.push(nr(r.keys.distinct)+' 个不同键',nr(r.keys.duplicateRows)+' 行键重复');
    if(r.keys?.missing)p.push(nr(r.keys.missing)+' 行缺键');
    if(r.time?.first)p.push(r.time.first===r.time.last?String(r.time.first):r.time.first+'–'+r.time.last+'，有记录的年份 '+r.time.observed+' 个');
    if(r.time?.periods){
      const z=r.time.periods;
      p.push('按原列 '+r.time.column+' 严格核对周期，全部对象合计出现 '+z.observed+' / '+z.expected+' 期');
      if(r.periodPanel)p.push('已见 '+r.periodPanel.units+' 个序列，其中 '+r.periodPanel.full+' 个逐期各有一条合格记录'+(r.periodPanel.withDuplicates?'，'+r.periodPanel.withDuplicates+' 个存在重复期':''));
    }
    if(!r.periodPanel&&r.panel)p.push(nr(r.panel.observedUnits)+' 个有合格记录的对象中，'+nr(r.panel.withAllYears)+' 个逐年各有一条');
    if(r.cube)p.push(nr(r.cube.size)+' 个理论位置，'+nr(r.cube.filled)+' 个有值');
    if(r.page?.total!=null)p.push('接口声明共 '+nr(r.page.total)+' 条');
    return p.join(' · ');
  }
  function gaps(r){
    const issues=[];
    const periods=r.time?.periods;
    if(periods?.missingComplete?.length)issues.push('所有对象中均无合格记录的时段 '+periods.missingComplete.slice(0,20).join('、')+(periods.missingComplete.length>20?'…':''));
    else if(periods?.missing?.length)issues.push('原始记录缺期 '+periods.missing.slice(0,20).join('、'));
    else if(r.time?.missingComplete?.length)issues.push('没有满足全部检查的年份 '+r.time.missingComplete.slice(0,24).join('、')+(r.time.missingComplete.length>24?'…':''));
    else if(r.time?.missing?.length)issues.push('未见记录的年份 '+r.time.missing.slice(0,24).join('、')+(r.time.missing.length>24?'…':''));
    if(r.periodPanel&&r.periodPanel.full<r.periodPanel.units)issues.push('已见对象中 '+r.periodPanel.full+' / '+r.periodPanel.units+' 个逐期完整');
    for(const f of arr(r.filters))if(f.missing.length)issues.push(f.column+' 未见 '+f.missing.slice(0,8).join('、')+(f.missing.length>8?'…':''));
    return issues;
  }
  function detail(r){
    const values=arr(r.fields);
    const exact=values.length&&values.every(f=>f.column===f.actual);
    const perColumn=values.length&&['rows','dictionary','object'].includes(r.kind)?`<div class="pv-table" tabindex="0" role="region" aria-label="字段核对"><table><thead><tr>${exact?'<th>原表字段</th>':'<th>待核列</th><th>实际原名</th>'}<th>有值</th><th>其中数值</th></tr></thead>
       <tbody>${values.map(x=>`<tr><td>${esc(x.column)}${x.optional?' <small>可空</small>':''}${x.key?' <small>键</small>':''}</td>${exact?'':`<td>${x.actual?esc(x.actual):'未见'+(x.hints?.length?' · 核对 '+esc(x.hints.join('、')):'')}</td>`}
       <td>${x.filled==null?'—':nr(x.filled)}</td><td>${x.numeric==null?'—':nr(x.numeric)}</td></tr>`).join('')}</tbody></table></div>`:'';
    const raw=arr(r.names),marked=arr(r.matches);
    const selected=arr(r.byFilter).map(g=>`<details><summary>按 ${esc(g.column)} 核对</summary><div class="pv-table" tabindex="0" role="region" aria-label="${esc(g.column)} 筛选结果"><table><thead><tr><th>筛选值</th><th>选中行</th><th>必填齐全</th><th>键唯一且齐全</th></tr></thead>
      <tbody>${g.counts.map(x=>`<tr><td>${esc(x.value)}</td><td>${nr(x.rows)}</td><td>${nr(x.filled)}</td><td>${nr(x.uniqueComplete)}</td></tr>`).join('')}</tbody></table></div></details>`).join('');
    const basis=arr(r.dictionary).map(x=>[x.column,x.type,x.name,x.note].filter(Boolean).join(' · '));
    const a=r.url?official(r.url,new URL(r.url).hostname):'仅在当前设备';
    const header=[kinds[r.role],r.format,r.section,r.status?'HTTP '+r.status:''].filter(Boolean).join(' · ');
    return `<div class="pv-proof">
        <div class="c-between"><span>${a}</span><small>${esc(header)}</small></div>
        ${r.role==='local'&&r.userCheck?`<p><b>本机自选核对</b>　${esc(r.userCheck.fields.join('、'))}</p><p>${esc(r.userCheck.text)}</p><p>原方案检查</p>`:''}
        ${r.title?small(r.title):''}
        <p><b>${esc(status(r))}</b></p>${small(scope(r))}
        ${notes([r.error,r.hint,...evidenceLines(r),...gaps(r)])}${perColumn}${selected}${notes(arr(r.flags).filter(f=>!(r.headerRow>1&&f.startsWith('从第 '+r.headerRow+' 行读取表头'))&&!(r.partial&&f.startsWith('只读到部分数据')&&arr(r.flags).some(x=>x.startsWith('大表只读')))))}
        ${basis.length?`<details><summary>字段定义</summary>${notes(basis)}</details>`:''}
        ${raw.length?`<details><summary>${r.sourcePaths?.length?'展开后的列名':'原始表头'} · ${nr(r.columnCount)} 列${r.unlisted?'（仅显示前 '+raw.length+' 列）':''}</summary><div class="pv-wrap">${esc(raw.join(' · '))}</div></details>`:''}
        ${r.sourcePaths?.length?`<details><summary>原始字段路径</summary><div class="pv-wrap">${r.sourcePaths.map(v=>`<div><code>${esc(v.path)}</code> → ${esc(v.column)}</div>`).join('')}</div></details>`:''}
        ${marked.length?small('正文提及 '+marked.join('、')):''}
        ${r.otherColumns?.columns?.length?`<details><summary>检查其他列</summary>${small('以下只统计文件开头 '+r.otherColumns.firstRows+' 行，尚未按作业范围筛选。')}<div class="pv-table"><table><thead><tr><th>原列名</th><th>有值</th><th>数值</th><th>不同值</th></tr></thead><tbody>${r.otherColumns.columns.map(row=>`<tr>${row.map(x=>`<td>${esc(x??'—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`:''}
        ${arr(r.entries).length?`<details><summary>目录条目</summary>${notes(r.entries.slice(0,12).map(v=>[v.code,v.title].filter(Boolean).join(' · ')))}</details>`:''}
        ${arr(r.distributions).length?`<details class="pv-assets"><summary>发布页提供的文件 · ${r.distributions.length}</summary>${r.distributions.map(v=>`<div>${official(v.url,[v.title||'文件',v.format].filter(Boolean).join(' · '))}</div>`).join('')}</details>`:''}
        ${arr(r.links).length?`<details><summary>页内链接</summary>${r.links.slice(0,6).map(v=>`<div>${official(v.url,v.title)}</div>`).join('')}</details>`:''}
        <details><summary>核验凭据</summary><div class="pv-wrap">${esc([r.url,r.readAt,r.bytes?nr(r.bytes)+' 字节':'',r.sha256?'SHA-256 '+r.sha256:''].filter(Boolean).join('\n'))}</div></details>
      </div>`;
  }
  const groupTitle=(c,plan)=>c.covers?.length?c.covers.join('、'):c.binding==='indexed'?'':c.for.map(k=>plan.needs[k-1]).filter(Boolean).join('、');
  function observation(r,records){
    if(r.role==='source')return status(r);
    const primary=records.find(x=>x.role==='source');
    const prefix=primary?.kind==='failed'?'原入口未读到':primary?.kind==='empty'?'原入口无记录':'';
    return [prefix,kinds[r.role],status(r)].filter(Boolean).join(' · ');
  }
  function facts(r){
    if(r?.kind!=='rows')return '';
    const values=arr(r.fields),series=r.role==='source'?arr(r.series):[];
    const missing=values.filter(f=>!f.actual&&(f.required||f.key)).map(f=>f.column);
    const blank=r.scoped===0?[]:values.filter(f=>f.actual&&f.required&&f.filled===0).map(f=>f.actual);
    const fields=unique(values.filter(f=>f.actual&&!f.optional).map(f=>f.actual));
    const shown=fields.length?fields:arr(r.names);
    const heading=['sample','local'].includes(r.role)?'样本列':'实读列';
    return `${missing.length?`<span class="pv-gap">未见列　${esc(missing.join('、'))}</span>`:''}
      ${blank.length?`<span class="pv-gap">无值列　${esc(blank.join('、'))}</span>`:''}
      ${series.map(x=>`<span class="pv-indicator"><span>原表指标</span> <code>${esc(x.code)}</code>${x.title?' · '+esc(x.title):''}</span>`).join('')}
      ${shown.length?`<span class="pv-fields"><span>${heading}</span> ${shown.map(x=>`<code>${esc(x)}</code>`).join(' ')}</span>`:''}`;
  }
  function joinText(j){
    const keys=arr(j.left).length&&arr(j.right).length?'连接键　'+j.left.join(' × ')+' → '+j.right.join(' × ')+'。':'';
    const shift=j.shift?'左表时间 '+j.left[j.shift.position]+' '+(j.shift.by>=0?'+':'')+j.shift.by+' '+calendar[j.shift.unit]+' 对应右表 '+j.right[j.shift.position]+'。':'';
    const count=j.reason||`两侧各 ${j.distinct.join('、')} 个不同键，交集 ${j.common}。一对一 ${j.oneToOne}，多对多 ${j.manyToMany}。${j.uniqueIntersection==null?'':'排除原表重复键后，严格一对一 '+j.uniqueIntersection+'。'}`;
    return [keys,shift,count,j.partial?'只比较了样本。':'',j.note].filter(Boolean).join('');
  }
  // Local imports never enter the public records. A separate opt-in can
  // pass *only* this exact visible count string to a single final turn.
  function localCounts(t){
    const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):'未核定';
    const lines=[];
    for(const c of arr(t.current?.plan?.checks)){
      if(!/^S[1-8]$/.test(c.id))continue;
      const r=arr(t.parts).map(p=>p.receipt).find(r=>r?.role==='local'&&r.id===c.id&&r.kind==='rows');
      if(!r)continue;
      if(r.userCheck){
        lines.push(c.id+' 本机自选核对'+(r.partial?'（部分）':'')+'　选定范围内 '+count(r.userCheck.rows)+' 行，必填齐全且键唯一 '+count(r.userCheck.complete)+' 行。');
        continue;
      }
      const fields=arr(r.fields).filter(f=>f.required||f.key);
      const matched=fields.filter(f=>f.actual).length;
      const exact=fields.filter(f=>f.match==='exact').length;
      lines.push(c.id+' 本机样本'+(r.partial?'（部分）':'')+'　必需列与键匹配 '+matched+'/'+fields.length+
        '，原名一致 '+exact+'，筛选后 '+count(r.scoped)+' 行，必填齐全且键唯一 '+count(r.complete)+' 行。');
    }
    return lines.join('\n');
  }
  function localOption(t){
    const content=localCounts(t);
    if(!content)return '';
    return `<div class="pv-local"><p>${esc(content)}</p><label><input type="checkbox" id="pv-share-counts"> 整理方案时把以上计数发给模型</label></div>`;
  }
  function recovery(c,records,shortcut=false){
    if(records.some(r=>r.role==='local'||r.role==='source'&&r.kind==='rows'))return '';
    const failed=records.find(r=>r.role==='source'&&['unread','failed'].includes(r.kind));
    if(!failed)return '';
    const addr=publicURL(failed.url,DB.proofSpec);
    const url=addr.url||addr.manual;
    if(!url||url!==failed.url)return '';
    return `<div class="c-bar pv-recover"><a class="pv-url" href="${esc(url)}" target="_blank" rel="noreferrer noopener" referrerpolicy="no-referrer">打开原始资料 ↗</a>
       ${button(shortcut?'fixlocal':'local','导入文件核对',c.id,'secondary')}</div>`;
  }
  const measured=best=>best?.kind==='rows'&&!best.late&&best.role==='source'&&!best.partial&&!best.aggregated&&!(best.summaryRows>0)&&
        best.complete>0&&best.complete===best.scoped&&!rowIssue(best)&&arr(best.fields).some(v=>v.required&&v.actual);
  function cards(t,work,completed,paired=false,compact=false){
    const p=work.plan;
    const unmapped=p.needs.filter((n,i)=>n&&!p.checks.some(c=>c.for.includes(i+1)));
    const fromIncludes=(c,code)=>c.terms.includes(code)||c.values.includes(code)||c.url.includes('/'+code+'?')||c.url.endsWith('/'+code);
    const ordered=p.checks.map((c,i)=>{
      const material=work.tables?.has(c.id);
      const verified=completed&&t.parts?.some(x=>x.receipt.id===c.id&&measured(x.receipt));
      return {c,i,rank:verified&&material?3:verified?2:material?1:0};
    });
    // Reorder the UI only. The original source IDs still govern joins,
    // reference links, the evidence packet and any later review.
    if(compact)ordered.sort((a,b)=>b.rank-a.rank||a.i-b.i);
    const cards=ordered.map(({c,i})=>{
      const lookup=work.index[i]||{},records=completed?t.parts?.filter(v=>v.receipt.id===c.id).sort(proofRun.compare).map(v=>v.receipt)||[]:[];
      const best=records[0],sel=groupTitle(c,p),campus=arr(lookup.campus),book=arr(lookup.matches);
      const canRead=work.requests.some(x=>x.id===c.id);
      const fallback=completed&&!t.busy?recovery(c,records):'';
      const hit=work.tables?.get(c.id);
      const tag=best?(best.late?'发布晚于拟用时点 · ':'')+observation(best,records):hit?'可查原表':completed?'未读取':canRead?'待核对':campus.length?'查馆藏权限':book.length?'有目录线索':'需另取材料';
      const tone=measured(best)?'pv-hit':best&&['rows','empty','failed','unread'].includes(best.kind)?'pv-caution':'';
      const precise=unique(records.filter(o=>o.kind==='index').flatMap(o=>arr(o.entries)).map(d=>d.code).filter(code=>code&&fromIncludes(c,code)));
      const info=facts(best)||(precise.length?`<span class="pv-fields"><span>目录代码</span> <code>${esc(precise.join('　'))}</code></span>`:'');
      const title=paired&&sel?sel:c.source;
      const subtitle=paired&&sel?c.source:sel;
      const proposed=paired&&!info?unique([...c.values,...c.keys,c.time].filter(Boolean)).join('、'):'';
      const contents=`        <div class="pv-more">
          ${fallback}${records.map(detail).join('')}
          ${item(c.sheet,'指定工作表')}${item(c.asOf,'拟用资料截至')}
          ${c.binding==='indexed'?item(c.for.map(n=>p.needs[n-1]).filter(Boolean).join('、'),'按旧编号关联，待核实'):''}
          ${item(c.find,'查找方法与待核事项')}${item(c.values.join('、'),'拟用列')}${item(c.keys.join(' × '),'拟用键')}
          ${item(arr(c.anchors).join('、'),'待查原文')}
          ${item(c.where.map(f=>f.column+' = '+f.values.join('、')).join('　'),'筛选')}
          ${item([c.time,c.start,c.end].filter(Boolean).join(' · '),'时间')}
          ${unique([c.url,c.page]).filter(url=>url&&!records.some(r=>r.url===url)).map(url=>`<div class="pv-wrap">${official(url,url)}</div>`).join('')}
          ${!canRead&&c.why?small(c.why):''}
          ${campus.map(x=>`<p>厦大馆藏　${out(x.url,x.name)}${small([x.status,x.access,x.asof].filter(Boolean).join(' · '))}</p>`).join('')}
          ${book.length?`<details><summary>目录记录 · ${book.length}</summary>${book.map(v=>`<p>${esc(v.kind==='schema'?'表头快照':DB.verifySpec.labels[v.kind]||'目录')}　${official(v.url,v.code+' '+v.title)}${small([v.asof,...arr(v.columns)].join(' · '))}</p>`).join('')}</details>`:''}
          ${completed&&!t.busy&&records.some(x=>x.role==='local'&&x.kind==='rows')?button('recheck','选择列和年份重新核对',c.id,'secondary'):''}
          ${completed&&!t.busy&&!fallback?button('local','用本机文件核对',c.id,'secondary'):''}
        </div>`;
      if(compact)return courseResult.sourceRow(c,hit,best,tone,tag,info,contents,proposed);
      return `<details class="pv-source" id="pv-${c.id}">
        <summary><span class="pv-code">${c.id}</span><span class="pv-name"><b>${esc(title)}</b>${subtitle&&subtitle.trim()!==title?`<small>${esc(subtitle)}</small>`:''}${proposed?`<small>拟用字段　${esc(proposed)}</small>`:''}</span>
          <span class="pv-outcome ${tone}">${esc(tag)}</span>
          ${info?`<span class="pv-facts">${info}</span>`:''}<span class="pv-caret" aria-hidden="true"></span></summary>
        ${contents}</details>${hit?courseBridge.tableLink(hit):paired?courseBridge.tools(c):''}`;
    }).join('');
    const joins=completed?t.result?.joins||[]:[];
    const unverified=completed&&t.result?.receipts?.some(r=>r.bundledSample)?'模型提出的待核事项 · ':'尚无来源 · ';
    return `<div class="pv-sources">${cards}</div>${unmapped.map(q=>small(unverified+q)).join('')}
       ${joins.map(j=>item(joinText(j),'S'+j.a+' × S'+j.b)).join('')}`;
  }
  const calendar={year:'年',quarter:'季度',month:'月',day:'天'};
  function pairPicker(w){
    const opts=proofPlan.pairOptions(w.plan);
    if(!opts.length)return '';
    const labels=opts.map(({a,b,unit,left,right},i)=>`<option value="${i}">S${a} → S${b} · ${calendar[unit]} · ${esc(left.join(' × '))}${left.at(-1)===right.at(-1)?'':' → '+esc(right.at(-1))}</option>`);
    return `<details class="pv-pair"><summary>核对两张表能配上多少行</summary>
       <div class="pv-pair-form"><label>对应键<select id="pv-match">${labels.join('')}</select></label>
       <label>左表时间加几期<input id="pv-lag" inputmode="numeric" type="number" step="1" min="-3660" max="3660" value="0"></label></div>
       ${small('同一期填 0。左表上一期对应右表当期，填 1。按公历核对，不跳过缺期。')}
       ${button('pair','应用到本次试读','','secondary')}<p id="pv-match-feedback" role="status"></p></details>`;
  }
  function addresses(w){
    const all=unique(w.requests.map(q=>q.url)),initial=new Set(w.selected);
    if(!all.length)return small('暂时没有可直接读取的地址。可查看来源，或自行导入文件。');
    const hosts=unique(w.requests.map(q=>q.host));
    const pending=w.requests.some(q=>q.manual)||all.length>w.limit;
    return `<details class="pv-domain" ${pending?'open':''}><summary>选择访问的网址 <span id="pv-count">${initial.size} / ${all.length}</span></summary>
      <div class="pv-addresses">${all.map((url,i)=>{
       const rows=w.requests.filter(x=>x.url===url),r=rows[0];
       return `<div class="pv-addr"><label><input type="checkbox" data-pv-check="${i}" ${initial.has(url)?'checked':''}><span>${esc(r.host)} <small>${esc(rows.map(q=>q.id).join('、')+' · '+(r.manual?'请先确认这个网址':r.note))}</small></span></label><details ${r.manual?'open':''}><summary>网址</summary><div class="pv-wrap">${esc(url)}</div></details></div>`;
      }).join('')}</div>${all.length>w.limit?small('一次最多选择 '+w.limit+' 个地址。'):''}</details>
      <div class="pv-where">${esc(hosts.join('、'))}</div>${pairPicker(w)}`;
  }
  // Surface the computed evidence independently from the prose. A page that
  // happens to mention a topic cannot outrank verified observation columns.
  function ledger(report){
    return report.plan.checks.map(c=>{
      const rows=report.receipts.filter(r=>r.id===c.id);
      const r=rows.filter(x=>x.role==='source'&&x.kind==='rows')[0];
      const pdf=rows.find(x=>x.pageHits?.length);
      const name=c.source;
      if(r){
        const failed=arr(r.fields).filter(f=>f.required&&!f.actual).map(f=>f.column);
        const optional=arr(r.fields).filter(f=>f.optional&&!f.required&&!f.actual).map(f=>f.column);
        const spellings=arr(r.fields).filter(f=>f.actual&&f.actual!==f.column).map(f=>f.column+' → '+f.actual);
        const text=[status(r),failed.length?'未见 '+failed.slice(0,3).join('、'):'',
          optional.length?'未见可选列 '+optional.slice(0,3).join('、'):'',
          spellings.length?'原列名 '+spellings.slice(0,3).join('、'):''].filter(Boolean).join(' · ');
        return {id:c.id,name,text};
      }
      const text=pdf?'PDF 定位到原词，未核数值':rows.some(x=>x.kind==='rows'&&x.role==='sample')?'仅辅助样本':
        rows.some(x=>x.kind==='dictionary')?'仅字段定义':rows.some(x=>x.kind==='rows')?'备用入口有表，待核口径':
        rows.some(x=>x.kind==='page'||x.kind==='index')?'仅资料或目录':rows.some(x=>x.kind==='empty')?'未见记录':
        rows.length?'未读到可核表格':'待自行取得';
      return {id:c.id,name,text};
    });
  }
  function compactLedger(t){
    if(!t.result)return '';
    const local=localCounts(t);
    const entries=ledger(t.result),direct=t.result.receipts.filter(x=>x.role==='source'&&x.kind==='rows').length;
    const header=direct?'直接读到 '+direct+' 份表格，查看字段与缺口':(local?'公开入口未读到数据，已另核本机样本':'尚未读到原始数据行，查看已查资料');
    const blocking=arr(t.result.conflicts);
    const first=blocking[0],name=first&&entries.find(x=>x.id===first.id)?.name;
    const important=first?(name&&name.length<=38?name:first.id)+' · '+first.why:'';
    return `<details class="pv-ledger"><summary>${esc(important||header)}</summary>${local?small(local):''}${first?small(header):''}${blocking.slice(1).map(q=>small(q.id+'　'+q.why)).join('')}${entries.map(x=>button('goto',`<span>${esc(x.id)}　${esc(x.name)}</span><b>${esc(x.text)}</b>`,x.id,'pv-ledger-item')).join('')}</details>`;
  }
  function reviewButton(t){
    if(!t.checkInput||t.busy||t.tab!=='answer')return '';
    const z=t.corrections;
    if(z){
      const count=z.changes.length,left=z.ignored?'另有 '+z.ignored+' 处无法安全定位，保留原文。':'';
      if(!count)return `<p id="pv-checked" class="c-footnote" role="status">${esc(left||'本次复查没有修改方案。')}</p>`;
      return `<details id="pv-checked" class="pv-changes"><summary>${t.usingChecked?'已修订':'未采用'} ${count} 处 · 查看对照</summary>
        ${z.changes.map(x=>`<div><p>${esc(x.why)}</p><del>${esc(x.from)}</del><ins>${esc(x.to)}</ins></div>`).join('')}
        ${small(left)}${referenceList(t,'check')}${button('restore',t.usingChecked?'撤销本轮修订':'重新采用修订','','secondary')}</details>`;
    }
    return `<details class="pv-quality"><summary>复查方案</summary>
      <p>将作业要求、方案和公开核对记录再发给所选模型一次，检查数据、计算和交付要求。修改可撤销。</p>
      ${t.web&&modelSession.supportsCourseSearch()?'将允许 DeepSeek 联网核对公开资料。':''}
      <div class="c-between"><div data-model-slot>${modelSession.badge()}</div>${button('check','开始复查','','primary')}</div>
    </details>`;
  }
  function narrative(t){
    const msg=courseView.prose(t.answer).replace(/\[S([1-8])\]/g,(s,n)=>t.current.plan.checks[n-1]?button('goto',s,'S'+n,'pv-cite'):s);
    return `<div class="pv-extras"><select id="pv-sections" aria-label="跳到方案章节" hidden><option value="">跳到章节</option></select>${reviewButton(t)}</div>${compactLedger(t)}<article class="r-prose" id="pv-answer">${msg}</article>${referenceList(t)}`;
  }
  function nextStep(t,w){
    const receipts=arr(t.result?.receipts).filter(r=>r.role!=='local');
    const diagnostics=arr(t.result?.conflicts).filter(x=>x.level!=='note');
    const rows=receipts.filter(r=>r.role==='source'&&r.kind==='rows');
    const ready=rows.filter(r=>!r.partial&&!r.aggregated&&!r.summaryRows&&!r.late&&r.complete>0&&
      r.complete===r.scoped&&!rowIssue(r)&&arr(r.fields).some(f=>f.required&&f.actual));
    const needs=w.plan.needs.some((v,i)=>v&&!w.plan.checks.some(c=>c.for.includes(i+1)));
    const pass=ready.length>0&&w.plan.checks.every(c=>ready.some(r=>r.id===c.id))&&!diagnostics.length&&!needs&&
      arr(t.result?.joins).every(j=>!j.partial&&!j.reason&&j.uniqueIntersection>0);
    const noRows=!rows.length,local=arr(t.parts).map(v=>v.receipt).filter(r=>r.role==='local'&&r.kind==='rows');
    const retry=w.plan.checks.find(c=>!local.some(r=>r.id===c.id)&&
      !rows.some(r=>r.id===c.id)&&receipts.some(r=>r.id===c.id&&r.role==='source'&&['failed','unread'].includes(r.kind)));
    const open=retry?recovery(retry,receipts.filter(r=>r.id===retry.id),true):'';
    let head='';
    if(pass){
      head=ready.length===1?'已读 '+nr(ready[0].rows)+' 行，筛选后 '+nr(ready[0].complete)+' 行必填齐全、标识唯一。':
        nr(ready.length)+' 张表的入选记录均通过必填与查重。';
    }else if(diagnostics.length){
      const d=diagnostics[0];head=[d.id,d.why].filter(Boolean).join(' · ');
    }else if(noRows){
      const page=receipts.some(r=>['page','dictionary','index','object'].includes(r.kind));
      head=local.length?'本机文件已另核，公开入口没有读到数据行。':page?'找到了资料线索，尚未核实原始数据行。':
        receipts.length?'这次没有读到原表。':'未读取公开数据，先核对取得方式。';
    }else{
      head='读到 '+nr(rows.length)+' 张表，'+(ready.length?'其中 '+nr(ready.length)+' 张的入选记录通过必填与查重。':'仍需确认字段、范围或重复记录。');
    }
    const sample=ready.find(r=>r.bundledSample)?.bundledSample;
    if(sample){
      const pending=diagnostics[0]?.why||(!pass?'其余要求仍需另核。':'');
      head='已核 '+courseBridge.sampleText(sample)+'。可直接下载 CSV。'+pending;
    }
    const missing=needs||diagnostics.length>0||!pass&&(!!retry||noRows||ready.length<rows.length||w.plan.checks.some(c=>!ready.some(r=>r.id===c.id)));
    const showSource=open&&retry?`<div class="pv-action-source">${esc(retry.id+' · '+retry.source)}</div>${open}`:'';
    return {message:`<div class="pv-action-summary"><p>${esc(head)}</p>${showSource}</div>`,
      recommendReview:!pass&&t.round<2,pending:missing,hasFileRoute:!!open};
  }
  function panel(s){
    const t=s.trace,w=active(t),complete=!!t.result&&!t.pending,answer=!!t.answer;
    const heading=s.sourcesOnly?(complete?'公开资料与出处':'查找公开资料'):answer?'研究方案':t.pending&&t.result?'核对修订后的来源':complete?'数据核验结果':'核对数据来源';
    const tab=answer?`<div class="r-tabs">${[['answer','方案'],['sources','数据与字段'],['draft','初稿']].map(([k,label])=>`<button type="button" data-course="rv-p-tab" data-value="${k}" aria-pressed="${t.tab===k}">${label}</button>`).join('')}</div>`:'';
    const next=complete&&!answer&&!t.busy?nextStep(t,w):null;
    const matched=typeof observedData==='undefined'?'':observedData.listing(s.sourceBrief||s.brief,new Set(DB.sources.filter(a=>a.kind==='公开').map(a=>a.id)),new Set([...(w?.tables?.values()||[])].map(h=>h.measure)));
    const paths=t.pending?new Set(w.requests.map(r=>r.url)).size:0;
    const before=t.current?new Set(t.current.requests.map(r=>r.url)):null;
    const checkLabel=before?(w.requests.some(r=>!before.has(r.url))?'核对新来源':'按修订口径核对'):'核对数据';
    const run=t.busy?`<div class="pv-work c-between"><div role="status" id="pv-progress">${esc(t.busy)}</div>${button('stop','停止')}</div>`:
      t.pending?`<div class="pv-work pv-confirm">
        ${t.web&&modelSession.supportsCourseSearch()&&w.requests.some(x=>proofRun.pageEligible(x.url))?`<div class="pv-opt" data-course-lookup><label><input type="checkbox" id="pv-reader"> 网页打不开时请 DeepSeek 代读</label>${small('仅发送勾选的公开页面网址，按次另计费。代读只能核对文字。')}</div>`:''}
        <div class="c-bar">${w.requests.length?button('read',checkLabel,'','primary'):''}
        ${button('skip',w.requests.length?'暂不访问':w.tables?.size?'核对原表':'查看资料清单','',w.requests.length?'secondary':'primary')}${t.result?button('discard','保留上次结果'):''}</div>
        ${w.requests.length?small('只访问勾选的公开网址，不向这些网站发送作业、密钥或登录信息。'):''}</div>`:
      complete&&!answer?`<div class="pv-work">${next.message}${s.sourcesOnly?'':localOption(t)}
       <div class="c-between pv-next"><div data-model-slot>${modelSession.badge()}</div><div class="c-bar">
       ${t.round<2?button('repair','复查来源和字段','',next.recommendReview?'primary':'secondary'):''}
       ${s.sourcesOnly?button('save','下载资料和出处','',next.recommendReview?'secondary':'primary'):button('final',next.pending?'整理方案并标出待核项':'整理研究方案','',next.recommendReview||next.pending&&next.hasFileRoute?'secondary':'primary')}</div></div>
       <div class="c-between pv-send">${small(s.sourcesOnly?'复查会把查询和公开核对记录发给模型。':(modelSession.shared()?'同一任务按原档位继续核对，不重复扣次。':'复查或整理各用一次模型。')+(t.web&&modelSession.supportsCourseSearch()?'已允许联网，附本机计数时不联网。':''))}${button('export','下载核对记录')}</div></div>`:
      answer?`<div class="c-bar pv-actions">${t.tab==='sources'?button('export','下载核对记录','','secondary'):t.tab==='answer'?button('copy','复制方案')+button('save',icon('download',15)+'下载方案','','secondary'):''}</div>`:
      `<div class="c-bar">${modelSession.shared()?'<div data-model-slot>'+modelSession.badge()+'</div>':''}${button('retry','重新查找','','primary')}${s.sourcesOnly?'':button('close','返回原方案')}</div>`;

    if(!s.sourcesOnly&&s.draft&&typeof courseResult!=='undefined'){
      const section=s.resultPage||'plan';
      const record=section!=='full'?'':answer&&!s.viewDraft?narrative(t):`<article class="r-prose" id="cb-draft">${courseView.prose(s.outline||s.draft)}</article>${referenceList(t,'first')}`;
      const operations=answer&&s.viewDraft?`<div class="c-bar">${button('tab','回到核验后方案','answer')}${courseView.act('saveDraft','下载初稿')}</div>`:answer&&!t.busy?`<div class="c-bar">${run}${button('tab','对照初稿','draft')}${button('export','下载核对记录')}</div>`:
        `<div class="c-bar">${courseView.act('copyDraft','复制初稿')}${courseView.act('saveDraft','下载初稿')}</div>`;
      const heading=courseResult.header(s,section);
      const problem=t.error?`<p role="alert" class="c-amber">${esc(t.error)}</p>`:'';
      const before=t.previous?`<details class="pv-history"><summary>上一次核验</summary>${t.previous.receipts.filter(r=>r.role!=='local').map(r=>small(r.id+' · '+status(r))).join('')}</details>`:'';
      const sources=['plan','data'].includes(section)?matched+(w?cards(t,w,complete,true,section==='plan'):''):'';
      const approvals=t.pending&&!t.busy&&paths?addresses(w):'';
      const notice=!answer&&w?.plan.stop?`<details class="pv-decision"><summary>先确认什么</summary><div class="pv-risk">${esc(w.plan.stop)}</div></details>`:'';
      const progress=t.busy||!answer?`<div class="cr-decision">${approvals}${run}${notice}</div>`:'';
      const top=heading+problem+progress;
      if(section==='full')return heading+problem+(t.busy?progress:'')+`<div class="cr-paper">${operations}${record}${before}</div>`;
      if(section==='data')return top+courseResult.dataView(s,sources||courseResult.cardList(s))+before;
      if(section==='team')return heading+problem+(t.busy?progress:courseResult.assign(s));
      if(t.busy&&!w&&!answer)return top+`<div class="cr-paper cr-preview"><h2>方案初稿</h2><article class="r-prose" id="cb-draft">${courseView.prose(s.outline||s.draft)}</article></div>`;
      const items=courseResult.entries(s);
      const finding=answer&&!t.busy?courseResult.finding(s,items):'';
      return top+courseResult.layout(s,items,sources,finding);
    }
    return `<div class="r-head c-between">${button('close',icon('back',15)+(s.sourcesOnly?' 修改查询':' 返回课程方案'),'','c-muted')}${courseView.act('brief',s.sourcesOnly?'查看查询':'作业要求','','c-muted')}</div>
      <div class="c-between pv-heading"><h1>${heading}</h1>${answer&&!t.busy?run:''}</div>${tab}
      ${answer&&t.tab==='answer'&&!t.busy?`<div class="c-bar flow-tools">${s.canRestore?courseView.act('older','切换版本','','c-muted'):''}${courseView.act('amend','补充要求或修改时间','','c-link')}${courseView.act('arrange',s.plan?'查看分工':'整理分工','','c-link')}</div>`:''}
      ${t.error?`<p role="alert" class="c-amber">${esc(t.error)}</p>`:''}
      ${answer?(t.busy?run:'')+(t.tab==='answer'?narrative(t):t.tab==='draft'?`<article class="r-prose">${courseView.prose(s.outline||s.draft)}</article>${referenceList(t,'first')}`:''):''}
      ${!answer||t.tab==='sources'?matched:''}
      ${t.pending&&!t.busy?`<div class="pv-summary">${w.plan.checks.length} 项线索 · ${paths?'可试读 '+paths+' 个网址':'没有可直接试读的网址'}<small>${!paths?'可查看查找方法，或用手头文件核对。':''}</small></div>`:''}
      ${w&&(!answer||t.tab==='sources')?`${!answer&&w.plan.stop?`<details class="pv-decision"><summary>先确认什么</summary><div class="pv-risk">${esc(w.plan.stop)}</div></details>`:''}
        ${t.pending&&!t.busy&&paths?addresses(w):''}${!answer?run:''}
        ${cards(t,w,complete)}`:!w?run:''}
      ${s.sourcesOnly?referenceList(t,t.round>1?'repair':'plan'):!answer?`<details class="pv-history"><summary>展开首稿</summary><article class="r-prose">${courseView.prose(s.outline||s.draft)}</article>${referenceList(t,'first')}</details>`:''}
      ${t.previous?`<details class="pv-history"><summary>上一次核验</summary>${t.previous.receipts.filter(r=>r.role!=='local').map(r=>`<div>${esc([r.id,kinds[r.role],status(r)].filter(Boolean).join(' · '))}${r.url?'　'+official(r.url):''}${r.names?.length?small((r.section?r.section+' · ':'')+'当时读到的列　'+r.names.slice(0,16).join('、')):''}</div>`).join('')}</details>`:''}`;
  }
  function download(t){
    const p=t.result.plan;
    const lines=[t.answer||'','', '实际核验范围',...ledger(t.result).map(a=>'['+a.id+'] '+a.name+'　'+a.text),'','数据与出处'];
    for(const c of p.checks){
      const i=t.result.index.find(x=>x.id===c.id);
      lines.push('','['+c.id+'] '+c.source,groupTitle(c,p),c.find?'待核说法　'+c.find:'');
      if(c.binding==='indexed')lines.push('按旧编号关联，待核实　'+c.for.map(n=>p.needs[n-1]).filter(Boolean).join('、'));
      if(c.values.length)lines.push('拟用原字段　'+c.values.join('、'));
      if(c.sheet)lines.push('指定工作表　'+c.sheet);
      if(c.asOf)lines.push('拟用资料截至　'+c.asOf);
      if(c.keys.length)lines.push('拟用键　'+c.keys.join(' × '));
      if(c.optional?.length)lines.push('可选列　'+c.optional.join('、'));
      if(c.numbers?.length)lines.push('数值列　'+c.numbers.join('、'));
      for(const f of arr(c.where))lines.push('筛选　'+f.column+' = '+f.values.join('、'));
      if(c.time||c.start||c.end)lines.push('时间　'+[c.time,c.start,c.end].filter(Boolean).join(' · '));
      if(c.frequency)lines.push('频率　'+({year:'年',quarter:'季度',month:'月',day:'日',other:'其他'})[c.frequency]);
      for(const issue of arr(c.issues))lines.push('待核对　'+issue);
      if(c.url)lines.push('建议入口　'+c.url);
      if(c.page&&c.page!==c.url)lines.push('发布页　'+c.page);
      for(const x of arr(i?.campus))lines.push('馆藏　'+x.name+' '+x.url+' '+x.access);
      for(const x of arr(i?.matches))lines.push('目录　'+x.code+' '+x.title+' '+x.url+' '+x.asof);
      for(const r of t.result.receipts.filter(r=>r.id===c.id&&r.role!=='local')){
        lines.push([kinds[r.role],r.url,r.readAt,Number.isInteger(r.status)?'HTTP '+r.status:''].filter(Boolean).join('　'),status(r),scope(r));
        for(const file of arr(r.distributions))lines.push(['发布页列出，内容待核',file.title,file.format,file.url].filter(Boolean).join('　'));
        for(const v of arr(r.sourcePaths))lines.push('原始路径　'+v.path+' → '+v.column);
        if(r.names?.length)lines.push((r.sourcePaths?.length?'展开后的列名　':'实读表头　')+r.names.join('、')+(r.unlisted?'（节选）':''));
        lines.push(r.error||'',r.hint||'',...evidenceLines(r),...gaps(r),...arr(r.flags));
      }
    }
    for(const [i,name]of p.needs.entries())if(name&&!p.checks.some(c=>c.for.includes(i+1)))lines.push((t.result.receipts.some(r=>r.bundledSample)?'模型提出的待核事项　':'尚无来源　')+name);
    for(const risk of arr(t.result.conflicts))lines.push(risk.id+'　'+risk.why);
    for(const j of t.result.joins)lines.push('S'+j.a+' × S'+j.b+'　'+joinText(j));
    const stages={first:'原方案',plan:'查找来源',repair:'校正来源',final:'修订方案'};
    if(t.corrections&&t.usingChecked&&t.corrections.changes?.length)stages.check='复查方案';
    for(const [stage,title]of Object.entries(stages)){
      const refs=arr(t.refs?.[stage]?.refs).flatMap(x=>{
        const url=publicURL(x.url,DB.proofSpec).safe;
        return url?[proofPlan.label(x.title,180)+'　'+url]:[];
      });
      if(refs.length)lines.push('','模型引用的网页 · '+title,...unique(refs).map((x,i)=>(i+1)+'. '+x));
    }
    return lines.filter((v,i)=>v||!lines[i+1]?.startsWith('[')&&lines[i-1]).join('\n').trim();
  }
  function dataColumn(s,compact=false){
    const t=s.trace,w=t.current;
    const omit=new Set([...(w.tables?.values()||[])].map(h=>h.measure));
    return courseBridge.resources(s,omit)+cards(t,w,true,true,compact);
  }
  return {button,panel,measured,dataColumn,download,status,scope,gaps,referenceList,localCounts};
})();
