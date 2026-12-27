/* Run from this development directory. Only synthetic fixtures are written.
   node smoke.cjs [path/to/pdfjs-directory] also assembles browser-test.html. */
const fs=require('node:fs'), zlib=require('node:zlib'), path=require('node:path');
const vendor=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../src/web/vendor/pdfjs');
const source=fs.readFileSync(path.join(__dirname,'../../src/web/src/proof-pdf.js'),'utf8');
if(/<[/]script/i.test(source))throw Error('inline block');
const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'probe-'));
process.chdir(work);
fs.mkdirSync('pdfjs',{recursive:true});
const assets=['pdf.min.mjs','pdf.worker.min.mjs'].map(name=>{
  const bytes=fs.readFileSync(path.join(vendor,name));
  fs.writeFileSync('pdfjs/'+name,bytes);
  return zlib.gzipSync(bytes).toString('base64');
});
fs.writeFileSync('proof-pdf-worker.cjs',source);
fs.writeFileSync('proof-test.cjs',source+'\nmodule.exports=proofPDF;\n');
function makePDF(pages){
  const stream=s=>'<< /Length '+Buffer.byteLength(s,'ascii')+' >>\nstream\n'+s+'\nendstream';
  const alphabet=Array.from(new Set(pages.flat(1).join('')));
  const encode=s=>Array.from(s,c=>(alphabet.indexOf(c)+33).toString(16).padStart(2,'0')).join('');
  const map=alphabet.map(c=>'<'+encode(c)+'> <'+c.charCodeAt(0).toString(16).padStart(4,'0')+'>').join('\n');
  const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'+
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Test def\n/CMapType 2 def\n'+
    '1 begincodespacerange\n<00> <ff>\nendcodespacerange\n'+alphabet.length+' beginbfchar\n'+map+
    '\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids ['+pages.map((_,i)=>(i*2+5)+' 0 R').join(' ')+'] /Count '+pages.length+' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 4 0 R >>',stream(cmap)
  ];
  for(const lines of pages){
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(objects.length+2)+' 0 R >>');
    objects.push(stream(lines===null?'q 36 0 0 36 100 600 cm BI /W 1 /H 1 /BPC 8 /CS /G ID\nA\nEI Q':
      lines.map((line,i)=>'BT /F1 12 Tf 44 '+(720-32*i)+' Td <'+encode(line)+'> Tj ET').join('\n')));
  }
  let out='%PDF-1.6\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  objects.forEach((s,i)=>{xref+=String(out.length).padStart(10,'0')+' 00000 n \n';out+=(i+1)+' 0 obj\n'+s+'\nendobj\n'});
  return Buffer.from(out+xref+'trailer\n<< /Root 1 0 R /Size '+(objects.length+1)+' >>\nstartxref\n'+out.length+'\n%%EOF\n','ascii');
}
const cases=[
  [makePDF([['班 级调查统计表','统计值（单位：kg）','SECRET_LITERAL_123','day'],[],['light','班级调查统计表','row_id valid','2017 MW']]),
   {anchors:['班级调查统计表','统计值(单位:kg)','daylight','row_id','id','不存在'],units:['MW','mW','kg','g'],numbers:['统计值']},
   {pageCount:3,partial:true,emptyPages:[2],textPages:[1,3],failedPages:[],hits:[['MW',[3]],['kg',[1]],['班级调查统计表',[1,3]],['统计值(单位:kg)',[1]],['row_id',[3]],['统计值',[1]]]}],
  [makePDF([['Goal Table','Households (units)','Year'],['Total (units)']]),
   {titles:['Goal Table'],keys:['households'],time:'Year',where:[{column:'Total'}],terms:['units','unit']},
   {pageCount:2,partial:false,textPages:[1,2],emptyPages:[],failedPages:[],hits:[['Goal Table',[1]],['households',[1]],['Year',[1]],['units',[1,2]],['Total',[2]]]}],
  [makePDF([null,[]]),{anchors:['missing']},{pageCount:2,partial:true,emptyPages:[1,2],hits:[]}],
  [Buffer.from('%PDF-1.5\n%%EOF\n'),{terms:['EOF']},{pageCount:null,partial:true,hits:[]}],
  [Buffer.from('not PDF'),{},{pageCount:null,partial:true,hits:[]}],
  [makePDF(Array.from({length:241},(_,i)=>[i===240?'Lost':'Other'])),{terms:['Lost']},{pageCount:241,partial:true,hits:[]}],
  [makePDF([['单价（万元）','2kg'],['数量（元）','1g']]),{units:['元','万元','kg','g']},
    {pageCount:2,partial:false,hits:[['元',[2]],['万元',[1]],['kg',[1]],['g',[2]]]}]
];
async function verify(api,tests){
  const json=JSON.stringify;
  for(let i=0;i<tests.length;i++){
    const [bytes,check,expected]=tests[i];
    const len=bytes.length,out=await api.read(bytes,check);
    if(bytes.length!==len||out.kind!=='page'||out.format!=='PDF'||out.columns.length||out.rows.length||
      json(out).includes('SECRET_LITERAL')||!out.flags.length||'text' in out)throw Error('leak or wrong type at '+i);
    for(const [k,v] of Object.entries(expected)){
      const actual=k==='hits'?out.pageHits.map(h=>[h.term,h.pages]):out[k];
      if(json(actual)!==json(v))throw Error('case '+i+' '+k+' got '+json(actual)+' '+out.flags.join(' '));
    }
    if(json(out.matches)!==json(out.pageHits.map(h=>h.term)))throw Error('terms '+i);
  }
  return tests.length+' passed';
}
const html='<!doctype html><meta charset="utf-8"><body>pending'+
  '<script id="coursePDF" type="application/octet-stream">'+assets[0]+'</script>'+
  '<script id="courseWorker" type="application/octet-stream">'+assets[1]+'</script>'+
  '<script type="module">\n'+source+'\n'+verify.toString()+'\n'+
  'const data='+JSON.stringify(cases.map(([b,c,e])=>[b.toString('base64'),c,e]))+';\n'+
  'try{document.body.textContent=await verify(proofPDF,data.map(([s,c,e])=>[Uint8Array.from(atob(s),x=>x.charCodeAt(0)),c,e]))}'+
  'catch(e){document.body.textContent="failed "+e.message}</script>';
