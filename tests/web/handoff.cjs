const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const code=fs.readFileSync(path.join(__dirname,'../../src/web/src/course-output.js'),'utf8');
const api=vm.runInNewContext(code+'\ncourseOutput',{
  courseIntake:{student:v=>v,scrub:v=>v},courseReview:{spec:{version:'test'},parameters:v=>v},
  modelSession:{secretFree:()=>true}
});
test('joint work keeps the right owner and date, prerequisites survive sharing',()=>{
  const plan={title:'行动清单',params:{members:3,mode:'auto',days:7},requirements:[],materials:[],
    first:'确认场地及任务。'.repeat(10)+'未确认前不能入场。',pass:'检查可用时间与设备。'.repeat(8)+'取得许可后才能开始。',
    tasks:[
      {name:'整理记录',people:[2],start:6,day:6,output:'活动清单'},
      {name:'预约',people:[1,2],start:1,day:2,output:'场地确认单'},
      {name:'入场',people:[1,2,3],start:4,day:4},
      {name:'归还',people:[],start:null,day:null}
    ],alerts:[],warnings:[]};
  const text=api.message({plan});
  assert.match(text,/第 1–2 天　组员 1、2　预约/);
  assert.equal(text.split('预约').length,2);
  assert.match(text,/第 4 天　全组　入场/);
  assert.match(text,/第 6 天　组员 2　整理记录/);
  assert.match(text,/待分配　归还/);
  assert.match(text,/未确认前不能入场。/);
  assert.match(text,/取得许可后才能开始。$/);
  assert.doesNotMatch(text,/…|undefined|null/);
});

test('review alerts reach the schedule summary once, private notes stay out',()=>{
  const issue='预定的实验时长超出了排期。';
  const plan={title:'安排草稿',params:{members:2,mode:'auto',days:3},requirements:[],
    first:'启动试验',pass:'确认耗时',materials:[{name:'登记簿',fields:[]}],
    tasks:[{name:'记录',start:1,day:2,people:[1,2],work:'计时',output:'记录表'}],
    alerts:[issue,'尚需确认场地。'],warnings:[issue]};
  const text=api.message({plan,reports:{},notes:{0:{state:'yes',note:'个人核对笔记'}}});
  assert.equal(text.split(issue).length,2);
  assert.ok(text.indexOf(issue)>=0&&text.indexOf(issue)<text.indexOf('启动试验'));
  assert.match(text,/尚需确认场地/);
  assert.doesNotMatch(text,/个人核对笔记/);
});
