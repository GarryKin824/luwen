'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {one,paired,annual} = require('./core.cjs');

const periods = ['2020','2021','2022','2023'];
const categories = ['North','South'];
const config = {...annual,end:'2023',where:[{column:'zone',values:categories}]};
function permutations(cols) {
  if (!cols.length) return [[]];
  return cols.flatMap((col,i) => permutations(cols.filter((_,j)=>i!==j)).map(rest=>[col,...rest]));
}
// Independent expectations use the source-generation tags rather than a second
// implementation of field matching, time parsing or numeric-string parsing.
function makeData(offset) {
  const all = [];
  for (let i=0; i<12; ++i) {
    for (let year=2019; year<=2024; ++year) {
      const t = i*7+year+offset;
      const id = String(i+1).padStart(2,'0');
      const zone = ['North','South','Other'][i%3];
      const numeric = t%5!==0;
      const value = numeric ? String((t%17)-8) : ['', 'pending', '--', '#N/A'][t%4];
      all.push({id,zone,year:String(year),value,numeric});
      if ((i===0&&year===2021) || t%17===0) all.push({id,zone,year:String(year),value:'1',numeric:true});
      if (t%13===0) all.push({id,zone,year:String(year),value:'',numeric:false});
    }
  }
  all.push({id:'',zone:'North',year:'2022',value:'0',numeric:true});
  all.push({id:'99',zone:'South',year:'unknown',value:'1',numeric:true});
  return all;
}

function expected(rows) {
  const selected = rows.filter(r=>periods.includes(r.year) && categories.includes(r.zone));
  const good = selected.filter(r=>r.numeric);
  const copies = row => selected.filter(other=>other.id===row.id && other.year===row.year).length;
  const complete = good.filter(row=>row.id && copies(row)===1);
  const units = new Set(complete.map(r=>r.id));
  return {
    rows:rows.length,scoped:selected.length,filled:good.length,complete:complete.length,
    duplicateRows:selected.filter(r=>r.id && copies(r)>1).length,
    missingKeys:selected.filter(r=>!r.id).length,
    units:units.size,continuous:[...units].filter(id=>periods.every(y=>complete.some(row=>row.id===id && row.year===y))).length,
    byGroup:categories.map(zone=>[selected,good,complete].map(list=>list.filter(row=>row.zone===zone).length))
  };
}
function observed(r) {
  return {
    rows:r.rows,scoped:r.scoped,filled:r.filledRows,complete:r.complete,duplicateRows:r.keys?.duplicateRows,
    missingKeys:r.keys?.missing,units:r.panel?.observedUnits,continuous:r.panel?.withAllYears,
    byGroup:r.byFilter?.[0].counts.map(t=>[t.rows,t.filled,t.uniqueComplete])
  };
}
function serialize(cols,data,format) {
  const body = data.map(row=>cols.map(n=>row[n]));
  if (format==='objects') return body.map(row=>Object.fromEntries(cols.map((n,i)=>[n,row[i]])));
  if (format==='matrix') return {columns:cols,data:body};
  if (format==='html') return '<table><tr>'+cols.map(n=>'<th>'+n+'</th>').join('')+'</tr>'+
    body.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</table>';
  return [cols,...body].map(row=>row.join(format==='csv'?',':'\t')).join('\n');
}
for (const format of ['csv','tsv','objects','matrix','html']) {
  test('P · '+format+' 四列全部 24 种顺序 × 三组缺漏与重复分布',async () => {
    for (const offset of [0,3,19]) {
      const source = makeData(offset), target = expected(source);
      for (const cols of permutations(['id','year','zone','value'])) {
        const r = await one(config,serialize(cols,source,format));
        assert.deepEqual(observed(r),target,format+' '+offset+' '+cols.join(',')+' '+r.kind+' '+(r.error||''));
      }
    }
  });
}
test('P · 复合键交集按双边有效记录直接枚举，含缺漏和一对多', async () => {
  const modes = new Set();
  for (let i=0; i<8; i++) {
    const a=makeData(i), b=makeData(i+2);
    const subset = data => data.filter(r=>categories.includes(r.zone)&&periods.includes(r.year)&&r.numeric&&r.id);
    const x=subset(a), y=subset(b);
    const trueCounts={common:0,oneToOne:0,leftMany:0,rightMany:0,manyToMany:0};
    for (const id of new Set(x.map(row=>row.id))) {
      for (const date of periods) {
        const byKey = row=>row.id===id && row.year===date;
        const m=x.filter(byKey).length,n=y.filter(byKey).length;
        if (!m || !n) continue;
        trueCounts.common++;
        trueCounts[m>1?(n>1?'manyToMany':'leftMany'):(n>1?'rightMany':'oneToOne')]++;
      }
    }
    const body=arr=>serialize(['id','year','zone','value'],arr,'objects');
    const p=await paired([config,config],[body(a),body(b)],[['id','year'],['id','year']]);
    const j=p.joins[0];
    for (const [k,v] of Object.entries(trueCounts)) {
      if (v>0) modes.add(k);
      assert.equal(j[k],v,'offset='+i+' '+k);
    }
  }
  assert.equal(modes.size,5);
});
