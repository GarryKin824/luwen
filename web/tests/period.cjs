// No network; both web entry points must use the same range logic.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const file of ['../src/engine.js','../../course/src/web/src/engine.js']){
 const src=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const fn=src.slice(src.indexOf('function period('),src.indexOf('const isPublic='));
 const period=vm.runInNewContext(fn+'\nperiod',{thisYear:2026,norm:s=>s.normalize('NFKC')});
 for(const [q,expected] of [
  ['比较五年内不同地区的人均收入',[2021,2025]],[' 3 年内的降水',[2023,2025]],
  ['最近七年',[2019,2025]],['近十二年',[2014,2025]],['过去的 20 年',[2006,2025]],
  ['二十一年内',[2005,2025]],['2020年至2022年',[2020,2022]],['去年',[2025,2025]],
  ['未来五年内',[2027,2031]],['事件发生后三年内',[null,null]],['毕业五年内',[null,null]],
  ['只能观察两年',[null,null]],['五年级的问卷',[null,null]],['全球人口数量',[null,null]]
 ])assert.deepEqual(Array.from(period(q)),expected,q);
}
console.log('Relative and explicit calendar windows OK for both releases.');
