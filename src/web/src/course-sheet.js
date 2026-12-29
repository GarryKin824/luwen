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
  const XLS_LIMIT = "工作簿过大（展开后单个 XML 限 16 MiB，合计 24 MiB）。请在原表筛选目标年份和对象，连表头另存为 CSV 或小工作簿。";
  const SHEET_ERR = "请从文件的可见工作表中选择。";
  const CSV_ERR = "分隔符或双引号格式错误，请检查 CSV/TSV。";
  const SIZE_ERR = "请提供本地 CSV、TSV、JSON 或 XLSX 文件，大小不超过 8 MB。";
  const LOAD_WARNINGS = [
    "文件有多个工作表，默认读取首个可见表，请确认所选工作表。",
    "公式、错误值或无效日期按缺失处理，未读取计算结果或访问链接。",
    "按原值读取，纯零占位格式保留补零，识别出的日期转为标准日期文本。请核对日期与百分比口径。",
    "未读取隐藏的工作表。",
    "已去除表头首尾空格，数据值保持原样。"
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
  // Closed sets are supplied by the student, never guessed from the file.
  // Mixed-radix coordinates let the UI locate missing targets without putting
  // cell contents or requested values in a persisted report.
  function targetScope(columns,targets=[],year='',start=null,end=null) {
    if(!Array.isArray(targets)||targets.length>4)fail('最多指定 4 个目标列。');
    if(!targets.length)return null;
    const axes=targets.slice();
    if(year&&start!=null){
      if(!Number.isInteger(start)||!Number.isInteger(end)||start<1000||end>9999||end<start)fail('请检查目标年份。');
      axes.push({column:year,values:Array.from({length:end-start+1},(_,i)=>String(start+i))});
    }
    let size=1;
    const names=[],seen=new Set(),passed=new Set();
    const dimensions=axes.map((axis,i)=>{
      const column=axis?.column,values=axis?.values,j=columns.indexOf(column);
      if(j<0||names.includes(column)||!Array.isArray(values)||!values.length||values.length>(i<targets.length?200:4096))
        fail('每个目标列仅选一次，每列填写 1 至 200 个目标值。起止年份会自动参与组合。');
      const index=new Map();
      values.forEach((v,k)=>{
        if(!text(v,200)||BAD_HEAD.test(v)||v!==v.trim()||MISSING.has(v.toLowerCase())||index.has(v))
          fail('请逐项填写不重复的目标值，不要使用空白、缺失码或隐藏字符。');
        index.set(v,k);
      });
      if((size*=index.size)>4096)fail('目标组合超过 4096 个，请缩小年份或分类范围。');
      names.push(column);
      return {j,index};
    });
    function locate(row){
      let id=0;
      for(const {j,index} of dimensions){
        const n=index.get(row[j].trim());
        if(n===undefined)return -1;
        id=id*index.size+n;
      }
      return id;
    }
    return {
      accept(row){const n=locate(row);if(n<0)return false;seen.add(n);return true},
      pass(row){const n=locate(row);if(n>=0)passed.add(n)},
      summary(ready){
        const missing=[],incomplete=[];
        for(let i=0;i<size;i++){
          if(!seen.has(i)){if(missing.length<24)missing.push(i)}
          else if(ready&&!passed.has(i)&&incomplete.length<24)incomplete.push(i);
        }
        return {columns:names,expected:size,observed:seen.size,complete:ready?passed.size:null,missing,incomplete};
      }
    };
  }
  function inspect(table, fields, options={}) {
    if (!record(table)) fail(HEADERS);
    const {columns,rows} = table;
    headers(columns);
    if (!Array.isArray(rows) || !rows.length) fail(EMPTY);
    checkSize(rows.length, columns.length);
    const opts = options ?? {}, allowed = ['mapping','keys','numeric','year','start','end','minimum','targets','groups','includeNotes'];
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
    if(Object.hasOwn(opts,'groups')||Object.hasOwn(opts,'includeNotes')){
      const {groups=[],includeNotes=false,...rest}=opts;
      const selected=selectedRows(table,groups,includeNotes);
      if(groups.some(n=>numeric.includes(columns[n-1])))fail('纵向合并仅可用于分组标识。请取消数值列的合并选项。');
      const report=inspect(selected,fields,rest);
      const count=(table.merges?.length||0)-(selected.merges?.length||0);
      if(count)report.warnings.push('已按确认的分组标识核对 '+count+' 个合并区域。');
      return report;
    }
    const scope=targetScope(columns,opts.targets,year,start,end);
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
      }
      if(scope&&!scope.accept(row)){++outside;continue}
      if(year)years.add(y);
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
        if (goodRow) good.set(key,scope?{row,y}:y);
      }
    }
    // Exclude every row with an ambiguous key, even if just one duplicate is complete.
    const unique = keys.length ? Array.from(counts.values()).filter(n => n===1).length : null;
    const duplicateKeys = keys.length ? counts.size - unique : null;
    const eligible = [];
    for (const [key,item] of good) if (counts.get(key)===1) {
      if(scope)scope.pass(item.row);
      eligible.push(scope?item.y:item);
    }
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
    const coverage=scope?.summary(complete!==null);
    if(coverage&&coverage.observed<coverage.expected)issues.push('有目标组合未出现。');
    if(coverage&&coverage.complete!==null&&coverage.complete<coverage.observed)issues.push('部分目标组合缺少完整且唯一的记录。');
    if(table.notes?.length)warnings.push('已单列 '+table.notes.length+' 行疑似尾注，未计入明细。');
    if(table.merges?.length)warnings.push('有纵向合并区域，未确认分组的续行保持空白。');
    if (special) warnings.push('已将空白、仅含隐藏字符、NA、N/A、NaN、NULL、#N/A、缺失、…、...、—、-- 和单独的小数点视为空，请核对编码。');
    if (checks.some(([,v,required]) => !required && v.numeric>0 && v.numeric<v.valid)) {
      warnings.push('有列同时含数值和文本，当前按非空计入。需要纯数值时请指定数值列。');
    }
    return {rows:rows.length, columns:columns.length, fields:result, keys,
      duplicateKeys, badKeys:keys.length ? bad : null, unique, complete, completeRows:ready ? validRows : null,
      minimum, numeric, invalidNumeric, year, start, end, period, missingYears, completeGaps,
      scopedRows, outside, invalidYears, issues, warnings,...(coverage?{coverage}:{})};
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
  function xmlSource(bytes) {
    const source=decode(bytes,XLS_ERR);
    if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(source)) fail(XLS_ERR);
    let tags=0;
    for (let j=0;j<source.length;++j) if (source[j]==='<' && ++tags>600000) fail(XLS_LIMIT);
    return source;
  }
  function archive(bytes,strict=false) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
    const members=new Map(), lower=Math.max(0,bytes.length-65557);
    const extents=strict?[]:null;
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
      if (strict) {
        // ODS also checks local declarations and any streaming data descriptor.
        const flags=u16(p+8);
        if (local+30>central || u32(local)!==0x04034b50 || flags!==u16(local+6) ||
            flags&~0x80e || method!==u16(local+8) || /^(?:[A-Za-z]:)|[\x00-\x1f\x7f-\x9f]/.test(name) ||
            name.split('/').includes('.') || name.includes('//') || (method===0 && (compressed!==size || flags&6))) fail(XLS_ERR);
        if (size>compressed*200) fail(XLS_LIMIT);
        const first=local+30, last=first+u16(local+26);
        let q=last+u16(local+28)+compressed;
        if (q>central || decode(bytes.subarray(first,last),XLS_ERR,true)!==name) fail(XLS_ERR);
        const fields=[crc,compressed,size];
        if (fields.some((n,j)=>u32(local+14+4*j)!==n && (!(flags&8)||u32(local+14+4*j)))) fail(XLS_ERR);
        if (flags&8) {
          if (q+4<=central && u32(q)===0x08074b50) q+=4;
          if (q+12>central || fields.some((n,j)=>u32(q+4*j)!==n)) fail(XLS_ERR);
          q+=12;
        }
        extents.push([local,q]);
      }
      members.set(name,{local,method,compressed,size,crc});
      p=next;
    }
    if (p!==end) fail(XLS_ERR);
    if (strict) {
      extents.sort((a,b)=>a[0]-b[0]);
      if (extents.some(([start],i)=>start<(i?extents[i-1][1]:0))) fail(XLS_ERR);
    }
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
      const source=xmlSource(await unpack(name,sample&&expected==='worksheet'));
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
  // Retain only explicit single-column spans. A formula, error or populated
  // continuation makes the whole span ineligible, even when it displays blank.
  function verticalRanges(worksheet,rows,lines,blocked) {
    const group=child(worksheet,'mergeCells');
    if(!group)return [];
    const spans=[],positions=new Map(lines.map((line,i)=>[line,i]));
    let total=0;
    for(const cell of children(group,'mergeCell')){
      const ref=cell.getAttribute('ref')||'';
      const m=/^([A-Z]{1,3})([1-9]\d{0,6}):([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);
      if(!m||m[1]!==m[3])continue;
      let col=0;
      for(const letter of m[1])col=col*26+letter.charCodeAt(0)-64;
      const from=+m[2],to=+m[4];
      if(col>MAX_COLS||to<=from||to>1048576)continue;
      if((total+=to-from)>MAX_CELLS||spans.length>=MAX_ROWS)fail(XLS_LIMIT);
      spans.push([col-1,from,to]);
    }
    spans.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    return spans.filter(([j,first,last],k)=>{
      if(k&&spans[k-1][0]===j&&spans[k-1][2]>=first)fail(XLS_ERR);
      const a=positions.get(first),b=positions.get(last);
      if(a==null||b==null||b-a!==last-first)return false;
      const value=rows[a][j]?.trim();
      if(!value||BAD_HEAD.test(value.replace(/[\t\n\r]/g,''))||MISSING.has(value.toLowerCase()))return false;
      for(let i=a+1;i<=b;i++)if(rows[i][j]||blocked.has(lines[i]*MAX_COLS+j))return false;
      return true;
    });
  }
  // A blank separator alone never ends a table. Require an explicit note
  // marker and a sparse text-only tail. Keep original lines for local review.
  function section(table,lines,ranges=[],margin=0) {
    const {rows}=table;
    const marker=/^\s*(?:注(?:释)?|说明|备注|notes?|source|资料来源)\s*[:：]/i;
    let end=rows.length;
    for(let i=Math.max(1,rows.length-100);i<rows.length;i++){
      if(lines[i]===lines[i-1]+1||!marker.test(rows[i][0]))continue;
      if(rows.slice(i).every(r=>{
        const cells=r.filter(x=>x.trim());
        return cells.length>0&&cells.length<=2&&(!r[0].trim()||marker.test(r[0]))&&cells.every(x=>!NUMBER.test(x.trim()));
      })){end=i;break}
    }
    if(end<rows.length){
      table.notes=rows.slice(end).map((cells,i)=>({line:lines[end+i],cells}));
      table.rows=rows.slice(0,end);
    }
    table.rowNumbers=lines.slice(0,end);
    const merges=ranges.filter(([j,a,b])=>j>=margin&&j<margin+table.columns.length&&a>=lines[0]&&b<=lines[end-1])
      .map(([j,a,b])=>[j-margin,a,b]);
    if(merges.length)table.merges=merges;
    return table;
  }
  function selectedRows(table,groups=[],includeNotes=false) {
    const {rows,rowNumbers,merges=[],notes=[]}=table;
    if(!Array.isArray(groups)||groups.length>24||new Set(groups).size!==groups.length||
       groups.some(n=>!Number.isInteger(n)||!merges.some(([j])=>j+1===n))||typeof includeNotes!=='boolean')
      fail('请选择带有纵向合并区域的分组列。');
    if(!groups.length&&!(includeNotes&&notes.length))return table;
    const out=rows.slice(),pos=groups.length?new Map(rowNumbers.map((n,i)=>[n,i])):null;
    let units=0;
    if(groups.length){
      for(const row of rows)for(const value of row)units+=value.length;
      for(const note of notes)for(const value of note.cells)units+=value.length;
    }
    if(groups.length)for(const [j,first,last] of merges){
      if(!groups.includes(j+1))continue;
      const a=pos.get(first),b=pos.get(last),value=rows[a][j];
      if((units+=value.length*(b-a))>24*MB)fail(XLS_LIMIT);
      for(let i=a+1;i<=b;i++){
        if(out[i]===rows[i])out[i]=rows[i].slice();
        out[i][j]=value;
      }
    }
    if(includeNotes)for(const entry of notes)out.push(entry.cells);
    return {...table,rows:out,notes:includeNotes?[]:notes,merges:merges.filter(([j])=>!groups.includes(j+1))};
  }
  function readRows(worksheet,shared,formats,epoch1904,flags,proof) {
    const container=child(worksheet,'sheetData'), rows=[], rowNumbers=[];
    const blocked=child(worksheet,'mergeCells')?new Set():null;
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
        if(!val)blocked?.add(r*MAX_COLS+pos-1);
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
        headers(row);
        columns=row.map(x=>x.trim());
        if(row.some((x,i)=>columns[i]!==x))flags.add(4);
      } else {
        checkSize(rows.length+1,columns.length);
        while (row.length<columns.length) row.push('');
        rows.push(row);rowNumbers.push(r);
      }
    }
    const merges=verticalRanges(worksheet,rows,rowNumbers,blocked);
    if (proof) return {rows,rowNumbers,merges};
    if (!columns.length) fail(EMPTY);
    return section(pack(columns,rows),rowNumbers,merges);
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
    if (!names.size || (sheet && !names.has(sheet) && proof!=='route' && proof!=='pick')) fail(SHEET_ERR);
    if (names.size>128) fail(XLS_LIMIT);
    const sheets=Array.from(names.keys()), selected=sheet||sheets[0];
    headers(sheets);
    if((proof==='route'||proof==='pick') && sheet && !names.has(sheet) || proof==='pick'&&sheets.length>1)return {indexOnly:true,sheets};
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
  // OpenDocument is read as data in both the browser and native Node. A
  // bounded XML event reader avoids a DOM dependency, external resolution
  // and the memory cost of constructing a tree for every repeated cell.
  const ODS_TYPE='application/vnd.oasis.opendocument.spreadsheet';
  const ODS_ERR='无法确认 ODS 文件的结构或声明，请另存为完整、未加密的单表 ODS 或 UTF-8 CSV。';
  const ODS_LINK='ODS 含外部引用或活动内容，请移除链接或另存为纯值表。';
  const ODS_CHOOSE='无法唯一确定 ODS 的目标工作表，请选择可见工作表并另存为单表。';
  const ODS_NAMES=new Map(['office','table','style','text','manifest','script'].map(
    n=>['urn:oasis:names:tc:opendocument:xmlns:'+n+':1.0',n]));
  ODS_NAMES.set('http://www.w3.org/1999/xlink','xlink');
  ODS_NAMES.set('http://www.w3.org/XML/1998/namespace','xml');
  ODS_NAMES.set('urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0','fo');
  ODS_NAMES.set('urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0','calcext');
  function odsUnescape(s) {
    if (!s.includes('&')) return s;
    const entities={lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"};
    return s.replace(/&(lt|gt|amp|quot|apos|#\d{1,8}|#x[\da-fA-F]{1,8});|&/g,(_,key)=>{
      if (!key) fail(ODS_ERR);
      if (key[0]!=='#') return entities[key];
      const n=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
      if (n<32 && ![9,10,13].includes(n) || n>0x10ffff || n>=0xd800 && n<=0xdfff ||
          n===0xfffe || n===0xffff) fail(ODS_ERR);
      return String.fromCodePoint(n);
    });
  }
  function odsXML(raw,root,open,close=()=>{},data=()=>{},hasMember=()=>false) {
    const source=xmlSource(raw).replace(/\r\n?/g,'\n');
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(source)) fail(ODS_ERR);
    const declaration=/^<\?xml[ \t\n]+version[ \t\n]*=[ \t\n]*(['"])1\.0\1(?:[ \t\n]+encoding[ \t\n]*=[ \t\n]*(['"])[Uu][Tt][Ff]-8\2)?(?:[ \t\n]+standalone[ \t\n]*=[ \t\n]*(['"])(?:yes|no)\3)?[ \t\n]*\?>/;
    const names=new Map(ODS_NAMES), base=Object.assign(Object.create(null),{xml:'xml','':''});
    const token=/[\p{L}_][\p{L}\p{N}_.-]*(?::[\p{L}_][\p{L}\p{N}_.-]*)?/uy;
    let i=declaration.exec(source)?.[0].length||0, seen=false, parent=null;
    function skip() { while (i<source.length && ' \n\t'.includes(source[i])) ++i; }
    function name() {
      token.lastIndex=i;
      const item=token.exec(source);
      if (!item || item[0].length>256) fail(ODS_ERR);
      i=token.lastIndex;
      return item[0];
    }
    function expand(s,ns,attr=false) {
      const p=s.indexOf(':');
      if (p<0 && attr) return s;
      const prefix=p<0?'':s.slice(0,p), id=ns[prefix];
      if (id===undefined) fail(ODS_ERR);
      return id?id+':'+s.slice(p+1):s;
    }
    while (i<source.length) {
      if (source[i]!=='<') {
        const k=source.indexOf('<',i), part=source.slice(i,k<0?source.length:k);
        if (part.includes(']]>') || !parent && /[^ \t\n]/.test(part)) fail(ODS_ERR);
        if (parent) data(parent,odsUnescape(part));
        i+=part.length;
        continue;
      }
      if (source.startsWith('<!--',i)) {
        const end=source.indexOf('--',i+4);
        if (end<0 || source[end+2]!=='>') fail(ODS_ERR);
        i=end+3;
        continue;
      }
      if (source.startsWith('<![CDATA[',i)) {
        const end=source.indexOf(']]>',i+9);
        if (!parent || end<0) fail(ODS_ERR);
        data(parent,source.slice(i+9,end)); i=end+3;
        continue;
      }
      ++i;
      if (source[i]==='/') {
        ++i;
        if (!parent || name()!==parent.rawName) fail(ODS_ERR);
        skip();
        if (source[i++]!=='>') fail(ODS_ERR);
        close(parent); parent=parent.parent;
        continue;
      }
      const rawName=name(), attrs=new Map(), original=parent?.ns||base;
      let ns=original;
      for (;;) {
        const before=i; skip();
        if (source[i]==='>' || source[i]==='/') break;
        if (i===before || attrs.size>=256) fail(ODS_ERR);
        const key=name();
        if (attrs.has(key)) fail(ODS_ERR);
        skip();
        if (source[i++]!=='=') fail(ODS_ERR);
        skip();
        const quote=source[i++], end=source.indexOf(quote,i);
        if ((quote!=='"' && quote!=="'") || end<0) fail(ODS_ERR);
        const v=source.slice(i,end);
        if (v.includes('<')) fail(ODS_ERR);
        const value=odsUnescape(v.replace(/[\n\t]/g,' '));
        i=end+1;
        attrs.set(key,value);
        if (key==='xmlns' || key.startsWith('xmlns:')) {
          const p=key.slice(6);
          if (p==='xmlns' || value==='http://www.w3.org/2000/xmlns/' ||
              (p==='xml')!==(names.get(value)==='xml') || p && !value ||
              value.length>512 || /\s/.test(value)) fail(ODS_ERR);
          if (ns===original) ns=Object.create(original);
          if (!names.has(value)) names.set(value,'n'+names.size);
          ns[p]=value?names.get(value):'';
        }
      }
      const empty=source[i]==='/';
      if (empty) ++i;
      if (source[i++]!=='>') fail(ODS_ERR);
      const tag=expand(rawName,ns), a=Object.create(null), depth=(parent?.depth||0)+1;
      if (depth>64 || names.size>512) fail(XLS_LIMIT);
      if (!parent) {
        if (seen || tag!==root) fail(ODS_ERR);
        seen=true;
      }
      if (/^(?:n\d+:)?(?:table|table-row|table-column|table-cell|covered-table-cell|table-row-group|table-column-group|table-properties|table-row-properties|table-column-properties|spreadsheet)$/.test(tag)) fail(ODS_ERR);
      for (const [key,v] of attrs) {
        if (key==='xmlns' || key.startsWith('xmlns:')) continue;
        const k=expand(key,ns,true);
        if (k in a) fail(ODS_ERR);
        // Printed citations are ordinary inline labels. Discard the hyperlink
        // attribute before building nodes. No network, URI or rendered anchor.
        if (tag==='text:a' && k==='xlink:href' && /^(?:https?:\/\/|mailto:)/i.test(v) &&
            v.length<=4000 && !/[\x00-\x1f<>\\]/.test(v)) continue;
        if (tag==='text:a' && ((k==='xlink:actuate' && v!=='onRequest') ||
            (k==='xlink:type' && v!=='simple'))) fail(ODS_LINK);
        // Embedded drawings can point at a member of the same package. No
        // URL, path lookup on disk or other archive member is ever opened.
        if (/(^|:)(?:href|src)$/.test(k) && !v.startsWith('#') &&
            (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(v) || !hasMember(v))) fail(ODS_LINK);
        if (k==='xml:base' || k==='table:formula' &&
            /(?:\/\/|file:|['"]#|(?:DDE|WEBSERVICE|HYPERLINK)\s*\()/i.test(v)) fail(ODS_LINK);
        const local=k.slice(k.indexOf(':')+1);
        if (/^(?:formula|number-(?:columns|rows)-repeated|number-(?:matrix-)?(?:columns|rows)-spanned|visibility)$/.test(local) &&
            !k.startsWith('table:')) fail(ODS_ERR);
        if (local==='value-type' && !['office:value-type','calcext:value-type'].includes(k)) fail(ODS_ERR);
        if (local==='display' && !['table:display','text:display','fo:display'].includes(k) &&
            !(k==='style:display' && /^style:(?:header|footer)(?:-(?:left|first))?$/.test(tag))) fail(ODS_ERR);
        if (local==='hidden' && !['text:hidden','style:hidden'].includes(k)) fail(ODS_ERR);
        if (k==='office:mimetype' && v!==ODS_TYPE) fail(ODS_ERR);
        a[k]=v;
      }
      if (/^(?:script:|office:(?:script|event-listeners|dde-source)$|table:(?:table-source|cell-range-source|database-source-|dde-link)|text:dde-)/.test(tag)) fail(ODS_LINK);
      const node={tag,a,parent,depth,rawName,ns};
      open(node);
      if (empty) close(node);
      else parent=node;
    }
    if (parent || !seen) fail(ODS_ERR);
  }
  function odsCount(raw,max) {
    const n=raw===undefined?1:unsigned(raw);
    if (!n) fail(ODS_ERR);
    if (n>max) fail(TOO_BIG);
    return n;
  }
  function odsHidden(a) {
    const v=a['table:visibility']??'visible', d=a['table:display']??'true';
    if (!['visible','filter','collapse'].includes(v) || !['true','1','false','0'].includes(d)) fail(ODS_ERR);
    return v!=='visible' || d==='false' || d==='0' || a['text:display']==='none' ||
      ['true','1'].includes(a['text:hidden']) ||
      a['fo:display']==='none' || a['style:cell-protect']==='hidden-and-protected' ||
      ['style:row-height','style:column-width'].some(k=>/^0+(?:\.0+)?(?:cm|mm|in|pt|pc|px)?$/.test(a[k]));
  }
  function odsStyles() {
    const styles=new Map();
    function register(node) {
      const {tag,a,parent}=node;
      if (tag==='style:style' || tag==='style:default-style') {
        const family=a['style:family'];
        if (!['table','table-row','table-column','table-cell','text','paragraph'].includes(family)) return;
        const name=tag==='style:style'?a['style:name']:'', base=a['style:parent-style-name']||'';
        if (!text(name,512) || !text(base,512) || tag==='style:style' && !name) fail(ODS_ERR);
        const key=family+':'+name;
        if (styles.has(key)) fail(ODS_ERR);
        if (styles.size>=32768) fail(XLS_LIMIT);
        node.style={base,hidden:odsHidden(a)};
        styles.set(key,node.style);
      } else if (parent?.style && tag.startsWith('style:')) {
        parent.style.hidden||=odsHidden(a);
      }
    }
    function hidden(family,name='',depth=0) {
      if (depth>32 || !text(name,512)) fail(ODS_ERR);
      const s=styles.get(family+':'+name);
      if (!s) return !!name && hidden(family,'',depth+1);
      return s.resolved??=(s.hidden || !!name && hidden(family,s.base,depth+1));
    }
    return {register,hidden};
  }
  function odsValue(cell,flags) {
    const {a,body,paragraphs}=cell;
    const kind=a['office:value-type'], ext=a['calcext:value-type'];
    if (cell.suppressed) {
      flags.add('含隐藏文字或动态文本的单元格按缺失处理。');
      return '';
    }
    if ('table:formula' in a || kind==='error' || ext==='error') {
      flags.add(LOAD_WARNINGS[1]);
      return '';
    }
    if (ext && kind && kind!==ext) fail(ODS_ERR);
    const type=kind??ext??'string';
    const attrs=['value','boolean-value','date-value','time-value','string-value'].filter(k=>'office:'+k in a);
    const key=['float','percentage','currency'].includes(type)?'value':type+'-value';
    if (attrs.some(k=>k!==key)) fail(ODS_ERR);
    const v=a['office:'+key]??'';
    if (!text(v)) fail(v.length>32767?TOO_BIG:ODS_ERR);
    if (type==='string') return paragraphs?body:v;
    if (type==='void') return '';
    if (key==='value') {
      if (NUMBER.test(v) && Number.isFinite(Number(v))) {
        if (type==='percentage') flags.add('百分比按原始小数读取，例如 12% 记作 0.12。');
        if (type==='currency') flags.add('货币按原始数值读取，未换算币种。');
        return v;
      }
    } else if (type==='boolean') {
      if (['true','1','false','0'].includes(v)) return v==='true'||v==='1'?'true':'false';
    } else if (type==='date') {
      const m=/^([1-9]\d{3})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?)?$/.exec(v);
      if (m && +m[3]<=new Date(Date.UTC(+m[1],+m[2],0)).getUTCDate()) return v;
    } else if (type==='time') {
      if (/^-?PT(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?$/.test(v)) return v;
    } else fail(ODS_ERR);
    flags.add('ODS 中无效或缺少原始值的数值、日期、时间或布尔值按缺失处理。');
    return '';
  }
  // For a multi-sheet file, only an unambiguous match to all requested
  // original names is eligible. The shared reader still verifies the heading.
  function odsSelect(grids,check) {
    if (check.sheet) {
      const grid=grids.find(g=>g.sheet===check.sheet);
      if (!grid) fail(ODS_CHOOSE);
      return grid;
    }
    if (grids.length===1) return grids[0];
    const list=v=>Array.isArray(v)?v:[];
    const measures=[...list(check.values),...list(check.numbers)].filter(k=>!list(check.optional).includes(k));
    const wanted=[...new Set([...list(check.keys),check.time,...measures,...list(check.where).map(f=>f?.column)].filter(Boolean))];
    if (wanted.length<2 || !measures.length || list(check.issues).length || wanted.length>MAX_COLS) fail(ODS_CHOOSE);
    const norm=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
    const terms=wanted.map(norm);
    if (new Set(terms).size!==wanted.length) fail(ODS_CHOOSE);
    let found;
    for (const g of grids) {
      for (let i=0;i<g.rows.length;i++) {
        const row=g.rows[i];
        if (row.length<terms.length) continue;
        const cols=new Set(row.map(v=>v.length<=200?norm(v):''));
        if (!terms.every(k=>cols.has(k))) continue;
        if (found || g.rowNumbers[i+1]!==g.rowNumbers[i]+1 ||
            i && g.rows.slice(0,i).some(r=>r.filter(v=>v.trim()).length>1) ||
            g.rows[i+1].filter(v=>v.trim()).length<2) fail(ODS_CHOOSE);
        found=g;
      }
    }
    if (!found) fail(ODS_CHOOSE);
    return found;
  }
  function odsGrid(raw,check,styles,hasMember) {
    const grids=[], allNames=[], hidden='已跳过隐藏的行、列或单元格，行号沿用原表。';
    const merged='合并区域只读取可见的起始单元格，未填充其他位置。';
    let bodies=0, books=0, sheet, row, cell, cells=0, units=0, count=0, sourceUnits=0;
    function startSheet(node) {
      const a=node.a, name=a['table:name'];
      if (!text(name,200) || !name.trim() || BAD_HEAD.test(name)) fail(ODS_ERR);
      if (allNames.length>=128) fail(XLS_LIMIT);
      allNames.push(name);
      if (odsHidden(a) || styles.hidden('table',a['table:style-name'])) return;
      const grid={sheet:name,rows:[],rowNumbers:[],flags:new Set()};
      grids.push(grid);
      sheet={grid,num:0,width:0,cols:[],occupied:[],visible:[]};
      node.container='sheet';
    }
    function column(node) {
      if (sheet.num) fail(ODS_ERR);
      const {a,parent}=node;
      const repeat=odsCount(a['table:number-columns-repeated'],16384-sheet.width);
      const skip=parent.skip || odsHidden(a) || styles.hidden('table-column',a['table:style-name']);
      if (skip) sheet.grid.flags.add(hidden);
      const style=a['table:default-cell-style-name'];
      for (let i=sheet.width;i<Math.min(MAX_COLS,sheet.width+repeat);i++) sheet.cols[i]={skip,style};
      sheet.width+=repeat;
    }
    function startRow(node) {
      node.row=true;
      const {a,parent}=node;
      if (!sheet.num) {
        let pos=0;
        for (let i=0;i<MAX_COLS;i++) sheet.visible[i]=sheet.cols[i]?.skip?-1:pos++;
      }
      const n=odsCount(a['table:number-rows-repeated'],1048576-sheet.num);
      const skip=parent.skip || odsHidden(a) || styles.hidden('table-row',a['table:style-name']);
      if (skip) sheet.grid.flags.add(hidden);
      row={n,col:0,values:[],skip,style:a['table:default-cell-style-name'],line:sheet.num+1,chars:0};
      sheet.num+=n;
    }
    function startCell(node) {
      const {a,tag}=node, at=row.col;
      const n=odsCount(a['table:number-columns-repeated'],16384-at);
      row.col+=n;
      // Do not mistake other cached results of an array formula for constants.
      if (odsCount(a['table:number-matrix-columns-spanned'],16384)>1 ||
          odsCount(a['table:number-matrix-rows-spanned'],1048576)>1) fail(ODS_ERR);
      if (tag==='table:covered-table-cell') { sheet.grid.flags.add(merged); return; }
      const w=odsCount(a['table:number-columns-spanned'],16384-at);
      const h=odsCount(a['table:number-rows-spanned'],1048577-row.line);
      if (w>1 || h>1) {
        if (row.n>1 || n>1) fail(ODS_ERR);
        if (at+w>MAX_COLS) fail(TOO_BIG);
        sheet.grid.flags.add(merged);
        for (let j=at;j<at+w;j++) {
          if (sheet.occupied[j]>=row.line) fail(ODS_ERR);
          sheet.occupied[j]=row.line+h-1;
        }
      }
      if (row.skip) return;
      if (odsHidden(a) || n===1 && (sheet.visible[at]<0 ||
          styles.hidden('table-cell',a['table:style-name']??row.style??sheet.cols[at]?.style))) {
        sheet.grid.flags.add(hidden);
        return;
      }
      cell={a,at,n,anchor:w>1||h>1,body:'',paragraphs:0};
      node.cell=true;
    }
    function append(v) {
      if (cell.body.length+v.length>32767) fail(TOO_BIG);
      if ((sourceUnits+=v.length)>24*MB) fail(XLS_LIMIT);
      cell.body+=v;
    }
    function endCell() {
      const {a,n,at,anchor}=cell, flags=sheet.grid.flags;
      const v=odsValue(cell,flags);
      cell=null;
      // Empty ranges, including explicitly typed empty strings, advance the
      // coordinate only. Retain real cells excluded because of an error.
      const type=a['office:value-type']??a['calcext:value-type'];
      if (!v.trim() && !('table:formula' in a) && (!type || type==='string' || type==='void') &&
          a['calcext:value-type']!=='error') return;
      if (row.col>MAX_COLS) fail(TOO_BIG);
      for (let j=at;j<at+n;j++) {
        const pos=sheet.visible[j];
        if (pos<0) continue;
        if (!anchor && sheet.occupied[j]>=row.line) {
          if (v) fail(ODS_ERR);
          continue;
        }
        const style=a['table:style-name']??row.style??sheet.cols[j]?.style;
        if (n>1 && styles.hidden('table-cell',style)) { flags.add(hidden); continue; }
        while (row.values.length<pos) row.values.push('');
        row.values.push(v);
        row.chars+=v.length;
      }
    }
    function endRow() {
      const {values,n,line,chars}=row;
      row=null;
      if (!values.length) return;
      // Count every expanded row and every gap before allocating copies.
      count+=n; cells+=n*values.length; units+=n*chars;
      if (count>MAX_ROWS+1 || cells>MAX_CELLS+MAX_COLS) fail(TOO_BIG);
      if (units>24*MB) fail(XLS_LIMIT);
      checkRow(values,values.length);
      for (let j=0;j<n;j++) {
        sheet.grid.rows.push(j?values.slice():values);
        sheet.grid.rowNumbers.push(line+j);
      }
    }
    function open(node) {
      const {tag,a,parent:p}=node;
      if (tag==='office:body') {
        if (p?.tag!=='office:document-content' || ++bodies>1) fail(ODS_ERR);
      } else if (tag==='office:spreadsheet') {
        if (p?.tag!=='office:body' || ++books>1) fail(ODS_ERR);
      } else if (tag==='table:table') {
        if (p?.tag!=='office:spreadsheet') fail(ODS_ERR);
        startSheet(node);
      } else if (!bodies) styles.register(node);
      else if (tag==='office:automatic-styles' || tag==='style:style' || tag==='style:default-style') fail(ODS_ERR);
      else if (!sheet) return;
      else if (p.container) {
        const group=/^table:table-(?:header-)?(row|column)(?:s|-group)$/.exec(tag);
        if (group) {
          if (p.container!=='sheet' && p.container!==group[1]) fail(ODS_ERR);
          node.container=group[1];
          node.skip=p.skip||odsHidden(a);
        } else if (tag==='table:table-column' && p.container!=='row') column(node);
        else if (tag==='table:table-row' && p.container!=='column') startRow(node);
        else if (/(^|:)table-(?:column|row|cell|columns|rows)(?:-group)?$/.test(tag)) fail(ODS_ERR);
      } else if (p.row) {
        if (tag!=='table:table-cell' && tag!=='table:covered-table-cell') fail(ODS_ERR);
        startCell(node);
      } else if (/^table:(?:table-row|table-column|table-cell|covered-table-cell)$/.test(tag)) {
        fail(ODS_ERR);
      } else if (cell && (p.cell && tag==='text:p' || p.inline)) {
        if (odsHidden(a) || styles.hidden(tag==='text:p'?'paragraph':'text',a['text:style-name']) ||
            tag==='text:hidden-text' || tag==='text:hidden-paragraph') {
          cell.suppressed=true; sheet.grid.flags.add(hidden); return;
        }
        if (tag==='text:p' || tag==='text:span' || tag==='text:a') {
          if (tag==='text:p' && cell.paragraphs++) append('\n');
          node.inline=true;
        } else if (tag==='text:s') append(' '.repeat(odsCount(a['text:c'],32767)));
        else if (tag==='text:tab') append('\t');
        else if (tag==='text:line-break') append('\n');
        else if (!/^(?:text:(?:bookmark|change)(?:-start|-end)?|office:annotation(?:-end)?)$/.test(tag)) cell.suppressed=true;
      }
    }
    function close(node) {
      if (!sheet) return;
      if (node.cell) endCell();
      else if (node.row) endRow();
      else if (node.tag==='table:table') sheet=null;
    }
    odsXML(raw,'office:document-content',open,close,(node,s)=>{ if (node.inline) append(s); },hasMember);
    if (!books || !allNames.length) fail(ODS_ERR);
    headers(allNames);
    if (!grids.length) fail(ODS_CHOOSE);
    const sheets=grids.map(g=>g.sheet);
    let chosen;
    try{chosen=odsSelect(grids,check)}
    catch(e){
      if(check.showSheetIndex && e.message===ODS_CHOOSE)return {indexOnly:true,sheets};
      throw e;
    }
    const {rows,rowNumbers,sheet:selected,flags}=chosen;
    if (allNames.length!==sheets.length) flags.add(LOAD_WARNINGS[3]);
    if (sheets.length>1) flags.add(check.sheet?'只读取指定的可见工作表。':'只核对了唯一匹配全部必需列名的可见工作表。');
    return {rows,rowNumbers,sheet:selected,sheets,warnings:[...flags]};
  }
  async function proofODS(bytes,check={}) {
    if (!(bytes instanceof Uint8Array) || !bytes.length) fail(ODS_ERR);
    if (bytes.length>MAX_FILE) fail(XLS_LIMIT);
    try {
      const zip=archive(bytes,true), styles=odsStyles();
      if (zip.has('xl/workbook.xml') || !zip.has('content.xml') || !zip.has('mimetype') ||
          decode(await zip.unpack('mimetype'),ODS_ERR,true)!==ODS_TYPE) fail(ODS_ERR);
      if (zip.has('META-INF/manifest.xml')) {
        const declared=new Set();
        odsXML(await zip.unpack('META-INF/manifest.xml'),'manifest:manifest',({tag,a,parent})=>{
          if (tag==='manifest:encryption-data') fail(ODS_ERR);
          if (tag==='manifest:file-entry') {
            const path=a['manifest:full-path'], type=a['manifest:media-type'];
            if (parent?.tag!=='manifest:manifest' || !path || declared.has(path)) fail(ODS_ERR);
            declared.add(path);
            if (path==='/' && type!==ODS_TYPE) fail(ODS_ERR);
            if ((path==='content.xml'||path==='styles.xml') &&
                (!zip.has(path) || !['text/xml','application/xml'].includes(type))) fail(ODS_ERR);
          }
        });
        if (!declared.has('/')) fail(ODS_ERR);
      }
      if (zip.has('styles.xml')) odsXML(await zip.unpack('styles.xml'),'office:document-styles',styles.register,undefined,undefined,zip.has);
      return odsGrid(await zip.unpack('content.xml'),check,styles,zip.has);
    } catch (e) {
      if ([TOO_BIG,XLS_LIMIT,ODS_LINK,ODS_CHOOSE].includes(e.message)) throw e;
      fail(ODS_ERR);
    }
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
  return {load,preview,inspect,archive,delimited,delimitedRecords,proofTable,proofODS,section,selectedRows,targetScope,
    proofGrid:(bytes,sheet='',route=false)=>xlsx(bytes,sheet,route==='pick'?'pick':route?'route':true)};
})();

