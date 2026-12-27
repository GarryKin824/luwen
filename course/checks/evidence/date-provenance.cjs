'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const sources=['proof-plan','proof-html'].map(f=>fs.readFileSync(path.join(__dirname,'../../src/web/src/'+f+'.js'),'utf8')).join('\n');
const {parse,calendarDay}=Function(sources+'\nreturn {parse:proofHTML.parse,calendarDay:proofPlan.calendarDay}')();
const {one,spec}=require('./core.cjs');
const raw=(meta,body='')=>'<html><head><title>统计公报</title>'+meta+'</head><body>'+body+'</body></html>';
const run=x=>parse(x,'https://data.gov/stat',{terms:[],anchors:[],keys:[],values:[],where:[]},spec);
test('publication and update dates must be real and explicitly marked',()=>{
 const doc=run(raw('<meta content="2024-02-29 17:32" name="PubDate"><meta property="article:modified_time" content="2025-01-01T18:10:00-06:00">','2027-01-01'));
 assert.equal(doc.published,'2024-02-29');assert.equal(doc.updated,'2025-01-01');
 assert.equal(calendarDay('2023-02-29'),'');assert.equal(calendarDay('2024-06-31'),'');
 assert.equal(calendarDay('2024年1月2日'),'2024-01-02');assert.equal(calendarDay('June 2, 2025'),'');
 assert.equal(calendarDay('2025-01-01 foo'),'');
});
test('ignore body, hidden text, competing tags and unrelated reference dates',()=>{
 let doc=run(raw('<meta name="date" content="2024-11-11"><script><meta itemprop="datePublished" content="2020-01-01"></script>','<meta itemprop="datePublished" content="2022-03-04">2020年报告'));
 assert.ok(!doc.published&&!doc.updated);
 doc=run(raw('<meta name="dc.date.issued" content="2024-01-20"><meta property="article:published_time" content="2024-01-21">'));
 assert.ok(!doc.published&&doc.flags.some(s=>s.includes('多个发布日期')));
});
test('metadata date is distinct from the observation dates',async()=>{
 const receipt=await one({keys:['time'],values:['temp']},[{pages:1,total:1,lastupdated:'2023-05-20'},[{time:'2021',temp:2}]],{url:'https://api.worldbank.org/v2/country/FR/indicator/EXAMPLE'});
 assert.equal(receipt.updated,'2023-05-20');assert.equal(receipt.complete,1);assert.ok(!receipt.published);
});
