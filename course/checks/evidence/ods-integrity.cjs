'use strict';
// In-memory ODF packages only. Exercise the same ES code that ships to both
// readers without loading a catalog, a course file, an XML library or a URL.
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), zlib=require('node:zlib');
const src=['course-sheet','proof-plan','proof-files','proof-audit'].map(n=>
  fs.readFileSync(path.join(__dirname,'../../src/web/src',n+'.js'),'utf8')).join('\n');
let calls=0;
const blocked=()=>{ ++calls; throw Error('Offline only'); };
const {courseSheet,proofFiles}=new Function('fetch','DOMParser',src+
  '\nreturn {courseSheet,proofFiles}')(blocked,undefined);
const mime='application/vnd.oasis.opendocument.spreadsheet';
const ns=['office','table','style','text','manifest'].map(n=>
  'xmlns:'+n+'="urn:oasis:names:tc:opendocument:xmlns:'+n+':1.0"').join(' ')+
  ' xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:calcext="urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0"';
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const doc=(s,styles='')=>decl+'<office:document-content '+ns+' office:version="1.3">'+styles+
  '<office:body><office:spreadsheet>'+s+'</office:spreadsheet></office:body></office:document-content>';
const sheet=(body,name='Data',a='')=>'<table:table table:name="'+name+'" '+a+'>'+body+'</table:table>';
const row=(body,a='')=>'<table:table-row '+a+'>'+body+'</table:table-row>';
const cell=(body,a='')=>'<table:table-cell '+a+'>'+body+'</table:table-cell>';
const str=(s,a='')=>cell('<text:p>'+s+'</text:p>','office:value-type="string" '+a);
const num=(v,a='')=>cell('<text:p>999</text:p>','office:value-type="float" office:value="'+v+'" '+a);
const blank=n=>'<table:table-cell table:number-columns-repeated="'+n+'"/>';
const covered='<table:covered-table-cell/>';
const header=row(str('region')+str('rate'));
const data=row(str('East')+num('42'));
const sample=sheet(header+data);
const check={keys:['region'],values:['rate'],numbers:['rate'],where:[],optional:[],issues:[]};

