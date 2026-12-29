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
  const divided=line=>'第 '+line+' 行疑似另一张表的表头。请将不同表格分别另存，选定一张后核对。';
  function headerInfo(line){
    return {headerRow:line,flags:line>1?['从第 '+line+' 行读取表头，请核查上方的单位与口径。']:[]};
  }
  // A second heading need not share any requested name. Look for a row of
  // labels interrupting typed observations on both sides. Work on
  // parsed records, never physical text lines or the rows left by a filter.
  function blockGuard(head,check){
    const width=head.length,names=head.map(norm);
    const keys=new Set([...arr(check.keys),check.time,...arr(check.where).map(f=>f.column)].filter(Boolean).map(norm));
    const anchors=names.map(name=>keys.has(name));
    const keyed=anchors.includes(true);
    const declared=new Set([...arr(check.numbers).filter(x=>!arr(check.optional).includes(x)),check.time].filter(Boolean).map(norm));
    const expected=names.map(name=>declared.has(name));
    const canStart=expected.filter(Boolean).length>=2;
    const typed=x=>{
      if(!x||x.length>200||!/[0-9０-９]/.test(x))return false;
      if(proofAudit.number(x)||proofAudit.date(x))return true;
      const day=proofPlan.yearLastDay(x);
      return !!(day?.DMY||day?.MDY);
    };
    // One mixed measure is common. Require independent evidence from another
    // column, e.g. a return to its label, or codes giving way to a name.
    const form=x=>/^[A-Z]{1,6}$/.test(x)?'caps':/^\p{L}$/u.test(x)?'single':/\d/.test(x)?'code':
      /^[a-z]/.test(x)?'lower':/^[A-Z]/.test(x)?'upper':'other';
    function separates({labels,before},after){
      let breaks=0,signal=false,stableCode=false,shared=false;
      for(let i=0;i<width;i++){
        const a=before?.[i],b=after[i],x=labels[i];
        if(!x?.trim()||!proofAudit.present(b)||before&&!proofAudit.present(a))continue;
        if((before?typed(a):expected[i])&&typed(b)){
          if(norm(x)==='na')continue;
          breaks++;
          if(norm(x)===names[i])shared=true;
        }else if(!keyed||anchors[i]){
          const kind=form(x),left=form(before?a:head[i]),right=form(b);
          const coded=left===right&&['single','code','caps'].includes(left);
          const wider=before&&coded&&kind===left&&x.length>Math.max(a.length,b.length)+1;
          if(norm(x)===norm(a)||norm(x)===norm(b)||coded&&kind===left&&!wider)stableCode=true;
          const changes=before?kind!==left&&(kind===form(head[i])||coded):kind===left;
          if(norm(x)===names[i]||wider||kind!==right&&changes)signal=true;
        }
      }
      // With an empty first block, require two explicitly typed columns and
      // independent label evidence. Never infer this boundary from text alone.
      if(!before)return breaks>=2&&(signal||shared);
      if(breaks&&signal)return true;
      if(stableCode)return breaks>=2&&(shared||labels.every(x=>form(x)===form(labels[0])));
      return breaks>=2||breaks>0&&shared;
    }
    // Bound the witness window on either side. Sparse observations and unit
    // rows can occur next to a heading. Blank lines alone prove nothing.
    let last,ordinal=0;
    const pending=[];
    return (row,line)=>{
      ordinal++;
      while(pending.length&&ordinal-pending[0].at>5)pending.shift();
      if(row.some(typed)){
        for(const p of pending)if(separates(p,row))return p.line;
        last={row,at:ordinal};
      }else if((last?ordinal-last.at<=5:canStart&&ordinal<=5)&&row.length>1&&row.length<=width){
        const fields=row.filter(x=>x.trim());
        if(fields.length>=2&&fields.every(x=>x.length<=200&&/[\p{L}%‰]/u.test(x)&&!/[\r\n]/.test(x)&&proofAudit.present(x))&&
           new Set(fields.map(norm)).size===fields.length)
          pending.push({labels:row,before:last?.row,line,at:ordinal});
      }
    };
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
    let prev,first,choice,pending,conflict=false,count=0,cells=0,guard,guarded,split;
    for(const item of records){
      const {row,line}=item;
      ++count;
      if(!visit&&(count>100001||(cells+=row.length)>1800300))break;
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
      const current=choice||first;
      if(guarded!==current){
        guarded=current;
        guard=current?.row.length>1?blockGuard(current.row,check):null;
        split=null;
      }
      if(guard&&!split)split=guard(row,line);
      if(visit&&split)break;
      if(visit)visit(row,count);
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
    return selected?{...selected,supported:!!choice,split,conflict:conflict||!!selected.repeated}:null;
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
    if(!h){
      const i=rows.findIndex(row=>row.length>1);
      if(i>=0){
        const seen=new Map();
        rows[i].forEach((name,j)=>{
          const at='第 '+rowNumbers[i]+' 行候选表头的第 '+(j+1)+' 列';
          if(!name.trim())err(at+'缺少列名，请补齐后重试。');
          if(!field(name))err(at+'名称过长或含隐藏字符、敏感信息，请改用简短列名。');
          const id=norm(name);
          if(seen.has(id))err(at+'与第 '+seen.get(id)+' 列重名，请区分列名。');
          seen.set(id,j+1);
        });
      }
      err(uncertain);
    }
    if(h.split)err(divided(h.split));
    if(h.conflict)err(ambiguous);
    const first=(start<0?0:start)+h.index+1;
    const table=courseSheet.section(courseSheet.proofTable(h.row,data.slice(h.index+1)),
      rowNumbers.slice(first),grid.merges,margin);
    const head=headerInfo(h.line);
    if(table.notes)head.flags.push('已单列原表第 '+table.notes[0].line+' 行开始的 '+table.notes.length+' 行疑似尾注，未计入明细。');
    if(table.merges)head.flags.push('原表含纵向合并区域。未确认分组列前，合并续行的空格保持原样。');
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
  function paddedHead(sample,sep,check,inspect=false){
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
      if(width-left-right<2||!inspect&&row.filter(x=>x.length<=200&&wanted.has(norm(x))).length<2)continue;
      const h=locate(edgeRecords(sample.slice(offset),sep,left,right,width),check);
      if(h?.index===0&&(h.supported&&h.hits>=2||inspect&&offset===0))
        return {...h,line,offset,left,right,width,split:h.split&&h.split+line-1};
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
    if(verified?.split)err(divided(verified.split+h.line-1));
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
  // Some anonymous exports end a rectangular table with a separate
  // block of commented metadata. No mid-stream repair and no dropping
  // arbitrary rows. Confirm record boundaries with the real quote parser.
  function commentedFooter(text,sep,width){
    if(width<2||!/(?:\r\n?|\n)[\t ]*(?:\r\n?|\n)[\t ]*(?:#|\/\/|%)[ \t]/.test(text.slice(-2000)))return;
    let last=0,count=0,pos=-1,notes=0;
    for(const cell of courseSheet.delimitedRecords(text,sep)){
      if(count>100001)return;
      if(pos<0&&cell.row.length===width){last=cell.last;count++;continue}
      if(count<2||cell.row.length!==1||cell.line!==cell.last||++notes>8)return;
      const raw=cell.row[0];
      if(raw.length>240||!text.startsWith(raw,cell.offset)||!/^[ \t]*(?:#|\/\/|%)[ \t]+\S/.test(raw))return;
      if(pos<0){
        if(cell.line<=last+1)return;
        pos=cell.offset;
      }
    }
    return pos<0?null:{end:pos,notes};
  }
  function delimiter(input,check,meta,inspect=false){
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
        // Only after searching for an actual header may a wholly unrelated
        // padded rectangle be identified as a nonmatching companion.
        if(!h&&inspect)h=paddedHead(head,sep,check,true);
      }catch{continue}
      if(h&&(h.row.length>1||sep===single))candidates.push({...h,sep});
    }
    if(!candidates.length){
      if(meta.local&&!inspect){
        // A duplicate heading can make an otherwise rectangular sheet fail
        // detection. Diagnose it without inventing a replacement schema.
        for(const sep of [',','\t',';','|']){
          let first,next;
          try{
            const rows=courseSheet.delimitedRecords(head,sep);
            first=rows.next().value;next=rows.next().value;
          }catch{continue}
          const row=first?.row;
          if(!row||row.length<2||row.length!==next?.row?.length||
             !row.every(s=>s.trim()&&s.length<=200)||!row.some(s=>/\p{L}/u.test(s)))continue;
          const seen=new Map();
          for(const [i,v] of row.entries()){
            const key=norm(v.trim());
            if(seen.has(key))err('第 '+first.line+' 行表头的第 '+(i+1)+' 列与第 '+seen.get(key)+' 列重名，请区分列名。');
            seen.set(key,i+1);
          }
        }
      }
      if(/(?:csv|tab-separated-values)/i.test(meta.type)||/\.(?:csv|tsv)$/i.test(meta.filename||''))err(uncertain);
      return null;
    }
    // A one-column fallback is not a second possible multi-column schema.
    // In an archive, an unrelated pipe/semicolon table can have no hits at all.
    if(inspect&&candidates.some(h=>h.row.length>1)){
      for(let i=candidates.length-1;i>=0;i--)if(candidates[i].row.length===1)candidates.splice(i,1);
    }
    candidates.sort((a,b)=>b.hits-a.hits);
    const h=candidates[0],{line,sep,row,offset,conflict,hits}=h;
    if(h.split)err(divided(h.split));
    if(conflict||candidates[1]?.hits===hits)err(ambiguous);
    let content=sample.slice(offset);
    const foot=!meta.partial&&commentedFooter(content,sep,h.width||row.length);
    if(foot)content=content.slice(0,foot.end);
    if(inspect){
      // Keep no observation arrays between probes. A malformed or unbounded
      // member is unresolved, never evidence that a different member won.
      let n=0;
      const records=h.left||h.right?edgeRecords(content,sep,h.left,h.right,h.width):courseSheet.delimitedRecords(content,sep);
      for(const r of records){
        if(r.row.length!==row.length||++n>100001||n*row.length>1800300)err(uncertain);
      }
      return {kind:n>1?'rows':'empty',columns:row};
    }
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
    if(foot){
      table.partial=true;
      info.flags.push('末尾另有 '+foot.notes+' 行注释，仅核对前面的矩形数据区域。');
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
    if(!columns.every(x=>field(x)&&x.length<=200)||unique(columns.map(structured||table.exactCase?x=>x:norm)).length!==columns.length)err('列名重复、缺失或过长，请从原表选择一行明确的表头。');
    if((structured||table.exactCase)&&unique(columns.map(norm)).length!==columns.length)table.flags=[...arr(table.flags),'存在仅大小写或空格不同的属性，须按完整原名区分。'];
    if(!rows.every(x=>Array.isArray(x)&&x.length===columns.length))err('记录和表头的列数不一致。');
    const flags=unique([...arr(table.flags),...arr(table.warnings),...arr(meta.flags)].map(s=>label(s,220)).filter(Boolean));
    const partial=!!(table.partial||meta.partial||table.page?.partial);
    if(partial)flags.push('只读到部分数据，不能据此确认全量覆盖。');
    return {...table,columns,rows,flags:unique(flags),partial};
  }
  const textMember=/\.(?:csv|tsv|txt|json|geojson)$/i;
  const otherTable=/\.(?:xlsx?|xlsb|xlsm|ods|parquet|dta|sav|sas7bdat|feather|arrow|jsonl|ndjson|zip|gz|7z|rar)$/i;
  // courseSheet.archive already validated this central directory. Its public
  // listing omits compressed lengths. Read those in the same insertion order
  // before expanding ANY member of a multi-file comparison.
  function probeBudget(bytes,members,candidates){
    if(candidates.size>6||Array.from(candidates).reduce((n,x)=>n+x.size,0)>limit)return false;
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
    const lower=Math.max(0,bytes.length-65557);
    let end=bytes.length-22;
    while(end>=lower&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length))end--;
    if(end<lower||u16(end+10)!==members.length)return false;
    let p=u32(end+16);
    for(const f of members){
      if(candidates.has(f)&&f.size>200*u32(p+20))return false;
      p+=46+u16(p+28)+u16(p+30)+u16(p+32);
    }
    return p===end;
  }
  function archiveRequirements(check){
    const values=unique([...arr(check.values),...arr(check.numbers)].filter(x=>!arr(check.optional).includes(x)));
    const names=unique([...values,...arr(check.keys),check.time,...arr(check.where).map(f=>f.column)].filter(Boolean));
    if(!values.length||names.length<2||check.issues?.length||!check.time&&(check.start||check.end)||
       names.some(x=>!field(x)||x.endsWith('（补标）'))||unique(names.map(norm)).length!==names.length)return null;
    return names.map(norm);
  }
  function tabularText(body,check){
    // A TXT file can be a real table. Look for a matching record or adjacent
    // delimited lines, not punctuation or subject words in isolated prose.
    const needed=archiveRequirements(check);
    for(const sep of [',','\t',';','|']){
      if(!body.includes(sep))continue;
      let previous=0;
      for(const {row}of courseSheet.delimitedRecords(body,sep)){
        if(row.length>1){
          if(previous>1)return true;
          const columns=row.map(x=>x.length<=200?norm(x):'');
          if(needed?.every(k=>columns.includes(k)))return true;
        }
        previous=row.length;
      }
    }
    return false;
  }
  function archiveSchema(data,file,meta,check){
    if(!data.length||data.length>limit||data[0]===80&&data[1]===75)err(uncertain);
    const {body}=decode(data,'',false),s=body.trimStart();
    if(!s||s.startsWith('<')||s.startsWith('%PDF'))err(uncertain);
    const txt=/\.txt$/i.test(file.name);
    if(s.startsWith('{')||s.startsWith('[')&&(!txt||/^\[\s*[\[{]/.test(s))){
      const t=proofJSON.parse(s,meta.url,check);
      if(t.kind==='dictionary'||t.kind==='object')return null;
      // An unresolved or preselected group could hide a competing schema.
      if(!['rows','empty'].includes(t.kind)||!t.columns.length||
         arr(t.flags).some(x=>/只核对该响应中的一组|仅展开第一数据集/.test(x)))err(ambiguous);
      return {kind:t.kind,columns:t.columns,partial:!!t.partial};
    }
    if(/\.(?:geo)?json$/i.test(file.name))err(uncertain);
    if(txt&&!tabularText(body,check))return null;
    const t=delimiter(body,check,{filename:file.name},true);
    if(!t||t.columns.length===1&&txt)err(uncertain);
    return t;
  }
  function sheetIndex(grid,format,check,meta){
    const list=arr(grid.sheets).filter(x=>typeof x==='string'&&x.length<=200);
    const names=meta.local?list:list.filter(x=>field(x)&&label(x,200)===x);
    return {kind:'index',format,partial:true,sheetOptions:names,
      flags:[(check.sheet?'未找到指定的可见工作表。':'请先选定工作表。')+'只核对了目录，未读取数据行。']};
  }
  async function zipped(bytes,meta,check,spec,extra){
    if(meta.partial)err('压缩包下载不完整，请缩小范围。');
    let ar;
    try{ar=courseSheet.archive(bytes)}catch{err('压缩包不完整、过大或格式不支持。')}
    if(ar.has('mimetype')&&ar.has('content.xml')&&!ar.has('xl/workbook.xml')&&courseSheet.proofODS){
      if(bytes.length>limit)err(failLimit);
      const grid=await courseSheet.proofODS(bytes,{...check,showSheetIndex:true});
      if(grid.indexOnly||meta.pickSheet&&grid.sheets?.length>1)return sheetIndex(grid,'ODS',check,meta);
      const x=proofSheet(grid,check);
      return {kind:'rows',format:'ODS',section:x.sheet,...x,partial:!!grid.sampled||x.sheets?.length>1};
    }
    if(ar.has('xl/workbook.xml')){
      const name=check.sheet||'';
      const grid=extra?.xlsxGrid?await extra.xlsxGrid(bytes,name):await courseSheet.proofGrid(bytes,name,meta.pickSheet?'pick':true);
      if(grid.indexOnly||meta.pickSheet&&grid.sheets?.length>1)return sheetIndex(grid,'XLSX',check,meta);
      if(name && grid.sheet!==name)err('工作表不符，尚未核对数据。');
      // A multi-sheet local file always prompts for a sheet. For public
      // records a first-tab preview is useful only with independent headers.
      const multi=!name && grid.sheets?.length>1;
      const wanted=multi?archiveRequirements(check):null;
      if(multi&&(meta.local||!wanted))return sheetIndex(grid,'XLSX',check,meta);
      let x;
      try{x=proofSheet(grid,check)}
      catch(e){if(!multi)throw e;return sheetIndex(grid,'XLSX',check,meta)}
      if(multi){
        const names=new Set(x.columns.map(norm));
        if(!wanted.every(k=>names.has(k)))return sheetIndex(grid,'XLSX',check,meta);
        x.sheetOptions=sheetIndex(grid,'XLSX',check,meta).sheetOptions;
      }
      if(grid.sampled)x.flags.unshift('大表只读开头 2 MiB 内至多 1000 个完整行。计数和键检查只代表这段样本。');
      return {kind:'rows',format:'XLSX',section:x.sheet,...x,partial:!!grid.sampled||x.sheets?.length>1,...(grid.sampled?{sampled:true}:{})};
    }
    if(bytes.length>limit)err(failLimit);
    const members=ar.list(),files=members.filter(x=>!x.name.endsWith('/')&&!x.name.startsWith('__MACOSX/'));
    if(files.some(f=>/^[a-z]:|[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/i.test(f.name)))err('压缩包内含无效路径。');
    const usable=files.filter(x=>textMember.test(x.name));
    const sheets=files.filter(x=>otherTable.test(x.name)||textMember.test(x.name)&&!/\.txt$/i.test(x.name));
    const candidates=new Set([...sheets,...usable]);
    const ordered=[...candidates,...files.filter(f=>!candidates.has(f))];
    const entries=ordered.slice(0,30).map((f,i)=>({title:label(f.name,140)||'文件 '+(i+1),bytes:f.size,
      ...(candidates.has(f)?{code:'候选'}:{})}));
    function directory(why){
      // Show unresolved matches first even when the directory is abbreviated
      // for a receipt. The plain-text export also needs the member names.
      const priority=e=>e.code==='原列匹配'?0:e.code==='尚未判明'?1:e.code==='候选'?2:3;
      entries.sort((a,b)=>priority(a)-priority(b));
      const names=entries.filter(e=>e.code&&e.code!=='说明或元数据').slice(0,3).map(e=>e.title);
      return {kind:'archive',format:'ZIP',columns:[],rows:[],entries,
        flags:[why,...(names.length?['候选文件包括 '+names.join('、')+'。']:[]),
          '包内共 '+files.length+' 个文件，'+candidates.size+' 个候选。'+(files.length>30?'仅列前 30 项。':'')+'请解压所需表后单独核对。']};
    }
    function selected(f,table,reason){
      const entry=entries[ordered.indexOf(f)];
      entry.code='已选';
      return {...table,format:'ZIP · '+table.format,section:entry.title,entries,
        partial:files.length>1||table.partial,flags:[reason,'包内文件为 '+entry.title+'。',...(table.section?['文件内记录组为 '+table.section+'。']:[]),...arr(table.flags)]};
    }
    const large=sheets.length===1&&/\.(csv|tsv)$/i.test(sheets[0].name)&&sheets[0].size>limit&&sheets[0].size<=48*1048576?sheets[0]:null;
    if(large){
      // Preserve the dedicated large-table path only for a single data file.
      // A TXT companion can itself be another table; check small notes first.
      const notes=new Set(usable.filter(f=>f!==large));
      const size=Array.from(notes).reduce((n,f)=>n+f.size,0);
      if(notes.size>5||size>262144||large.size+size>48*1048576||notes.size&&!probeBudget(bytes,members,notes))
        return directory('大型数据表的附带文件超出说明文件比对上限。');
      for(const f of notes){
        try{
          if(archiveSchema(await ar.unpack(f.name),f,meta,check))return directory('大型数据表旁另有表格，需确认文件。');
          entries[ordered.indexOf(f)].code='说明或元数据';
        }catch{return directory('大型数据表的附带文件结构无法核实。')}
      }
      const data=await ar.flatTable(large.name);
      const {body,encoding}=decode(data,'',false);
      const table=delimiter(body,check,{...meta,expanded:true,filename:large.name});
      return selected(large,{...table,encoding},'只核对压缩包内的一个数据文件。');
    }
    const inner=(f,data)=>read(data,{...meta,type:'',inner:true,filename:f.name},check,spec,extra);
    if(usable.length===1&&candidates.size===1&&usable[0].size<=limit&&(!/\.txt$/i.test(usable[0].name)||files.length===1)){
      const f=usable[0],data=await ar.unpack(f.name);
      if(!data||data.length>limit||data[0]===80&&data[1]===75)err(failLimit);
      return selected(f,await inner(f,data),'只核对压缩包内的一个数据文件。');
    }
    if(usable.length<2||candidates.size!==usable.length)return directory('候选文件的格式或大小不支持直接比对。');
    const required=archiveRequirements(check);
    if(!required)return directory('缺少至少两个可独立核对的必需原列名，无法确定表格。');
    if(!probeBudget(bytes,members,candidates))return directory('候选数、解压总量或压缩比超出多表比对上限。');
    // A tie stays a tie even if one file has more rows, optional fields,
    // dates in the requested interval, or a more suggestive name.
    let winner=null,unresolved=false,matches=0;
    for(const f of candidates){
      const entry=entries[ordered.indexOf(f)];
      try{
        const data=await ar.unpack(f.name);
        const t=archiveSchema(data,f,meta,check);
        if(!t){entry.code='说明或元数据';continue}
        const names=t.columns.map(norm);
        if(unique(names).length!==names.length||t.columns.some(x=>!field(x)))err(uncertain);
        if(!required.every(k=>names.includes(k))){
          if(t.partial)err(uncertain);
          entry.code='必需列不齐';continue;
        }
        entry.code='原列匹配';matches++;
        if(t.kind==='rows'&&matches===1)winner={f,data};
      }catch{entry.code='尚未判明';unresolved=true}
    }
    if(matches>1)return directory('多个候选的原列均匹配，无法唯一确定表格。');
    if(unresolved)return directory('部分候选的结构无法核实，无法排除其他表格。');
    if(!winner)return directory('没有找到同时具备全部必需原列和数据行的表。');
    try{
      const table=await inner(winner.f,winner.data);
      if(table.kind!=='rows'||!required.every(k=>table.columns.some(x=>norm(x)===k)))err(uncertain);
      return selected(winner.f,table,'比对 '+candidates.size+' 个候选，仅此表具备全部 '+required.length+' 个必需原列。只核对该文件，未合并其他表。');
    }catch{return directory('所选成员未通过完整表格校验，未使用其他表替代。')}
  }
  // Only decompress a single, limited text file. Validate the byte count and
  // pass decompression through the runtime's checksum-validating codec.
  async function gunzip(bytes,meta){
    if(meta.partial||bytes.length<18||bytes[2]!==8||bytes[3]&224)err('GZIP 文件不完整或格式不符。');
    if(typeof DecompressionStream==='undefined')err('当前环境不能解压 GZIP，请先解压为文本表。');
    const size=new DataView(bytes.buffer,bytes.byteOffset+bytes.byteLength-4,4).getUint32(0,true);
    if(!size||size>limit||size>Math.max(65536,bytes.length*160))err('GZIP 展开后过大，请缩小范围。');
    const result=new Uint8Array(size);
    let r,pos=0;
    try{
      r=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      for(;;){
        const {done,value}=await r.read();
        if(done)break;
        if(pos+value.length>size){await r.cancel();err(failLimit)}
        result.set(value,pos);pos+=value.length;
      }
    }catch{err('GZIP 校验失败，请下载完整文件。')}
    if(pos!==size||result.includes(0)||(result[0]===31&&result[1]===139)||/^(?:PK\x03\x04|%PDF|GIF8|RIFF|.PNG|BM)/.test(String.fromCharCode(...result.slice(0,5))))
      err('只支持单层压缩的文本数据。');
    return result;
  }
  // Whitespace is a separator only in strongly rectangular numeric data.
  // Never tokenize arbitrary prose, fill missing cells, or coalesce columns.
  function spaceTable(input,check,meta){
    const head=input.slice(0,4096);
    if(meta.partial||!input||!head.includes('\n')||/[,|;\t<>"\x00]/.test(head))return null;
    if(/\.(?:csv|tsv)(?:\.gz)?(?:$|\?)/i.test(meta.url||'')||/csv|tab-separated/i.test(meta.type||''))return null;
    const line0=head.split(/\r?\n/).find(x=>x.trim());
    if(!line0||line0.length>=2048)return null;
    const columns=line0.trim().split(/ +/),n=columns.length;
    if(n<3||n>160||new Set(columns).size!==n||columns.some(k=>!field(k)||k.length>96||!/^#?[\p{L}_][\p{L}\p{M}\p{N}_.()%/+-]*$/u.test(k)))return null;
    const wanted=unique([...arr(check.keys),...arr(check.values),...arr(check.numbers),check.time].filter(Boolean));
    const hash=columns[0].startsWith('#');
    const matched=wanted.filter(v=>columns.includes(v)).length;
    if(matched<2&&(!hash||n<4))return null;
    const guard=blockGuard(columns,check);
    let line=0,start=0,total=0,mark='',twoNumeric=0;
    const rows=[];
    for(const hit of input.matchAll(/[^\n]*\n|[^\n]+$/g)){
      if(++line>110000)err(failLimit);
      const s=hit[0].trim();
      if(!s)continue;
      if(!start){start=line;continue}
      const fields=s.split(/ +/);
      if(fields.length!==n||fields.some(x=>x.length>240||/[\x00-\x1f|;,"<>]/.test(x)))return null;
      if(hash&&line===start+1&&s.startsWith('#')&&fields[0]!==columns[0]&&fields.every(x=>!proofAudit.number(x)&&!/\d{3,}|[={}\[\]]/.test(x))){
        mark='第 '+line+' 行是带注记的辅助行，未当作观测。';continue;
      }
      if(s.startsWith('#')||fields.some((v,i)=>v===columns[i]&&i===0))return null;
      const split=guard(fields,line);
      if(split)err(divided(split));
      if(fields.filter(x=>proofAudit.number(x)).length>=2)twoNumeric++;
      total++;
      if(total>85000||n*total>1450000)err(failLimit);
      rows.push(fields);
    }
    if(total<2||twoNumeric<Math.ceil(.8*total))return null;
    return {columns,rows,kind:'rows',format:'空格分列文本',headerRow:start,exactCase:true,flags:[
      '按连续空格分列，已检查各行宽度。还需按原说明核对单位和数值型缺失码。',...(mark?[mark]:[])]};
  }

  async function read(bytes,meta,check,spec,extra={}){
    if(!(bytes instanceof Uint8Array)||!bytes.length)err('来源未返回正文。');
    if(bytes.length>(meta.local?bookLimit:cap(meta.url)))err(failLimit);
    if(bytes.length>limit&&(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4))err(failLimit);
    if(bytes[0]===31&&bytes[1]===139){
      if(meta.compressed)err('只支持单层压缩的文本数据。');
      const unpacked=await gunzip(bytes,meta);
      const v=await read(unpacked,{...meta,type:'text/plain',filename:'',compressed:true},check,spec,extra);
      if(v.kind!=='rows'&&v.kind!=='empty'&&v.kind!=='object'&&v.kind!=='dictionary')err('GZIP 内容没有可核对的文本表。');
      return {...v,format:'GZIP · '+v.format,flags:[...arr(v.flags),'仅核对单个压缩文本的内容。']};
    }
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
      result=spaceTable(body,check,meta)||delimiter(body,check,meta);
      if(!result){
        if(/^text\//.test(mime(meta.type)))result=plainText(body,check);
        else err('文件内容无法识别为数据表。');
      }
    }
    result.encoding=encoding;
    // The publisher can name files in a machine-readable catalog even
    // when no download link is present in the visible page.
    if(typeof proofDistributions!=='undefined'&&meta.url&&!meta.local&&!meta.partial&&!result.accessRestricted&&
       (s.startsWith('<')||s.startsWith('{')||s.startsWith('['))&&
       !/(?:"?password"?|登录后访问|请先登录|access denied|captcha|sign in required)/i.test(String(result.title||''))){
      const files=proofDistributions.extract({text:body,type:meta.type,url:meta.url,spec});
      if(files.length)result.distributions=files;
    }
    if(!meta.local&&!meta.partial&&result.kind==='page'&&result.format==='说明页'&&result.cues?.length){
      const locations=result.cues.map(term=>({term,lines:[]}));
      // Physical line numbers apply only to an unchanged text file.
      let line=0;
      for(const raw of body.matchAll(/[^\n\r]*(?:\r\n|[\r\n]|$)/g)){
        if(++line>120000||locations.every(a=>a.lines.length>=4))break;
        const row=norm(raw[0]);
        for(const a of locations)if(a.lines.length<4&&row.includes(norm(a.term)))a.lines.push(line);
      }
      const hits=locations.filter(a=>a.lines.length);
      if(hits.length)result.lineHits=hits;
    }
    return validate(result,meta);
  }
  return {limit,bookLimit,cap,read,validate,decode,rowsEnd,mime,plainText};
})();
