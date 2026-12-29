// Evidence belongs to one field and one dataset. A keyword hit cannot certify a column.
const fieldLedger=DB.fieldEvidence;
const fieldMatch=(pattern,text)=>new RegExp(pattern,'i').test(text);
function evidenceContext(q,plan){
 const limits=plan.constraints||sourcing.restrictions(q);
 const subject=q+' '+plan.question+' '+plan.unit+(limits.region?' 州级':'')+(limits.daily?' 逐日':'');
 const scope=subject+' '+plan.variables.map(v=>v.measure).join(' ');
 const find=t=>places(t.replace(/全国|国内生产总值|world bank|worldcover|dynamic world/gi,' '));
 const loc=find(q).length?find(q):find(subject);
 const countries=loc.filter(c=>c!=='WLD'||loc.length===1);
 const foreign=countries.length&&!countries.includes('CHN')||/海外|跨国|全球|日韩|欧盟|东南亚|东盟|非洲|拉美|大洋洲|欧洲|美洲|中东|南亚|北欧|南美|G20|发达国家|纽约|加州|伦敦|洛杉矶|芝加哥|东京|美国各州/.test(subject)&&!/(?:中国|我国|中美)/.test(subject);
 const region=localPattern.test(wdiRegionText(subject))||fieldMatch(DB.research.regional,subject);
 const time=period(q).some(Boolean)?period(q):period(plan.question+' '+plan.unit);
 const pisa=fieldMatch(fieldLedger.groups.pisa.scope,scope);
 const result={subject,scope,countries,foreign,region,time,pisa,limits};
 result.wdi=!pisa&&!region&&plan.variables.some(v=>metricCode(v,result));
 return result;
}
function fieldAllowed(s,c){
 if(!sourcing.permitted(s.id,c.limits))return false;
 if(c.foreign&&fieldLedger.chinaOnly.includes(s.id))return false;
 if(s.id==='student-study'&&(c.pisa||c.countries.some(k=>k!=='PRT')))return false;
 if(s.id==='rd-pisa'&&(/高校|大学生|本科生|研究生|幼儿园/.test(c.subject)||c.time.some(y=>y&&y!==2022)))return false;
 if(s.id==='ext-world-bank-wdi'&&(c.region||c.pisa))return false;
 return true;
}
function sourceEligible(s,v,ctx,only=false){
 if(!s||expired(s)||only&&!isPublic(s)||typeof S!=='undefined'&&S.exclude?.has(s.id)||!fieldAllowed(s,ctx))return false;
 const text=ctx.subject||'';
 const field=ctx.limits?.daily&&v.frequency!=='hour'?{...v,frequency:'day'}:v;
 return sourcing.allowedSource(s.id,field,text)&&fieldRegistry.allowed(s.id,field,text,ctx.time||[])&&
   !(typeof materialIndex!=='undefined'&&materialIndex.incompatible(s.id,text,field));
}
function limitedTable(kind,text){
 const p=fieldLedger.summaries[kind];
 if(!p||!fieldMatch(p,text))return '';
 return {student:'课程分组均值不能替代所需的学生记录。',museum:'入藏汇总表没有作者明细，请按作品和作者表计算。',planet:'发现数量汇总表没有行星参数，请取逐颗行星的记录。'}[kind];
}
function metricCode(v,c){
 if(c.pisa||c.region||!(c.countries.length||/经济体|国家层面|世界银行|WDI|跨国/i.test(c.scope)))return null;
 if(wdiGap(v.name))return null;
 const compact=t=>wdiText(t).replace(/\s/g,'');
 const text=compact(v.name).replace(new RegExp('(?:'+fieldLedger.limits.annualChange+')$'),'');
 const details=v.measure.toUpperCase();
 const codes=[...measures.keys()].filter(k=>details.includes(k));
 const named=[...measures.values()].filter(m=>[m.label,m.id,m.original,...m.words].some(a=>compact(a)===text));
 if(codes.length>1||named.length>1)return null;
 if(codes.length===1&&named.length&&named[0].id!==codes[0])return null;
 const m=measures.get(codes[0])||named[0];
 if(!m||!named.length&&!text.includes(compact(m.label)))return null;
 if(m.id==='NY.GDP.PCAP.KD'&&/现价|当年价|current|PPP|购买力平价/i.test(v.name+v.measure))return null;
 return m;
}
function coverage(check,world,c,derived){
 const src=world?.series[check.code];
 if(!src||!c.countries.length||!c.time.some(Boolean))return;
 const lo=c.time[0]||world.start,hi=c.time[1]||world.end;
 if(hi<lo)return;
 let n=0;
 const validYears=[];
 for(let year=lo;year<=hi;year++){
  const count=c.countries.filter(code=>{
   const has=y=>Number.isFinite(src.data[code]?.[y-world.start]);
   return has(year)&&(!derived||year>lo&&has(year-1));
  }).length;
  if(count===c.countries.length)validYears.push(year);
  n+=count;
 }
 const total=(hi-lo+(derived?0:1))*c.countries.length;
 check.status=!n?'gap':n<total?'partial':derived?'derived':'observed';
 check.sample=spanText(lo,hi)+' · '+c.countries.map(k=>countryNames[k]||k).join('、')+' '+(total?n+'/'+total:'0')+(derived?' 对相邻年':' 个有效值');
 check.years=validYears;
}
function marketCoverage(p,id,c){
 const snapshot=fieldLedger.samples;
 const series=snapshot.markets?.[p.code==='MP1'?'usmpd_MP1':id];
 if(!series)return;
 const [start,end]=c.time;
 const lo=start||+series.first.slice(0,4),hi=end||+series.last.slice(0,4);
 const entries=Object.entries(series.years).filter(([year])=>+year>=lo&&+year<=hi);
 const n=k=>entries.reduce((sum,[,counts])=>sum+counts[k],0);
 const total=n(0),valid=n(1);
 const clipped=lo<+series.first.slice(0,4)||hi>+series.last.slice(0,4)||id==='sp500'&&lo===+series.first.slice(0,4);
 const status=!valid?'gap':clipped||total>valid?'partial':p.status==='derived'?'derived':'observed';
 p.status=status;
 p.sample=(!valid?'无当期记录':clipped?'时段不全 · ':'')+(valid?valid+'/'+total+' 条原表记录非空':'');
 p.note+='已核原表 '+series.first+' 至 '+series.last+'。'+(id==='sic12'?'统计市值加权日表 12 列均非缺失的日期。':'')+
  '日期覆盖指原表首尾记录，未对齐其他来源。';
 if(p.source==='ext-fred')p.url=p.proof;
}
function planetCoverage(p,c,whole){
 const comp=/pscomppars/i.test(whole)||!/(\bPS\b|默认解|default_flag)/i.test(whole)&&/pscomppars/i.test(c.subject);
 if(comp){p.table='NASA PSCompPars';p.join='pl_name，每颗行星一行'}
 const samples=fieldLedger.samples;
 const rows=comp?samples.pscomppars:samples.ps;
 const time=c.time,words=c.subject;
 if(!time.every(Boolean)||time[0]>time[1])return;
 const cols=p.code.split(' + ').filter(name=>samples.columns.includes(name));
 if(!cols.length)return;
 const methods=[];
 if(/凌星|凌日|\bTransit\b/i.test(words))methods.push(['T','凌星']);
 if(/径向速度|视向速度|Radial Velocity/i.test(words))methods.push(['R','径向速度']);
 if(!methods.length)methods.push(['','全部方法']);
 let incomplete=false,empty=true;
 const groups=methods.map(([id,label])=>{
  const items=rows.filter(([year,m])=>(!id||id===m)&&time[0]<=year&&year<=time[1]);
  const sum=k=>items.reduce((n,row)=>n+row[2+samples.columns.indexOf(k)],0);
  const total=sum('rows');
  const parts=cols.map(k=>{
   const n=sum(k);
   if(n<total||!total)incomplete=true;
   if(n)empty=false;
   const tag=cols.length>1?({pl_rade:'半径',pl_bmasse:'质量',pl_bmassprov:'质量类型'}[k]||k)+' ':'';
   return tag+n+'/'+total+(k==='pl_orbper'&&sum('limits')?'（另有 '+sum('limits')+' 个限值）':'');
  });
  return label+' '+parts.join('、');
 });
 p.status=empty?'gap':incomplete?'partial':'observed';
 const period=spanText(...time);
 p.sample=cols.length===1?groups.join(' · '):proofLabels[p.status]+' · 逐列查看';
 p.note+=(cols.length>1?groups.join(' · ')+'。':'')+period+' 年发现记录，'+(cols[0]==='pl_orbper'?'仅计正的周期点值':'按列统计非空记录')+'。未合并其他筛选条件。快照 '+samples.date+'。';
 if(time[1]>+samples.date.slice(0,4)&&!empty)p.status='partial';
}
function artCoverage(p,c){
 if(!c.time.every(Boolean)||c.time[0]>c.time[1]||/创作年|创作于/.test(c.subject)&&!/入藏/.test(c.subject))return;
 const samples=fieldLedger.samples;
 const rows=samples.works.filter(([y])=>y&&y>=c.time[0]&&y<=c.time[1]);
 const col=samples.worksColumns.slice(1).find(k=>p.code.includes(k)&&k!=='ConstituentID')||
  (p.code.includes('ConstituentID')?'ConstituentID':'rows');
 if(p.code==='Date')return;
 const sum=k=>rows.reduce((n,row)=>n+row[1+samples.worksColumns.indexOf(k)],0);
 const total=sum('rows'),n=sum(col);
 const text={rows:'有入藏日期',ConstituentID:'有作者 ID',Gender:'作者性别全有记录',Classification:'有作品类别',Department:'有部门'};
 p.sample=text[col]+' '+n+'/'+total;
 if(!n)p.status='gap';
 else if(n<total||c.time[1]>+samples.date.slice(0,4))p.status='partial';
 else if(p.status!=='derived')p.status='observed';
 p.note+=spanText(...c.time)+' 年入藏，按作品计。'+(col==='Gender'?'全部作者标签为 female 或 male 的作品有 '+sum('binary')+' 件，其他非空标签单列。':'')+
 '不含入藏日期未知的作品。快照 '+samples.date+'。';
}
function selectedField(g,id,v){
 const title=g.fields.find(f=>fieldMatch(f.match,v.name));
 const explicit=f=>f.code.split(/ [·+] |–/).some(code=>/^[\w]+$/.test(code)&&
  new RegExp('(?:^|[^a-z0-9_])'+code+'(?![a-z0-9_])','i').test(v.measure));
 const field=title||g.fields.find(f=>fieldMatch(f.match,v.measure)&&explicit(f));
 if(!field)return null;
 if(!['pisa','planet'].includes(id))return {field,title};
 const columns=[field,...g.fields.filter(f=>f!==field&&explicit(f)&&
  (id==='planet'?/^(?:pl_|sy_|st_|disc_)/.test(f.code)&&!/^(?:pl_name|disc_year)$/.test(f.code):
   /^(?:CNTSCHID|CNTSTUID)$/.test(f.code)&&/标识|匹配|编号|ID/i.test(v.name)))];
 return {title,field:{...field,code:columns.map(f=>f.code).join(' + '),note:columns.map(f=>f.note).join('')}};
}
function sourceProof(v,c,world,topics){
 for(const rule of DB.routing.derived){
  if(fieldMatch(rule.title,v.name)&&(!rule.scope||fieldMatch(rule.scope,c.subject)))
   return {status:'derived',code:rule.code,note:rule.note};
 }
 if(v.mode==='manual')return null;
 const whole=v.name+' '+v.measure;
 if(c.pisa&&fieldMatch(fieldLedger.limits.pisa,v.name))
  return {status:'gap',note:'学生表中未核到这个口径，不能用家庭背景指数替代。'};
 const hits=[];
 for(const [id,g] of Object.entries(fieldLedger.groups)){
  if(!fieldMatch(g.scope,c.scope+' '+whole))continue;
  const specific=fieldMatch(g.scope,whole);
  const scope=g.domain==='market'?(id==='target'?whole:whole+' '+c.subject):(specific?whole:c.scope);
  if(g.avoid&&fieldMatch(g.avoid,scope))continue;
  if(g.domain==='geo'&&!specific&&/MYD11|MOD11A[12]|ST_B10|Sentinel.2|MOD13Q1|SR_B[45]/i.test(whole))continue;
  if(g.domain==='geo'&&/气温|室温|体感温度|水温/.test(v.name))continue;
  const pick=selectedField(g,id,v);
  if(pick)hits.push({id,g,field:pick.field,score:(pick.title?4:0)+(specific?2:0)+(fieldMatch(g.scope,c.subject)?1:0)});
 }
 const hit=hits.sort((a,b)=>b.score-a.score)[0];
 if(hit){
  const {g,field,id}=hit;
  const proof={source:g.source,table:g.table,code:field.code,join:g.join,note:field.note,
   status:field.derive?'derived':'schema',proof:fieldLedger.proof[id]||sourceMap.get(g.source).url};
  const gap=note=>({...proof,status:'gap',note});
  const years=c.time.filter(Boolean);
  if(id==='pisa'){
   if(/大学生|本科生|研究生|幼儿园|小学生/.test(c.subject))return gap('PISA 2022 面向 15 岁在校生，样本不符。');
   if(years.some(y=>y!==2022))return gap('此代码本只对应 2022 年，其他轮次要逐期核对。');
   const codes=c.countries.map(k=>fieldLedger.pisaAliases[k]||k);
   const missing=codes.filter(k=>!fieldLedger.pisaCounts[k]);
   if(missing.length)return gap('这期学生表未查到 '+missing.join('、')+'，需核对参与经济体。');
   if(field.code==='CNT'&&codes.length){
    proof.sample=codes.map(k=>k+' '+fieldLedger.pisaCounts[k]+' 人').join(' · ');
    proof.note+='学生表记录数，未剔除其他列缺失。';
   }
  }
  if(g.start&&years.some(y=>y<g.start||g.end&&y>g.end))return gap('已核时间范围为 '+g.start+(g.end?'–'+g.end+' 年':' 年起')+'，未覆盖全部研究期。');
  if(id==='worldcover'&&years.some(y=>![2020,2021].includes(y))){
   proof.status='proxy';proof.note='仅有 2020、2021 两期。可作基期代理，不能当作研究期实测。';
  }
  if(id==='ghsl'&&years.some(y=>y<1975||y>2030||y%5!==0))proof.status='proxy';
  if(id==='esri'&&(fieldMatch(fieldLedger.limits.geoSummer,c.subject+' '+v.measure)||/不透水/.test(v.name))){
   proof.status='proxy';proof.note='只能作为全年建成区代理，无法反映季内变化。'+proof.note;
  }
  if(g.domain==='market')marketCoverage(proof,id,c);
  if(id==='planet')planetCoverage(proof,c,whole);
  if(id==='art'){
   if(field.code.startsWith('Artists.csv'))proof.table='MoMA 作者表';
   if(field.code.includes('Gender'))proof.table='MoMA Artworks.csv + Artists.csv';
   artCoverage(proof,c);
  }
  return proof;
 }
 const m=metricCode(v,c);
 if(m){
  const diff=fieldMatch(fieldLedger.limits.annualChange,v.name);
  const proof={source:'ext-world-bank-wdi',code:m.id,table:'WDI',note:m.label+'（'+m.unit+'）'+(diff?'。取本年值减上年值，首年和断档不作差。':''),
   join:'经济体 + 年份',status:diff?'derived':'schema',proof:'https://data.worldbank.org/indicator/'+m.id};
  coverage(proof,world,c,diff);
  return proof;
 }
 if(c.wdi&&fieldMatch(fieldLedger.limits.calendar,v.name))return {
  source:'ext-world-bank-wdi',code:'date',table:'WDI',join:'经济体 + 年份',
  proof:'https://datahelpdesk.worldbank.org/knowledgebase/articles/898599-indicator-api-queries',
  note:'取年度记录中的年份，分段按研究设计生成。',status:/段|分组/.test(v.name)?'derived':'schema'};
 return sourcing.schema(v,topics||sourcing.topics(v,c.subject),c.subject,c.time);
}
const proofLabels={columns:'原表字段',schema:'已核字段',derived:'需计算',observed:'有数据',partial:'部分缺失',gap:'范围不符',proxy:'仅作代理',
 documented:'已定位资料',extract:'需从原文提取',choose:'需确定口径',incomplete:'仍缺依据',unresolved:'待补',unchecked:'待核实',filtered:'筛选已排除'};
