const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'../../src',f),'utf8');
const {rv,out}=vm.runInNewContext(['course-intake','course-review','course-output'].map(f=>read('web/src/'+f+'.js')).join('\n')+
  '\n;({rv:courseReview,out:courseOutput})',{
  DB:{verifySpec:JSON.parse(read('skill/assets/course_verify.json')),courseReview:JSON.parse(read('skill/assets/course_review.json')),sources:[],routing:{tables:[],books:{},samples:{},aliases:{}}},
  courseCore:{bounds:{members:[1,10],days:[1,180],minutes:[0,180]},campus:()=>[]},modelSession:{secretFree:()=>true},esc:String
});
function session(draft,{brief='',tasks=[],alerts=[],trace=null}={}){
  const params={mode:'auto',members:3,days:7,minutes:0};
  const review={first:'先试读',pass:'字段可用',fallback:'改频率',materials:[{name:'问卷',kind:'collect',fields:[]}],tasks,alerts};
  return {plan:rv.assess({brief,draft,review,params,trace}),reports:{},notes:{},trace};
}
const outputs=s=>[out.message(s),out.note(s),out.html(s),JSON.stringify(out.packet(s))];
test('recover named actions and handoffs, propose individual work, keep joint steps and manual assignments',()=>{
  const item=(work,output='核对表',people=[1,2,3])=>({name:'步骤',work,output,people,start:1,day:2});
  const tasks=[item('每人试查一页'),item('B摘录第二页，A摘录第一页，C摘录第三页，填入同一张表'),
    item('A核B、B核C、C核A，签名'),item('一人计算，一人制图，一人起草提纲','计算表、图、提纲'),item('全组试讲')];
  const s=session('小组分工',{tasks});
  const assigned=rows=>rows.map(t=>t.people.join('')).join(',');
  assert.equal(assigned(s.plan.tasks),'123,2,1,3,1,2,3,1,2,3,123');
  assert.equal(s.plan.tasks[8].output,'图');
  for(const value of outputs(s)){
    assert.match(value,/B摘录第二页，填入同一张表/);
    assert.match(value,/C核A，签名/);
    assert.match(value,/建议主责（可调整）：制图/);
  }
  assert.equal(assigned(rv.schedule(tasks,s.plan.params)),assigned(tasks));
  assert.equal(assigned(rv.assess({params:s.plan.params,draft:'组内计划',review:{tasks},restoredAnswer:''}).tasks),assigned(tasks));
  assert.equal(assigned(session('组员1对应C',{tasks}).plan.tasks),assigned(tasks));
  const mixed=[item('整理', '手稿',[2]),item('制图'),item('集体检查')];
  assert.equal(assigned(session('小组分工',{tasks:mixed}).plan.tasks),'2,123,123');
  const loose=[item('整理记录'),item('制图'),item('核对来源'),item('共同检查')];
  assert.equal(assigned(session('小组分工',{tasks:loose}).plan.tasks),'1,2,3,123');
  const named=[item('B负责采访，交给C'),item('C负责制图'),item('A负责整理'),item('全员试讲')];
  assert.equal(assigned(session('组员A、组员B、组员C',{tasks:named}).plan.tasks),'2,3,1,123');
});
test('fit segments and reserve to the speaking limit and check an explicit date anchor across years',()=>{
  const brief='发布日 2026 年 12 月 29 日。展示6分钟，另有2分钟答疑。';
  const draft='发布日后第1天；第5天（下周一）\n\n6分钟展示安排\n- 开场1分钟\n- 讲述5分钟\n- 机动30秒\n- 答疑2分钟';
  for(const value of outputs(session(draft,{brief}))){
    assert.match(value,/55、275 秒，机动 30 秒，合计 360 秒。答疑另计 120 秒/);
    assert.match(value,/2027-01-03 周日，下周一是 2027-01-04 周一/);
  }
  const fits=draft.replace('讲述5分钟','讲述4.5分钟').replace('下周一','周日');
  assert.doesNotMatch(out.message(session(fits,{brief})),/超出|请核对排期/);
  assert.doesNotMatch(out.message(session(draft,{brief:'6分钟含答疑'})),/超出|请核对排期/);
});
test('explain handoffs only for confirmed teammates and protocol references in fresh tasks',()=>{
  const draft='B 主责，A 协助；C 主责出图。';
  const tasks=[
    {name:'清洗',start:1,day:1,people:[2],work:'按 first 与 pass 在两个街区试样',output:'清洗表，A 抽查 20 行'},
    {name:'图表',start:2,day:2,people:[3],work:'绘图；B 写数据更新说明',output:'图注，B 核口径；A 与 C 交叉检查图数'},
    {name:'试做',start:3,day:3,people:[1,2,3],work:'全组核对；C 试画一张，A 换区演示验收',output:'记录'}
  ];
  const s=session(draft,{tasks});
  for(const text of outputs(s)){
    assert.match(text,/按试做建议和通过条件在两个街区试样/);
    assert.match(text,/组员 1 抽查 20 行/);
    assert.match(text,/组员 2 写数据更新说明/);
    assert.match(text,/组员 2 核口径；组员 1、3 交叉检查图数/);
    assert.match(text,/组员 3 试画一张，组员 1 换区演示验收/);
  }
  const short=out.message(s,true);
  assert.match(short,/组员 1 抽查 20 行/);
  assert.match(short,/组员 2 写数据更新说明/);
  assert.match(short,/组员 3 试画一张/);
  assert.equal(s.plan.tasks.map(t=>t.people.join('')).join(','),'2,3,123');
  const literal='A 组；B 超；实验组 A 负责；样本 A 抽查；Alice 复核；李欣写图注；D 核对；按 first 与 pass 两列排序';
  assert.equal(session(draft,{tasks:[{...tasks[0],work:literal}]}).plan.tasks[0].work,literal);
  const labels=['A 组','B 超','C 类'].map(name=>({...tasks[0],name}));
  assert.equal(session('队长A，队员B，队员C',{tasks:labels}).plan.tasks.map(t=>t.people.join()).join(','),'2,2,2');
  for(const x of [session('方案A与B',{tasks}),session(draft,{tasks,brief:'组员1对应C'})])
    assert.equal(x.plan.tasks[0].output,tasks[0].output);
  const params=s.plan.params,review={tasks,materials:[{name:'原表',kind:'data',fields:[{column:'first'},{column:'pass'}]}]};
  assert.equal(rv.assess({brief:'',draft,review,params}).tasks[0].work,tasks[0].work);
  assert.equal(rv.assess({brief:'',draft,review,params,restoredAnswer:''}).tasks[0].output,tasks[0].output);
  assert.equal(rv.schedule(tasks,params)[0].output,tasks[0].output);
});
test('preserve pilot and coverage separately, without transferring hidden notes or reassigning alternatives',()=>{
  const tasks=['A选题','B核验','C文献'].map(name=>({name,people:[1],work:'取30天样例',output:'文件夹',start:1,day:1}));
  const trace={current:{plan:{stop:'连续≥365天，否则换频率。内部备注'}}};
  const s=session('队长A、队员B、队员C',{tasks,trace,alerts:['是否需要口头汇报需确认。']});
  assert.equal(s.plan.tasks.map(t=>t.people.join()).join(),'1,2,3');
  assert.equal(session('方案A、方案B、方案C',{tasks}).plan.tasks.map(t=>t.people.join()).join(),'1,1,1');
  for(const value of outputs(s)){
    assert.match(value,/30天样例/);
    assert.match(value,/连续≥365天/);
    assert.doesNotMatch(value,/内部备注|是否需要口头汇报/);
  }
});
test('check paired measurements again after an edit, without fabricating source column codes',()=>{
  const s=session('情景实验（折扣高/低 × 取餐早/晚），受访者对每个情景给购买意愿打分。');
  const fields=s.plan.materials[0].fields;
  assert.equal(fields.map(f=>f.name).join(),'匿名编号,折扣条件,取餐条件,购买意愿评分');
  assert.ok(fields.every(f=>!f.column));
  fields.pop();
  assert.match(out.message(s),/需先补齐.*购买意愿评分/);
});
test('only retain matched scores, precise submission and presentation times and flag capacity deficits',()=>{
  const brief='下周四20:00前提交。下周五上午展示。\n评分标准\n数据质量可核对。 30\n测算可复算。 35';
  const s=session('| 数据质量 30 分 | 测算 35 分 | 未证实 20 分 |\n共8个时段，每人最多2个时段。',{brief});
  for(const value of outputs(s)){
    assert.match(value,/数据质量 30 分、测算 35 分/);
    assert.match(value,/下周四20:00/);
    assert.match(value,/下周五上午/);
    assert.match(value,/还缺 2 个/);
    assert.doesNotMatch(value,/未证实|可核对。 30/);
  }
});
test('flag a stale collection total before sharing, keeping observed and partial counts intact',()=>{
  const draft='每行是一个站点的一次巡查。计划 72 次巡查。';
  const task={name:'现场巡查',work:'覆盖所有站点',output:'全组合计36条巡查记录',start:1,day:5,people:[1,2,3]};
  const s=session(draft,{tasks:[task]});
  assert.match(s.plan.warnings[0],/总量冲突.*72.*36/);
  for(const v of [...outputs(s),out.message(s,true)])assert.match(v,/总量冲突.*72.*36/);
  assert.equal(s.plan.tasks[0].output,task.output);
  for(const output of ['实际回收合计36条巡查记录','第一批合计36条巡查记录','每人计划24条巡查记录',
    '试记合计36条巡查记录','子样本合计36条巡查记录','共36条访谈记录','合计72条巡查记录','36条巡查记录']){
    assert.doesNotMatch(out.message(session(draft,{tasks:[{...task,output}]})),/总量冲突/);
  }
  assert.doesNotMatch(out.message(session(draft+'另一方案计划48次巡查。',{tasks:[task]})),/总量冲突/);
  assert.doesNotMatch(out.message(session('每行是半天汇总。计划72次巡查。',{tasks:[task]})),/总量冲突/);
  assert.doesNotMatch(out.message(session(draft,{tasks:[{...task,work:'每人负责一片区域',output:'合计24条巡查记录'}]})),/总量冲突/);
  s.plan.tasks[0].output='全组合计72条巡查记录';
  rv.checkTotals(s.plan,draft);
  assert.doesNotMatch(out.message(s),/总量冲突/);
  s.plan.materials=[{kind:'collect',name:'巡查台账',test:'合计约36条，另记漏扫。',fields:[]}];
  rv.checkTotals(s.plan,draft);
  assert.match(s.plan.warnings[0],/总量冲突.*72.*36/);
});
test('distinguish an extra assumption from a supplied limit, using the user limit first',()=>{
  const draft='共8个时段，每人最多2个时段。';
  assert.match(out.message(session(draft)),/若采用草稿.*还缺 2 个/);
  assert.match(out.message(session(draft,{brief:'每人最多1个时段。'})),/还缺 5 个/);
  assert.doesNotMatch(out.message(session(draft,{brief:'每人最多3个时段。'})),/还缺/);
});
test('a new assignment cannot silently restore an excluded survey population or a discarded midpoint',()=>{
  const brief='只调查本班学生，匿名问卷。',draft='本班一次问卷，按档位顺序编码后计算秩相关。';
  const task={name:'汇总',work:'按组中值折算分钟',output:'统计表',people:[1],start:1,day:1};
  const review={fallback:'样本不足则扩到其他班级。',tasks:[task]};
  const assess=(source=brief,r=review)=>rv.assess({brief:source,params:{mode:'auto',members:3},draft,review:r});
  const plan=assess(),s={plan,notes:{},reports:{}};
  assert.match(plan.fallback,/本班.*许可/);
  assert.equal(review.fallback,'样本不足则扩到其他班级。');
  for(const text of [...outputs(s),out.message(s,true)])assert.match(text,/本班.*按档位顺序/);
  assert.equal(assess(brief,{...review,fallback:plan.fallback}).fallback,plan.fallback);
  for(const source of ['比较不同班级的调查。','调查本班，允许扩班。'])
    assert.equal(assess(source).fallback,review.fallback);
  const permitted='须先获许可再扩到其他班级。';
  assert.equal(assess(brief,{...review,fallback:permitted}).fallback,permitted);
  const ok=assess(brief,{fallback:'报告本班频数。',tasks:[{...task,work:'不用组中值折算分钟'}]});
  assert.doesNotMatch(ok.warnings.join(''),/分工与方案冲突/);
});
test('a service in progress has a known wait if arrival and service start were observed',()=>{
  const draft='排队观察。停收时仍在队列者记滞留，离场时仍在排队者也记滞留。开始服务并观察到服务结束才算完成。';
  const s=session(draft);
  for(const t of outputs(s))assert.match(t,/开始服务.*等待时长.*服务时长.*留空/);
  assert.doesNotMatch(out.message(session(draft,{brief:'停收即终止观察。'})),/跟到离场/);
});
