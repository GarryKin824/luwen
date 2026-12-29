/* Plan and evidence stay separate. Never interpret a model-supplied status or count. */
const sourceCheck=(()=>{
 const spec=DB.verifySpec,system=spec.prompt.join('\n');
 const arr=x=>Array.isArray(x)?x:[], obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const str=(x,n=500)=>typeof x==='string'?courseIntake.scrub(x).trim().slice(0,n):'';
 const norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
 const dedup=v=>[...new Set(v)];
 const atoms=(xs,n=160)=>dedup(arr(xs).map(x=>str(x,n)).filter(Boolean));
 const built=()=>DB.routing;
 function request(s){
   const clean=courseIntake.privateText;
   return JSON.stringify({brief:clean(s.sourceBrief||s.brief),direction:clean(s.direction||''),draft:clean(s.draft),...(s.feedback?{feedback:clean(s.feedback)}:{})});
 }
 function publicPage(x){
   if(typeof x!=='string'||x.length>500||!/^(https:\/\/)(?:[A-Za-z0-9-]+\.)+[a-zA-Z]{2,16}(?:\/[a-zA-Z0-9\-._~/]*)?$/.test(x))return '';
   if(/(?:^|\/)\.{1,2}(?:\/|$)|(?:sk-|ak-|ghp_|github_pat_|token|password|\/auth\/|secret|signin|api[_-]?key)/i.test(x))return '';
   const host=x.split('/')[2].toLowerCase();
   if(/(?:\.onion|\.local|\.localhost|\.internal|\.invalid|\.test|\.example|\.home|\.lan|\.arpa|\.nip\.io|\.sslip\.io|\.localtest\.me|\.localhost\.run)$/.test(host)||/(^|\.)xn--/.test(host))return '';
   return x;
 }
 const providers=['manual','wdi','grapher','socrata','file','fred'];
 function table(x){
   const get=(k,n=500)=>str(x[k],n), a={};
   for(const k of ['name','table','route','scope','grain','time','build','test','backup'])a[k]=get(k,1100);
   a.page=publicPage(x.page);
   a.download=publicPage(x.download);
   a.code=get('code',160);a.reader=providers.includes(x.reader)?x.reader:'manual';
   a.areas=atoms(x.areas).map(v=>v.toUpperCase()).filter(v=>/^[A-Z]{3}$/.test(v));
   a.keys=atoms(x.keys);
   a.fields=arr(x.fields).filter(obj).map(f=>({name:str(f.name),column:str(f.column,200),unit:str(f.unit),term:str(f.term,100),optional:f.optional===true,type:f.type==='number'?'number':'text'})).filter(f=>f.name||f.column);
   a.where=arr(x.where).filter(obj).map(c=>({column:str(c.column,200),values:atoms(c.values)}));
   for(const k of ['start','end'])a[k]=Number.isInteger(x[k])&&x[k]>=1000&&x[k]<=9999?x[k]:null;
   const bad=[];if((a.start===null)!==(a.end===null)||a.start!==null&&a.end-a.start>300||a.end!==null&&a.start>a.end||[x.start,x.end].some((v,i)=>v!=null&&[a.start,a.end][i]==null))bad.push('起止年份');
   if(!Array.isArray(x.fields)||!a.fields.length||a.fields.length!==arr(x.fields).length||a.fields.length>16||x.fields.some(f=>!['number','text'].includes(f.type)||f.column!=null&&str(f.column,200)!==f.column.trim?.()))bad.push('字段');
   if(x.keys!=null&&!Array.isArray(x.keys)||arr(x.keys).some(v=>str(v,160)!==v?.trim?.())||a.keys.length>4||a.keys.length!==arr(x.keys).length)bad.push('唯一键');
   if(x.areas!=null&&!Array.isArray(x.areas)||dedup(a.areas).length!==a.areas.length||a.areas.length>40||a.areas.length!==arr(x.areas).length)bad.push('经济体');
   if(x.where!=null&&!Array.isArray(x.where)||a.where.length>8||a.where.length!==arr(x.where).length||a.where.some((c,i)=>!c.column||c.column!==x.where[i].column?.trim?.()||!c.values.length||c.values.length>100||arr(x.where[i].values).length!==c.values.length||x.where[i].values.some((v,j)=>v?.trim?.()!==c.values[j])))bad.push('筛选');
   if(x.time!=null&&a.time!==x.time?.trim?.())bad.push('时间列');
   if(bad.length)a.blocked=bad.join('、')+'需要调整，暂不起算。';
   a.fields=a.fields.slice(0,16);a.areas=a.areas.slice(0,40);
   a.where=a.where.slice(0,8);a.keys=a.keys.slice(0,4);
   return a;
 }
 function read(v){
   const z=courseReview.decode(v),sources=arr(z.sources).filter(obj).map(table).filter(x=>x.table||x.name);
   if(!sources.length||sources.length>5||sources.length!==arr(z.sources).length)throw Error('未得到 1–5 项独立来源，原方案仍在。可手动添加材料。');
   return {version:spec.version,first:str(z.first,1200),join:str(z.join,1200),risk:str(z.risk,1200),sources};
 }
 function permitted(x){
   const url=publicPage(x),h=url.split('/')[2]?.toLowerCase();
   if(!url||!spec.hosts.includes(h)||!/\.(?:csv|tsv|json|geojson|xlsx)$/i.test(url))return false;
   return h!=='raw.githubusercontent.com'||spec.rawOwners.includes(url.split('/')[3]?.toLowerCase());
 }
 function endpoint(s){
   let url='',type='',base='',mode=s.reader;
   const id=s.code,scope=s.areas.join(';')||'all';
   if(s.blocked)return null;
   if(mode==='wdi'){
     const codes=dedup(s.fields.map(f=>f.column).filter(x=>/^[A-Z0-9]+(?:\.[A-Z0-9_]+){1,10}$/.test(x)&&x.length<90));
     if(!codes.length||codes.length>10)return null;
     const span=s.start?'&date='+s.start+':'+s.end:'';
     url='https://api.worldbank.org/v2/country/'+scope+'/indicator/'+codes.join(';')+'?source=2&format=json'+span+'&per_page=12000';
     type='wdi';
   }else if(mode==='socrata'){
     const [site,code,extra]=id.toLowerCase().split('/');
     if(!spec.soda.includes(site)||extra!==undefined)return null;
     if(!code){
       if(!s.table||s.table.length>128||/[\[\]@]/.test(s.table))return null;
       url='https://api.us.socrata.com/api/catalog/v1?search_context='+site+'&q='+encodeURIComponent(s.table)+'&limit=3';type='catalog';
     }else if(/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(code)){
       url='https://'+site+'/resource/'+code+'.csv?$limit=2000';type='csv';
     }
   }else if(mode==='grapher'&&/^[a-z0-9][a-z0-9._-]{1,139}$/.test(id)){
     url='https://ourworldindata.org/grapher/'+id+'.csv';type='csv';
   }else if(mode==='fred'&&/^[A-Za-z0-9_]{1,50}$/.test(id)){
     url='https://fred.stlouisfed.org/graph/fredgraph.csv?id='+id;type='csv';
   }else if(mode==='file'&&permitted(s.download)){
     url=s.download;type=url.split('.').pop().toLowerCase();
   }
   return url?{type,url,mode}:null;
 }
 const hasAlias=(n,a)=>{
   if(n===a&&n)return true;
   if(a.length<3||!n.includes(a))return false;
   if(/[\u3400-\u9fff]/u.test(a))return true;
   return new RegExp('(?:^|[^a-z0-9])'+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:$|[^a-z0-9])').test(n);
 };
 const materialIdentity=s=>({name:s.table,source:s.name,kind:'data',page:s.page,start:s.start,end:s.end,lead:'',fields:s.fields||[]});
 function sources(s){
   const db=built(),n=norm(s.name),t=norm(s.table),gate=courseReview.catalogGate(materialIdentity(s));
   const ranked=[];
   db.tables.forEach(item=>{
     if(!gate.period(item))return;
     let weight=0;
     if(s.reader==='wdi'&&item.source==='ext-world-bank-wdi')weight=10;
     for(const k of [item.source,item.title,...arr(item.aliases),...arr(db.aliases[item.source])]){
       const a=norm(k);
       if(!gate.allows(item.source,a))continue;
       if(a&&a===n||a&&a===t)weight=Math.max(weight,5);
       else if(hasAlias(n,a)||hasAlias(t,a))weight=Math.max(weight,2);
     }
     if(weight)ranked.push([weight,item]);
   });
   ranked.sort((a,b)=>b[0]-a[0]);
   return ranked.filter(a=>a[0]===ranked[0][0]).slice(0,3).map(x=>x[1]);
 }
 // Only a named product is searched. Never promote an unrelated same-name field.
 const compact=s=>norm(s).replace(/[\s_./\\()（）\[\]·:：\-]+/g,'');
 function catalog(s){
   const db=built(),ids=sources(s);
   const refs=ids.map(t=>({title:t.title,note:t.note||'',id:t.source,url:DB.sources.find(x=>x.id===t.source)?.url||''}));
   const tables=[];
   // A table title is evidence for the dataset only, never for its columns.
   const identity=norm([s.table,s.code,s.name].filter(Boolean).join(' '));
   for(const t of ids)for(const k of arr(t.books)){
     if(spec.kinds[k]!=='table')continue;
     const book=db.books[k];
     for(const [code,label]of Object.entries(book?.fields||{})){
       if(!hasAlias(identity,norm(code))&&!(label&&[norm(s.name),norm(s.table)].includes(norm(label))))continue;
       tables.push({kind:'table',title:t.title,book:k,code,label:label||'',url:k==='nbs'?book.url+code:book.url,asof:book.date||''});
       if(tables.length>=6)break;
     }
   }
   const fields=s.fields.map(f=>{
     const tokens=dedup([f.term,f.name,f.column].map(compact).filter(v=>v.length>=(/[\u3400-\u9fff]/.test(v)?2:4)));
     const best=[];
     for(const t of ids)for(const k of arr(t.books)){
       const book=db.books[k];if(!book?.fields||spec.kinds[k]==='table')continue;
       for(const [code,label]of Object.entries(book.fields)){
         const exact=!!f.column&&code===f.column;
         let score=exact?1000:0;
         if(!score){
           const x=compact(code),y=compact(label);
           for(const u of tokens){
             if(u===x||u===y)score=Math.max(score,800);
             else if((spec.kinds[k]||'field')==='field'&&/[\u3400-\u9fff]/u.test(u)&&y.includes(u))score=Math.max(score,100+Math.min(80,u.length));
           }
         }
         if(!score)continue;
         const kind=spec.kinds[k]||'field',entry={score,title:t.title,id:t.source,book:k,kind,code,label:label||'',url:k==='nbs'?book.url+code:book.url,asof:book.date||'',exact};
         best.push(entry);
       }
     }
     best.sort((a,b)=>b.score-a.score||(a.book==='nbs'&&b.book==='nbs'?Number(b.code.slice(0,4))-Number(a.code.slice(0,4)):0));
     const snapshots=ids.flatMap(t=>{
       const rec=db.samples[t.source];
       return f.column&&rec?.counts&&Object.hasOwn(rec.counts,f.column)?[{id:t.source,url:rec.url,label:rec.label,asof:rec.date,rows:rec.rows,filled:rec.counts[f.column]}]:[];
     });
     return {name:f.name,column:f.column,hits:best.slice(0,3),snapshots};
   });
   const campus=courseReview.evidence(materialIdentity(s),1).campus.map(x=>({name:x.name,url:x.url,access:x.requirement?.text||'',until:x.until||'',status:x.status||'',asof:x.requirement?.asof||''}));
   return {refs,tables:tables.slice(0,6),fields,campus};
 }
 const analyze=q=>({plan:q,items:q.sources.map(s=>({catalog:catalog(s),request:endpoint(s)}))});
 return {spec,system,request,publicPage,permitted,table,read,endpoint,catalog,analyze};
})();
