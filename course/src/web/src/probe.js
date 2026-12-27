// Only fixed public, credential-free examples can be refreshed, after a click.
const fieldSample=(()=>{
 const examples=DB.routing.samples;
 function sample(source,fields){
  const spec=examples[source];
  if(!spec?.counts)return null;
  const counts=Object.fromEntries(fields.filter(k=>Object.hasOwn(spec.counts,k)).map(k=>[k,spec.counts[k]]));
  return Object.keys(counts).length?{counts,rows:spec.rows,urls:[spec.url],label:spec.label,date:spec.date}:null;
 }
 function parse(text,s){
  if(s.format==='csv'){
   const {cols,rows}=splitRows(text);
   return rows.slice(0,500).map(r=>Object.fromEntries(cols.map((c,i)=>[c,r[i]])));
  }
  let raw=JSON.parse(text);
  for(const part of s.path||[])raw=raw[part];
  if(s.format==='daily'){
   if(!Object.values(raw).every(v=>Array.isArray(v)&&v.length===raw.time.length))throw Error();
   return raw.time.slice(0,500).map((_,i)=>Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,v[i]])));
  }
  if(s.format==='matrix')return raw.data.slice(0,500).map(row=>{
   if(row.length!==raw.fields.length)throw Error();
   return Object.fromEntries(raw.fields.map((f,i)=>[f,row[i]]));
  });
  return (Array.isArray(raw)?raw:[raw]).slice(0,500).map(r=>s.properties?r.properties:r);
 }
 function populated(value,path){
  if(Array.isArray(value))return value.some(r=>populated(r,path));
  if(path.length)return !!value&&typeof value==='object'&&Object.hasOwn(value,path[0])&&populated(value[path[0]],path.slice(1));
  if(value&&typeof value==='object')return Object.values(value).some(v=>populated(v,[]));
  return value!=null&&!/^(?:|na|nan|null|n\/a|\.\.)$/i.test(String(value).trim());
 }
 function count(rows,columns){
  if(!rows.length||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error();
  const counts=Object.fromEntries(columns.filter(c=>rows.some(r=>Object.hasOwn(r,c.split('.')[0]))).map(c=>[c,rows.filter(r=>populated(r,c.split('.'))).length]));
  if(!Object.keys(counts).length)throw Error();
  return {rows:rows.length,counts};
 }
 async function refresh(key,button){
  const [id,...fields]=key.split('|'),s=examples[id],node=button.nextElementSibling;
  if(!s?.live||!fields.length||fields.some(c=>!Object.hasOwn(s.counts,c)))return;
  button.disabled=true;node.textContent='正在核对…';
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),16000);
  try{
   const res=await fetch(s.url,{signal:controller.signal,mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
   if(!res.ok||!res.body||Number(res.headers.get('Content-Length'))>900000)throw Error();
   const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
   let text='',size=0;
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;if(size>900000){controller.abort();throw Error()}
    text+=decoder.decode(value,{stream:true});
   }
   const result=count(parse(text+decoder.decode(),s),fields);
   const missing=fields.filter(c=>!Object.hasOwn(result.counts,c));
   node.textContent='本次复查 '+probeText({...result,label:s.label,date:new Date().toISOString().slice(0,10)})+
    (missing.length?' 未返回 '+missing.join('、'):'');
  }catch{node.textContent='本次未能读取。可直接查看样本，上面是历史抽查。'}
  finally{button.disabled=false;clearTimeout(timer)}
 }
 function control(p){
  if(!p?.probe||!examples[p.source]?.live||p.probe.urls[0]!==examples[p.source].url)return '';
  const label='复查 '+new URL(p.probe.urls[0]).hostname+' 公开样本';
  return ' '+btn('fieldProbe','复查样本',[p.source,...Object.keys(p.probe.counts)].join('|'),'small',label)+'<span class="liveResult" role="status"></span>';
 }
 return {sample,parse,count,refresh,control};
})();
