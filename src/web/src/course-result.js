/* Result presentation only. The draft, observations, and editable plan remain
   independent; changing screens must not request another model response. */
const courseResult=(()=>{
 const action=(key,label,value='',cls='c-link')=>courseView.act('result-'+key,label,value,cls);
 const work=s=>s.trace?.pending||s.trace?.current;
 const team=s=>s.params?.members===1?'个人安排':'小组分工';
 const clean=x=>String(x||'').replace(/https?:\/\/\S+/gi,'').replace(/[*#\x60]/g,'').trim();
 const short=(s,n=28)=>s.length<=n?s:s.slice(0,n-1)+'…';
 function title(s){return courseOutline.build(s).title}
 function label(c,hit){
   if(hit)return hit.title;
   const cover=clean(c.covers?.[0]);
   const parts=cover.replace(/(?:19|20)\d{2}(?:\s*[~—–至到-]\s*(?:19|20)\d{2})?\s*年(?:度)?[，、\s]*/g,'')
    .replace(/^(?:[一-龥]{2,5}、){2,}[一-龥]{2,6}(?:等|及|和|[，。；])/,'')
    .replace(/^(?:\d+|[一二三四五六七八九十])个?(?:区县|区|市|省|地区|城市|国家|点位)(?:各自|的)?/,'')
    .split(/[，。；（(]/).map(x=>x.replace(/^[^：]{1,12}：/,'').trim()).filter(x=>x.length>=3);
   const detail=v=>v.length>=2&&!/^(?:单位|频率|粒度|统计期|按年|按月|季度|时间|地区范围|地理|区级|年度|口径|观测期|样本期|合并键|分组键|最近\d+年|原始值|数据源|[（(]?[万亿千]?(?:元|人|个|份|户|台|家|吨|件)(?:[/每]|\s|$))/.test(v);
   const phrase=parts.find(x=>detail(x)&&!/、.*、/.test(x))||parts.find(detail)||'';
   const wanted=(c.values||[]).filter(v=>v&&!c.keys?.includes(v));
   const readable=wanted.filter(v=>/[\u3400-\u9fff]/.test(v)&&detail(v)&&v.length<=28);
   const name=clean(c.source).split(/[·｜|]/).reverse().map(v=>v.split(/[（(]/)[0].trim()).find(detail);
   return courseOutline.excerpt(phrase&&phrase.length<=26?phrase:readable.length?readable.slice(0,2).join('、'):
    phrase||name||wanted.slice(0,2).join('、')||clean(c.source),46);
 }
 function entries(s){
   const w=work(s),t=s.trace;
   if(!w)return [];
   return w.plan.checks.map(c=>{
     const hit=w.tables?.get(c.id);
     const records=!t.pending&&t.result?(t.parts||[]).filter(p=>p.receipt.id===c.id).sort(proofRun.compare).map(p=>p.receipt):[];
     const best=records[0];
     return {id:c.id,c,hit,best,name:label(c,hit),ready:proofView.measured(best)};
   });
 }
 function reports(s){
   const w=work(s),keys=new Set([...(w?.tables?.values()||[])].map(a=>a.measure));
   for(const row of s.imported||[])if(row.measureKey)keys.add(row.measureKey);
   const q=s.sourceBrief||s.brief||'',hits=materialIndex.lookup(q);
   const local=regionalIntent(norm(q),period(q));
   if(local?.cityKey==='output'||local?.cityKey==='island_output')keys.add('output');
   for(const h of hits){
     if(!h.conflict&&isPublic(sourceMap.get(h.id))&&!keys.has(h.measure)&&keys.size<4)keys.add(h.measure);
   }
   return [...keys].map(k=>materialIndex.cityById.get(k)).filter(t=>t&&!hits.some(h=>h.measure===t.measure&&h.conflict)&&
     !materialIndex.conflict({dataset:'xiamen',measure:t.measure},{query:q,range:period(q)}));
 }
 // Use a companion series only if it comes from the same publication and
 // represents the two groups asked for. Never sum percentages or mix units.
 function comparison(s,table){
   const q=s.sourceBrief||s.brief||'';
   if(!table?.code||table.monthly||!table.t.unit||/[%％]|指数/.test(table.t.unit))return null;
   const pair=[...materialIndex.cityById.values()].find(r=>r.id===table.id&&r.code===table.code&&r.t.unit===table.t.unit&&
     r.measure.startsWith('island_')&&r.t.columns.length===2&&r.t.columns.some(k=>q.includes(k)));
   if(!pair)return null;
   const [a,b]=pair.t.columns;
   if(!/岛内外/.test(q)&&!pair.t.columns.every(k=>q.includes(k))&&!/占比|比重|份额/.test(q))return null;
   const target=q.includes(a)&&!q.includes(b)&&!/岛内外/.test(q)?a:b;
   const [start,end]=period(q);
   const domain=pair.t.rows.filter(([y])=>(!start||y>=start)&&(!end||y<=end));
   const rows=domain.map(([year,x,y])=>[year,Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x+y>0?100*(target===a?x:y)/(x+y):null]);
   if(rows.length<2||rows.some(row=>row[1]===null))return null;
   const metric=pair.title.split(' ·')[0],name=target+metric+'占比',lo=rows[0],hi=rows.at(-1);
   const first=lo[1].toFixed(1),last=hi[1].toFixed(1);
   const head=first===last?name+'在期初和期末均为 '+first+'%。':name+'从 '+first+'% '+(hi[1]>lo[1]?'升至':'降至')+' '+last+'%。';
   return {name,shape:'line',unit:'%',head,points:rows,labels:[name],rows,keys:['年份',name+'（%）'],left:lo[0],right:hi[0],
     owner:materialIndex.tableName(table),foot:target+'占比按'+target+'合计除以'+a+'与'+b+'合计计算。'+(pair.t.note||'')};
 }
 function chartData(r){
   const unit=r.unit?'（'+r.unit+'）':'';
   if(r.shape==='bars'){
     const byYear=r.points.every(([k])=>/^\d{4}$/.test(k));
     const name=r.labels.length===1?r.labels[0]:r.name;
     const dim=byYear?'年份':r.kind==='world'?'经济体':r.kind==='student'?r.keys[0]:r.kind==='planet'?'发现方法':r.kind==='museum'?'藏品类别':'项目';
     const dated=!byYear&&Number.isInteger(r.left)&&Number.isInteger(r.right);
     return {keys:[...(dated?['年份']:[]),dim,name+unit],rows:r.points.map(p=>dated?[spanText(r.left,r.right),...p]:p)};
   }
   if(r.shape==='scatter'){
     if(r.monthly||r.wide)return {keys:r.keys,rows:r.rows};
     return {keys:r.keys,rows:r.points};
   }
   const cols=r.labels.map(label=>label+unit);
   return r.monthly?{keys:['年份','月份',...cols],rows:r.points.map(p=>[r.left,...p])}:
     {keys:['年份',...(r.kind==='world'?r.keys.slice(1):cols)],rows:r.points};
 }
 function selection(s){
   const all=reports(s),table=all.find(x=>x.measure===s.chartTable)||all[0];
   if(!table)return {all,r:s.importChart};
   const query=s.sourceBrief||s.brief||'',paired=comparison(s,table);
   if(paired&&s.chartMode!=='raw')return {all,table,paired,r:paired};
   const group=/岛内|岛外/.test(query)&&!new RegExp(DB.terms.unit).test(query)?materialIndex.cityById.get('island_'+table.measure):null;
   const item=group||table;
   const w=work(s),fields=w?.plan?.checks?.filter(c=>w.tables?.get(c.id)?.measure===table.measure).flatMap(c=>c.values||[])||[];
   const requested=item.t.columns.some(col=>query.includes(col))||new RegExp(DB.terms.unit).test(query);
   const columns=requested?'':fields.filter(n=>item.t.columns.includes(n)).join(' ');
   const r=bookReport({kind:'xiamen',cityKey:item.measure,query:query+' '+columns,range:period(query)},{});
   if(r.empty)return {all,table};
   r.left=r.xs[0];r.right=r.xs.at(-1);
   return {all,table,paired,r};
 }
 function header(s,section){
   const charts=reports(s).length>0||s.importChart;
   const busy=!!s.trace?.busy||['checking','reviewing'].includes(s.phase);
   const topics=s.topics&&courseOutline.build(s).choices.length;
   const tabs=[['plan','研究方案'],['data',charts?'数据与图表':'数据与字段'],['team',team(s)]];
   const bar=tabs.map(([v,t])=>{
     const current=section===v||section==='checks'&&v==='team'||section==='materials'&&v==='data';
     const [op,value]=v==='team'&&s.plan?['tab','work']:['result-page',v];
     const disabled=busy&&v==='team';
     return `<button type="button" data-course="rv-${op}" data-value="${value}" aria-pressed="${current}" class="${current?'here':''}"${disabled?' disabled title="当前步骤结束后可分工"':''}>${t}</button>`;
   }).join('');
   const toggler=section==='full'?action('page',topics?'看选题':'回到步骤','plan','c-link cr-full'):
      s.plan&&!s.trace?courseView.act('tab','完整方案'+icon('right',14),'raw','c-link cr-full'):
      action('full',(topics?'完整建议':busy&&!s.trace?.answer?'先看初稿':'完整方案')+icon('right',14),'','c-link cr-full');
   return `<header class="cr-head" id="rv-title">
    <div class="cr-line"><div class="cr-meta">${courseView.act('brief','作业要求','','c-muted')}${s.params?'<span>'+esc(courseOutput.detail({mode:"auto",...s.params}))+'</span>':''}</div>
    <div class="cr-options">${s.canRestore&&!busy?courseView.act('older','第 '+s.versionIndex+' 版'+icon('down',14),'','c-muted'):''}
    ${!busy?courseView.act('amend',icon('pen',15)+' 修改要求','','c-link')+'<button type="button" data-course="saveProgress" class="c-link" title="下载可继续编辑的进度文件">'+icon('download',15)+' 保存进度</button>':''}</div></div>
    <h1>${esc(title(s))}</h1>
    <div class="cr-tabs"><div class="studyTabs">${topics?action('page','候选题目','plan',section!=='full'?'here':''):bar}</div>${toggler}</div>${s.restoredNotice?courseView.small(s.restoredNotice):''}</header>`;
 }
 function sourceRow(c,hit,best,tone,tag,info,contents,proposed){
   const ready=tone==='pv-hit',hasRows=best?.kind==='rows';
   const state=ready?(best.bundledSample?'已核列值':'已核对'):hasRows?'有缺口':best?.kind==='dictionary'?'目录线索':hit?'有原表':'待核对';
   const name=label(c,hit);
   const source=hit?materialIndex.tableName(hit):c.source;
   const desc=clean(c.covers?.[0]);
   const why=hasRows?tag:proposed?'拟用字段　'+proposed:c.find||desc;
   const hint=(ready&&hit)||(!hasRows&&!proposed)?'':short(clean(why).split(/[。；]/)[0],44);
   return `<div class="cr-var" data-key="${esc(c.id)}">
     <details class="cr-proof" id="pv-${esc(c.id)}">
       <summary><span class="fieldTitle"><span class="roleMark ${ready?'role-y':'cr-needed'}">${state}</span><h4>${esc(name)}</h4></span>
       <span class="cr-toggle">${ready?'字段':'怎么查'}${icon('down',14)}</span>
       <span class="cr-src">${esc(source)}</span>
       ${hint?`<span class="cr-hint">${esc(hint)}</span>`:''}</summary>
       <div class="cr-content">${desc&&desc!==name?`<p>${esc(desc)}</p>`:''}
        ${info?`<div class="pv-facts">${info}</div>`:''}${contents}</div>
     </details>
     ${hit?courseBridge.tableLink(hit):courseBridge.tools(c)}
    </div>`;
 }
 function topics(s){
   const {choices}=courseOutline.build(s);
   if(!choices.length)return '';
   s.topicOptions=choices.map(v=>[v.title,v.question&&v.question!==v.title?v.question:''].filter(Boolean).join('。'));
   return `<div class="cr-directions">${choices.map((item,i)=>`<article>
      <span class="cr-letter">${esc(item.id||String(i+1))}</span>
      <div><h2>${esc(item.title)}${item.recommended?'<small>推荐</small>':''}</h2>
      ${item.question&&item.question!==item.title?'<p>'+esc(courseOutline.excerpt(item.question,106))+'</p>':''}
      ${item.source?'<p class="cr-from">'+esc(courseOutline.excerpt(item.source,90))+'</p>':''}</div>
      ${courseView.act('pickTopic','选这个 '+icon('right',15),String(i),item.recommended?'primary':'secondary')}
    </article>`).join('')}</div>`;
 }
 function instructions(s,items){
   const missing=items.find(a=>!a.ready),first=items.find(a=>a.ready&&a.hit);
   const steps=[];
   const original=s.importSteps?.length&&!s.trace?.answer?s.importSteps.map(t=>({text:clean(t)})):courseOutline.build(s).steps;
   const hand=/(?:仅|只|只能|全程|不写代码|不用电脑).{0,5}(?:手机|手工|人工|现场|手动)/.test((s.sourceBrief||'')+' '+(s.direction||''));
   const checked=items.find(a=>a.ready&&a.best?.bundledSample);
   const sample=checked?.best.bundledSample||(!s.trace&&!s.imported?.length&&courseBridge.questionTable(s.sourceBrief)?.sample);
   if(sample)steps.push(['下载 '+sample.period+'的图表数据，核对'+sample.columns.slice(1).join('、')+'列、单位和来源页。','data',checked?.id||'']);
   const tasks=original.filter(a=>a.text&&!(sample&&!missing&&/(?:逐[年卷]|全量).{0,5}(?:摘录|抄)|(?:先查|试查|查找).{0,25}年鉴/.test(a.text)));
   const spec=clean(s.plan?.first);
   if(spec&&spec.length>=5&&!tasks.length&&!/(?:接口|[A-Za-z]+\.[A-Za-z]+\.)/.test(spec))steps.push([courseOutline.excerpt(spec,62),'full','']);
   if(!tasks.length&&!steps.length&&hand){
     const note=clean(s.draft).split(/[。；\n]/).find(x=>/(?:手机|手工|页面|人工)/.test(x)&&/打开|记录|确认|截图|浏览|选取/.test(x));
     if(note)steps.push([courseOutline.excerpt(note),'full','']);
   }
   for(const {text,line} of tasks.slice(0,3-steps.length)){
     steps.push([courseOutline.excerpt(text,62),'full',Number.isInteger(line)?String(line):'']);
   }
   if(!steps.length&&missing){
     steps.push(['核对「'+short(missing.name,32)+'」的来源和口径。','field',missing.id]);
   }
   if(first&&!sample&&steps.length<3){
     const pair=comparison(s,first.hit);
     steps.push([pair?'查看'+pair.name+'的变化趋势。':'检查「'+short(first.name,24)+'」的原始记录。','data',first.id]);
   }
   if(!steps.length&&s.plan?.materials?.length)steps.push(['查看「'+short(s.plan.materials[0].name)+'」需要的字段。','materials','']);
   if(!steps.length)steps.push(['阅读方案，核对作业要求和交付内容。','full','']);
   const join=s.trace?.result?.joins?.[0];
   if(join&&steps.length<3)steps.push(['按'+(join.left?.join('、')||'共同键')+'核对两表能配对的记录。','data','']);
   if(items.length>1&&steps.length<3)steps.push(['把可用字段对齐，标出缺项。','evidence','']);
   if(!s.trace?.busy&&!['checking','reviewing'].includes(s.phase)){
     const detail=s.params?.minutes?'准备 '+s.params.minutes+' 分钟汇报。':'确认交付和截止时间。';
     steps.push([s.params?.members>1?'安排 '+s.params.members+' 人分工，'+detail:detail,'team','']);
   }
   return steps;
 }
 function finding(s,items){
   const missing=items.find(v=>!v.ready),valid=items.filter(v=>v.ready);
   const source=valid.find(v=>v.hit&&v.best?.bundledSample)||valid.find(v=>v.hit&&v.best?.bundled),table=source?.hit;
   const candidate=table&&!source.c.where?.length&&comparison(s,table);
   const example=candidate&&source.best.complete>=candidate.rows.length?candidate:null;
   const sample=source?.best?.bundledSample;
   const known=sample?'已核列值 · 可直接下载 CSV':table?materialIndex.tableName(table)+' · '+(example?spanText(example.left,example.right)+' 年':'原表覆盖 '+materialIndex.dates(table)):s.importChart?.name||'下一步';
   const summary=sample?courseBridge.sampleText(sample)+'。':example?example.head:table?table.title+'已核对 '+source.best.complete+' 行。':valid.length?valid.length+' 项已核对。':'';
   let text=summary;
   if(missing)text+=summary?'还有 '+items.filter(v=>!v.ready).length+' 项待核对。':'还需核对「'+short(missing.name,22)+'」。';
   else if(!text)text=short(clean(s.importChart?.head||s.plan?.first||'先看作业要求，再确认要查的资料。'),80);
   const move=missing?'field':table||s.importChart?'data':'full';
   const go=missing?'查看待核项':table||s.importChart?'看图表':'查看方案';
   const spark=example?action('data',trend(example),source.id,'cr-spark'):'';

   return `<div class="studyFinding cr-summary"><div><small>${esc(known)}</small><strong>${esc(text)}</strong></div>
     ${spark}${action(move,go+' '+icon('arrow',16),missing?.id||source?.id||'','primary')}</div>`;
 }
 function trend(r){
   const vals=r.points.map(row=>row[1]),max=Math.max(...vals),min=Math.min(...vals);
   const coords=vals.map((n,i)=>[5+i*114/(vals.length-1),max===min?20:35-(n-min)*29/(max-min)]);
   const points=coords.map(p=>p.join(',')).join(' ');
   return `<svg width="124" height="42" viewBox="0 0 124 42" role="img" aria-label="查看${esc(r.name)}趋势图"><polygon points="5,41 ${points} 119,41" fill="#d7e9f3"/><polyline points="${points}" fill="none" stroke="#216795" stroke-width="2.2" stroke-linejoin="round"/><circle cx="119" cy="${coords.at(-1)[1]}" r="3.4" fill="#216795"/></svg>`;
 }
 function snippets(cards){
   return cards.map(c=>`<div class="cr-txt">${action('full',esc(c.text)+icon('right',14),String(c.line))}
     ${c.detail?courseView.small(c.detail):''}</div>`).join('');
 }
 function cardList(s){
   const {cards,sheets}=courseOutline.build(s);
   return snippets(cards)+
     sheets.map(sheet=>`<div class="cr-txt"><h4>${esc(sheet.label||'记录表')} · ${sheet.heads.length} 列</h4>
     ${courseView.small(courseOutline.excerpt(sheet.heads.map(courseOutline.normalize).join('、'),94))}
     ${action('sheet',icon('download',15)+' 下载空表 CSV',String(sheet.index))}</div>`).join('');
 }
 function issues(s){
   const current=s.trace?.answer||s.restoredAnswer||s.draft||'';
   const checks=[...designCheck.notes(current,[s.direction,s.sourceBrief].filter(Boolean).join('\n'),s.params?.members),
     ...courseIntake.languageNotes(current,[s.sourceBrief,s.direction].filter(Boolean).join('\n'))];
   return checks.length?`<aside class="cr-issues"><strong>需要核对</strong>${courseView.warn(checks)}</aside>`:'';
 }
 function layout(s,items,fields,top=''){
   const steps=instructions(s,items);
   const panel=stepPanel(steps.map(x=>x[0]),'','','','',steps.map(([,op,v])=>({op:'result-'+op,value:v||''})));
   const draftCards=cardList(s);
   const brief=courseOutline.build(s);
   const label=items.length||s.imported?.length||fields&&!draftCards?'变量与数据库':draftCards?'所需材料':'方案要点';
   const lead=brief.text.split(/\n/).map(courseOutline.normalize).find(t=>t.length>=15&&!/^[|{[]/.test(t));
   const content=fields||draftCards||snippets(brief.sections)||(lead?`<p class="cr-lead">${esc(courseOutline.excerpt(lead,180))}</p>`:'')+action('full','阅读方案');
   return `${top}${issues(s)}<div class="planGrid cb-grid cr-grid"><div id="cb-plan">${panel}</div>
    <section id="cb-data" class="fieldPanel cb-data"><div class="fieldBar"><h3>${label}</h3></div>${content}</section></div>`;
 }
 function dataView(s,fields){
   const {all,table,paired,r}=selection(s);
   if(!r)return `<section id="cb-data" class="cr-evidence">${fields||'<p>还没有可用的数据表。</p>'}</section>`;
   const controls=all.length>1?`<select id="cr-table" aria-label="原表">${all.map(x=>`<option value="${esc(x.measure)}" ${table.measure===x.measure?'selected':''}>${esc(x.title)}</option>`).join('')}</select>`:'';
   const dates=r.periodLabel||(r.left?spanText(r.left,r.right)+' 年':'');
   const original=table?btn('viewMaterial','看原表',table.measure,'small')+btn('courseCSV','下载完整原表',table.measure,'small'):action('original','看原表');
   return `<section class="cr-dataset"><div class="cr-line"><h2>${esc(table?materialIndex.tableName(table):r.name)}</h2>${controls}</div>
    <div class="cr-line cr-chartbar"><div>${esc(dates)}${paired?['share','raw'].map((mode,i)=>action('chart',i?'原始值':esc(paired.name),mode,(s.chartMode||'share')===mode?'here':'')).join(''):''}</div>
    <div class="c-bar">${action('csv','下载图表数据 CSV')}${action('svg','导出图表')}${original}</div></div>
    <div id="cr-legend"></div><div id="cr-plot" class="cr-plot" tabindex="0" aria-label="按左右方向键浏览数据"></div><p class="c-footnote" id="cr-note"></p>
    <details class="cr-records"><summary>来源与字段</summary><section id="cb-data">${fields}</section></details></section>`;
 }
 let watch;
 function mount(s){
   watch?.disconnect();
   const chart=$('cr-plot');
   if(!chart)return;
   const draw=()=>{
     if(!chart.isConnected)return;
     const {r}=selection(s);
     if(!r||!chart.clientWidth)return;
     $('cr-legend').innerHTML=r.labels.map((l,i)=>`<span><i style="background:${tint(i)}"></i>${esc(l)}</span>`).join('')+`<span>${esc(r.unit||'')}</span>`;
     $('cr-note').textContent=r.foot||'';
     paintChart(chart,r);
   };
   draw();watch=new ResizeObserver(draw);watch.observe(chart);
   if($('cr-table'))$('cr-table').onchange=e=>{s.chartTable=e.target.value;s.chartMode='share';courseView.show(s,false)};
 }
 function exportChart(s,format='svg'){
   const {r}=selection(s);
   if(!r)return;
   if(format==='csv'){
     const {keys,rows}=chartData(r);
     csvDownload('鹭问-'+r.name.replace(/[\\/:*?"<>|]/g,'')+'-图表数据',keys,rows);return;
   }
   downloadFile('鹭问-'+r.name+'.svg',plotExport(r),'image/svg+xml;charset=utf-8');
 }
 function assign(s){
   if(s.trace?.busy)return '';
   const text=s.params?.members===1?'生成个人安排':s.trace?.answer?'生成小组分工':'按初稿分工';
   const params=s.pendingSchedule||s.params||{};
   const number=(key,label)=>{
     const [lo,hi]=courseCore.bounds[key];
     return `<label>${label}<input type="number" min="${lo}" max="${hi}" step="1" inputmode="numeric" id="cr-${key}" value="${esc(params[key]??'')}" placeholder="选填"></label>`;
   };
   return `<section class="cr-assign">
    <div class="cr-inputs">${number('members','人数')}${number('days','剩余天数')}${number('minutes','汇报分钟')}</div>
    <div class="c-bar"><div data-model-slot>${modelSession.badge()}</div>
    ${courseView.act('arrange',s.plan?'查看安排':text,'','primary')}</div>
    </section>`;
 }
 function organized(s,work,original,tools){
   const sec=s.resultPage||'plan';
   const fields=sec==='data'||sec==='plan'?courseBridge.reference(s):'';
   const content=sec==='data'?dataView(s,fields):sec==='full'?original(s):sec==='team'?tools+work(s):
     layout(s,[],fields||courseView.act('tab','材料与字段','materials'),finding(s,[]));
   return header(s,sec)+`<section id="rv-panel">${content}</section>`;
 }
 return {organized,assign,topics,title,header,layout,finding,entries,sourceRow,dataView,mount,exportChart,cardList,issues};
})();