function probeText(p){
 if(!p)return '';
 return '抽查 '+p.label+'，'+Object.entries(p.counts).map(([k,v])=>k+' 非空 '+v+'/'+p.rows).join('、')+'（'+p.date+'）。仅限该样本。';
}
const proofText=p=>p?[p.table,p.code,p.sample,p.warning,p.note,probeText(p.probe),p.join?'匹配用 '+p.join:''].filter(Boolean).join(' · '):'';
function studyChecks(plan,q,world){
 const context=evidenceContext(q,plan),support=fieldRegistry.cohort(plan.variables);
 const checks=plan.variables.map(v=>{
  const topics=sourcing.topics(v,context.subject);
  if(sourcing.primary(v,topics)){if(v.mode!=='manual')v.mode='collect';return null}
  if(v.mode==='collect')v.mode='lookup';
  if(context.limits?.outside?.length&&context.limits.include?.length===0)return null;
  const prior=sourceProof(v,context,world,topics);
  const allowed=id=>sourceEligible(sourceMap.get(id),v,context);
  const result=fieldRegistry.combine(v,context.subject,context.time,prior,allowed,support);
  if(result?.source&&!allowed(result.source)){
   if(result.status==='gap')return {status:'gap',note:result.note};
   return null;
  }
  return result;
 });
 const annual=checks.filter((p,i)=>p?.years&&!fieldMatch(fieldLedger.limits.annualChange,plan.variables[i].name));
 if(annual.length>1){
  const common=annual[0].years.filter(y=>annual.every(p=>p.years.includes(y)));
  for(const p of annual)p.join+='，各列共同有效 '+common.length+' 年';
 }
 return {context,checks};
}
function sourceRecords(proof){
 return proof?.bySource||(proof?.source?[proof]:[]);
}
function proofFor(row,s){
 return (row.proofs||sourceRecords(row.evidence)).find(p=>p.source===s.id)||null;
}
function selectProof(proof,selected){
 if(!selected||!proof)return proof;
 return sourceRecords(proof).find(p=>p.source===selected.id)||null;
}
function checkNote(row){
 const p=row.evidence;
 if(row.own)return '';
 if(!p||row.selected&&p.source!==row.selected.id)return row.selected?'字段与样本范围待核实':'';
 return [proofLabels[p.status],proofText(p)].filter(Boolean).join(' · ');
}


