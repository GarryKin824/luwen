// Field index and search semantics mirror scripts/retrieval.py. The postings
// are lazy so opening the catalog never needs network access or a model.
const metadataSearch=(()=>{
 const {tables,books,policy:p}=DB.routing;
 const stop=new Set(p.ignored),filler=new RegExp(p.primary,'g');
 const kind=b=>p.kinds[b]||'column';
 const link=(b,c)=>!p.links[b]||!/^[A-Za-z0-9_./-]+$/.test(c)||c.includes('..')||c.startsWith('/')?
  books[b].url:p.links[b]+c+(b==='eurostat'?'/default/table?lang=en':'');
 function tokens(text){
  const set=new Set();
  for(const w of norm(text.replace(/([a-z])([A-Z])/g,'$1 $2')).match(/[a-z][a-z0-9]+|[\u3400-\u9fff]+/g)||[]){
   if(/^[a-z]/.test(w)){
    if(!stop.has(w)&&w.length>2)set.add(w.length>4&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w);
   }else{
    for(const s of w.split(filler))for(let i=0;i<s.length-1;i++)set.add(s.slice(i,i+2));
   }
  }
  return set;
 }
 function dimensions(v,context=''){
  const detect=(type,text)=>Object.entries(p[type+'Words']).find(([,rx])=>new RegExp(rx,'i').test(text))?.[0]||'';
  const raw=[v.name,...(v.terms||[])].join(' ');
  const local=detect('unit',raw)||detect('unit',v.measure);
  const region=new RegExp(p.unitWords.region,'i').test(context);
  return [local==='region'||region&&(!v.level||v.level==='country')?'region':v.level||local,
   v.frequency||detect('frequency',raw)||detect('frequency',v.measure)];
 }
 function compatible(t,[level,frequency]){
  if(p.exclusions[t.level]?.includes(level))return false;
  const want=p.frequencies.indexOf(frequency),have=p.frequencies.indexOf(t.frequency);
  return !(want>=0&&have>=0&&have<4&&want<have);
 }
 let docs,codes,postings,weights;
 function index(){
  if(docs)return;
  docs=[];codes=new Map();postings=new Map();weights=new Map();
  const insert=(map,k,d)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(d)};
  for(const t of tables)for(const b of t.books||[]){
   for(const [c,label] of Object.entries(books[b].fields)){
    const words=[...tokens((kind(b)==='index'?label:c+' '+label)+' '+(books[b].translations?.[c]||''))].sort(),d=docs.length;
    docs.push({t,b,c,label,words});
    insert(codes,norm(c),d);
    for(const word of words)insert(postings,word,d);
   }
  }
  for(const [word,rows] of postings)weights.set(word,1+Math.floor(Math.log2((1+docs.length)/(1+rows.length))));
 }
 const yearbooks=Object.keys(books.nbs.fields).map(c=>Number(c.slice(0,4)));
 const latest=Math.max(...yearbooks);
 function lookup(terms,selected=null,years=[],limit=24){
  index();
  const ranked=new Map(),bounds=years.filter(Boolean);
  const edition=bounds.length?Math.min(latest,Math.max(...bounds)+1):latest;
  for(const raw of new Set(terms.filter(Boolean).map(norm))){
   if(raw.length<2)continue;
   for(const d of codes.get(raw)||[]){
    if(!selected||selected.has(docs[d].t.source))ranked.set(d,100);
   }
   const keys=[...tokens(raw)].filter(k=>weights.has(k)&&postings.get(k).length<docs.length/5).sort();
   if(!keys.length)continue;
   const accum=new Map(),total=keys.reduce((n,k)=>n+weights.get(k),0);
   for(const k of keys)for(const d of postings.get(k))accum.set(d,(accum.get(d)||0)+weights.get(k));
   for(const [d,common] of accum){
    const {t,b,c,label,words}=docs[d];
    if(selected&&!selected.has(t.source)||b==='nbs'&&+c.slice(0,4)!==edition)continue;
    if(!words.length||common<Math.max(5,total*.24))continue;
    const target=words.reduce((n,w)=>n+weights.get(w),0);
    let score=Math.round(164*common/(total+target));
    const other=norm(books[b].translations?.[c]);
    if(raw===norm(label)||raw===other||raw===norm(c.replace(/_/g,' ')))score=97;
    else if(raw.length>=3&&(norm(label).includes(raw)||other.includes(raw)))score=Math.max(score,Math.min(86,50+raw.length*4));
    if(score>=24)ranked.set(d,Math.max(ranked.get(d)||0,score));
   }
  }
  return [...ranked].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,limit).map(([i,score])=>{
   const {t,b,c,label}=docs[i];
   return {source:t.source,table:t.title,code:c,label,book:b,kind:kind(b),proof:link(b,c),score};
  });
 }
 return {kind,link,dimensions,compatible,lookup,tokens};
})();
