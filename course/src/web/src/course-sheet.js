/* Local, offline only. The sibling native implementation is course_sheet.py. */
const courseSheet = (() => {
  const MB = 1048576;
  const MAX_FILE = 8388608;
  const MAX_XML = 16777216;
  const MAX_ROWS = 100000;
  const MAX_COLS = 300;
  const MAX_CELLS = 1800000;
  const TOO_BIG = "单表最多 10 万行、300 列、180 万格，每格不超过 32767 个字符。";
  const HEADERS = "表头必须为非空文本，每列名称不超过 200 字，不能有隐藏字符、重复或仅大小写/全半角不同的列名。";
  const WIDTH = "有行的列数与表头不一致，请检查分隔符或空列。";
  const EMPTY = "没有数据行，请提供带表头和数据的样本。";
  const ENCODING = "请提供合法的 UTF-8 文本表格。";
  const JSON_ERR = "JSON 需为扁平对象数组。各行键名应一致且不重复，值不能嵌套。";
  const XLS_ERR = "请使用完整、未加密的普通 XLSX 文件，或转为 UTF-8 CSV。";
  const XLS_LIMIT = "工作簿过大，请另存为只含相关列的小表。";
  const SHEET_ERR = "请从文件的可见工作表中选择。";
  const CSV_ERR = "分隔符或双引号格式错误，请检查 CSV/TSV。";
  const SIZE_ERR = "请提供本地 CSV、TSV、JSON 或 XLSX 文件，大小不超过 8 MB。";
  const LOAD_WARNINGS = [
    "文件有多个工作表，默认读取首个可见表，请确认所选工作表。",
    "公式、错误值或无效日期按缺失处理，未读取计算结果或访问链接。",
    "按原值读取，纯零占位格式保留补零，识别出的日期转为标准日期文本。请核对日期与百分比口径。",
    "未读取隐藏的工作表。"
  ];
  const MISSING = new Set(['', 'na', 'n/a', 'nan', 'null', '#n/a', '缺失', '…', '...', '—', '--', '.']);
  const NUMBER = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
  const BAD_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]/u;
  const BAD_HEAD = /[\t\n\r\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb]/;
  const HIDDEN_GLOBAL = new RegExp(BAD_HEAD.source,'g');
  function fail(message) { throw new Error(message); }
  const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, limit=32767) => typeof v === 'string' && v.length <= limit && !BAD_TEXT.test(v);
  function headers(columns) {
    if (!Array.isArray(columns) || !columns.length || columns.length > MAX_COLS) fail(HEADERS);
    const seen = new Set();
    for (const col of columns) {
      if (!text(col, 200) || !col.trim() || BAD_HEAD.test(col)) fail(HEADERS);
      const key = col.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
      if (!key || seen.has(key)) fail(HEADERS);
      seen.add(key);
    }
  }
  function checkSize(count, width) {
    if (count > MAX_ROWS || width > MAX_COLS || count * width > MAX_CELLS) fail(TOO_BIG);
  }
  function checkRow(row, width) {
    if (!Array.isArray(row) || row.length !== width) fail(WIDTH);
    for (const cell of row) {
      if (!text(cell)) fail(typeof cell === 'string' && cell.length > 32767 ? TOO_BIG : ENCODING);
    }
  }
  function pack(columns, rows) {
    headers(columns);
    if (!rows.length) fail(EMPTY);
    checkSize(rows.length, columns.length);
    for (const row of rows) checkRow(row, columns.length);
    return {columns, rows, sheets:[], sheet:'', warnings:[]};
  }

  const simple = s => s.normalize('NFKC').toLowerCase().replace(/[\s_./\\()（）\[\]·:：\-]+/g,'');
  function signature(s) {
    const key=simple(s), chars=Array.from(key), pairs=new Set();
    for (let i=1; i<chars.length; ++i) pairs.add(chars[i-1] + chars[i]);
    return {key,length:chars.length,pairs};
  }
  // A near match never becomes a selected field without an explicit choice.
  function suggest(columns, signatures, code, label) {
    const terms = [code,label].filter(Boolean).map(signature), ranked = [];
    signatures.forEach((col, i) => {
      if (!col.key) return;
      let best = 0;
      terms.forEach((term,j) => {
        if (term.key === col.key) best = Math.max(best, 1000 - j);
        else if (Math.min(term.length,col.length) >= 3) {
          let n = 0;
          for (const pair of col.pairs) if (term.pairs.has(pair)) ++n;
          const score = Math.floor(200 * n / (col.pairs.size + term.pairs.size));
          if (score >= 70) best = Math.max(best, score);
        }
      });
      if (best) ranked.push({best,i,col:columns[i]});
    });
    return ranked.sort((a,b) => b.best - a.best || a.i - b.i).slice(0,3).map(x => x.col);
  }
  function match(columns, fields, mapping, previewOnly=false) {
    if (!Array.isArray(fields) || fields.length>160) fail('最多同时核对 160 个字段。');
    if (!Array.isArray(mapping) || mapping.length>fields.length) fail('手动对应的列与目标字段不一致。');
    const result = [], assigned = new Set(), signatures = columns.map(signature);
    for (const [i,f] of fields.entries()) {
      if (!record(f)) fail('请核对字段说明。');
      const {name,column=''} = f;
      if (!text(name,500) || !name.trim() || !text(column,500)) fail('请核对字段名称或列名。');
      const manual = i < mapping.length ? mapping[i] : '';
      if (typeof manual !== 'string' || (manual && !columns.includes(manual))) fail('手动选择的列不在本表。');
      const actual = manual || (columns.includes(column) ? column : '');
      if (actual && assigned.has(actual) && !previewOnly) fail('多个字段对应同一实际列，请逐项检查，避免重复计数。');
      if (actual) assigned.add(actual);
      const suggestions = actual ? [] : suggest(columns,signatures,column,name);
      const status = manual ? 'mapped' : actual ? 'exact' : suggestions.length ? 'suggest' : column ? 'missing' : 'unspecified';
      result.push({name,column,actual,status,suggestions});
    }
    return {result, assigned};
  }
  // Header-only choices. Users may correct duplicate proposals before inspection.
  function preview(columns, fields) {
    headers(columns);
    return {fields:match(columns,fields,[],true).result};
  }
  function inspect(table, fields, options={}) {
    if (!record(table)) fail(HEADERS);
    const {columns,rows} = table;
    headers(columns);
    if (!Array.isArray(rows) || !rows.length) fail(EMPTY);
    checkSize(rows.length, columns.length);
    const opts = options ?? {}, allowed = ['mapping','keys','numeric','year','start','end','minimum'];
    if (!record(opts) || Object.keys(opts).some(k => !allowed.includes(k))) fail('表格核验选项无效。');
    const {mapping=[], keys=[], numeric=[], start=null, end=null, minimum=0} = opts, year = opts.year ?? '';
    for (const [selection,limit] of [[keys,4],[numeric,160]]) {
      if (!Array.isArray(selection) || selection.length>limit || new Set(selection).size !== selection.length ||
          Array.from(selection).some(k => !columns.includes(k))) fail('请选择不重复的有效列，合并键最多 4 列。');
    }
    if (typeof year !== 'string' || (year && !columns.includes(year))) fail('年份列不在本表。');
    if ((start !== null || end !== null) && (!year || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 1000 || start > end || end > 9999)) fail('请选择年份列并同时填写有序的四位起止年份。');
    if (!Number.isInteger(minimum) || minimum<0 || minimum>9999999) fail('最低记录数应为 0 至 9999999 的整数。');
    const {result, assigned} = match(columns, fields, mapping);
    for (const entry of result) Object.assign(entry,{valid:0,missing:0,numeric:0});
    if (numeric.some(k => !assigned.has(k))) fail('数值检查只能选已对应的实际字段。');
    const idx = keys.map(k => columns.indexOf(k)), yi = columns.indexOf(year);
    const checks = result.filter(v => v.actual).map(v => [columns.indexOf(v.actual), v, numeric.includes(v.actual)]);
    const ready = !!result.length && assigned.size === result.length;
    const counts = new Map(), good = new Map(), years = new Set();
    let validRows=0, scopedRows=0, outside=0, bad=0, invalidYears=0, invalidNumeric=0, special=false;
    for (const row of rows) {
      checkRow(row,columns.length);
      let y = null;
      if (year) {
        const raw = row[yi].trim();
        if (!/^[1-9][0-9]{3}$/.test(raw)) { ++invalidYears; continue; }
        y = Number(raw);
        if (start !== null && (y<start || y>end)) { ++outside; continue; }
        years.add(y);
      }
      ++scopedRows;
      let goodRow = ready;
      for (const [pos,entry,needNumber] of checks) {
        const v = row[pos].trim();
        if (MISSING.has(v.toLowerCase()) || (BAD_HEAD.test(v) && !v.replace(HIDDEN_GLOBAL,'').trim())) {
          if (v) special=true;
          ++entry.missing;
          goodRow=false;
        } else {
          ++entry.valid;
          if (NUMBER.test(v) && Number.isFinite(Number(v))) ++entry.numeric;
          else if (needNumber) { ++invalidNumeric; goodRow=false; }
        }
      }
      if (goodRow) ++validRows;
      if (keys.length) {
        const parts = idx.map(p => row[p].trim());
        if (parts.some(s => MISSING.has(s.toLowerCase()) || BAD_HEAD.test(s))) {
          if (parts.some(s => s && MISSING.has(s.toLowerCase()))) special=true;
          ++bad;
          continue;
        }
        const key = JSON.stringify(parts);
        counts.set(key, (counts.get(key)||0) + 1);
        if (goodRow) good.set(key,y);
      }
    }
    // Exclude every row with an ambiguous key, even if just one duplicate is complete.
    const unique = keys.length ? Array.from(counts.values()).filter(n => n===1).length : null;
    const duplicateKeys = keys.length ? counts.size - unique : null;
    const eligible = [];
    for (const [key,y] of good) if (counts.get(key)===1) eligible.push(y);
    const complete = ready && keys.length ? eligible.length : null;
    const lo = years.size ? Math.min(...years) : null, hi = years.size ? Math.max(...years) : null;
    const span = [], first = start ?? lo, last = end ?? hi;
    if (first !== null) for (let y=first; y<=last; ++y) span.push(y);
    const missingYears = span.filter(y => !years.has(y)), validYears = new Set(eligible);
    const completeGaps = complete !== null && span.length ? span.filter(y => !validYears.has(y)) : null;
    const period = years.size ? {start:lo,end:hi,count:years.size,gaps:missingYears} : null, issues = [];
    if (!result.length) issues.push('尚未指定需要核对的字段。');
    else if (!ready) issues.push('仍有字段未对应，候选列需要手动确认。');
    if (!keys.length) issues.push('尚未选择主键，不能判断记录是否唯一。');
    if (invalidYears) issues.push('非四位年份或空年份已排除。');
    if (!scopedRows) issues.push('所选范围没有可检查的数据行。');
    if (missingYears.length) issues.push('样本缺少年份，请确认是否要求逐年覆盖。');
    if (bad) issues.push('已排除含空值或隐藏字符的键。');
    if (duplicateKeys) issues.push('重复键整组排除，请确认是否需要联合键或预先汇总。');
    if (result.some(v => v.missing)) issues.push('有字段存在缺失值。');
    if (invalidNumeric) issues.push('指定数值列含非数值，相关行已排除。');
    if (complete === 0) issues.push('没有同时满足字段与唯一键的记录。');
    if (completeGaps && completeGaps.length !== missingYears.length) issues.push('部分年份缺少完整、唯一的记录。');
    if (minimum && complete === null) issues.push('仅凭当前字段或主键，无法判断是否达到最低记录数。');
    else if (minimum && complete<minimum) issues.push('尚未达到可核实的最低记录数。');
    const warnings = Array.isArray(table.warnings) ? table.warnings.filter(w => LOAD_WARNINGS.includes(w)) : [];
    if (special) warnings.push('已将空白、仅含隐藏字符、NA、N/A、NaN、NULL、#N/A、缺失、…、...、—、-- 和单独的小数点视为空，请核对编码。');
    if (checks.some(([,v,required]) => !required && v.numeric>0 && v.numeric<v.valid)) {
      warnings.push('有列同时含数值和文本，当前按非空计入。需要纯数值时请指定数值列。');
    }
    return {rows:rows.length, columns:columns.length, fields:result, keys,
      duplicateKeys, badKeys:keys.length ? bad : null, unique, complete, completeRows:ready ? validRows : null,
      minimum, numeric, invalidNumeric, year, start, end, period, missingYears, completeGaps,
      scopedRows, outside, invalidYears, issues, warnings};
  }

  // The proof reader needs record boundaries, including embedded CR/LF in a
  // quoted field. Local imports still require the first record to be a header.
  function* delimitedRecords(source, split) {
    const n=source.length;
    let at=0, line=1;
    while (at<n) {
      if (source[at]==='\r' || source[at]==='\n') {
        if (source[at]==='\r' && source[at+1]==='\n') ++at;
        ++at; ++line; continue;
      }
      const row=[], offset=at, firstLine=line;
      while (true) {
        if (row.length>=MAX_COLS) fail(TOO_BIG);
        if (source[at]==='"') {
          const first = ++at;
          let end;
          for (;;) {
            end=source.indexOf('"',at);
            if (end<0) fail(CSV_ERR);
            if (end-first>65534) fail(TOO_BIG);
            at = end+1;
            if (source[at]!=='"') break;
            ++at;
          }
          const value=source.slice(first,end).replace(/""/g,'"');
          if (/[\r\n]/.test(value)) line+=value.match(/\r\n?|\n/g).length;
          row.push(value);
        } else {
          const first=at;
          while (at<n && source[at]!==split && !'"\r\n'.includes(source[at])) ++at;
          if (at-first>32767) fail(TOO_BIG);
          row.push(source.slice(first,at));
        }
        if (at===n || source[at]==='\r' || source[at]==='\n') break;
        if (source[at]!==split) fail(CSV_ERR);
        ++at;
      }
      yield {row,offset,line:firstLine,last:line};
    }
  }
  function delimited(source, split) {
    const rows=[];
    let columns=[];
    for (const {row} of delimitedRecords(source,split)) {
      if (!columns.length) {
        columns=row;
        headers(columns);
      } else {
        if (row.length!==columns.length) fail(WIDTH);
        checkSize(rows.length+1,columns.length);
        rows.push(row);
      }
    }
    return pack(columns,rows);
  }

  // Keep the spelling of numeric identifiers (including long integers), the
  // original property order, and check for duplicate keys before any overwrite.
  function flatJSON(source) {
    const n=source.length, rows=[];
    let at=0, columns=[];
    const primitive = /true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
    function space() { while (at<n && ' \t\n\r'.includes(source[at])) ++at; }
    function take(symbol) {
      space();
      if (source[at]!==symbol) return false;
      ++at;
      return true;
    }
    function string() {
      if (source[at]!=='"') fail(JSON_ERR);
      const first=at++;
      while (at<n) {
        const ch=source[at++];
        if (ch==='"') {
          try { return JSON.parse(source.slice(first,at)); }
          catch { fail(JSON_ERR); }
        }
        if (ch==='\\') ++at;
      }
      fail(JSON_ERR);
    }
    if (!take('[')) fail(JSON_ERR);
    if (!take(']')) {
      do {
        if (!take('{')) fail(JSON_ERR);
        const row=new Map();
        do {
          space();
          const key=string();
          if (!text(key,200) || row.has(key) || !take(':')) fail(JSON_ERR);
          if (row.size>=MAX_COLS) fail(TOO_BIG);
          space();
          primitive.lastIndex=at;
          const token=primitive.exec(source);
          if (token) {
            at=primitive.lastIndex;
            row.set(key,token[0]==='null' ? '' : token[0]);
          } else row.set(key,string());
        } while (take(','));
        if (!take('}')) fail(JSON_ERR);
        if (!columns.length) {
          columns=Array.from(row.keys());
          headers(columns);
        }
        if (row.size!==columns.length || columns.some(key => !row.has(key))) fail(JSON_ERR);
        checkSize(rows.length+1,columns.length);
        rows.push(columns.map(key => row.get(key)));
      } while (take(','));
      if (!take(']')) fail(JSON_ERR);
    }
    space();
    if (at!==n) fail(JSON_ERR);
    return pack(columns,rows);
  }

  function decode(bytes, error=ENCODING, name=false) {
    try { return new TextDecoder('utf-8',{fatal:true,ignoreBOM:name}).decode(bytes); }
    catch { fail(error); }
  }
  // Read only the OOXML parts used here. Nothing gets extracted to a path.
  const crcTable = Uint32Array.from({length:256}, (_,i) => {
    for (let b=0;b<8;++b) i=(i>>>1)^((i&1) ? 0xedb88320 : 0);
    return i>>>0;
  });
  function crc32(bytes) {
    let acc=0xffffffff;
    for (const byte of bytes) acc=(acc>>>8)^crcTable[(acc^byte)&255];
    return (~acc)>>>0;
  }
  async function inflate(compressed,size) {
    if (typeof DecompressionStream==='undefined') fail('此浏览器不能解压 XLSX，请改用 UTF-8 CSV。');
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let n=0;
    const bytes=new Uint8Array(size);
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        n+=value.length;
        if (n>size) { await reader.cancel(); fail(XLS_LIMIT); }
        bytes.set(value,n-value.length);
      }
    } finally { reader.releaseLock(); }
    if (n!==size) fail(XLS_ERR);
    return bytes;
  }
  // Public trial only. Verify the whole entry's CRC and declared length,
  // but keep only a bounded prefix of one conventional worksheet. Ordinary
  // file imports still reject large sheets to avoid presenting partial data.
  async function prefixSheet(payload,method,size,crc) {
    if(size>128*MB)fail(XLS_LIMIT);
    const head=new Uint8Array(2*MB);
    let n=0,acc=0xffffffff;
    const take=part=>{
      if(n+part.length>size)fail(XLS_ERR);
      if(n<head.length)head.set(part.subarray(0,head.length-n),n);
      for(const b of part)acc=(acc>>>8)^crcTable[(acc^b)&255];
      n+=part.length;
    };
    if(method===8){
      if(typeof DecompressionStream==='undefined')fail(XLS_ERR);
      const reader=new Blob([payload]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          take(value);
        }
      }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
    }else take(payload);
    if(n!==size||((~acc)>>>0)!==crc)fail(XLS_ERR);
    const marker=[60,47,114,111,119,62]; // </row> in UTF-8
    let end=0,count=0;
    for(let i=0;i<=head.length-marker.length;i++){
      if(head[i]===60&&marker.every((v,j)=>head[i+j]===v)){
        end=i+marker.length;
        if(++count>=1000)break;
      }
    }
    if(!end)fail(XLS_LIMIT);
    const source=decode(head.subarray(0,end),XLS_ERR,true);
    if(/<!|<\/sheetData\s*>/.test(source)||!/<sheetData(?:\s[^<>]*)?>/.test(source))fail(XLS_ERR);
    return new TextEncoder().encode(source+'</sheetData></worksheet>');
  }
  function archive(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
    const members=new Map(), lower=Math.max(0,bytes.length-65557);
    let end=bytes.length-22;
    while (end>=lower && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==bytes.length)) --end;
    if (end<lower || u16(end+4) || u16(end+6) || u16(end+8)!==u16(end+10)) fail(XLS_ERR);
    const count=u16(end+10), central=u32(end+16);
    if (count>4096 || u32(end+12)>MB) fail(XLS_LIMIT);
    if (central+u32(end+12)!==end) fail(XLS_ERR);
    let p=central, total=0;
    for (let i=0;i<count;++i) {
      if (p+46>end || u32(p)!==0x02014b50) fail(XLS_ERR);
      const method=u16(p+10), crc=u32(p+16), compressed=u32(p+20), size=u32(p+24);
      const len=u16(p+28), local=u32(p+42), next=p+46+len+u16(p+30)+u16(p+32);
      if (next>end || !len || (u16(p+8)&1) || ![0,8].includes(method) || u16(p+34)) fail(XLS_ERR);
      const name=decode(bytes.subarray(p+46,p+46+len),XLS_ERR,true);
      if (members.has(name) || name.startsWith('/') || name.includes('\0') ||
          name.includes('\\') || name.split('/').includes('..')) fail(XLS_ERR);
      members.set(name,{local,method,compressed,size,crc});
      p=next;
    }
    if (p!==end) fail(XLS_ERR);
    async function unpack(name,trial=false,flat=false) {
      if (!members.has(name)) fail(XLS_ERR);
      const {local,method,compressed,size,crc}=members.get(name);
      const sample=trial&&size>MAX_XML;
      total+=sample?2*MB:size;
      // An explicitly selected flat table is decoded as delimited text only.
      // XML and all other archives keep the original smaller strict limits.
      if(flat){
        if(!/\.(?:csv|tsv)$/i.test(name)||size>48*MB||total>48*MB)fail(XLS_LIMIT);
      }else if((!sample&&size>MAX_XML)||total>24*MB)fail(XLS_LIMIT);
      if (local+30>central || u32(local)!==0x04034b50 || (u16(local+6)&1) || u16(local+8)!==method) fail(XLS_ERR);
      const first=local+30, nameEnd=first+u16(local+26), start=nameEnd+u16(local+28);
      if (start+compressed>central || decode(bytes.subarray(first,nameEnd),XLS_ERR,true)!==name) fail(XLS_ERR);
      const payload=bytes.subarray(start,start+compressed);
      if(sample)return prefixSheet(payload,method,size,crc);
      const raw=method===8 ? await inflate(payload,size) : payload;
      if (raw.length!==size || crc32(raw)!==crc) fail(XLS_ERR);
      return raw;
    }
    async function xml(name,expected,sample=false) {
      const source=decode(await unpack(name,sample&&expected==='worksheet'),XLS_ERR);
      if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(source)) fail(XLS_ERR);
      let tags=0;
      for (let j=0;j<source.length;++j) if (source[j]==='<' && ++tags>600000) fail(XLS_LIMIT);
      const doc=new DOMParser().parseFromString(source,'application/xml');
      if (doc.documentElement?.localName!==expected || doc.querySelector('parsererror')) fail(XLS_ERR);
      return doc.documentElement;
    }
    return {has:name=>members.has(name),xml,unpack,flatTable:name=>unpack(name,false,true),list:()=>Array.from(members,([name,x])=>({name,size:x.size}))};
  }
  function* children(node,name) {
    for (let c=node?.firstElementChild;c;c=c.nextElementSibling) {
      if (!name || c.localName===name) yield c;
    }
  }
  function child(node,name) { return children(node,name).next().value; }
  function content(node) {
    if (node?.childElementCount) fail(XLS_ERR);
    return node?.textContent||'';
  }
  function rich(node) {
    let s='';
    for (const c of children(node)) {
      if (c.localName==='t') s+=content(c);
      else if (c.localName==='r') s+=content(child(c,'t'));
    }
    return s;
  }
  function unsigned(raw) {
    if (typeof raw!=='string' || !/^[0-9]{1,9}$/.test(raw)) fail(XLS_ERR);
    return Number(raw);
  }
  function readFormats(styles) {
    const formats=new Map(), result=[];
    for (const entry of children(child(styles,'numFmts'),'numFmt')) {
      const key=unsigned(entry.getAttribute('numFmtId'));
      if (formats.has(key)) fail(XLS_ERR);
      formats.set(key,entry.getAttribute('formatCode')||'');
    }
    for (const entry of children(child(styles,'cellXfs'),'xf')) {
      const idx=unsigned(entry.getAttribute('numFmtId')??'0');
      const code=formats.get(idx)||'';
      if (!idx) result.push('');
      else if (/^0{2,64}$/.test(code)) result.push(code.length);
      else if ((idx>=14 && idx<=17) || idx===22 || (idx>=27 && idx<=36) || (idx>=50 && idx<=58) ||
          /[yd]/i.test(code.slice(0,512).replace(/"[^"]*"|\\.|\[[^\]]*\]/g,''))) result.push('date');
      else result.push('raw');
    }
    return result;
  }
  function excelDate(raw,epoch1904) {
    if (!NUMBER.test(raw)) return '';
    const value=Number(raw);
    if (!(value>=0 && value<3000000)) return '';
    const stamp=Math.floor(value*86400000+.5), day=Math.floor(stamp/86400000);
    if (!epoch1904 && day===60) return ''; // Excel's fictitious 1900-02-29
    const base=epoch1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,31) - (day>60 ? 86400000 : 0);
    const date=new Date(base+stamp);
    if (date.getUTCFullYear()>9999) return '';
    return date.toISOString().slice(0,stamp%86400000 ? -1 : 10);
  }
  function cellValue(cell,shared,formats,epoch1904,flags) {
    const kind=cell.getAttribute('t')??'n';
    if (child(cell,'f') || kind==='e') { flags.add(1); return ''; }
    if (kind==='inlineStr') return rich(child(cell,'is'));
    const v=content(child(cell,'v'));
    if (!v) return '';
    if (kind==='s') {
      const index=unsigned(v);
      if (index>=shared.length) fail(XLS_ERR);
      return shared[index];
    }
    if (kind==='b') {
      if (!['0','1'].includes(v)) fail(XLS_ERR);
      return v==='1' ? 'true' : 'false';
    }
    if (kind==='str' || kind==='d') return v;
    if (kind!=='n' || !NUMBER.test(v)) fail(XLS_ERR);
    const index=unsigned(cell.getAttribute('s')??'0');
    if (index && index>=formats.length) fail(XLS_ERR);
    const fmt=formats[index];
    if (fmt) {
      flags.add(2);
      if (typeof fmt==='number' && /^[0-9]+(?:\.0+)?$/.test(v)) return v.split('.')[0].padStart(fmt,'0');
      if (fmt==='date') {
        const stamp=excelDate(v,epoch1904);
        if (!stamp) flags.add(1);
        return stamp;
      }
    }
    return v;
  }
  function readRows(worksheet,shared,formats,epoch1904,flags,proof) {
    const container=child(worksheet,'sheetData'), rows=[], rowNumbers=[];
    if (!container) fail(XLS_ERR);
    let columns=[], rowId=0, units=0, cells=0;
    for (const item of children(container,'row')) {
      const r=unsigned(item.getAttribute('r')??String(rowId+1));
      if (r<=rowId || r>1048576) fail(XLS_ERR);
      rowId=r;
      let col=0;
      const row=[];
      for (const c of children(item,'c')) {
        const ref=c.getAttribute('r');
        let pos=col+1;
        if (ref!==null) {
          const match=/^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(ref);
          if (!match || Number(match[2])!==r) fail(XLS_ERR);
          pos=0;
          for (const letter of match[1]) pos=pos*26+letter.charCodeAt(0)-64;
        }
        if (pos<=col) fail(XLS_ERR);
        if (pos>MAX_COLS) fail(TOO_BIG);
        col=pos;
        const val=cellValue(c,shared,formats,epoch1904,flags);
        units+=val.length;
        if (units>24*MB) fail(XLS_LIMIT);
        if (!val && !child(c,'v') && !child(c,'is') && !child(c,'f')) continue;
        if (columns.length && pos>columns.length) fail(WIDTH);
        while (row.length<pos-1) row.push('');
        row.push(val);
      }
      if (!row.length) continue;
      if (proof) {
        // Keep the original Excel coordinates. Bound ragged rows before
        // forwarding the grid to the shared proof-only header selector.
        cells+=row.length;
        if (rows.length>=MAX_ROWS+1 || cells>MAX_CELLS+MAX_COLS) fail(TOO_BIG);
        checkRow(row,row.length);
        rows.push(row); rowNumbers.push(r);
        continue;
      }
      if (!columns.length) {
        columns=row;
        headers(columns);
      } else {
        checkSize(rows.length+1,columns.length);
        while (row.length<columns.length) row.push('');
        rows.push(row);
      }
    }
    if (proof) return {rows,rowNumbers};
    if (!columns.length) fail(EMPTY);
    return pack(columns,rows);
  }
  function proofTable(columns,rows) {
    headers(columns);
    checkSize(rows.length,columns.length);
    for (const row of rows) {
      if (row.length>columns.length) fail(WIDTH);
      while (row.length<columns.length) row.push('');
    }
    return pack(columns,rows);
  }
  async function xlsx(bytes,sheet,proof=false) {
    const zip=archive(bytes);
    const workbook=await zip.xml('xl/workbook.xml','workbook');
    const rel=await zip.xml('xl/_rels/workbook.xml.rels','Relationships');
    const paths=new Map(), names=new Map(), flags=new Set();
    for (const entry of children(rel,'Relationship')) {
      if (!entry.getAttribute('Type')?.endsWith('/worksheet')) continue;
      const target=entry.getAttribute('Target')||'', rid=entry.getAttribute('Id');
      if (!rid || paths.has(rid) || (entry.getAttribute('TargetMode')??'Internal')!=='Internal' ||
          !/^(?:\/xl\/)?worksheets\/[^/:\\?#]+\.xml$/.test(target)) fail(XLS_ERR);
      paths.set(rid,target.startsWith('/') ? target.slice(1) : 'xl/'+target);
    }
    const list=child(workbook,'sheets');
    if (!list) fail(XLS_ERR);
    for (const entry of children(list,'sheet')) {
      if ((entry.getAttribute('state')??'visible')!=='visible') { flags.add(3); continue; }
      const ids=Array.from(entry.attributes).filter(attr => attr.localName==='id');
      if (ids.length!==1 || !paths.has(ids[0].value)) continue;
      const name=entry.getAttribute('name');
      if (!text(name,200) || !name.trim() || BAD_HEAD.test(name) || names.has(name)) fail(XLS_ERR);
      names.set(name,paths.get(ids[0].value));
    }
    if (!names.size || (sheet && !names.has(sheet))) fail(SHEET_ERR);
    if (names.size>128) fail(XLS_LIMIT);
    const sheets=Array.from(names.keys()), selected=sheet||sheets[0];
    headers(sheets);
    if (!sheet && sheets.length>1) flags.add(0);
    const shared=[];
    if (zip.has('xl/sharedStrings.xml')) {
      const strings=await zip.xml('xl/sharedStrings.xml','sst');
      for (const s of children(strings,'si')) shared.push(rich(s));
    }
    const formats=zip.has('xl/styles.xml') ? readFormats(await zip.xml('xl/styles.xml','styleSheet')) : [];
    const epoch1904=['1','true'].includes(child(workbook,'workbookPr')?.getAttribute('date1904'));
    const sampled=proof&&zip.list().some(e=>e.name===names.get(selected)&&e.size>MAX_XML);
    const worksheet=await zip.xml(names.get(selected),'worksheet',sampled);
    let result,warnings;
    try {
      result=readRows(worksheet,shared,formats,epoch1904,flags,proof);
      warnings=Array.from(flags).sort().map(i=>LOAD_WARNINGS[i]);
    } catch (e) {
      if (!flags.has(0) || ![HEADERS,EMPTY,WIDTH,TOO_BIG,XLS_LIMIT].includes(e.message)) throw e;
      result={columns:[],rows:[]};
      warnings=[e.message,'请改选其他工作表。'];
    }
    return {...result,sheet:selected,sheets,warnings,...(sampled?{sampled:true}:{})};
  }
  async function load(file, sheetName='') {
    const ext=typeof file?.name==='string' ? /^.+\.(csv|tsv|json|xlsx)$/i.exec(file.name)?.[1].toLowerCase() : '';
    if (!ext || !Number.isInteger(file.size) || file.size<=0 || file.size>MAX_FILE) fail(SIZE_ERR);
    if (!text(sheetName,200) || (sheetName && ext!=='xlsx')) fail(SHEET_ERR);
    let bytes;
    try { bytes=new Uint8Array(await file.arrayBuffer()); }
    catch { fail(SIZE_ERR); }
    if (bytes.length!==file.size) fail(SIZE_ERR);
    if (ext==='xlsx') {
      try { return await xlsx(bytes,sheetName); }
      catch (e) {
        if ([HEADERS,EMPTY,WIDTH,TOO_BIG,XLS_LIMIT,SHEET_ERR,ENCODING,
             '此浏览器不能解压 XLSX，请改用 UTF-8 CSV。'].includes(e.message)) throw e;
        fail(XLS_ERR);
      }
    }
    const raw=decode(bytes);
    return ext==='json' ? flatJSON(raw) : delimited(raw,ext==='tsv' ? '\t' : ',');
  }
  return {load,preview,inspect,archive,delimited,delimitedRecords,proofTable,
    proofGrid:bytes=>xlsx(bytes,'',true)};
})();

