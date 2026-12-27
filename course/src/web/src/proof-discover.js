/* Resolve only public, publisher-specific identifiers after the unconstrained
   first draft. A catalog row can support a name or schema, not data access. */
const proofDiscover=(()=>{
  const {arr,unique,norm,label,publicURL}=proofPlan;
  const contains=(s,a)=>{
    if(!a)return false;
    if(s===a)return true;
    if(a.length<3||!s.includes(a))return false;
    if(/[\u3400-\u9fff]/.test(a))return true;
    return new RegExp('(?:^|[^a-z0-9_])'+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:$|[^a-z0-9_])').test(s);
  };
  const bundle=(db,verifySpec,campus={},official=[])=>({books:db.books,tables:db.tables,aliases:db.aliases,kinds:verifySpec.kinds,campus,official});
  const institution=c=>c.url?new URL(c.url).hostname:'';
  function match(c,catalog){
    const matches=[],campus=arr(catalog.campus?.[c.id]);
    if(!catalog.books)return {id:c.id,matches,campus};
    const author=norm(c.source),host=institution(c),names=norm([author,...c.terms].join(' '));
    const codes=norm([c.source,...c.terms,c.url].join(' '));
    const descriptors=unique(c.terms.map(norm).filter(x=>x.length>=(/[\u3400-\u9fff]/.test(x)?3:5)));
    const columns=new Set(unique([...c.values,c.time,...c.keys,...c.where.map(f=>f.column)].map(norm).filter(Boolean)));
    const raw=unique([...c.terms,...c.values].map(norm).filter(x=>x.length>=(/[\u3400-\u9fff]/.test(x)?2:4)));
    const terms=new Set(raw);
    const bounds=[Number(c.start?.slice(0,4)),Number(c.end?.slice(0,4))];
    const when=t=>!Number.isFinite(bounds[0])||!Number.isFinite(bounds[1])||t>=bounds[0]&&t<=bounds[1];
    const ranked=[];
    for(const t of catalog.tables){
      const aliases=unique([t.title,...arr(t.aliases),...arr(catalog.aliases[t.source])].map(norm));
      const exact=aliases.some(a=>contains(author,a));
      const named=exact||aliases.some(a=>contains(names,a));
      for(const book of arr(t.books)){
        const b=catalog.books[book],kind=catalog.kinds[book]||'field';
        if(!b?.fields)continue;
        let same=false;
        if(!named&&host)try{same=host===new URL(b.url).hostname&&!['raw.githubusercontent.com','www.github.com','github.com','www.stats.gov.cn'].includes(host)}catch{}
        if(!named&&!same)continue;
        for(const [code,title]of Object.entries(b.fields)){
          const k=norm(code),v=norm(title),translate=norm(b.translations?.[code]);
          const isIdentifier=['field','parameter','item','category'].includes(kind)?columns.has(k)||c.terms.some(v=>norm(v)===k):terms.has(k)||k.length>=4&&contains(codes,k);
          let score=isIdentifier?80:terms.has(v)||translate&&terms.has(translate)?60:0;
          if(!score&&['table','indicator'].includes(kind)){
            const overlaps=descriptors.filter(u=>!columns.has(u)&&(contains(v,u)||contains(translate,u)));
            if(overlaps.length)score=Math.min(36,overlaps.reduce((s,u)=>s+u.length,0));
          }
          if(!score||!named&&(!isIdentifier||k.length<6))continue;
          const year=book==='nbs'?Number(code.slice(0,4)):0;
          if(year&&!when(year)&&!when(year-1))continue;
          ranked.push({score:score+(exact?5:0),year,kind,book,source:t.title,code,title:label(title,180),url:book==='nbs'?b.url+code:b.url,asof:b.date||'',byCode:isIdentifier});
        }
      }
    }
    ranked.sort((a,b)=>b.score-a.score||b.year-a.year);
    const titles=new Set(),precise=new Set(ranked.filter(v=>v.byCode).map(v=>v.book));
    for(const r of ranked){
      const k=r.book+' '+r.code;
      if(titles.has(k)||precise.has(r.book)&&!r.byCode)continue;
      if(r.book==='nbs'&&matches.filter(x=>x.book==='nbs'&&norm(x.title).replace(/^[\d\- ]+/,'')===norm(r.title).replace(/^[\d\- ]+/,'')).length>=2)continue;
      const {score,year,...item}=r;
      titles.add(k);matches.push(item);
      if(matches.length>=6)break;
    }
    if(/(?:stats\.gov\.cn|国家统计局|国民经济和社会发展统计公报)/i.test(host+author)){
      const byTable=[];
      for(const rec of arr(catalog.official)){
        if(!when(Number(rec.period)))continue;
        const t=norm(rec.title);
        const u=raw.filter(x=>x.length>=3&&t.includes(x));
        const hits=raw.filter(x=>rec.columns.some(f=>norm(f)===x));
        if(!u.length||!hits.length&&Math.max(...u.map(v=>v.length))<4)continue;
        byTable.push({score:u.reduce((a,b)=>a+b.length,0)+hits.length*3,kind:'schema',book:'official',source:rec.source_title,code:String(rec.table_no),title:rec.title,
          url:rec.url,asof:rec.asof,columns:rec.columns,period:rec.period,units:rec.units,sha256:rec.sha256});
      }
      byTable.sort((a,b)=>b.score-a.score||Number(b.period)-Number(a.period));
      matches.unshift(...byTable.slice(0,3).map(({score,...r})=>r));
    }
    return {id:c.id,matches:matches.slice(0,7),campus};
  }
  const pack=(plan,catalog)=>plan.checks.map(c=>match(c,catalog));
  function routes(c,spec,index){
    const result=[],lookup=arr(index).find(r=>r.id===c.id);
    const add=(url,role,note)=>{const u=publicURL(url,spec);if(u.url&&u.url!==c.url&&u.url!==c.page&&!result.some(x=>x.url===u.url))result.push({role,url:u.url,note})};
    const raw=c.url||c.page;
    let u;if(raw)try{u=new URL(raw)}catch{}
    const host=u?.hostname||'',path=u?.pathname||'';
    const from=c.start?.slice(0,4),to=c.end?.slice(0,4);
    if(spec.soda.includes(host)){
      const id=path.match(/(?:^|\/)([0-9a-z]{4}-[a-z0-9]{4})(?:$|[./])/i)?.[1];
      if(id){
        if(!path.includes('/api/views/'))add(u.origin+'/api/views/'+id+'.json','schema','同一数据集的字段目录');
        if(!path.includes('/resource/')||u.searchParams.has('$select'))add(u.origin+'/resource/'+id+'.csv?$limit=200','sample','同表前 200 行，用来核列，不沿用筛选');
      }else if(c.terms[0])add('https://api.us.socrata.com/api/catalog/v1?search_context='+host+'&limit=4&q='+encodeURIComponent(c.terms[0]),'schema','在该发布方目录内检索');
    }
    if(['api.worldbank.org','data.worldbank.org','databank.worldbank.org'].includes(host)||!u&&arr(lookup?.matches).some(v=>v.book==='wb'&&v.byCode)){
      const id=path.match(/\/indicators?\/([a-z0-9._-]+(?:;[a-z0-9._-]+)*)\/?$/i)?.[1]||arr(lookup?.matches).find(v=>v.book==='wb'&&v.byCode)?.code;
      if(id&&/^[A-Z][A-Z\d_-]*(?:\.[A-Z0-9_-]+)+(?:;[A-Z0-9_.-]+){0,5}$/.test(id)){
        const range=from&&to&&Number(to)>=Number(from)&&+to- +from<30?'&date='+from+':'+to:'&mrnev=2';
        if(!/\/(?:country|countries)\//.test(path))add('https://api.worldbank.org/v2/country/all/indicator/'+id+'?source=2&format=json&per_page=8000'+range,'sample','按指标代码核对发展指标原始观测，包含汇总地区');
        const code=id.split(';')[0];
        if(path.includes('/country/')||host!=='api.worldbank.org'||id.includes(';'))add('https://api.worldbank.org/v2/indicator/'+code+'?source=2&format=json','schema','先核对一项指标的官方定义');
      }
    }
    if(host==='ec.europa.eu'||arr(lookup?.matches).some(v=>v.book==='eurostat'&&v.byCode)){
      const id=path.match(/\/data\/(?:[a-z]+,)?([a-z0-9_]{3,44})(?:[,/]|$)/i)?.[1]||arr(lookup?.matches).find(v=>v.book==='eurostat'&&v.byCode)?.code;
      if(id&&/^[a-z0-9_]{3,44}$/i.test(id)&&!path.includes('/statistics/1.0/')){
        const sample=new URL('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/'+id);
        sample.searchParams.set('format','JSON');sample.searchParams.set('lang','EN');
        const valid=c.where.filter(v=>/^[a-z_]{1,30}$/i.test(v.column)&&v.values.length<=20&&v.values.every(k=>/^[a-zA-Z0-9_.+-]{1,36}$/i.test(k)));
        for(const f of valid)for(const v of f.values)sample.searchParams.append(f.column,v);
        if(from&&to&&Number(to)>=Number(from)&&+to- +from<25&&valid.length>=2){
          sample.searchParams.set('sinceTimePeriod',from);sample.searchParams.set('untilTimePeriod',to);
        }else sample.searchParams.set('lastTimePeriod','1');
        add(sample.href,'sample','同代码统计接口，按可用维度复核口径');
      }
    }
    if(host==='ourworldindata.org'){
      const slug=path.match(/^\/grapher\/([a-z0-9-]+)(?:\.csv|\.metadata\.json)?\/?$/i)?.[1];
      if(slug){
        if(!path.endsWith('.csv'))add('https://ourworldindata.org/grapher/'+slug+'.csv','sample','按同一图表代码读取数据');
        add('https://ourworldindata.org/grapher/'+slug+'.metadata.json','schema','图表的指标与来源说明');
      }
    }
    if(host==='fred.stlouisfed.org'){
      const code=path.match(/^\/series\/([a-z0-9_-]+)$/i)?.[1];
      if(code)add(u.origin+'/graph/fredgraph.csv?id='+code,'sample','同一序列的 CSV 记录');
    }
    if(host==='raw.githubusercontent.com'&&path.split('/').length>=5&&/\.(?:csv|tsv|json|geojson)$/i.test(path))add('https://media.githubusercontent.com/media'+path,'sample','同仓库的大文件入口，限量试读');
    if(['www.openml.org','api.openml.org'].includes(host)){
      const id=path.match(/\/(?:data|d)\/(\d+)\/?$/)?.[1];
      if(id)add('https://www.openml.org/api/v1/json/data/features/'+id,'schema','同一数据集的字段与版本');
    }
    return result;
  }
  return {bundle,match,pack,routes};
})();
