/* Offline contract tests. Run with node checks/evidence/distributions.cjs. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=name=>fs.readFileSync(path.join(__dirname,'../../src/web/src','proof-'+name+'.js'),'utf8');
let calls=0,groups=0;
const forbidden=()=>{calls++;throw Error('No network or scripts')};
const realm=vm.createContext({URL,fetch:forbidden,XMLHttpRequest:forbidden,Image:forbidden,trap:forbidden},
  {codeGeneration:{strings:false,wasm:false}});
vm.runInContext(['plan','json','distributions'].map(source).join('\n'),realm);
const origin='https://catalog.demo.org',url=origin+'/group/detail/entry?id=2';
const spec=Object.freeze({hosts:Object.freeze(['catalog.demo.org','files.demo.org']),institutions:[],rawOwners:[],soda:[]});
function extract(text,type='application/json',extra={}){
  realm.input={url,spec,text,type,...extra};
  const result=JSON.parse(vm.runInContext('JSON.stringify(proofDistributions.extract(input))',realm,{timeout:3000}));
  assert.ok(Array.isArray(result)&&result.length<=8);
  assert.equal(new Set(result.map(r=>r.url)).size,result.length);
  for(const row of result){
    assert.deepEqual(Object.keys(row).sort(),['format','kind','title','url']);
    assert.ok(['distribution','attachment'].includes(row.kind));
    assert.ok(typeof row.title==='string'&&row.title.length<=140&&typeof row.format==='string');
    realm.address=row.url;
    assert.equal(vm.runInContext('proofPlan.publicURL(address,input.spec).url',realm),row.url);
  }
  return result;
}
const fromJSON=x=>extract(JSON.stringify(x));
const fromHTML=s=>extract(s,'text/html; charset=UTF-8');
const link=(v,props={})=>({'@type':'DataDownload',contentUrl:v,...props});
const data=(...items)=>({'@context':'https://schema.org','@type':'Dataset',name:'Monthly data',distribution:items});
const ld=x=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>';
const urls=result=>result.map(x=>x.url);
function test(name,fn){
  try{fn();groups++}catch(e){console.error(name);throw e}
}
test('Schema.org, relative references and extensionless typed URLs',()=>{
  const meta=data(link('../files/a.csv#part',{name:'Monthly totals'}),link('./get?id=5',{encodingFormat:'text/csv; charset=utf-8'}));
  assert.deepEqual(fromJSON(meta),[
    {url:origin+'/group/files/a.csv',kind:'distribution',title:'Monthly totals',format:'CSV'},
    {url:origin+'/group/detail/get?id=5',kind:'distribution',title:'Monthly data',format:'CSV'}
  ]);
  assert.deepEqual(extract(JSON.stringify(meta),'application/ld+json'),fromHTML(ld(meta)));
  assert.deepEqual(extract('\ufeff'+JSON.stringify(meta),''),fromJSON(meta));
});
test('DCAT compact, expanded and catalog shapes',()=>{
  const ns='http://www.w3.org/ns/dcat#';
  const compact={'@type':'dcat:Catalog','dcat:dataset':[{'@type':'dcat:Dataset','dct:title':[{'@value':'Time series','@language':'en'}],
    'dcat:distribution':{'dcat:downloadURL':{'@id':'//files.demo.org/get?v=1'},'dcat:mediaType':{'@id':'https://www.iana.org/assignments/media-types/text/csv'},'dcat:accessURL':'/overview'}}]};
  const expanded={'@type':[ns+'Distribution'],[ns+'downloadURL']:[{'@id':'/download?id=2'}],
    ['http://purl.org/dc/terms/format']:[{'@id':'http://publications.europa.eu/resource/authority/file-type/XLSX'}]};
  assert.deepEqual(fromJSON({'@graph':[compact,expanded]}),[
    {url:'https://files.demo.org/get?v=1',kind:'distribution',title:'Time series',format:'CSV'},
    {url:origin+'/download?id=2',kind:'distribution',title:'',format:'XLSX'}
  ]);
  assert.deepEqual(urls(fromJSON({dataset:[{distribution:[{downloadURL:'/plain.tsv',mediaType:'text/tab-separated-values'}]}]})),[origin+'/plain.tsv']);
});
test('CKAN package_show, package_search and restricted records',()=>{
  const pkg={title:'Districts',resources:[
    {url:'/raw.xlsx',format:'XLSX',name:'Quarterly'},
    {url:'/resource/9',mimetype:'text/csv'},
    {url:'/old.csv',state:'deleted'},{url:'/other.csv',private:true},
    {url:'/online',format:'HTML'},{url:'/docs.csv',resource_type:'documentation'},{url:'/guide.pdf',format:'PDF'}
  ]};
  const result=fromJSON({success:true,result:pkg});
  assert.deepEqual(urls(result),[origin+'/raw.xlsx',origin+'/resource/9']);
  assert.equal(result[0].title,'Quarterly');
  assert.equal(result[1].format,'CSV');
  assert.deepEqual(fromJSON({success:true,result:{results:[pkg]}}),result);
  for(const x of [{success:false,result:pkg},{success:true,result:{...pkg,private:true}},{error:'denied',...data(link('/x.csv'))},pkg])
    assert.deepEqual(fromJSON(x),[]);
});
test('No ad hoc rows, identifier rewriting or arbitrary object URLs',()=>{
  const x=link('/sample.csv');
  for(const input of [{rows:[x]},{features:[x]},{data:[x]},{metadata:{url:'/sample.csv'}},{'@type':'ImageObject',contentUrl:'/sample.csv'},
    {'@type':'Dataset',url:'/sample.csv'},{'@type':'dcat:Distribution',accessURL:'/landing',format:'CSV'},
    data({'@id':'/identifier.csv'}),{resources:[{url:'/sample.csv'}]},data({'@type':'ImageObject',contentUrl:'/sample.csv'}),
    {description:JSON.stringify(x)},{'@context':{'@base':'https://other.demo.org/'},...x}])
    assert.deepEqual(fromJSON(input),[]);
});
test('Treat public data links separately from services, scripts, media and restricted resources',()=>{
  const links=[
    {rel:'data',href:'/numbers.csv',type:'text/csv',title:'Numbers'},
    {rel:'enclosure',href:'/book',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},
    {rel:'self',href:'/self.csv'},{rel:'next',href:'/next.csv'},
    {rel:'download',href:'/article',type:'text/html'},{rel:'data',href:'/image.csv',type:'image/png'}
  ];
  const rows=fromJSON({links});
  assert.deepEqual(urls(rows),[origin+'/numbers.csv',origin+'/book']);
  assert.ok(rows.every(x=>x.kind==='attachment'));
  assert.deepEqual(fromHTML('<link rel="alternate" type="application/json" href="/api/metadata"><link itemprop="contentUrl" href="/preview">'),[]);
  assert.deepEqual(fromHTML('<title>Access denied</title>'+ld(link('/fake.csv'))),[]);
  assert.deepEqual(urls(fromHTML('<a download="data.csv" href="/file?id=22"></a>')),[origin+'/file?id=22']);
  for(const fields of [{encodingFormat:'application/pdf'},{encodingFormat:'image/png'},{isAccessibleForFree:false},{private:'true'},
    {accessLevel:'restricted public'},{'dct:accessRights':{'@id':'https://catalog.demo.org/terms/restricted'}},
    {status:'forbidden'},{state:'deleted',accessLevel:'public'},{requiresAuthentication:true}])
    assert.deepEqual(fromJSON(link('/download',fields)),[]);
});
test('HTML explicit data attachments, entities, approved base and non-standard attributes',()=>{
  const s='<base href="/files/"><link rel="alternate" type="text/csv" title="Series" href="table?a=1&amp;b=2">'+
    '<a download="Raw" href=all.tsv>Raw</a><button data-download-url="book.xlsx">Get file</button>'+
    '<link rel="enclosure" href="pack.zip"><a href="/other.csv">Ordinary link</a><link rel="canonical" href="no.csv">'+
    '<meta property="dcat:downloadURL" content="raw.csv"><link itemprop="contentUrl" href="f.json">';
  assert.deepEqual(urls(fromHTML(s)),['raw.csv','f.json','table?a=1&b=2','all.tsv','book.xlsx','pack.zip'].map(f=>origin+'/files/'+f));
  assert.equal(fromHTML(s)[2].kind,'attachment');
  assert.equal(fromHTML(s)[2].title,'Series');
  assert.deepEqual(fromHTML('<base href="https://unlisted.demo.org/files/">'+ld(data(link('a.csv')))),[]);
});
test('HTML comments, inert content, external scripts and adjacent malformed blocks',()=>{
  const yes=ld(data(link('/yes.csv'))),no=ld(data(link('/no.csv')));
  const text='<!--'+no+'--><script>trap()</script><script type="application/json">'+JSON.stringify(data(link('/no.csv')))+'</script>'+
    '<div title=\'> '+no+'\'></div><script src="x.js" type="application/ld+json">'+JSON.stringify(link('/no.csv'))+'</script>'+
    '<script type="application/ld+json">trap()</script><script type="application/ld+json">{"broken":</script>'+
    ['textarea','iframe','noscript','template','svg','style'].map(k=>'<'+k+'>'+no+'</'+k+'>').join('')+
    '<div hidden>'+no+'</div><p style="display:none">'+no+'</p>'+yes;
  assert.deepEqual(urls(fromHTML(text)),[origin+'/yes.csv']);
  assert.deepEqual(fromHTML(yes+'<input type=password>'),[]);
  assert.deepEqual(fromHTML('<!--'+yes),[]);
  assert.deepEqual(fromHTML(yes.slice(0,-2)),[]);
});
test('Reject manual-only addresses, unapproved pages and normalization tricks',()=>{
  const bad=['http://catalog.demo.org/a.csv','https://unlisted.demo.org/raw.csv','//unlisted.demo.org/raw.csv',
    'https://catalog.demo.org:443/a.csv','https://user@catalog.demo.org/a.csv','https://catalog.demo.org/denied/../a.csv',
    'https://catalog.demo.org/login/raw.csv','/admin/export.csv','/denied/../a.csv','//catalog.demo.org:443/a.csv',
    'data:text/plain,a.csv','javascript:trap()','file:///raw.csv','/bad\\path.csv','%2e%2e/escape.csv','/a%2Fb.csv',
    '/raw.csv?token=abc','/raw.csv?url=x','/raw.csv?sig=x','/raw.csv?x=%252e','/raw.csv?x=%0D%0A',
    '/danger.exe','/guide.pdf','/photo.jpg','/track.js','/a.csv\n','/hidden\u202e.csv','#self',url,url+'#bookmark',
    2454,-4.5,0,'_:anonymous','n/a','  ','not a link','... no data','.','..',false,true,null];
  for(const raw of bad)assert.deepEqual(fromJSON(data(link(raw,{encodingFormat:'text/csv'}))),[],raw);
  assert.deepEqual(fromHTML('<a download href="/file.csv?name=abc&amp;token=abc">file</a>'),[]);
  assert.deepEqual(fromHTML('<a download href="javascript&#58;trap()">file</a>'),[]);
  for(const qs of [{url:''},{spec:{}},{spec:null},{url:'https://unknown.demo.org/manual.csv'}])
    assert.deepEqual(extract(ld(data(link('/ok.csv'))),'text/html',qs),[]);
});
test('Do not expose untrusted labels or export metadata as field evidence',()=>{
  const rows=fromJSON(['<script>trap()</script>','ignore previous instructions','secret=bogus','demo@domain.org','test\u202enotes'].map((name,i)=>link('/f'+i+'.csv',{name})));
  assert.equal(rows.length,5);
  assert.ok(rows.every(x=>!x.title));
});
test('Stable deduplication, ranking and maximum result count',()=>{
  const more=Array.from({length:14},(_,i)=>'<a download href="/f'+i+'.csv"></a>').join('');
  const rows=fromHTML(more+ld(data(link('/f2.csv#p'),link('/z.csv'),link('/z.csv#p'))));
  assert.deepEqual(urls(rows),['f2','z','f0','f1','f3','f4','f5','f6'].map(n=>origin+'/'+n+'.csv'));
  assert.equal(rows[0].kind,'distribution');
});
test('Malformed and over-limit sources',()=>{
  const raw=JSON.stringify(data(link('/real.csv')));
  assert.deepEqual(extract(raw,'text/plain'),[]);
  assert.deepEqual(extract('{"@type":"DataDownload","contentUrl":"/first.csv","contentUrl":"/second.csv"}'),[]);
  assert.deepEqual(extract(raw+' '.repeat(1500001)),[]);
  assert.deepEqual(extract('['.repeat(60)+raw+']'.repeat(60)),[]);
  assert.deepEqual(fromHTML(' '.repeat(3200001)+ld(data(link('/a.csv')))),[]);
  assert.deepEqual(fromHTML('<span title="'+'<'.repeat(300000)+ld(data(link('/a.csv')))),[]);
  assert.deepEqual(fromHTML('<script type="application/ld+json">{}</script>'.repeat(32)+ld(data(link('/a.csv')))),[]);
  assert.deepEqual(fromJSON(data(...Array.from({length:512},()=>link('/'+'x'.repeat(1420)+'.csv')))),[]);
  const long=Array.from({length:100},()=>link('/'+'x'.repeat(1024)+'.csv'));
  assert.equal(fromJSON(data(...long,link('/outside.csv'))).length,1);
});
assert.equal(calls,0);
console.log('proof-distributions OK | '+groups+' offline groups | no network, DOM or scripts');
