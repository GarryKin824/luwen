'use strict';
// Only synthetic input. No browser, network, provider or filesystem fixtures.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {crc32,deflateRawSync,gzipSync}=require('node:zlib');
const {plan,one,collect,proofRun,proofView,proofDialogue,proofFiles,spec}=require('./core.cjs');
const keys=['lot','cycle'];
const request={keys,values:['yield'],numbers:['yield'],timeColumn:'cycle',frequency:'year',
  start:'2022',end:'2023',where:[{column:'lot',values:['S']}]};
const header=['lot','cycle','yield'],first=[['N','2019','0'],['N','2020','-5.2e-3']];
const second=[['S','2022','8'],['S','2023','6']],other=['gauge','interval','rain (mm)'];
const text=(rows,sep=',')=>rows.map(r=>r.join(sep)).join('\r\n');
const sound=[header,...first,...second];
const mixed=[header,...first,other,...second];
const check=plan([request]).checks[0];
function blocked(receipt,line){
  assert.equal(receipt.kind,'unread',JSON.stringify(receipt));
  assert.match(receipt.error,/表头.*另存/);
  if(line)assert.match(receipt.error,new RegExp('第 '+line+' 行'));
  assert.ok(receipt.complete==null&&receipt.rows==null&&receipt.periodPanel==null);
}
test('Another table cannot supply a complete panel, join, green card or final counts',async()=>{
  const p=plan([request,request],[{a:1,b:2,left:keys,right:keys}]);
  const right=await collect(p.checks[1],text([header,...second]));
  for(const labels of [other,['map','cycle','height'],['站点','日期','降雨量（毫米）']]){
    for(const gap of [false,true]){
      const raw=text([header,...first,...(gap?[[]]:[]),labels,...second]);
      const parts=[await collect(p.checks[0],raw),right],work={plan:p,index:[],requests:[]};
      const result=proofRun.report(work,parts);
      blocked(result.receipts[0],gap?5:4);
      assert.ok(!(result.joins[0].uniqueIntersection>0));
      const html=proofView.panel({trace:{current:work,result,parts,answer:'QA',tab:'sources'}});
      assert.match(html,/<span class="pv-outcome pv-caution">/);
      assert.match(html,/另存/);
      const message=JSON.parse(proofDialogue.message('final','核对表格','草稿',spec,result).input);
      assert.ok(!(message.evidence.checks[0].records[0].completeUnique>0));
    }
  }
});
test('Independent spellings, field order, separators and scope cannot hide a second schema',async()=>{
  let n=0;
  for(const sep of [',','\t',';','|'])for(const order of [[0,1,2],[2,0,1],[1,2,0]]){
    for(const labels of [other,['μ_0','t Stamp','pressure / kPa'],['设备编码','监测日','湿度%'],['SITE','period','°C']]){
      const raw=text([header,...first,labels,...second].map(r=>order.map(i=>r[i])),sep);
      for(const c of [request,{keys,values:['yield']},{values:['yield'],numbers:['yield']}]){
        blocked(await one(c,raw),4);
        ++n;
      }
    }
  }
  assert.equal(n,144);
});
test('A single quantitative column needs a second clue, and trailing unused columns may be sparse',async()=>{
  const c={keys:['lot'],values:['yield'],numbers:['yield']};
  for(const label of ['operator,bonus','lot,bonus','field,yield','车间,费用']){
    blocked(await one(c,'lot,yield\nQ4,8\n'+label+'\nQ5,9'),3);
  }
  blocked(await one(c,'lot,yield\nA,1\nSITE,TEMP\nB,2'),3);
  const rows=[['lot','cycle','yield','note'],['N','2021','0','raw'],
    [...other,''],['S','2022','',''],['S','2023','12','']];
  blocked(await one(request,text(rows)),3);
  const days=['lot,cycle,yield','N,2019-05-24,0','station,week,speed','S,21/05/2023,3'].join('\n');
  blocked(await one(request,days),3);
  for(const row of [header,[' ＬＯＴ ','Cycle','YIELD'],['yield','cycle','lot']]){
    blocked(await one(request,text([header,...first,row,...second])));
  }
});
test('A new heading after an empty block still needs typed witnesses and a separate label change',async()=>{
  for(const empty of [[],[[]],[['N','','']]]){
    blocked(await one(request,text([header,...empty,other,...second])),empty.length+2);
  }
  for(const entry of [['Q',' ','unknown'],['Q','invalid','unrecorded'],['Q','NA','provisional']]){
    for(const before of [[],first]){
      const r=await one(request,text([header,...before,entry,...second]));
      assert.deepEqual([r.kind,r.complete],['rows',2],JSON.stringify([entry,r.error]));
    }
  }
});
test('Physical line numbers survive titles, edge padding, quoted newlines and trailing notes',async()=>{
  const prefix='Release notes\r\n\r\n,lot,cycle,yield,comment,\r\n,N,2020,7,"one\r\ntwo",\r\n';
  const tail=',S,2022,8,"field,year,reading",\r\n,S,2023,6,,\r\n';
  blocked(await one(request,prefix+',meter,month,kWh,remark,\r\n'+tail),6);
  const r=await one(request,prefix+'\r\n'+tail);
  assert.deepEqual([r.kind,r.headerRow,r.rows,r.complete],['rows',3,3,2]);
  const valid='notes\n\nlot,cycle,yield,comment\nN,2020,1,"a\n\nsite,month,quantity\nS,2023,77\n""quoted"""\n\n'+
    'S,2022,0,ok\nS,2023,-1.75e+12,ok\n\n# first\n// second\n% third\n';
  const out=await collect(check,valid);
  assert.deepEqual([out.receipt.complete,out.receipt.partial,out.receipt.rows],[2,true,3]);
  assert.match(out.receipt.flags.join(' '),/3 行注释/);
  assert.match(out.table.rows[0][3],/site,month,quantity\nS,2023,77/);
  blocked(await one(request,valid.replace('S,2022,0,ok','area,day,count,unit\nS,2022,0,ok')),10);
});
test('Genuine mixed values, text groups, blank lines and extreme numbers retain their data',async()=>{
  const c={keys:['lot'],values:['yield'],numbers:['yield']};
  for(const [b,complete] of [['B,pending,withheld',2],['B,NA,provisional',2],['B,,ok',2],['B,.,unavailable',2],
      ['C22,NA,OK',2],['B,not measured,ok',2],['B,0,label',3],['B,-1.2e+305,ok',3],['B,+3e-300,ok',3]]){
    const raw='lot,yield,comment\nA,8,OK\n\n'+b+'\nC,3,OK';
    const {receipt:r,table}=await collect(plan([c]).checks[0],raw);
    assert.deepEqual([r.kind,r.rows,r.complete],['rows',3,complete],b);
    assert.deepEqual(table.rows[1],b.split(','));
  }
  assert.equal((await one(c,'lot,yield,comment\nA,8,OK\nB,yield,ok\nC,3,OK')).complete,2);
  const a=await one(c,'lot,yield,units\nA,1,23\nB,missing,withheld\nC,3,25');
  assert.deepEqual([a.rows,a.complete],[3,2]);
  const labels='lot,descriptor,group\nA,waiting,green\nB,ready,red\n\nteam,phase,stage\nC,waiting,red\nD,ready,green';
  const b=await one({keys:['lot'],values:['descriptor']},labels);
  assert.deepEqual([b.kind,b.rows,b.complete],['rows',5,5]);
  const data=text([header,...first,[],[],...second]);
  const clean=await one(request,data);
  assert.deepEqual([clean.complete,clean.periodPanel.full],[2,1]);
});
test('An interleaved heading beyond the prefix and row limit is checked before both filters',async()=>{
  const prefix='lot,cycle,yield\n'+'N,2010,3\n'.repeat(100010);
  const tail=text(second);
  const bad=prefix+other.join(',')+'\n'+tail;
  blocked(await one(request,bad),100012);
  const r=await one(request,prefix+tail);
  assert.deepEqual([r.scanned,r.preselected,r.complete,r.periodPanel.full],[100012,2,2,1]);
  const window={...request,where:[]};
  blocked(await one(window,bad),100012);
  const ok=await one(window,prefix+tail);
  assert.deepEqual([ok.scanned,ok.excludedByDate,ok.complete],[100012,100010,2]);
});