function planningHints(q){
 return Object.entries(fieldLedger.groups).filter(([,g])=>fieldMatch(g.scope,q)&&fieldRegistry.allowed(g.source,{name:'',measure:''},q,period(q)))
  .slice(0,3).map(([id,g])=>[g.table,g.join,...g.fields.filter(f=>id==='pisa'||fieldMatch(f.match,q)).map(f=>f.code+(f.derive?'（'+f.note+'）':''))]);
}
// Constraints are built from the user's inputs. Avoid promoting a coarser table or a new
// observation as a replacement for a required historical measurement.
function constrainedText(text,limits={}){
 const lower=/(?:改(?:为|用|成|做)|换成|降(?:至|到|为)|退到|退而求其次|转(?:为|用)|采用|使用|可以做|可做|备选|建议|方案|比较|对照).{0,12}(?:月度|月均|逐月|月报|按月|月表|月频|年度|季度|年均|按季|按年)|(?:月度|月均|月频|按月|年度|季度).{0,18}(?:对照|替代|可行|比较|备选|方案|分析|研究)|(?:可行题目|可换|建议|备选题).{0,36}(?:月度|逐月|按月|年度|季度)/;
 const guarded=/(?:不能|不可(?!得)|不应|不得|避免|无法|不宜)[^，,。；]{0,6}(?:改用|降到|采用|使用|换|转|按月|降频|月均数|月度|月表|月报)|不符合|不满足|需(?:先|要)?(?:老师|教师)同意|经(?:老师|教师)同意/;
 if(!limits.daily&&!limits.nav&&!limits.historicStation&&!limits.existingOnly)return text;
 return text.split(/(?<=[。！？；\n])/).map(line=>{
  if(limits.existingOnly&&/(?:改用|补做|安排|新发|另加|另行|追加|再做|新增|开展|去做|加做|建议|可以做).{0,12}(?:问卷|访谈|实地|观察|调查|新样本|现场采集)/.test(line)&&
    !/(?:不|禁止|无需|避免|超出|无法|若允许|经允许|已有|历史|公开|二手|既有).{0,18}(?:问卷|访谈|实地|观察|调查|新样本|现场采集)/.test(line))
    return '在已有资料内缩小结论范围，单列无法判断的部分，不增加采集任务。';
  if(limits.daily&&lower.test(line)&&!guarded.test(line))
   return '仍需逐日原表。先核查少数日期的原始记录，无法取得时缩小样本范围。改用更粗的频率须先征得老师同意。';
  if(limits.historicStation&&/现场|实地|补测|重新观测|自行采集|重新采集/.test(line)&&!/(?:不能|不可|不应|禁止|不得|避免).{0,6}(?:现场|补测|自行采集|重新采集)/.test(line))
   return '先核对同一测站、原日期和时区的历史档案。缺测时标出时段及有效观测数，保留缺口。';
  if(limits.nav&&/IOPV/i.test(line)&&/(?:缺失|缺测|没有|不可得|无法取得).{0,18}(?:单位净值|IOPV)|(?:混用|补齐|替换为|交替使用).{0,8}(?:IOPV|单位净值)/i.test(line)&&!/不混用|不得混用|不能混用/.test(line))
   return '全样本使用同日收盘价和每日单位净值，缺测保留缺口，盘中参考净值另列。';
  if(limits.nav&&/IOPV/i.test(line)&&/收盘价|折溢价|分母|除以|[÷/]/.test(line)&&!/另列|稳健性|不混用|不用|不使用|不采用|对照|不能|不应|区别|不同/.test(line))
   return line.replace(/IOPV/gi,'每日单位净值');
  return line;
 }).filter((line,i,rows)=>i===0||line!==rows[i-1]).join('');
}
// A database name is not evidence of a table number. Treat a locator as
// actionable only if supplied by the student or present in a matched record.
function verifyLocators(plan,request,checks,report){
 const locator=/(?:\b(?:Table|Sheet|Worksheet)\s*(?:No[. ]*|#)?\s*|(?:工作表|附表|(?<![图列样制填示空])表)(?:号)?\s*[:：]?\s*)[A-Z]?\d{1,4}(?:[.\-–—]\d{1,4}){0,4}[A-Za-z]?(?![\w%％年])/gi;
 const code=str=>str.toLowerCase().replace(/^(?:worksheet|sheet|table|工作表|附表|表)(?:号)?\s*(?:no[. ]*|#|[:：])?/,'').replace(/[–—]/g,'-').trim();
 const codes=s=>[...String(s||'').matchAll(locator)].map(m=>code(m[0]));
 const hard=new Set(codes(request));
 for(const proof of checks||[]){
   for(const r of sourceRecords(proof)){
     if(!r?.source||!['schema','sample','observed','dictionary'].includes(r.status))continue;
     for(const n of codes(r.table))hard.add(n);
   }
 }
 if(report&&!report.empty){
   for(const n of codes([report.name,report.owner].join(' ')))hard.add(n);
   const hit=materialIndex.cityById.get(report.cityKey);
   if(hit?.code)hard.add(code(hit.code));
 }
 const external=/(?:数据库|原表|数据源|手册|工作簿|Excel|年鉴|附表|下载|原文|原版|原件|官网|公报|核查|核实|查找|查阅|对照|报表|提取|检索|profile|archive|data|report|series|统计表|列名)/i;
 const local=/(?:本文|自己|自制|报告中的|PPT|幻灯片|作业中的|题目附|设计|绘制|写成|编制|制作|作图|见下表|记为|编号为|交付|输出|呈现|附在报告|本组的)/i;
 const guard=s=>String(s||'').split(/(?<=[。；\n])/).map(part=>{
   if(local.test(part)||!external.test(part)&&!/\b[A-Z]{2,}\b/.test(part))return part;
   return part.replace(locator,ref=>hard.has(code(ref))?ref:/sheet/i.test(ref)||/工作表/.test(ref)?'相应工作表（按列名定位）':'对应原表（按指标名定位）');
 }).join('');
 plan.steps=plan.steps.map(guard);
 for(const k of ['method','fallback','limitation'])if(plan[k])plan[k]=guard(plan[k]);
 for(const v of plan.variables)if(v.measure)v.measure=guard(v.measure);
}
function reconcileDescriptions(revised,initial,checks){
 const limits={...sourcing.restrictions(revised.question+' '+revised.unit),...revised.constraints};
 const narrativeText=[revised.question,revised.unit,revised.method,...revised.steps].join('。');
 const shift=/下(?:一|个|一个)交易日|次一交易日|次日|t\s*[+＋]\s*1/i.test(narrativeText)&&/交易日/.test(narrativeText);
 const alignDay=s=>shift?s.replace(/(?:用于|按|将|把)?\s*(?:t(?:日)?\s*(?:与|和|、|及|到|至|→)\s*t\s*[+＋]\s*1(?:日)?|当日与次日|当日与下一交易日)\s*(?:按|在|做|进行)?同(?:一)?(?:交易|日历|自然)?日(?:合并|配对|匹配|对齐)/ig,
  '按交易所日历把 t 与下一交易日配对，任一端缺测则剔除该对，不跨缺口顺延'):s;
 const consistent=text=>alignDay(constrainedText(text,limits));
 revised.variables=revised.variables.map(v=>({...v,measure:consistent(v.measure)}));
 revised.steps=revised.steps.map(consistent);
 for(const k of ['method','limitation','fallback'])revised[k]=consistent(revised[k]);
 // A review of an aggregate extract can contradict the actual microdata dictionary.
 const pisa=checks.filter(p=>p?.source==='rd-pisa'&&p.status==='schema');
 const contains=(pattern)=>pisa.some(p=>pattern.test(p.code));
 const correct=s=>s.replace(/ESCSESCS/ig,'ESCS');
 for(const k of ['question','unit','method','limitation','fallback'])revised[k]=correct(revised[k]);
 revised.steps=revised.steps.map(correct);
 const heat=checks.find(p=>p?.table==='MOD11A2'&&p.status!=='gap');
 const annual=checks.find(p=>p?.source==='geo-esri'&&p.status==='proxy');
 const daily=checks.some(p=>p?.table==='MOD11A1');
 const alignText=text=>{
  if(heat&&!daily)text=text.replace(/MOD11A1/gi,'MOD11A2');
  if(annual)text=text.replace(/建成区(?:比例|占比)?(?:无匹配来源|仍有缺口|没有匹配来源|暂缺|无匹配数据库)[^。；]*/g,'建成区可用 Esri 年度分类第 7 类作代理，另核对季内差异');
  return text.replace(/(?:现有)?试取(?:尚不能形成可直接计算的表|未取得可直接计算的数据)[，；]/g,'');
 };
 revised.steps=revised.steps.map(alignText);
 for(const k of ['method','limitation','fallback'])revised[k]=alignText(revised[k]);
 if(checks.some(p=>p?.table==='NASA PS'&&p.code.includes('pl_rade')&&p.code.includes('pl_bmasse'))){
  revised.steps=revised.steps.map(s=>/取|下载|导出/.test(s)&&/半径/.test(s)&&!/质量/.test(s)?s.replace(/半径/,'半径、质量及其来源'):s);
 }
 if(!pisa.length)return;
 const narrative=[revised.method,...revised.steps,revised.limitation,revised.fallback].join('。');
 const contradiction=/缺少?|没有|未(?:含|提供|公开|找到)|(?:无法|未能|难以)(?:获取|取得|获得|提供)|若能取得|如补得/.test(narrative)&&
  /性别|学校(?:编号|标识|代码)|抽样权重|重复权重|ST004D01T|CNTSCHID|W_FST/i.test(narrative);
 if(!contradiction)return;
 // Fall back to the original design only when the disputed field exists in the same table.
 const unavailable=s=>/(?:资料|材料|数据|报告|表|公开|学生级).{0,18}(?:缺少?|没有|未提供|不含|未公开|无法获取|无法取得).{0,22}(?:性别|权重|学校标识)|(?:性别|权重|学校标识).{0,8}(?:不公开|不可得|未公开|无法取得)|若能取得|如补得|另行抽样|按校抽样|抽样权重.{0,10}缺口/.test(s);
 const matching=s=>unavailable(s)&&((/性别/.test(s)&&contains(/ST004/))||(/权重|按校抽样/.test(s)&&contains(/W_FST/))||(/学校/.test(s)&&contains(/CNTSCH/)));
 if(!matching(narrative))return;
 const valid=initial.steps.filter(s=>!unavailable(s)).map(correct);
 const codes=[...new Set(pisa.map(p=>p.code))];
 const pair=contains(/ESCS/)&&contains(/PV1MATH/);
 const sampling=contains(/W_FST/);
 revised.steps=['下载 PISA 2022 学生表，取 '+codes.join('、')+'。','按 CNT 筛选经济体，检查学生编号、缺失编码和样本量。',
  ...(pair&&sampling?['每个数学似真值分别用最终权重估计，按 80 个重复权重计算抽样方差，再合并结果。']:valid.slice(-2))];
 revised.method=unavailable(initial.method)?'在同一学生表上按指定分组和控制变量估计，分别报告估计值与不确定性。':correct(initial.method);
 revised.limitation='代码本确认字段存在。有效样本量取决于各列共同非缺失的记录，横截面关联不能证明因果。';
 revised.fallback='若有效样本不足，按经济体披露缺失情况，缩小比较范围。';
}


function verifiedMeasure(v,p){
 if(!p||p.status==='gap')return v.measure;
 if(/^MOD11A[12]$/.test(p.table)&&!/0[.]02/.test(v.measure)){
  const celsius=/℃|°C|摄氏/i.test(v.measure);
  const when=p.table==='MOD11A2'?'8 天合成':'逐日';
  const conversion='原始值 × 0.02'+(celsius?' − 273.15 得 °C':' 得 K');
  const description=v.measure.replace(/(?:[（(](?:°C|℃)\s*=.+?[)）])|(?:[（(]K[）)])/g,'');
  return description.replace(/[。.]$/,'')+'。'+when+'像元按质量标记筛选，'+conversion+'。';
 }
 return v.measure;
}
