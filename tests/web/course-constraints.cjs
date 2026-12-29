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
