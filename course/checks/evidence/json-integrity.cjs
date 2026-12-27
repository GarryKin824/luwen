"use strict";
// All inputs are invented in memory. No network, disk fixtures, or model calls.
const assert = require("node:assert/strict");
const {test} = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ctx=vm.createContext({URL});
for(const id of ["plan","audit","json"]){
  const file="proof-"+id+".js";
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,"../../src/web/src",file),"utf8"),ctx,{filename:file});
}
const {proofPlan,proofJSON,proofAudit}=vm.runInContext("({proofPlan,proofJSON,proofAudit})",ctx);
const headers=["unit","period","reading"];
const fields=[{name:"unit",type:"string"},{name:"period",type:"string"},{name:"reading",type:"number",missingValue:-99}];
const row={unit:"A",period:"2023",reading:17};
const plan=(extra={})=>proofPlan.plan({checks:[{
  keys:["unit","period"],timeColumn:"period",start:"2023",end:"2023",frequency:"year",
  values:["reading"],numbers:["reading"],...extra
}]},{}).checks[0];
const parse=(body,url="https://example.org/table.json",check=plan())=>
  proofJSON.parse(typeof body==="string"?body:JSON.stringify(body),url,check);
const audit=(table,c=plan())=>proofAudit.audit(table,c).summary;
const layouts={
  records:rows=>({records:rows}),
  matrix:rows=>({rows:rows.map(r=>headers.map(k=>r[k]))}),
  parallel:rows=>Object.fromEntries(headers.map(k=>[k,rows.map(r=>r[k])]))
};
const rawValues=()=>[row,{...row,unit:"B",reading:-99},{...row,unit:"C",reading:"-99.0"},
  {...row,unit:"D",reading:-999}];

for(const [name,layout] of Object.entries(layouts)){
  test(name+" inherits publication, page limits and missing codes only along the chosen path",()=>{
    const data={fields,wrapper:{metadata:{
      datePublished:"2024-03-05",dateModified:"2024-04-01",pagination:{total:9,size:4}
    },payload:layout(rawValues())},other:{datePublished:"2011-01-01",pagination:{total:8}}};
    const t=parse(data);
    assert.equal(t.kind,"rows");
    assert.equal(t.published,"2024-03-05");
    assert.equal(t.updated,"2024-04-01");
    assert.equal(t.page.total,9);
    assert.equal(t.partial,true);
    assert.ok(t.missingCodes.get("reading").has("-99"));
    assert.equal(audit(t).complete,3);
  });
  test(name+" does not turn catalogue entries into observations",()=>{
    const table=parse({fields,...layout([row])},"https://example.org/api/catalog");
    assert.equal(table.kind,"index");
    assert.equal(audit(table).complete,undefined);
    assert.equal(parse({fields,catalog:layout([row])}).kind,"index");
  });
  test(name+" retains numeric token identity for decimal and text sentinels",()=>{
    const data=JSON.stringify({fields,...layout(rawValues())}).replace(/-999(?=[,\]}])/,"-9.90e+1");
    const table=parse(data);
    assert.deepEqual([...table.missingNumberRows.get("reading")],[3]);
    assert.deepEqual(Array.from(table.rows,r=>r[2]),["17","-99","-99.0","-9.90e+1"]);
    assert.equal(audit(table).complete,2);
  });
  test(name+" honours inner declarations, without borrowing adjacent metadata",()=>{
    const t=parse({fields,datePublished:"2010-01-01",
      wrapper:{meta:{fields:[{name:"reading",missingValues:[17]}],datePublished:"2024-12-20"},
        payload:layout([row,{...row,unit:"B",reading:-99}])},
      unrelated:{meta:{pagination:{total:700}},fields:[{name:"reading",missingValue:-99}]}});
    assert.equal(t.published,"2024-12-20");
    assert.equal(t.partial,false);
    assert.deepEqual([...t.missingCodes.get("reading")],["17"]);
    assert.equal(audit(t).complete,1);
    assert.equal(t.rows[0][2],"");
    assert.equal(t.rows[1][2],"-99");
  });
}

