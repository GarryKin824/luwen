'use strict';
// Public bundled tables only. Run node tests/web/course-tables.cjs after src/build.py.
const {open}=require('../chrome.cjs'),assert=require('node:assert/strict');
(async()=>{
 const {browser,page,logs,http}=await open();
 try{
  const r=await page.evaluate(async()=>{
    const brief='城市地理课。2015 到 2024 年，厦门海沧区和翔安区谁的人口增加更多？增幅呢？只用厦门统计年鉴常住人口数据，注明来源页。';
    const base={source:'厦门市统计局·《厦门统计年鉴》分区常住人口表',covers:['两区逐年常住人口（万人）'],
      values:['年份'],optional:['年份'],frequency:'year',start:'2015',end:'2024'};
    const preview=(q,changes={},extras=[])=>{
      const w=proofRun.preview({checks:[{...base,...changes},...extras]},DB.proofSpec);
      courseBridge.attach({sourceBrief:q},w);
      return w;
    };
    const read=async work=>{
      const result={parts:[]};
      await courseBridge.includeTables(work,result,DB.proofSpec);
      return result.report;
    };
    const current=preview(brief),report=await read(current),primary=report.receipts[0];
    const other=preview(brief,{source:'另一数据库·厦门统计年鉴常住人口',values:['未知列'],optional:[]});
    const separate=await read(other);
    const conflicts=[
      {source:'厦门统计年鉴（2020）常住人口'},{source:'厦门统计年鉴 表 1-4-2 常住人口'},
      {sheet:'仅限工作表甲'},{asOf:'2018-01-01'},{values:['不存在的列']},{frequency:'month'},
      {start:'2016'},{end:'2020'},{where:[{column:'区名',values:['翔安']}]},{time:'其他年'},
      {keys:['原始编号']},{url:'https://example.org/another.csv'}
    ].map(change=>preview(brief,change).tables.has('S1'));
    const positive=['厦门2020至2024年各区城镇化率，比较湖里、同安','厦门2015至2024年城镇居民人均可支配收入与消费支出',
      '厦门2024、2025年公共图书馆藏书'].map(q=>courseBridge.questionTable(q)?.sample);
    const rejected=['厦门2024年各区常住人口','厦门2024年海沧区月度常住人口','厦门海沧和翔安2009—2024年常住人口',
      '厦门海沧和翔安2024—2015年常住人口','只用Wind 2015到2024年厦门海沧和翔安常住人口',
      '厦门海沧和翔安2015到2024年常住人口与城镇化率','厦门海沧和翔安2015到2024年户籍人口',
      '厦门海沧和翔安2015到2024年常住人口，须逐年手抄','厦门海沧和翔安常住人口',
      '厦门海沧和翔安2015到2024年常住人口，限旧版年鉴（2000）'].map(q=>!!courseBridge.questionTable(q));
    const extra=preview(brief,{},[{source:'未核验数据库',covers:['另一个目标'],values:['x']}]);
    const mixed=await read(extra);
    const panel=proofView.panel({sourcesOnly:true,trace:{current:extra,result:mixed,parts:mixed.receipts.map(receipt=>({receipt})),round:1}});
    const recovery=proofRun.unchanged(current,{requests:[],plan:{checks:[]}}, {receipts:[]});
    const raw={materials:[{name:'厦门统计年鉴',fields:[{column:'海沧'},{column:'翔安'}]}],
      tasks:[{name:'全量摘录',work:'逐年摘录2015—2024年原始数值',output:'摘录表',people:[1,2]}],pass:'核准后摘录'};
    const assigned=structuredClone(raw),blocked=structuredClone(raw);
    courseBridge.useCheckedTable(assigned,{sourceBrief:brief,trace:{result:report}});
    courseBridge.useCheckedTable(blocked,{sourceBrief:brief,trace:{result:mixed}});
    return {primary,conflicts,positive,rejected,recovery,assigned,blocked,
      other:separate.receipts.map(r=>r.id),untouched:other.plan.checks[0].values,panel,
      draft:courseBridge.prompt(brief),handoff:courseBridge.handoffFacts(report),exported:proofView.download({result:report})};
  });
  const a=r.primary;
  assert.equal(a.id,'S1');assert.equal(a.status,null);assert.equal(a.rows,16);assert.equal(a.complete,10);
  assert.deepEqual(a.bundledSample.columns,['年份','海沧','翔安']);
  assert.deepEqual(a.bundledSample.endpoints,[[2015,45.7,46.5],[2024,62.6,65.1]]);
  assert.deepEqual(a.bundledSample.changes,[{field:'海沧',delta:16.9,growth:'37.0%'},{field:'翔安',delta:18.6,growth:'40.0%'}]);
  for(const text of [r.draft,r.handoff,r.exported])assert.match(text,/1-4-1.*2015–2024.*16\.9.*37\.0%.*18\.6.*40\.0%/);
  assert.deepEqual(r.other,['S2']);assert.deepEqual(r.untouched,['未知列']);
  assert(!r.conflicts.some(Boolean));assert(!r.rejected.some(Boolean));assert.equal(r.recovery,false);
  assert.deepEqual(r.positive.map(x=>x?.eligible),[5,10,2]);
  assert.equal(r.positive[0].changes,undefined);
  assert.match(r.panel,/其余要求仍需另核/);assert.match(r.panel,/未核验数据库/);assert.doesNotMatch(r.panel,/未读取公开数据/);
  assert.match(r.assigned.tasks[0].work,/CSV/);assert.doesNotMatch(r.assigned.tasks[0].work,/摘录/);
  assert.deepEqual(r.assigned.tasks[0].people,[1,2]);assert.equal(r.blocked.tasks[0].name,'全量摘录');
  assert.deepEqual(logs,[]);assert.deepEqual(http,[]);
  console.log('Bundled annual tables: 4 topics, 12 proposal conflicts, 10 rejected scopes, distinct evidence, revision and handoff passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
