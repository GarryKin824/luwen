// Offline regression for the directory, the two review passes, manual overrides and the stdio MCP tool.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),win=process.platform==='win32';
function python(args,input=''){
 const r=spawnSync(win?'py':'python3',[...(win?['-3.12']:[]),'-B','-X','utf8',...args],{
  cwd:root,input,encoding:'utf8',maxBuffer:20*1024*1024,timeout:60000
 });
 assert.equal(r.status,0,String(r.error||r.stderr));return r.stdout;
}
const DB=JSON.parse(python(['-c',"import json,sys;sys.path.insert(0,'src/skill/scripts');from atlas_data import dataset;print(json.dumps(dataset(),ensure_ascii=False))"]));
const files='paths engine sourcing probe retrieval registry local guide evidence coverage research plan'.split(' ');
const script=files.map(n=>fs.readFileSync(path.join(root,'src/web/src/'+n+'.js'),'utf8')).join('\n');
const S={only:false,selection:{},exclude:new Set(),report:null};
const api=vm.runInNewContext(script+'\n({infer,guide,sourceSearch,sourceMap,sourcing,studyChecks,constrainSources,matchingCandidates,observedData,applyReview,studyMarkdown,verifyLocators,updateField,constrainedText,variableRole,fieldRegistry})',
 {S,DB,document:{addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]},$:()=>({close(){}}),renderAnswer(){},modelSession:{secretFree:()=>true}});
const design=(question,name,measure=name,extra={})=>({question,unit:'原表每行一条记录',steps:['核对原表。'],method:'核实来源。',limitation:'覆盖待核。',fallback:'另查原件。',
 variables:[{name,measure,terms:[],...extra}]});