test("illustrations and templates cannot fill missing or empty observations",()=>{
  const roles=["example","examples","sampleRows","preview","template","demoData","mock_response","示例","模板"];
  for(const role of roles){
    const none=parse({observations:[],[role]:[row]});
    assert.equal(none.kind,"empty",role);
    assert.equal(none.section,"observations");
    const actual=parse({observations:[{unit:"A",period:"2023"}],[role]:{records:[row]}});
    assert.equal(actual.section,"observations",role);
    assert.equal(audit(actual).complete,null);
    const info=parse({[role]:[row]});
    assert.equal(info.kind,"index",role);
    assert.equal(info.rows.length,0);
  }
  const t=parse({observations:[row],diagnostics:[row],data_dictionary:[row]});
  assert.equal(audit(t).complete,1);
});
test("illustrative matrices and parallel arrays are excluded before ranking",()=>{
  for(const shape of Object.values(layouts)){
    const t=parse({observations:[],example:{fields,...shape([row])}});
    assert.equal(t.kind,"empty");
    assert.equal(t.section,"observations");
  }
});
test("typed numeric equivalence never merges padded text IDs or text codes",()=>{
  const t=parse('{"fields":[{"name":"unit","missingValue":1},{"name":"reading","missingValues":["-99"]}],"records":[{"unit":"001","period":"2023","reading":-99.0},{"unit":1.0,"period":"2023","reading":6},{"unit":"1.0","period":"2023","reading":2}]}');
  assert.deepEqual([...t.missingNumberRows.get("unit")],[1]);
  assert.equal(t.missingNumberRows.has("reading"),false);
  assert.equal(audit(t).complete,2);
  assert.equal(t.rows[0][0],"001");
  assert.equal(t.rows[0][2],"-99.0");
  assert.equal(t.rows[2][0],"1.0");
});
test("large integers, signs, negative powers and escaped property names retain decimal precision",()=>{
  const t=parse('{"fields":[{"name":"reading","missing\\u0056alues":[9007199254740993,0.01,0]}],"records":[{"reading":9007199254740992.0},{"reading":9007199254740993.00},{"reading":100e-4},{"reading":-0.0},{"reading":"-0.0"},{"reading":1.0000000000000001e-2}]}');
  assert.deepEqual([...t.missingNumberRows.get("reading")],[1,2,3]);
  assert.equal(t.rows[0][0],"9007199254740992.0");
  assert.equal(t.rows[1][0],"9007199254740993.00");
});
test("flattened cells and feature properties retain number provenance",()=>{
  const t=parse('{"fields":[{"name":"metrics.reading","_FillValue":-99}],"records":[{"metrics":{"reading":-99.0}},{"metrics":{"reading":"-99.0"}}]}');
  assert.deepEqual([...t.missingNumberRows.get("metrics.reading")],[0]);
  const geo=parse('{"fields":[{"name":"reading","noDataValue":-99}],"features":[{"properties":{"reading":-99.0}},{"properties":{"reading":"-99.0"}}]}');
  assert.deepEqual([...geo.missingNumberRows.get("reading")],[0]);
});
test("catalogue entries, standalone dictionaries, forecast choice and public read API still work",()=>{
  const catalog=parse({records:[{resource:{id:"r1",name:"Description"}}]},"https://example.org/api/catalog");
  assert.equal(catalog.entries[0].code,"r1");
  assert.equal(catalog.entries[0].title,"Description");
  assert.equal(parse({fields}).kind,"dictionary");
  const group={observations:[row],forecast:[{...row,reading:32}]};
  assert.equal(parse(group).section,"observations");
  assert.equal(parse(group,undefined,plan({terms:["forecast"]})).section,"forecast");
  assert.equal(proofJSON.read('{"x":1.00}').x,"1.00");
  assert.throws(()=>proofJSON.read('{"x":1,"x":2}'));
});
test("conflicting pagination at different levels cannot imply completeness",()=>{
  const table=parse({pagination:{total:1},response:{meta:{pagination:{total:5}},records:[row]}});
  assert.equal(table.page.conflict,true);
  assert.equal(table.page.total,undefined);
  assert.equal(table.partial,true);
});
test("an unlabelled sibling with more matching fields cannot supersede an observation group",()=>{
  const t=parse({observations:[],auxiliary:[row]});
  assert.equal(t.kind,"empty");
  assert.equal(t.section,"observations");
  assert.equal(parse({auxiliary:[row]}).kind,"rows");
});
test("nested feature descriptors remain a dictionary without an observation payload",()=>{
  const d=parse({data_features:{feature:[{name:"reading",data_type:"numeric"}]}});
  assert.equal(d.kind,"dictionary");
  assert.equal(d.dictionary[0].column,"reading");
  const v=parse({variables:{reading:{label:"Value",predicateType:"number"}}});
  assert.equal(v.kind,"dictionary");
});
