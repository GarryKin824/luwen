'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const readSource=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');
// Only the two local source files run. Public HTML passes in as inert text after compilation.
const parse=vm.runInNewContext(readSource('../../src/web/src/proof-plan.js')+'\n'+readSource('../../src/web/src/proof-html.js')+'\nproofHTML.parse',
  {URL},{contextCodeGeneration:{strings:false,wasm:false}});
function parsePage(raw,url,check){
  const result=parse(raw,url,check,{hosts:[new URL(url).hostname],soda:[],rawOwners:[]});
  return JSON.parse(JSON.stringify(result));
}
function publicChecks(page,url){
  const raw=fs.readFileSync(0,'utf8'),checks=[];
  function check(query,verify){
    const then=performance.now();
    const a=parsePage(raw,url,query);
    const summary={query,kind:a.kind,section:a.section||a.title,columns:a.columns,rows:a.rows.length,
      matches:a.matches,flags:a.flags,links:a.links.length,ms:Math.round(performance.now()-then)};
    try{
      verify(a);
      assert.equal(a.format,'HTML');
      assert.equal(a.kind==='rows',a.rows.length>0);
      assert.ok(a.rows.every(row=>row.length===a.columns.length));
      assert.ok(a.links.every(link=>new URL(link.url).hostname===new URL(url).hostname));
    }catch(e){
      process.stderr.write(JSON.stringify({...summary,first:a.rows[0],last:a.rows.at(-1),links:a.links.slice(0,2)})+'\n');
      throw e;
    }
    checks.push(summary);
  }
  switch(page){
    case 'cn':
      check({values:['年末数','比重'],keys:['指标'],terms:['全国人口','城镇','虚构术语']},a=>{
        assert.deepEqual(a.columns,['指标','年末数（万人）','比重（%）']);
        assert.deepEqual(a.rows[0],['全国人口','140828','100.0']);
        assert.equal(a.rows.length,9);
        assert.match(a.section,/表1 .*人口/);
        assert.deepEqual(a.matches,['全国人口','城镇']);
      });
      check({values:['全国','城市','农村'],terms:['居民消费价格']},a=>{
        assert.deepEqual(a.columns,['指标','全国','城市','农村']);
        assert.deepEqual(a.rows[0],['居民消费价格','0.2','0.2','0.3']);
        assert.match(a.section,/表2 .*单位：%/);
        assert.equal(a.rows.length,9);
      });
      check({},a=>assert.equal(a.kind,'page'));
      break;
    case 'cnIndex':
      check({terms:['2024年']},a=>{
        assert.equal(a.kind,'index');
        assert.equal(a.links[0].title,'2024年');
        assert.deepEqual(a.rows,[]);
      });
      break;
    case 'sh':
      check({keys:['指标'],values:['市级','区级'],terms:['公共图书馆']},a=>{
        assert.deepEqual(a.columns,['指标','合计','市级','区级']);
        assert.deepEqual(a.rows[0],['机构数（个）','20','2','18']);
        assert.deepEqual(a.rows[1],['从业人员（人）','2135','957','1178']);
        assert.equal(a.rows.length,16);
        assert.match(a.section,/公共图书馆/);
      });
      break;
    case 'shWeather':
      check({time:'月份',values:['平均气温','降水量']},a=>{
        assert.equal(a.columns[1],'平均气温（℃）');
        assert.equal(a.columns[7],'降水量（毫米）');
        assert.equal(a.rows.length,12);
        assert.equal(a.rows[0][3],'-5.1');
        assert.equal(a.rows[5][7],'309.5');
      });
      break;
    case 'shIndex':
      check({terms:['公共图书馆']},a=>{
        assert.equal(a.kind,'index');
        assert.match(a.links[0].title,/公共图书馆/);
        assert.match(a.links[0].url,/nj24\.htm\?d1=2024tjnj\/C2215\.htm/i);
      });
      break;
    case 'hk':
      check({time:'Month',values:['Total (mm)','Duration (hours)'],terms:['rainfall','temperature']},a=>{
        assert.match(a.section,/Table 2\./);
        assert.equal(a.columns[4],'Number of Days with / 25 mm or more');
        assert.equal(a.rows.length,13);
        assert.deepEqual(a.rows[5],['June','491.5','118','19.33','6.03','2.90']);
        assert.deepEqual(a.matches,['rainfall']);
      });
      break;
    case 'eia':
      check({keys:['Decade'],values:['Year-0','Year-9']},a=>{
        assert.equal(a.columns.length,11);
        assert.equal(a.rows[0][1],'');
        assert.equal(a.rows[0][8],'18.53');
        assert.equal(a.rows[1][10],'17.90');
      });
      break;
    case 'bls':
      check({terms:['Table A. Percent changes','Food at home'],values:['Seasonally adjusted changes from preceding month']},a=>{
        assert.match(a.section,/Table A\./);
        assert.equal(a.columns[0],'行名（补标）');
        assert.match(a.columns[1],/changes from preceding month \/ Jun\. 2024$/);
        assert.equal(a.rows.length,21);
        assert.equal(a.rows[0][8],'2.9');
        assert.ok(a.flags.some(s=>s.includes('脚注')));
      });
      break;
    case 'nasa':
      check({terms:['Diameter','Gravity'],values:['EARTH','MARS']},a=>{
        assert.equal(a.columns[3],'EARTH');
        assert.equal(a.columns[5],'MARS');
        assert.match(a.rows[0][0],/10\^24/);
        assert.equal(a.rows[1][3],'12,756');
        assert.equal(a.rows[1][5],'6792');
      });
      break;
    case 'boc':
      check({terms:['现汇买入价'],time:'发布日期'},a=>{
        assert.equal(a.columns.length,8);
        assert.equal(a.columns[0],'货币名称');
        assert.equal(a.columns[1],'现汇买入价');
        assert.equal(a.columns.at(-1),'发布时间');
        assert.ok(a.rows.length>10);
      });
      break;
    default:throw Error('unknown public page');
  }
  process.stdout.write(JSON.stringify(checks));
}
function selfTest(){
  const source='https://data.agency.gov/stats/edition.html';
  const run=(html,check={})=>parsePage(html,source,check);
  const tr=(cells,tag='td')=>'<tr>'+cells.map(x=>'<'+tag+'>'+x+'</'+tag+'>').join('')+'</tr>';
  const table=(names,rows,caption='',attrs='')=>'<table '+attrs+'><caption>'+caption+'</caption>'+
    tr(names,'th')+rows.map(r=>tr(r)).join('')+'</table>';
  const first=table(['Region','Count'],[['North','12'],['South','7']],'Table A. Urban visits');
  const second=table(['Year','Sales'],[['2021','8'],['2022','9']],'Table B. Regional sales');
  const checks=[];
  function test(name,run){checks.push({name,run})}
  function noRows(raw){
    const r=run(raw);
    assert.notEqual(r.kind,'rows');
    assert.deepEqual(r.columns,[]);assert.deepEqual(r.rows,[]);
  }
  test('plain page and safe empty input',()=>{
    for(const raw of ['',null,undefined,{},0,'Plain public page']){
      const r=run(raw);assert.equal(r.kind,'page');assert.deepEqual(r.links,[]);
    }
  });
  test('table has plain text only and no synthetic keys',()=>{
    const r=run('<title>Visit data</title>'+first);
    assert.deepEqual(r.rows,[['North','12'],['South','7']]);
    assert.deepEqual(r.columns,['Region','Count']);
    assert.equal(r.section,'Table A. Urban visits');
    assert.equal(r.title,'Visit data');assert.equal(r.format,'HTML');
    assert.ok(!r.partial);
  });
  test('supplementary unit and three header levels',()=>{
    const r=run('<h2>流量统计</h2><p>单位：千人</p><table><thead>'+
      '<tr><th rowspan="3">地&nbsp; 区</th><th colspan="2">入馆</th></tr>'+
      '<tr><th>工作日</th><th>周末</th></tr><tr><th>（人）</th><th>（人）</th></tr></thead>'+
      '<tbody><tr><th scope=row>东部</th><td>1</td><td>2</td></tr></tbody></table>');
    assert.deepEqual(r.columns,['地区','入馆 / 工作日（人）','入馆 / 周末（人）']);
    assert.equal(r.section,'流量统计 · 单位：千人');
  });
  test('partly merged header is not mistaken for caption',()=>{
    const r=run('<table><tr><th><th colspan=2>Visits<tr><th>Place<th>Men<th>Women'+
      '<tr><td>East<td>1<td>2<tr><td>West<td>2<td>3</table>');
    assert.deepEqual(r.columns,['Place','Visits / Men','Visits / Women']);
    assert.equal(r.section,'');
  });
  test('merged names expand, missing values stay empty',()=>{
    const r=run('<table><tr><th>Region<th>Year<th>Value'+
      '<tbody><tr><th rowspan=0 scope=rowgroup>East<td>2023<td>10<tr><td>2024<td>'+
      '<tbody><tr><th scope=row>West<td>2024<td>20</table>');
    assert.deepEqual(r.rows,[['East','2023','10'],['East','2024',''],['West','2024','20']]);
    assert.ok(r.flags.some(s=>s.includes('合并')));
  });
  test('Office spacer spans and missing markers',()=>{
    const r=run('<table><tr><td>指标<td>合计<td><br><tr><td>甲<td colspan=2>1 234.0'+
      '<tr><td>乙<td colspan=2>- 1.0<tr><td>丙<td colspan=2>—</table>');
    assert.deepEqual(r.columns,['指标','合计']);
    assert.deepEqual(r.rows,[['甲','1234.0'],['乙','-1.0'],['丙','—']]);
  });
  test('row headers in body must not become extra column headers',()=>{
    const r=run('<table><tr><th>Year<th>Value<tr><th>2021<td><tr><th>2022<td>8<tr><th>2023<td>6</table>');
    assert.deepEqual(r.columns,['Year','Value']);assert.equal(r.rows.length,3);
  });
  test('repeated headers, source lines and footnotes are not data',()=>{
    const r=run(table(['时间','值'],[['2022','9'],['时间','值'],['2023','7'],['来源','初步统计'],['注：','2025']]));
    assert.deepEqual(r.rows,[['2022','9'],['2023','7']]);
    assert.ok(r.flags.some(s=>s.includes('脚注')));
  });
  test('title rows, single labels and grouped data',()=>{
    const r=run('<table><tr><td colspan=3>表1 校园用电<tr><td>楼栋<td>春季<td>秋季'+
      '<tr><td colspan=3>教学区<tr><td>甲<td>20<td>21<tr><td>乙<td>30<td>28'+
      '<tr><td colspan=3>注：按原表计。</table>');
    assert.equal(r.section,'表1 校园用电');assert.equal(r.rows.length,2);
  });
  test('numeric qualifiers, escaped markup, Chinese entities and units',()=>{
    const r=run(table(['A','kg/m<sup>3</sup>'],[['&#x4e2d;&#22269;','&lt;0.5'],['&lt;img src=x&gt;','&minus;0.2']]));
    assert.equal(r.columns[1],'kg/m^3');assert.deepEqual(r.rows[0],['中国','<0.5']);
    assert.ok(!r.rows[1][0].includes('<img'));assert.equal(r.rows[1][1],'−0.2');
  });
  test('whitespace in a quote and literal greater-than',()=>{
    const r=run(first.replace('<table ','<TABLE title="a > b" data-label=\'foo bar\' '));
    assert.equal(r.kind,'rows');
  });
  test('blank leading header is visibly marked',()=>{
    const r=run(table(['','Revenue'],[['East','1'],['West','2']]),{terms:['行名','补标']});
    assert.equal(r.columns[0],'行名（补标）');assert.deepEqual(r.matches,[]);
    assert.ok(r.flags.some(s=>s.includes('补标')));
  });
  test('catalogue, date list and address book do not qualify as measures',()=>{
    noRows(table(['序号','机构名称','成立年份'],[['1','甲','2023'],['2','乙','2024']]));
    noRows(table(['Dataset name','Number of files'],[['Table A','33'],['Table B','12']]));
    noRows(table(['Location','Postal Code'],[['East','3456'],['West','2305']]));
    noRows(table(['Name','Phone'],[['A','1234'],['B','5678']]));
    noRows(table(['Name','Age'],[['A','20'],['B','21']]));
    noRows(table(['标题','发布日期'],[['甲','2023-01-01'],['乙','2024-01-01']]));
    noRows(table(['Title','Publication Year'],[['A','2021'],['B','2024']]));
  });
  test('directory rows with repeated links',()=>{
    const r=run('<title>Data catalogue</title>'+table(['Subject','Results'],[
      ['<a href="/one.csv">Arts</a>','76'],['<a href="/two.csv">Economics</a>','28']]));
    assert.equal(r.kind,'index');assert.equal(r.rows.length,0);assert.equal(r.links.length,2);
  });
  test('layout, headerless rows and ambiguous headers rejected',()=>{
    noRows(table(['Main','Side'],[['Chart','2'],['Image','3']],'','role=presentation'));
    noRows('<table><tr><td>East<td>20<tr><td>West<td>30<tr><td>South<td>60</table>');
    noRows('<table><tr><td>East<td>2020<tr><td>West<td>2021<tr><td>South<td>2023</table>');
    noRows(table(['A','A'],[['1','2'],['3','4']]));
    noRows(table(['A','','B'],[['East','X','1'],['West','Y','2']]));
    noRows(table(['A','B'],[['x','y'],['z','q']]));
  });
  test('wrong widths, overlapping spans and ambiguous numeric merges rejected',()=>{
    noRows(table(['A','B'],[['N','1'],['S','2','3']]));
    noRows('<table><tr><th>A<th rowspan=2>B<th>C<tr><td colspan=2>X<td>Y<tr><td>a<td>1<td>2</table>');
    noRows('<table><tr><th>A<th>B<th>C<tr><td>a<td colspan=2>11<tr><td>b<td>2<td>3</table>');
    noRows('<table><tr><th>A<th>B<th>C<tr><td>a<td rowspan=2>11<td>5<tr><td>b<td>3</table>');
  });
  test('only nested data table is read',()=>{
    assert.deepEqual(run('<table><tr><td>navigation<td>'+first+'</table>').rows,run(first).rows);
  });
  test('same table repeated vs different tables tied',()=>{
    assert.equal(run(first+first).rows.length,2);noRows(first+second);
    assert.equal(run(first+second,{terms:['unknown']}).kind,'page');
    assert.equal(run(first+second,{time:'Year'}).section,'Table B. Regional sales');
    assert.equal(run(first+second,{keys:['Region']}).section,'Table A. Urban visits');
    assert.equal(run(first+second,{values:['Sales']}).section,'Table B. Regional sales');
  });
  test('a row name may select a table without being promoted to a column',()=>{
    const a=table(['指标','总计'],[['全国人口','100'],['城镇人口','60']],'人口统计');
    const b=table(['指标','总计'],[['机构数','21'],['读者数','500']],'图书馆');
    const r=run(b+a,{values:['全国人口']});
    assert.equal(r.section,'人口统计');assert.deepEqual(r.columns,['指标','总计']);
    assert.deepEqual(r.matches,[]);
  });
  test('term matches isolated to chosen table, literal and bounded',()=>{
    const r=run(second+first,{terms:['Visits','NORTH','missing','or','.*','[n]','z'.repeat(200),'Visits'],values:['Count']});
    assert.deepEqual(r.matches,['Visits','NORTH']);
    const p=run('<p>指标</p><p>人口</p>',{terms:['指标人口']});
    assert.deepEqual(p.matches,[]);
  });
  test('registration, access and error responses are not data',()=>{
    for(const text of ['Access denied','Please sign in','Sign up','User registration','Registration','404 Not Found','用户注册','页面未找到','请先登录','人机验证']){
      const r=run('<title>'+text+'</title>'+first+'<a href="a.csv">Download</a>');
      assert.equal(r.kind,'page',text);assert.deepEqual(r.links,[]);
    }
    noRows('<input type="password">'+first);
    noRows('<p>请先登录</p>'+'x'.repeat(500)+first);
  });
  test('navigation alone cannot block a public table',()=>{
    assert.equal(run('<title>Public data</title><nav><a href="/login">Sign in</a></nav>'+first).kind,'rows');
  });
  test('no raw-text, template, comment, hidden or embedded content execution',()=>{
    for(const n of ['script','style','textarea','iframe','template','svg','noscript','object']){
      const r=run('<'+n+'>throw Error("must not run");'+second+'<a href="wrong.csv">Wrong</a></'+n+'>'+first,{terms:['Sales','Wrong']});
      assert.deepEqual(r.rows,run(first).rows,n);assert.deepEqual(r.matches,[]);assert.deepEqual(r.links,[]);
    }
    noRows('<!-- '+first+' -->');noRows('<div hidden>'+first+'</div>');noRows('<div aria-hidden="TRUE">'+first+'</div>');
    assert.equal(run('<svg/>'+first).kind,'rows');
    assert.equal(run(first.replace('</table>','<tr style="display:none"><td>x<td>200</tr></table>')).rows.length,2);
  });
  test('only approved supplied href values appear in links',()=>{
    const raw='<title>Data catalogue</title><a href="datasets/r.csv?a=1&amp;b=2">Dry</a>'+
      '<a data-x=">" HREF="/wet.xlsx">Rainfall</a><a href="/wet.xlsx">Again</a>'+
      '<a href="https://other.agency.gov/c.csv">Other</a><a href="/login">Account</a>'+
      '<a href="http://data.agency.gov/d.csv">Plain</a><a href="#local">Jump</a>'+
      '<a href="javascript:void(0)">Code</a><a href="/fake.js">Binary</a>'+
      '<a href="/export?token=placeholder">Private</a><a onclick="bad()">Fake</a>';
    const r=run(raw,{terms:['Rainfall']});
    assert.deepEqual(r.links,[{title:'Rainfall',url:'https://data.agency.gov/wet.xlsx'},
      {title:'Dry',url:'https://data.agency.gov/stats/datasets/r.csv?a=1&b=2'}]);
  });
  test('base tag and collapsed catalogue, no hidden data table',()=>{
    const raw='<base href="/items/"><ul style="display:none"><li><a href="a.csv">A</a>'+
      '<li><a href="b.csv">B</a>'+first+'</ul>';
    const r=run(raw);
    assert.equal(r.kind,'index');assert.equal(r.rows.length,0);
    assert.equal(r.links[0].url,'https://data.agency.gov/items/a.csv');
    assert.deepEqual(run(raw.replace('/items/','https://other.agency.gov/')).links,[]);
  });
  test('unclosed or excessive input is not reported as a complete table',()=>{
    noRows(first.replace('</table>',''));
    noRows(first.replace('Count','X'.repeat(1000)));
    noRows(first.replace('<th>Count','<th colspan="99999999">Count'));
    noRows('<script>'+first+'<'.repeat(20000));
    noRows('<div title="'+'x'.repeat(100000)+'">'+first);
    noRows('<'.repeat(150000)+first);
    noRows(' '.repeat(3200000)+first);
  });
  test('generated malformed fragments remain bounded and rectangular',()=>{
    const tags=['<table>','<tr>','<th>','<td>','<td rowspan=2>','<td colspan=2>','<thead>','<tbody>',
      '<th scope=row>','Column','2024','−3.5','</th>','</td>','</tr>','</table>','<br>','<svg/>','<i>',
      '&nbsp;','汉字','Rain','<span hidden>','</span>','<p>','</p>','<a href="/y">title</a>',
      '<ul style="display:none">','</ul>','<input disabled>','<table row=0>'];
    let z=1536;
    function pick(n){z=(Math.imul(z,1664525)+1013904223)>>>0;return z%n}
    for(let i=0;i<2500;i++){
      let raw='<table><tr><th>Year<th>Value<tr><td>2022<td>7';
      for(let j=0,count=pick(85);j<count;j++)raw+=tags[pick(tags.length)];
      const result=run(raw+'</table>',{terms:['rain','汉字']});
      assert.ok(result.rows.every(row=>row.length===result.columns.length));
      if(result.kind!=='rows')assert.equal(result.rows.length,0);
    }
  });
  const start=performance.now();
  let failures=0;
  for(const c of checks){
    try{c.run()}catch(e){failures++;console.error(c.name+'\n'+e.message)}
  }
  console.log((checks.length-failures)+'/'+checks.length+' local cases passed, '+Math.round(performance.now()-start)+' ms');
  if(failures)process.exitCode=1;
}
if(process.argv[2]==='--public')publicChecks(process.argv[3],process.argv[4]);
else selfTest();