function check(spec,source=null){
 const plan=structuredClone(spec),q=plan.question,v=plan.variables[0];
 const {checks,context}=api.studyChecks(plan,q,null);
 api.constrainSources(plan,context,checks,false);
 const routes=[api.matchingCandidates(v,context.subject,false,context,checks[0])];
 api.observedData.support(q,plan,checks,routes,false);
 const revised=api.applyReview({...plan,use_data:false,sources:[source]},plan,routes,{},checks).plan;
 Object.assign(S,{study:{plan:revised,checks,routes},q});
 return {ids:Array.from(routes[0],s=>s.id),field:checks[0],v:revised.variables[0],md:api.studyMarkdown(),fallback:revised.fallback};
}
const rail=design('2024年厦门市地铁逐日客流','日客运量','地铁当日检票人次',{frequency:'day',databases:['中国统计年鉴']});
const cases=[
 [design('比较年度全国电影票房','电影总票房','年度票房合计',{databases:['奥斯卡金像奖数据库']}),'','hum-oscar'],
 [design('最佳影片提名','最佳影片提名'),'hum-oscar'],
 [rail,'','rd-year'],
 [design('地级市年度匹配','城市与年份','地级市行政区划代码与年份'),'','geo-natural'],
 [design('省级制图','省级行政区划地图'),'geo-bounds'],
 [design('对读作品','原文短句','逐字摘录可独立引用的短句，保留底本用字'),'14619955','tech-oa'],
 [design('仅用 Crossref 核对期刊论文','被引次数'),'tech-cr','tech-oa'],
 [design('论文引用，排除 Crossref','被引次数'),'tech-oa','tech-cr'],
 [design('只用美国 EIA 计算两州光伏发电占比','太阳能发电占比','太阳能发电量占比',{columns:['solar_share_elec'],databases:['OWID Energy']}),'','owid-energy'],
 [design('美国按州比较发电量','太阳能发电占比','按国家统计',{level:'country',columns:['solar_share_elec']}),'','owid-energy'],
 [design('各国太阳能发电量','太阳能发电占比','太阳能发电量占比',{columns:['solar_share_elec']}),'owid-energy'],
 [design('只用 NOAA NDBC 浮标原始观测','浮标站号','按站点标识查记录'),'','geo-ghcn'],
 [design('2024 年浮标原始观测','有效波高','浮标观测记录'),'','geo-wav'],
 [design('只用公开资料','折溢价率','场内基金单位净值',{databases:['CSMAR']}),'','13542762'],
 [design('优先用学校馆藏，取不到再给不用登录的备选','折溢价率','按基金单位净值计算',{databases:['CSMAR 中国基金市场净值数据库']}),'13542762'],
 [design('核对 PISA 2012 学生问卷','家庭背景','ESCS'),'','rd-pisa'],
 [design('核对 PISA 2022 学生问卷','家庭背景','ESCS'),'rd-pisa'],
 [design('世界银行中日道路交通死亡率','道路交通死亡率'),'ext-world-bank-wdi'],
 [design('中日可再生电力占比','可再生电力占比'),'ext-world-bank-wdi']
];
test('the same source is accepted or rejected by web review and native MCP',()=>{
 const calls=[['initialize',{protocolVersion:'2025-06-18'}],...cases.map(([plan])=>['tools/call',{name:'luwen_study',arguments:{plan}}])];
 const input=calls.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n';
 const results=python(['src/skill/scripts/mcp_server.py'],input).trim().split('\n').slice(1).map(JSON.parse);
 assert.equal(results.length,cases.length);
 for(const [i,[plan,first,deny]] of cases.entries()){
  const row=results[i].result?.structuredContent?.routes[0];assert(row,plan.question);
  const actual=check(plan),ids=row.candidates.map(s=>s.id),label=plan.question;
  assert.equal(actual.ids[0]||'',first,label);assert.deepEqual(ids,actual.ids,label);
  assert(!deny||!ids.includes(deny),label);
  assert.equal(actual.field?.code,row.field_check.code,label);
  assert.equal(actual.v.source,undefined,label);
  if(deny==='rd-pisa')assert.doesNotMatch(actual.md,/pisa2022|ESCS.*已核字段/i);
 }
});
test('a manual click cannot reintroduce a rejected source, and an excluded monthly table does not block daily observations',()=>{
 check(rail);api.updateField('0|rd-year',false);assert(!S.study.plan.variables[0].source);
 const rain=check(design('厦门市逐日降雨','日降雨量','气象站降水量',{frequency:'day',terms:['PRCP'],columns:['PRCP']}),'geo-ghcn');
 assert.match(rain.md,/已排除 厦门年鉴.*月度/);assert.equal(rain.v.source,'geo-ghcn');assert.equal(rain.field.code,'PRCP');
 const solar=check(design('各国发电量','能源来源','能源分类',{terms:['solar'],columns:['solar_cons_change_pct']}));
 assert(!solar.field?.code&&!solar.field?.reference);
 const books=check(design('厦门与福州公共图书馆藏量','公共图书馆纸质图书藏量','年末纸质图书藏量'));
 assert.match(books.md,/仅覆盖厦门市，未覆盖福州/);assert.match(books.md,/纸质与电子/);
});
test('directory, offline guide and follow-up constraints preserve the intended measurement',()=>{
 const find=q=>Array.from(api.sourceSearch(q),r=>r.id);
 assert(!find('票房').includes('hum-oscar'));assert(find('最佳影片提名').includes('hum-oscar'));
 assert(find('史记').includes('14619955'));assert.equal(find('ETF')[0],'13542762');
 assert.equal(find('公共图书馆藏书')[0],'xm-book');assert.equal(api.fieldRegistry.search('ETF').length,0);
 for(const prefix of ['', '按世界银行数据']){
  for(const [q,code] of [['道路交通死亡率','SH.STA.TRAF.P5'],['可再生电力占比','EG.ELC.RNEW.ZS']]){
   const g=api.guide(api.infer(prefix+'比较中国和美国'+q));
   assert.equal(g.routes[0].evidence.code,code);
   assert(g.routes.every(x=>!['rd-macro','rd-life'].includes(x.t.id)));
  }
 }
 assert(!api.infer('只用 EIA 比较美日 GDP').kind);
 const r=api.sourcing.restrictions;
 assert.equal(r('只用公开来源，不能用校内图书馆').publicOnly,true);
 assert.equal(r('改用学校库',r('仅用公开数据')).publicOnly,false);
 const daily=r('还有什么可做的题？',r('老师要求2024年逐日数据，不能拿月均数代替。'));
 assert.doesNotMatch(api.constrainedText('若逐日客运量不可得，改用公开的公共交通月度客运结构做比较。',daily),/改用公开/);
 assert.doesNotMatch(api.constrainedText('若 46026 原始记录不可得，改设计同站现场观测记录表。',r('2024 年海上浮标原始观测')),/现场/);
 const nav=r('全样本用每日单位净值，不混用IOPV。');
 assert.doesNotMatch(api.constrainedText('按收盘价/IOPV计算。IOPV缺失时用单位净值替代。',nav),/IOPV/);
 assert.equal(api.variableRole('x','总量','计算比例'),'indicator');
 assert.equal(api.variableRole('x','总量','检验总量对价格的影响'),'x');
 const pair=check(design('下一交易日折溢价率是否缩小','交易日','用于t与t+1同日历日匹配。'));
 assert.match(pair.v.measure,/交易所日历.*不跨缺口/);
});

