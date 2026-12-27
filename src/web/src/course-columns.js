/* A suggestion can only reference an approved item in the current file.
   No table objects, examples, sample rows, source labels or paths enter the request. */
const courseColumns=(()=>{
 const system=DB.courseColumns.system;
 const bad=/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|(?:https?:\/\/|@|(?:sk-|ak-|ghp_|github_pat_|bearer\s+)[a-z0-9_-]{8,}|\d{11,})/iu;
 const allowed=(s,n=200)=>typeof s==='string'&&s.trim()&&Array.from(s).length<=n&&!bad.test(s)&&modelSession.secretFree(s);
 function build(fields,columns){
   if(!fields.length||!columns.length||fields.length>160||columns.length>300)throw Error('请选择 1 至 160 项需求和 1 至 300 个表头。');
   if(!fields.every(f=>allowed(f.name,500)&&(!f.unit||allowed(f.unit,2000)))||!columns.every(c=>allowed(c)))throw Error('请移除含个人信息、链接、号码或密钥的标签。');
   if(new Set(columns.map(c=>c.trim().normalize('NFKC').toLowerCase())).size!==columns.length)throw Error('表头有重名。');
   const payload=JSON.stringify({fields:fields.map((f,i)=>[i+1,f.name,f.unit||'']),columns:columns.map((c,i)=>[i+1,c])});
   if(Array.from(payload).length>32000)throw Error('本次表头和字段说明太长，请分批核对。');
   return {system,input:payload};
 }
 function validate(fields,columns,reply){
   build(fields,columns);
   const error=()=>{throw Error('模型回复的需求编号或列编号无法核对，请手动选列。')};
   if(typeof reply!=='string'||reply.length>16000||!/^\s*\{\s*"pairs"\s*:\s*\[[\s,\[\]0-9-]*\]\s*\}\s*$/.test(reply))error();
   let result;
   try{result=JSON.parse(reply)}catch{error()}
   if(!Array.isArray(result.pairs)||result.pairs.length!==fields.length)error();
   const positions=new Map(),used=new Map();
   for(const pair of result.pairs){
     if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isInteger))error();
     const [i,j]=pair;
     if(positions.has(i)||i<1||i>fields.length||j< -1||j>columns.length)error();
     positions.set(i,j);used.set(j,(used.get(j)||0)+1);
   }
   return {suggestions:fields.map((_,i)=>{
     const j=positions.get(i+1),status=j===0?'unknown':j===-1?'derived':used.get(j)>1?'conflict':'suggested';
     return {field:i+1,status,column:status==='suggested'?columns[j-1]:''};
   }),confirmed:false};
 }
 return {build,validate,allowed};
})();

/* Separate opt-in step after the first draft and review. Only currently
   selected labels are sent. An answer cannot set a control without a click. */
function mountCourseColumns(root,columns,fields,first,clearResult){
 if(!root||!modelSession.active()||phoneLink.guest())return;
 const usable=courseColumns.allowed;
 const vars=fields.map((f,k)=>({k,name:f.name,unit:f.unit||''})).filter(f=>!first.fields[f.k].actual);
 if(!vars.length)return;
 let pending,expired=false;
 const item=(type,k,label,ok)=>`<label><input type="checkbox" data-${type}="${k}" ${ok?'checked':'disabled'}><span>${ok?esc(label):'含受限内容，已跳过'}</span></label>`;
 const pairs=vars.map((f,k)=>item('need',k,[f.name,f.unit].filter(Boolean).join(' · '),usable(f.name,500)&&(!f.unit||usable(f.unit,2000)))).join('');
 const heads=columns.map((c,i)=>item('head',i,c,usable(c))).join('');
 root.innerHTML=`<details class="r-suggest"><summary>用模型对照表头</summary>
    <p>仅把下面勾选的内容发给 ${esc(modelSession.name())}。不发送文件名或数据行。请去掉敏感信息。</p>
    <fieldset><legend>待核字段与单位</legend><div class="r-choices">${pairs}</div></fieldset>
    <fieldset><legend>表头</legend><div class="r-choices r-hcols">${heads}</div></fieldset>
    <button type="button" class="secondary" data-h-action="run">确认发送 · 调用一次</button>
    <span role="status" class="r-hstatus"></span><div class="r-replies"></div></details>`;
 const detail=root.querySelector('details'),button=root.querySelector('[data-h-action="run"]'),status=root.querySelector('.r-hstatus'),list=root.querySelector('.r-replies');
 const identity=modelSession.identity();
 const current=()=>!expired&&root.isConnected&&identity===modelSession.identity();
 const end=()=>{pending?.abort();pending=null;expired=true};
 const select=k=>document.getElementById('rv-map'+k);
 const picked=()=>new Set(first.fields.map((f,k)=>select(k).value||f.actual).filter(Boolean));
 const busy=flag=>{
   button.textContent=flag?'停止对照':'确认发送 · 调用一次';
   root.querySelectorAll('fieldset').forEach(box=>box.disabled=flag)
 };
 const invalidate=()=>{pending?.abort();pending=null;busy(false);status.textContent='';list.replaceChildren()};
 detail.addEventListener('toggle',()=>{if(!detail.open&&pending)invalidate()});
 root.addEventListener('change',invalidate);
 button.addEventListener('click',async()=>{
   if(pending){invalidate();return}
   if(!current()){status.textContent='模型已切换，请重新打开文件。';return}
   list.replaceChildren();
   const fs=Array.from(root.querySelectorAll('[data-need]:checked'),e=>vars[+e.dataset.need]).filter(f=>!select(f.k).value);
   const cols=Array.from(root.querySelectorAll('[data-head]:checked'),e=>columns[+e.dataset.head]);
   const job=new AbortController();pending=job;busy(true);
   try{
     if(!fs.length||!cols.length)throw Error('请勾选待核字段和可用表头。已选好列的字段不会重复发送。');
     const data=courseColumns.build(fs,cols);
     status.textContent='正在对照…';
     const text=await modelSession.start(job.signal)(data.system,data.input);
     if(pending!==job||!current())return;
     const {suggestions}=courseColumns.validate(fs,cols,text);
     const taken=picked();
     const labels={conflict:'同列冲突，请查字典',derived:'需计算或换算',unknown:'未确定对应列'};
     status.textContent='逐项确认后，再检查文件。';
     for(const [j,v]of suggestions.entries()){
       const f=fs[j],row=document.createElement('div'),title=document.createElement('span');
       title.textContent=f.name;row.append(title);
       const target=select(f.k);
       if(v.column&&!taken.has(v.column)&&!target.value){
         const pick=document.createElement('button');
         pick.type='button';pick.className='c-link';pick.dataset.hAction='choose';
         pick.textContent='采用 '+v.column;
         pick.addEventListener('click',()=>{
           if(!current()||target.value||picked().has(v.column)){
             pick.replaceWith('选择已变化，请手动核对');return;
           }
           target.value=v.column;clearResult();
           pick.replaceWith('已选 '+v.column);
         });
         row.append(pick);
       }else row.append(labels[v.status]||'已被选用，请手动核对');
       list.append(row);
     }
   }catch(err){
     if(current()&&pending===job&&!job.signal.aborted)status.textContent='未取得建议，可直接在下方选列或重新勾选。';
   }finally{
     if(pending===job){pending=null;if(root.isConnected)busy(false)}
   }
 });
 return end;
}