function zip(files) {
  const body=[],dir=[];
  let at=0;
  for (const [name,s,method=0,descriptor=false] of files) {
    const raw=Buffer.from(s), file=Buffer.from(name);
    const payload=method===8?zlib.deflateRawSync(raw):raw;
    const local=Buffer.alloc(30), cd=Buffer.alloc(46), dd=Buffer.alloc(descriptor?16:0);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4); local.writeUInt16LE(descriptor?8:0,6);
    local.writeUInt16LE(method,8); local.writeUInt16LE(file.length,26);
    cd.writeUInt32LE(0x02014b50);
    cd.writeUInt16LE(20,4); local.copy(cd,6,4,14);
    cd.writeUInt32LE(zlib.crc32(raw),16); cd.writeUInt32LE(payload.length,20);
    cd.writeUInt32LE(raw.length,24); cd.writeUInt16LE(file.length,28); cd.writeUInt32LE(at,42);
    if (descriptor) { dd.writeUInt32LE(0x08074b50); cd.copy(dd,4,16,28); }
    else cd.copy(local,14,16,28);
    body.push(local,file,payload,dd); dir.push(cd,file);
    at+=30+file.length+payload.length+dd.length;
  }
  const end=Buffer.alloc(22), names=Buffer.concat(dir);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length,8); end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(names.length,12); end.writeUInt32LE(at,16);
  return Buffer.concat([...body,names,end]);
}
const ods=(xml,extra=[])=>zip([['mimetype',mime],['content.xml',xml],...extra]);
const read=(s,c=check)=>courseSheet.proofODS(ods(doc(s)),c);
const manifest='<manifest:manifest '+ns+'><manifest:file-entry manifest:full-path="/" manifest:media-type="'+mime+'"/></manifest:manifest>';
let failures=0;
async function refuse(p,pattern=/ODS|过大|最多|上限|压缩包|另存/) {
  await assert.rejects(p,pattern); ++failures;
}
async function main() {
  const xml=doc(sample).replaceAll('table:', 'z:').replaceAll('xmlns:table=', 'xmlns:z=')
    .replace('xmlns:z:1.0','xmlns:table:1.0');
  const packed=zip([['mimetype',mime],['content.xml',xml,8,true],['META-INF/manifest.xml',manifest,8]]);
  const result=await courseSheet.proofODS(packed);
  assert.deepEqual(result,{rows:[['region','rate'],['East','42']],rowNumbers:[1,2],sheets:['Data'],sheet:'Data',warnings:[]});
  const defaults=doc(sample).replace('<office:document-content ','<document-content xmlns="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ')
    .replace('</office:document-content>','</document-content>').replaceAll('office:body','body').replaceAll('office:spreadsheet','spreadsheet');
  assert.deepEqual((await courseSheet.proofODS(ods(defaults))).rows,result.rows);
  const api=(b,local=true,partial=false)=>proofFiles.read(b,{local,partial,type:mime,url:local?'':'https://example.invalid/new.ods'},check,{});
  for (const local of [true,false]) {
    const table=await api(packed,local);
    assert.equal(table.format,'ODS'); assert.equal(table.headerRow,1); assert.equal(table.section,'Data');
    assert.deepEqual(table.columns,['region','rate']); assert.deepEqual(table.rows,[['East','42']]);
  }
  await refuse(api(packed,false,true));
  const styles='<office:document-styles '+ns+'><office:styles>'+
    '<style:style style:family="table" style:name="secret"><style:table-properties table:display="false"/></style:style>'+
    '<style:style style:family="table-column" style:name="flat"><style:table-column-properties style:column-width="0cm"/></style:style>'+
    '</office:styles></office:document-styles>';
  const autostyles='<office:automatic-styles><style:style style:family="table" style:name="child" style:parent-style-name="secret"/></office:automatic-styles>';
  const hidden=sheet(header+data,'Hidden','table:style-name="child"')+sheet(header+data,'Hidden2','table:display="false"');
  const visible=sheet('<table:table-column/><table:table-column table:style-name="flat"/>'+
      '<table:table-column-group table:display="false"><table:table-column table:number-columns-repeated="2"/></table:table-column-group>'+
      '<table:table-column table:number-columns-repeated="16380"/>'+
      row(blank(16384),'table:number-rows-repeated="5"')+
      '<table:table-header-rows>'+row(str('region')+str('internal','table:number-columns-repeated="3"')+str('rate'))+'</table:table-header-rows>'+
      row(str('West')+blank(3)+num('3')+blank(16379))+
      row(str('hidden')+blank(3)+num('999'),'table:visibility="filter"')+
      '<table:table-row-group table:display="false">'+row(str('hidden'),'table:number-rows-repeated="2"')+'</table:table-row-group>'+
      row(str('North')+blank(3)+num('0'),'table:number-rows-repeated="2"')+
      row(blank(16384),'table:number-rows-repeated="1048564"'),'公开');
  const synthetic=ods(doc(hidden+visible,autostyles),[['styles.xml',styles]]);
  const dataGrid=await courseSheet.proofODS(synthetic);
  assert.deepEqual(dataGrid.rowNumbers,[6,7,11,12]); assert.deepEqual(dataGrid.sheets,['公开']);
  assert.deepEqual(dataGrid.rows,[['region','rate'],['West','3'],['North','0'],['North','0']]);
  assert.notEqual(dataGrid.rows[2],dataGrid.rows[3]); assert.match(dataGrid.warnings.join(''),/隐藏/);
  assert.equal((await api(synthetic)).headerRow,6);
  await refuse(courseSheet.proofODS(synthetic,{sheet:'Hidden'}),/选择/);
  const localAsset=ods(doc(sheet('<table:shapes><draw:image xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xlink:href="Pictures/tiny.png"/></table:shapes>'+
    header+data)),[['Pictures/tiny.png','unused']]);
  assert.deepEqual((await courseSheet.proofODS(localAsset)).rows,result.rows);
  const cited=await read(sheet(header+row(str('<text:a xlink:href="https://example.invalid/source">North</text:a>')+num('2'))));
  assert.deepEqual(cited.rows[1],['North','2']);assert(!JSON.stringify(cited).includes('https:'));
  await refuse(read(sheet(header+row(str('<text:a xlink:actuate="onLoad" xlink:href="https://example.invalid/">x</text:a>')))));
  await refuse(read(sheet(header+row(str('<text:a xlink:href="javascript:void(0)">x</text:a>')))));
  const texts='<office:automatic-styles>'+
    '<style:style style:name="hidden" style:family="text"><style:text-properties text:display="none"/></style:style>'+
    '<style:style style:name="locked" style:family="table-cell"><style:table-cell-properties style:cell-protect="hidden-and-protected"/></style:style>'+
    '</office:automatic-styles>';
  const masked=await courseSheet.proofODS(ods(doc(sheet(row(str('A')+str('<text:span text:style-name="hidden">do not read</text:span>')+
    str('locked','table:style-name="locked"')+str('visible')+str('','table:number-columns-repeated="16380"'))+
    row(num('42','table:formula="of:=40+2"'))+row(blank(4))+row(num('6'))),texts)));
  assert.deepEqual(masked.rows,[['A','','','visible'],[''],['6']]);
  assert.deepEqual(masked.rowNumbers,[1,2,4]);
  assert.deepEqual((await read(sheet(row(blank(1),'table:number-rows-repeated="1048575"')+data))).rowNumbers,[1048576]);
  const edge=await read(sheet(row(Array.from({length:18},(_,i)=>str('col'+i)).join(''))+
      row(num('0','table:number-columns-repeated="18"'),'table:number-rows-repeated="100000"')));
  assert.equal(edge.rowNumbers.at(-1),100001);
  assert.equal(courseSheet.proofTable(edge.rows[0],edge.rows.slice(1)).rows.length,100000);
  const interrupted=await read(sheet(row(str('re<x:span xmlns:x="urn:other">abc</x:span>gion')+str('B'))));
  assert.deepEqual(interrupted.rows,[['','B']]);
  const prologue=row(str('Units','table:number-columns-spanned="2"')+covered)+row(blank(2));
  const actual=await api(ods(doc(sheet(prologue+header+data+row(str('Other')+num('2','table:formula="of:=1+1"'))))));
  assert.equal(actual.headerRow,3);
  assert.deepEqual(actual.rows,[['East','42'],['Other','']]); assert.match(actual.flags.join(''),/合并/);
  const complex=await read(sheet(row(str('A&amp;&#x4e2d;&#25991;<text:s text:c="2"/><text:span>bold</text:span><text:tab/>B<text:line-break/>C')+
      cell('<office:annotation><text:p>redacted</text:p></office:annotation><text:p><![CDATA[<ok>]]></text:p><text:p>Z</text:p>')+
      blank(1)+str('v','table:number-columns-repeated="2"')+
      cell('','office:value-type="string" office:string-value="0001"'))+
      row(cell('<text:p>12%</text:p>','office:value-type="percentage" office:value="0.12"')+
      cell('','office:value-type="date" office:date-value="2024-02-29"')+
      cell('','office:value-type="time" office:time-value="PT3H5M0S"')+
      cell('','office:value-type="boolean" office:boolean-value="0"')+
      cell('','office:value-type="currency" office:value="-0.90" office:currency="USD"')+
      num('12345678901234567890'))+
      row(num('NaN')+num('1e999')+num('1','calcext:value-type="error"')+
      cell('<text:p>2023-03-01</text:p>','office:value-type="date" office:date-value="2023-02-29"')+
      num('999','table:formula="of:=[.A1]"')+str('tail'))));
  assert.deepEqual(complex.rows,[['A&中文  bold\tB\nC','<ok>\nZ','','v','v','0001'],
    ['0.12','2024-02-29','PT3H5M0S','false','-0.90','12345678901234567890'],['','','','','','tail']]);
  assert.match(complex.warnings.join(''),/百分比/);
  const merges=await read(sheet(row(str('North','table:number-rows-spanned="2"')+num('1'))+
    row(str('fake').replaceAll('table:table-cell','table:covered-table-cell')+num('2'))));
  assert.deepEqual(merges.rows,[['North','1'],['','2']]);
  const other=sheet(row(str('region')+str('date'))+data,'Other');
  assert.equal((await read(other+sample)).sheet,'Data');
  assert.equal((await read(other+sample,{...check,values:['rate','missing'],optional:['missing']})).sheet,'Data');
  await refuse(read(sheet(row(str('title')+str('title2'))+header+data)+other),/选择/);
  await refuse(read(other+sample,{}),/选择/);
  await refuse(read(other+sample,{...check,where:[{column:'group'}]}),/选择/);
  await refuse(read(sample+sheet(header+data,'Again')),/选择/);
  await refuse(read(sample+sheet(header+data,'ＤＡＴＡ')));
  assert.equal((await read(sample+sheet(header+data,'Again'),{sheet:'Again'})).sheet,'Again');
  await refuse(read(sheet(header+data,'A','table:display="false"')),/选择/);
  await refuse(read(sheet(row(str('rate','table:number-columns-spanned="2"')+num('8')))));
  await refuse(read(sheet(row(num('0','table:number-matrix-rows-spanned="2"')))));

  for (const xml of [
    '<!DOCTYPE x [<!ENTITY y SYSTEM "https://example.invalid/">]>'+doc(sample),
    '<?xml-stylesheet href="file:///x"?>'+doc(sample),doc(sample).replace('UTF-8','UTF-16'),
    doc(sample).replace('office:version','office:mimetype="text/html" office:version'),
    doc(sample).replace('</office:document-content>',texts+'</office:document-content>'),
    doc(sample).replace('office:value="42"','office:value="42" office:formula="of:=11+31"'),
    doc(sample).replace('office:value="42"','office:value="42" table:hidden="true"'),
    doc(sample).replace('region','<text:span xml:base="https://example.invalid/">x</text:span>'),
    doc(sheet('<table:table-column table:number-columns-repeated="16384"/><table:table-column/>'+header+data)),
    doc(sheet(row(blank(16384)+blank(1)))),
    doc(sheet(row(blank(1),'table:number-rows-repeated="1048576"')+data)),
    doc(sheet(row(str('x'),'table:visibility="unknown"'))),
    doc(sheet(row(num('2','table:number-matrix-rows-spanned="2"'),'table:visibility="collapse"')+data)),
    doc(sample).replace('region','<text:span>ok</text:span><text:s text:c="0"/>'),
    doc(sample).replace('region','<text:s text:c="32767"/>'.repeat(2)),
    doc(sheet(row(str('<text:s text:c="32767"/>')).repeat(770))),
    doc(sample).replace('xmlns:table:1.0','xmlns:other:1.0'),doc(sample).replace('region','&unknown;'),
    doc(sample).replace('region','&#0;'),doc(sample).replace('region','&#xD800;'),doc(sample).replace('region','x]]>y'),
    doc(sample).replace('office:value="42"','office:value="42" office:value="43"'),
    doc(sample).replace('office:value="42"','office:value="42" office:date-value="2024-01-01"'),
    doc(sample).replace('office:value="42"','office:value="42" xmlns:x="urn:oasis:names:tc:opendocument:xmlns:office:1.0" x:value="43"'),
    doc(sample).slice(0,-1),doc(sample)+doc(sample),doc(sample).replace('region','</text:span>'),
    doc(sheet(row(str('<text:a xlink:href="file:///external">data</text:a>')))),
    doc(sheet(row(num('1','table:formula="of:=WEBSERVICE(&quot;url&quot;)"')))),
    doc(sheet('<table:table-source/>'+data)),doc(sheet('<office:event-listeners/>'+data)),
    doc(sheet(row(str('<text:span>'.repeat(70)+'x'+'</text:span>'.repeat(70))))),
    doc(sheet(row(str('x','table:number-columns-repeated="0"')))),
    doc(sheet(row(str('x','table:number-columns-repeated="-1"')))),
    doc(sheet(row(str('x','table:number-columns-repeated="301"')))),
    doc(sheet(row(str('x'),'table:number-rows-repeated="100002"'))),
    doc(sheet(row(blank(1),'table:number-rows-repeated="1048577"'))),
    doc(sheet(row(str('x','table:number-columns-repeated="300"'),'table:number-rows-repeated="6100"'))),
    doc(sheet(row(str('x'.repeat(300)),'table:number-rows-repeated="100000"'))),
    doc(sheet(row(str('<text:s text:c="32768"/>')))),doc(sheet(row(str('x'.repeat(32768))))),
  ]) await refuse(courseSheet.proofODS(ods(xml)));
  const bytes=ods(doc(sample));
  const damaged=Buffer.from(bytes); damaged[damaged.indexOf('region')]=0;
  const badLength=Buffer.from(bytes); badLength.writeUInt32LE(100,22);
  const badDescriptor=Buffer.from(packed); badDescriptor[badDescriptor.indexOf(Buffer.from([80,75,7,8]))+4]^=1;
  const short=zip([['mimetype',mime],['content.xml',xml,8]]);
  short.writeUInt32LE(Buffer.byteLength(xml)-1,short.indexOf('content.xml')-30+22);
  short.writeUInt32LE(Buffer.byteLength(xml)-1,short.lastIndexOf('content.xml')-46+24);
  await refuse(courseSheet.proofODS(short));
  const invalid=Buffer.from(doc(sample)); invalid[invalid.indexOf('region')]=0xff;
  await refuse(courseSheet.proofODS(ods(invalid)));
  await refuse(read(Array.from({length:129},(_,i)=>sheet(header+data,'sheet'+i)).join('')),/过大/);
  // A misleading size declaration must fail before allocating the output.
  const oversized=ods(doc(sample)+' '.repeat(100000));
  const headerOffset=oversized.indexOf('content.xml')-30;
  const directoryOffset=oversized.lastIndexOf('content.xml')-46;
  oversized.writeUInt16LE(8,headerOffset+8); oversized.writeUInt16LE(8,directoryOffset+10);
  oversized.writeUInt32LE(16777217,headerOffset+22); oversized.writeUInt32LE(16777217,directoryOffset+24);
  await refuse(courseSheet.proofODS(oversized),/过大/);
  for (const b of [damaged,badLength,badDescriptor,bytes.subarray(0,bytes.length-1),Buffer.alloc(8388609),
    zip([['content.xml',doc(sample)]]),zip([['mimetype','text/plain'],['content.xml',doc(sample)]]),
    ods(doc(sample),[['content.xml',doc(sample)]]),ods(doc(sample),[['xl/workbook.xml','<a/>']]),
    ods(doc(sample),[['../x','']]),ods(doc(sample),[['META-INF/manifest.xml',manifest.replace(mime,'text/plain')]]),
    ods(doc(sample),[['META-INF/manifest.xml',manifest.replace('/>','/><manifest:encryption-data/>')]]),
    ods(doc(sample),[['META-INF/manifest.xml',manifest.replace('/>','/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/plain"/>')]]),
    zip([['mimetype',mime],['content.xml',doc(sample)+' '.repeat(500000),8]])]) {
    await refuse(courseSheet.proofODS(b));
  }
  assert.equal(calls,0);
  console.log('ODS integrity OK. Stored/deflated/descriptor, public/local, visible coordinates, types, sheets; '+failures+' rejection checks, 0 network calls.');
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
