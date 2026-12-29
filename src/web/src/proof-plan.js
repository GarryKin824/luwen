/* A proposal cannot supply results, credentials, request headers, extra hops or an origin grant.
   This module, proof-files, proof-audit and proof-run ship unchanged to the terminal. */
const proofPlan=(()=>{
  const version='luwen.proof.1';
  const arr=x=>Array.isArray(x)?x:[];
  const obj=x=>x!=null&&typeof x==='object'&&!Array.isArray(x);
  const own=(x,k)=>obj(x)&&Object.hasOwn(x,k);
  const unique=xs=>[...new Set(xs)];
  const invisible=/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/;
  const secrets=/(?:\b(?:sk-|ak-|gh[oprsu]_|github_pat_|ms-|bearer\s+|eyJ)[a-z0-9_.-]{8}|(?:private|password|passwd|secret|api[_ .-]?key|access[_ .-]?token|token|authorization|cookie|sessionid|auth[_ .-]?key|signature|签名|口令|密钥|学号|手机号)\s*[:：=]|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b)/i;
  const str=(v,n=300)=>typeof v==='string'?v.replace(new RegExp(invisible.source,'g'),' ').replace(/\s+/g,' ').trim().slice(0,n):'';
  const label=(x,n=300)=>{
    const s=str(x,n);
    return !s||secrets.test(s)?'':s.replace(/(?:https?:\/\/|www\.)[^\s，。、；]+/gi,'[网址]').replace(/\b\d{11,}[Xx]?\b/g,'[编号]');
  };
  const field=x=>{
    if(obj(x))x=x.column||x.field||x.name;
    if(typeof x!=='string'||x.length>200||invisible.test(x)||secrets.test(x)||/(?:https?:|www\.)\/\//i.test(x))return '';
    return x.trim();
  };
  const scalar=x=>typeof x==='number'&&Number.isSafeInteger(x)?String(x):typeof x==='boolean'?String(x):typeof x==='string'?x:'';
  const norm=x=>String(x??'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
  const key=x=>norm(x).replace(/[ _./\\()（）\[\]·:：\-]+/g,'');
  // Rank by distinct exact field requirements. Subject terms are not columns.
  function schemaFit(names,check){
    const cols=new Set(names.map(norm));
    const primary=unique([...arr(check.values),...arr(check.numbers)].filter(k=>!arr(check.optional).includes(k)).map(norm));
    const align=unique([...arr(check.keys),check.time,...arr(check.where).map(f=>f?.column)].filter(Boolean).map(norm));
    const n=xs=>xs.filter(k=>cols.has(k)).length;
    return n(primary)*10000+n(align)*100+n(unique(arr(check.optional).map(norm)));
  }
  // No alternate spelling, guessed synonym or token similarity proves a quote.
  function quoted(text,check){
    const s=norm(text).slice(0,1000000);
    const hits=arr(check.anchors).filter(q=>s.includes(norm(q)));
    return hits.length?{cues:hits}:{};
  }
  const reject=(why='地址不符合公开试读要求')=>({safe:'',url:'',host:'',why});
  function publicURL(raw,spec){
    if(typeof raw!=='string'||!raw.trim())return reject('未提供公开地址');
    const s=raw.trim();
    if(s.length>2300||!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,18}(?:[/?#]|$)/i.test(s)||invisible.test(s)||/[\\<>`]/.test(s))return reject('只接受完整的 HTTPS 公开地址');
    let u,decoded;
    try{u=new URL(s);decoded=decodeURIComponent(s)}catch{return reject()}
    const host=u.hostname,trail=decoded.slice(8+host.length);
    if(u.port||u.username||u.password||invisible.test(decoded)||/[\u2028\u2029\\]|(?:^|\/)\.{1,2}(?:\/|[?#]|$)|%[a-f\d]{2}|(?:https?|ftp|file|javascript|data):\/|\/\/|(?:^|[?&;])(?:url|uri|proxy|callback|redirect(?:_uri)?|next|continue|webhook|jsonp|return|destination)=/i.test(trail))return reject();
    if(/(?:^|\.)xn--|(?:\.onion|\.local|\.localhost|\.internal|\.invalid|\.test|\.example|\.home|\.lan|\.arpa|\.nip\.io|\.sslip\.io|\.localtest\.me|\.localhost\.run)$/.test(host)||host.split('.').some(p=>!p||p.length>63||p.startsWith('-')||p.endsWith('-')))return reject();
    if(secrets.test(decoded)||secrets.test(decoded.replace(/\+/g,' '))||/[\[\{](?:[a-z]+_?)?(?:key|token|\w+_here|YOUR\w+)[\]\}]|(?:^|\/)(?:log(?:in|out)|signin|sso|account|oauth2?|auth|password|token|share|mail|admin|proxy|cgi-bin|register|submit|feedback|delete|unsubscribe|logout)(?:\/|[._?#-]|$)|(?:^|[?&;])(?:sig|key|auth|access(?:_key)?|pw|pwd|sid|session|jwt|email|contact|user|code_verifier|app_?key|ticket|app_?token|x-amz-[^&=]+|x-goog-[^&=]+)\s*=/i.test(trail))return reject('地址含身份信息、凭据或非公开操作');
    if(Array.from(u.searchParams.keys()).length>90||/[{}]/.test(decodeURIComponent(u.pathname))||/[<>]/.test(decodeURIComponent(u.pathname)))return reject();
    const safe=u.href;
    u.hash='';
    // Only publicly named institutions or explicitly registered public endpoints.
    // Expanding the address book never grants an HTTP request.
    const institutional=arr(spec.institutions).some(s=>host.endsWith('.'+s));
    if(/(?:^|\.)(?:internal|localhost|intra(?:net)?|local|vpn|webvpn|mail|sso|idp|auth|login|admin|portal-sso|dev|test|private)(?:\.|$)/.test(host))return reject();
    let ok=spec.hosts.includes(host)||institutional;
    if(host==='raw.githubusercontent.com')ok=ok&&spec.rawOwners.includes(u.pathname.split('/')[1]?.toLowerCase());
    if(host==='media.githubusercontent.com')ok=ok&&u.pathname.startsWith('/media/')&&spec.rawOwners.includes(u.pathname.split('/')[2]?.toLowerCase());
    if(host==='archive.org')ok=/^\/(?:advancedsearch\.php|metadata\/|services\/search\/|details\/|download\/)/.test(u.pathname);
    if(host==='api.worldbank.org')ok=/^\/v2\/(?:[a-z]{2,3}\/)?[a-z]/i.test(u.pathname);
    if(spec.soda.includes(host))ok=/^\/(?:resource\/|api\/(?:views|catalog)\/|d\/|[a-zA-Z0-9-]+\/)/.test(u.pathname);
    const read=ok&&!/\.(?:exe|dmg|apk|dll|ps1|com|bat|vbs|sh|pkg|msi|js|html?\.gz|iso|mp4|avif|svg|rar|bat|scr)(?:$|;)/i.test(u.pathname);
    // Independent of the model. Only ordinary, query-free data files and
    // non-profit collection records are eligible for a one-off manual check.
    // This never adds a site to the automatic list or grants a host permission.
    const staticFile=/\.(?:csv|tsv|xlsx|ods|pdf|zip|geojson|txt(?:\.utf-8)?|(?:csv|tsv|txt|json|geojson)\.gz)$/i.test(u.pathname);
    const collection=/\.(?:org(?:\.[a-z]{2})?|museum)$/i.test(host)&&(
      /^\/api\/(?:v\d+\/)?(?:objects|items|records|collections|works|datasets|artworks|specimens|resources|documents)\/[a-z0-9_-]+$/i.test(u.pathname)||
      /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:collections?|objects?|artworks?|specimens?|records?|archives?|items?|works?|documents?|exhibitions?)\/(?:[a-z0-9_-]{1,60}\/){0,3}[a-z0-9_-]{1,60}\.html?$/i.test(u.pathname));
    const manual=!ok&&!u.search&&u.href.length<=1100&&!spec.hosts.includes(host)&&!spec.soda.includes(host)&&
      !/(?:^|\.)(?:example|example\.com|example\.org|example\.net|githubusercontent\.com|github\.com|localhost|localdomain|onion|home|corp|internal|invalid|test|arpa|lan)$/i.test(host)&&
      !/(?:^|\/)(?:create|update|write|payment|remove|confirm|upload|edit|run|publish|connect|track|activate|action|callback|reset|subscribe|send|export-token)(?:\/|[._?-]|$)/i.test(trail)&&
      !/[;=\\@]|(?:^|\/)(?:[A-Za-z0-9_-]{64,})(?:\/|[.]|$)/.test(trail)&&(staticFile||collection)?u.href:'';
    if(manual)return {safe,host,url:'',manual,why:'未列入常用来源，仅在勾选后访问本次地址'};
    return {safe,host,url:read?u.href:'',why:read?'':'不自动访问该地址，可手动核对公开入口'};
  }
  // Take only an explicit calendar date. Download and reference dates
  // cannot establish publication time, even if the URL contains a date.
  function calendarDay(input){
    const f=/^([1-9]\d{3})[-./年](\d{1,2})[-./月](\d{1,2})日?(?:[T ](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:[.]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.exec(str(input,70));
    if(!f)return '';
    const d=new Date(Date.UTC(+f[1],+f[2]-1,+f[3]));
    if(d.getUTCFullYear()!==+f[1]||d.getUTCMonth()+1!==+f[2]||d.getUTCDate()!==+f[3])return '';
    return d.toISOString().slice(0,10);
  }
  // Compare the two literal Gregorian dates. Neither locale nor the requested
  // interval is evidence of which component comes first in a source column.
  function yearLastDay(input){
    const parts=typeof input==='string'&&/^(\d{1,2})([-./])(\d{1,2})\2([1-9]\d{3})$/.exec(input.trim());
    if(!parts)return null;
    const [,a,separator,b,year]=parts;
    return {separator,DMY:calendarDay(year+'-'+b+'-'+a),MDY:calendarDay(year+'-'+a+'-'+b)};
  }
  function addDayOrder(order,day){
    if(!day||!!day.DMY===!!day.MDY)return order;
    const next=day.DMY?'DMY':'MDY';
    return order&&order!==next?'mixed':next;
  }
  function decode(input){
    if(obj(input))return input;
    if(typeof input!=='string'||input.length>85000)throw Error('请提供一份可读取的核验清单。');
    let s=input.trim().replace(/^\uFEFF/,'').replace(/^```(?:json)?\s*|\s*```$/gi,'');
    const a=s.indexOf('{'),b=s.lastIndexOf('}');
    if(a>=0&&b>a)try{const value=JSON.parse(s.slice(a,b+1));if(obj(value))return value}catch{}
    throw Error('没有读到核验清单。原方案仍在，可重试或导入样本。');
  }
  // A historical buoy filename specifies both a station and a year. A link
  // to a different station cannot be repaired by filtering its value column.
  function stationArchive(c){
    const context=[c.source,...arr(c.covers)].join(' ');
    if(!/(?:\bNDBC\b|国家数据浮标中心)/i.test(context))return;
    const sites=unique(Array.from(context.matchAll(/(?:\bNDBC|浮标|站号|station)\s*(?:站号?|浮标)?\s*[:：#]?\s*(\d{5})(?!\d)|(?<!\d)(\d{5})\s*号?(?:浮标|站)/gi),m=>m[1]||m[2]));
    const bounds=[c.start,c.end].map(v=>Number(v?.slice(0,4)));
    for(const k of ['url','page']){
      if(!c[k])continue;
      const u=new URL(c[k]),station=/(?:^|\/)([a-z0-9]{5})h(\d{4})\.txt(?:\.gz)?$/i.exec(u.pathname);
      const id=station?.[1]||u.searchParams.get('station');
      const mismatch=/(?:^|\.)ndbc\.noaa\.gov$/.test(u.hostname)?
        id&&sites.length&&!sites.includes(id)||station&&(station[2]<bounds[0]||station[2]>bounds[1]):
        /(?:ghcn|gsod|land-based-station|reanalysis|era5|global_multiyear_wav)/i.test(u.pathname);
      if(mismatch){
        c[k]='';c.why='观测平台、站号或归档年份不符，请按目标站号和年份核对原始归档。';
        c.find=label(c.why+' '+c.find,550);
      }
    }
  }
  function normalize(v,i,needs,spec){
    if(!obj(v))return null;
    const issues=[];
    const sheet=typeof v.sheet==='string' && v.sheet.trim() && v.sheet.length<=200 &&
      !/[\x00-\x1f\x7f]/.test(v.sheet) && label(v.sheet,200)===v.sheet ? v.sheet:'';
    if(v.sheet!=null && v.sheet!=='' && !sheet)issues.push('工作表名无效，请填写可见的完整原名。');
    const columns=(list,max,what)=>{
      if(list==null||list==='')return [];
      let xs=arr(list).map(field);
      if(!Array.isArray(list)||xs.length>max||xs.some(s=>!s))issues.push(what+'需确认');
      return unique(xs.filter(Boolean)).slice(0,max);
    };
    const refs=unique(arr(v.for).map(n=>Number(n)).filter(n=>Number.isInteger(n)&&n>=1&&n<=needs.length));
    const values=columns(v.values??v.fields,24,'原字段');
    const numbers=columns(v.numbers||arr(v.values).filter(f=>f?.type==='number'),24,'数值列');
    const optional=columns(v.optional||arr(v.values).filter(f=>f?.optional===true),24,'可空列');
    const explicitTime=!!v.timeColumn,keys=columns(v.keys,8,'唯一键'),time=field(explicitTime?v.timeColumn:v.time);
    if((explicitTime||v.time)&&!time)issues.push('时间列需确认');
    const names=unique([...values,...numbers,...optional]).slice(0,32);
    if(names.length<unique([...values,...numbers,...optional]).length)issues.push('列数过多');
    // A range supplies its own evidence. An ambiguous endpoint can inherit
    // order only from a decisive endpoint written in the same format.
    const days=[v.start,v.end].map(yearLastDay),order=days.reduce(addDayOrder,'');
    const bound=(x,i)=>{
      const d=days[i];
      if(d){
        if(d.DMY&&d.MDY&&d.separator!==days[1-i]?.separator)return false;
        return d[order]||false;
      }
      return x==null||x===''?null:/^\d{4}(?:[-./]?\d{1,2}(?:[-./]?\d{1,2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?|[- ]?[QHS]\d)?$/i.test(scalar(x))?scalar(x):false;
    };
    const start=bound(v.start,0),end=bound(v.end,1);
    if(start===false||end===false)issues.push('起止时间需确认');
    const where=[];
    if(v.where!=null&&(!Array.isArray(v.where)||v.where.length>12))issues.push('筛选条件需确认');
    for(const f of arr(v.where).slice(0,12)){
      const column=field(f?.column),atoms=arr(f?.values).map(scalar);
      if(!column||!atoms.length||atoms.some(s=>!s||s.length>200||invisible.test(s)||secrets.test(s))||atoms.length>120){issues.push('筛选值需确认');continue}
      // The verifier supports membership only. Never turn "not in",
      // inequalities, range predicates or a malformed clause into equality.
      const op=norm(f.operator??f.op??'in');
      if(Object.keys(f).some(x=>!['column','values','op','operator'].includes(x))||
         (own(f,'op')&&own(f,'operator'))||(!(op==='in'||(atoms.length===1&&['eq','=','=='].includes(op))))){
        issues.push('筛选条件无法执行，请只列出要保留的原值。');continue;
      }
      where.push({column,values:unique(atoms)});
    }
    const ratios=[];
    for(const r of arr(v.ratios).slice(0,5)){
      const numerator=field(r?.numerator),denominator=field(r?.denominator);
      if(!numerator||!denominator||numerator===denominator||!['nonzero','positive'].includes(r?.rule))continue;
      if(![numerator,denominator].every(f=>names.includes(f)&&!optional.includes(f)))continue;
      if(!ratios.some(x=>x.numerator===numerator&&x.denominator===denominator&&x.rule===r.rule))
        ratios.push({numerator,denominator,rule:r.rule});
    }
    const anchors=unique(arr(v.anchors).map(x=>field(x)).filter(x=>x.length>=2&&x.length<=50)).slice(0,4);
    const main=publicURL(v.url,spec),page=publicURL(v.page,spec);
    const terms=unique(arr(v.terms).map(x=>label(x,80)).filter(x=>x.length>=2)).slice(0,16);
    const frequency=['year','quarter','month','day','other'].includes(v.frequency)?v.frequency:'';
    return {id:'S'+(i+1),for:refs,source:label(v.source,170)||main.host||page.host||'资料 '+(i+1),find:label(v.find,550),terms,anchors,
      url:main.safe,page:page.safe,why:main.why,...(sheet?{sheet}:{}),values:names,numbers,optional,keys,time,explicitTime,start:start||null,end:end||null,frequency,
      where,...(calendarDay(v.asOf)?{asOf:calendarDay(v.asOf)}:{}),...(ratios.length?{ratios}:{}),issues:unique(issues)};
  }
  // Offer compatible key shapes without inferring a lag or a common
  // population. Do not match different non-temporal identifiers by position.
  function pairOptions(plan){
    const valid=c=>c.url&&c.keys.length>0&&c.time&&c.keys.includes(c.time)&&
      ['year','quarter','month','day'].includes(c.frequency);
    const pairs=[];
    for(let i=0;i<plan.checks.length;i++)for(let j=i+1;j<plan.checks.length;j++){
      const l=plan.checks[i],r=plan.checks[j];
      if(!valid(l)||!valid(r)||l.frequency!==r.frequency||l.keys.length!==r.keys.length)continue;
      const keys=l.keys.filter(k=>k!==l.time);
      if(!keys.every(k=>r.keys.includes(k)&&k!==r.time))continue;
      pairs.push({a:i+1,b:j+1,left:[...keys,l.time],right:[...keys,r.time],unit:l.frequency});
    }
    return pairs;
  }
  function withPair(plan,id,by){
    const option=pairOptions(plan)[id];
    if(!Number.isSafeInteger(id)||!option||!Number.isSafeInteger(by)||Math.abs(by)>3660)throw Error('请核对来源和公历期差。');
    const {a,b,left,right,unit}=option;
    const joins=plan.joins.filter(j=>!(j.a===a&&j.b===b||j.a===b&&j.b===a));
    if(joins.length>=8)throw Error('一次最多核对 8 组关联。');
    joins.push({a,b,left,right,shift:{unit,by,position:left.length-1}});
    return {...plan,joins};
  }
  function plan(input,spec){
    const x=decode(input),legacy=arr(x.needs).slice(0,18).map(v=>label(v,450)),needs=[];
    if(!Array.isArray(x.checks)||x.checks.length<1||x.checks.length>8||!x.checks.every(obj))throw Error('需要 1 至 8 个来源。可重试或导入样本。');
    // Bind each measurement where its publication is declared. Numeric
    // references in older input remain visible only as unverified hints.
    const remember=v=>{
      if(!v)return 0;
      const prior=needs.indexOf(v);
      if(prior>=0)return prior+1;
      if(needs.length>=56)return 0;
      needs.push(v);return needs.length;
    };
    const checks=x.checks.map((c,i)=>{
      const row=normalize(c,i,legacy,spec);
      const covers=unique((typeof c.covers==='string'?[c.covers]:arr(c.covers)).slice(0,6)
        .map(t=>label(t,320)).filter(t=>t&&!/^(?:[sSnN#]?\d+|第?\d+项)$/.test(t)));
      if(own(c,'covers')){
        row.covers=covers;row.for=covers.map(remember).filter(Boolean);
        row.binding=covers.length?'inline':'absent';
      }else{
        row.for=row.for.map(n=>remember(legacy[n-1])).filter(Boolean);
        row.binding=row.for.length?'indexed':'absent';
      }
      stationArchive(row);
      return row;
    }),joins=[];
    for(const term of legacy)remember(term);
    for(const term of arr(x.unresolved).slice(0,18))remember(label(term,320));
    const index=v=>/^(?:S)?[1-8]$/.test(String(v))?Number(String(v).replace(/^S/,''))-1:-1;
    for(const j of arr(x.joins).slice(0,8)){
      const a=index(j?.a),b=index(j?.b);
      const left=arr(j?.left).map(field),right=arr(j?.right).map(field);
      if(!checks[a]||!checks[b]||a===b&&!own(j,"shift")||!left.length||left.length>6||left.length!==right.length||!left.every(Boolean)||!right.every(Boolean)||unique(left).length!==left.length||unique(right).length!==right.length)continue;
      const item={a:a+1,b:b+1,left,right};
      if(own(j,'shift')){
        const q=j.shift,at=left.indexOf(checks[a].time);
        const valid=obj(q)&&Object.keys(q).every(k=>k==='by'||k==='unit')&&Number.isSafeInteger(q.by)&&Math.abs(q.by)<=3660&&
          ['year','quarter','month','day'].includes(q.unit)&&(a!==b||q.by!==0)&&at>=0&&right.indexOf(checks[b].time)===at&&
          [checks[a],checks[b]].every(c=>c.time&&c.frequency===q.unit&&c.keys.includes(c.time))&&
          (a!==b||left.every((v,i)=>v===right[i]));
        if(!valid)item.shiftError='错期核对要求两侧明确相同频率、原始时间键、对应位置和整数期数。';
        else item.shift={by:q.by,unit:q.unit,position:at};
      }
      joins.push(item);
    }
    const reviewNote=label(x.reviewNote,1150);
    return {version,needs,checks,joins,stop:label(x.stop,510),...(reviewNote?{reviewNote}:{})};
  }
  return {version,arr,obj,own,unique,calendarDay,yearLastDay,addDayOrder,invisible,secrets,str,label,field,scalar,norm,key,schemaFit,quoted,publicURL,decode,plan,pairOptions,withPair};
})();
