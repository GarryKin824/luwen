/* A file may contain a catalog, a schema, an error page or rows. Its MIME type
   and HTTP status alone never decide which one. No archive is written to disk. */
const proofFiles=(()=>{
  const {arr,obj,unique,field,label,norm}=proofPlan,limit=8*1048576;
  const bookLimit=24*1048576;
  function cap(url){
    try{return /\.xlsx(?:\/content)?$/i.test(new URL(url).pathname)?bookLimit:limit}catch{return limit}
  }
  const err=m=>{throw Error(m)};
  const mime=x=>String(x||'').split(';')[0].trim().toLowerCase().slice(0,80);
  const failLimit='下载内容较大，请缩小范围或选择部分列。';
  function decode(bytes,contentType,partial){
    const prefix=String.fromCharCode(...bytes.slice(0,4096));
    const charset=/charset\s*[:=]\s*["']?\s*([\w.-]+)/i.exec(contentType+' '+prefix)?.[1]||'';
    const encoding=/^(?:gb2312|gbk|gb18030|x-gbk)$/i.test(charset)?'gb18030':/^big5/i.test(charset)?'big5':/^windows-1252$/i.test(charset)?'windows-1252':bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    for(const how of unique([encoding,'utf-8','gb18030'])){
      try{
        const body=new TextDecoder(how,{fatal:true}).decode(bytes,{stream:!!partial}).replace(/^\uFEFF/,'');
        if(body.includes('\0'))continue;
        return {body,encoding:how};
      }catch{}
    }
    err('字符编码无法识别。可另存为 UTF-8 CSV。');
  }
  function recordLimit(s,cap){
    let quoted=false,count=0,last=0;
    for(let i=0;i<s.length;i++){
      if(s[i]==='"'){if(quoted&&s[i+1]==='"')++i;else quoted=!quoted}
      else if(!quoted&&(s[i]==='\n'||s[i]==='\r')){
        if(s[i]==='\r'&&s[i+1]==='\n')++i;
        last=i+1;if(++count>=cap)return {last,capped:last<s.length};
      }
    }
    return {last,capped:false};
  }
  const rowsEnd=(s,sep=',',cap=80000)=>recordLimit(s,cap).last;
  function plainText(body,check,type='说明页'){
    const s=norm(body),matches=unique([...check.values,...check.terms,...check.keys].filter(x=>x&&x.length>1&&s.includes(norm(x))));
    return {kind:'page',format:type,columns:[],rows:[],...proofPlan.quoted(body,check),matches:matches.slice(0,30),flags:['词语在正文出现，只证明提及。']};
  }
  const uncertain='没有找到与相邻数据一致的明确表头，请核对原表后另存单表。';
  const ambiguous='发现多处可能的表头，无法确定数据范围，请选定一张表另存后核对。';
  function headerInfo(line){
    return {headerRow:line,flags:line>1?['从第 '+line+' 行读取表头，请核查上方的单位与口径。']:[]};
  }
  // Interpret only the beginning of a rectangular block. A proposed row number,
  // a topic word, or a requested field appearing in the body is not a header.
  // Native and browser XLSX decoders supply the same physical coordinates.
  function locate(records,check,ragged=false,visit=null){
    // Use the same evidence for finding headers and resolving their names.
    // Keep the original column strings and never normalize actual cell values.
    const signature=x=>x.length<=200?norm(x):'';
    const required=x=>!arr(check.optional).includes(x);
    const numeric=new Set(arr(check.numbers).filter(required).map(norm));
    const wanted=new Set([...arr(check.values).filter(required),...arr(check.keys),check.time,...numeric,
      ...arr(check.where).map(f=>f.column)].filter(Boolean).map(norm));
    const fits=(h,r)=>ragged?r.length<=h.row.length:r.length===h.row.length;
    const repeated=(h,r)=>h&&h.row.length===r.length&&r.every(x=>h.names.has(signature(x)))&&new Set(r.map(signature)).size===r.length;
    let prev,first,choice,pending,conflict=false,count=0,cells=0;
    for(const item of records){
      const {row,line}=item;
      ++count;
      if(visit)visit(row,count);
      else if(count>100001||(cells+=row.length)>1800300)break;
      if(first&&!fits(first,row))first=null;
      const active=choice||first;
      if(repeated(active,row))active.repeated=true;
      const filled=row.reduce((n,v)=>n+Number(!!v.trim()),0);
      let waiting=null;
      if(pending&&line===(pending.next??pending.last+1)&&fits(pending,row)&&filled>=1){
        const h=pending;
        const numbers=h.row.some(x=>numeric.has(signature(x)));
        const data=h.row.some((x,i)=>numbers?numeric.has(signature(x))&&proofAudit.number(row[i]):
          wanted.size?wanted.has(signature(x))&&proofAudit.present(row[i])&&signature(x)!==signature(row[i]):
          !proofAudit.number(x)&&proofAudit.number(row[i]));
        if(data&&filled>=2){
          if(choice&&choice.index!==h.index)conflict=true;
          else choice=h;
        }else if(numbers&&h.hits>=2&&count-h.index<=5&&
          h.row.every((v,i)=>!numeric.has(signature(v))||!proofAudit.present(row[i]))&&
          h.row.some((v,i)=>arr(check.keys).includes(v)&&proofAudit.present(row[i])&&signature(v)!==signature(row[i]))){
          // A key followed by a missing measure can be the first observation.
          // Require a subsequent numeric witness in the same physical block.
          waiting={...h,next:item.last+1};
        }
      }
      pending=waiting;
      const boundary=!prev||line>prev.last+1||prev.width!==row.length||prev.filled<2;
      prev={last:item.last,width:row.length,filled};
      if(filled!==row.length||!filled)continue;
      const hits=row.reduce((n,x)=>n+Number(wanted.has(signature(x))),0);
      // Within a block, a second supported schema can only disqualify the
      // first one. It cannot promote an observation to a replacement heading.
      if(!boundary&&!(active?.hits>=2&&hits>=2))continue;
      if(row.length===1&&(count!==1||!hits))continue;
      if(!hits&&!row.some(x=>/[a-z\u00c0-\u024f\u3400-\u9fff]/i.test(x)))continue;
      if(row.some(x=>!field(x))||unique(row.map(norm)).length!==row.length)continue;
      const h={...item,index:count-1,hits,names:new Set(row.map(signature))};
      if(count===1)first=h;
      if(row.length>=2&&(hits||!wanted.size))pending=h;
    }
    const selected=choice||first;
    return selected?{...selected,supported:!!choice,conflict:conflict||!!selected.repeated}:null;
  }
  function* sheetRecords(rows,numbers){
    for(let i=0;i<rows.length;i++)yield {row:rows[i],line:numbers[i],last:numbers[i]};
  }
  function proofSheet(grid,check){
    const {rows,rowNumbers,sheets,sheet,warnings}=grid;
    if(!rowNumbers?.length)err(uncertain);
    // Notes can start in A, while a separate data block starts further right.
    // Require a blank line between blocks. Trim an identical empty margin on
    // the whole block only, never shift an individual row or hide a real key.
    let h=locate(sheetRecords(rows,rowNumbers),check,true),data=rows,margin=0;
    const wanted=new Set([...arr(check.keys),check.time,...arr(check.values).filter(x=>!arr(check.optional).includes(x)),...arr(check.numbers).filter(x=>!arr(check.optional).includes(x))].filter(Boolean));
    let start=-1;
    for(let i=0;i<rows.length-1;i++){
      const r=rows[i];
      if(r[0]!==''||i>0&&rowNumbers[i]-rowNumbers[i-1]===1||rowNumbers[i+1]!==rowNumbers[i]+1)continue;
      if(new Set(r.filter(c=>wanted.has(c))).size<2)continue;
      if(start>=0||h?.hits>=2)err(ambiguous);
      start=i;
    }
    if(start>=0){
      margin=rows[start].findIndex(x=>x!=='');
      if(margin<=0||rows.slice(start).some(r=>r.slice(0,margin).some(x=>x!=='')))err(uncertain);
      data=rows.slice(start).map(r=>r.slice(margin));
      h=locate(sheetRecords(data,rowNumbers.slice(start)),check,true);
      if(!h?.supported||h.index!==0||h.hits<2)err(uncertain);
    }
    if(!h)err(uncertain);
    if(h.conflict)err(ambiguous);
    const table=courseSheet.proofTable(h.row,data.slice(h.index+1));
    const head=headerInfo(h.line);
    if(margin)head.flags.push('已跳过表格左侧 '+margin+' 个全空列，原始行号不变。');
    return {...table,...head,sheets,sheet,warnings};
  }
  // CSV exports sometimes contain structural padding at the edge of every
  // record. Never remove an interior field, or silently discard a nonempty cell.
  function* edgeRecords(text,sep,left,right,width){
    for(const item of courseSheet.delimitedRecords(text,sep)){
      const row=item.row;
      if(row.length!==width||row.slice(0,left).some(x=>x!=='')||
         right&&row.slice(-right).some(x=>x!==''))err('空表头下实际出现数据，请确认原列名。');
      yield {...item,row:row.slice(left,width-right)};
    }
  }
  function paddedHead(sample,sep,check){
    const wanted=new Set([...arr(check.keys),...arr(check.values),check.time,...arr(check.where).map(f=>f.column)].filter(Boolean).map(norm));
    let prev;
    for(const item of courseSheet.delimitedRecords(sample,sep)){
      const {row,line,offset}=item;
      const boundary=!prev||line>prev.last+1||prev.row.length!==row.length;
      prev=item;
      if(!boundary||row[0]!==''&&row.at(-1)!=='')continue;
      const left=row.findIndex(x=>x!=='');
      if(left<0)continue;
      let right=0;
      while(row[row.length-right-1]==='')right++;
      const width=row.length;
      if(width-left-right<2||row.filter(x=>x.length<=200&&wanted.has(norm(x))).length<2)continue;
      const h=locate(edgeRecords(sample.slice(offset),sep,left,right,width),check);
      if(h?.supported&&h.index===0&&h.hits>=2)return {...h,line,offset,left,right,width};
      return;
    }
  }
  function scanTable(content,h,check,meta,limitRows){
    const {row:head,sep,left=0,right=0,width}=h;
    const padded=!!(left||right);
    const records=()=>padded?edgeRecords(content,sep,left,right,width):courseSheet.delimitedRecords(content,sep);
    const filters=arr(check.where).map(f=>({at:proofAudit.resolve(head,f.column).at,allow:new Set(f.values)}));
    const dateAt=check.time?proofAudit.resolve(head,check.time).at:-1;
    const timeKnown=check.time?dateAt>=0:!(check.start||check.end);
    const compact=meta.filterFirst&&timeKnown&&filters.length>0&&!check.issues?.length&&filters.every(f=>f.at>=0&&f.allow.size);
    // Calendar evidence belongs to the whole observed column. A filter can
    // otherwise erase the only disambiguating date, or hide a contradiction.
    const calendar=dateAt>=0&&check.frequency==='day'?{at:dateAt,order:''}:null;
    const rows=[],flags=[];
    let scanned=0,matched=0;
    // Run the same header checks to EOF, including records rejected by the
    // filters. A later subtable may have the same width and different units.
    const verified=locate(records(),check,false,(r,n)=>{
      if(n===1)return;
      if(r.length!==head.length)err('记录和表头的列数不一致。');
      if(++scanned>1000000||scanned*head.length>12500000)err(failLimit);
      if(calendar&&calendar.order!=='mixed')calendar.order=proofPlan.addDayOrder(calendar.order,proofPlan.yearLastDay(r[calendar.at]));
      if(compact&&filters.some(f=>!f.allow.has(r[f.at])))return;
      ++matched;
      if(rows.length<limitRows)rows.push(r);
    });
    if(!verified||verified.index!==0||verified.conflict)err(ambiguous);
    let excluded=0;
    if(matched>rows.length&&dateAt>=0&&!check.issues?.length&&(check.start||check.end)&&
       filters.every(f=>f.at>=0&&f.allow.size)){
      const start=proofAudit.date(check.start),end=proofAudit.date(check.end);
      if((!check.start||start)&&(!check.end||end)&&(!start||!end||start.start<=end.end)){
        // Only rescan when the original window would have been truncated.
        // Date order is fixed using all records before skipping past periods.
        rows.length=0;
        let header=true;
        for(const {row} of records()){
          if(header){header=false;continue}
          if(compact&&filters.some(f=>!f.allow.has(row[f.at])))continue;
          const x=row[dateAt],day=calendar&&proofPlan.yearLastDay(x);
          const d=proofAudit.date(day?day[calendar.order]:x,check.frequency==='year');
          if(proofAudit.outside(d,start,end)){excluded++;continue}
          if(rows.length<limitRows)rows.push(row);
        }
      }
    }
    const partial=!!meta.partial||matched-excluded>rows.length;
    if(excluded)flags.push('跳过 '+excluded+' 条日期明确落在目标时段之外的记录。');
    if(padded)flags.push('已核对并去掉左侧 '+left+' 列、右侧 '+right+' 列全空占位。');
    if(compact)flags.push('扫描 '+scanned+' 条记录，按原列等值筛选出 '+matched+' 条，再核对时间与必需值。');
    if(matched-excluded>rows.length)flags.push('符合预筛条件的记录较多，仅核对其中前 '+rows.length+' 行。');
    const result=rows.length?courseSheet.proofTable(head,rows):{columns:head,rows:[]};
    return {...result,flags,partial,calendar,scanned,preselected:matched,excludedByDate:excluded};
  }
  function delimiter(input,check,meta){
    const sample=meta.partial?input.slice(0,rowsEnd(input,',',100001)):input;
    // Header detection uses a bounded prefix. If the file is large, the
    // selected delimiter and every record width are then checked to EOF.
    const head=meta.expanded?sample.slice(0,rowsEnd(sample.slice(0,1048576),',',4096)):sample;
    const candidates=[];
    const single=/tab-separated-values/i.test(meta.type)||/\.tsv$/i.test(meta.filename||'')?'\t':',';
    for(const sep of [',','\t',';','|']){
      let h;
      try{
        h=locate(courseSheet.delimitedRecords(head,sep),check);
        if(!h)h=paddedHead(head,sep,check);
      }catch{continue}
      if(h&&(h.row.length>1||sep===single))candidates.push({...h,sep});
    }
    if(!candidates.length){
      if(/(?:csv|tab-separated-values)/i.test(meta.type)||/\.(?:csv|tsv)$/i.test(meta.filename||''))err(uncertain);
      return null;
    }
    candidates.sort((a,b)=>b.hits-a.hits);
    const h=candidates[0],{line,sep,row,offset,conflict,hits}=h;
    if(conflict||candidates[1]?.hits===hits)err(ambiguous);
    let content=sample.slice(offset);
    const maxRows=Math.min(85000,Math.floor(1450000/row.length));
    const info=headerInfo(line);
    let table;
    const {capped}=recordLimit(content,maxRows+1);
    if(meta.expanded||h.left||h.right||capped){
      table=scanTable(content,h,check,{...meta,filterFirst:meta.expanded||capped},maxRows);
    }else{
      if(!content.trim())err(failLimit);
      table=/[\r\n]/.test(content.trimEnd())?courseSheet.delimited(content,sep):{columns:row,rows:[]};
      table.partial=!!meta.partial||capped;
    }
    return {...table,...info,flags:[...info.flags,...arr(table.flags)],kind:table.rows.length||table.scanned>0?'rows':'empty',format:sep==='\t'?'TSV':'CSV'};
  }
  function validate(table,meta){
    if(!obj(table))err('没有取得可解析的资料。');
    let {columns=[],rows=[]}=table;
    if(columns.length>600||rows.length>100000||columns.length*rows.length>1900000)err(failLimit);
    const structured=/JSON/.test(table.format||'');
    if(structured&&columns.some(k=>!field(k))){
      const keep=columns.map((k,i)=>field(k)?i:-1).filter(i=>i>=0);
      if(!keep.length)err('未取得可核对的原始列名。');
      table.flags=[...arr(table.flags),'过滤了 '+(columns.length-keep.length)+' 个非标准或含链接的属性名。'];
      columns=keep.map(i=>columns[i]);rows=rows.map(row=>keep.map(i=>row[i]));
    }
    if(!columns.every(x=>field(x)&&x.length<=200)||unique(columns.map(structured?x=>x:norm)).length!==columns.length)err('列名重复、缺失或过长，请从原表选择一行明确的表头。');
    if(structured&&unique(columns.map(norm)).length!==columns.length)table.flags=[...arr(table.flags),'存在仅大小写或空格不同的属性，须按完整原名区分。'];
    if(!rows.every(x=>Array.isArray(x)&&x.length===columns.length))err('记录和表头的列数不一致。');
    const flags=unique([...arr(table.flags),...arr(table.warnings),...arr(meta.flags)].map(s=>label(s,220)).filter(Boolean));
    const partial=!!(table.partial||meta.partial||table.page?.partial);
    if(partial)flags.push('只读到部分数据，不能据此确认全量覆盖。');
    return {...table,columns,rows,flags:unique(flags),partial};
  }
  async function zipped(bytes,meta,check,spec,extra){
    if(meta.partial)err('压缩包下载不完整，请缩小范围。');
    let ar;
    try{ar=courseSheet.archive(bytes)}catch{err('压缩包不完整、过大或格式不支持。')}
    if(ar.has('xl/workbook.xml')){
      const grid=extra?.xlsxGrid?await extra.xlsxGrid(bytes):await courseSheet.proofGrid(bytes);
      const x=proofSheet(grid,check);
      if(grid.sampled)x.flags.unshift('大表只读开头 2 MiB 内至多 1000 个完整行。计数和键检查只代表这段样本。');
      return {kind:'rows',format:'XLSX',section:x.sheet,...x,partial:!!grid.sampled||x.sheets?.length>1};
    }
    if(bytes.length>limit)err(failLimit);
    const files=ar.list().filter(x=>!x.name.endsWith('/')&&!x.name.startsWith('__MACOSX/'));
    const usable=files.filter(x=>/\.(csv|tsv|txt|geojson|json)$/i.test(x.name)&&x.size<=limit);
    const entries=files.slice(0,30).map(x=>({title:label(x.name.split('/').pop(),140),bytes:x.size}));
    const sheets=files.filter(x=>/\.(csv|tsv|json|geojson|xlsx|parquet)$/i.test(x.name));
    const large=sheets.length===1&&/\.(csv|tsv)$/i.test(sheets[0].name)&&sheets[0].size>limit&&sheets[0].size<=48*1048576?sheets[0]:null;
    if(large){
      const data=await ar.flatTable(large.name);
      const {body,encoding}=decode(data,'',false);
      const table=delimiter(body,check,{...meta,expanded:true,filename:large.name});
      return {...table,encoding,format:'ZIP · '+table.format,section:label(large.name.split('/').pop(),140),entries,
        partial:files.length>1||table.partial,flags:['只核对压缩包内的一个数据文件。',...arr(table.flags)]};
    }
    if(usable.length===1&&sheets.length<=1&&(!/\.txt$/i.test(usable[0].name)||files.length===1)){
      const f=usable[0],data=await ar.unpack(f.name);
      if(!data||data.length>limit||data[0]===80&&data[1]===75)err(failLimit);
      const table=await read(data,{...meta,type:'',inner:true,filename:f.name},check,spec,extra);
      return {...table,format:'ZIP · '+table.format,section:label(f.name.split('/').pop(),140),entries,partial:files.length>1||table.partial,flags:['只核对压缩包内的一个数据文件。',...arr(table.flags)]};
    }
    return {kind:'archive',format:'ZIP',columns:[],rows:[],entries,flags:['已核到 '+files.length+' 个文件名，未读取表内数值。请解压所需表再核对。']};
  }
  async function read(bytes,meta,check,spec,extra={}){
    if(!(bytes instanceof Uint8Array)||!bytes.length)err('来源未返回正文。');
    if(bytes.length>(meta.local?bookLimit:cap(meta.url)))err(failLimit);
    if(bytes.length>limit&&(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4))err(failLimit);
    if(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4)return validate(await zipped(bytes,meta,check,spec,extra),meta);
    const prefix=String.fromCharCode(...bytes.slice(0,8));
    if(prefix.startsWith('%PDF')){
      if(!meta.partial&&typeof proofPDF!=='undefined')return validate(await proofPDF.read(bytes,check),meta);
      let data;
      if(!meta.partial&&extra.pdf)try{data=await extra.pdf(bytes)}catch{}
      return validate(data?{...plainText(data.text,check,'PDF'),partial:!!data.skip}:{kind:'page',format:'PDF',flags:['已取得 PDF 文件头，请在原页核对正文与表格。']},meta);
    }
    if(/^image\/|^video\/|^audio\//.test(mime(meta.type))||/^(?:GIF8|RIFF|.PNG|BM|ÿØÿ)/.test(prefix)){
      return validate({kind:'page',format:'媒体文件',flags:['仅确认文件可访问，未识别图像、音频和视频中的数据。']},meta);
    }
    const {body,encoding}=decode(bytes,meta.type,meta.partial),s=body.trimStart();
    let result;
    if(!s)err('响应内容为空。');
    if(/^version https:\/\/git-lfs\.github\.com\/spec\/v1\s+oid sha256:[a-f0-9]{64}\s+size (\d+)\s*$/i.test(s)){
      return validate({kind:'page',format:'Git LFS',flags:['这是文件索引，尚未读到实际内容。可在原库下载后核对。']},meta);
    }
    if(s.startsWith('{')||s.startsWith('['))result=proofJSON.parse(s,meta.url,check,meta.partial);
    else if(s.startsWith('<')||/^text\/html/.test(mime(meta.type))){
      if(typeof proofHTML!=='undefined')result=proofHTML.parse(body,meta.url,check,spec);
      else result=plainText(body.replace(/<[^>]{0,500}>/g,' '),check,'网页');
    }else{
      result=delimiter(body,check,meta);
      if(!result){
        if(/^text\//.test(mime(meta.type)))result=plainText(body,check);
        else err('文件内容无法识别为数据表。');
      }
    }
    result.encoding=encoding;
    return validate(result,meta);
  }
  return {limit,bookLimit,cap,read,validate,decode,rowsEnd,mime,plainText};
})();
