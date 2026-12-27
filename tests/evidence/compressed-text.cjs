'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {proofPlan,proofFiles,proofRun,one,plan,annual,spec}=require('./core.cjs');
const check=plan([annual]).checks[0];
const src='id,year,value\nAU,2020,13\nMX,2021,37\n';
const read=(bytes,meta={})=>proofFiles.read(bytes,{type:'application/gzip',url:'https://agency.gov/tables/trade.csv.gz',...meta},check,spec);
test('Check compressed text by content, including compressed APIs and locally selected text',async()=>{
 for(const [raw,format]of [[src,'CSV'],[src.replaceAll(',','\t'),'TSV'],[JSON.stringify([{id:'A',year:2020,value:8},{id:'X',year:2021,value:15}]),'JSON']]){
   for(const local of [false,true]){
     const t=await read(gzipSync(raw),{local});
     assert.equal(t.kind,'rows');assert.equal(t.rows.length,2);
     assert.deepEqual(t.columns,['id','year','value']);assert.ok(t.format.includes('GZIP')&&t.format.includes(format));
   }
 }
});
test('Truncated, nested, damaged or non-tabular compressed files never count as observations',async()=>{
 const a=gzipSync(src),damaged=Buffer.from(a);damaged[damaged.length-8]^=20;
 const bomb=Buffer.from(a);bomb.writeUInt32LE(0xFFFFFFF0,bomb.length-4);
 for (const x of [a.subarray(0,a.length-5),gzipSync(a),damaged,bomb,Buffer.concat([a,a]),gzipSync('PK\u0003\u0004'+src),gzipSync('<html><title>Notice</title></html>'),gzipSync(Buffer.from([0,0,0,1])),gzipSync('not a table')]){
   await assert.rejects(read(x));
 }
 await assert.rejects(read(a,{partial:true}));
});
test('Spaced numeric observations need consistent widths, distinct real headers and at least two numeric columns',async()=>{
 const raw='id year value\nA  2020   5.00\nB  2021  7e-2\nC  2020   4\n';
 const t=await one(annual,raw,{type:'text/plain'});
 assert.equal(t.kind,'rows',JSON.stringify(t));assert.equal(t.rows,3);assert.equal(t.format,'空格分列文本');
 const tc=await read(gzipSync(raw),{url:'https://agency.gov/reports/series.txt.gz'});
 assert.equal(tc.rows.length,3);assert.deepEqual(tc.rows[1],['B','2021','7e-2']);
 for(const s of [raw.replace('  7e-2',''),raw.replace('2021','2021 12'),raw.replace('value','year'),raw.replace('C  ','# '),'id year value\nbuy at home\nid is new\n','id year value\nB  now 2\nC then 3\n',raw+'id year value\nA 2020 5\n',raw.replace('A  2020','A\t2020')]){
   const r=await one(annual,s,{type:'text/plain'});assert.notEqual(r.kind,'rows',s);
 }
 assert.notEqual((await one(annual,raw,{type:'text/csv'})).kind,'rows');
});
test('A clearly marked unit row stays distinct from values, without rewriting raw headers',async()=>{
 const raw='#day zone height width\n#d code m m\n1 A 3.5 6.8\n2 C 2.5 3.5\n';
 const t=await read(gzipSync(raw),{url:'https://agency.gov/reports/series.txt.gz'});
 assert.equal(t.rows.length,2);assert.equal(t.columns[0],'#day');assert.ok(t.flags.some(x=>x.includes('辅助行')));
 await assert.rejects(read(gzipSync(raw.replace('code m m','code 1 2')),{url:'https://agency.gov/reports/series.txt.gz'}));
});
test('Public institutional collection pages and download forms stay manual on unfamiliar domains',()=>{
 for(const url of ['https://open-archive.org/collection/catalog/TS201.html','https://public-records.museum/fr/objects/view/783.htm','https://gallery.org.uk/archive/item-id.html','https://water-lab.net/open/annual.csv.gz','https://land-lab.info/public/survey.ods']){
  const entry=proofPlan.publicURL(url,spec);assert.equal(entry.manual,url);assert.equal(entry.url,'');
  const preview=proofRun.preview(JSON.stringify({checks:[{source:'Open collection',url,values:['depth']}]}),spec);
  assert.ok(preview.requests.some(x=>x.manual&&x.url===url));assert.ok(!preview.selected.includes(url));
 }
 for(const url of ['https://open-archive.org/collections/upload/1.html','https://gallery.org.uk/privilege/name.htm','https://water-lab.net/record/34.html','https://open-archive.org/collection/TS201.html?i=3','https://land-lab.info/public/pages.html.gz','https://open-archive.org/item/go.php','https://land-lab.info/public/private.gz','https://login.gallery.org.uk/records/view/110.html']){
  const e=proofPlan.publicURL(url,spec);assert.ok(!(e.manual||e.url),url);
 }
});
