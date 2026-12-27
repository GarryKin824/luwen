"use strict";
// Synthetic observations only. Exercise JSON parsing, file validation and
// exact field resolution together without a request, fixture or model call.
const assert = require("node:assert/strict");
const {test} = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ctx = vm.createContext({URL,TextDecoder,TextEncoder,Uint8Array});
for(const moduleName of ["plan","json","audit","files"]){
  const file="proof-"+moduleName+".js";
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,"../../src/web/src",file),"utf8"),ctx,{filename:file});
}
const {proofPlan,proofJSON,proofAudit,proofFiles}=vm.runInContext("({proofPlan,proofJSON,proofAudit,proofFiles})",ctx);
const check=options=>proofPlan.plan({checks:[{keys:["id"],values:["flux"],numbers:["flux"],...options}]},{}).checks[0];
const parse=(body,options)=>proofJSON.parse(typeof body==="string"?body:JSON.stringify(body),"",check(options));
const paths=t=>Object.fromEntries((t.sourcePaths||[]).map(p=>[p.path,p.column]));
async function inspect(body,options){
  const plan=check(options);
  const table=await proofFiles.read(new TextEncoder().encode(JSON.stringify(body)),
    {type:"application/json",url:"",partial:false},plan,{});
  return {table,summary:proofAudit.audit(table,plan).summary};
}

test("astronomy records expose the selected ancestry but do not invent field aliases",async()=>{
  const body={archive:{records:[{id:"T-7",detector:{flux:13.4}}]}};
  const exact=await inspect(body,{values:["detector.flux"],numbers:["detector.flux"]});
  assert.deepEqual(paths(exact.table),{
    "archive.records[].id":"id","archive.records[].detector.flux":"detector.flux"
  });
  assert.equal(exact.summary.complete,1);
  const wanted="archive.records[].detector.flux";
  const proposed=await inspect(body,{values:[wanted],numbers:[wanted]});
  assert.equal(paths(proposed.table)[wanted],"detector.flux");
  assert.equal(proposed.summary.fields.find(f=>f.column===wanted).match,"absent");
  assert.equal(proposed.summary.complete,null);
  assert.ok(!proposed.table.columns.includes(wanted));
});

test("geological features retain property, attribute and feature ancestry without geometry values",async()=>{
  const body={features:[{id:"private-core-code",properties:{layer:{thickness:38.625}},
    attributes:{material:"private-description"},geometry:{type:"Point",coordinates:[802331.225,230201.185]}}]};
  const {table,summary}=await inspect(body,{values:["layer.thickness"],numbers:["layer.thickness"]});
  assert.equal(summary.complete,1);
  assert.deepEqual(paths(table),{"features[].id":"id","features[].properties.layer.thickness":"layer.thickness",
    "features[].attributes.material":"material","features[].geometry.type":"geometry.type"});
  assert.doesNotMatch(JSON.stringify(table.sourcePaths),/private|Point|38\.625|802331|230201|coordinates/);
  assert.ok(table.sourcePaths.every(p=>Object.keys(p).sort().join(",")==="column,path"));
  const wanted="features[].properties.layer.thickness";
  const byPath=await inspect(body,{values:[wanted],numbers:[wanted]});
  assert.equal(byPath.summary.complete,null);
  assert.equal(byPath.summary.fields.find(f=>f.column===wanted).actual,"");
});

test("a geometry without an explicitly observed type never supplies a type value",()=>{
  const t=parse({features:[{id:"F",properties:{flux:7},geometry:{coordinates:[10,20]}}]});
  assert.ok(!t.columns.includes("geometry.type"));
  assert.ok(!JSON.stringify(t.sourcePaths).includes("geometry"));
});

