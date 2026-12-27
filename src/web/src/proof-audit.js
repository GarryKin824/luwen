/* Recomputable counts over the observed response. Detached summaries never
   contain raw keys, a sample record, or a model-provided success flag. */
const proofAudit=(()=>{
  const {unique,norm,key,label,field,obj,arr,yearLastDay,addDayOrder}=proofPlan;
  const yearRE=/^(\d{4})(?:-(?:0?[1-9]|1[0-2])(?:-[0-3]?\d)?)?$/;
  const clean=v=>String(v??'').trim();
  const present=v=>v!=null&&!/^(?:|null|n\/a|nan|#n\/a|#(?:ref|div\/0|value|num|null|calc|spill|field|data|blocked|unknown)!|#name\?|暂无|缺失|[—…:.]|\.{2,3}|--|\(\.\.?\))$/i.test(clean(v));
  const simpleNumber=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const number=v=>{
    const s=clean(v).normalize('NFKC').replace(/^−/,'-');
    if(simpleNumber.test(s))return Number.isFinite(Number(s));
    if(s.length>100||!/^[+-]?[$£¥€]?(?:\d{1,3}(?:[ ,]\d{3})+(?:\.\d+)?|\d+(?:\.\d*)?|\.\d+)\s*[%‰]?$/.test(s))return false;
    return Number.isFinite(Number(s.replace(/[ ,$£¥€%‰]/g,'')));
  };
  function date(v,annualNumber=false){
    // Some statistical APIs emit integral years as decimal JSON numbers.
    // Normalize only a vanishing decimal, never round fractional observations.
    const raw=clean(v),x=annualNumber&&/^[1-9]\d{3}\.0{1,12}$/.test(raw)?raw.slice(0,4):raw;
    let m=/^(\d{4})(?:\s*[- ]?(?:Q([1-4])|H([12])|S([12])))$/i.exec(x);
    if(m){
      const len=m[2]?3:6,year=+m[1],month=(+(m[2]||m[3]||m[4])-1)*len+1;
      return {year,month,day:1,start:Date.UTC(year,month-1,1),end:Date.UTC(year,month-1+len,1)-1,grain:m[2]?'quarter':'half'};
    }
    m=/^(\d{4})(?:[-./年](\d{1,2})(?:[-./月](\d{1,2})日?)?月?|(\d{2})(\d{2})?)?年?(?:[T ](\d\d?):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-](\d{2}):?(\d{2}))?)?$/.exec(x);
    if(!m)return null;
    const year=+m[1],month=+(m[2]||m[4]||1),day=+(m[3]||m[5]||1),t=!!m[6],hour=+(m[6]||0),minute=+(m[7]||0),sec=+(m[8]||0),ms=+((m[9]||'').padEnd(3,'0').slice(0,3));
    if(year<1000||month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()||hour>23||minute>59||sec>59||+m[11]>14||+m[12]>59)return null;
    const grain=t?'instant':m[3]||m[5]?'day':m[2]||m[4]?'month':'year';
    // Civil time is the publisher's stated calendar. Instant comparisons only
    // use a UTC conversion when the query itself names a UTC offset.
    const shift=m[11]?(m[10][0]==='-'?-1:1)*(+m[11]*60 + +m[12])*60000:0;
    const start=Date.UTC(year,month-1,day,hour,minute,sec,ms)-shift;
    const end=t?start:grain==='year'?Date.UTC(year+1,0,1)-1:grain==='month'?Date.UTC(year,month,1)-1:start+86400000-1;
    return {year,month,day,start,end,grain,offset:m[10]||null,shift};
  }
  // Skip only a disjoint interval. The validator still handles bad dates,
  // overlapping coarse periods, missing values and granularity below.
  function outside(d,start,end){
    return !!(d&&(start&&d.end+(start.offset?0:d.shift||0)<start.start||
      end&&d.start+(end.offset?0:d.shift||0)>end.end));
  }
  function resolve(columns,requested){
    if(requested.endsWith('（补标）'))return {column:requested,actual:'',at:-1,match:'absent',hints:[]};
    const exact=columns.indexOf(requested);
    if(exact>=0)return {column:requested,actual:requested,at:exact,match:'exact'};
    const like=columns.map((value,i)=>[value,i]).filter(([v])=>norm(v)===norm(requested));
    if(like.length===1)return {column:requested,actual:like[0][0],at:like[0][1],match:'normalized'};
    const leaf=requested.split('.').pop(),needle=key(leaf);
    let hints=columns.filter(k=>key(k)===key(requested)||key(k.split('.').pop())===needle);
    if(!hints.length&&needle.length>=3)hints=columns.filter(k=>key(k).includes(needle)||key(k).length>=4&&needle.includes(key(k)));
    return {column:requested,actual:'',at:-1,match:'absent',hints:hints.slice(0,3)};
  }
  const countBy=(map,k)=>map.set(k,(map.get(k)||0)+1);
  function valuesKey(row,indices){
    const values=indices.map(i=>row[i]);
    if(!values.length||!values.every(present))return null;
    const key=JSON.stringify(values);
    return key.length<=2048?key:null;
  }
  // Inspect the observed column before selecting entities or dates. A later
  // contradiction must also disqualify all earlier year-last interpretations.
  function columnOrder(rows,at){
    let order='';
    for(const row of rows){
      order=addDayOrder(order,yearLastDay(row[at]));
      if(order==='mixed')break;
    }
    return order;
  }
  // A range is not a field. Only recover an unambiguous legacy input
  // when its own interval, one declared key and observed dates all agree.
  function inferPeriod(table,c,flags){
    if(!c.time||c.explicitTime||!table.rows.length||resolve(table.columns,c.time).at>=0)return c;
    const span=/^(\d{4})年?\s*(?:[-–—~至到]|to)\s*(\d{4})年?$/i.exec(c.time);
    if(!span||span[1]!==c.start||span[2]!==c.end)return c;
    const candidates=table.columns.filter(v=>/(?:^|[._/\s-])(?:year|period|date|time|timestamp|quarter|month|yearmonth|timeperiod)$|(?:年份|年度|月份|日期|季度|年月|时间|时期|^年)$/i.test(v));
    if(candidates.length!==1||!c.keys.includes(candidates[0]))return c;
    const time=candidates[0],at=table.columns.indexOf(time);
    const order=c.frequency==='day'?columnOrder(table.rows,at):'';
    let yes=0;
    for(const row of table.rows){
      if(!present(row[at]))continue;
      const day=order&&yearLastDay(row[at]);
      if(!date(day?day[order]:row[at]))return c;
      yes++;
    }
    if(!yes)return c;
    flags.push('原建议把区间写进了列名。本次按唯一的时间键 '+time+' 核对，需确认其业务含义。');
    return {...c,time,inferredTime:true};
  }
  function periodCoverage(ctx){
    const {c,start,end,result,flags,rows,positions,stamps,complete,other,timeInKey,setOK}=ctx;
    const freq=c.frequency;
    if(!start||!end||!['year','quarter','month','day'].includes(freq))return;
    const step={year:12,quarter:3,month:1}[freq];
    function ordinal(x){
      const date=new Date(x);
      return freq==='day'?Math.floor(x/86400000):date.getUTCFullYear()*(12/step)+Math.floor(date.getUTCMonth()/step);
    }
    function first(n){
      return freq==='day'?n*86400000:Date.UTC(Math.floor(n*step/12),n*step%12,1);
    }
    function labelAt(n){
      const value=new Date(first(n)).toISOString();
      return freq==='year'?value.slice(0,4):freq==='quarter'?value.slice(0,4)+'-Q'+(n%4+1):value.slice(0,freq==='day'?10:7);
    }
    const left=ordinal(start.start),right=ordinal(end.end),size=right-left+1;
    if(size<1||size>12000||first(left)!==start.start||first(right+1)!==end.end+1){
      flags.push('窗口过长或起止日期没有覆盖完整周期，未判断连续性。');return;
    }
    const ok=new Set(complete),seen=new Set(),passed=new Set(),byUnit=new Map();
    let grainMismatch=0;
    const unit=idx=>other.length?valuesKey(rows[idx],other):'';
    for(let i=0;i<positions.length;i++){
      const idx=positions[i],d=stamps[i];
      if(!d)continue;
      const id=setOK&&timeInKey?unit(idx):null;
      if(id!=null&&!byUnit.has(id))byUnit.set(id,{hits:new Map(),valid:new Set()});
      if(d.grain!==freq){grainMismatch++;continue}
      const n=ordinal(d.start);
      if(n<left||n>right)continue;
      seen.add(n);
      if(ok.has(idx))passed.add(n);
      if(id!=null){
        const u=byUnit.get(id);
        countBy(u.hits,n);
        if(ok.has(idx))u.valid.add(n);
      }
    }
    if(setOK&&timeInKey){
      passed.clear();
      for(const group of byUnit.values())for(const k of group.valid)if(group.hits.get(k)===1)passed.add(k);
    }
    function missing(set){
      const out=[];
      for(let k=left;k<=right&&out.length<96;k++)if(!set.has(k))out.push(labelAt(k));
      return out;
    }
    result.time.periods={frequency:freq,expected:size,observed:seen.size,complete:setOK?passed.size:null,
      missing:missing(seen),missingComplete:setOK?missing(passed):null,unknown:result.time.invalid+result.time.ambiguous,grainMismatch};
    if(size-seen.size>96||setOK&&size-passed.size>96)flags.push('缺期清单仅展示前 96 期。');
    if(grainMismatch)flags.push(grainMismatch+' 行的日期精度与目标频率不一致，仅计入范围核查，未据此确认周期覆盖。');
    if(setOK&&timeInKey){
      const groups=[...byUnit.values()];
      const duplicate=x=>[...x.hits.values()].some(n=>n!==1);
      result.periodPanel={units:groups.length,required:size,
        full:groups.filter(item=>item.valid.size===size&&!duplicate(item)).length,
        withDuplicates:groups.filter(duplicate).length};
    }
  }
  // For arithmetic we require plain finite numbers. A formatted percent or
  // currency denotes a unit, so it cannot be silently divided as a bare value.
  function ratioReport(rows,positions,eligible,complete,lookup,q){
    const n=lookup.get(q.numerator),d=lookup.get(q.denominator);
    if(!positions||n?.match!=='exact'||d?.match!=='exact'||n.at===d.at)
      return {...q,usable:null,unique:null,eligible:null,zero:null,negative:null,missing:null};
    const asNumber=v=>{
      const t=clean(v).normalize('NFKC').replace(/^−/,'-');
      return simpleNumber.test(t)&&Number.isFinite(Number(t))?Number(t):null;
    };
    let missing=0,negative=0,zero=0;const ok=new Set();
    for(const i of positions){
      const den=asNumber(rows[i][d.at]),num=asNumber(rows[i][n.at]);
      if(den===null){missing++;continue}
      if(den===0){zero++;continue}
      if(q.rule==='positive'&&den<0){negative++;continue}
      if(num===null||!Number.isFinite(num/den)){missing++;continue}
      ok.add(i);
    }
    const overlap=ix=>ix?ix.reduce((n,i)=>n+Number(ok.has(i)),0):null;
    return {...q,usable:ok.size,eligible:overlap(eligible),unique:overlap(complete),missing,negative,zero};
  }
  function audit(table,c){
    const {columns,rows}=table,flags=[...table.flags,...c.issues];
    if(table.missingCodes?.size||table.missingNumberRows?.size){
      // Missing sentinels belong to the selected column and observation.
      // The JSON reader can prove numeric equivalence before text conversion.
      const indices=columns.flatMap((name,i)=>table.missingCodes?.has(name)||table.missingNumberRows?.has(name)?[i]:[]);
      let changed=0;
      for(let n=0;n<rows.length;n++){
        const row=rows[n];
        for(const i of indices){
          if(!present(row[i]))continue;
          if(table.missingCodes?.get(columns[i])?.has(String(row[i]))||table.missingNumberRows?.get(columns[i])?.has(n)){
            row[i]='';changed++;
          }
        }
      }
      if(changed)flags.push('按原表字段声明排除 '+changed+' 个缺失码。');
    }
    c=inferPeriod(table,c,flags);
    const names=unique([...c.values,...c.keys,c.time,...c.where.map(f=>f.column)].filter(Boolean));
    const resolved=names.map(k=>resolve(columns,k)),lookup=new Map(resolved.map(f=>[f.column,f]));
    const defs=resolved.map(f=>{
      const required=c.values.includes(f.column)&&!c.optional.includes(f.column);
      return {...f,required,key:c.keys.includes(f.column),numeric:c.numbers.includes(f.column),optional:c.optional.includes(f.column)};
    });
    const overview={names:columns.slice(0,65),columnCount:columns.length,unlisted:Math.max(0,columns.length-65)};
    const fields=defs.map(({at,numeric,...f})=>({...f,numericRequired:numeric,numeric:null})),common={...overview,fields,flags};
    if(!['rows','object'].includes(table.kind)||!rows.length&&!(table.scanned>0&&table.preselected===table.excludedByDate)){
      if(table.kind==='dictionary')common.dictionary=table.dictionary.filter(v=>names.some(n=>norm(n)===norm(v.column))).slice(0,35);
      if(table.kind==='index')common.entries=arr(table.entries).slice(0,9);
      return {summary:common};
    }
    const K=c.keys.map(k=>lookup.get(k).at),required=defs.filter(f=>f.required);
    const keyOK=K.length>0&&K.every(i=>i>=0);
    if(keyOK&&unique(K).length!==K.length)flags.push('同一个列名被重复用作键。');
    const filters=c.where.map(f=>({...f,at:lookup.get(f.column).at,set:new Set(f.values),found:new Set()}));
    const time=c.time?lookup.get(c.time):null,start=date(c.start),end=date(c.end);
    const timeBad=!!((c.time&&time.at<0)||c.start&&!start||c.end&&!end||start&&end&&start.start>end.end||(start||end)&&!time);
    if(timeBad)flags.push('时间列或起止范围未核对，无法判断目标期间。');
    if(filters.some(x=>x.at<0))flags.push('缺少筛选列，不能把原表行数当作目标样本量。');
    const scopeOK=!c.issues.length&&!timeBad&&filters.every(f=>f.at>=0);
    const resolvedNames=defs.filter(f=>f.at>=0).map(f=>f.at);
    const collision=unique(resolvedNames).length!==resolvedNames.length;
    if(collision)flags.push('多个不同列名指向同一原始列，不能独立核实。');
    const valueOK=required.length>0&&required.every(f=>f.at>=0)&&!c.issues.length&&!collision;
    const setOK=scopeOK&&valueOK&&keyOK&&unique(K).length===K.length;
    if(!required.length)flags.push('尚未指定必需原始量。');
    if(!K.length)flags.push('未指定唯一键，不能判断重复。');
    if(required.some(f=>f.at<0))flags.push('必需原字段不全。');
    if(defs.some(f=>f.match==='normalized'))flags.push('有列名经大小写、空格或全半角归一后匹配，请核对原名。');
    if(required.some(f=>f.key))flags.push('部分键同时列为必需字段。');
    let formatted=false,totals=0;
    const categoryCols=unique([0,...K,...filters.filter(f=>f.set.size>1).map(f=>f.at)]).filter(k=>k>=0&&k<columns.length);
    const daily=scopeOK&&time&&c.frequency==='day';
    const dayOrder=daily?(table.calendar?.at===time.at?table.calendar.order:columnOrder(rows,time.at)):'';
    const targetGrain=scopeOK&&time&&['year','quarter','month','day'].includes(c.frequency)?c.frequency:'';
    let offGrain;
    let scoped=0,missingKeys=0,incomplete=0,invalidTime=0,partialTime=0,uncertainOrder=0;
    const positions=[],stamps=[],ids=[],rawCounts=new Map(),years=new Map(),grains=new Map();
    const profiles=defs.map(f=>({filled:0,numeric:0,unique:new Set(),oversize:false}));
    for(let idx=0;idx<rows.length;idx++){
      const row=rows[idx];
      if(scopeOK&&filters.some(f=>!f.set.has(String(row[f.at]??''))))continue;
      const annual=scopeOK&&time&&(c.frequency==='year'||(!c.frequency&&/JSON/.test(table.format)));
      const day=daily&&yearLastDay(row[time.at]);
      if(day&&(day.DMY||day.MDY)&&!day[dayOrder]){uncertainOrder++;continue}
      const d=scopeOK&&time?date(day?day[dayOrder]:row[time.at],annual):null;
      if(annual&&d&&d.grain==='year'&&clean(row[time.at]).includes('.'))common.numericYear=true;
      if(scopeOK&&time){
        if(!d){invalidTime++;continue}
        const cmpStart=start?.offset?0:(d.shift||0),cmpEnd=end?.offset?0:(d.shift||0);
        if(outside(d,start,end))continue;
        if(start&&d.start+cmpStart<start.start||end&&d.end+cmpEnd>end.end){partialTime++;continue}
        const offset=start?.offset?start.shift:end?.offset?end.shift:null;
        if(offset!==null)d.year=new Date(d.start+offset).getUTCFullYear();
      }
      positions.push(idx);stamps.push(d);scoped++;
      if(targetGrain&&d.grain!==targetGrain)(offGrain??=new Set()).add(idx);
      if(categoryCols.some(k=>/^(?:总计|小计|合计|汇总|全[国市省区]合计|(?:sub|grand\s+)?total|all\s+regions?)\s*[:：]?$/i.test(clean(row[k]))))totals++;
      if(d){countBy(years,d.year);countBy(grains,d.grain)}
      const id=keyOK?valuesKey(row,K):null;
      if(keyOK){if(id==null)missingKeys++;else countBy(rawCounts,id)}
      ids.push(id);
      for(let f=0;f<defs.length;f++){
        const spec=defs[f],profile=profiles[f];
        if(spec.at<0)continue;
        const value=row[spec.at];
        if(present(value)){
          profile.filled++;
          if(number(value)){profile.numeric++;if(spec.numeric&&!simpleNumber.test(clean(value)))formatted=true}
          if(!profile.oversize&&String(value).length<=300&&profile.unique.size<=10000)profile.unique.add(value);
          else profile.oversize=true;
        }
      }
      if(scopeOK)for(const f of filters)f.found.add(String(row[f.at]??''));
    }
    if(totals&&scopeOK){
      common.summaryRows=totals;
      if(totals===scoped){
        table.aggregated=true;
        flags.push('本次筛选只见带合计标记的行，不能据此确认明细可用。');
      }
    }
    if(totals&&totals<scoped)flags.push('筛选后有 '+totals+' 行带合计或小计标记。统计保留原行，合并前请区分汇总与明细。');
    for(let k=0;k<fields.length;k++)if(defs[k].at>=0){
      const {filled,numeric,unique:values,oversize}=profiles[k];
      Object.assign(fields[k],{filled,numeric,distinct:oversize?null:values.size});
    }
    const duplicateGroups=Array.from(rawCounts.values()).filter(n=>n>1);
    const complete=[],eligible=[],completeYears=new Map(),coverage=new Map();
    // Count failures jointly, not by adding column null counts. Each scoped row is
    // excluded at most once. Keys and joins still use the original strict predicate.
    const failures=required.map(f=>({column:f.actual,numeric:f.numeric,failed:0,alone:0}));
    let several=0;
    const timeInKey=time&&K.includes(time.at),other=K.filter(k=>k!==time?.at);
    for(let z=0;z<positions.length;z++){
      const idx=positions[z],row=rows[idx],id=ids[z],d=stamps[z];
      if(!valueOK)continue;
      let bad=0,last=0;
      for(let j=0;j<required.length;j++){
        const f=required[j];
        if(f.numeric?number(row[f.at]):present(row[f.at]))continue;
        failures[j].failed++;last=j;bad++;
      }
      if(bad){incomplete++;if(bad===1)failures[last].alone++;else several++;continue}
      if(!scopeOK)continue;
      eligible.push(idx);
      if(!setOK||id==null||rawCounts.get(id)!==1)continue;
      complete.push(idx);
      if(d){
        countBy(completeYears,d.year);
        if(timeInKey&&other.length){
          const group=valuesKey(row,other);
          if(group!=null){if(!coverage.has(group))coverage.set(group,new Map());countBy(coverage.get(group),d.year)}
        }
      }
    }
    if(formatted)flags.push('数值计数包含带分组符、单位或特殊负号的项，使用前请统一单位与数值格式。');
    if(common.numericYear)flags.push('时间列的四位整数年带小数零，按年份核对。原键拼写保留。');
    if(dayOrder==='DMY'||dayOrder==='MDY')flags.push('按全列可核实的日期确认'+(dayOrder==='DMY'?'日、月、年':'月、日、年')+'顺序，保留原始键值。');
    if(uncertainOrder)flags.push(uncertainOrder+' 行日期的日月顺序'+(dayOrder==='mixed'?'在同列中相互冲突':'无法确定')+'，未计入。');
    if(invalidTime)flags.push(invalidTime+' 行时间为空或无法按指定格式解析，未计入。');
    if(partialTime)flags.push(partialTime+' 行时间精度不足以确定是否落在边界内，未计入。');
    if(scopeOK&&!scoped)flags.push('给定筛选未取到对应行。');
    if(keyOK&&duplicateGroups.length)flags.push('重复键对应的记录全部排除，请核对粒度或版本。');
    if(keyOK&&missingKeys)flags.push('部分键缺失或过长，无法判唯一。');
    if(!scopeOK)flags.push('字段统计限于实际核对的记录，目标行数未核定。');
    const result={...common,rows:rows.length,scoped:scopeOK?scoped:null,filledRows:scopeOK&&valueOK?eligible.length:null,
      incomplete:valueOK&&scopeOK?incomplete:null,complete:setOK?complete.length:null,
      keys:keyOK&&scopeOK?{distinct:rawCounts.size,missing:missingKeys,duplicateGroups:duplicateGroups.length,duplicateRows:duplicateGroups.reduce((p,n)=>p+n,0)}:null};
    if(scopeOK&&valueOK&&incomplete){
      const affected=failures.filter(v=>v.failed).sort((a,b)=>b.failed-a.failed);
      result.requiredGaps={rows:incomplete,multiple:several,fields:affected};
    }
    const ordered=xs=>[...xs.keys()].sort((a,b)=>a-b);
    if(time&&scopeOK){
      const yy=ordered(years),periods=start&&end&&end.year-start.year<=300?Array.from({length:Math.max(0,end.year-start.year+1)},(_,j)=>start.year+j):[];
      result.time={column:time.actual,inferred:!!c.inferredTime,first:yy[0]??null,last:yy.at(-1)??null,observed:yy.length,invalid:invalidTime,ambiguous:partialTime+uncertainOrder,granularity:Object.fromEntries(grains),
        missing:periods.filter(n=>!years.has(n)),missingComplete:setOK?periods.filter(n=>!completeYears.has(n)):null};
      if(dayOrder==='DMY'||dayOrder==='MDY')result.time.dayOrder=dayOrder;
      if(targetGrain)result.time.requestedGrain=targetGrain;
      if(offGrain)result.time.offGrain=offGrain.size;
      periodCoverage({c,start,end,result,flags,rows,positions,stamps,complete,other,timeInKey,setOK});
      if(offGrain&&!result.time.periods)flags.push(offGrain.size+' 行时间与目标频率不同，未按该频率配对。');
      if(periods.length&&c.frequency==='year'&&timeInKey&&other.length&&setOK&&result.time.periods&&!result.time.periods.grainMismatch){
        const counts=Array.from(coverage.values());
        result.panel={observedUnits:counts.length,requiredYears:periods.length,
          withAllYears:counts.filter(g=>g.size===periods.length&&periods.every(y=>g.get(y)===1)).length,
          withMultiple:counts.filter(g=>Array.from(g.values()).some(n=>n>1)).length,unitYears:counts.reduce((p,g)=>p+g.size,0)};
      }
    }
    if(scopeOK&&filters.length){
      result.filters=filters.map(f=>({column:f.column,requested:f.values.length,found:f.found.size,missing:f.values.filter(v=>!f.found.has(v))}));
      const out=[];
      for(const f of filters)if(f.values.length>1&&f.values.length<=20&&out.length<3){
        const paths=new Map(f.values.map(v=>[v,{value:v,rows:0,filled:scopeOK&&valueOK?0:null,uniqueComplete:setOK?0:null,years:new Set()}]));
        for(let z=0;z<positions.length;z++){
          const item=paths.get(String(rows[positions[z]][f.at]));if(!item)continue;
          item.rows++;
          if(stamps[z])item.years.add(stamps[z].year);
        }
        for(const ix of eligible)paths.get(String(rows[ix][f.at])).filled++;
        for(const ix of complete)paths.get(String(rows[ix][f.at])).uniqueComplete++;
        out.push({column:f.column,counts:Array.from(paths.values()).map(o=>({...o,years:o.years.size||null}))});
      }
      if(out.length)result.byFilter=out;
    }
    if(c.ratios?.length){
      result.calculations=c.ratios.map(q=>ratioReport(rows,scopeOK?positions:null,
        valueOK&&scopeOK?eligible:null,setOK?complete:null,lookup,q));
      flags.push('可相除行数仅检查两列原数及分母条件。请另核计量单位、分母含义和数据范围。');
    }
    return {summary:result,positions:scopeOK?positions:null,eligible:valueOK&&scopeOK?eligible:null,complete:setOK?complete:null,...(offGrain?{offGrain}:{})};
  }
  // Exact calendar distance, never an offset into a sparse sequence.
  // Do not infer trading days, fiscal periods, entity aliases or time zones.
  function shiftStamp(value,unit,by,dayOrder){
    const day=unit==='day'&&yearLastDay(value);
    const d=date(day?day[dayOrder]:value,unit==='year');
    if(!d||d.grain!==unit||d.year<1000||d.year>9999)return null;
    const tick=unit==='year'?d.year:unit==='quarter'?d.year*4+Math.floor((d.month-1)/3):
      unit==='month'?d.year*12+d.month-1:unit==='day'?Math.floor(d.start/86400000):NaN;
    return Number.isSafeInteger(tick+by)?tick+by:null;
  }
  function join(a,b,request){
    const res={a:request.a,b:request.b,left:request.left,right:request.right};
    if(request.shiftError)return {...res,reason:request.shiftError};
    const shift=request.shift;
    if(shift)res.shift=shift;
    if(!a?.audit?.eligible||!b?.audit?.eligible)return {...res,reason:'两侧需要可筛选且必需字段已核到的记录。'};
    const missingDimension=[a,b].map((part,i)=>{
      const keys=i?request.right:request.left;
      return part.audit.summary.fields.filter(f=>f.key&&(!f.actual||!keys.includes(f.actual))).map(f=>f.column);
    });
    const projected=missingDimension.some(x=>x.length>0);
    const omitted=missingDimension.map((xs,i)=>xs.length?(i?'右侧':'左侧')+xs.join('、'):'').filter(Boolean).join('，');
    if(shift&&projected)return {...res,reason:'错期连接缺少原键（'+omitted+'），不能把时间重合算作同一对象。'};
    const summary=[a,b].some(p=>p.audit.summary.summaryRows>0||p.table.aggregated);
    if(shift&&summary)return {...res,reason:'服务返回的行中含合计标记，分清汇总与明细后再做错期核对。'};
    if(shift&&[a,b].some((part,i)=>{
      const time=part.audit.summary.time,fields=i?request.right:request.left;
      return !time||time.inferred||time.column!==fields[shift.position]||!Number.isSafeInteger(shift.by)||
        !['year','quarter','month','day'].includes(shift.unit)||time.invalid||time.ambiguous||
        !time.granularity?.[shift.unit]||Object.keys(time.granularity).length!==1;
    }))return {...res,reason:'未实读到两侧同粒度的完整时间键，不能按指定期差核对。'};
    // Preserve literal matching for an ordinary join. Two identical strings
    // cannot stand for the same observation if the columns prove opposite dates.
    const [lt,rt]=[a,b].map(p=>p.audit.summary.time);
    if(!shift&&lt&&rt){
      const li=request.left.indexOf(lt.column),ri=request.right.indexOf(rt.column);
      if(li!==ri)return {...res,reason:'两侧时间列的位置不对应，先核对连接键。'};
      if(li>=0&&lt.requestedGrain&&rt.requestedGrain&&lt.requestedGrain!==rt.requestedGrain)
        return {...res,reason:'两侧要求的时间频率不同，先明确如何汇总或映射。'};
    }
    const dayAt=!shift&&lt?.dayOrder&&rt?.dayOrder&&lt.dayOrder!==rt.dayOrder?request.left.indexOf(lt.column):-1;
    const opposite=dayAt>=0&&request.right[dayAt]===rt.column;
    const offGrainKeys=(part,keys)=>part.audit.offGrain&&keys.includes(part.audit.summary.time.column);
    const dayNote=(opposite?'两侧日月顺序不同，已排除同文异日的键。':'')+
      (offGrainKeys(a,request.left)||offGrainKeys(b,request.right)?
        ((lt?.requestedGrain||rt?.requestedGrain)==='day'?'日频时间键已排除非日粒度的记录。':'已排除时间粒度与目标频率不符的记录。'):'');
    const collect=(part,keys,side)=>{
      const refs=keys.map(k=>resolve(part.table.columns,k)),idx=refs.map(f=>f.at);
      if(refs.some(f=>f.match!=='exact')||unique(idx).length!==idx.length)return null;
      const counts=new Map();let missing=0;
      const checkGrain=offGrainKeys(part,keys);
      const identify=k=>{
        const row=part.table.rows[k];
        if(!shift){
          if(checkGrain&&part.audit.offGrain.has(k))return null;
          const id=valuesKey(row,idx),day=opposite&&yearLastDay(row[idx[dayAt]]);
          return id&&day?id+day[part.audit.summary.time.dayOrder]:id;
        }
        const values=idx.map(i=>row[i]),t=shiftStamp(values[shift.position],shift.unit,side==='left'?shift.by:0,part.audit.summary.time.dayOrder);
        if(t==null||!values.every(present))return null;
        values[shift.position]=t;
        const key=JSON.stringify(values);
        return key.length<=2048?key:null;
      };
      for(const k of part.audit.eligible){
        const id=identify(k);
        if(id==null)missing++;else countBy(counts,id);
      }
      // Different spellings of one month can collide only after period
      // normalization. Count before removing observations with null values.
      if(part.strict){
        const all=new Map();
        for(const k of part.audit.positions){const key=identify(k);if(key!==null)countBy(all,key)}
        for(const key of counts.keys())if(all.get(key)!==1)counts.delete(key);
      }
      return {counts,missing};
    };
    const one=collect(a,request.left,'left'),two=collect(b,request.right,'right');
    if(!one||!two)return {...res,reason:'连接列需要完整原名。'};
    let common=0,oneToOne=0,manyToMany=0,leftMany=0,rightMany=0;
    for(const [k,n]of one.counts){
      const m=two.counts.get(k);if(!m)continue;
      common++;
      if(n===1&&m===1)oneToOne++;
      else if(n>1&&m>1)manyToMany++;
      else if(n>1)leftMany++;else rightMany++;
    }
    const duplicates=[a,b].map(p=>p.audit.summary.keys?.duplicateRows??null);
    const strict=part=>({...part,strict:true,audit:{...part.audit,eligible:part.audit.complete}});
    let uniqueIntersection=null;
    if(!projected&&!summary&&a.audit.complete&&b.audit.complete){
      const u=collect(strict(a),request.left,'left'),v=collect(strict(b),request.right,'right');
      uniqueIntersection=0;
      for(const [k,n]of u.counts)if(n===1&&v.counts.get(k)===1)uniqueIntersection++;
    }
    return {...res,common,oneToOne,manyToMany,leftMany,rightMany,duplicates,uniqueIntersection,distinct:[one.counts.size,two.counts.size],missing:[one.missing,two.missing],partial:a.table.partial||b.table.partial,
      note:projected?'未用完整原键（'+omitted+'）。交集只表示所选列的重合，不能确认同一观察对象。':summary?'包含合计标记，无法核定明细对应数。':shift?'只按公历期差移动左侧时间键。其他键原值对照，缺期不补位。未核实体、发布时间或单位是否相符。':dayNote+'按必需字段合格行的原键文本求交，原表重复键可能影响一对一关系。未核实体、单位或时间定义是否相同。'};
  }
  return {audit,join,date,outside,resolve,present,number};
})();
