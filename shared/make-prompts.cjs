// Reuse the exact reviewed systems from both releases. No network or browser.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8').replace(/\r\n/g,'\n');
const course=read('docs/course/index.html');
const DB=JSON.parse(course.match(/<script [^>]*id="bundle"[^>]*>(.*?)<\/script>/s)[1]);
const get=(p)=>read('course/src/web/src/'+p+'.js');
function research(src){
  const s=src.match(/const researchSystem=([\s\S]*?);\s*function planningInput/)[1];
  return vm.runInNewContext(s,{}, {timeout:500});
}
const check=vm.runInNewContext(get('proof-check')+'\nproofCheck.system',{proofPlan:{}},{timeout:1000});
const phase=vm.runInNewContext(get('proof-dialogue')+'\nproofDialogue.system',{proofPlan:{}},{timeout:1000});
const map={design:research(read('web/src/research.js')),courseDesign:research(get('research')),
  prepare:DB.courseReview.prepare, revisit:DB.courseReview.followup, audit:DB.courseReview.audit.join('\n'),
  columns:DB.courseColumns.system, source:DB.verifySpec.prompt.join('\n'), check};
for(const key of ['plan','repair','final'])map[key]=phase(key,DB.proofSpec);
map.lookup=phase('plan',DB.proofSpec,'sources');
map.refine=phase('repair',DB.proofSpec,'sources');
if(!Object.values(map).every(x=>typeof x==='string'&&x.trim()))throw Error('Missing system');
fs.writeFileSync(path.join(__dirname,'server/prompts.json'),JSON.stringify(map,null,2)+'\n','utf8');