test("a feature ID cannot be substituted for a property ID in one row or across rows",async()=>{
  for(const features of [
    [{id:"top",properties:{id:"inner",flux:1}}],
    [{id:"first",properties:{flux:1}},{properties:{id:"second",flux:2}}],
    [{id:"first",attributes:{id:"second",flux:1}}],
    [{properties:{id:"first",flux:1}},{attributes:{id:"second"},properties:{flux:2}}]
  ]){
    const {table,summary}=await inspect({features});
    assert.ok(!table.columns.includes("id"));
    assert.ok(!Object.values(paths(table)).includes("id"));
    assert.equal(summary.complete,null);
    assert.equal(paths(table)["features[].properties.flux"]||paths(table)["features[].attributes.flux"],"flux");
    assert.match(table.flags.join(" "),/同名字段/);
  }
});

test("equal-looking property, attribute and outer names cannot overwrite one another",async()=>{
  for(const feature of [
    {id:"x",properties:{flux:1},attributes:{flux:2}},
    {id:"x",flux:3,properties:{flux:1}},
    {id:"x",flux:4,attributes:{flux:4}}
  ]){
    const {table,summary}=await inspect({features:[feature]});
    assert.equal(paths(table)["features[].id"],"id");
    assert.ok(!table.columns.includes("flux"));
    assert.equal(summary.complete,null);
  }
});

test("one output column cannot mix dotted keys and nested paths, even across records",()=>{
  for(const rows of [
    [{"instrument.flux":1,instrument:{flux:2}}],
    [{instrument:{flux:1}},{"instrument.flux":2}],
    [{"instrument.flux":1},{instrument:{flux:2}}],
    [{signal:[2],"signal[]":"raw"}],
    [{"signal[]":"raw",signal:[2]}],
    [{signal:[2]},{"signal[]":"raw"}]
  ])assert.throws(()=>parse({records:rows}),/重名/);
  assert.throws(()=>parse({records:[{"":{flux:1}}]}),/空白属性/);
  assert.throws(()=>parse('{"records":[{"flux":1,"flux":2}]}'),/重名/);
});

test("unsafe or structurally ambiguous names cannot create new path claims",async()=>{
  const row={id:"C",flux:5,["odd.field"]:1,["odd[]"]:2,["__proto__"]:3,constructor:4,
    ["a\u200bb"]:5,["key@example.org"]:6,["<header>"]:7,["access_token"]:8,["ID1234567890"]:9};
  const {table}=await inspect({records:[row]});
  assert.deepEqual(paths(table),{"records[].id":"id","records[].flux":"flux"});
  assert.match(table.flags.join(" "),/未列出不代表缺列/);
  for(const name of ["outer.inner","outer[]","user@example.org","outer\u202e","<label>"]){
    const t=parse({[name]:{records:[{id:"C",flux:2}]}});
    assert.equal(t.sourcePaths,undefined);
    assert.equal(t.rows.length,1);
  }
});

test("parallel arrays report actual array labels, with no invented names for matrix headers",()=>{
  const t=parse({weather:{year:["2023"],rain:[17]}},{keys:["year"],values:["rain"],numbers:["rain"]});
  assert.deepEqual(paths(t),{"weather.year[]":"year","weather.rain[]":"rain"});
  assert.equal(parse({fields:["id","flux"],rows:[["u",9]]}).sourcePaths,undefined);
  assert.equal(parse([{id:"u",flux:9}]).sourcePaths,undefined);
  assert.equal(parse({records:[]}).sourcePaths,undefined);
  assert.equal(parse({template:[{id:"u",flux:9}]}).sourcePaths,undefined);
});

test("only the selected sequence contributes mappings",()=>{
  const body={observations:[{id:"U",flux:1}],forecast:[{id:"U",flux:2}],example:[{id:"U",flux:4}]};
  assert.deepEqual(paths(parse(body)),{"observations[].id":"id","observations[].flux":"flux"});
  assert.deepEqual(paths(parse(body,{terms:["forecast"]})),{"forecast[].id":"id","forecast[].flux":"flux"});
});

