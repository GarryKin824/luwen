// Isolate imported headers, selections and cell values from S, exports and follow-up context.
function sampleCodes(row){
 const proof=row.evidence;
 if(!proof?.code||!proof.source||['gap','choose'].includes(proof.status)||row.selected&&!proofFor(row,row.selected))return [];
 if(proof.columns)return proof.columns.map(c=>c.code);
 if(proof.parts?.length&&proof.parts.every(p=>p.status==='columns'&&p.code))return proof.parts.map(p=>p.code);
 const codes=proof.code.replace(/^Artists\.csv · /,'').replace(/ = \d+$/,'').split(' + ');
 return codes.flatMap(code=>{
  const pv=code.match(/^PV1(MATH|READ|SCIE)–PV10\1$/);
  if(pv)return Array.from({length:10},(_,i)=>'PV'+(i+1)+pv[1]);
  if(code==='W_FSTURWT1–80')return Array.from({length:80},(_,i)=>'W_FSTURWT'+(i+1));
  return /^[a-z][a-z0-9_.]*$/i.test(code)?[code]:[];
 });
}
function checkSample(question=''){
 if(!S.study)return;
 const fields=planFields(),outside=S.study.plan.constraints?.outside;
 showDialog(question?'对照原始列名':'核对我的表',`<section class="sampleCheck">
   ${outside?.length?'<p class="sampleOrigin">请选取来自 '+esc(outside.join('、'))+' 的原表，核对列名、单位和版本。</p>':''}
   <label class="samplePick">选择 CSV、TSV、XLSX 或 ODS<input id="sampleFile" type="file" accept=".csv,.tsv,.xlsx,.ods"></label>
   <small>XLSX 最大 24 MB，其他表格 8 MB。只在本机核对。</small>
   <div id="sampleSheet"></div>
   <details id="samplePaste" ${question?'open':''}><summary>粘贴表头或几行样本</summary>
     <textarea id="sampleHead" maxlength="60000" rows="3" placeholder="从表格复制，保留第一行列名。" aria-label="粘贴带列名的表格"></textarea>
     <button type="button" id="sampleUse" class="secondary">核对粘贴内容</button>
   </details>
   <div id="sampleScope"></div><p id="sampleStatus" role="status"></p><div id="sampleRows"></div></section>`);
 const file=$('sampleFile'),status=$('sampleStatus'),rows=$('sampleRows'),menu=$('sampleSheet'),scope=$('sampleScope'),area=$('sampleHead'),paste=$('samplePaste');
 let generation=0;
 const clear=()=>{rows.replaceChildren();status.textContent='';scope.textContent='';generation++;return generation};
 const display=data=>{
   if(!question){renderSample(data,fields,rows,status);return}
   const cols=data.cols;
   if(cols.length<2)throw Error('请从表格复制两列以上的表头，用制表符或逗号隔开。');
   sampleMatcher(cols);
   const options=[['','选择列名'],...cols.map((key,i)=>[String(i),key])];
   const pair=cols.length===2;
   rows.innerHTML=`<label>第一列${select('headA',options,pair?'0':'','第一列')}</label>
     <label>第二列${select('headB',options,pair?'1':'','第二列')}</label>
     <p>只把选中的两个列名填入追问，数据行留在本机。</p>
     <button type="button" class="primary" id="usePair">填入追问</button>`;
   status.textContent='读到 '+cols.length+' 列';
   $('usePair').onclick=()=>{
     const a=$('headA').value,b=$('headB').value;
     if(!a||!b||a===b){status.textContent='请选不同的两列。';return}
     const names=[cols[+a],cols[+b]];
     if(names.some(v=>!v||v.length>180||!modelSession.secretFree(v)||courseIntake.scrub(v)!==v.trim()||/[\n\r\t]/.test(v))){
       status.textContent='请先移除列名里的个人信息、换行或过长的说明。';return;
     }
     const reply=(S.thread.draft||question)+'\n原始表头：'+names.map(n=>'「'+n+'」').join(' 和 ')+'。请解释区别，保留原方案。';
     if(reply.length>4000){status.textContent='追问超过 4000 字，请先缩短。';return}
     $('modal').close();S.thread.mode='discuss';S.thread.draft=reply;
     $('followMode').value='discuss';$('followQ').value=reply;
     fitFollow();focusDiscussion(true);
   };
 };
 $('modal').addEventListener('close',()=>{
   clear();file.value='';area.value='';file.onchange=null;menu.replaceChildren();
 },{once:true});
 async function read(f,name=''){
   const token=clear();
   if(!name)menu.replaceChildren();
   if(!f)return;
   try{
     let data;
     if(/\.(xlsx|ods)$/i.test(f.name)){
       if(!f.size||f.size>(/\.xlsx$/i.test(f.name)?proofFiles.bookLimit:proofFiles.limit))throw Error('请选取有效文件，XLSX 限 24 MB，其他表格限 8 MB。');
       status.textContent='正在本机读取…';
       const input=await proofRun.openLocal(new Uint8Array(await f.arrayBuffer()),DB.proofSpec,name);
       if(token!==generation||!rows.isConnected)return;
       if(input.sheets?.length){
         const pick=document.createElement('select');pick.id='sampleBookTab';pick.setAttribute('aria-label','工作表');
         pick.add(new Option('选择要核对的工作表',''));
         for(const title of input.sheets)pick.add(new Option(title,title));
         menu.replaceChildren(pick);status.textContent='';
         pick.onchange=()=>{if(pick.value)read(f,pick.value);else clear()};
         return;
       }
       const t=input.table;
       const part=courseSheet.selectedRows(t,[],false);
       scope.textContent=[t.sampled?'仅预览开头，不能据此判断全表。':t.partial?'仅核对已读范围。':'',
         t.merges?.length?'合并单元格未向下填充，需确认分组时请在课程页核对。':'',
         t.notes?.length?'疑似尾注已单列。':''].filter(Boolean).join(' ');
       data={cols:part.columns,rows:part.rows.map(row=>row.map(v=>String(v??'')))};
     }else data=await fileTable(f);
     if(token!==generation||!rows.isConnected)return;
     display(data);
   }catch(e){if(token===generation)status.textContent=e.message||'请检查表格。'}
 }
 file.onchange=()=>{paste.open=false;area.value='';read(file.files[0])};
 $('sampleUse').onclick=()=>{
   clear();menu.replaceChildren();file.value='';
   try{
     const raw=area.value.trim();
     if(!modelSession.secretFree(raw))throw Error('请先删除密钥。');
     display(splitRows(question&&!/[\t，,\n]/.test(raw)?raw.replace(/、/g,'\t'):raw));
   }catch(e){status.textContent=e.message||'请检查表头。'}
 };
}
function sampleCell(value,rule){
 let v=value.trim();
 if(missingValue(v))return 0;
 let n;
 if(rule.numeric){
  if(!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(v)||!Number.isFinite(n=Number(v)))return 2;
  if(Number.isInteger(n)&&Math.abs(n)<1e16)v=String(n);
 }
 if(rule.missing?.includes(v))return 1;
 if(rule.values&&!rule.values.includes(v)||rule.numeric&&(n<rule.min||n>rule.max))return 2;
 return 3;
}
function sampleRules(row){
 const cols=row.evidence?.columns;
 return sampleCodes(row).map(k=>cols?.find(c=>c.code===k)||{code:k});
}
function sampleMatcher(cols){
 const canon=v=>v.normalize('NFKC').trim().toLowerCase();
 const names=cols.map(canon);
 if(new Set(names).size!==names.length)throw new Error('忽略大小写和全角符号后出现重复列名。');
 return ({code,aliases=[]})=>{
  const at=names.indexOf(canon(code));
  if(at>=0)return at;
  const alternatives=aliases.map(h=>names.indexOf(canon(h))).filter(i=>i>=0);
  return alternatives.length===1?alternatives[0]:-1;
 };
}
function sampleStats(rows,items){
 const joint=new Uint8Array(rows.length).fill(3);
 const fields=items.map(({ids,rules})=>{
  const counts=[0,0,0,0];
  rows.forEach((r,j)=>{
   let level=3;
   for(let k=0;k<ids.length&&level;k++)level=Math.min(level,sampleCell(r[ids[k]],rules[k]));
   counts[level]++;
   joint[j]=Math.min(joint[j],level);
  });
  const [empty,sentinel,invalid,valid]=counts;
  return {empty,sentinel,invalid,valid};
 });
 return {fields,nonempty:joint.reduce((n,x)=>n+Number(x>0),0),valid:joint.reduce((n,x)=>n+Number(x===3),0)};
}
function renderSample({cols,rows},fields,node,status){
 const find=sampleMatcher(cols);
 const marks=fields.map(row=>{
  const rules=sampleRules(row),expect=rules.map(c=>c.code);
  const byName=expect.length?-1:find({code:row.name});
  const raw=rules.map(find),unseen=expect.filter((_,i)=>raw[i]===-1);
  const full=raw.length>0&&!unseen.length;
  const options=[['','选择列'],...(full?[['all',expect.join(' + ')]]:[]),
   ...cols.flatMap((h,k)=>full&&raw.length===1&&raw[0]===k?[]:[[String(k),h]])];
  const current=full?'all':byName>=0?String(byName):'';
  const label=document.createElement('label');
  const absent=unseen.length?'缺 '+unseen.slice(0,3).join('、')+(unseen.length>3?' 等 '+unseen.length+' 列':''):'';
  label.innerHTML=`<span>${esc(row.name)}</span><select aria-label="${esc(row.name)}对应列"></select><small></small>`;
  const picker=label.querySelector('select');
  for(const [v,h] of options)picker.add(new Option(h,v));
  picker.value=current;
  picker.onchange=count;
  node.append(label);
  return {picker,info:label.querySelector('small'),raw,rules,absent};
 });
 const hint=document.createElement('small');
 hint.textContent='已知原始列按代码本检查。手动指定或没有规则的列只查非空。';
 node.append(hint);
 function count(){
  const items=[];
  for(const {picker,info,raw,rules,absent} of marks){
   const v=picker.value;
   if(v===''){info.textContent=absent||'未匹配';continue}
   items.push(v==='all'?{info,ids:raw,rules}:{info,ids:[Number(v)],rules:[{}]});
  }
  const stats=sampleStats(rows,items);
  stats.fields.forEach(({valid,empty,sentinel,invalid},i)=>{
   const {info,rules}=items[i],checked=rules.some(r=>r.numeric||r.values||r.missing);
   info.textContent=rows.length?[valid+'/'+rows.length+(checked?' 行通过':' 行非空'),empty?'空值 '+empty:'',
    sentinel?'缺失码 '+sentinel:'',invalid?'异常 '+invalid:''].filter(Boolean).join(' · '):'已匹配表头';
  });
  const matched=items.length;
  status.textContent='已选 '+matched+'/'+marks.length+' 项'+(!rows.length?' · 只有表头':matched?' · 所选列同时非空 '+stats.nonempty+'/'+rows.length+' 行'+
   (stats.nonempty!==stats.valid?' · 通过检查 '+stats.valid+' 行':''):'');
 }
 count();
}
