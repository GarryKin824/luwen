/* Public responses are parsed as data. Preserve identifier spelling, reject
   repeated JSON keys and ambiguous nested paths, and cap work on sparse cubes. */
const proofJSON=(()=>{
  const {arr,obj,own,field,label,norm,unique}=proofPlan;
  const limit=8388608;
  const fail=m=>{throw Error(m||'返回的 JSON 结构无法核实。')};
  const text=v=>v==null?'':typeof v==='string'||['number','boolean'].includes(typeof v)?String(v):'';
  const count=x=>/^\d{1,14}$/.test(text(x))?Number(x):null;
  function read(s){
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
    function item(depth){
      if(++nodes>1650000||depth>48)fail('JSON 嵌套或记录过多，请收窄筛选范围。');
      space();const c=s[i];
      if(c==='"')return str();
      if(c==='{'||c==='['){
        ++i;space();const list=c==='[',value=list?[]:Object.create(null),end=list?']':'}';
        if(s[i]===end){i++;return value}
        for(;;){
          space();
          if(list)value.push(item(depth+1));
          else{
            const k=str();space();
            if(Object.hasOwn(value,k))fail('同一条记录里出现重名字段，无法据此判断唯一性。');
            if(s[i++]!==':')fail();value[k]=item(depth+1);
          }
          space();if(s[i]===end){i++;return value}
          if(s[i++]!==',')fail();
        }
      }
      primitive.lastIndex=i;
      const token=primitive.exec(s)?.[0];if(!token)fail();
      i=primitive.lastIndex;
      return token==='null'?null:token==='true'?true:token==='false'?false:token;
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
  function pagination(x,meta,n){
    const sets=[x,x?.meta,x?.meta?.pagination,x?.pagination,x?.paging,x?.page,x?.responseHeader,meta,meta?.pagination,meta?.meta];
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
    if(result.size&&result.size<=n&&result.total==null&&result.pages!==1&&x?.endOfRecords!==true)result.partial=true;
    return result;
  }
  const short=(v,n=180)=>label(text(v),n);
  const titleOf=x=>short(x?.name||x?.title||x?.label||x?.description||x?.metadata?.title||x?.attributes?.titles?.[0]?.title);
  function flat(o){
    const raw=Object.create(null);
    function walk(x,parent,depth){
      for(const [key,val] of Object.entries(x)){
        const col=parent?parent+'.'+key:key;
        if(obj(val)&&depth<6){walk(val,col,depth+1);continue}
        if(own(raw,col))fail('展开记录时有重名列，请另存需要的列。');
        if(!obj(val)&&!Array.isArray(val))raw[col]=text(val);
        else if(Array.isArray(val)&&val.length<=128&&val.every(v=>!obj(v)&&!Array.isArray(v)))raw[col+'[]']=val.length?JSON.stringify(val):'';
      }
    }
    walk(o,'',0);return raw;
  }
  function records(xs,config={}){
    if(!xs.length)return {kind:'empty',format:'JSON',...config,columns:[],rows:[]};
    const series=[],names=new Set();
    let cut=false;
    for(const x of xs){
      if(!obj(x))fail('记录格式不一致，请核对原始产品。');
      const row=flat(x);
      for(const k of Object.keys(row)){names.add(k);if(names.size>550)fail('返回列过多，请只选择必要列。')}
      if((series.length+1)*names.size>1500000||series.length>=80000){cut=true;break}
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
  function sdmx(x){
    const set=(x.data?.dataSets||x.dataSets)?.[0];
    const dims=x.data?.structures?.[0]?.dimensions||x.structure?.dimensions;
    if(!set||!dims||!(obj(set.series)||obj(set.observations)))return null;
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
    if(/(?:^|\.)(?:datasets?|packages?|resources?|collections?)$/i.test(path)||/\/(?:api\/catalog|metadata|datasets?\/search|package_search|datasets?\/list|data\/list)(?:\/|$)/i.test(u.pathname))return 'index';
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
  // Honor only machine-readable missing-value annotations scoped to
  // the chosen table. No guessed sentinel values, no fuzzy column aliases.
  function declaredMissing(meta){
    const fields=Array.isArray(meta?.fields)?meta.fields:arr(meta?.columns);
    const codes=new Map();
    for(const f of fields.slice(0,550)){
      if(!obj(f))continue;
      const name=field(f.fieldName||f.name||f.id);
      if(!name)continue;
      const items=[];
      for(const k of ['missingValue','missingValues','missing_value','missing_values','_FillValue','noDataValue']){
        if(own(f,k))for(const v of (Array.isArray(f[k])?f[k]:[f[k]]).slice(0,64))
          if(['string','number'].includes(typeof v)&&String(v).length<=100)items.push(String(v));
      }
      if(items.length)codes.set(name,new Set(items));
    }
    return codes.size?{missingCodes:codes}:{};
  }
  function parse(raw,url,check,partial=false){
    let x;
    if(partial)throw Error('JSON 下载不完整，请缩小请求或改用分页面板。');
    try{x=read(raw)}catch(e){
      if(!raw.includes('\n')||raw.length>limit||!/^\s*\{/.test(raw))throw e;
      const lines=raw.split(/\r?\n/).filter(s=>s.trim());
      if(lines.length<2||lines.length>80000||!lines.every(s=>s.trim().startsWith('{')&&s.trim().endsWith('}')))throw e;
      x=lines.map(read);
    }
    if(obj(x)&&(x.error||x.errors?.length||x.success===false||count(x.status) >=400))throw Error('公开接口返回错误信息，请核对产品、筛选和访问条件。');
    if(obj(x?.dimension)&&own(x,'value')&&Array.isArray(x.id))return dimension(x);
    if(x?.data?.dataSets||x?.dataSets){const result=sdmx(x);if(result)return result}
    const dict=dictionary(x);if(dict)return dict;
    let xs=null,meta=null,path='',flags=[];
    if(Array.isArray(x)&&x.length===2&&obj(x[0])&&Array.isArray(x[1])&&('pages'in x[0]||'per_page'in x[0]||'page'in x[0])){xs=x[1];meta=x[0];path='[1]'}
    else if(Array.isArray(x)&&Array.isArray(x[0])&&x[0].every(k=>typeof k==='string')&&x.every(r=>Array.isArray(r)&&r.length===x[0].length)){
      return {kind:x.length>1?'rows':'empty',format:'JSON 表格',columns:x[0],rows:x.slice(1,80001).map(r=>r.map(text)),partial:x.length>80001};
    }else if(Array.isArray(x))xs=x;
    else if(Array.isArray(x?.features)){
      xs=x.features.map(f=>({...f?.properties,...f?.attributes,...(f.id!=null&&!own(f.properties,'id')?{id:f.id}:{}),...(obj(f.geometry)?{'geometry.type':f.geometry.type||'geometry'}:{})}));
      path='features';meta=x;flags.push('展开要素属性，几何类型不能证明坐标精度或空间关系。');
    }else if(obj(x)){
      // Prefer explicit record groups to metadata. Never pick a sibling just
      // because its first three records happen to be less sparse.
      const skip=/^(meta|_meta|metadata|page|pagination|paging|fields|columns|schema|attributes_info|facets|aggregations|stats|summary|links|tags|license|units|errors|warnings|descriptions|parameters|dimensions|structure|category|legend)$/i;
      const group=/^(data|records|result|results|docs|rows|observations|features|dataRows|observation|measurements|values|points)$/i;
      const list=/^(items|entries|list|dataset|objects|series)$/i;
      const candidates=[];
      function visit(item,p,d){
        if(d>4||!obj(item)||candidates.length>90)return;
        const parallel=[];
        for(const [k,v]of Object.entries(item)){
          if(skip.test(k))continue;
          const name=p?p+'.'+k:k,priority=group.test(k)?200:list.test(k)?100:0;
          if(Array.isArray(v)){
            const headers=Array.isArray(item.fields)?item.fields:Array.isArray(item.columns)?item.columns:[];
            if(priority&&headers.length&&((!v.length||Array.isArray(v[0]))&&v.every(row=>Array.isArray(row)&&row.length===headers.length))){
              candidates.push({matrix:true,headers:headers.map(f=>field(f?.fieldName||f?.name||f?.id||f)),xs:v,path:name,meta:item,rank:proofPlan.schemaFit(headers.map(f=>field(f?.fieldName||f?.name||f?.id||f)),check)*10+priority-d});continue;
            }
            if(v.length&&obj(v[0])){
              const hits=rankKeys(v,check);
              candidates.push({xs:v,path:name,meta:item,rank:priority+hits*10-d,untyped:!priority&&!hits});
            }else if(v.length&&v.every(r=>r==null||typeof r!=='object'))parallel.push(k);
            else if(!v.length&&priority)candidates.push({xs:v,path:name,meta:item,rank:priority-d});
          }else if(obj(v))visit(v,name,d+1);
        }
        if(parallel.length>=2&&parallel.some(k=>['time','date','year','timestamp'].includes(norm(k))||k===check.time)&&parallel.every(k=>item[k].length===item[parallel[0]].length)){
          candidates.push({item,path:p,parallel,rank:200+proofPlan.schemaFit(parallel,check)*10-d});
        }
      }
      visit(x,'',0);
      const forecast=/(?:^|[._-])(?:forecasts?|predictions?|predicted|fitted|projections?|simulated|情景|预测|预报)(?:[._-]|$)/i;
      const observed=/(?:^|[._-])(?:observations?|observed|measurements?|actuals?|观测|实测)(?:[._-]|$)/i;
      const explicit=arr(check.terms).map(norm).filter(x=>forecast.test(x)||observed.test(x));
      const mixed=candidates.some(c=>forecast.test(c.path))&&candidates.some(c=>observed.test(c.path));
      if(mixed){
        const requested=explicit.some(t=>forecast.test(t))&&!explicit.some(t=>observed.test(t))?forecast:observed;
        for(const c of candidates)if(requested.test(c.path))c.rank+=1e8;
        flags.push('响应同时含观测与预测，未合并两组。请核对序列含义。');
      }
      const summaryPath=/(?:^|\.)(?:totals?|grand[_-]?totals?|sub[_-]?totals?|stat(?:istic)?s?|summar(?:y|ies)|aggregat(?:e|es|ion|ions)|rollups?|合计|汇总|总计|小计)(?:\.|$)/i;
      // A single summary row often matches more requested columns than an
      // empty detail group. Its presence cannot establish individual records.
      const totals=candidates.filter(c=>summaryPath.test(c.path));
      if(totals.length){
        const details=candidates.filter(c=>!summaryPath.test(c.path));
        if(!details.length)return {kind:'index',format:'JSON',columns:[],rows:[],aggregated:true,
          entries:totals.slice(0,7).map(c=>({title:short(c.path)})),flags:['仅找到汇总项，未取得明细。']};
        candidates.splice(0,candidates.length,...details);
        flags.push('旁列的汇总项未作为明细使用。');
      }
      candidates.sort((a,b)=>b.rank-a.rank);
      if(candidates.length){
        const best=candidates[0];
        if(best.untyped||candidates[1]?.rank===best.rank){
          return {kind:'index',format:'JSON',columns:[],rows:[],flags:['有多组记录或数据类型不明，需明确对应序列。'],
            entries:candidates.slice(0,7).map(c=>({title:short(c.path),fields:arr(c.parallel).slice(0,8)}))};
        }
        if(candidates.length>1)flags.push('只核对该响应中的一组记录。');
        if(forecast.test(best.path))flags.push('本次选中的是预测或拟合序列，不能替代实测。');
        if(best.matrix){
          const rows=best.xs,cols=best.headers,n=rows.length,cap=Math.min(80000,Math.floor(1450000/Math.max(cols.length,1)));
          const pg=pagination(x,best.meta,n);
          return {kind:n?'rows':'empty',format:'JSON 表格',...declaredMissing(best.meta),section:best.path,columns:cols,rows:rows.slice(0,cap).map(r=>r.map(text)),partial:n>cap||!!pg.partial,page:pg,flags};
        }
        if(best.parallel){
          const {item,path:p,parallel}=best,n=item[parallel[0]].length;
          const cap=Math.min(n,80000,Math.floor(1450000/parallel.length)),pg=pagination(x,item,n);
          return {kind:'rows',format:'JSON 并列序列',section:p,columns:parallel,rows:Array.from({length:cap},(_,i)=>parallel.map(k=>text(item[k][i]))),partial:n>cap||!!pg.partial,page:pg,
            units:parallel.filter(k=>typeof x[p+'_units']?.[k]==='string').map(k=>[k,short(x[p+'_units'][k],75)]),flags};
        }
        ({xs,path,meta}=best);
      }else if(x.message||x.errorCode||x.error_code||x.fault||x.problem)throw Error('接口只返回提示，未取得数据记录。');
      else if(Object.keys(x).length){
        const result=records([x],{kind:'object',format:'JSON 对象',title:titleOf(x)});
        result.flags=['单个对象，仅核对属性。'];return result;
      }
    }
    if(!xs||xs.some(r=>!obj(r)))return {kind:'index',format:'JSON',title:titleOf(x),columns:[],rows:[],flags:['未发现可逐行核对的记录，仅取得列表或说明。']};
    const info=pagination(x,meta,xs.length);
    const kind=classify(url,path);
    const published=proofPlan.calendarDay(meta?.datePublished||x?.datePublished||x?.metadata?.datePublished);
    const updated=proofPlan.calendarDay(meta?.lastupdated||meta?.dateModified||x?.dateModified||x?.metadata?.dateModified);
    return records(xs,{...declaredMissing(meta),...(published?{published}:{}),...(updated?{updated}:{}),kind:xs.length?kind:'empty',format:'JSON',section:path,title:titleOf(x),page:info,partial:!!info.partial,flags,
      ...(kind==='index'?{entries:lookup(xs)}:{})});
  }
  return {parse,read,records,count};
})();