test('unverified sheet numbers stay out of instructions and user supplied locators survive',()=>{
 const run=(step,q='',checks=[])=>{const p={steps:[step],variables:[]};api.verifyLocators(p,q,checks,null);return p.steps[0]};
 assert.doesNotMatch(run('查阅季度统计 Table 7B，核对月份和单位。'),/7B/);
 assert.doesNotMatch(run('先核查年鉴工作表 13 的目标列。'),/13/);
 assert.match(run('论文绘制表2，展示分组频数。'),/表2/);
 assert.match(run('核对原表 Table 3 列名。','老师指定 Table 3。'),/Table 3/);
 assert.match(run('核对年鉴表2-3 字段。','',[{status:'schema',source:'example',table:'年鉴表2-3'}]),/2-3/);
});

test('an explicitly selected external data product is never certified by a similar catalog',()=>{
 const named=['课程指定北岸大学 LakeWatch 水质目录，比较湖泊水温。','使用岭南研究院城市交通数据库，按月整理。','请从 Arbor Flora Archive 下载区域记录。'];
 const unnamed=['用 Excel 统计数据集','我们要用公开数据集做课程汇报。','不用 Arbor 资料库，改由组员观察。','能否使用政府数据库？','使用多个数据库汇总。'];
 const queries=[...named,...unnamed],answers=queries.map(s=>api.sourcing.restrictions(s));
 for(const c of answers.slice(0,named.length)){
   assert.equal(c.outside.length,1);assert.deepEqual(Array.from(c.include),[]);
   assert.equal(api.sourcing.permitted('ext-world-bank-wdi',c),false);
   assert.equal(api.sourcing.restrictions('先讨论时间范围。',c).outside[0],c.outside[0]);
   assert.equal(api.sourcing.restrictions('现在来源不限。',c).outside,undefined);
 }
 for(const c of answers.slice(named.length))assert(!c.outside?.length);
 const output=python(['-c',"import sys,json;sys.path.insert(0,'src/skill/scripts');import sourcing as s;print(json.dumps([s.restrictions(q) for q in json.loads(sys.stdin.buffer.read())]))"],JSON.stringify(queries));
 assert.deepEqual(JSON.parse(JSON.stringify(answers)),JSON.parse(output));
});
test('only existing data includes alternative approaches, but permits analysis of earlier surveys',()=>{
 const restrictions=api.sourcing.restrictions('只使用已有数据，不要增加额外的调查。');
 assert.ok(restrictions.existingOnly);
 assert.doesNotMatch(api.constrainedText('改用学生问卷或访谈。',restrictions),/改用学生/);
 assert.equal(api.constrainedText('使用既有公开调查。',restrictions),'使用既有公开调查。');
 assert(!api.sourcing.restrictions('可以发放问卷。',restrictions).existingOnly);
});
