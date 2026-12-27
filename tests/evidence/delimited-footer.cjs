'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {one,basic}=require('./core.cjs');

test('An explicitly commented footer following a blank line preserves the exact header and discloses the boundary',async()=>{
 for(const [sep,symbol] of [['|','# '],[';','// '],[',','% '],['\t','# ']]){
   const data=['id?value','X?2','Y?3'].map(s=>s.replace('?',sep)).join('\r\n')+'\r\n\r\n'+symbol+'Total: 2\n';
   const r=await one(basic,data,{type:'text/plain'});
   assert.equal(r.kind,'rows',JSON.stringify(r));assert.equal(r.rows,2);assert.equal(r.partial,true);
   assert.ok(r.flags.some(k=>k.includes('注释')));
 }
});
test('No inferred comments inside a table or when another record follows',async()=>{
 for(const suffix of ['\n# count: 3','\n\n# counts\n\nC|2','\n\nexpired','\n\n"# count: 1"','\n\n# count\n9','\nZZ\n\n# end']){
    const r=await one(basic,'id|value\none|1\ntwo|2'+suffix,{type:'text/plain'});
    assert.notEqual(r.kind,'rows',JSON.stringify(r));
 }
 const r=await one(basic,'id|value\none|1\n\n# temp|4',{type:'text/plain'});
 assert.equal(r.rows,2);assert.equal(r.partial,false);
});
