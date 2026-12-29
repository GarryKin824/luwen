// Offline calculations are a function of the student's input, never of the model's arithmetic.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {read,apply,guide}=vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../src/web/src/given.js'),'utf8')+'\ngivenData');
const sum='4 人小组，5 天后汇报 7 分钟。单位为吨：东 0.1，西 0.2，南 0.12，北 0.09。港口为东加西，其余两站为内陆。求两组合计，谁高多少？';
const count='一组 48 件，36 件送检，其中 17 件合格。二组 12 件，8 件送检，其中 5 件合格。只算已送检的总体合格率和送检率，不要简单平均。';
const share='顺序是分子、分母。绿组分别为 1、3，蓝组为 1、6。求占比及相差的百分点。';
test('partitions cover every observation exactly once, and units agree',()=>{
 const r=read(sum);
 assert.match(r.summary,/港口 0\.3 吨，内陆 0\.21 吨，港口比内陆高 0\.09 吨/);
 assert.equal(r.lines.length,3);
 assert.match(read('甲 4 元，乙 9 元。求合计和差额。').summary,/合计 13 元，乙比甲高 5 元/);
 for(const q of [sum.replace('两站','三站'),sum.replace('其余两站','南加东'),sum.replace('西 0.2','西 0.2 千克'),
   sum.replace('南 0.12','东 0.12'),sum.replace('北 0.09','北 未知'),sum+'不要计算。'])assert.equal(read(q),null);
});
test('pool nested counts, reject missing groups and impossible denominators',()=>{
 const r=read(count);
 assert.match(r.summary,/22 ÷ 44 = 50%.*44 ÷ 60 ≈ 73.33%/);
 assert.equal(r.counts.join(','),'60,44,22');
 const p={given:r,steps:['先查原始数据','逐组检查范围'],unit:'以组为单位。',question:'总体比例是多少？',method:'取合并值。',limitation:'共96件，样本有限。',fallback:'请另一位组员复算。'};
 apply(p);
 assert.doesNotMatch(JSON.stringify(p),/96件|先查/);
 assert.match(p.limitation,/60 件.*44 件.*22 件.*样本有限/);
 assert.equal(p.steps[0],r.summary);
 const before=JSON.stringify(p);apply(p);assert.equal(JSON.stringify(p),before);
 for(const q of [count.replace('5 件','9 件'),count.replace('36 件','49 件'),count.replace('送检的','全部的'),count+'三组 40 件，30 件送检。',count.replace('不要简单平均','取简单平均')])assert.equal(read(q),null);
});
test('use unrounded shares for percentage points, never infer the total from magnitude',()=>{
 const r=read(share);
 assert.match(r.summary,/33.33%.*16.67%.*高 16.67 个百分点/);
 assert.match(read(share.replace('分子、分母','分母、分子').replace('1、3','3、1').replace('1、6','6、1')).summary,/16.67 个百分点/);
 assert.match(read('频数：晴 5，阴 3，雨 2。求各类频率。').summary,/50%.*30%.*20%/);
 for(const q of [share.replace('分子、分母','品类一和品类二'),share.replace('1、6','1、0'),share.replace('1、6','7、6'),share+'学号为12345678。','频数：红0，白0。求各类频率。'])assert.equal(read(q),null);
});
test('current version owns the numbers, updates are whole and unambiguous',()=>{
 const first=read(share),edited=read('绿组改为 2、3。',first);
 assert.match(edited.summary,/66.67%.*高 50 个百分点/);
 assert.match(first.summary,/33.33%/);
 assert.equal(read('只调整分工，改为 6 分钟汇报。',edited).summary,edited.summary);
 assert.equal(read('按新口径调整分母并复算。',edited),null);
 assert.equal(read('蓝组改为 3，重新计算。',edited),null);
 assert.match(read('蓝组的分母改为 8，保留两位小数。',first).summary,/蓝组 12.50%/);
 assert.equal(read('绿组分母改为 0，复算。',first),null);
 assert.match(read('二组合格改为 7 件，复算。',read(count)).summary,/24 ÷ 44/);
 assert.match(read('将东改为 0.05 吨，复算。',read(sum)).summary,/高 0.04 吨/);
 const input={task:'设计',suggestion:{request:{}}};
 guide(input,edited);assert.equal(input.given_values.result,edited.summary);assert.equal(input.suggestion,undefined);
 assert.doesNotMatch(JSON.stringify(edited),/顺序是|求占比|原始任务/);
});
test('unrelated questions and code-shaped or ambiguous data stay in the standard design path',()=>{
 for(const q of ['2 人 4 天，每天 3 个时段，怎么算总数？','单位为吨：甲 10，乙 20，丙 25。两组合计是多少？',
   '甲 10年，乙 15年。求合计。','只给公式。甲 10，乙 15。求合计。','甲 4，乙 (1+2)。求合计。',sum.replace('0.2','0.2e3'),share.replace('1、3','1、3+1')])
   assert.equal(read(q),null);
});

test('repeated named columns bind the stated numerator and denominator, never their relative size',()=>{
 const q='这是模拟数据。东区总订单120件，退货订单6件；西区总订单80件，退货订单12件。退货订单占总订单的比例相差多少个百分点？';
 const result=read(q);
 assert.match(result.summary,/东区 5%.*西区 15%.*10 个百分点/);
 assert.equal(result.simulated,true);
 assert.match(result.lines[0],/退货订单 ÷ 总订单/);
 assert.match(read('甲校新生人数10，毕业人数100；乙校新生人数30，毕业人数150。新生人数占毕业人数的比例相差多少个百分点？').summary,/10%.*20%/);
 for(const sample of [q.replace('总订单80件','总订单80元'),q.replace('退货订单12件','退货金额12件'),q.replace('总订单120件','总订单0件'),q.replace('占总订单','占支付订单'),q.replace('东区','西区')])assert.equal(read(sample),null);
});
