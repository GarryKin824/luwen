// A calculation is built solely from the current student's explicit observations.
// No model-generated expression, stored transcript, hyperlink or source ID is executed.
const givenData=(()=>{
 const amount=/^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,6})?$/;
 const compact=s=>s.replace(/\s/g,'');
 const join=s=>s.join('，');
 const unique=xs=>new Set(xs).size===xs.length;
 const number=s=>/^\d+$/.test(s)?+s:'零一二三四五六七八九十'.indexOf(s.replace('两','二'));
 // Six fixed decimal places cover the accepted input grammar. Quotients stay
 // rational through subtraction. Round only the final value being displayed.
 const fixed=s=>{
   const [a,b='']=s.replace(/^-/,'').split('.');
   return (s.startsWith('-')?-1n:1n)*BigInt(a+b.padEnd(6,'0'));
 };
 const abs=n=>n<0n?-n:n;
 const total=xs=>xs.reduce((a,b)=>a+b,0n);
 function show(n,d=6,pad=false){
   const s=String(abs(n)).padStart(d+1,'0');
   const out=(n<0n?'-':'')+(d?s.slice(0,-d)+'.'+s.slice(-d):s);
   return pad?out:out.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
 }
 function rate(n,d,places,pad){
   const f=100n*10n**BigInt(places),x=n*f;
   const rounded=(x+d/2n)/d;
   if(x&&!rounded)return {value:'不足 '+show(1n,places),sign:' '};
   return {value:show(rounded,places,pad),sign:x%d?' ≈ ':' = '};
 }
 function higher(a,b,difference,value,unit){
   if(!difference)return a+'与'+b+'相同';
   return (difference>0n?a+'比'+b:b+'比'+a)+'高 '+value+' '+unit;
 }
 const difference=/相差|差额|差值|差距|高出?多少|低多少|多多少|少多少|差多少|百分点差/;
 const summing=/合计|求和|总和|总计|相加/;
 const disallow=/(?:不要|不必|不再|无需|暂不|先不|别|不)(?:实际|直接|代入|直接给|另行)?(?:计算|算|求和|合计|复算|出数|报数|给出?结果|比较|相减|求差|给出?差额)|只(?:要|给|写|做)(?:公式|方法|设计|思路)|排除|剔除|去掉|不计入|缺失|未知|待定|待补|至少|至多|不超过|增长率|加权平均|同比|环比|回归|显著性|置信区间|约\d|大概\d|[<>≤≥]|换算/;
 const privateData=/姓名|证件|学号|工号|电话|手机|账号|身份证|保密|未公开|联系(?:方式|人)|邮箱|密钥|密码|令牌|微信|号码|@|(?:^|\D)\d{11,}/;
 function members(s,rows){
   const names=s.split(/加上?|[+、和与]/);
   return names.length&&unique(names)&&names.every(name=>rows.some(r=>r[0]===name))?names:null;
 }
 function partition(text,rows){
   const defs=[],other=[];
   for(const clause of text.split(/[。,;:\n]/)){
     const hit=clause.match(/^(.{1,80}?)(?:为|是|包括|=)(.{1,80})$/);
     if(!hit)continue;
     const [,a,b]=hit;
     const rest=s=>s.match(/^(?:其余|剩下|剩余|其他)([一二两三四五六七八九十]|\d{1,2})?(?:个)?\p{L}{0,3}$/u);
     const x=rest(a),y=rest(b),group=/^\p{L}{1,12}$/u;
     if(x&&group.test(b)||y&&group.test(a))other.push([x?b:a,(x||y)[1]]);
     else if(group.test(a)&&members(b,rows))defs.push([a,members(b,rows)]);
     else if(group.test(b)&&members(a,rows))defs.push([b,members(a,rows)]);
     else if(rows.some(([name])=>a.includes(name)||b.includes(name)))return null;
   }
   if(other.length){
     if(other.length!==1||defs.length!==1)return null;
     const [name,n]=other[0],remaining=rows.map(r=>r[0]).filter(x=>!defs[0][1].includes(x));
     if(!remaining.length||n&&number(n)!==remaining.length)return null;
     defs.push([name,remaining]);
   }
   if(!defs.length)return [];
   const used=defs.flatMap(x=>x[1]);
   return defs.length===2&&defs[0][0]!==defs[1][0]&&unique(used)&&used.length===rows.length?defs:null;
 }
 // A rectangular list, one consistent unit, and an explicit partition if the
 // user asks about groups. Group membership is never inferred from label order.
 function amounts(blocks,q){
   const shares=/频数/.test(q)&&/频率/.test(q)||/各(?:项|类|组)(?:占合计|占总数|占总量)/.test(q);
   const diff=difference.test(q),sum=summing.test(q);
   if(!(shares||sum||diff)||!shares&&/占比|比重|比例|百分点|百分比|平均|比率|分母/.test(q))return;
   const lists=[];
   for(const [i,block] of blocks.entries()){
     const items=block.split(/[,、]/);
     if(items.length<2||items.length>16)continue;
     const list=items.map(x=>x.match(/^(\p{L}{1,12}?)(?:为|是|=)?(-?\d{1,10}(?:\.\d{1,6})?)(\p{L}{0,6})$/u));
     if(!list.every(Boolean))continue;
     const rows=list.map(([,name,value])=>[name,value]);
     const header=blocks[i-1]?.match(/单位(?:均|都)?(?:为|是|=)?(\p{L}{1,6})$/u)?.[1]||'';
     const unit=header||list[0][3];
     if(!unique(rows.map(r=>r[0]))||list.some(m=>m[3]!==list[0][3]||m[3]&&m[3]!==unit)||
        /^(?:年|月|天|日|周|小时|分钟|秒|岁|页|号|倍|成|个百分点|组)$/.test(unit)||
        rows.some(([name,value])=>/^(?:总计|合计|总数|总量|全部|总和|total)$/i.test(name)||!amount.test(value)))return;
     lists.push({unit,rows,i});
   }
   if(lists.length!==1)return;
   const [{unit,rows,i}]=lists;
   const rest=blocks.filter((_,index)=>index!==i);
   if(rest.some(s=>/^\p{L}{1,12}(?:=)?-?\d+(?:\.\d+)?\p{L}{0,6}$/u.test(s)))return;
   const groups=partition(rest.join('。'),rows);
   if(!groups||!groups.length&&/其余|两组|两类|分组|分成|分别合计|分别求和|剩余/.test(q))return;
   if(shares){
     if(groups.length||diff||rows.length>8||rows.some(r=>!/^\d+$/.test(r[1])))return;
     return {kind:'frequency',unit,rows};
   }
   if(!groups.length&&(diff&&rows.length!==2||!sum&&!diff))return;
   return {kind:'sum',rows,unit,groups,diff,sum};
 }
 // The order must be named explicitly. A larger number is not proof that
 // it is the total. Every row uses the same basis, with positive denominators.
 function pairs(blocks,q){
   if(!/占比|比重|比例|份额|百分比|频率/.test(q))return;
   const lists=[];
   for(const [i,block] of blocks.entries()){
     const items=block.replace(/^(?:19|20)\d\d年/,'').split(',');
     if(items.length<2||items.length>6)continue;
     const list=items.map(x=>x.match(/^(\p{L}{1,12}?)(?:的)?(?:两项|两列|两数)?(?:分别|依次)?(?:为|是|=)([\d.]+)[、/]([\d.]+)$/u));
     if(!list.every(Boolean)||!/(?:分别|依次)/.test(items[0]))continue;
     const header=blocks[i-1]||'';
     const last=/(?:和|与|及|、|\/|,|and)(?:分母|总数|总计|总量|合计|总体|全部|total)$/i.test(header);
     const first=/(?:分母|总数|总计|总量|合计|总体|全部|total)(?:和|与|及|、|\/|,)(?:分子|部分|分项)$/i.test(header);
     if(last===first||/分母(?:和|与|及|、|\/|,)(?:总|合计|全部)/.test(header)||/分母(?:改|换|实际|应)/.test(q))return;
     const rows=list.map(([,label,a,b])=>first?[label,b,a]:[label,a,b]);
     if(!unique(rows.map(r=>r[0]))||rows.some(r=>r.slice(1).some(x=>!amount.test(x))))return;
     if(blocks.some((s,j)=>j!==i&&/\d+[、/]\d+/.test(s)))return;
     lists.push({kind:'share',rows,reverse:first,diff:difference.test(q)});
   }
   return lists.length===1?lists[0]:null;
 }
 // Accept repeated labelled records only if the question explicitly
 // identifies both the numerator and the denominator in the same units.
 // The total is never inferred from the fact that it is the larger value.
 function labelledPairs(blocks,q){
   if(!/占|除以|÷/.test(q)||!/比例|比重|百分比|占比|百分点|份额|比率/.test(q))return;
   const names=Array.from(q.matchAll(/([\p{L}]{2,26})(?:占|除以|÷)([\p{L}]{2,16}?)(?:的?(?:比例|比重|百分比|占比|份额|比率)|[?。;,])/gu));
   if(names.length!==1)return;
   const left=names[0][1],right=names[0][2];
   const cell=/^([\p{L}]{2,25}?)(?:为|是|=)?(\d{1,10}(?:\.\d{1,6})?)([\p{L}]{0,6})$/u;
   const key=s=>s.replace(/者(?=人(?:次|数)$)/,'');
   const rows=[];
   let order='',unit=null,part='',total='';
   for(const item of blocks){
     const segments=item.split(',');
     const filled=segments.map(x=>x.match(cell)).filter(Boolean);
     if(filled.length<2)continue;
     if(filled.length!==2)return;
     const [[,a,x,u],[,b,y,v]]=filled;
     if(!amount.test(x)||!amount.test(y)||u!==v||/^(?:年|月|日|天|周|时|分钟|页|题|岁|人小组|人一组)$/.test(u)||unit!==null&&u!==unit)return;
     unit=u;
     let label,num,den;
     if(a.endsWith(right)&&key(left).endsWith(key(b))&&b!==right){
       label=a.slice(0,-right.length);num=b;den=right;
       if(order==='first')return;order='second';
     }else if(b===right){
       const hits=Array.from({length:Math.min(16,a.length-1)},(_,i)=>a.slice(-i-1))
         .filter(s=>s.length>=2&&key(left).endsWith(key(s)));
       if(!hits.length)return;
       num=hits.at(-1);den=b;label=a.slice(0,-num.length);
       if(order==='second')return;order='first';
     }else return;
     if(!label||label.length>9||/总计|合计|全国|全部|各地|其中|分别|累计|截至/.test(label)||part&&part!==num||total&&total!==den)return;
     part=num;total=den;
     rows.push([label,...(order==='first'?[x,y]:[y,x])]);
   }
   if(rows.length<2||rows.length>6||!unique(rows.map(row=>row[0])))return;
   return {kind:'share',rows,reverse:order==='second',diff:difference.test(q),
     labels:[part,total],unit,provided:/模拟|假设|给定|已给|已知|题给|以下数据|手头数据|现有数字|按给出/.test(q)};
 }
 // Nested counts use the same subject, action, unit and condition in each
 // row. Preserve the original actions as labels instead of guessing synonyms.
 function nested(blocks,q){
   if(!/合并|总体|整体|所有|全部/.test(q)||!/率|比例|占比/.test(q)||/平均/.test(q.replace(/(?:不要|不做|不能|不)(?:简单|直接|算术)?平均/g,'')))return;
   const rows=[],rest=[];
   let action='',outcome='',unit='';
   for(const block of blocks){
     const m=block.match(/^(\p{L}{1,10}?)(?:共|有)?(\d{1,7})(\p{L}{1,3}),(\d{1,7})\3(\p{L}{1,12}),其中(?:有)?(\d{1,7})\3(\p{L}{1,24})$/u);
     if(!m){
       rest.push(block);
       continue;
     }
     const [,label,n,u,middle,verb,end,event]=m;
     if(unit&&u!==unit||action&&action!==verb||![n,middle,end].every(s=>amount.test(s)))return;
     unit=u;action=verb;
     const result=Array.from(event).map((_,i)=>event.slice(0,i+1)).find(x=>q.includes(x+'率')||q.includes(x+'比例')||q.includes(x+'占比'));
     if(!result||outcome&&result!==outcome)return;
     outcome=result;
     rows.push([label,n,middle,end]);
   }
   if(rows.length<2||rows.length>8||!unique(rows.map(r=>r[0])))return;
   if(rest.some(s=>/其中.*\d/.test(s)||s.includes(unit)&&s.split(unit).some(x=>/\d$/.test(x))))return;
   if(![action+'的',action+'中',action+'者',action+'为分母'].some(s=>q.includes(s)))return;
   if(!q.includes(outcome+'率')||!/(?:率(?:和|与|及|、)\p{L}{1,8}率|复算表|分阶段)/u.test(q))return;
   return {kind:'nested',rows,unit,action,outcome,noMean:/(?:不要|不做|不能|不)(?:简单|直接|算术)?平均/.test(q)};
 }
 function calculate(spec){
   const {kind,rows,unit,places,diff}=spec,lines=[];
   const pct=(n,d)=>rate(n,d,places,spec.pad);
   const byName=new Map(rows.map(([name,v])=>[name,fixed(v)]));
   const label=(name,v)=>name+' '+show(v)+(unit?' '+unit:'');
   let summary='',counts;
   if(kind==='sum'){
     const groups=spec.groups,series=groups.length?groups:rows.map(([name])=>[name,[name]]);
     const sums=series.map(([name,names])=>[name,total(names.map(x=>byName.get(x)))]);
     if(groups.length){
       summary=join(sums.map(x=>label(...x)));
       for(const [i,[name,names]] of series.entries())lines.push(name+'　'+names.map(x=>x+' '+show(byName.get(x))).join(' + ')+' = '+show(sums[i][1])+' '+unit);
     }else{
       const sum=total([...byName.values()]);
       summary=join(rows.map(([name])=>label(name,byName.get(name))))+(spec.sum?'，'+label('合计',sum):'');
       if(spec.sum)lines.push(rows.map(([name])=>name+' '+show(byName.get(name))).join(' + ')+' = '+show(sum)+' '+unit);
     }
     if(diff){
       const [[a,x],[b,y]]=sums,delta=x-y;
       summary+='，'+higher(a,b,delta,show(abs(delta)),unit);
       lines.push(a+' − '+b+'　'+show(x)+' − '+show(y)+' = '+show(delta)+' '+unit);
     }
   }else if(kind==='nested'){
     const {action,outcome}=spec;
     if(rows.some(([,a,b,c])=>+b>+a||+c>+b))return null;
     const [n,m,k]=[1,2,3].map(i=>total(rows.map(r=>fixed(r[i]))));
     if(!n||!m)return null;
     counts=[n,m,k].map(x=>show(x));
     const f=(a,b)=>show(a)+' ÷ '+show(b)+pct(a,b).sign+pct(a,b).value+'%';
     summary='在'+action+'的 '+show(m)+' '+unit+'中，'+outcome+'率 '+f(k,m)+'。'+action+'占全体 '+f(m,n);
     for(const [i,name] of ['总数',action,outcome].entries())
       lines.push(name+'　'+rows.map(r=>r[0]+' '+r[i+1]).join(' + ')+' = '+show([n,m,k][i])+' '+unit);
   }else{
     const freq=kind==='frequency',denominator=total([...byName.values()]);
     const ratios=rows.map(([name,x,y])=>[name,fixed(x),freq?denominator:fixed(y)]);
     if(ratios.some(([,n,d])=>d<=0n||n<0n||n>d)||diff&&ratios.length!==2)return null;
     if(freq)lines.push('合计　'+rows.map(r=>r[1]).join(' + ')+' = '+show(denominator)+' '+unit);
     else lines.push(spec.labels?spec.labels[0]+' ÷ '+spec.labels[1]+'（分母）':spec.reverse?'按第二项 ÷ 第一项（分母）计算占比':'按第一项 ÷ 第二项（分母）计算占比');
     summary=join(ratios.map(([name,n,d])=>{
       const r=pct(n,d);
       lines.push(name+'　'+show(n)+' ÷ '+show(d)+r.sign+r.value+'%');
       return name+' '+r.value+'%';
     }));
     if(diff){
       const [[a,m,n],[b,p,q]]=ratios,delta=m*q-p*n;
       const r=pct(abs(delta),n*q);
       summary+='，'+higher(a,b,delta,r.value,'个百分点');
       lines.push('占比相差　|'+show(m)+' ÷ '+show(n)+' − '+show(p)+' ÷ '+show(q)+'| × 100'+r.sign+r.value+' 个百分点');
     }
   }
   return {...spec,...(counts?{counts}:{}),summary:'按题给数复算，'+summary.trim()+'。',lines:lines.map(x=>x.trim())};
 }
 // A short correction can replace one named observation or a complete row.
 // Other changes of data, basis or grouping invalidate the previous result.
 function revision(q,previous){
   if(!previous)return;
   const clean=q.replace(/(?:改为|改成|换成)?\d+(?:个)?(?:人分工|人小组|分钟|天|页|字|位小数)/g,'');
   if(/(?:重新|调整|更换|改变|增|删|减|另|剔除|取消|不再|不用).{0,4}(?:分母|分子|数字|口径|单位|数据|年份|范围|样本|指标|条件|分组|原值|频率|基数)|调入|划入|调出|相反|反过来|另算|换题/.test(clean))return;
   const changes=clean.split(/[。,;:\n]/).filter(s=>/\d/.test(s));
   if(!changes.length){
     if(/(?:分母|分子|口径|单位|数据|分组|样本|原值).{0,3}(?:改为|换成|变成|改成)/.test(clean))return;
     if(/分工|排班|展示|汇报|讲稿|措辞|排版|标题|格式|润色|图表|保留(?:原|数)|不变|沿用|原样|复算|小数/.test(q))return previous;
     return;
   }
   const rows=previous.rows.map(r=>r.slice()),changed=new Set();
   for(const change of changes){
     const m=change.match(/^(?:请)?(?:把|将)?(\p{L}{1,24}?)(?:改为|改成|更正为|修正为|更新为|换成)([-.\d、/]+)(\p{L}{0,6})$/u);
     if(!m||m[3]&&m[3]!==previous.unit)return;
     const matches=rows.filter(r=>m[1].startsWith(r[0]));
     if(matches.length!==1||changed.has(matches[0][0]))return;
     const row=matches[0],values=m[2].split(/[、/]/),field=m[1].slice(row[0].length).replace(/^的/,'');
     const fields=previous.kind==='share'?['分子','分母']:previous.kind==='nested'?['总数',previous.action,previous.outcome]:[];
     const index=fields.indexOf(field)+1;
     if(!values.every(x=>amount.test(x))||
       ['nested','frequency'].includes(previous.kind)&&values.some(x=>!/^\d{1,7}$/.test(x)))return;
     changed.add(row[0]);
     if(index&&values.length===1)row[index]=values[0];
     else if((!field||field==='两项'&&row.length===3)&&row.length===values.length+1)
       row.splice(1,values.length,...(previous.reverse?values.reverse():values));
     else return;
   }
   return {...previous,rows};
 }
 function read(text,previous){
   if(typeof text!=='string'||!text||text.length>12000)return null;
   const q=text.normalize('NFKC').replace(/(?:https?:\/\/|www\.)[^\s，。；]+/gi,'').replace(/[^\S\n]/g,'').replace(/−/g,'-');
   if(privateData.test(q)||disallow.test(q))return null;
   const blocks=q.split(/[。;:!?\n]+/).filter(Boolean);
   const choices=[nested(blocks,q),pairs(blocks,q),labelledPairs(blocks,q),amounts(blocks,q)].filter(Boolean);
   if(choices.length>1)return null;
   const spec=choices[0]||revision(q,previous);
   if(!spec)return null;
   const precision=q.match(/保留([0-6零一二两三四五六])位小数/);
   const places=precision?number(precision[1]):spec.places??2;
   const simulated=!!spec.simulated||/(?:模拟|虚构|假设|假想|合成|演示用)(?:的|了|两|一|这|下面|以下|一份|几份|一个|两份|一组)*[^。;，,\n]{0,21}(?:年报|数字|数值|原值|数据|表格|记录|样本|问卷|例题|案例|题)/.test(q);
   return calculate({...spec,places,pad:!!precision||!!spec.pad,...(simulated?{simulated:true}:{})});
 }
 // Supply the same facts to the two existing calls. The assistant still
 // designs the study and may suggest external checks, never new inputs.
 function guide(input,given){
   if(!given)return;
   if(!input.plan)input.given_values={result:given.summary,calculation:given.lines};
   if(given.simulated){
     for(const k of ['world','xiamen','datasets','allowed','schema','source_guide','available_tables','dictionary'])delete input[k];
     input.task+='本题使用题给的模拟数据。区分题面给出的原值和解释需要的前提，不建议再找真实数据来替换。分子分母用 indicator，分组用 group，核对期间用 id。';
   }
   input.task+='给出的原值足够完成指定计算。以'+(input.plan?' plan.given ':' given_values ')+'本机复算的原值、分母、结果为准。原出处尚未核实。不要另找替代数据、重采或把计算写成待办。结果及算式会单独显示，步骤留给解释、复核与用户要求的交付或分工。';
   if(input.plan){
     input.writing='沿用题给数，说明口径、核算和交付。不得改变样本、分母、分组或单位。';
     input.scope_rule='原值由用户给出，目录核验仅用于核对出处。未查到原表不影响基于这些数的复算。';
   }else{
     input.suggestion=undefined;
     input.request_rule='题给值可以直接计算，不选其他表，request 填 null。';
   }
 }
 function apply(plan){
   const data=plan.given;
   if(!data)return;
   const {summary,kind,counts}=data;
   if(data.simulated){
     for(const v of plan.variables){
       delete v.source;delete v.databases;delete v.pendingPublicNames;
       if(!['id','group'].includes(v.role))v.role='indicator';
     }
   }
   const fetch=/^(?:先|首先|第一步)?(?:从.{0,45}取.{0,25}原值|查找|查.{0,36}(?:有无|是否有|数据|原表)|核实.{0,22}(?:有无|是否有)|下载|寻找|另找|搜集|收集|重新采集|若.{0,36}(?:只有|缺|不可得|未找到|取不到|无法取得))|(?:数值|原值|数据).{0,8}(?:齐备后|待取得|尚待核实取得)/;
   const steps=plan.steps.filter(s=>s!==summary&&!fetch.test(compact(s))&&
     !(data.simulated&&/(?:向.{1,30}(?:索取|申请|调取)|重新采集|另行采集|另行获取|联系.{0,24}获取|重新发放)/.test(s))&&
     !(data.noMean&&/平均/.test(s)&&!/(?:不|禁止|避免|勿).{0,6}平均/.test(s)));
   plan.steps=[summary,...steps].slice(0,6);
   if(kind==='nested'){
     const known=new Set([...counts,...data.rows.flatMap(r=>r.slice(1))]);
     const fix=s=>s.replace(/[^。；，,]*(?:合计|一共|共计?)\s*(\d{1,8})\s*(?:人|名|份|条|件|例|次|张|个|户|台)[^。；，,]*/gu,
       (part,n)=>known.has(n)||/预计|计划|目标|假设|如果|至少|至多|分工|组员|同学|报告|汇报|负责人/.test(part)?part:
         '共 '+counts[0]+' '+data.unit+'，其中 '+counts[1]+' '+data.unit+data.action+'，'+counts[2]+' '+data.unit+data.outcome);
     plan.limitation=fix(plan.limitation);
     plan.unit=fix(plan.unit);
     if(data.noMean){
       plan.question=plan.question.replace(/[，,](?:再)?与[^。？,，]{0,35}平均[^。？,，]*([。？]?)/,'$1');
       if(/平均/.test(plan.method)&&!/(?:不|禁止|避免|勿).{0,6}平均/.test(plan.method))
         plan.method='先合并各组计数。'+data.outcome+'率以'+data.action+'总数为分母，用各组总数之和计算'+data.action+'占全体的比例。';
     }
   }
   if(/(?:尚待|缺少|暂无|没有|未找到|未提供|尚未取得|还需取得).{0,24}(?:原值|原始数|数值|数据)|(?:数值|数据).{0,10}尚待核实取得/.test(plan.limitation))
     plan.limitation='以上按题给原值复算，原始出处仍需核对。';
   if(/(?:不可得|取不到|无法下载|无法取得|找不到)/.test(plan.fallback))
     plan.fallback='按给定原值逐行交叉复核。若与原表有出入，记下差异并确认后重算。';
 }
 return {read,guide,apply};
})();
