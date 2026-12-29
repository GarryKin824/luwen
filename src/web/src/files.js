function downloadFile(name,content,mime){
 const b=new Blob([content],{type:mime}),href=URL.createObjectURL(b),a=document.createElement('a');
 a.href=href;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),4000);
}
function csvCell(v){
 if(v===undefined||v===null)return '';
 if(typeof v==='number')return Number.isFinite(v)?String(v):'';
 let value=String(v).replaceAll('\0','');
 if(/^[\s\u200b\ufeff]*[=+\-@＝＋－＠]|^[\r\t\n]/.test(value))value="'"+value;
 return '"'+value.replace(/"/g,'""')+'"';
}
const columnTitle=raw=>String(raw??'').replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g,' ').trim();
const keyTitle=raw=>columnTitle(raw).normalize('NFKC').toLowerCase().replace(/\s/g,'');
// Preserve the order and number of cells in a supplied table. Repeated
// labels get an explicit index only on an editable copy of the template.
function templateHeadings(keys){
 const used=new Set();
 return keys.map((raw,i)=>{
   const base=columnTitle(raw)||'第 '+(i+1)+' 列';
   let title=base,n=1;
   while(used.has(keyTitle(title)))title=base+'（'+(++n)+'）';
   used.add(keyTitle(title));return title;
 });
}
function csvDownload(title,keys,rows){
 downloadFile(title+'.csv','\ufeff'+[keys,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8');
}
function splitRows(text,firstOnly=false){
 const raw=String(text).replace(/^\uFEFF/,'').replace(/[\r\n]+$/,'');
 if(!raw.trim()||raw.includes('\0'))throw new Error('请选择非空的 CSV 或 TSV 文本表格。');
 const head=raw.split(/\r?\n/,1)[0],sep=head.includes('\t')?'\t':head.includes(',')?',':head.includes('，')?'，':head.includes(';')?';':'\t';
 let rows=[],row=[],value='',quoted=false,closed=false;
 const cell=()=>{row.push(value.trim());value='';closed=false;if(row.length>300)throw new Error('请保留需要分析的 300 列以内。')};
 // A delimited record can be entirely missing; only skip physical blank lines.
 const add=()=>{const present=row.length||closed||value.trim();cell();if(present)rows.push(row);row=[];if(rows.length>100001||rows.length*rows[0]?.length>1800000)throw new Error('表格太大。请选择十万行、180 万单元格以内的样本。')};
 for(let i=0;i<raw.length;i++){
  const ch=raw[i];
  if(quoted){
   if(ch==='"'){if(raw[i+1]==='"'){i++;value+='"'}else{quoted=false;closed=true}}
   else value+=ch;
  }else if(ch===sep)cell();
  else if(ch==='\r'||ch==='\n'){
   add();if(firstOnly&&rows.length)break;
   if(ch==='\r'&&raw[i+1]==='\n')i++;
  }else if(ch==='"'&&!value){quoted=true}
  else if(closed&&ch.trim())throw new Error('引号结束后有多余字符，请检查表格格式。');
  else value+=ch;
 }
 if(quoted)throw new Error('引号没有闭合，请检查表格格式。');
 if(row.length||value||closed)add();
 if(!rows.length)throw new Error('没有可读的内容。');
 const cols=rows.shift();
 if(cols.some(x=>!x)||new Set(cols).size!==cols.length)throw new Error('列名不能为空或重复。');
 if(rows.some(r=>r.length!==cols.length))throw new Error('部分行的列数与表头不一致，请检查分隔符。');
 return {cols,rows};
}
const missingValue=v=>!v||/^(?:na|n\/a|null|nan|<na>|--|—|\.)$/i.test(v.trim());
function numeric(v){
 if(missingValue(v))return null;
 let n=v.trim();
 if(/^[+-]?\d{1,3}(,\d{3})+(?:\.\d+)?$/.test(n))n=n.replace(/,/g,'');
 if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(n))return null;
 const x=Number(n.replace(/%$/,''));return Number.isFinite(x)&&Math.abs(x)<1e90?x:null;
}
// Keep the date written in the file. Browser timezone conversion would shift some UTC records.
function fileDay(v){
 const m=String(v).match(/^((?:18|19|20|21)\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T ](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/i);
 if(!m)return null;
 const day=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
 return yearOf(day)!==null?day:null;
}
function yearOf(v){
 const m=String(v).match(/^((?:18|19|20|21)\d{2})(?:(?:[-/.年])(\d{1,2})(?:[-/.月](\d{1,2})日?|月)?|年|[- ]?Q[1-4])?$/i);
 if(!m)return null;
 const [,y,mo=1,d=1]=m,t=new Date(Date.UTC(+y,+mo-1,+d));
 return t.getUTCFullYear()===+y&&t.getUTCMonth()+1===+mo&&t.getUTCDate()===+d?+y:null;
}
function profileTable(f){
 const {cols,rows}=f;
 f.numeric=[];f.time=[];f.daily=[];f.category=[];f.names=[];f.levels={};f.binary=[];f.filters=[];
 for(let i=0;i<cols.length;i++){
  const vals=rows.map(r=>r[i]).filter(v=>!missingValue(v));if(!vals.length)continue;
  const name=norm(cols[i]);
  if(/姓名|学号|手机号|证件|身份证|住址|账号|邮箱|电话|地址|联系方式|编号|匿名|学籍号|序号|代码|编码|站号|站点号|电子邮件|phone|email|e-mail|(?:student|user|station|site|buoy|record)[_ ]?(?:id|no|number)|^station$|(?:^|_|\b)(?:id|name|key|code)(?:$|_|\b)/i.test(name)){f.names.push(i);continue}
  if(vals.filter(v=>fileDay(v)!==null).length>=.9*vals.length){f.time.push(i);f.daily.push(i);continue}
  if(vals.filter(v=>valid(yearOf(v))).length>=.9*vals.length&&(/年|时间|日期|date|year|time/.test(name)||vals.some(v=>v.length>4))){f.time.push(i);continue}
  const number=vals.filter(v=>valid(numeric(v))).length>=.75*vals.length;
  if(number){
   f.numeric.push(i);
   if(vals.every(v=>!v.includes('%')&&[0,1].includes(numeric(v))))f.binary.push(i);
  }
  if(!vals.some(v=>/@|1\d{10}|https?:\/\/|\d{15,}/.test(v))){
   const levels=[...new Set(vals)];
   if(levels.length<=40||number){
    f.filters.push(i);
    if(levels.length>40)continue;
    f.levels[i]=levels;
    if(!number||/分组|组别|类别|类型|分类|group|category/.test(name))f.category.push(i);
   }
  }
 }
 return f;
}
async function fileTable(file){
 if(!/\.(csv|tsv)$/i.test(file.name))throw new Error('支持 CSV 和 TSV 格式。可从电子表格导出 CSV 后再选择。');
 if(file.size>8*1024*1024)throw new Error('请将样本控制在 8 MB 以内。');
 const b=await file.arrayBuffer();let text;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{text=new TextDecoder('gb18030',{fatal:true}).decode(b)}
  return splitRows(text);
}
let fileJob=0;
async function readFile(file){
 if(!file)return;
 if(typeof course!=='undefined'&&typeof courseImage!=='undefined'&&(courseImage.isImage(file)||/\.(xlsx|ods|pdf|docx|pptx|txt|md)$/i.test(file.name))){
   course.fromResearch($('q')?.value,file);return;
 }
 const job=++fileJob,version=S.version;
 try{
  const data=await fileTable(file);
  if(job!==fileJob||version!==S.version||S.view!=='home')return;
  useTable(data);
 }catch(e){if(version===S.version)notice(e.message||'未能读取表格。')}
}
function useTable(f){
 if(!f.rows.length){
  S.input=f.cols.join('，');$('q').value=S.input;$('q').focus();fitInput();notice('已读取表头，可以直接开始。');return;
 }
 S.file=profileTable(f);notice('');attachment();$('suggest').hidden=true;
 $('q').placeholder='想用这份表格研究什么？也可以直接开始';$('q').focus();
}
// Parse only operations that can be checked against the actual headers and values.
// The same settings drive the controls, the displayed report and both exports.
function fileSettings(f,a,o){
 const q=norm(a.query).replace(/[\s“”‘’「」"'《》]/g,''),base=a.tableBase||{};
 const names=f.cols.map(s=>norm(s).replace(/\s/g,''));
 const label=i=>names[i].replace(/(?:[_（(].*)$/,'')||names[i];
 const at=i=>q.indexOf(names[i])>=0?q.indexOf(names[i]):q.indexOf(label(i));
 const mentioned=ids=>ids.filter(i=>at(i)>=0).sort((i,j)=>at(i)-at(j)||label(j).length-label(i).length);
 const by=ids=>ids.filter(i=>['按','依据','以','根据'].some(p=>q.includes(p+label(i)))).sort((i,j)=>label(j).length-label(i).length)[0];
 const group=by(f.category),time=by(f.time);
 // Parse literal headings, not regular expressions constructed from a file.
 const conditions=new Map();
 const filterText=q.replace(/(?:排除|剔除|忽略|去掉)[^,。;=]{1,36}=[+-]?\d+(?:\.\d+)?/g,' ');
 const named=mentioned(f.numeric).filter(i=>i!==group);
 const measures=named.filter(i=>{
  const key=q.includes(names[i])?names[i]:label(i);
  const context=named.filter(j=>names[j].length>key.length&&names[j].includes(key))
   .reduce((s,j)=>s.replaceAll(names[j],' '),filterText);
  if(!context.includes(key))return q.includes(key)&&!filterText.includes(key);
  const values=context.split(key).slice(1).map(s=>s.match(/^(?:=|为|是|等于)([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?![\d.%e])/)?.[1]).filter(Boolean);
  if(!values.length)return true;
  conditions.set(i,values);return false;
 });
 const yearly=/按年|各年|逐年|每年|历年|年度比较/.test(q);
 const daily=/按天|按日(?!期类型)|逐日|每天|每日|日均/.test(q)||q.includes('按时间')&&f.daily.length;
 const dayGroup=f.category.find(i=>/日期|天数|日别|day|date/.test(names[i]));
 const corr=/关系|相关|越.*越/.test(q),requests=/分组|各组|不同|比较/.test(q);
 const operation=q.replace(/(?:不要|不用|不必|不)(?:求|取|算|计算)?(?:平均值?|均值|合计|求和|相加|最大值?|最小值?|峰值)/g,'');
 const total=/求和|合计|相加|加总|总和|汇总金额/.test(operation),avg=/平均|均值|日均/.test(operation);
 // A named, already calculated rate is a measurement. A requested share is
 // a new calculation and needs an explicit population and binary event.
 const intent=names.filter(n=>n.length>=2&&/占比|比例|比率|百分比|率$/.test(n)).reduce((s,n)=>s.replaceAll(n,''),operation);
 const extrema=names.filter(n=>n.length>=3&&/最[大小高低]|峰值|谷值/.test(n)).reduce((s,n)=>s.replaceAll(n,''),intent);
 const high=/最[大高]|峰值|极大值/.test(extrema)||/\b(?:max(?:imum)?|peak)\b/i.test(a.query);
 const low=/最[小低]|谷值|极小值/.test(extrema)||/\bmin(?:imum)?\b/i.test(a.query);
 const ratio=/比例|分母|百分比|占比|比率|百分之几|占[^,。?]{0,16}(?:多少|几成)|率(?:$|多少|是|为|[?,。])/.test(intent)||/\b(?:ratio|proportion|percentage)\b/i.test(a.query);
 const conditional=conditions.size>0||/(?:当|在|若|仅限)[^,。]{1,18}(?:时|情况下|条件下)|(?<![小何到同准及暂])时(?:的|求|计算|统计|比较)|条件(?:均值|平均)|分母/.test(operation);
 let issue='',calc=base.calc,cx=base.cx;
 if(corr){calc='corr';cx=measures[0]}
 else if(group!==undefined){calc='group';cx=group}
 else if(yearly||q.includes('按时间')&&!daily&&f.time.length){calc='trend';cx=time}
 else if(time!==undefined||daily){
  if(f.daily.length){calc='day';cx=time??f.daily[0]}
  else if(dayGroup!==undefined){calc='group';cx=dayGroup}
  else if(time!==undefined&&!daily){calc='trend';cx=time}
  else issue='找不到可按天分组的日期列。';
 }else if(/概览|全表|全部合计/.test(q)){calc='describe';cx=undefined}
 else if(requests&&mentioned(f.category).length===1&&(!calc||/比较不同|改按|改为按/.test(q))){calc='group';cx=mentioned(f.category)[0]}
 else if(!calc){
  calc=f.category.length&&(requests||f.numeric.length<2)?'group':f.daily.length?'day':f.time.length?'trend':'describe';
 }
 if(/按(?!年|天|日|时间|组|列|行)[^,。]{1,18}?(?:列|分组|计算|比较|求和|统计)/.test(q)&&group===undefined&&time===undefined&&by(f.names)===undefined)issue='没有匹配到指定的分组列。';
 if(by(f.names)!==undefined&&!/重复|去重/.test(q))issue='编号列不能作为统计指标，请选择分组列。';
 if(/加权|中位数|分位数|标准差|方差|环比|同比|增长率|回归|预测|按月|按季|逐月|每月|每季度|极差|值域|众数/.test(q)||
    [total,avg,high,low,ratio,corr].filter(Boolean).length>1)issue='请一次选择一种统计方式。';
 if(corr&&(f.numeric.length<2||mentioned(f.names).length||measures.length!==2&&f.numeric.length>2))issue='请选定两列数值，编号和站号不参与相关分析。';
 if(yearly&&!f.time.length)issue='没有可按年统计的时间列。';
 if(!corr&&measures.length>1)issue='请先选取一列数值。';
 const cy=(corr?measures[1]:measures[0])??base.cy;
 if(!corr&&cy===undefined&&f.numeric.length>1&&q)issue='请确认要统计的数值列。';
 const p={calc,cx,cy,agg:ratio?'share':high?'max':low?'min':total?'sum':avg?'mean':base.agg||'mean',
  filter:base.filter??'',exclude:base.exclude??'no',level:base.level??'',dedup:base.dedup??'',
  lower:base.lower??'',code:base.code??'',unit:q.match(/单位(?:是|为|:)?([a-z%°℃米秒元吨公里千克]{1,6})/)?.[1]||base.unit||''};
 if(/去重|重复|只保留一条/.test(q)){
  const id=mentioned(f.names)[0]??(f.names.length===1?f.names[0]:undefined);
  if(/整行|完全重复|重复行/.test(q))p.dedup='row';
  else if(id!==undefined)p.dedup=String(id);
  else issue='请选择用于去重的编号列。';
 }
 if(/不去重|保留重复/.test(q))p.dedup='';
 const code=q.match(/([+-]?\d+(?:\.\d+)?)(?:是|为|算作|表示|视为|当作|作|这种|这个|代表)?(?:缺测|缺失|无效)/)?.[1]
   ??q.match(/(?:缺测|缺失|无效)(?:值|码|编码)?(?:是|为|:|=)?([+-]?\d+(?:\.\d+)?)/)?.[1]
   ??q.match(/(?:排除|去掉|剔除|忽略|不计入|!=|≠)(?:[^,。=]{1,15}=)?([+-]?\d+(?:\.\d+)?)(?![\d.年月日])/)?.[1];
 if(code!==undefined)p.code=code;
 const lower=q.match(/(?:不小于|不少于|至少|>=|≥|(?:排除|去掉|剔除|忽略)[^,。]{0,24}?(?:小于|低于|<))([+-]?\d+(?:\.\d+)?)/)?.[1];
 if(lower!==undefined)p.lower=lower;
 else if(/非负|(?:排除|去掉|剔除|忽略|不要)[^,。]{0,16}负(?:数|值)|负(?:数|值)不/.test(q))p.lower='0';
 if(/取消筛选|所有记录|不限类别/.test(q)){p.filter='';p.level=''}
 const matches=[];
 for(const i of f.filters)for(const level of f.levels[i]||conditions.get(i)||[]){
  const value=norm(level).replace(/\s/g,'');
  if(!value)continue;
  if(f.numeric.includes(i)){
   if(conditions.get(i)?.includes(value))matches.push({filter:i,level,exclude:'no'});
   continue;
  }
  const includes=prefix=>[value,names[i]+value,names[i]+'为'+value,names[i]+'='+value,names[i]+'是'+value].some(s=>q.includes(prefix+s));
  if(['排除','去掉','忽略','剔除','不含','不看','不要'].some(includes)||q.includes(value+'不计入')||q.includes(names[i]+'!='+value))matches.push({filter:i,level,exclude:'yes'});
  else if(['只看','只要','仅看','只保留','仅保留','限于','筛选','只统计','仅统计','只算'].some(includes)||['=','为','是'].some(op=>q.includes(names[i]+op+value)))matches.push({filter:i,level,exclude:'no'});
 }
 const chosen=matches.find(m=>m.exclude==='no')||matches[0];
 if(chosen){
  if(matches.some(m=>m.filter!==chosen.filter||m.exclude===chosen.exclude&&m.level!==chosen.level))issue='请先选择一个筛选条件。';
  Object.assign(p,chosen);
 }
 if(!chosen&&(/只看|仅看|只统计|仅统计|只算|限于|筛选(?!条件)|只保留(?!一条)|仅保留(?!一条)/.test(q.replace(/取消筛选/g,''))||f.category.some(i=>q.includes(names[i]+'=')||q.includes(names[i]+'为')))&&lower===undefined&&!/非负/.test(q))issue='筛选条件没有匹配到表内取值。';
 if(!chosen&&!code&&p.code===''&&p.lower===''&&/(?:排除|去掉|忽略|剔除)(?!空白|空值|缺失|重复|无效)/.test(q))issue='排除条件尚未确认。';
 if(/(?:缺测码|缺失码)/.test(q)&&p.code===''||/(?:大于|高于|不超过|至多|<=|≤|(?<![=>])>(?!=))/.test(q))issue='数值筛选条件尚未确认。';
 if(/工作日|周末/.test(q)&&!chosen&&!/工作日.{0,4}周末|周末.{0,4}工作日/.test(q))issue='未匹配到表内的日期类型。';
 const incomplete=[...conditions].some(([i,values])=>values.some(v=>!matches.some(m=>m.filter===i&&m.level===v)));
 if(incomplete||matches.length>1&&(conditional||ratio)||
    (ratio||conditional)&&!chosen&&!/全(?:部|体|表)(?:有效)?(?:行|记录|样本)|所有(?:有效)?(?:行|记录)/.test(q)){
  p.filter='?';p.level='';p.exclude='no';
 }
 if(ratio&&(!measures.length||!f.binary.includes(cy)||measures.length>1)){
  p.cy=-1;issue='请选择一列。用 1 表示发生，0 表示未发生。';
 }
 Object.assign(p,o);
 if(p.calc==='corr'&&o.calc==='corr')p.agg='mean';
 const xs=p.calc==='trend'?f.time:p.calc==='day'?f.daily:p.calc==='group'?f.category:f.numeric;
 if(!xs.includes(p.cx))p.cx=xs[0];
 if(!f.numeric.includes(p.cy)&&!(p.agg==='share'&&p.cy===-1)||p.calc==='corr'&&p.cx===p.cy)p.cy=f.numeric.find(i=>p.calc!=='corr'||i!==p.cx);
 if(!xs.length||p.calc==='corr'&&p.cy===undefined){p.calc='describe';p.cy=f.numeric[0]}
 if(o.confirmed)issue='';
 if(p.agg==='share'&&(!f.binary.includes(p.cy)||p.calc==='corr'))issue='计算占比要选 0/1 列，或改用其他汇总方式。';
 if(p.agg==='share'&&String(p.cy)===String(p.filter))issue='请选择另一列限定分母，或选全部有效行。';
 if(p.agg==='share'&&(p.lower!==''||p.code!==''))issue='计算 0/1 占比时请清空下限和缺测码，避免漏计有效记录。';
 if(p.filter==='?')issue=p.agg==='share'?'先选分母包含哪些记录。':'先选出要纳入统计的记录。';
 else if(p.filter!==''&&!f.levels[p.filter]?.includes(p.level)){
  if(!f.levels[p.filter]&&f.numeric.includes(Number(p.filter))){
   if(numeric(p.level)===null)issue='请填入一个用于筛选的数值。';
  }else issue='请选择一个表内取值。';
 }
 if([p.lower,p.code].some(v=>v!==''&&numeric(String(v))===null))issue='下限和缺测码请填写数字。';
 return {p,issue};
}

function localReport(a,o={}){
 const f=S.file,{cols,rows}=f,{p,issue}=fileSettings(f,a,o);
 const {calc:style,cx:xi,cy:yi}=p;
 const r={kind:'table',style,xi,yi,settings:p,empty:false,name:'表格分析',unit:p.unit,sourceIds:[],refs:[],url:'',owner:'本页表格',shape:'line',points:[],keys:[],rows:[],labels:[],note:[],left:'',right:'',message:'',foot:''};
 const stop=head=>({...r,empty:true,head});
 if(!f.numeric.length)return stop('未找到数值列。编号、姓名和联系方式不参与统计。');
 if(issue)return {...stop(issue),pending:true,message:p.agg==='share'?'在所选记录中，计算 1 占全部有效 0 和 1 的比例。':'请核对下方设置后再计算。'};
 const grouped=['trend','day','group'].includes(style),corr=style==='corr';
 const groups=new Map(),seen=new Set(),pairs=[],vals=[],share=p.agg==='share';
 const extreme=p.agg==='max'||p.agg==='min',peaks=new Map();
 const stamp=f.daily.includes(xi)&&['trend','day'].includes(style)?xi:f.daily.length===1?f.daily[0]:null;
 const days=style==='group'&&p.agg==='mean'&&f.daily.length===1&&/日均|每天|每日|几天/.test(a.query)&&!o.confirmed?new Set():null;
 const skipped={未通过筛选:0,缺失或无效:0,缺测码:0,低于下限:0,重复:0};
 const rules=[];
 if(p.filter!=='')rules.push(cols[p.filter]+(p.exclude==='yes'?' ≠ ':' = ')+p.level);
 if(p.code!=='')rules.push('排除缺测码 '+p.code);
 if(p.lower!=='')rules.push(cols[yi]+' ≥ '+p.lower);
 if(p.dedup!=='')rules.push((p.dedup==='row'?'整行':cols[p.dedup])+'去重，保留首条有效记录');
 const code=numeric(String(p.code)),lower=numeric(String(p.lower));
 const numericFilter=p.filter!==''&&f.numeric.includes(Number(p.filter))&&!f.levels[p.filter];
 for(const row of rows){
  if(share&&style==='group'&&!missingValue(row[xi])&&!groups.has(row[xi]))groups.set(row[xi],[]);
  if(p.filter!==''){
   const value=numericFilter?numeric(row[p.filter]):row[p.filter];
   if((numericFilter?value===null:missingValue(value))||(value===(numericFilter?numeric(p.level):p.level))===(p.exclude==='yes')){skipped.未通过筛选++;continue}
  }
  const v=numeric(row[yi]),x=row[xi];
  const k=style==='day'?fileDay(x):style==='trend'?yearOf(x)??yearOf(fileDay(x)):corr?numeric(x):x;
  if(v===null||corr&&k===null||grouped&&(k===null||style==='group'&&missingValue(k))){skipped.缺失或无效++;continue}
  if(v===code){skipped.缺测码++;continue}
  if(lower!==null&&v<lower){skipped.低于下限++;continue}
  if(p.dedup!==''){
   const key=p.dedup==='row'?JSON.stringify(row):row[p.dedup];
   if(missingValue(key)){skipped.缺失或无效++;continue}
   if(seen.has(key)){skipped.重复++;continue}seen.add(key);
  }
  if(days){
   const date=fileDay(row[f.daily[0]]),key=JSON.stringify([k,date]);
   if(!date||days.has(key))return {...stop('组内日期缺失或重复，无法按天等权平均。'),pending:true,message:'请先按天汇总，或确认按有效行计算。'};
   days.add(key);
  }
  vals.push(v);
  if(extreme){
   const bucket=grouped?k:'全部',prior=peaks.get(bucket);
   if(!prior||(p.agg==='max'?v>prior.value:v<prior.value))peaks.set(bucket,{value:v,times:[],count:0});
   const best=peaks.get(bucket);
   if(best.value===v){
    best.count++;
    if(stamp!==null&&best.times.length<8)best.times.push(fileDay(row[stamp])?row[stamp]:'时间缺失');
   }
  }
  if(grouped){
   if(!groups.has(k))groups.set(k,[]);groups.get(k).push(v);
  }else if(corr)pairs.push([k,v]);
 }
 const n=vals.length,removed=Object.entries(skipped).filter(([,v])=>v).map(([k,v])=>k+' '+v);
 r.note.push('计入 '+n+' / '+rows.length+' 行。'+(removed.length?removed.join(' 行、')+' 行。':''));
 r.periodLabel=[...rules,'计入 '+n+' / '+rows.length+' 行'].join(' · ');
 r.foot=rules.join(' · ');
 if(!n)return stop(share?'分母为零，无法计算占比。':'当前条件下没有可用记录。');
 if(extreme){
  const dim={group:cols[xi],trend:'年份',day:'日期',describe:'样本'}[style];
  const label=p.agg==='max'?'最大值':'最小值';
  r.name=cols[yi]+' · '+(grouped?'按'+dim+'取':'')+label;
  r.keys=[dim,cols[yi]+label+(r.unit?'（'+r.unit+'）':''),'有效行数','并列行数',...(stamp!==null?['对应原表时间（前 8 条）']:[])];
  r.shape='bars';r.labels=[cols[yi]+label];
  r.rows=[...peaks].map(([k,peak])=>[k,peak.value,grouped?groups.get(k).length:n,peak.count,
    ...(stamp!==null?[peak.times.join('、')]:[])]);
  if(style==='trend'||style==='day')r.rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  r.points=r.rows.slice(0,12).map(row=>row.slice(0,2));
  r.head=r.rows.length<=2?r.rows.map(([k,v,count,ties,t])=>k+' '+fmt(v,6)+r.unit+
    (ties>1?'（'+ties+' 条并列）':t?'（'+(style==='day'&&t.startsWith(k)&&t.length>10?t.slice(11):t)+'）':'')).join('，')+'。':'共 '+r.rows.length+' 组，计入 '+n+' 行。';
  if(r.rows.length>12)r.message='图中显示前 12 组，数据表包含全部分组。';
  if(stamp===null&&/时间|时刻|何时|几点/.test(a.query))r.note.push('无法确定对应时间列，目前只列出极值。');
  if(stamp!==null&&r.rows.some(row=>row[3]>8))r.note.push('同一组超过 8 条并列记录时，时间按文件顺序列出前 8 条。');
  r.foot=[r.foot,stamp!==null?'采用原表日期和时间，未转换时区。':''].filter(Boolean).join(' · ');
  return r;
 }
 if(share){
  const dim={group:cols[xi],trend:'年份',day:'日期',describe:'样本'}[style];
  const source=grouped?[...groups]:[['全部',vals]];
  r.unit='%';r.shape='bars';r.name=cols[yi]+' 为 1 的占比';
  r.keys=[dim,'占比（%）','分子','分母'];r.labels=[r.name];
  r.rows=source.map(([k,x])=>{
   const hits=sum(x);
   return [k,x.length?Number((100*hits/x.length).toPrecision(14)):null,hits,x.length];
  });
  if(style==='trend'||style==='day')r.rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const usable=r.rows.filter(row=>row[3]>0);
  r.points=usable.slice(0,12).map(row=>row.slice(0,2));
  const show=([k,v,h,b])=>k+' '+fmt(v,2)+'%（'+h+'/'+b+'）';
  r.head=usable.length<=2?usable.map(show).join('，')+'。':'共 '+usable.length+' 组有有效记录。';
  const empty=r.rows.filter(row=>!row[3]).map(row=>row[0]);
  if(empty.length)r.note.push(empty.join('、')+' 的分母为零，占比留空。');
  if(usable.length>12)r.message='图中显示前 12 组，数据表包含全部分组。';
  r.foot=[r.foot,cols[yi]+' 为 1 的行数 ÷ 该列有效行数，空值不计。'].filter(Boolean).join(' · ');
  return r;
 }
 const total=p.agg==='sum',stat=total?'合计':'均值';
 const aggregate=values=>total?Number(sum(values).toPrecision(15)):mean(values);
 if(grouped){
  const dim=style==='trend'?'年份':style==='day'?'日期':cols[xi];
  r.rows=[...groups].map(([k,values])=>[k,aggregate(values),values.length]);
  r.rows.sort((a,b)=>style==='group'?b[1]-a[1]:a[0]<b[0]?-1:1);
  r.shape=style==='trend'?'line':'bars';
  r.name=cols[yi]+' · 按'+dim+(total?'求和':'取平均');
  r.keys=[dim,cols[yi]+stat+(r.unit?'（'+r.unit+'）':''),'有效行数'];r.labels=[cols[yi]+stat];
  r.points=r.rows.slice(0,style==='trend'?500:12).map(row=>row.slice(0,2));
  if(style==='trend'){
   r.left=r.points[0][0];r.right=r.points.at(-1)[0];const byKey=new Map(r.points);
   r.points=seq(r.left,r.right).map(y=>[y,byKey.get(y)??null]);
   summarizeTrend(r);
  }else{
   r.head=r.rows.length<=2?r.rows.map(([k,v,count])=>k+' '+fmt(v)+r.unit+'（'+count+(days?' 天':' 行')+'）').join('，')+'。':'共 '+r.rows.length+' 组，计入 '+n+' 行。';
   if(r.rows.length>12)r.message='图中显示前 12 组，数据表包含全部分组。';
  }
  r.foot=[r.foot,total?'按组求和。':'各组按有效行等权平均。'].filter(Boolean).join(' · ');
 }else if(corr){
  r.name=cols[xi]+'与'+cols[yi];r.head=assocText(pairs);r.message='相关系数使用所有完整数据对，不能直接说明因果。';
  r.keys=['序号',cols[xi],cols[yi]];r.rows=pairs.map((pair,i)=>[i+1,...pair]);
  r.labels=[cols[xi],cols[yi]];r.shape='scatter';r.xUnit=r.yUnit='原单位';
  const step=Math.ceil(pairs.length/1400);
  r.points=r.rows.filter((_,i)=>i%step===0);if(step>1)r.note.push('散点图等距抽取 '+r.points.length+' 条，数据表保留全部有效配对。');
 }else{
  vals.sort((a,b)=>a-b);
  const m=(vals[Math.floor((n-1)/2)]+vals[Math.floor(n/2)])/2;
  r.name=cols[yi]+' · '+(total?'合计':'数值概览');r.shape='bars';r.keys=['统计量','值'];r.labels=[cols[yi]];
  r.head=total?'合计 '+fmt(aggregate(vals))+r.unit+'。':'平均值 '+fmt(mean(vals),3)+'，中位数 '+fmt(m,3)+'。';
  r.points=r.rows=total?[['合计',aggregate(vals)]]:[['最小值',vals[0]],['中位数',m],['平均值',mean(vals)],['最大值',vals.at(-1)]];
 }
 return r;
}
function fileControls(r){
 const f=S.file;if(!f?.numeric?.length)return '';
 const p=r.settings,list=ids=>ids.map(i=>[i,f.cols[i]]);
 const options=[['describe','概览'],...(f.daily.length?[['day','按天比较']]:[]),...(f.time.length?[['trend','按年比较']]:[]),...(f.category.length?[['group','分组比较']]:[]),...(f.numeric.length>1?[['corr','相关性']]:[])];
 const xs=r.style==='trend'?f.time:r.style==='day'?f.daily:r.style==='group'?f.category:f.numeric;
 const choices=list(f.numeric.filter(i=>r.style!=='corr'||i!==r.xi));
 if(r.yi===-1)choices.unshift([-1,'选择 0/1 列']);
 const fields=[select('calc',options,r.style,'分析方式'),r.style==='describe'?'':select('cx',list(xs),r.xi,'第一列'),select('cy',choices,r.yi,'数值列'),
  r.style==='corr'?'':select('agg',[['mean','平均值'],['sum','求和'],['max','最大值'],['min','最小值'],...(f.binary.length||p.agg==='share'?[['share','1 的占比（0/1 列）']]:[])],p.agg,'汇总方式')];
 const levels=f.levels[p.filter]||[];
 const filters=[
  f.filters.length||p.filter==='?'?select('filter',[...(p.filter==='?'?[['?',p.agg==='share'?'选择分母':'选择统计范围']]:[]),['',p.agg==='share'?'全部有效行':'全部记录'],...list(f.filters)],p.filter,p.agg==='share'?'分母范围':'筛选列'):'',
  p.filter!==''&&p.filter!=='?'?select('exclude',[['no','等于'],['yes','不等于']],p.exclude,'条件')+
   (levels.length?select('level',[['','选择取值'],...levels.map(v=>[v,v])],p.level,'筛选值'):
    '<input id="level" aria-label="筛选值" value="'+esc(p.level)+'" placeholder="输入数值" inputmode="decimal" maxlength="30">'):'',
  select('dedup',[['','不去重'],['row','整行去重'],...f.names.map(i=>[i,'按'+f.cols[i]+'去重'])],p.dedup,'去重依据'),
  ...[['lower','下限'],['code','缺测码']].filter(([id])=>p.agg!=='share'||p[id]!=='').map(([id,label])=>'<label>'+label+' <input id="'+id+'" value="'+esc(p[id])+'" placeholder="不限" inputmode="decimal" maxlength="30"></label>')];
 return '<div class="controls file-settings">'+fields.join('')+'<div>'+filters.join('')+btn('applyTable','按设置计算','','secondary')+'</div></div>';
}