fs.writeFileSync('browser-test.html',html);
console.log('Browser fixture',path.join(path.basename(work),'browser-test.html'));
(async()=>{
  const api=require(path.join(work,'proof-test.cjs'));
  console.log('Node '+process.version,await verify(api,cases));
  const parallel=await Promise.all(cases.slice(0,3).map(([b,c])=>api.read(b,c)));
  if(parallel.map(t=>t.pageCount).join()!=='3,2,2')throw Error('interference');
  console.log('3 concurrent workers passed');
  const big=Buffer.alloc(8*1048576+1);big.write('%PDF-1.7');
  const warning=await api.read(big,{});
  if(!warning.partial||warning.pageCount!==null||warning.matches.length)throw Error('input cap');
  fs.renameSync('proof-pdf-worker.cjs','missing.cjs');
  try{
    const fallback=await api.read(...cases[0].slice(0,2));
    if(!fallback.partial||fallback.pageCount!==null||fallback.matches.length)throw Error('missing worker');
    console.log('input cap and missing worker passed');
  }finally{fs.renameSync('missing.cjs','proof-pdf-worker.cjs')}
  const missing='delete globalThis.Iterator;delete Promise.withResolvers;delete Promise.try;delete URL.parse;delete process.getBuiltinModule;\n';
  try{
    fs.writeFileSync('proof-pdf-worker.cjs',missing+source);
    console.log('simulated missing APIs',await verify(api,cases.slice(0,3)));
  }finally{fs.writeFileSync('proof-pdf-worker.cjs',source)}
})().catch(e=>{console.error(e.message);process.exitCode=1});
