const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {languageGuide,languageNotes,analyze}=vm.runInNewContext(
  fs.readFileSync(path.join(__dirname,'../../src/web/src/course-intake.js'),'utf8')+'\n;courseIntake');
const request='请用中文供组内讨论和分工，给出课堂展示用的英文逐页标题、要点和时长。';
test('bind internal work and presentation text independently, regardless of order',()=>{
  const draft='Slide 1 — Cost and Interest (1.5 min)\n- Compare the change in prices（核实年份）\n'+
    'Slide 2 — Market Costs (2 min)\n- Risks: 考虑进入壁垒和交易费用\n'+
    'Slide 3 — Conclusions\n- 核心结论与开放问题\n## 三、分工\n- 成员负责核实数字。';
  for(const q of [request,'英文课堂展示标题和要点，组内讨论和分工用中文。',
    'Team discussion and assignments in Chinese, slide titles and bullets in English.']){
    assert.match(languageGuide(q),/组内讨论和分工用中文.*标题和要点都用英文/);
    const notes=languageNotes(draft,q);
    assert.equal(notes.length,1);
    assert.match(notes[0],/第2、3页的要点.*英文/);
  }
  const q='小组展示的标题和要点用中文，组会和分工用英文。';
  assert.match(languageGuide(q),/组内讨论和分工用英文.*标题和要点都用中文/);
  const notes=languageNotes(draft,q).join('\n');
  assert.match(notes,/第1、2、3页的标题.*中文/);
  assert.match(notes,/第1页的要点.*中文/);
  assert.match(notes,/分工.*英文/);
  assert.equal(languageNotes('第1页：成本变化（2分钟）\n- 比较不同组别的 GDP。\n## Team assignments\n- Review the data.',q).length,0);
});
test('a title-only instruction is not extended to bullets or inferred from reading lists',()=>{
  const q='中文组会，幻灯片标题用英文。';
  assert.doesNotMatch(languageGuide(q),/要点/);
  assert.equal(languageNotes('Slide 1 — Budget\n- 成本与收益',q).length,0);
  for(const task of ['阅读英文资料供组内讨论，中文展示。','中文组会，不用英文展示。','中文组会，英文展示，展示用中文。','中英双语课，组内讨论。']){
    assert.equal(languageGuide(task),'');
    assert.equal(languageNotes('Slide 1 — 预算',task).length,0);
  }
});
test('PDF soft wraps join while numbered questions, subparts and page boundaries survive',()=>{
  const lines=['问题 1 根据每个地区的统计资料，所有地区至少应涵盖两个完整年度的数据。','(1) 分组汇总','(2) 分别比较',
    '问题 2 根据预期成本增幅5%计算下一年的预算。','请综合考虑收入和支出，给出可行方案，将结果填入 output.xlsx。','第三问','比较分析差异。'];
  const paste=lines.join('\n');
  const pdf='〔第 1 页〕\n'+lines.join('\n\n').replace('涵盖','涵\n\n盖').replace('填入','填\n\n入');
  const picked=analyze(pdf).excerpts;
  assert.deepEqual(picked,analyze(paste).excerpts);
  assert.equal(picked.length,6);
  assert.match(picked[0],/涵盖两个完整年度/);
  assert.match(picked[4],/填入 output.xlsx/);
  assert.match(picked[5],/第三问比较分析/);
  const pages='〔第 1 页〕\n根据每个地区的统计资料，所有地区至少应涵盖两个完整年度\n〔第 2 页〕\n必须提交结果';
  assert.equal(analyze(pages).excerpts.length,2);
});
