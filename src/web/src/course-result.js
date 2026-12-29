/* Result presentation only. The draft, observations, and editable plan remain
   independent; changing screens must not request another model response. */
const courseResult=(()=>{
 const action=(key,label,value='',cls='c-link')=>courseView.act('result-'+key,label,value,cls);
 const work=s=>s.trace?.pending||s.trace?.current;
 const team=s=>s.params?.members===1?'个人安排':'小组分工';
 const clean=x=>String(x||'').replace(/https?:\/\/\S+/gi,'').replace(/[*#\x60]/g,'').trim();
 const short=(s,n=28)=>s.length<=n?s:s.slice(0,n-1)+'…';
 function title(s){
   const lines=clean(s.sourceBrief||s.direction||s.brief).split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean);
   const first=lines.find(x=>/[？?]/.test(x))||lines[0]||'';
   const subject=first.match(/^.{4,62}?[？?]/)?.[0]||first.split(/[。；]/)[0];
   return short(subject||s.plan?.title||'研究方案',62);
 }
 function label(c,hit){
   if(hit)return hit.title;
   const cover=clean(c.covers?.[0]);
   const phrase=cover.split(/[，。；（(]/)[0].replace(/^[^：]{1,12}：/,'').trim();
   const wanted=(c.values||[]).filter(v=>v&&!c.keys?.includes(v));
   return short(phrase&&phrase.length<=26?phrase:wanted.length?wanted.slice(0,2).join('、'):phrase||clean(c.source),29);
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
   for(const h of materialIndex.lookup(s.sourceBrief||s.brief||'')){
     if(!h.conflict&&isPublic(sourceMap.get(h.id))&&!keys.has(h.measure)&&keys.size<4)keys.add(h.measure);
   }
   return [...keys].map(k=>materialIndex.cityById.get(k)).filter(Boolean);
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
   const [start,end]=bounds(s,table);
   const domain=pair.t.rows.filter(([y])=>(!start||y>=start)&&(!end||y<=end));
   const rows=domain.map(([year,x,y])=>[year,Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x+y>0?100*y/(x+y):null]);
   if(rows.length<2||rows.some(row=>row[1]===null))return null;
   const metric=pair.title.split(' ·')[0],name=b+metric+'占比',lo=rows[0],hi=rows.at(-1);
   const first=lo[1].toFixed(1),last=hi[1].toFixed(1);
   const head=first===last?name+'在期初和期末均为 '+first+'%。':name+'从 '+first+'% '+(hi[1]>lo[1]?'升至':'降至')+' '+last+'%。';
   return {name,shape:'line',unit:'%',head,points:rows,labels:[name],rows,keys:['年份',name+'（%）'],left:lo[0],right:hi[0],
     owner:materialIndex.tableName(table),foot:b+'占比按'+b+'合计除以'+a+'与'+b+'合计计算。'+(pair.t.note||'')};
 }
 function bounds(s,table){
   if(table.monthly)return [null,null];
   const range=period(s.sourceBrief||s.brief||'');
   return table.years.some(y=>(!range[0]||y>=range[0])&&(!range[1]||y<=range[1]))?range:[null,null];
 }
 function graph(s,table,mode){
   const paired=comparison(s,table);
   if(paired&&mode!=='raw')return paired;
   const base=bookReport({kind:'xiamen',cityKey:table.measure,query:'',range:bounds(s,table)},{});
   return base.cityGroups?.some(([x])=>x==='zones')?bookReport({kind:'xiamen',cityKey:table.measure,query:'',range:bounds(s,table)},{cityView:'zones'}):base;
 }
 function header(s,section){
   const charts=reports(s).length>0||s.importChart;
   const tabs=[['plan','研究方案'],['data',charts?'数据与图表':'数据与字段'],['team',team(s)]];
   const bar=tabs.map(([v,t])=>{
     const current=section===v;
     const [op,value]=v==='team'&&s.plan&&section==='team'?['tab','work']:['result-page',v];
     return `<button type="button" data-course="rv-${op}" data-value="${value}" aria-pressed="${current}" class="${current?'here':''}">${t}</button>`;
   }).join('');
   return `<header class="cr-head">
    <div class="cr-line"><div class="cr-meta">${courseView.act('brief','作业要求','','c-muted')}${s.params?'<span>'+esc(courseOutput.detail({mode:"auto",...s.params}))+'</span>':''}</div>
    <div class="cr-options">${s.canRestore?courseView.act('older','切换版本','','c-muted'):''}
    ${s.plan&&!s.trace?courseView.act('back',icon('pen',15)+' 修改作业','','c-link'):courseView.act('amend',icon('pen',15)+' 修改要求','','c-link')}</div></div>
    <h1>${esc(title(s))}</h1>
    <div class="cr-tabs"><div class="studyTabs">${bar}</div>${section==='full'?action('page','回到步骤','plan','c-link cr-full'):s.plan&&!s.trace?courseView.act('tab','完整方案'+icon('right',14),'raw','c-link cr-full'):action('full','完整方案'+icon('right',14),'','c-link cr-full')}</div></header>`;
 }
 function sourceRow(c,hit,best,tone,tag,info,contents,proposed){
   const ready=tone==='pv-hit',hasRows=best?.kind==='rows';
   const state=ready?'已核对':hasRows?'有缺口':best?.kind==='dictionary'?'目录线索':hit?'有原表':'待核对';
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
 function instructions(s,items){
   const missing=items.find(a=>!a.ready);
   const first=items.find(a=>a.ready);
   const steps=[];
   if(missing){
     const keys=[...new Set([...(missing.c.keys||[]),missing.c.time].filter(Boolean))];
     const lead=clean(missing.c.find).split(/[。；]/)[0];
     const task=lead&&lead.length<=38&&/^(?:查|搜|检索|确认|下载|获取|对照|检查|核对|核实|记录|打开|收集|提取)/.test(lead)?lead:
       '核对「'+short(missing.name,21)+'」'+(keys.length?'，按'+keys.slice(0,2).join('和')+'检查':'的来源和口径');
     steps.push([task+'。','field',missing.id]);
   }
   if(first){
     const pair=comparison(s,first.hit);
     steps.push([pair?'查看'+pair.name+'的变化趋势。':'检查「'+short(first.name,20)+'」的原始记录。',first.hit?'data':'field',first.id]);
   }
   if(s.importSteps?.length&&!items.length)for(const t of s.importSteps.slice(0,3))steps.push([short(clean(t),58),'full','']);
   if(!steps.length&&s.plan?.materials?.length)steps.push(['查看「'+short(s.plan.materials[0].name)+'」需要的字段。','materials','']);
   if(!steps.length){
     const firstLine=clean(s.plan?.first||'').split(/[。；]/)[0];
     steps.push([firstLine?short(firstLine,48):'核对题目要求和交付内容。',firstLine?'full':'brief','']);
   }
   const join=s.trace?.result?.joins?.[0];
   if(join)steps.push(['按'+(join.left?.join('、')||'共同键')+'核对两表能配对的记录。','data','']);
   else if(items.length>1)steps.push(['把可用字段对齐，标出缺项。','evidence','']);
   if(!items.length&&!s.importSteps?.length)steps.push(['查看研究方案，确定要用的资料。','full','']);
   const detail=s.params?.minutes?'准备 '+s.params.minutes+' 分钟汇报。':'确认每项交付物和截止时间。';
   steps.push([s.params?.members>1?'安排 '+s.params.members+' 人分工，'+detail:detail,'team','']);
   return steps;
 }
 function finding(s,items){
   const missing=items.find(v=>!v.ready),valid=items.filter(v=>v.ready);
   const source=valid.find(v=>v.hit&&v.best?.bundled),table=source?.hit;
   const candidate=table&&!source.c.where?.length&&comparison(s,table);
   const example=candidate&&source.best.complete>=candidate.rows.length?candidate:null;
   const known=table?materialIndex.tableName(table)+' · '+(example?spanText(example.left,example.right)+' 年':materialIndex.dates(table)):s.importChart?.name||'下一步';
   const summary=example?example.head:table?table.title+'已核对 '+source.best.complete+' 行。':valid.length?valid.length+' 项已核对。':'';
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
 function layout(s,items,fields,top=''){
   const steps=instructions(s,items);
   const panel=stepPanel(steps.map(x=>x[0]),'','','','',steps.map(([,op,v])=>({op:'result-'+op,value:v||''})));
   return `${top}<div class="planGrid cb-grid cr-grid"><div id="cb-plan">${panel}</div>
    <section id="cb-data" class="fieldPanel cb-data"><div class="fieldBar"><h3>变量与数据库</h3></div>${fields||action('full','查看方案中的资料要求')}</section></div>`;
 }
 function dataView(s,fields){
   const all=reports(s);
   if(!all.length&&s.importChart)return `<section class="cr-dataset"><h2>${esc(s.importChart.name)}</h2><div class="c-bar cr-chartbar">${action('original','看原表')}${action('csv','下载 CSV')}${action('svg','导出图表')}</div><div id="cr-legend"></div><div id="cr-plot" class="cr-plot" tabindex="0" aria-label="按左右方向键浏览数据"></div><p class="c-footnote" id="cr-note"></p></section>`;
   if(!all.length)return `<section id="cb-data" class="cr-evidence">${fields||'<p>还没有可用的数据表。</p>'}</section>`;
   const table=all.find(x=>x.measure===s.chartTable)||all[0],paired=comparison(s,table);
   const controls=all.length>1?`<select id="cr-table" aria-label="原表">${all.map(x=>`<option value="${esc(x.measure)}" ${table.measure===x.measure?'selected':''}>${esc(x.title)}</option>`).join('')}</select>`:'';
   return `<section class="cr-dataset"><div class="cr-line"><h2>${esc(materialIndex.tableName(table))}</h2>${controls}</div>
    <div class="cr-line cr-chartbar"><div>${paired?['share','raw'].map((mode,i)=>action('chart',i?'原表各列':esc(paired.name),mode,(s.chartMode||'share')===mode?'here':'')).join(''):esc(materialIndex.dates(table))}</div>
    <div class="c-bar">${btn('viewMaterial','看原表',table.measure,'small')}${btn('courseCSV','下载 CSV',table.measure,'small')}${action('svg','导出图表')}</div></div>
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
     const list=reports(s),table=list.find(t=>t.measure===s.chartTable)||list[0];
     const r=table?graph(s,table,s.chartMode):s.importChart;
     if(!r||!chart.clientWidth)return;
     $('cr-legend').innerHTML=r.labels.map((l,i)=>`<span><i style="background:${tint(i)}"></i>${esc(l)}</span>`).join('')+`<span>${esc(r.unit||'')}</span>`;
     $('cr-note').textContent=r.foot||'';
     paintChart(chart,r);
   };
   draw();watch=new ResizeObserver(draw);watch.observe(chart);
   if($('cr-table'))$('cr-table').onchange=e=>{s.chartTable=e.target.value;s.chartMode='share';courseView.show(s,false)};
 }
 function exportChart(s){
   const all=reports(s),table=all.find(t=>t.measure===s.chartTable)||all[0];
   const r=table?graph(s,table,s.chartMode):s.importChart;
   if(!r)return;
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
 return {organized,assign,title,header,layout,finding,entries,sourceRow,dataView,mount,exportChart};
})();
