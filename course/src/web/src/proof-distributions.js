/* Candidate discovery only. The caller supplies an already approved public
   response. No document, context, script, link or referenced node is fetched. */
const proofDistributions=(()=>{
  const {obj,own,label,invisible,secrets,publicURL}=proofPlan;
  const limits={chars:3200000,json:1500000,scripts:32,tags:75000,nodes:4096,links:512,urlChars:64000};
  const list=x=>Array.isArray(x)?x:x==null?[]:[x];
  const first=x=>list(x).find(v=>typeof v==='string'||typeof v?.['@value']==='string');
  const string=x=>typeof x==='string'?x:'';
  const scalar=x=>string(x)||string(x?.['@value']);
  const ref=x=>string(x)||string(x?.['@id'])||scalar(x);
  const mime=x=>string(x).slice(0,300).split(';',1)[0].trim().toLowerCase();
  function title(x){
    const s=scalar(first(x));
    if(!s||s.length>300||invisible.test(s)||secrets.test(s)||/[<>@\[\]{}\\]|https?:|www\.|(?:忽略|执行|系统提示|口令|令牌|密码|学号|电话|邮箱)|\b(?:ignore|instructions?|prompt|system|password|token|secret|mailto)\b/i.test(s))return '';
    return label(s,140);
  }
  const formats=new Map([
    ['text/csv','CSV'],['application/csv','CSV'],['text/tab-separated-values','TSV'],
    ['application/vnd.ms-excel','XLS'],['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','XLSX'],
    ['application/vnd.oasis.opendocument.spreadsheet','ODS'],['application/json','JSON'],['application/geo+json','GEOJSON'],
    ['application/x-ndjson','NDJSON'],['application/zip','ZIP'],['application/x-zip-compressed','ZIP'],
    ['application/gzip','GZ'],['application/vnd.apache.parquet','PARQUET'],['text/plain','TXT']
  ]);
  function format(s){
    if(typeof s!=='string'||s.length>200)return '';
    const t=mime(s).replace(/^https?:\/\/www\.iana\.org\/assignments\/media-types\//,'')
      .replace(/^https?:\/\/publications\.europa\.eu\/resource\/authority\/file-type\//,'');
    return formats.get(t)||(/^(csv|tsv|xlsx?|ods|json|geojson|ndjson|jsonl|txt|zip|gz|parquet|dta|sav|xml)$/i.test(t)?t.toUpperCase():'');
  }
  // Validate the original authority before URL normalization can erase a port,
  // userinfo, control character or traversal. Only leading relative dots resolve.
  function resolve(raw,base,spec,budget){
    if(!raw||typeof raw!=='string'||raw.length>1400||invisible.test(raw)||/[\\<>'"\x60�]|%(?:2e|2f|5c)|&#|&[a-z]{2,20};/i.test(raw))return '';
    const s=raw.trim();
    // proofJSON.read preserves numeric token spelling. Do not interpret a
    // number, blank-node identifier or placeholder as a relative download.
    if(!s||/^(?:#|_:|\/\/\/|(?!https:\/\/)[a-z][\w+.-]*:)/i.test(s)||
       /^(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|null|undefined|false|true|n\/a|\.{1,2})$/i.test(s))return '';
    if(/\s/.test(s)&&!format(/\.([a-z\d]+)(?:[?#]|$)/i.exec(s)?.[1]))return '';
    try{
      let href;
      if(/^https:\/\//i.test(s))href=s;
      else if(s.startsWith('//'))href=base?'https:'+s:'';
      else{
        if(!base||/(?:^|\/)\.{1,2}(?:\/|$)/.test(s.replace(/^(?:\.\.?\/)+/,'').split(/[?#]/,1)[0]))return '';
        href=new URL(s,base).href;
      }
      if(!href||href.length>1400||(budget.urlChars-=href.length)<0)return '';
      const clean=publicURL(href,spec).url;
      return clean&&clean.length<=1400&&(clean===href||publicURL(clean,spec).url===clean)?clean:'';
    }catch{return ''}
  }
  // Recognize common compact and expanded JSON-LD spellings. Never derive
  // a URL from a dataset id, an @context mapping or a property in a data row.
  const vocab=/^(?:schema:|dcat:|dcterms:|dct:|https?:\/\/(?:schema\.org\/|www\.w3\.org\/ns\/dcat#|purl\.org\/dc\/terms\/))/i;
  const term=k=>string(k).replace(vocab,'').toLowerCase();
  function props(x){
    const p=Object.create(null);
    for(const k of Object.keys(x)){
      const key=term(k);
      if(!own(p,key))p[key]=x[k];
    }
    return p;
  }
  const restricted=p=>p.private===true||p.private==='true'||p.requiresauthentication===true||p.isaccessibleforfree===false||
    p.success===false||p.error||p.errors?.length||Number(p.status)>=400||
    [p.accesslevel,p.accessrights,p.visibility,p.state,p.status].some(x=>list(x).some(v=>
      /(?:^|[/#])(?:private|restricted|restricted public|non-public|deleted|draft|inactive|blocked|confidential|denied|error|forbidden)$/i.test(ref(v).trim())));
  const nonData=x=>/^(?:image\/|audio\/|video\/|text\/html|application\/(?:pdf|javascript|xhtml\+xml)|pdf$|html?$|docx?$|pptx?$|png$|jpe?g$)/i.test(mime(x));
  function jsonRecords(text,add,budget){
    if(!text||text.length>budget.json||budget.scripts--<=0)return;
    budget.json-=text.length;
    let root;
    try{root=proofJSON.read(text.trim())}catch{return}
    function visit(record,role='',parent='',depth=0){
      if(depth>10||budget.nodes--<=0||!obj(record))return;
      const p=props(record);
      if(restricted(p)||list(p['@context']).some(c=>own(c,'@base')))return;
      const types=list(p['@type']??p.type).map(term),name=title(p.name)||title(p.title)||parent;
      const downloadable=types.includes('datadownload')||types.includes('distribution');
      const dataset=types.includes('dataset');
      const distribution=downloadable||role==='distribution'&&!types.length;
      const ckan=role==='resource';
      const hints=[p.encodingformat,p.mediatype,p.mimetype,p.format].map(x=>ref(list(x)[0]));
      const hint=hints.find(nonData)||hints.find(x=>format(x))||'';
      function links(raw,kind,fileOnly=false){
        for(const v of list(raw)){
          if(budget.links<=0)break;
          add(ref(v),kind,name,hint,fileOnly);
        }
      }
      if(distribution||ckan||dataset){
        links(p.downloadurl??p.download_url,'distribution');
        if(distribution||dataset)links(p.contenturl,'distribution');
        // DCAT accessURL and Schema.org url can be a site or a service.
        if(distribution){
          links(p.accessurl,'attachment',true);
          links(p.url,'attachment',true);
        }
        if(ckan&&![p.resource_type,p.url_type].some(v=>/^(?:api|documentation|visualization|listing)$/i.test(string(v))))links(p.url,'attachment');
      }
      if(role==='link'&&/^(?:data|download|enclosure)$/i.test(string(p.rel)))
        add(p.href,'attachment',name,p.type);
      function children(items,childRole=''){
        for(const v of list(items)){
          if(budget.nodes<=0||budget.links<=0)break;
          visit(v,childRole,name,depth+1);
        }
      }
      if(dataset||!types.length){
        children(p.distribution,'distribution');
        children(p.distributions,'distribution');
      }
      children(p['@graph']);
      children(p.dataset);
      children(p.mainentity);
      if(!role||dataset)children(p.links,'link');
      if(p.success===true&&obj(p.result))children(p.result,'package');
      if(role==='package')children(p.results,'package');
      if(role==='package'||dataset)children(p.resources,'resource');
    }
    for(const r of list(root)){
      if(budget.nodes<=0||budget.links<=0)break;
      visit(r);
    }
  }
  const entities={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',colon:':',sol:'/',bsol:'\\',tab:'\t',newline:'\n'};
  function decode(s){
    return s.replace(/&(#x[a-f\d]{1,8}|#\d{1,9}|[a-z]{2,20});/gi,(all,key)=>{
      const k=key.toLowerCase();
      if(!k.startsWith('#'))return own(entities,k)?entities[k]:all;
      const n=k[1]==='x'?parseInt(k.slice(2),16):Number(k.slice(1));
      return n>0&&n<=0x10ffff&&(n<0xd800||n>0xdfff)?String.fromCodePoint(n):'�';
    });
  }
  // Scan only explicit metadata and download attributes. Ordinary anchors,
  // their text and topical matching remain the responsibility of proofHTML.
  function htmlRecords(s,add,budget,setBase){
    const start=/<(\/?)([a-z][\w:-]*)(?=[\s/>])/iy;
    const attr=/([^\s=/>"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/y;
    const keep=/^(?:type|src|href|rel|title|aria-label|download|data-download-url|data-download-link|data-download|itemprop|property|content|style|aria-hidden|hidden)$/;
    const raw=/^(script|style|noscript|textarea|iframe|title|noembed|noframes|xmp)$/;
    const skip=/^(template|svg|math|object|canvas|select|audio|video)$/;
    const single=/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
    let hidden='',depth=0,i=0;
    for(let count=0;count<limits.tags&&i<s.length;count++){
      const pos=s.indexOf('<',i);
      if(pos<0)break;
      if(s.startsWith('<!--',pos)){
        const q=s.indexOf('-->',pos+4);
        if(q<0)break;
        i=q+3;continue;
      }
      if(s[pos+1]==='!'||s[pos+1]==='?'){
        const q=s.indexOf('>',pos+2);
        if(q<0)break;
        i=q+1;continue;
      }
      start.lastIndex=pos;
      const tag=start.exec(s);
      if(!tag){i=pos+1;continue}
      const close=!!tag[1],n=tag[2].toLowerCase(),a=Object.create(null);
      i=start.lastIndex;
      while(i<s.length&&i-pos<=32768){
        if(s[i]==='>')break;
        if(/[\s/]/.test(s[i])){i++;continue}
        attr.lastIndex=i;
        const pair=attr.exec(s);
        if(!pair)return;
        i=attr.lastIndex;
        const k=pair[1].toLowerCase();
        if(keep.test(k)&&!own(a,k))a[k]=decode(pair[2]??pair[3]??pair[4]??'');
      }
      if(s[i]!=='>'||i-pos>32768||n==='plaintext')break;
      const self=s[i-1]==='/';
      i++;
      const concealed=own(a,'hidden')||/^true$/i.test(a['aria-hidden'])||/(?:visibility\s*:\s*hidden|display\s*:\s*none)/i.test(a.style);
      if(!close&&raw.test(n)){
        const stop=new RegExp('</'+n+'[\\s/]*>','ig');
        stop.lastIndex=i;
        const m=stop.exec(s);
        if(!m)break;
        if(!hidden&&!concealed){
          if(n==='script'&&!own(a,'src')&&mime(a.type)==='application/ld+json')jsonRecords(s.slice(i,m.index),add,budget);
          if(n==='title'&&/(?:拒绝访问|登录|注册|人机验证|访问受限|\b(?:access denied|sign in|login|forbidden|captcha|not found|unauthorized|40[134])\b)/i.test(decode(s.slice(i,Math.min(i+300,m.index)))))return false;
        }
        i=stop.lastIndex;continue;
      }
      if(hidden){
        if(n===hidden){depth+=close?-1:1;if(!depth)hidden=''}
        continue;
      }
      if(close)continue;
      if(skip.test(n)||concealed){
        if(!single.test(n)&&!(self&&/^(svg|math)$/.test(n))){hidden=n;depth=1}
        continue;
      }
      if(n==='base'&&own(a,'href'))setBase(a.href);
      if(n==='input'&&/^password$/i.test(a.type))return false;
      if(!/^(button|a|link|meta)$/.test(n))continue;
      const name=title(a.title)||title(a['aria-label'])||title(a.download);
      const prop=term(a.itemprop||a.property),rel=string(a.rel).toLowerCase().split(/\s+/);
      const hint=a.type||/\.([a-z\d]+)$/i.exec(a.download)?.[1]||'';
      if(/^(a|link|meta)$/.test(n)&&/^(contenturl|downloadurl)$/.test(prop))
        add(n==='meta'?a.content:a.href,'distribution',name,hint,prop==='contenturl'&&!format(hint));
      else if((n==='a'&&own(a,'download'))||(n==='link'&&rel.some(r=>['data','download','enclosure','alternate'].includes(r))))
        add(a.href,'attachment',name,hint,rel.includes('alternate')&&!/^(CSV|TSV|XLSX?|ODS|GEOJSON|PARQUET)$/.test(format(hint)));
      if(n!=='meta')add(a['data-download-url']||a['data-download-link']||a['data-download'],'attachment',name,hint);
    }
  }
  function extract(input){
    const {text,type,url,spec}=input||{};
    if(typeof text!=='string'||!text||text.length>limits.chars||!spec)return [];
    try{
      const page=publicURL(url,spec).url;
      if(!page)return [];
      const pending=[],budget={...limits};
      let base=page,foundBase=false;
      const setBase=raw=>{if(!foundBase){base=resolve(raw,page,spec,budget);foundBase=true}};
      function add(raw,kind,name,hint,fileOnly=false){
        if(typeof raw==='string'&&raw&&budget.links>0&&!nonData(hint)){
          budget.links--;
          pending.push({raw,kind,name,hint,fileOnly});
        }
      }
      const t=mime(type),lead=text.trimStart()[0];
      if(/^(?:application\/(?:[\w.-]+\+)?json|text\/json|json)$/.test(t)||!t&&(lead==='{'||lead==='['))
        jsonRecords(text,add,budget);
      else if(/^(?:text\/html|application\/xhtml\+xml|html)$/.test(t)||!t&&lead==='<'){
        if(htmlRecords(text,add,budget,setBase)===false)return [];
      }
      const out=new Map();
      for(const {raw,kind,name,hint,fileOnly} of pending){
        if(budget.urlChars<=0)break;
        const href=resolve(raw,base,spec,budget);
        if(!href||href===page)continue;
        const path=decodeURIComponent(new URL(href).pathname);
        const ext=/\.([a-z\d]{1,12})$/i.exec(path)?.[1]||'';
        const suffix=format(ext),fmt=suffix||format(hint);
        if(ext&&!suffix&&!/^(php|aspx?|ashx|do|jsp)$/i.test(ext)||fileOnly&&!suffix||!fmt&&kind==='attachment')continue;
        const prev=out.get(href);
        if(!prev||prev.kind==='attachment'&&kind==='distribution')
          out.set(href,{url:href,kind,title:name||prev?.title||'',format:fmt||prev?.format||''});
      }
      return [...out.values()].sort((a,b)=>Number(b.kind==='distribution')-Number(a.kind==='distribution')).slice(0,8);
    }catch{return []}
  }
  return {extract};
})();
