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
const sessions='小组,余额,成功,人数,上年成功率\n东,0,1,1,80\n东,0,0,10,70\n东,1,0,1,70\n西,0,0,1,99\n西,1,1,1,78\n北,1,0,10,40';
test('conditional proportions report their denominator and keep zero populations blank',()=>{
 const q='按小组分组，余额=0时计算成功的占比';
 const r=run(sessions,q);
 assert.deepEqual(r.rows,[['东',50,1,2],['西',0,0,1],['北',null,0,0]]);
 assert.deepEqual(r.points,[['东',50],['西',0]]);
 assert.deepEqual(run(sessions+'\n东,3,1,2,85',q).rows,r.rows);
 assert.deepEqual(run(sessions,'按小组分组，余额=0时求成功平均值').rows,[['东',.5,2],['西',0,1]]);
 assert.equal(run(sessions,'按小组分组，人数=1时求成功平均值').rows.find(row=>row[0]==='东')[2],2);
 assert.equal(run(sessions,'按小组分组，人数=10时求成功平均值').rows.find(row=>row[0]==='东')[2],1);
});
test('unresolved population cannot silently turn into a full sample even on confirm',()=>{
 const q='按小组分组，计算成功的比例，分母为各组符合条件的尝试次数';
 for(const question of [q,'按小组分组，计算符合条件时的成功均值','按小组分组，人数=3时求成功均值']){
  const r=run(sessions,question,null,{confirmed:true});
  assert.ok(r.pending);assert.deepEqual(r.rows,[]);
 }
 const custom=run(sessions,q,null,{filter:'1',level:'0',confirmed:true});
 assert.deepEqual(custom.rows[0],['东',50,1,2]);
 assert.deepEqual(run(sessions,'画图',custom.settings).rows,custom.rows);
 assert.equal(run(sessions,'按小组求上年成功率的平均值').rows[2][1],40);
});
test('ratio requires a binary event, not its own filter, an arbitrary count or a fraction of invalid codes',()=>{
 for(const question of ['按小组分组，求全部记录中人数的占比','按小组分组，计算成功=1的占比','按小组分组，人数=10且余额=0时的成功比例']){
  assert.deepEqual(run(sessions,question).rows,[],question);
 }
 const t='小组,人数,成功\n东,2,1\n西,3,9\n东,2,0';
 assert.deepEqual(run(t,'按小组分组，计算全部记录成功的占比',null,{confirmed:true}).rows,[]);
});
test('many distinct counts remain filterable without rendering every observed number',()=>{
 const t='类别,人数,达标\n'+Array.from({length:60},(_,i)=>'一组,'+i+','+(i===0?1:0)).join('\n');
 const a=run(t,'按类别分组，人数=0时的达标占比');
 assert.deepEqual(a.rows,[['一组',100,1,1]]);
 const b=run(t,'按类别分组，计算达标占比',null,{filter:'1',level:'0.0',confirmed:true});
 assert.deepEqual(b.rows,a.rows);
 assert.ok(run(t,'按类别分组，人数=61时的达标占比').empty);
});
test('daily extremes preserve source times and ties after removing a declared missing code',()=>{
 const table='采样时间,浓度\n2025-01-02 10:30,7\n2025-01-01 09:10,91\n2025-01-02 11:30,7\n2025-01-02 12:30,-1\n2025-01-01 10:00,4';
 const hi=run(table,'剔除浓度=91后的每日最大浓度和峰值对应时间');
 assert.equal(hi.settings.agg,'max');
 assert.deepEqual(hi.rows,[['2025-01-01',4,1,1,'2025-01-01 10:00'],['2025-01-02',7,3,2,'2025-01-02 10:30、2025-01-02 11:30']]);
 const lo=run(table,'改为各日最小值',hi.settings);
 assert.deepEqual(lo.points,[['2025-01-01',4],['2025-01-02',-1]]);
 const mean=run(table,'改成平均值',lo.settings);
 assert.equal(mean.rows[1][1],13/3);
 assert.ok(run(table,'计算每日最高和最低浓度').pending);
 const highest=run(table,'每天最高浓度和时间，先剔除 91 这种缺测码');
 assert.deepEqual(highest.rows,hi.rows);
});