// A minimal in-memory container exercises ODS parsing, the native XLSX grid
// adapter, and both indexed and streaming CSV archive paths.
function zip(parts){
  const body=[],list=[];
  let offset=0;
  for(const [file,s,compress=false] of parts){
    const name=Buffer.from(file),raw=Buffer.from(s),data=compress?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4); local.writeUInt16LE(compress?8:0,8);
    local.writeUInt32LE(crc32(raw),14); local.writeUInt32LE(data.length,18);
    local.writeUInt32LE(raw.length,22); local.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20,4);
    local.copy(central,6,4); central.writeUInt32LE(offset,42);
    body.push(local,name,data); list.push(central,name); offset+=local.length+name.length+data.length;
  }
  const end=Buffer.alloc(22),directory=Buffer.concat(list);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(parts.length,8); end.writeUInt16LE(parts.length,10);
  end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...body,directory,end]);
}
function ods(rows){
  const ns=['office','table','text'].map(s=>'xmlns:'+s+'="urn:oasis:names:tc:opendocument:xmlns:'+s+':1.0"').join(' ');
  const block=rows.map(row=>'<table:table-row>'+row.map(x=>
    '<table:table-cell office:value-type="string"><text:p>'+x+'</text:p></table:table-cell>').join('')+
    '</table:table-row>').join('');
  const xml='<office:document-content '+ns+' office:version="1.3"><office:body><office:spreadsheet>'+
    '<table:table table:name="Data">'+block+'</table:table></office:spreadsheet></office:body></office:document-content>';
  return zip([['mimetype','application/vnd.oasis.opendocument.spreadsheet'],['content.xml',xml]]);
}
const analyze=(bytes,extra={},role='source')=>proofRun.analyze({role,url:''},check,{bytes,status:200},spec,extra);
test('Workbook rows on either side of a gap use the same guard, including a left margin',async()=>{
  const book=zip([['xl/workbook.xml','native grid hook']]);
  for(const role of ['source','local'])for(const rows of [sound,mixed]){
    const grid={sheet:'Data',sheets:['Data'],warnings:[],rows:rows.map(r=>['',...r]),
      rowNumbers:rows.map((_,i)=>i+3+(i>2?1:0))};
    const x=await analyze(book,{xlsxGrid:async()=>grid},role);
    const o=await analyze(ods(rows),{},role);
    if(rows===mixed){blocked(x.receipt,7);blocked(o.receipt,4)}
    else for(const {receipt:r} of [x,o])assert.deepEqual([r.kind,r.complete,r.periodPanel.full],['rows',2,1]);
  }
});
test('Compressed members, archive selection and space-separated observations cannot merge tables',async()=>{
  blocked((await analyze(gzipSync(text(mixed)))).receipt,4);
  blocked((await analyze(zip([['data.csv',text(mixed)]]))).receipt,4);
  const archive=await analyze(zip([['other.csv',text(mixed)],['real.csv',text(sound)]]));
  assert.equal(archive.receipt.kind,'archive');
  assert.equal(archive.table.rows.length,0);
  const large='lot,cycle,yield,note\n'+('N,2001,1,'+'x'.repeat(1024)+'\n').repeat(8200)+
    'site,day,count,memo\nS,2022,8,ok\nS,2023,6,ok';
  assert.ok(large.length>8*1048576);
  blocked((await analyze(zip([['large.csv',large,true]]))).receipt,8202);
  blocked(await one(request,text([header,...first,['city','date','depth'],...second],' '),{type:'text/plain'}),4);
  const plain=await proofFiles.read(Buffer.from(text(sound,' ')),{type:'text/plain'},check,spec);
  assert.equal(plain.rows.length,4);
});
