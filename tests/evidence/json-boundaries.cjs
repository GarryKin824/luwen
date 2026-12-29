'use strict';
// Synthetic JSON only. The shared harness blocks fetch. The final message is
// serialized locally, so tests cover both visible and model-facing receipts.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {plan,collect,one,proofRun,proofView,proofDialogue,spec}=require('./core.cjs');
const check={keys:['station','day'],values:['signal'],numbers:['signal'],timeColumn:'day',
  start:'2024-02-28',end:'2024-02-29',frequency:'day',where:[{column:'station',values:['R8']}]};
const days=['2024-02-28','2024-02-29'];
const rows=days.map((day,i)=>({station:'R8',day,signal:i+1}));
const fields=Object.keys(rows[0]);
const layouts={
  records:{records:rows},
  matrix:{fields,rows:rows.map(row=>fields.map(k=>row[k]))},
  vectors:Object.fromEntries(fields.map(k=>[k,rows.map(r=>r[k])]))
};
async function inspect(input,valid,why,options=check,other=rows){
  const p=plan([options,options],[{a:1,b:2,left:options.keys,right:options.keys}]);
  const parts=await Promise.all([input,other].map((data,i)=>collect(p.checks[i],data)));
  const work={plan:p,index:[],requests:[]},result=proofRun.report(work,parts);
  const html=proofView.panel({trace:{current:work,result,parts,answer:'QA',tab:'sources'}});
  const card=html.match(/<span class="pv-outcome ([^"]*)">/);
  assert.ok(card,why);
  const sent=JSON.parse(proofDialogue.message('final','QA','QA',spec,result).input).evidence;
  const record=sent.checks[0].records[0],r=result.receipts[0];
  const counts=[r.complete,r.periodPanel?.full,result.joins[0].uniqueIntersection,
    record.completeUnique,record.periodPanel?.full,sent.joins[0].uniqueIntersection];
  if(valid){
    assert.equal(r.kind,'rows',why);
    assert.deepEqual(counts,[2,1,2,2,1,2],why);
    assert.equal(card[1],'pv-hit',why);
  }else{
    assert.ok(counts.every(n=>n==null||n===0),why);
    assert.ok(!(result.joins[0].common>0),why);
    assert.notEqual(card[1],'pv-hit',why);
  }
  return r;
}

for(const [layout,data] of Object.entries(layouts)){
  test(layout+' rejects failures at the root, any selected ancestor, or its response headers',async()=>{
    const failures=[{success:false},{ok:'false'},{error:{message:'rejected'}},{errors:[{reason:'denied'}]},
      {failed:true},{state:'Failed'},{status:'error'},{status:503},{HTTP_Status:429},
      {status:{code:401}},{responseHeader:{statusCode:'403'}},{meta:{success:false}},
      {metadata:{status:'unauthorized'}},{code:403,message:'Access denied. Demo data only.'},
      {code:'E72',reason:'Insufficient privileges'},{code:429,msg:'Rate limit exceeded'},
      {code:401,message:'登录后才能访问'},{code:7,message:'仅供演示'},
      {code:418,detail:'Only sample rows are provided.'},{code:451,message:'Only an example is shown.'},
      {error:['Access denied'],fields:['a']},{status_code:500},{success:'false'}];
    for(const [i,failure] of failures.entries()){
      const input=i%3===0?{...failure,data}:i%3===1?{x:{...failure,out:{payload:data}}}:{x:{data:{...failure,...data}}};
      const r=await inspect(input,false,JSON.stringify(failure));
      assert.ok(['unread','index'].includes(r.kind),JSON.stringify(failure));
    }
  });
  test(layout+' ignores invalid siblings before ranking and leaves successful controls intact',async()=>{
    const stale={success:false,records:[...rows,{station:'Q1',day:days[0],signal:5}]};
    const good={ok:true,success:'true',failed:false,code:200,status:'OK',error:0,errorCode:'0',errors:[],message:'Success'};
    const input={unrelated:stale,data:{...good,meta:{type:'metadata',total:2,datePublished:'2024-03-02'},payload:data}};
    const r=await inspect(input,true,layout);
    assert.equal(r.page.total,2);
    assert.equal(r.published,'2024-03-02');
    assert.equal(r.partial,false);
    assert.match(r.section,/^data\.payload(?:\.|$)/);
    assert.equal((await inspect({data:{rows:[]},other:stale},false,layout)).kind,'empty');
  });
  test(layout+' drops summary, illustrative and descriptive wrappers before field matching',async()=>{
    for(const name of ['summaryRows','summary_rows','quarterlyStatistics','grand-total','rollUpItems',
      'groupAggregates','descriptive_stats','footerRows','supplementalMetadata','previewBlock',
      'mockResponseRows','demo_response_table','dataExamples','记录汇总','统计信息','示例数据']){
      const r=await inspect({data:{records:[],[name]:data}},false,name);
      assert.equal(r.kind,'empty',name);
      assert.equal(r.section,'data.records',name);
      assert.equal((await one(check,{[name]:data})).kind,'index',name);
    }
    for(const role of [{kind:'summary'},{isPreview:true},{table_type:'fieldStatistics'},
      {role:'example'},{isAggregate:true},{responseType:'mock'}]){
      const r=await inspect({records:[],alternate:{...role,payload:data}},false,JSON.stringify(role));
      assert.equal(r.section,'records');
    }
  });
}

