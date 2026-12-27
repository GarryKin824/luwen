'use strict';
// Synthetic, in-memory ZIPs. The writer uses node:zlib, independent of the
// reader's CRC, decompression and UTF-8 paths. No file or network fixtures.
const test=require('node:test'),assert=require('node:assert/strict');
const {crc32,deflateRawSync}=require('node:zlib');
const {plan,basic,annual,spec,proofFiles,proofRun,proofView,courseSheet}=require('./core.cjs');
const MB=1048576;
function zip(parts,comment=''){
  const locals=[],central=[];
  let offset=0;
  for(const [name,body,config={}]of parts){
    const path=Buffer.from(name),raw=Buffer.from(body);
    const method=config.deflate?8:0,payload=method?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30),header=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(0x800|(config.encrypted?1:0),6);
    local.writeUInt16LE(method,8);
    local.writeUInt32LE(config.badCRC?0:crc32(raw),14);
    local.writeUInt32LE(payload.length,18);
    local.writeUInt32LE(config.size??raw.length,22);
    local.writeUInt16LE(path.length,26);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(20,4);
    local.copy(header,6,4);
    header.writeUInt32LE(offset,42);
    locals.push(local,path,payload);
    central.push(header,path);
    offset+=local.length+path.length+payload.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22),tail=Buffer.from(comment);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.length,8);
  end.writeUInt16LE(parts.length,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  end.writeUInt16LE(tail.length,20);
  return Buffer.concat([...locals,directory,end,tail]);
}
const url='https://data.university.edu/demo.zip';
const packet=bytes=>({bytes,type:'application/zip',status:200,partial:false});
function examine(parts,options=basic){
  const check=plan([options]).checks[0];
  return proofRun.analyze({role:'source',url},check,packet(zip(parts,'压缩包注释')),spec);
}
function directory(result){
  const {receipt:r,table}=result;
  assert.equal(r.kind,'archive',r.error||r.flags?.join(' '));
  assert.deepEqual(table.rows,[]);
  assert.deepEqual(table.columns,[]);
  assert.ok(r.complete==null&&r.rows==null);
  assert.ok(r.entries.every(x=>x.code!=='已选'));
}
const data=['nested/字典.csv','id,value\n001,0\n002,-8\n003,'];
const note=['table.txt','Documentation for id and value.\nTerms in the text are not columns.'];
const dict=['raw.json',JSON.stringify({fields:[{name:'id',type:'text'},{name:'value',type:'number'}]})];
const other=['actual-data.tsv','id\tlabel\n001\tvalue'];
test('ZIP · one data member, notes, a dictionary, metadata and an unrelated schema',async()=>{
  const parts=[['nested/',''],other,note,dict,['survey.json','{"title":"id and value","revision":8}'],
    [...data,{deflate:true}],['__MACOSX/._secret.csv','id,value\nX,5']];
  const {receipt:r,table}=await examine(parts);
  assert.equal(r.kind,'rows',JSON.stringify(r));
  assert.equal(r.section,data[0]);
  assert.deepEqual([r.format,r.rows,r.complete,r.partial],['ZIP · CSV',3,2,true]);
  assert.deepEqual(table.rows,[['001','0'],['002','-8'],['003','']]);
  assert.deepEqual(r.entries.filter(x=>x.code==='已选').map(x=>x.title),[data[0]]);
  assert.match(r.flags.join(' '),/仅此表.*未合并/);
  assert.doesNotMatch(JSON.stringify(r),/"00[123]"|secret/);
});
test('ZIP · padded, quoted, multiline, normalized columns retain original coordinates',async()=>{
  const body='\uFEFFNotes\r\n\r\n,ＩＤ,Value,raw,\r\n,A,0,"first\r\nlast",\r\n,B,-3,"a,b",';
  const {receipt:r,table}=await examine([[data[0],body],other]);
  assert.deepEqual([r.kind,r.headerRow,r.complete],['rows',3,2],JSON.stringify(r));
  assert.deepEqual(r.names,['ＩＤ','Value','raw']);
  assert.deepEqual(table.rows,[['A','0','first\r\nlast'],['B','-3','a,b']]);
});
test('ZIP · padded metadata, punctuation in prose and exported scope',async()=>{
  const p=plan([basic]);
  const parts=[data,['important.csv','id,name,units,\nA,value,kg,\nB,amount,inches,'],
    ['documentation.txt','[Release notes]\nThis ZIP contains rows, definitions and notes; see the appendix.\nUse the publisher’s release date.']];
  const out=await examine(parts);
  assert.equal(out.receipt.kind,'rows',JSON.stringify(out.receipt));
  const text=proofView.download({result:proofRun.report({plan:p,index:[]},[out])});
  assert.ok(text.includes(data[0])&&text.includes('未合并'));
  directory(await examine([...parts,['other.txt','id,value\nA,2,3']]));
  directory(await examine([...parts,['header.txt','id,value']]));
  directory(await examine([...parts,['raw.txt','[{"id":"A","value":0}]']]));
});
test('ZIP · padded source notes above the real header cannot preempt a wider dataset',async()=>{
  const text='"Publisher","Institution",\r\n\r\n"Updated","2023-09-12",\r\n\r\n'+
    '"id","year","value","unit",\r\n"AA","2020","0","kg",\r\n"AA","2021","2","kg",';
  const file=['data.csv',text];
  const {receipt:r}=await examine([file,['meta.csv','"id","name","unit",\n"AA","Group","kg",']],annual);
  assert.deepEqual([r.kind,r.section,r.headerRow,r.complete],['rows','data.csv',5,2],JSON.stringify(r));
});
test('ZIP · JSON group, in-file missing codes, totals and pagination stay with the selected table',async()=>{
  const json={records:[{id:'001',value:'-99'},{id:'002',value:0}],total:17,
    fields:[{name:'id',type:'string'},{name:'value',type:'numeric',missingValue:-99}]};
  const {receipt:r}=await examine([['matrix.json',JSON.stringify(json)],other,note]);
  assert.deepEqual([r.kind,r.section,r.page?.total,r.partial,r.rows,r.complete],['rows','matrix.json',17,true,2,1],JSON.stringify(r));
  assert.match(r.flags.join(' '),/records/);
});
test('ZIP · periods, optional fields, selection proposals, missing rates and file order never break ties',async()=>{
  const config={...annual,optional:['quality'],source:'new/part.csv',terms:['new','part'],selected:'new/part.csv',headerRow:1,complete:200};
  const a=['old/part.csv','id,year,value\nX,1980,\nY,1981,'];
  const b=['new/part.csv','id,year,value,quality\nX,2020,1,ok\nX,2021,2,ok\nY,2020,5,ok'];
  for(const parts of [[a,b],[b,a],[b,['empty.csv','year,value,id']],[a,['new.json','[{"year":2021,"id":"B","value":"1"}]']]]){
    const out=await examine(parts,config);
    directory(out);
    assert.deepEqual(out.receipt.entries.map(x=>x.title).sort(),parts.map(x=>x[0]).sort());
    assert.match(out.receipt.flags.join(' '),/多个候选/);
  }
});
test('ZIP · all required keys, time and filters must be present in one table',async()=>{
  const config={...annual,where:[{column:'region',values:['N']}],optional:['note']};
  const parts=[['t1.csv','region,id,value\nN,X,1'],['t2.csv','year,id,value\n2020,X,2'],['t3.csv','region,year,value\nN,2020,3']];
  directory(await examine(parts,config));
  const {receipt:r}=await examine([...parts,['t4.tsv','region\tyear\tid\tvalue\nN\t2020\tX\t0\nS\t2020\tY\t2']],config);
  assert.deepEqual([r.section,r.format,r.rows,r.scoped,r.complete],['t4.tsv','ZIP · TSV',2,1,1]);
  for(const c of [{},{values:['value']},{keys:['id'],optional:['value']},{...basic,start:'2020'},
    {keys:['id'],values:['value_total']},{...basic,where:[{column:'region',operator:'!=',values:['X']}]},
    {values:['VALUE','value'],keys:['id']}]){
    directory(await examine([data,other],c));
  }
});
test('ZIP · damaged, unsupported, truncated, ambiguous or hidden competing structures cannot be skipped',async()=>{
  const alternatives=[
    ['corrupt.csv','label,units\nA,mm',{badCRC:true}],['cut.csv','id,value\nB,1,2'],
    ['renamed.csv',zip([data])],['t.xlsx','other'],['t.parquet','other'],['t.zip',zip([data])],
    ['t.csv','id,value\nA,1\n\nid,value\nB,2'],['t.json','{"data":[{"id":"X","value":1,"value":2}]}'],
    ['t.json','[{"id":"X","Value":1,"VALUE":2}]'],['t.json','{"records":[{"a":1}],"observations":[{"id":"A","value":2}]}'],
    ['t.csv','<html><script>void(0)</script></html>'],['t.txt','id,value\n001,2'],
    ['t.json','{"records":[{"a":1}],"total":8}'],['t.csv','id,value\nA,"broken']
  ];
  for(const f of alternatives)directory(await examine([data,f]));
});
test('ZIP · probe count, compressed ratio, total expanded bytes and output directory have fixed bounds',async()=>{
  const original=courseSheet.archive;
  const reads=[];
  courseSheet.archive=bytes=>{
    const zip=original(bytes),unpack=zip.unpack;
    zip.unpack=(name,...other)=>{reads.push(name);return unpack(name,...other)};
    return zip;
  };
  try{
    const remainder=Array.from({length:6},(_,i)=>['item'+i+'.csv','id,note\nA,B']);
    for(const parts of [[data,...remainder],[data,['t.csv','x'.repeat(256*1024),{deflate:true}]],
      [data,['t.csv','id,note\nA,B',{size:8*MB}]],[data,['other.csv','id,note\nA,B',{size:49*MB}]]]){
      directory(await examine(parts));
      assert.equal(reads.length,0);
    }
    const many=Array.from({length:40},(_,i)=>['item'+i+'.md','text']);
    const {receipt:r}=await examine([...many,...remainder.slice(0,5),data]);
    assert.equal(r.section,data[0]);
    assert.equal(r.entries.length,30);
    assert.equal(reads.length,6);
    assert.equal(new Set(reads).size,6);
    assert.ok(r.entries.slice(0,6).some(x=>x.title===data[0]));
  }finally{courseSheet.archive=original}
});
test('ZIP · limits, paths, encryption, CRC, incomplete downloads and single-member behavior',async()=>{
  const check=plan([basic]).checks[0],read=(bytes,meta={})=>proofFiles.read(bytes,{url,...meta},check,spec);
  for(const parts of [[[data[0],data[1],{encrypted:true}]],[[data[0],data[1],{badCRC:true}]],
    [data,data],[data,['../t.csv','id,value\nA,0']],[data,['/t.csv','id,value\nA,1']],[data,['a\\t.csv','id,value\nB,1']],
    [data,['C:/t.csv','id,value\nB,1']],[data,['dir/\u202et.csv','id,value\nB,1']]]){
    await assert.rejects(read(zip(parts)));
  }
  await assert.rejects(read(zip([data]),{partial:true}),/不完整/);
  await assert.rejects(read(zip([data,['f.dat',Buffer.alloc(8*MB)]]),{local:true}),/较大/);
  const solo=await read(zip([data]));
  assert.equal(solo.partial,false);
  assert.equal(solo.rows.length,3);
  const withNote=await read(zip([data,['readme.md','Instructions']]));
  assert.equal(withNote.partial,true);
  assert.equal(withNote.rows.length,3);
});
test('ZIP · dedicated large CSV path checks notes and avoids mixing a second table',async()=>{
  const body='id,value,note\n'+('X,0,'+'a'.repeat(1024)+'\n').repeat(8200);
  const large=['single.csv',body,{deflate:true}];
  assert.ok(Buffer.byteLength(body)>8*MB);
  const out=await examine([large,note]);
  assert.deepEqual([out.receipt.kind,out.receipt.scanned,out.receipt.rows,out.receipt.partial],['rows',8200,8200,true]);
  directory(await examine([large,['table.txt','id\tvalue\nY\t2']]));
  directory(await examine([large,other]));
  directory(await examine([['big.csv','X',{size:48*MB+1}],note]));
});
function permutations(xs){
  return xs.length?xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>j!==i)).map(y=>[x,...y])):[[]];
}
test('ZIP · generated controls vary format, field order, packaging order, names and the existence of a rival',async()=>{
  const items=[{id:'01',year:'2020',value:'0'},{id:'02',year:'2021',value:'-1'}];
  // The true table is identified at generation time; the oracle never calls
  // the product's header matching, numeric tests, date parsing or scoring.
  let cases=0;
  for(const ext of ['csv','tsv','json','geojson'])for(const fields of permutations(Object.keys(items[0]))){
    const records=items.map(o=>Object.fromEntries(fields.map(k=>[k,o[k]])));
    const sep=ext==='csv'?',':'\t';
    const raw=ext==='json'?JSON.stringify(records):ext==='geojson'?JSON.stringify({type:'FeatureCollection',features:records.map(properties=>({type:'Feature',properties}))}):
      [fields,...records.map(Object.values)].map(r=>r.join(sep)).join('\r\n');
    const file=['notes/'+cases+'.'+ext,raw],rival=['actual-2021.csv','year,id,value\n1950,88,1'];
    const decoy=['official.csv','year,id,value_estimated\n2020,88,12'];
    for(const match of [false,true])for(const parts of permutations([file,match?rival:decoy,dict])){
      const out=await examine(parts,annual);
      if(match)directory(out);
      else{
        const r=out.receipt;
        assert.deepEqual([r.kind,r.section,r.rows,r.complete,r.partial],['rows',file[0],2,2,true],JSON.stringify(r));
        assert.deepEqual(out.table.rows,records.map(Object.values));
      }
      ++cases;
    }
  }
  assert.equal(cases,288);
});
