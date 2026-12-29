const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const {test}=require('node:test');
const src=name=>fs.readFileSync(path.join(__dirname,'../../src/web/src/'+name+'.js'),'utf8');
const api=vm.runInNewContext(src('analytics')+'\n'+src('files')+`
 (text,query,base,opts)=>{
  S.file=profileTable(splitRows(text));
  return localReport({query:norm(query),tableBase:base},opts||{});
 }`,{norm:s=>String(s??'').normalize('NFKC').toLowerCase().trim(),S:{},seq:(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i)});
const run=(...args)=>JSON.parse(JSON.stringify(api(...args)));
const weekly='日期,类别,柜台,收入_元,支出_元\n2025-01-01,平日,甲,10,4\n2025-01-02,平日,乙,4,7\n2025-01-03,假日,乙,80,5';
test('explicit group, selected measure and category take precedence over calendar year',()=>{
 const r=run(weekly,'只看类别为“平日”的记录，按柜台比较支出均值');
 assert.deepEqual(r.rows,[['乙',7,1],['甲',4,1]]);
 assert.deepEqual(r.points,r.rows.map(v=>v.slice(0,2)));
 assert.match(r.note.join(''),/2 \/ 3/);
 assert.equal(run(weekly,'按类别比较收入均值').xi,1);
 assert.equal(run(weekly,'按年比较收入').rows[0][0],2025);
 assert.equal(run(weekly,'按日期比较收入').rows.length,3);
});
test('manual settings persist until a follow-up overrides them',()=>{
 const manual=run(weekly,'按年度比较收入',null,{calc:'group',cx:2,cy:4,agg:'sum'});
 const next=run(weekly,'再画柱状图',manual.settings);
 assert.deepEqual(next.rows,[['乙',12,2],['甲',4,1]]);
 const changed=run(weekly,'改成取平均值',next.settings);
 assert.deepEqual(changed.rows,[['乙',6,2],['甲',4,1]]);
});
test('deduplicate identifiers after excluding blank and negative measurements, keep zero',()=>{
 const t='样本编号\t餐厅\t耗时_秒\n01\t甲\t0\n02\t甲\t6\n02\t甲\t6\n03\t乙\t\n04\t乙\t-2\n05\t乙\t1';
 const r=run(t,'样本编号重复的只保留一条，去掉耗时为空或小于0的记录，0保留。按餐厅计算平均耗时和有效问卷数');
 assert.deepEqual(r.rows,[['甲',3,2],['乙',1,1]]);
 assert.match(r.note.join(''),/重复 1/);
});
test('retain dates from timestamps, exclude only a requested sentinel, never correlate station numbers',()=>{
 const t='测站号,记录时间,高度\n031,2024-01-02 00:00:00,99.00\n031,2024-01-02 00:10:00,2\n031,2024-01-03 00:00:00,5';
 const r=run(t,'99.00 是缺测，先排除它。请按天各算高度均值，单位米');
 assert.deepEqual(r.rows,[['2024-01-02',2,1],['2024-01-03',5,1]]);
 assert.equal(run(t,'按天算高度均值').rows[0][1],50.5);
 assert.ok(run(t,'分析测站号和高度的相关性').empty);
});
test('column order and unequal group sizes do not affect summation',()=>{
 const t='区域,销售额,片区\nC,3.9,东\nB,1.2,东\nA,1,西';
 const r=run(t,'按“片区”列相加求和，不要取平均值');
 assert.deepEqual(r.rows,[['东',5.1,2],['西',1,1]]);
 assert.match(r.keys[1],/合计/);
});
test('unknown filters and unsupported estimates never yield downloadable rankings',()=>{
 for(const q of ['只看节假日，按柜台比较收入','按柜台计算收入加权平均值','按柜台比较收入中位数','按不存在列计算收入合计']){
  const r=run(weekly,q);
  assert.ok(r.empty,q);assert.deepEqual(r.rows,[]);assert.deepEqual(r.points,[]);
 }
});
