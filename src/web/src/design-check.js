// Operate on proposed plans, never on the user's records or on observed counts.
const designCheck=(()=>{
 const compact=s=>String(s||'').replace(/[* \t]/g,'');
 const staffing=/(?:分工|排班|各自.{0,8}(?:哪天|做什么)|谁.{0,6}负责)/;
 const fieldwork=/观察|采集|抽样|问卷|调查|受访|访谈|巡查|扫描|记录员/;
 function guide(request,prior=''){
   const q=compact(request),all=q+'\n'+compact(prior),notes=[];
   if(fieldwork.test(all)){
     notes.push('区分项目分工与受访者的记录。优先用匿名序号，每行只含研究所需原始字段，派生量另算。把样本条件落实到分子和分母，无法观测不按零计入均值，缺测率另列，分母为零不估计。');
     if(/问卷|选项|分档|分组/.test(all))notes.push('分档须互斥、覆盖边界，未经历者单列。无界档不用虚构中点，秩相关可直接用等级。');
     if(/每天|每日|工作日|时段|周[一二三四五六日]|排班|轮班/.test(all))notes.push('按每行单位复算计划数。按日期列出可用时段，分开试记、正式和缺测，不自加个人上限。');
     if(/停收|收工|排队|离场/.test(all))notes.push('停收只限制新入组，另定在途记录的最终判定时刻。每人只归一类，异常剔除范围在表头、步骤与分母中保持一致。');
   }
   if(staffing.test(q))notes.push('只补分工时保留样本、研究问题和观察频次，组员日程写进步骤。');
   if(/年报|报表|原表/.test(all))notes.push('未提供合计行时，核对合计只能作为有同口径合计时的可选步骤。');
   if(prior&&notes.length)notes.push('新版备选也须遵守新限制，改动摘要按新旧稿的实际差异写。');
   return notes.join('');
 }
 // If counts are explicitly tied to one observation per location and time, an
 // incorrect product propagates to fieldwork and to the exported assignment.
 function sample(p){
   const s=compact(p.unit);
   if(!/每行|一行|每条记录/.test(s)||/轮换|轮流|交替|抽查|每次抽|每天抽|部分时段|有效记录|实际记录|实收|预计|上限|下限|至少|最多|每行.{0,18}汇总/.test(s))return;
   const sites=s.match(/(\d{1,4})(?:间|个|处|家|台|所|座|条)(教室|场地|车站|站点|点位|观察点|门店|商铺|设备|机器|路口|样方|线路|学校)/);
   const days=s.match(/(\d{1,3})(?:个)?(?:工作日|观测日|观察日|天)/);
   const freq=s.match(/每(?:天|日|个?工作日)(?:共|观察|巡查|扫描|记录|采集)?([1-9]\d?|[一两二三四五六七八九])次/);
   const times=s.match(/每(?:天|日|个?工作日)((?:[\u4e00-\u9fff]{1,4}[、与和及]){1,5}[\u4e00-\u9fff]{1,4})各(?:扫描|记录|观察|巡查)?[1一]次/);
   if(!sites||!days||(!freq&&!times)||!s.split(/每行|一行|每条记录/).slice(1).some(t=>t.includes(sites[2])&&/一次|一[个次]?(?:扫描|观察|巡查|测量|时点|时段)/.test(t)))return;
   if(/[~–—至-]\d{1,4}(?:间|个|处|家|台|所|座|条|天|次)/.test(s)||[...s.matchAll(/\d+(?:个)?(?:工作日|观测日|观察日|天)/g)].length!==1)return;
   const n=freq?Number(freq[1])||'零一二三四五六七八九'.indexOf(freq[1].replace('两','二')):times[1].split(/[、与和及]/).length;
   const total=+sites[1]*+days[1]*n;
   if(!total)return;
   const claim=/(?:共计?|合计|计划)(?:约)?\s*(\d{1,8})\s*(次(?:扫描|观测|观察|巡查|记录|测量)|条(?:记录)?|行)/g;
   const fix=line=>line.replace(claim,(whole,x,unit)=>+x&&+x!==total?'计划'+total+unit:whole);
   const totals=[...p.unit.matchAll(claim)];
   if(totals.length!==1||!+totals[0][1]||+totals[0][1]===total)return;
   p.unit=fix(p.unit);
   p.steps=p.steps.map(step=>/实际|有效|已采|已收|抽查|至少|最低|预期|预计/.test(step)?step:step.replace(claim,(full,x)=>x===totals[0][1]?fix(full):full));
 }
 // Joint frequency and frequency conditional on an empty site are different
 // estimands. Intervene only if both the condition and a matching formula exist.
 function denominator(p){
   if(!/(?:无人|没人|空置|人数为0)(?:时|的情况下|条件下|状态下)/.test(p.question)||!/率|比例|占比/.test(p.question))return;
   const cond='(?:[室场]内|在场|现场)?人数(?:为|=|＝)0|无人';
   const formula=new RegExp('('+cond+')(且[^/÷，。；]{1,18}次数\\s*[/÷]\\s*)((?:该组|本组)?)(?:所有|全部|总)?(扫描|观察|巡查|观测|检查|记录)(次数|总次数)','g');
   const fix=s=>s.replace(formula,(_,c,num,group,kind)=>c+num+group+c+'的'+kind+'次数');
   const m=fix(p.method);
   if(m===p.method&&!new RegExp('[/÷]\\s*(?:该组|本组)?(?:'+cond+')的?(?:扫描|观察|巡查|观测|检查|记录)次数').test(m))return;
   p.method=m.replace(/[，、]以(?:在场|室内)?人数(?:作|为|作为)控制(?:变量)?/g,'');
   if(!/分母.{0,3}[零0]/.test(m))p.method=p.method.replace(/[。；]?$/,'。分母为零的组不估计该比例。');
   p.steps=p.steps.map(fix);
   for(const v of p.variables)if(/(?:人数(?:为|=|＝)0|无人)且.{1,16}记1/.test(v.measure)&&!/仅在无人|有人时不/.test(v.measure))
     v.measure=v.measure.replace(/(?:其余|否则)记0/,'无人且未发生记0，有人时不纳入该比例，缺测另记');
 }
 function ordinal(p,request){
   if(!/秩相关|Spearman/i.test(p.method+' '+p.steps.join(' '))||/敏感性|近似|假设|指定中点|用中点/.test(request))return;
   const bands=/[<＜](\d+)分钟((?:[、，,]\d+[–—~-]\d+分钟){2,6})[、，,][>＞](\d+)分钟/;
   const vars=p.variables.filter(v=>bands.test(v.measure)||/分钟至不足.*按档位顺序编码/.test(v.measure));
   if(vars.length!==1)return;
   const v=vars[0],b=v.measure.match(bands);
   if(b){
    const pairs=b[2].slice(1).split(/[、，,]/).map(s=>s.match(/\d+/g).map(Number));
    if(!pairs.every(([lo,hi],i)=>lo<hi&&lo===(i?pairs[i-1][1]:+b[1]))||pairs.at(-1)[1]!==+b[3])return;
    const label=pairs.map(([lo,hi],i)=>lo+'分钟至'+(i===pairs.length-1?'':'不足')+hi+'分钟');
    const na=/不适用|未经历|未发生/.test(v.measure)?'':'、未经历（不适用，单列人数）';
    v.measure=v.measure.replace(bands,'不足'+b[1]+'分钟、'+label.join('、')+'、超过'+b[3]+'分钟'+na)
      .replace(/(?:可)?取组中值折算分钟/,'按档位顺序编码，不适用者不进秩相关');
   }
   p.steps=p.steps.map(s=>s.replace(/按组中值[（(][\d.、，, \s]+分钟[）)]折算/g,'按档位顺序编码').replace(/折算分钟(?=[”」])/g,'等级')
     .replace(/剔除关键题缺失(?!（不含)/,'剔除关键题缺失（不含“不适用”）'));
 }
 // A staffing request must not introduce a second observation per respondent.
 function schedule(p,q,old){
   const daily=/每人.{0,6}(?:每天|每日)|每天.{0,6}每人|每名(?:学生|受访者).{0,6}(?:每天|每日)/;
   if(!old?.variables||!staffing.test(q)||!daily.test(p.question)||daily.test(old.question+old.method)||
      /每日|每天|逐日|追踪|日记|补充活动|记录活动/.test(q)||!/每行.{0,8}一名/.test(p.unit))return;
   const added=p.variables.filter(v=>!old.variables.some(w=>v.name===w.name)&&/每天|每日|[两二三四五六七\d]天各记录/.test(v.measure));
   if(!added.length||added.length===p.variables.length)return;
   const trim=s=>s.split(/([；，。？！])/).map((t,i)=>i%2===0&&daily.test(t)?'':t).join('').replace(/[；，]+(?=[，。；？！]|$)/g,'').replace(/^[；，]/,'');
   const question=trim(p.question),method=trim(p.method);
   if(question.length<8||method.length<8)return;
   p.question=question;p.method=method;
   p.variables=p.variables.filter(v=>!added.includes(v));
   const pair=/(?:两|2)(?:个)?人/.test(q)&&/(?:两|2)天/.test(p.unit);
   const duty=pair?'首日一人按名册抽样，一人发放回收。次日两人交叉核对录入和未响应记录。':'调查组分工另记在排班表。';
   p.steps=p.steps.map(s=>daily.test(s)?duty+'每名受访者只填一次，拒答、未遇另记。':s);
 }
 // A symbolic shortcut must agree with the actual intervals used to
 // count observations. Only use a single, stated width independently
 // confirmed by two adjacent numeric bins of the same closure.
 function intervalNotation(p,request){
   const raw=[request,p.question,p.method,...p.steps,...p.variables.map(v=>v.measure)].join('\n');
   if(!/(?:分箱|区间|组距|分组|分档|直方图)/.test(raw)||/不等宽|不等距|非等距|可变组距|自适应分箱/.test(raw))return;
   const num='(?:0|[1-9]\\d{0,7})(?:[.]\\d{1,6})?';
   const decl=new RegExp('(?:组距|区间宽度|分箱宽度|箱宽|每组宽|宽度|等宽|宽)\\s*(?:取|设为|为|是|改成|改为|=|＝|：|:)?\\s*('+num+')(?![.\\d])|('+num+')\\s*(?:[级岁分年个米秒天]?[宽]|为一档|为一组|组距)(?![度])','g');
   const widths=new Set([...raw.matchAll(decl)].map(m=>Number(m[1]||m[2])));
   if(widths.size!==1)return;
   const w=[...widths][0];if(!Number.isFinite(w)||w<=0)return;
   const range=new RegExp('([[(（【])\\s*(-?'+num+')\\s*[,，]\\s*(-?'+num+')\\s*([)）\\]】])','g');
   const intervals=[...raw.matchAll(range)].map(m=>({a:+m[2],b:+m[3],left:/[\[【]/.test(m[1]),right:/[\]】]/.test(m[4])}));
   const eq=(a,b)=>Math.abs(a-b)<Math.min(w*1e-6,1e-7);
   const good=intervals.filter(t=>t.left!==t.right&&eq(t.b-t.a,w));
   const pair=good.find(x=>good.some(y=>x.left===y.left&&eq(y.a,x.b)));
   if(!pair)return;
   const symbolic=/([[(（【])\s*([a-zA-Z])\s*[,，]\s*\2\s*[+＋]\s*(\d+(?:\.\d+)?)\s*([)）\]】])/g;
   const align=s=>s.replace(symbolic,(original,open,key,inc,close)=>{
     if(/[\[【]/.test(open)!==pair.left||/[\]】]/.test(close)!==pair.right||eq(+inc,w))return original;
     return open+key+', '+key+' + '+w+close;
   });
   p.method=align(p.method);p.steps=p.steps.map(align);
   for(const v of p.variables)v.measure=align(v.measure);
 }
 // Preserve same-day joins between input series. A future outcome needs the
 // following session, unless the series already carries the base date as key.
 function nextSession(p){
   const scope=[p.question,p.unit,p.method,...p.steps].join('。');
   const lead=/(?:下一|下个|下一个|次一)交易日|t\s*[+＋]\s*1(?!\d)/i;
   if(!/交易日/.test(scope)||!lead.test(scope))return;
   for(const v of p.variables){
     if((!lead.test(v.name+v.measure)&&!/次日/.test(v.name))||/已(?:前移|移位|错位|映射)|基准日键|滞后键/.test(v.measure))continue;
     const value=v.measure.replace(/(^|[；;，,。])\s*(?:与|和)\s*(?:t\s*日?|当日)\s*按(?:交易日期|交易日|日期)(?:匹配|对齐|合并|配对)(?=$|[；;，,。])/ig,
       '$1按交易所日历取 t 的下一交易日值');
     if(value.length<=500)v.measure=value;
   }
 }
 function plan(p,request,previous){
   const q=compact(request);
   intervalNotation(p,request);
   nextSession(p);
   const scope=p.question+p.unit;
   if(fieldwork.test(scope+' '+p.method)){
     schedule(p,q,previous);
     sample(p);denominator(p);ordinal(p,q);
     if(/同班|同一班|一个班|单班/.test(scope)&&/问卷|调查/.test(scope+p.method)&&
        !/不同班|多班|各班|跨班|[2-9两二三四五六七八九]个班/.test(scope)&&!/允许扩班|可跨班|可换班|可扩到/.test(q)&&
        /(?:[2-9两二三四五六七八九](?:[—–至~-][2-9])?个?(?:同年级)?班|扩大到多班|扩班|跨班招募)/.test(p.fallback)&&
        !/同意|许可|获批|不扩|禁止|不得|不跨/.test(p.fallback))
       p.fallback='先按本班实际回收数报告，样本不足时只列频数。以下扩班办法须经许可后再采用。'+p.fallback;
     if(!/(?:研究|比较|分析|考察).{0,12}(?:分工|排班)|分工.{0,10}(?:影响|关系)/.test(scope)){
       const obs=p.variables.filter(v=>!/^(?:项目|调查|研究|课题|小)?组(?:成员|员)?(?:任务)?(?:分工|排班|日程)(?:表|安排)?$/.test(v.name));
       if(obs.length)p.variables=obs;
     }
   }
   if(/年报|原表|报表|报告|分项/.test(scope+q))
     p.steps=p.steps.map(s=>s.replace(/^(\d+[.、]\s*)?(核对[^。；，]{1,26}与表内合计(?:数|行)?一致)/,'$1若原表列有同口径合计，再$2'));
   return p;
 }
 function summary(p,old,s){
   if(!old?.unit||!s)return s;
   if(/每人.{0,8}(?:分日|每天|每日)记录/.test(s)&&!/每人.{0,8}(?:分日|每天|每日)记录/.test(p.question+p.method+p.steps.join('')))return p.steps[0];
   if(!/(?:不变|未变|未调整|保持原|未改|没有改)/.test(s))return s;
   const changes=[];
   if(old.unit!==p.unit&&/抽样|样本|观察单位|时间窗/.test(s))changes.push('观察范围与单位');
   if(old.method!==p.method&&/方法|研究设计/.test(s))changes.push('方法');
   if(old.variables?.map(v=>v.name).join('|')!==p.variables.map(v=>v.name).join('|')&&/变量|指标/.test(s))changes.push('变量');
   return changes.length?'本版更新了'+changes.join('、')+'的说明。'+(changes[0]==='观察范围与单位'?p.unit:p.method):s;
 }
 function notes(raw,request,members){
   const s=compact(raw),checks=[];
   if(!fieldwork.test(s)||s.startsWith('先核对采集规则\n'))return checks;
   const span=s.match(/(\d{1,3})(?:天|个(?:观察日|工作日|周[一二三四五六日](?:\/周[一二三四五六日])?))×(?:每天)?(\d{1,2})个?时段[=＝](\d{1,4})个?(?:可能的|可用的?)?(?:窗|时段)/);
   const count=s.match(/(?:合计|总计|预计)(?:约)?(\d{1,4})个?(?:窗|时段)/);
   if(span&&count&&+span[1]*+span[2]===+span[3]&&+count[1]>+span[3]){
     const limit=/每人(?:最多|不超过?|至多|≤)(\d{1,3})个?(?:观察)?(?:窗(?:口)?|时段|班次)/;
     const given=compact(request).match(limit),cap=given||s.match(limit);
     const supply=cap&&members&&members*+cap[1];
     const capacity=supply&&supply<+span[3]?(given?'按题面每人最多 '+cap[1]+' 个时段':'若采用草稿中每人最多 '+cap[1]+' 个时段的假设')+'，'+members+' 人至多覆盖 '+supply+' 个。'+(given?'':'请先确认个人上限。'):'';
     checks.push('可选时段上限为 '+span[1]+' × '+span[2]+' = '+span[3]+' 个。'+capacity+'原估计的 '+count[1]+' 个不可用，先按日期排班，试记与正式样本分开计数。');
   }
   if(/停收[^。\n]{0,16}仍在(?:队列|排队)/.test(s)&&/(?:离场|收工)[^。\n]{0,16}仍在(?:队|排队)/.test(s)&&
      !/停收.{0,10}(?:终止观察|判定为|不再跟踪)/.test(compact(request))){
     checks.push(/开始服务|服务开始|上机|开始办理|开始使用/.test(s)?
       '停收后不再纳入新到者，已入组者跟到离场，每人只记一次。已知到达和开始服务的时刻，就能计算等待时长。离场时服务未完，服务时长留空。放弃者单列，仍在排队者只记等待下限。':
       '停收后不再纳入新到者。已入组者跟到离场，期间已完成或放弃的按实际状态记，离场仍在等待的只记一次。');
   }
   if(/主分析剔除(?:该|整个?)时段记录/.test(s)&&/主分析剔除(?:该|整个?)时段[A-Z]\/[A-Z]/.test(s))
     checks.push('主分析对异常时段有两套剔除范围。请先选定整段或指定类别，分子和分母同步筛选。');
   return checks;
 }
 function draft(raw,request,members){
   const checks=notes(raw,request,members);
   return checks.length?'先核对采集规则\n'+checks.map(v=>'- '+v).join('\n')+'\n\n'+raw:raw;
 }
 return {guide,plan,summary,draft,notes};
})();
