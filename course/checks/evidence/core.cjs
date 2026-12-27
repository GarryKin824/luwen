'use strict';
// The terminal test helper also reads its own entry point. This narrower harness
// reads only the listed proof modules and the course schema. All data is synthetic.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../src');
const modules = ['course-sheet','proof-plan','proof-json','proof-distributions','proof-html','proof-files','proof-audit','proof-run','proof-dialogue','proof-check','proof-view'];
const source = modules.map(file => fs.readFileSync(path.join(root,'web/src',file+'.js'),'utf8')).join('\n');
const spec = JSON.parse(fs.readFileSync(path.join(root,'.agents/skills/research-database-catalog/assets/course_proof.json'),'utf8'));
const blocked = () => { throw Error('Offline only'); };
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const courseView = {act:()=>'',small:esc,prose:esc};
const lib = new Function('fetch','DB','courseView','esc','icon',source +
  '\nreturn {proofPlan, proofFiles, proofAudit, proofRun, proofDialogue, proofCheck, proofView, courseSheet};')(
  blocked,{proofSpec:spec},courseView,esc,()=> '');
const {proofPlan, proofRun, proofView} = lib;
function plan(checks, joins = []) {
  return proofPlan.plan({checks, joins}, spec);
}
async function collect(check, data, options = {}) {
  const raw = typeof data === 'string' ? data : JSON.stringify(data);
  const packet = {bytes:new TextEncoder().encode(raw),status:200,partial:false,time:'2024-05-01T00:00:00.000Z',
    type: options.type || (raw.startsWith('<')?'text/html':/^[\[{]/.test(raw)?'application/json':'text/csv')};
  return proofRun.analyze({role:options.role || 'source',url:options.url || ''}, check, packet, spec);
}
async function one(options, data, req) {
  return (await collect(plan([options]).checks[0], data, req)).receipt;
}
async function paired(checks, datasets, keyPairs, requests = []) {
  const joins = [{a:1,b:2,left:keyPairs[0],right:keyPairs[1]}];
  const p = plan(checks, joins);
  const parts = await Promise.all(p.checks.map((c,i) => collect(c,datasets[i],requests[i])));
  return proofRun.report({plan:p,index:[]},parts);
}
// Render the actual proof panel. The surrounding shell only supplies escaped
// text and inert placeholders for the icon and button helpers.
async function panel(options, data) {
  const p = plan([options]);
  const part = await collect(p.checks[0], data);
  const work = {plan:p,index:[],requests:[]};
  const result = proofRun.report(work,[part]);
  return proofView.panel({trace:{current:work,result,parts:[part],answer:'QA',tab:'sources'}});
}
const basic = {keys:['id'],values:['value'],numbers:['value']};
const annual = {...basic,keys:['id','year'],time:'year',start:'2020',end:'2021',frequency:'year'};
const rows = [{id:'A',value:null},{id:'B',value:9}];
module.exports = {...lib,spec,plan,collect,one,paired,panel,basic,annual,rows};
