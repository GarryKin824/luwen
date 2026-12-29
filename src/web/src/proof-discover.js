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
  const bundle=(db,verifySpec,campus={},official=[])=>({books:{...db.books,...verifySpec.supplementBooks},
    tables:[...db.tables,...arr(verifySpec.supplement)],surveys:verifySpec.surveys,aliases:db.aliases,kinds:verifySpec.kinds,campus,official,
    links:Object.fromEntries(arr(typeof DB!=='undefined'?DB.sources:[]).filter(x=>db.tables.some(t=>t.wave&&t.source===x.id)).map(x=>[x.id,x.url]))});
  const institution=c=>c.url?new URL(c.url).hostname:'';
  const material=c=>({kind:'data',source:c.source,name:c.source,lead:'',fields:[],page:c.page||c.url,
    scope:[...arr(c.terms),...arr(c.covers),c.start,c.end].join(' ')});
  const years=s=>unique(Array.from(s.matchAll(/(?<!\d)(?:19|20)\d{2}(?!\d)/g),m=>m[0]));
  // A publisher or a shared column code cannot select a survey round.
  function round(c,catalog){
    const identity=norm([c.source,...c.terms].join(' '));
    const product=arr(catalog.surveys).find(p=>new RegExp(p.match,'i').test(identity));
    if(!product)return;
    const candidates=years([identity,c.start,c.end,...arr(c.covers)].join(' '));
    const year=candidates.length===1?candidates[0]:'';
    const source=year&&!new RegExp(product.exclude,'i').test([identity,...arr(c.covers)].join(' '))?product.years[year]:'';
    return {product,source,year};
  }
  function publication(c,spec,catalog,needs){
    const wave=round(c,catalog);
    const addFind=note=>{if(note&&!c.find.includes(note))c.find=label([note,c.find].filter(Boolean).join(' '),550)};
    const page=(link,note)=>{
      const url=publicURL(link,spec).url;
      if(!url)return;
      if(!c.page&&url!==c.url){
        c.page=url;
        if(!c.url)c.why='已定位发布页，尚未核实原始字段和样本。';
      }
      if(url===c.page||url===c.url)addFind(note);
    };
    if(wave){
      const rec=arr(catalog.tables).find(t=>t.source===wave.source);
      const book=catalog.books?.[rec?.books?.[0]];
      for(const key of ['url','page']){
        const found=c[key]?.match(new RegExp(wave.product.urlYear,'i'));
        if(found&&wave.year&&wave.year!==found[1]){
          c[key]='';addFind('已排除与所需调查轮次不符的入口，请核对同轮次文件。');
        }
      }
      if(!rec){addFind('待核对调查轮次及问卷对象，先查同轮码本和题干。');return}
      const target=[...arr(c.covers),...c.terms,c.find].join(' ');
      const concepts=Object.entries(book?.concepts||{}).filter(([key])=>new RegExp(key,'i').test(target)).flatMap(([,codes])=>codes);
      const unsupported=code=>!Object.hasOwn(book?.fields||{},code)||concepts.length&&!concepts.includes(code)&&
        Object.values(book.concepts).some(codes=>codes.includes(code));
      const item=new RegExp(wave.product.item,'gi');
      const unchecked=s=>Array.from(s.matchAll(item)).some(m=>unsupported(m[0]));
      if(c.values.some(unchecked))c.issues.push('拟用题号尚未与同轮问卷及题义对齐，不能据此确认样本。');
      if([...c.terms,...c.anchors,...c.values,...arr(c.covers)].some(unchecked)){
        c.terms=c.terms.filter(s=>!unchecked(s));c.anchors=c.anchors.filter(s=>!unchecked(s));
        const revise=s=>s.replace(item,code=>unsupported(code)?'题号待核':code);
        if(c.covers)c.covers=c.covers.map((s,i)=>{
          const n=c.for[i]-1,revised=revise(s);
          if(needs?.[n]===s)needs[n]=revised;
          return revised;
        });
        c.find=revise(c.find);
        addFind('拟议题号缺少同轮码本依据或题义不符，请按变量含义核对原题和量表。');
      }
      page(rec.url||catalog.links?.[rec.source],rec.note);
      if(/(?:code[ -]?book|码本|编码手册)/i.test(c.source)&&book?.url&&!c.url&&!/(?:发布页|database|数据文件)/i.test(c.source)){
        const url=publicURL(book.url,spec).url;
        if(url){c.url=url;c.why=''}
      }
      if(c.url&&book?.url&&publicURL(c.url,spec).url===publicURL(book.url,spec).url)c.catalogURL=true;
      return;
    }
    const name=norm(c.source),terms=unique(c.terms).slice(0,5).join(' · ');
    if(/(?:^|[^a-z])cfpb\b|consumer financial protection bureau/i.test(name)&&/consent order|执法|同意令|enforcement|处罚/i.test([name,...c.terms].join(' ')))
      page('https://www.consumerfinance.gov/enforcement/actions/','在 CFPB 执法目录按案名和日期检索'+(terms?'（'+terms+'）':'')+'，进入案件页核对文书。');
    if(/厦门/.test(name)&&/统计公报|经济和社会发展公报/.test(name)&&typeof DB!=='undefined'){
      const periods=years([name,c.start,c.end,...arr(c.covers)].join(' '));
      const url=periods.length===1&&DB.local?.city?.visits?.links?.[periods[0]];
      if(url)page(url,'查阅'+periods[0]+'年厦门市统计公报原文。分区项目另查“各区经济”和修订注释，分别核对全市数与分区数。');
    }
  }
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
    const ranked=[],wave=round(c,catalog);
    const gate=typeof courseReview!=='undefined'&&courseReview.catalogGate?.(material(c));
    for(const t of catalog.tables){
      if(gate&&!gate.period(t))continue;
      if(wave&&t.source!==wave.source)continue;
      if(t.wave&&!wave&&(!bounds.every(Number.isFinite)||bounds[0]!==t.start||bounds[1]!==t.end))continue;
      if(t.start&&bounds[1]<t.start||t.end&&bounds[0]>t.end)continue;
      const aliases=unique([t.title,...arr(t.aliases),...arr(catalog.aliases[t.source])].map(norm)).filter(a=>!gate||gate.allows(t.source,a));
      const exact=wave?.source===t.source||aliases.some(a=>contains(author,a));
      const named=exact||aliases.some(a=>contains(names,a));
      for(const book of arr(t.books)){
        const b=catalog.books[book],kind=catalog.kinds[book]||'field';
        if(!b?.fields)continue;
        let same=false;
        if(!named&&host)try{same=host===new URL(b.url).hostname&&!['raw.githubusercontent.com','www.github.com','github.com','www.stats.gov.cn'].includes(host)}catch{}
        if(!named&&!same)continue;
        const conceptText=[...arr(c.covers),...c.terms,...c.values,c.find].join(' ');
        const concepts=Object.entries(b.concepts||{}).filter(([rule])=>new RegExp(rule,'i').test(conceptText)).flatMap(([,xs])=>xs);
        for(const [code,title]of Object.entries(b.fields)){
          const k=norm(code),v=norm(title),translate=norm(b.translations?.[code]);
          const isIdentifier=['field','parameter','item','category'].includes(kind)?columns.has(k)||c.terms.some(v=>norm(v)===k):terms.has(k)||k.length>=4&&contains(codes,k);
          if(concepts.length&&!concepts.includes(code)&&Object.values(b.concepts).some(xs=>xs.includes(code)))continue;
          let score=concepts.includes(code)?90:isIdentifier?80:terms.has(v)||translate&&terms.has(translate)?60:0;
          if(!score&&['table','indicator'].includes(kind)){
            const overlaps=descriptors.filter(u=>!columns.has(u)&&(contains(v,u)||contains(translate,u)));
            if(overlaps.length)score=Math.min(36,overlaps.reduce((s,u)=>s+u.length,0));
          }
          if(!score||!named&&(!isIdentifier||k.length<6))continue;
          const year=book==='nbs'?Number(code.slice(0,4)):0;
          if(year&&!when(year)&&!when(year-1))continue;
          const page=b.pages?.[code],url=book==='nbs'?b.url+code:b.url+(page?'#page='+page:'');
          ranked.push({score:score+(exact?5:0),year,kind,book,source:t.title,code,title:label(title,180)+(page?' · 码本第 '+page+' 页':''),url,asof:b.date||'',byCode:isIdentifier,...(page?{page}:{}),...(t.wave?{period:t.start}:{})});
        }
      }
    }
    ranked.sort((a,b)=>b.score-a.score||b.year-a.year);
    const titles=new Set(),precise=new Set(ranked.filter(v=>v.byCode).map(v=>v.book));
    for(const r of ranked){
      const k=r.book+' '+r.code;
      if(titles.has(k)||precise.has(r.book)&&!r.byCode&&r.score<90)continue;
      if(r.book==='nbs'&&matches.filter(x=>x.book==='nbs'&&norm(x.title).replace(/^[\d\- ]+/,'')===norm(r.title).replace(/^[\d\- ]+/,'')).length>=2)continue;
      const {score,year,...item}=r;
      titles.add(k);matches.push(item);
      if(matches.length>=6)break;
    }
    if(/(?:^|\.)stats\.gov\.cn$/i.test(host)||/国家统计局|中华人民共和国.{0,8}国民经济和社会发展统计公报/.test(author)){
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
  return {bundle,match,pack,routes,publication,material};
})();
