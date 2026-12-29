"""Offline parity check across both actual implementations, not prerecorded model replies."""
import json
import subprocess
from test_native_course import (PARAMS, REQUEST, ROOT, SKILL, checked, encode, proposal)
from atlas_data import dataset
from course_review import evidence, review, scrub


def first_field(table, books):
    return next((k for b in table.get('books', []) for k in books[b]['fields']), 'untested')


def main():
    catalog = dataset()
    routing = catalog['routing']
    web = ROOT / 'src/web/src'
    data = dict(sources=catalog['sources'], routing={key: routing[key] for key in ('tables','aliases','samples','books','homonyms')},
                course=json.loads((SKILL/'assets/course.json').read_text('utf8')),
                verifySpec=json.loads((SKILL/'assets/course_verify.json').read_text('utf8')),
                courseReview=json.loads((SKILL/'assets/course_review.json').read_text('utf8')))
    materials = []

    def material(source, column='', kind='data', name='对照项'):
        materials.append(dict(name=name, source=source, kind=kind, lead='',
                              fields=[dict(name='目标', column=column, unit='')]))

    for t in routing['tables']:
        column = first_field(t, routing['books'])
        material(t['source'], column)
        for name in sorted({t['title'], *t.get('aliases', []), *routing['aliases'].get(t['source'], [])}):
            material(name, column)
    for src in data['sources']:
        if src['kind'] == '馆藏':
            material(src['name'], kind='campus')
    for name, code in [('WDI','date'),('OpenAlex + OBIS','id'),('WDI','Date'),('无来源','secret')]:
        material(name, code)
    for name, label, scope in [('ACS','期刊 / American Chemical Society',''),('ACS','人口统计','2018至2022'),
                               ('ACS','数据',''),('data.census.gov','ACS 5-year','2011–2015 或 2015–2019'),
                               ('CEIC','CEIC中国',''),('CEIC','CEIC全球经济数据库',''),('JCR','期刊分区','')]:
        material(name, name=label)
        materials[-1]['scope']=scope
    for source, name in [('Open-Meteo', 'Daily wind speed'), ('Report', 'Who counts the votes?'),
                         ('Reading', 'Which choice was made?'), ('', 'WHO figures'),
                         ('', '使用 iFinD 终端'), ('', '来自 ＷＤＩ 的某表')]:
        material(source, 'date', name=name)
    extra = dict(proposal(), requirements=[dict(rule='甲', quote='不足', proof='不足')],
                 tasks=[dict(work='第 5 天汇报', start=10, day=1, people=[2, 4, 4]), None,
                        dict(output='任务记录', start='1', day=20, people=[]), dict(name='无内容')],
                 alerts=['补充说明'] * 45)
    private = dict(proposal(), title='联系人: 测试 令牌: fake-text 网址 https://example.org 中文',
                   first='task-record 参考图版')
    tests = [proposal(), extra, private]
    params = dict(PARAMS, mode='auto', days=7, minutes=0)
    checklist = dict(first='试读30天样例', fallback='换频率', **{'pass': '字段可用'},
                     materials=[dict(name='问卷', kind='collect', fields=[])],
                     alerts=['是否需要口头汇报需确认。', '有[个人信息]占位。', 'members 未填，核对采样分组。'])
    tasks = [dict(name=role, start=1, day=1, people=[1], work='取30天样例', output='样本表')
             for role in ('A选题', 'B核验', 'C文献')]
    roster = dict(checklist, tasks=tasks)
    roles = 'B 主责，A 协助；C 主责出图。'
    handover = dict(checklist, tasks=[
        dict(name='清洗', start=1, day=1, people=[2], work='按 first 与 pass 在两个街区试样', output='清洗表，A 抽查 20 行'),
        dict(name='首图', start=2, day=2, people=[3], work='A 组、B 超、实验组 A、样本 A；B 写说明', output='图注，A 与 C 交叉检查')
    ])
    stop = '连续≥365天，否则换频率。内部备注'
    cases = [
        dict(brief='交接', draft=roles, review=handover),
        dict(brief='交接', direction='组员1对应C', draft=roles, review=handover),
        dict(brief='交接', draft=roles, review=dict(handover, materials=[
            dict(name='原表', kind='data', fields=[dict(column='first'), dict(column='pass')])])),
        dict(brief='提交调研设计', draft='队长A、队员B、队员C', review=roster, trace=dict(current=dict(plan=dict(stop=stop)))),
        dict(brief='提交调研设计', draft='方案A、方案B、方案C', review=roster),
        dict(brief='提交调研设计', draft='情景实验（折扣高/低 × 取餐早/晚），受访者对每个情景给购买意愿打分。', review=checklist),
        dict(brief='下周四20:00前提交。下周五上午展示。\n评分标准\n数据质量可核对。 30\n测算可复算。 35',
             draft='| 数据质量 30 分 | 测算 35 分 | 未证实 20 分 |\n共8个时段。', direction='每人最多2个时段。', review=checklist),
        dict(brief='展示6分钟，另有2分钟答疑。', params=dict(params, minutes=6), review=checklist,
             draft='6分钟展示安排\n- 开场1分钟\n- 讲述5分钟\n- 机动0.5分钟\n- 2分钟答疑\n\n- 复盘15分钟'),
        dict(brief='发布日2026年12月29日。展示6分钟，另有2分钟答疑。', params=dict(params, minutes=6),
             draft='发布日后第1天；第5天（下周一）\n\n6分钟展示安排\n- 开场1分钟\n- 讲述5分钟\n- 机动30秒\n- 答疑2分钟',
             review=dict(checklist, tasks=[dict(name='步骤', start=1, day=2, people=[1, 2, 3], work=w, output='表、图、提纲')
                 for w in ('每人试查一页', 'B摘录第二页，A摘录第一页，C摘录第三页，填入同一张表', 'A核B、B核C、C核A，签名',
                           '一人计算，一人制图，一人起草提纲', '整理材料', '全组试讲')])),
        dict(brief='记录观察结果。', review=checklist,
             draft='停收时仍在，离场时仍在。剔除整个时段记录。剔除时段A/B。\n退出率=A/(A+B+C)'),
        dict(brief='须比较两件作品', draft='先选两件作品，查文献，核对图录年代',
             review=dict(checklist, requirements=[dict(rule='版本', quote='须比较两件作品', proof='先选两件作品……核对图录年代')])),
        dict(brief='核对教师支持题号。', draft='核对问卷与同轮码本。',
             review=dict(checklist, materials=[dict(name='PISA 2012 学生问卷', kind='data',
                         fields=[dict(name='数学教师支持', column='ST77Q01'), dict(name='数学兴趣', column='ST29Q02')])])),
    ]
    scrub_cases = ['截止日期 20241123，12345678 人次，金额 500000000 元', '学号12345678人，编号 20241123，13123456789人',
                   '组长：负责抽样。组长：测试同学。联系电话：12345678。', '账户 1234567890123元；用电量100000000 kWh。']
    js = """
const fs=require('node:fs'),vm=require('node:vm');
const {DB,materials,request,reviews,scrubCases}=JSON.parse(fs.readFileSync(0,'utf8'));
const code=['course-core.js','course-intake.js','course-review.js'].map(f=>fs.readFileSync(f,'utf8')).join('\\n');
const out=vm.runInNewContext(code+'\\n({materials:materials.map(m=>courseReview.evidence(m,request.params.days)),reviews:reviews.map(r=>courseReview.assess(r)),scrubbed:scrubCases.map(courseIntake.scrub)})',{DB,materials,request,reviews,scrubCases});
process.stdout.write(JSON.stringify(out));
"""
    request = dict(brief=REQUEST['brief'], draft=REQUEST['draft'], params=PARAMS)
    reviews = [dict(request, review=v) for v in tests] + [dict({'params': params}, **c) for c in cases]
    payload = dict(DB=data, materials=materials, request=request, reviews=reviews, scrubCases=scrub_cases)
    result = subprocess.run(['node', '-e', js], cwd=web, input=encode(payload), encoding='utf8',
                            capture_output=True, check=True, timeout=50)
    actual = json.loads(result.stdout)
    for index, (m, got) in enumerate(zip(materials, actual['materials'], strict=True)):
        expected = evidence(m, PARAMS['days'])
        assert expected == got, (index, m, expected, got)
    for i, (case, got) in enumerate(zip(reviews, actual['reviews'], strict=True)):
        if i < len(tests):
            expected = checked(tests[i])
        else:
            expected = review(case['brief'], case['draft'], **case['params'], direction=case.get('direction', ''),
                              verification_stop=case.get('trace', {}).get('current', {}).get('plan', {}).get('stop', ''),
                              review_json=encode(case['review']))
        assert expected == got, (i, {k: (expected.get(k), got.get(k)) for k in set(expected)|set(got)
                                    if expected.get(k) != got.get(k)})
    assert [scrub(line) for line in scrub_cases] == actual['scrubbed']
    print(f'Web/native parity: {len(materials)} source/field cases, {len(reviews)} reviews, {len(scrub_cases)} redactions.')


if __name__ == '__main__':
    main()
