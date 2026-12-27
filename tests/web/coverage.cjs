// Small invented tables exercise the same coverage logic as the page and plug-in.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../../src/web/src/coverage.js'),'utf8').split('const observedData=')[0];
const table={name:'阅览室使用情况',dimension:'年份',tid:'3-7',unit:'次',
  columns:['进馆人次','学生进馆人次','远程访问'],rows:[[2019,11,7,null],[2020,20,12,9],[2021,17,10,12]]};
const DB={local:{base:'https://example.org/',city:{entries:table}},
  date:'2022-01-01',terms:{xm:'本地',other:'外地',city:[]},
  routing:{tables:[{source:'annual',frequency:'year'}]}};
const api=vm.runInNewContext(src+'\nmaterialIndex',{DB,norm:x=>String(x??'').trim(),period:()=>[null,null]});
const first=api.lookup('本地阅览室使用情况')[0];
test('reject mismatched frequency, geography and unsupported periods',()=>{
  for(const q of ['月度','日度','按季','hourly']){
    const candidate=api.lookup('本地阅览室使用情况'+q)[0];
    assert.match(candidate.conflict,/年度/);
    assert.equal(api.makeRecord(candidate,{name:'进馆人次'}),null);
    assert.ok(api.incompatible('annual',q));
  }
  assert.equal(api.lookup('外地阅览室使用情况').length,0);
  for(const range of [[2000,2001],[2018,2019],[2020,2022]]){
    const hit=api.lookup('本地阅览室使用情况',{range})[0];
    assert.equal(api.makeRecord(hit,{name:'进馆人次'}),null);
  }
});
test('a search synonym or a derived measure does not authenticate an observed column',()=>{
  for(const request of [
    {name:'借阅人数',terms:['进馆人次']},
    {name:'学生进馆人次',mode:'calculate'},
    {name:'进馆人次与远程访问'},
    {name:'进馆人次占比'}
  ])assert.equal(api.makeRecord(first,request).status,'columns');
  assert.equal(api.makeRecord(first,{name:'学生进馆人次'}).code,'学生进馆人次');
});
test('missing values and eligible years are counted for the chosen column',()=>{
  const variable={name:'远程访问'};
  const full=api.makeRecord(first,variable);
  assert.equal(full.status,'partial');assert.match(full.sample,/2\/3/);
  const selected=api.lookup('本地远程访问',{range:[2020,2021]})[0];
  const slice=api.makeRecord(selected,variable);
  assert.equal(slice.status,'observed');assert.match(slice.sample,/2020–2021 年.*2\/2/);
  assert.equal(api.makeRecord(api.lookup('本地远程访问',{range:[2019,2019]})[0],variable),null);
});