test('a shared data wrapper cannot make an unknown array more authoritative than its empty or sparse records',async()=>{
  for(const name of ['summaryRows','summary_rows','auxiliary','unlabelled','totals','sampleRows']){
    const r=await inspect({data:{records:[],[name]:rows}},false,name);
    assert.equal(r.section,'data.records',name);
    assert.equal(r.kind,'empty',name);
    const sparse=await inspect({data:{records:rows.map(({station,day})=>({station,day})),[name]:rows}},false,name);
    assert.equal(sparse.section,'data.records',name);
    assert.equal(sparse.kind,'rows',name);
    const good=await inspect({data:{records:rows,[name]:[{...rows[0],signal:null}]}},true,name);
    assert.equal(good.section,'data.records',name);
  }
  assert.equal((await one(check,{summaryRows:rows})).aggregated,true);
  assert.equal((await inspect({unlabelled:rows},true,'standalone')).section,'unlabelled');
});

test('invalid or duplicate flat paths in an excluded branch never invalidate the selected table',async()=>{
  const malformed={a:{b:5},'a.b':3};
  await inspect({records:rows,summaryRows:[malformed],other:{failed:true,records:[malformed]}},true,'excluded');
  assert.equal((await one(check,{records:[malformed]})).kind,'unread');
});

test('observation status, code and error fields stay data in rows, NDJSON, matrices, parallel columns and GeoJSON',async()=>{
  const tagged=rows.map(r=>({...r,status:503,code:403,error:'access denied',success:false,failed:true,total:1}));
  const headers=Object.keys(tagged[0]);
  const vectors=Object.fromEntries(headers.map(k=>[k,tagged.map(r=>r[k])]));
  for(const data of [tagged,tagged.map(r=>JSON.stringify(r)).join('\n'),{rows:tagged},
    [headers,...tagged.map(r=>headers.map(k=>r[k]))],{timeline:vectors},
    {type:'FeatureCollection',features:tagged.map(properties=>({type:'Feature',properties}))}]){
    const r=await inspect(data,true,'observation');
    for(const k of ['status','code','error','total'])assert.ok(r.names.includes(k),k);
  }
  await inspect({code:403,records:rows},true,'a code without an error signal');
  await inspect({code:0,status:'200 OK',message:'Success',records:rows},true,'normal status');
  await inspect({timeline:{...vectors,errors:[0.02,0.04]}},true,'parallel measurement errors');
  await inspect({status:'failed',type:'FeatureCollection',features:rows.map(properties=>({properties}))},false,'feature envelope');
});

test('pagination header, standalone field dictionary and calendar provenance stay distinct',async()=>{
  const header={page:1,pages:1,total:2,lastupdated:'2024-03-01'};
  const r=await inspect([header,rows],true,'page');
  assert.equal(r.updated,'2024-03-01');
  assert.equal(r.section,'[1]');
  await inspect([{...header,error:'permission denied'},rows],false,'page error');
  const fields=Object.keys(rows[0]).map(name=>({name,type:'text'}));
  assert.equal((await one(check,{fields,examples:rows})).kind,'dictionary');
  assert.equal((await one(check,{type:'metadata',fields})).kind,'dictionary');
  assert.equal((await one(check,{fields,entries:rows})).kind,'rows');
  assert.equal((await one(check,{records:rows,meta:{pagination:{total:5}}})).partial,true);
  const dates=rows.map((r,i)=>({...r,day:['28/02/2024','29/02/2024'][i]}));
  await inspect({rows:dates,summaryRows:rows},true,'day order',check,dates);
});

test('a field dictionary takes precedence over administrative arrays even if a field name overlaps',async()=>{
  const fields=Object.keys(rows[0]).map(name=>({fieldName:name,name:name.toUpperCase(),dataTypeName:'text'}));
  const item={columns:fields,owners:[{id:'a',name:'group'}],permissions:[{station:'R8',day:days[0],signal:9}]};
  const r=await one(check,item);
  assert.equal(r.kind,'dictionary');
  assert.deepEqual(r.dictionary.map(x=>x.column),['station','day','signal']);
  assert.ok(!r.complete&&!r.rows);
  assert.equal((await one(check,{...item,entries:rows})).kind,'rows');
  assert.equal((await one(check,{...item,records:rows})).complete,2);
  assert.notEqual((await one(check,{...item,error:'not authorized'})).kind,'dictionary');
});

test('JSON-stat status is an observation flag, SDMX checks only the selected dataset and series envelopes',async()=>{
  const options={...check,values:['value'],numbers:['value']};
  const other=rows.map(({station,day,signal:value})=>({station,day,value}));
  const cube={id:['station','day'],size:[1,2],value:[1,2],status:'403',
    dimension:{station:{category:{index:['R8']}},day:{category:{index:days}}}};
  assert.equal((await inspect(cube,true,'JSON-stat',options,other)).format,'JSON-stat');
  await inspect({...cube,success:false},false,'JSON-stat denial',options,other);
  const dimensions={series:[{id:'station',values:[{id:'R8'}]}],observation:[{id:'day',values:days.map(id=>({id}))}]};
  const series={observations:{0:[1],1:[2]}},set={series:{0:series}};
  const response={dataSets:[set],structures:[{dimensions}]};
  const sdmx={data:response};
  assert.equal((await inspect(sdmx,true,'SDMX',options,other)).format,'SDMX-JSON');
  await inspect({data:{...response,status:'error'}},false,'failed data',options,other);
  await inspect({data:{...response,dataSets:[{...set,failed:true}]}},false,'failed set',options,other);
  await inspect({data:{...response,dataSets:[{series:{0:{...series,success:false}}}]}},false,'failed series',options,other);
  const old={structure:{dimensions},dataSets:[set,{error:'unrelated'}]};
  const legacy=await one(options,old);
  assert.equal(legacy.complete,2);
  assert.equal(legacy.partial,true);
});
