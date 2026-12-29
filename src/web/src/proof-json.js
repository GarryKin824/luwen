/* Public responses are parsed as data. Preserve identifier spelling, reject
   repeated JSON keys and ambiguous nested paths, and cap work on sparse cubes. */
const proofJSON=(()=>{
  const {arr,obj,own,field,label,norm,unique}=proofPlan;
  const limit=8388608;
  const fail=m=>{throw Error(m||'返回的 JSON 结构无法核实。')};
  const text=v=>v==null?'':typeof v==='string'||['number','boolean'].includes(typeof v)?String(v):'';
  const count=x=>/^\d{1,14}$/.test(text(x))?Number(x):null;
  // Keep the spelling of every scalar. When a response may declare numeric
  // sentinels, also record which cells were actual JSON numbers, not strings.
  function markNumber(types,parent,k){
    if(!types||!parent)return;
    let keys=types.get(parent);
    if(!keys)types.set(parent,keys=new Set());
    keys.add(k);
  }
  function read(s,types){
    let i=0,nodes=0;
    const primitive=/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
    const space=()=>{while(i<s.length&&' \n\r\t'.includes(s[i]))i++};
    function str(){
      const at=i;if(s[i++]!=='"')fail();
      while(i<s.length){
        const c=s[i++];if(c==='\\'){++i;continue}
        if(c==='"'){try{return JSON.parse(s.slice(at,i))}catch{fail()}}
      }
      fail();
    }
    function item(depth,parent,key){
      if(++nodes>1650000||depth>48)fail('JSON 嵌套或记录过多，请收窄筛选范围。');
      space();const c=s[i];
      if(c==='"')return str();
      if(c==='{'||c==='['){
        ++i;space();const list=c==='[',value=list?[]:Object.create(null),end=list?']':'}';
        if(s[i]===end){i++;return value}
        for(;;){
          space();
          if(list)value.push(item(depth+1,value,value.length));
          else{
            const k=str();space();
            if(Object.hasOwn(value,k))fail('同一条记录里出现重名字段，无法据此判断唯一性。');
            if(s[i++]!==':')fail();value[k]=item(depth+1,value,k);
          }
          space();if(s[i]===end){i++;return value}
          if(s[i++]!==',')fail();
        }
      }
      primitive.lastIndex=i;
      const token=primitive.exec(s)?.[0];if(!token)fail();
      i=primitive.lastIndex;
      if(token==='null'||token==='true'||token==='false')return token==='null'?null:token==='true';
      markNumber(types,parent,key);
      return token;
    }
    const result=item(0);space();if(i!==s.length)fail();return result;
  }
  function page(x,n){
    if(!obj(x))return {};
    const o={};
    const asCount=x=>count(x)??(obj(x)?count(x.value):null);
    for(const [name,keys] of Object.entries({total:['total','total_count','totalCount','total_items','numFound','num_found','totalRecords','totalResults','nhits','recordsTotal','numberMatched','totalElements','@odata.count','total_rows','totalRows'],pages:['pages','totalPages','total_pages'],page:['page','currentPage','current_page'],size:['per_page','perPage','limit','pageSize','page_size'],offset:['offset','start']})){
      const values=unique(keys.map(k=>asCount(x[k])).filter(v=>v!=null));
      if(values.length)o[name]=values[0];
      if(values.length>1&&name==='total')o.conflict=true;
    }
    if(count(x.count)!=null)o.count=count(x.count);
    if(x.endOfRecords===false||x.has_more===true||x.hasMore===true||x.next||x.next_page||x['@odata.nextLink']||x.nextLink||x.nextPageToken||x.next_cursor||x.links?.next||
      x.truncated===true||x.exceededTransferLimit===true||o.pages>1||o.offset>0||o.page>1||o.total>n||o.count>n)o.partial=true;
    return o;
  }
  function pagination(scopes,n){
    const sets=scopes.flatMap(m=>[m,m.pagination,m.paging,m.page,m.responseHeader]);
    const seen=new Set(),result={};
    for(const item of sets){
      if(!obj(item)||seen.has(item))continue;
      seen.add(item);
      const facts=page(item,n);
      if(facts.total!=null&&result.total!=null&&facts.total!==result.total)result.conflict=true;
      Object.assign(result,facts);
    }
    if(result.total!=null&&result.total<n)result.conflict=true;
    if(result.conflict){delete result.total;result.partial=true}
    if(result.size&&result.size<=n&&result.total==null&&result.pages!==1&&!scopes.some(m=>m.endOfRecords===true))result.partial=true;
    return result;
  }
  const short=(v,n=180)=>label(text(v),n);
  const titleOf=x=>short(x?.name||x?.title||x?.label||x?.description||x?.metadata?.title||x?.attributes?.titles?.[0]?.title);
  function flat(o,missing,position,origins){
    const raw=Object.create(null),chain=[];
    function walk(x,parent,depth){
      for(const [key,val] of Object.entries(x)){
        if(!key.trim())fail('记录含空白属性名，无法核对展开路径。');
        const col=parent?parent+'.'+key:key;
        chain.push(key);
        if(obj(val)&&depth<6)walk(val,col,depth+1);
        else if(!obj(val)&&(!Array.isArray(val)||val.length<=128&&val.every(v=>!obj(v)&&!Array.isArray(v)))){
          const list=Array.isArray(val),output=list?col+'[]':col;
          if(own(raw,output))fail('展开记录时有重名列，请另存需要的列。');
          // Compare structural keys across all inspected records. A literal
          // "a.b" is distinct from a nested b, and "a[]" from an array a.
          if(origins){
            const prior=origins.get(output);
            if(!prior)origins.set(output,chain.slice());
            else if(prior.length!==chain.length||prior.some((part,i)=>part!==chain[i]))
              fail('不同记录的原始路径展开后重名，无法核定为同一列。');
          }
          raw[output]=list?(val.length?JSON.stringify(val):''):text(val);
          if(!list&&missing)missing(output,x,key,position);
        }
        chain.pop();
      }
    }
    walk(o,'',0);return raw;
  }
  function records(xs,config={},missing,origins=new Map()){
    if(!xs.length)return {kind:'empty',format:'JSON',...config,columns:[],rows:[]};
    const series=[],names=new Set();
    let cut=false;
    for(const x of xs){
      if(!obj(x))fail('记录格式不一致，请核对原始产品。');
      const row=flat(x,missing,series.length,origins);
      const added=Object.keys(row).filter(k=>!names.has(k));
      if(names.size+added.length>550)fail('返回列过多，请只选择必要列。');
      if((series.length+1)*(names.size+added.length)>1500000||series.length>=80000){cut=true;break}
      for(const k of added)names.add(k);
      series.push(row);
    }
    const columns=[...names];
    if(!columns.length)return {kind:'empty',format:'JSON',...config,columns,rows:[]};
    const data={kind:'rows',format:'JSON',...config,columns,rows:series.map(row=>columns.map(c=>row[c]??''))};
    if(cut){data.partial=true;data.flags=[...(data.flags||[]),'已限制本次核对的记录数。']}
    return data;
  }
  function dimension(x){
    const sizes=arr(x.size).map(count),ids=arr(x.id).map(field);
    if(!ids.length||sizes.length!==ids.length||ids.length>30||ids.some(v=>!v)||sizes.some(v=>v===null))fail();
    const axes=[],legend=[];
    for(let d=0;d<ids.length;++d){
      const axis=x.dimension[ids[d]],index=axis?.category?.index;
      const codes=[];
      if(sizes[d]===1&&index==null&&obj(axis?.category?.label))codes.push(...Object.keys(axis.category.label));
      else if(Array.isArray(index))codes.push(...index);
      else if(obj(index))for(const [code,p]of Object.entries(index)){
        const pos=count(p);if(pos==null||pos>=sizes[d]||codes[pos]!=null)fail();
        codes[pos]=code;
      }
      if(codes.length!==sizes[d]||!Array.from(codes).every(s=>typeof s==='string')||unique(codes).length!==codes.length)fail();
      axes.push(codes);
      legend.push({col:ids[d],name:short(axis.label||ids[d]),size:codes.length,entries:codes.slice(0,10).map(v=>[short(v,80),short(axis?.category?.label?.[v],120)])});
    }
    const size=sizes.reduce((p,n)=>p*n,1),cap=Math.min(80000,Math.floor(1450000/(ids.length+2)));
    if(!Number.isSafeInteger(size)||size<0)fail();
    const values=x.value,status=x.status;
    if(!(Array.isArray(values)||obj(values)))fail();
    if(Array.isArray(values)&&values.length!==size)fail('统计表维数与值个数不一致。');
    const filled=[];
    for(const k of Object.keys(values)){
      const n=count(k);if(n===null||String(n)!==k||n>=size)fail();
      if(text(values[k]).trim()!=='')filled.push(n);
    }
    // In a large sparse cube, absent coordinates are not scanned rows.
    const sparse=size>cap;
    const positions=sparse?filled.slice(0,cap):Array.from({length:size},(_,i)=>i);
    const rows=positions.map(k=>{
      let index=k;const row=[];
      for(let d=ids.length-1;d>=0;d--){row[d]=axes[d][index%sizes[d]];index=Math.floor(index/sizes[d])}
      row.push(text(values[k]));
      if(status)row.push(text(typeof status==='string'?status:status[k]));
      return row;
    });
    return {kind:rows.length?'rows':'empty',format:'JSON-stat',title:titleOf(x),updated:short(x.updated),columns:[...ids,'value',...(status?['status']:[])],legend,rows,
      cube:{size,filled:filled.length,missing:size-filled.length},partial:sparse,flags:[...(sparse?['大表仅展开部分有值坐标。']:[]),'value 与 status 是展开后的值和标志，维度按发布方顺序读取。']};
  }
  // Classify a container, never the names or values of measurement columns.
  // Token boundaries matter for e.g. summaryRows, field_stats and grand-total.
  function referenceRole(name){
    const words=norm(name.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2'))
      .replace(/[._\s-]+/g,' ').replace(/\b(grand|sub) totals?\b/g,'total').replace(/\broll ups?\b/g,'rollup');
    if(words==='json stat')return '';
    if(/(?:^| )(?:totals?|subtotals?|grandtotals?|summar(?:y|ies)|stat(?:istic)?s?|aggregat(?:ed?|es|ion|ions)|rollups?|footers?)(?:rows?|records?|data|results?|items?|list|table)?(?: |$)|合计|汇总|总计|小计|统计(?:摘要|信息|项|结果|量|表)|^统计$/.test(words))return 'summary';
    if(/(?:^| )(?:examples?|templates?|previews?|demos?|mocks?|illustrations?|sample|dummy|placeholders?)(?:data|rows?|records?|values?|responses?|payloads?|items?|results?)?(?: |$)|示例|样例|模板|预览|演示/.test(words))return 'example';
    if(/(?:^| )(?:meta(?:data)?|facets?|diagnostics?|schema|dictionary|definitions?|documentation|descriptions?|legends?)(?: |$)|元数据|数据字典|字段说明/.test(words))return 'metadata';
    return '';
  }
  const timeAxis=(k,time)=>['time','date','year','timestamp'].includes(norm(k))||k===time;
  // Read response controls only at the current envelope and its attached
  // headers. A failed neighbour must not affect a successful table.
  function envelopeRole(m,time,cube=false){
    if(!obj(m))return '';
    let role='',badCode=false;
    const messages=[];
    for(const h of [m,m.meta,m.metadata,m.responseHeader,m.header,m.pagination,m.paging,cube?null:m.status].filter(obj)){
      for(const k of Object.keys(h)){
        if(k.length>60)continue;
        const tag=proofPlan.key(k),v=h[k];
        if(tag==='status'&&cube&&h===m)continue; // JSON-stat observation flags
        if(Array.isArray(v)){
          if(v.length&&/^errors?$/.test(tag)){
            // An uncertainty vector can be named "error". A sibling schema
            // or records array of the same length does not make it a column.
            const vector=h===m&&v.every(cell=>cell==null||typeof cell!=='object')&&
              Object.keys(m).some(key=>key!==k&&timeAxis(key,time)&&Array.isArray(m[key])&&m[key].length===v.length);
            if(!vector)return 'error';
          }
          continue;
        }
        if(obj(v)){
          if(/^(?:errors?|fault|problem)$/.test(tag)&&Object.keys(v).length)return 'error';
          continue;
        }
        const s=norm(text(v).slice(0,600)),yes=/^(?:1|true|yes)$/.test(s);
        if(/^(?:success|successful|ok|issuccess|isok)$/.test(tag)&&/^(?:0|false|no|fail(?:ed)?|error)$/.test(s))return 'error';
        if(/^(?:errors?|err(?:or)?code|errormessage|errormsg|fault|problem|failed|failure|iserror|haserrors?)$/.test(tag)&&
           s&&!/^(?:0|false|none|null|no|no errors?|ok|success)$/.test(s))return 'error';
        if(/^(?:status|state|statuscode|httpstatus(?:code)?|httpcode|responsestatus|responsecode|resultcode|code)$/.test(tag)){
          if(/^(?:error|fail(?:ed|ure)?|denied|access[ _-]?denied|forbidden|unauthori[sz]ed|rejected|失败|错误|拒绝访问|未授权)$/.test(s))return 'error';
          if(/^(?:http(?:\/\d(?:\.\d)?)?\s+)?[45]\d\d\b/.test(s)&&(tag!=='code'||h===m.status))return 'error';
          if(s&&!/^(?:0+|2\d\d(?: ok)?|ok|success(?:ful)?|ready|active|published|complete[ds]?)$/.test(s))badCode=true;
          messages.push(s);
        }else if(/^(?:message|msg|errmsg|reason|detail|statustext|statusmessage|hint|notice|warning)$/.test(tag))messages.push(s);
        else if((h===m&&/^(?:role|kind|type)$/.test(tag))||/^(?:table|data|result|response|record|row|section)(?:role|kind|type)$/.test(tag))
          role=referenceRole(text(v).slice(0,120))||role;
        else if(yes&&/^(?:istotal|(?:is)?(?:summary|aggregate[ds]?|example|demo|preview|sample|mock))$/.test(tag))
          role=referenceRole(tag.replace(/^is/,''))||role;
      }
    }
    for(const message of messages){
      const s=message.replace(/[_-]+/g,' ');
      if(/\b(?:access denied|permission denied|unauthori[sz]ed|forbidden|not (?:authori[sz]ed|permitted)|insufficient (?:permissions?|privileges?)|(?:auth(?:entication)?|login|sign in|permission) required|too many requests|request failed)\b|无(?:访问)?权限|权限不足|拒绝访问|访问被拒|未授权|请先登录|请求失败/.test(s)||
         badCode&&/\b(?:error|fail(?:ed|ure)?|denied|blocked|rejected|invalid|expired|exceeded|unavailable|not found|bad request|sign in|log in|missing (?:api )?key)\b|错误|失败|拒绝|受限|无效|过期|超限|登录|未认证/.test(s))return 'error';
      if(/\b(?:demo|demonstration|sample|example|mock|preview|illustrative)\s+(?:only|data|records?|rows?|response|results?|payload|purposes only)\b|仅供演示|(?:示例|样例|演示|预览)数据/.test(s)||
         badCode&&/\b(?:demo|demonstration|samples?|examples?|mock|preview|illustrative)\b|示例|样例|演示|预览/.test(s))role='example';
    }
    return role;
  }
  function reference(role){
    if(role==='error')fail('公开接口返回错误信息，请核对产品、筛选和访问条件。');
    const note={summary:'仅找到汇总项，未取得明细。',example:'仅找到示例、预览或模板，未取得观测记录。',metadata:'仅取得元数据，未取得观测记录。'};
    return {kind:'index',format:'JSON',columns:[],rows:[],entries:[],aggregated:role==='summary',flags:[note[role]]};
  }
  function sdmx(x){
    const set=(x.data?.dataSets||x.dataSets)?.[0];
    const dims=x.data?.structures?.[0]?.dimensions||x.structure?.dimensions;
    if(!set||!dims||!(obj(set.series)||obj(set.observations)))return null;
    const role=(x.data?.dataSets&&envelopeRole(x.data))||envelopeRole(set);
    if(role)return reference(role);
    const series=arr(dims.series),obs=arr(dims.observation),columns=[...series,...obs].map(a=>field(a.id));
    if(!columns.length||columns.some(z=>!z)||columns.length>35)fail();
    columns.push('value');
    const rows=[],cap=Math.min(80000,Math.floor(1450000/columns.length));
    const expand=(code,ds)=>{
      if(!ds.length)return [];
      const ids=code.split(':').map(count);if(ids.length!==ds.length)fail();
      return ids.map((i,j)=>{const k=ds[j]?.values?.[i];if(!k||i==null)fail();return text(k.id||k.name)});
    };
    let total=0;
    for(const [ref,values] of Object.entries(set.series||{'':set})){
      const excluded=values!==set&&envelopeRole(values);
      if(excluded)return reference(excluded);
      const key=expand(ref,series);
      for(const [pos,value]of Object.entries(values.observations||{})){
        total++;if(rows.length>=cap)continue;
        rows.push([...key,...expand(pos,obs),text(Array.isArray(value)?value[0]:value)]);
      }
    }
    return {kind:rows.length?'rows':'empty',format:'SDMX-JSON',columns,rows,partial:total>cap||(x.data?.dataSets||x.dataSets).length>1,
      flags:['仅展开第一数据集的维度与观察值，未将附加属性作为测量值。']};
  }
  const wanted=check=>unique([...check.values,...check.keys,check.time,...check.terms].filter(Boolean).map(norm));
  function rankKeys(xs,check){
    const sample=xs.length<=64?xs:xs.slice(0,48).concat(xs.slice(-16));
    const found=new Set();
    for(const item of sample)if(obj(item))for(const k of Object.keys(flat(item)))found.add(k);
    return proofPlan.schemaFit([...found],check);
  }
  function dictionary(x){
    const features=x?.data_features?.feature;
    let cols=arr(x?.columns).filter(v=>obj(v)&&(v.fieldName||v.dataTypeName));
    if(!cols.length&&Array.isArray(features))cols=features;
    if(!cols.length&&obj(x?.variables))cols=Object.entries(x.variables).map(([name,v])=>({name,description:v?.label,dataTypeName:v?.predicateType}));
    if(!cols.length&&Array.isArray(x?.fields)&&x.fields.some(v=>v?.alias||v?.type))cols=x.fields;
    if(!cols.length||['rows','features','observations','data','records','results','values','items','docs'].some(k=>Array.isArray(x?.[k])||obj(x?.[k])&&['items','records','rows'].some(j=>Array.isArray(x[k][j]))))return null;
    const items=cols.map(c=>({column:field(c.fieldName||c.name||c.id),name:short(c.alias||c.name),type:short(c.dataTypeName||c.data_type||c.type),note:short(c.description||c.label,200)})).filter(c=>c.column);
    if(!items.length)return null;
    return {kind:'dictionary',format:'JSON',title:titleOf(x),updated:short(x.updatedAt||x.metadata?.updated),columns:items.map(t=>t.column),dictionary:items,rows:[]};
  }
  function classify(url,path){
    const u=new URL(url||'https://example.org');
    if(u.host==='api.worldbank.org'&&/\/indicator[s]?(?:\/|$)/i.test(u.pathname)&&!/\/(?:country|countries|economy)\//i.test(u.pathname))return 'index';
    if(u.host==='api.us.socrata.com'||u.host==='api.datacite.org'||u.host==='cmr.earthdata.nasa.gov'&&!u.pathname.includes('/granules'))return 'index';
    if(/(?:^|\.)(?:datasets?|packages?|resources?|collections?)$/i.test(path)||/(?:^|\.)(?:catalog(?:ue)?|directory)(?:\.|$)/i.test(path)||/\/(?:api\/catalog|metadata|datasets?\/search|package_search|datasets?\/list|data\/list)(?:\/|$)/i.test(u.pathname))return 'index';
    return 'rows';
  }
  function lookup(xs){
    return xs.slice(0,9).map(row=>{
      const r=row?.resource||row?.umm||row;
      const code=short(r?.id||r?.code||r?.doi||r?.ShortName||row?.meta?.['concept-id']||r?.identifier,100);
      const title=titleOf(r)||short(r?.EntryTitle||r?.LongName||r?.value);
      const unit=short(r?.unit||r?.Units,80);
      const note=short(r?.sourceNote||r?.description||r?.Abstract,220);
      return {code,title,unit,note,fields:arr(r?.columns_field_name).slice(0,30).map(field).filter(Boolean)};
    }).filter(q=>q.code||q.title);
  }
  const missingNames=['missingValue','missingValues','missing_value','missing_values','_FillValue','noDataValue'];
  // Exact finite decimal equivalence for JSON number tokens only. Never run a
  // long identifier through binary floating point or round it to a near value.
  function decimal(token){
    const neg=token[0]==='-',parts=(neg?token.slice(1):token).split(/[eE]/);
    const dot=parts[0].indexOf('.'),digits=parts[0].replace('.','');
    let begin=0,end=digits.length;
    while(begin<end&&digits[begin]==='0')begin++;
    if(begin===end)return '0';
    while(digits[end-1]==='0')end--;
    const exp=parts[1]||'0',power=exp.replace(/^[+-]?0*/,'')||'0';
    // Metadata tokens are bounded at 100 characters. Longer exponents cannot
    // match them even after shifting all digits in the response.
    if(power.length>110||end-begin>100)return null;
    const e=(exp[0]==='-'?-1n:1n)*BigInt(power)+BigInt((dot<0?digits.length:dot)-end);
    return (neg?'-':'')+digits.slice(begin,end)+'e'+e;
  }
  // Nearest explicit field declaration wins. Keep exact literal matching for
  // every code and restrict decimal equivalence to pairs of numeric tokens.
  function declaredMissing(scopes,types){
    const codes=new Map(),numbers=new Map(),rows=new Map();
    for(const m of scopes.flatMap(v=>[v,v.schema]).filter(obj)){
      for(const f of [...arr(m.fields).slice(0,550),...arr(m.columns).slice(0,550)]){
        if(!obj(f))continue;
        const name=field(f.fieldName||f.name||f.id);
        if(!name||codes.has(name))continue;
        const items=new Set(),numeric=new Set();
        for(const k of missingNames)if(own(f,k)){
          const many=Array.isArray(f[k]),parent=many?f[k]:f;
          for(const [i,v] of (many?f[k]:[f[k]]).slice(0,64).entries()){
            if(typeof v!=='string'||v.length>100)continue;
            items.add(v);
            if(types?.get(parent)?.has(many?i:k))numeric.add(decimal(v));
          }
        }
        if(items.size)codes.set(name,items);
        if(numeric.size)numbers.set(name,numeric);
      }
    }
    function match(col,parent,k,index){
      if(!numbers.has(col)||!types.get(parent)?.has(k))return;
      const v=parent[k];
      if(codes.get(col).has(v)||!numbers.get(col).has(decimal(v)))return;
      if(!rows.has(col))rows.set(col,new Set());
      rows.get(col).add(index);
    }
    return {codes,rows,match:numbers.size?match:null};
  }
  // All observation layouts share the same provenance policy. Only the selected
  // table and its ancestors may supply a dictionary, publication or page count.
  function selected(x,url,path,owners,n,types,flags,build,original){
    const scopes=unique(owners.filter(obj).flatMap(m=>[m,m.meta,m.metadata]).filter(obj));
    const day=keys=>scopes.flatMap(m=>keys.map(k=>proofPlan.calendarDay(m[k]))).find(Boolean);
    const published=day(['datePublished']),updated=day(['lastupdated','dateModified']);
    const page=pagination(scopes,n),missing=declaredMissing(scopes,types);
    const table=build(missing.match);
    table.section=path;
    table.title=titleOf(x);
    table.page=page;
    table.partial=!!(table.partial||page.partial);
    table.flags=[...flags,...(table.flags||[])];
    if(published)table.published=published;
    if(updated)table.updated=updated;
    if(table.kind==='rows'&&classify(url,path)==='index'){
      table.kind='index';
      table.entries=lookup(original||table.rows.slice(0,9).map(row=>Object.fromEntries(table.columns.map((k,i)=>[k,row[i]]))));
    }
    if(missing.codes.size)table.missingCodes=missing.codes;
    for(const [col,ix]of missing.rows){
      // records() may inspect one extra row before detecting the size cap.
      ix.delete(table.rows.length);
      if(!ix.size)missing.rows.delete(col);
    }
    if(missing.rows.size)table.missingNumberRows=missing.rows;
    return table;
  }
  // Paths describe the selected response only. They are never aliases for
  // filter, key or measurement resolution. No data value is used as a path.
  function sourcePaths(table,check,route,origins,roles,parallel=false){
    if(table.kind!=='rows'||!table.rows.length||!origins.size)return table;
    const safe=k=>typeof k==='string'&&k.length<=120&&field(k)===k&&label(k,120)===k&&
      /^[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u.test(k)&&!/^(?:__proto__|constructor|prototype|coordinates)$/i.test(k)&&
      !/(?:\d{8}|(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|密钥|密码|手机号|学号))/i.test(k);
    const omitted=()=>table.flags.push('原路径说明仅展示部分可唯一核实的列，未列出不代表缺列。');
    if(!route.every(safe)){omitted();return table}
    const prefix=route.join('.');
    if(!prefix&&!parallel)return table;
    const wants=new Set([...arr(check?.values),...arr(check?.numbers),...arr(check?.keys),check?.time,
      ...arr(check?.where).map(f=>f?.column)].filter(Boolean).map(norm));
    const paths=[],counts=new Map(),names=new Map();
    const count=(map,k)=>map.set(k,(map.get(k)||0)+1);
    for(const column of table.columns){
      count(names,norm(column));
      let parts=origins.get(column);
      if(!parts)continue;
      const role=roles?.get(parts[0]);
      if(role==='properties'||role==='attributes')parts=[role,...parts];
      else if(role==='geometry')parts=['geometry','type'];
      if(!parts.every(safe)||field(column)!==column)continue;
      const path=parallel?[...route,...parts].join('.')+'[]':prefix+'[].'+parts.join('.');
      if(path.length>200||label(path,200)!==path)continue;
      count(counts,norm(path));
      paths.push({path,column});
    }
    // Validate uniqueness before applying the output cap. Never shorten a
    // path, since distinct names can share an arbitrarily long prefix.
    const priority=p=>wants.has(norm(p.path))?2:wants.has(norm(p.column))?1:0;
    const out=[];let budget=1600;
    for(const p of paths.sort((a,b)=>priority(b)-priority(a))){
      if(out.length===16)break;
      // An actual literal column named like the expanded path takes priority.
      // Never present that same spelling as provenance for another column.
      if(counts.get(norm(p.path))!==1||names.get(norm(p.column))!==1||names.has(norm(p.path)))continue;
      const size=p.path.length+p.column.length;
      if(size>budget)continue;
      budget-=size;out.push(p);
    }
    if(out.length)table.sourcePaths=out;
    if(out.length<table.columns.length)omitted();
    return table;
  }
  // A feature id, a property and an attribute can share a leaf name. Keep
  // other columns usable, but never silently overwrite or mix their origins.
  function featureRows(features,types,flags){
    const roles=new Map(),blocked=new Set();
    function identify(k,role){
      if(roles.has(k)&&roles.get(k)!==role)blocked.add(k);
      else roles.set(k,role);
    }
    const xs=features.map(f=>{
      if(!obj(f))fail('要素记录格式不一致，无法核对属性路径。');
      const row=Object.create(null);
      function copy(k,source,raw,role){
        identify(k,role);
        if(blocked.has(k))return;
        row[k]=source[raw];
        if(types?.get(source)?.has(raw))markNumber(types,row,k);
      }
      for(const role of ['properties','attributes']){
        if(f[role]!=null&&!obj(f[role]))fail('要素属性并非字段对象，无法核对属性路径。');
        for(const k of Object.keys(f[role]||{}))copy(k,f[role],k,role);
      }
      if(own(f,'id'))copy('id',f,'id','feature');
      if(own(f.geometry,'type')&&typeof f.geometry.type==='string')copy('geometry.type',f.geometry,'type','geometry');
      for(const k of Object.keys(f))if(!['properties','attributes','geometry','id'].includes(k))identify(k,'other');
      return row;
    });
    if(blocked.size){
      // Removing an ambiguous id cannot leave a sole normalized alias ID
      // that would silently re-enter field matching as the disqualified key.
      const ambiguous=new Set([...blocked].map(norm)),removed=new Set(blocked);
      for(const row of xs)for(const k of Object.keys(row))if(ambiguous.has(norm(k))){delete row[k];removed.add(k)}
      flags.push('要素不同层级存在同名字段，已排除 '+removed.size+' 个无法唯一对应的属性名。');
    }
    return {xs,roles};
  }
  function rectangular(x,url,best,types,flags,check){
    const {parallel,item,headers,xs,path,owners}=best,columns=parallel||headers;
    const n=parallel?item[columns[0]].length:xs.length;
    const cap=Math.min(n,80000,Math.floor(1450000/Math.max(columns.length,1)));
    const result=selected(x,url,path,owners,n,types,flags,match=>{
      const rows=Array.from({length:cap},(_,i)=>columns.map((col,j)=>{
        const parent=parallel?item[col]:xs[i],key=parallel?i:j;
        if(match)match(col,parent,key,i);
        return text(parent[key]);
      }));
      const table={kind:n?'rows':'empty',format:parallel?'JSON 并列序列':'JSON 表格',columns,rows,partial:n>cap};
      if(parallel)table.units=parallel.filter(k=>typeof x[path+'_units']?.[k]==='string').map(k=>[k,short(x[path+'_units'][k],75)]);
      return table;
    });
    return parallel?sourcePaths(result,check,best.route,new Map(columns.map(k=>[k,[k]])),null,true):result;
  }
  function parse(raw,url,check,partial=false){
    let x;
    if(partial)throw Error('JSON 下载不完整，请缩小请求或改用分页面板。');
    const types=raw.includes('\\u')||missingNames.some(k=>raw.includes('"'+k+'"'))?new WeakMap():null;
    try{x=read(raw,types)}catch(e){
      if(!raw.includes('\n')||raw.length>limit||!/^\s*\{/.test(raw))throw e;
      const lines=raw.split(/\r?\n/).filter(s=>s.trim());
      if(lines.length<2||lines.length>80000||!lines.every(s=>s.trim().startsWith('{')&&s.trim().endsWith('}')))throw e;
      x=lines.map(line=>read(line,types));
    }
    const cube=obj(x?.dimension)&&own(x,'value')&&Array.isArray(x.id);
    const rootRole=envelopeRole(x,check.time,cube);
    if(rootRole==='metadata')return dictionary(x)||reference(rootRole);
    if(rootRole)return reference(rootRole);
    if(cube)return dimension(x);
    if(x?.data?.dataSets||x?.dataSets){const result=sdmx(x);if(result)return result}
    const dict=dictionary(x);
    let xs=null,owners=[x],path='',flags=[],route=[],roles;
    if(Array.isArray(x)&&x.length===2&&obj(x[0])&&Array.isArray(x[1])&&('pages'in x[0]||'per_page'in x[0]||'page'in x[0])){
      const role=envelopeRole(x[0]);if(role)return reference(role);
      xs=x[1];owners=[x[0]];path='[1]';
    }
    else if(Array.isArray(x)&&Array.isArray(x[0])&&x[0].every(k=>typeof k==='string')&&x.every(r=>Array.isArray(r)&&r.length===x[0].length)){
      return rectangular(x,url,{headers:x[0],xs:x.slice(1),path,owners},types,flags,check);
    }else if(Array.isArray(x))xs=x;
    else if(Array.isArray(x?.features)){
      ({xs,roles}=featureRows(x.features,types,flags));
      path='features';route=[path];flags.push('展开要素属性，几何类型不能证明坐标精度或空间关系。');
    }else if(obj(x)){
      // Prefer explicit record groups to metadata. Never pick a sibling just
      // because its first three records happen to be less sparse.
      const skip=/^(meta|_meta|metadata|page|pagination|paging|responseHeader|header|fields|columns|schema|attributes_info|facets|links|tags|license|units|errors|warnings|descriptions|parameters|dimensions|structure|category|legend|(?:data[_-]?)?dictionary|definitions|documentation|diagnostics|change[_-]?log)$/i;
      const group=/^(data|records|result|results|docs|rows|observations|features|dataRows|observation|measurements|values|points|details|detailRows|detailRecords)$/i;
      const list=/^(items|entries|list|dataset|objects|series)$/i;
      const candidates=[],excluded=new Set();
      function visit(item,p,d,parents=[],route=[]){
        if(d>4||!obj(item)||candidates.length>90)return;
        const role=d&&envelopeRole(item,check.time);
        if(role){excluded.add(role);return}
        const owners=[item,...parents];
        const headerSets=owners.flatMap(m=>[m,m.meta,m.metadata,m.schema,m.meta?.schema,m.metadata?.schema]).filter(obj)
          .flatMap(m=>[m.fields,m.columns]).filter(h=>Array.isArray(h)&&h.length);
        const parallel=[];
        for(const [k,v]of Object.entries(item)){
          if(skip.test(k)||dict&&d===0&&(k==='data_features'||k==='variables'))continue;
          if(!obj(v)&&!Array.isArray(v))continue;
          // Exclude reference containers before inspecting any record keys.
          // Scalar vectors (even "total" or "status") are columns, not tables.
          if(obj(v)||v.length&&typeof v[0]==='object'&&v[0]!==null){
            const role=referenceRole(k);
            if(role){excluded.add(role);continue}
          }
          const name=p?p+'.'+k:k,tag=proofPlan.key(k),priority=group.test(tag)?200:list.test(tag)?100:0;
          if(Array.isArray(v)){
            // A local dictionary may annotate one column without redefining
            // the matrix layout. Require a header for the full observed width.
            const headers=priority&&(!v.length||Array.isArray(v[0]))&&headerSets.find(h=>!v.length||h.length===v[0].length);
            if(headers&&v.every(row=>Array.isArray(row)&&row.length===headers.length)){
              const cols=headers.map(f=>field(f?.fieldName||f?.name||f?.id||f));
              candidates.push({matrix:true,headers:cols,xs:v,path:name,route:[...route,k],owners,rank:proofPlan.schemaFit(cols,check)*10+priority-d});continue;
            }
            if(v.length&&obj(v[0])){
              const hits=rankKeys(v,check);
              candidates.push({xs:v,path:name,route:[...route,k],owners,rank:priority+hits*10-d,untyped:!priority&&!hits});
            }else if(v.length&&v.every(r=>r==null||typeof r!=='object'))parallel.push(k);
            else if(!v.length&&priority)candidates.push({xs:v,path:name,route:[...route,k],owners,rank:priority-d});
          }else if(obj(v))visit(v,name,d+1,owners,[...route,k]);
        }
        if(parallel.length>=2&&parallel.some(k=>timeAxis(k,check.time))&&parallel.every(k=>item[k].length===item[parallel[0]].length)){
          candidates.push({item,path:p,route,owners,parallel,rank:200+proofPlan.schemaFit(parallel,check)*10-d});
        }
      }
      visit(x,'',0);
      if(!candidates.length&&dict)return dict;
      if(!candidates.length&&excluded.size)return reference(excluded.has('error')?'error':excluded.has('summary')?'summary':[...excluded][0]);
      if(excluded.has('example'))flags.push('示例、预览或模板未作为观测记录。');
      if(excluded.has('summary'))flags.push('旁列的汇总项未作为明细使用。');
      const forecast=/(?:^|[._-])(?:forecasts?|predictions?|predicted|fitted|projections?|simulated|情景|预测|预报)(?:[._-]|$)/i;
      const observed=/(?:^|[._-])(?:observations?|observed|measurements?|actuals?|观测|实测)(?:[._-]|$)/i;
      const explicit=arr(check.terms).map(norm).filter(x=>forecast.test(x)||observed.test(x));
      const mixed=candidates.some(c=>forecast.test(c.path))&&candidates.some(c=>observed.test(c.path));
      if(mixed){
        const requested=explicit.some(t=>forecast.test(t))&&!explicit.some(t=>observed.test(t))?forecast:observed;
        for(const c of candidates)if(requested.test(c.path))c.rank+=1e8;
        flags.push('响应同时含观测与预测，未合并两组。请核对序列含义。');
      }
      // A good schema fit alone cannot promote an unlabelled sibling above
      // an explicitly identified group. A shared "data" wrapper confers
      // no authority on arbitrary arrays nested beside its records.
      const named=new Set(candidates.filter(c=>{
        const key=proofPlan.key(c.route.at(-1));
        return c.parallel||observed.test(c.path)||forecast.test(c.path)||group.test(key)||list.test(key);
      }).map(c=>c.path));
      // Preserve collisions between dotted literal names and nested routes.
      const identified=candidates.filter(c=>named.has(c.path));
      // A catalog may contain lists of owners, grants, releases or approvals.
      // Shared keys (e.g. "id") cannot turn those lists into observations.
      // A named record collection still takes precedence over a dictionary.
      if(dict&&!identified.length)return dict;
      if(identified.length&&identified.length<candidates.length){
        candidates.splice(0,candidates.length,...identified);
        flags.push('另有用途未标明的记录组，仅按明示的明细组核对。');
      }
      candidates.sort((a,b)=>b.rank-a.rank);
      if(candidates.length){
        const best=candidates[0];
        if(best.untyped||candidates[1]?.rank===best.rank||candidates.slice(1).some(c=>c.path===best.path)){
          return {kind:'index',format:'JSON',columns:[],rows:[],flags:['有多组记录或数据类型不明，需明确对应序列。'],
            entries:candidates.slice(0,7).map(c=>({title:short(c.path),fields:arr(c.parallel).slice(0,8)}))};
        }
        if(candidates.length>1)flags.push('只核对该响应中的一组记录。');
        if(forecast.test(best.path))flags.push('本次选中的是预测或拟合序列，不能替代实测。');
        if(best.matrix||best.parallel)return rectangular(x,url,best,types,flags,check);
        ({xs,path,route,owners}=best);
      }else if(x.message||x.errorCode||x.error_code||x.fault||x.problem)throw Error('接口只返回提示，未取得数据记录。');
      else if(Object.keys(x).length){
        const result=records([x],{kind:'object',format:'JSON 对象',title:titleOf(x)});
        result.flags=['单个对象，仅核对属性。'];return result;
      }
    }
    if(!xs||xs.some(r=>!obj(r)))return {kind:'index',format:'JSON',title:titleOf(x),columns:[],rows:[],flags:['未发现可逐行核对的记录，仅取得列表或说明。']};
    const origins=new Map();
    const result=selected(x,url,path,owners,xs.length,types,flags,match=>records(xs,{},match,origins),xs);
    if(xs.length>result.rows.length&&result.kind==='rows'){
      result.flags.push('部分记录未展开，未核定完整路径对应。');return result;
    }
    return sourcePaths(result,check,route,origins,roles);
  }
  return {parse,read:s=>read(s),records,count};
})();
