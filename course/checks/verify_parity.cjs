const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {DB,cases,table,proposals}=JSON.parse(fs.readFileSync(0,'utf8'));
const script=['course-core','course-intake','course-review','course-sheet','source-check','source-data']
 .map(k=>fs.readFileSync(path.join(__dirname,'../src/web/src',k+'.js'),'utf8')).join('\n');
const out=vm.runInNewContext(script+'\n({counts:cases.map(([s,edits])=>sourceData.verify(table,sourceCheck.table(s),edits).result),proposals:proposals.map(s=>sourceCheck.analyze(sourceCheck.read(JSON.stringify({sources:[s]}))))})',{DB,cases,table,proposals});
process.stdout.write(JSON.stringify(out));