test("path limits retain requested headers, never cut names and check collisions before slicing",()=>{
  const wide=Object.fromEntries(Array.from({length:44},(_,i)=>["band"+i,i]));
  const wanted="records[].band43";
  const t=parse({records:[wide]},{values:[wanted],numbers:[wanted]});
  assert.equal(t.sourcePaths.length,16);
  assert.equal(t.sourcePaths[0].path,wanted);
  assert.match(t.flags.join(" "),/部分可唯一核实/);
  const longFields=Object.fromEntries(Array.from({length:24},(_,i)=>["K".repeat(100)+i,i]));
  const large=parse({records:[longFields]});
  assert.ok(large.sourcePaths.length<16);
  assert.ok(large.sourcePaths.reduce((n,p)=>n+p.path.length+p.column.length,0)<=1600);
  assert.ok(large.sourcePaths.every(p=>p.path==="records[]."+p.column&&Object.hasOwn(longFields,p.column)));
  const expanded=parse({["B".repeat(110)]:{records:[{["Z".repeat(100)]:4,id:"X"}]}});
  assert.deepEqual(Object.values(paths(expanded)),["id"]);
  const dup=parse({records:[{id:"X",...wide,ID:"Y"}]});
  assert.ok(!Object.values(paths(dup)).some(v=>v.toLowerCase()==="id"));
  assert.throws(()=>parse({records:[{...wide,detector:{flux:2}},{"detector.flux":7}]}),/重名/);
});

test("a partial expansion cannot introduce a header from an unexamined row",()=>{
  const raw='{"records":['+'{"id":"unit"},'.repeat(80000)+'{"outside":5}]}';
  const t=parse(raw);
  assert.equal(t.partial,true);
  assert.equal(t.rows.length,80000);
  assert.ok(!t.columns.includes("outside"));
  assert.equal(t.sourcePaths,undefined);
  assert.match(t.flags.join(" "),/部分记录未展开/);
});

test("a literal header matching the displayed path keeps its own exact meaning",async()=>{
  const body={records:[{id:"X",flux:12,"records[].flux":null}]};
  const target="records[].flux";
  const {table,summary}=await inspect(body,{values:[target],numbers:[target]});
  assert.equal(summary.fields.find(f=>f.column===target).match,"exact");
  assert.equal(summary.complete,0);
  assert.equal(paths(table)[target],undefined);
  assert.equal(paths(table)["records[].id"],"id");
});

test("a conflicting id cannot return through another normalized spelling",async()=>{
  const {table,summary}=await inspect({features:[{id:"root",properties:{id:"inner",ID:"variant",flux:2}}]});
  assert.ok(!table.columns.some(k=>k.toLowerCase()==="id"));
  assert.equal(summary.complete,null);
  assert.equal(paths(table)["features[].properties.flux"],"flux");
});

test("a dotted group label must not be confused with an actual nested collection",()=>{
  const t=parse({"outer.records":[{id:"a",flux:5}],outer:{records:[{id:"b",flux:6}]}});
  assert.equal(t.kind,"index");
  assert.equal(t.sourcePaths,undefined);
});

test("distinct fully qualified IDs stay separate even when their leaf names agree",async()=>{
  const {table,summary}=await inspect({features:[{
    id:"site",properties:{instrument:{id:"meter"},flux:4},attributes:{survey:{id:"survey"}}
  }]},{keys:["id","instrument.id","survey.id"]});
  assert.equal(summary.complete,1);
  assert.deepEqual(paths(table),{
    "features[].id":"id","features[].properties.instrument.id":"instrument.id",
    "features[].attributes.survey.id":"survey.id","features[].properties.flux":"flux"
  });
});

test("a scalar and an array at the same source path cannot yield two unique mappings",()=>{
  const table=parse({records:[{id:"alpha",band:null},{id:"beta",band:[3,4]}]});
  assert.deepEqual(paths(table),{"records[].id":"id"});
  assert.match(table.flags.join(" "),/未列出不代表缺列/);
});
