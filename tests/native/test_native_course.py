"""Offline course checks. Set LUWEN_TEST_SKILL to test a packaged Skill instead."""
import asyncio
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SKILL = Path(os.environ.get('LUWEN_TEST_SKILL', ROOT / 'src/skill'))
SCRIPTS = SKILL / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import course
import course_review
import course_columns


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


PARAMS = dict(mode='reading', members=3, days=9, minutes=6)
REQUEST = dict(**PARAMS, brief='题目：图像的流传。须比较两件作品，采用指定版本。另交一页目录。',
               draft='先选 **两件作品**，核对 OpenAlex 及图录，输出 A4 对照表。')
PUBLIC = dict(table=dict(columns=['code', 'year', 'n'], rows=[['01', '2018', '14'], ['1', '2018', '15'],
                                                              ['03', '2019', ''], ['4', '2020', '19']]),
              fields=[dict(name='数量', column='n', unit='件')],
              options=dict(keys=['code', 'year'], numeric=['n'], year='year', start=2018, end=2019, minimum=3))


def proposal():
    return dict(
        title='两件作品的展览史', first='用一则目录比对图版署名。', **{'pass': '可追溯图版来源与年代。'},
        requirements=[
            dict(rule='双作品', quote='须比较 两件作品', proof='先选两件作品', fix=''),
            dict(rule='指定版本', quote='采用指定版本', proof='', fix='列全版次及馆藏号'),
            dict(rule='一页目录', quote='另交一页目录', proof='先选一页目录', fix=''),
            dict(rule='无效短引文', quote='图像', proof='图录', fix=''),
            dict(rule='错位引文', quote='学生可以选题', proof='先选两件作品', fix='建议改用册页'),
            dict(rule='四号纸', quote='比较两件作品', proof='ａ４对照表', fix=''),
        ],
        materials=[dict(name='图版目录', kind='publication', source='馆方图录', lead='核对指定版图录页码',
                        scope='两件原作', fields=[], test='比较两条记录', backup='申请备用复本'),
                   dict(name='索引', kind='campus', source='JSTOR', lead='按题名查找', scope='过刊',
                        fields=[dict(name='数量', column='n', unit='件')], test='下载目录页', backup='改查纸本')],
        tasks=[dict(name=f'定制阶段 {i}', start=i, day=i + 1, people=[(i - 1) % 3 + 1],
                    work=f'核对图录第 {i} 项', output=f'校对记录 {i}.md') for i in range(1, 7)],
        fallback='同版复本也缺图时请老师确认可用的替代版次。', alerts=['页码随版本变化。'])


def checked(data=None):
    return course_review.review(**REQUEST, review_json=encode(proposal() if data is None else data))


class Native(unittest.TestCase):
    def test_closed_header_choices(self):
        cols = ['i', 'n', 'valid_to']
        variables = [dict(name=n,unit='') for n in ['编号','数量','占比']]
        payload = dict(fields=variables, columns=cols)
        def call(data):
            return course_columns.suggest(**payload,reply_json=encode({'pairs':data}))
        r=call([[2,2],[3,-1],[1,1]])
        self.assertFalse(r['confirmed'])
        self.assertEqual([v['column'] for v in r['suggestions']],['i','n',''])
        self.assertEqual([v['status']for v in call([[1,1],[2,1],[3,0]])['suggestions']],['conflict','conflict','unknown'])
        for data in [[[1,4],[2,1],[3,0]],[[1,2],[1,1],[3,0]],[[1,1]],[[1,'n'],[2,1],[3,1]],[[True,2],[2,1],[3,0]]]:
            with self.assertRaises(ValueError):
                call(data)
        for c in [['i','Ｉ'],['https://private.invalid'],['name@school.example'],[''],['1234567891234']]:
            with self.assertRaises(ValueError):
                course_columns.suggest(variables,c)
        with self.assertRaises(ValueError):
            course_columns.suggest([dict(name='变量',value='row')],cols)

    def test_unknown_assignment_conditions(self):
        short = dict(brief='本项目为个人作业，明天提交。',draft='先选一个区域，核对统计口径。')
        unknown = course_review.review(**short)
        self.assertEqual(json.loads(unknown['input'])['availability'],dict(members=None,days=None,minutes=None))
        if (SCRIPTS/'course-evidence.cjs').is_file() and shutil.which('node'):
            # The packaged engine may infer bounds for a local check, without
            # representing them as the student's declared availability above.
            plan = course_review.review(**short, review_json=encode(proposal()))
            self.assertEqual(plan['params']['members'], 1)
            self.assertIsNone(plan['params']['minutes'])
        args = dict(**short,stage='followup')
        text = encode(course_review.review(**args))
        self.assertNotIn('4人',text)
        self.assertNotIn('7天',text)
        self.assertEqual(text,encode(course_review.review(**args,members=None,days=None)))
        explicit = encode(course_review.review(**args,members=2,days=5,minutes=0))
        self.assertIn('2人',explicit)
        self.assertIn('5天',explicit)

    def test_free_before_audit_and_redaction(self):
        expected = json.loads((SKILL / 'assets/course_review.json').read_text('utf8'))
        reply = course_review.review(**REQUEST)
        self.assertEqual(reply['system'], '\n'.join(expected['audit']))
        self.assertEqual(reply['input'], encode(dict(brief=REQUEST['brief'],direction='',availability={k:v for k,v in PARAMS.items() if k!='mode'},draft=REQUEST['draft'])))
        raw = ('姓名：演示同学 电话: 13123456789 test@example.com https://example.org/x '
               'sk-synthetic-test-123456 令牌：abcdef12345')
        reply = course_review.review(brief=raw, draft='  task-section\n \n  附表预览  ')
        self.assertEqual(json.loads(reply['input'])['draft'], 'task-section\n附表预览')
        obj = proposal()
        obj['tasks'][0]['work'] = raw
        obj['materials'][0]['lead'] = raw
        obj['title'] = raw
        for text in (reply['input'], encode(checked(obj))):
            for secret in ('演示同学', '13123456789', 'example.com', 'example.org', 'synthetic-test', 'abcdef12345'):
                self.assertNotIn(secret, text)
        with self.assertRaises(ValueError):
            course_review.review(brief='甲' * 64001, draft='短文')

    def test_separate_assignment_from_default_request(self):
        brief = REQUEST['brief']
        for minutes in (0, 8):
            timing = f'汇报{minutes}分钟。' if minutes else '无需汇报。'
            extra = '已有方向：自定的选题'
            meta = f'作业类型：文献汇报。共3人，可用9天，{timing}'
            suffix = chr(10).join([extra, course_review.SPEC['prepare'], meta])
            obj = proposal()
            for q in ('不代写成品', '自定的选题', timing.rstrip('。')):
                obj['requirements'].append(dict(rule='测试条件',quote=q,proof='先选两件作品',fix=''))
            for original in ('',brief,brief + timing):
                p = dict(REQUEST,brief=original + chr(10) + suffix,minutes=minutes)
                checked = course_review.review(**p,review_json=encode(obj))
                states = [r['status'] for r in checked['requirements']]
                self.assertEqual(states[-3:], ['open','open','linked' if original.endswith(timing) else 'open'])
                self.assertEqual(states[0], 'linked' if original else 'open')

    def test_dates_in_other_materials_do_not_become_deadlines(self):
        obj=proposal()
        obj['tasks']=[dict(name='复查', people=[1,2], startDay=3, endDay=4,
                           work='核对第1天的记录与持续7天的观察方案，引用D7附录。',output='第6天汇报用图')]
        notes=[]
        items=course_review._schedule(obj['tasks'], dict(members=2,days=6),notes)
        self.assertEqual(notes,[])
        self.assertEqual((items[0]['start'],items[0]['day']),(3,4))
        obj['tasks'][0]['endDay']=2
        self.assertIsNone(course_review._schedule(obj['tasks'],dict(members=2,days=6),notes)[0]['day'])
        self.assertTrue(notes)

    def test_direct_followup_does_not_steer(self):
        draft='Plan A\n\n  - first\n  - second'
        args = dict(brief='要比较两段记录', direction='希望先看第一组', draft=draft, members=2, days=4)
        raw=course_review.review(**args,stage='followup')['messages']
        self.assertEqual([v['role']for v in raw],['user','assistant','user'])
        self.assertEqual(raw[1]['content'],draft)
        self.assertEqual(raw[2]['content'],course_review.SPEC['followup'])
        self.assertNotIn('requirements',str(raw))
        org=course_review.review(**args,feedback='建议增加复核\nstudent@example.org')
        item=json.loads(org['input'])
        self.assertEqual(item['brief'],args['brief'])
        self.assertIn('建议增加复核',item['feedback'])
        self.assertNotIn('student@example.org',item['feedback'])
        with self.assertRaises(ValueError):
            course_review.review(**args,stage='followup',feedback='unwanted')
        with self.assertRaises(ValueError):
            course_review.review(**args,stage='wrong')
        self.assertNotIn('student@example.org',str(course_review.review(brief='请做调研',draft='学生 student@example.org',stage='followup')))

    def test_unknown_length_is_not_no_presentation(self):
        for minutes in (None, 0, 9):
            args = dict(REQUEST, minutes=minutes)
            sent = json.loads(course_review.review(**args)['input'])
            self.assertEqual(sent['availability']['minutes'], minutes)
            result = course_review.review(**args, review_json=encode(proposal()))
            self.assertEqual(result['params']['minutes'], minutes)
            self.assertEqual(course_review.handoff(encode(result))['params']['minutes'], minutes)
        self.assertIsNone(json.loads(course_review.review(brief='要说明方法', draft='口头示范')['input'])['availability']['minutes'])

    def test_legacy_prompt_metadata_is_separate(self):
        for prepare in course_review.SPEC['previousPrepare']:
            raw = '\n'.join([REQUEST['brief'], '已有方向：自由选题', prepare, '作业类型：案例分析。共4人，可用7天，无需汇报。'])
            prompt = course_review.review(brief=raw, draft='分组草稿')
            data = json.loads(prompt['input'])
            self.assertEqual(data['brief'], REQUEST['brief'])
            self.assertEqual(data['direction'], '自由选题')
            self.assertNotIn('mode', data['availability'])

    def test_constraints_and_form_survive_handoff_without_private_notes(self):
        brief = '下周四20:00前提交。下周五上午展示。评分标准\n数据质量可核对。 30\n测算可复算。 35'
        draft = ('| 数据质量 30 分 | 测算 35 分 | 未证实 20 分 |\n共8个时段。\n'
                 '情景实验（折扣高/低 × 取餐早/晚），受访者对每个情景给购买意愿打分。')
        material = dict(name='试验问卷', kind='collect', fields=[dict(name='配对ID', column='pair')])
        args = dict(**PARAMS, brief=brief, direction='每人最多2个时段。', draft=draft)
        checklist = dict(materials=[material], first='试读30天样例', **{'pass': '字段齐全'})
        assessed = course_review.review(**args, review_json=encode(checklist), verification_stop='连续≥365天。内部备注')
        self.assertEqual(assessed['constraints'], ['评分　数据质量 30 分、测算 35 分', '提交　下周四20:00', '展示　下周五上午'])
        self.assertIn('还缺 2 个', encode(assessed['warnings']))
        self.assertIn('30天', assessed['first'])
        self.assertIn('连续≥365天', assessed['pass'])
        self.assertNotIn('内部备注', encode(assessed))
        self.assertEqual(assessed['samples'], [])
        fields = assessed['materials'][0]['fields']
        self.assertEqual([f['name'] for f in fields], ['配对ID','折扣条件','取餐条件','购买意愿评分'])
        self.assertEqual([f['column'] for f in fields], ['pair','','',''])
        self.assertTrue(all(f['status'] == 'unspecified' for f in assessed['evidence'][0]['fields'][1:]))
        fields.pop()
        assessed['constraints'].extend(['提交　下周五附私密文本', '私密文本', None])
        imported = course_review.handoff(encode(assessed))
        self.assertEqual([r['rule'] for r in imported['requirements']], assessed['constraints'][:3])
        self.assertTrue(all(r['status']=='open' for r in imported['requirements']))
        self.assertNotIn('私密文本', encode(imported))
        self.assertNotIn('design', imported)
        self.assertNotIn('constraints', imported)
        self.assertIn('补齐每个情景的购买意愿评分', encode(imported['warnings']))
        self.assertEqual(len(imported['materials'][0]['fields']), 3)
        for why in ('不做情景实验。' + draft, '情景实验（折扣高/低 × 取餐早/晚），受访者选择。'):
            result = course_review.review(**dict(args, draft=why), review_json=encode(checklist))
            self.assertFalse(result['design'])
            self.assertEqual(len(result['materials'][0]['fields']), 1)
        ambiguous = course_review.review(**args, review_json=encode(dict(checklist, materials=[material,material])))
        self.assertTrue(all(len(m['fields']) == 1 for m in ambiguous['materials']))

    def test_collection_totals_and_proposed_limits(self):
        draft = '每行是一个站点的一次巡查。计划 72 次巡查。'
        def assess(output, body=draft, brief='三人观察', materials=None):
            task = dict(name='现场巡查', work='覆盖所有站点', output=output, start=1, day=5, people=[1,2,3])
            return course_review.review(**PARAMS, brief=brief, draft=body,
                                        review_json=encode(dict(tasks=[task], materials=materials or [])))
        output = '全组合计36条巡查记录'
        result = assess(output)
        self.assertRegex(result['warnings'][0], '总量冲突.*72.*36')
        self.assertEqual(result['tasks'][0]['output'], output)
        for partial in ('实际回收合计36条巡查记录','第一批合计36条巡查记录','每人计划24条巡查记录',
                        '试记合计36条巡查记录','子样本合计36条巡查记录','共36条访谈记录','合计72条巡查记录','36条巡查记录'):
            self.assertNotIn('总量冲突', encode(assess(partial)['warnings']))
        self.assertNotIn('总量冲突', encode(assess(output, draft+'另一方案计划48次巡查。')['warnings']))
        self.assertNotIn('总量冲突', encode(assess(output, '每行是半天汇总。计划72次巡查。')['warnings']))
        ledger = dict(kind='collect', name='巡查台账', test='合计约36条，另记漏扫。', fields=[])
        self.assertRegex(assess('提交记录', materials=[ledger])['warnings'][0], '总量冲突.*72.*36')
        body = '共8个时段，每人最多2个时段。'
        self.assertRegex(encode(assess('排班',body)['warnings']), '若采用草稿.*还缺 2 个')
        self.assertIn('还缺 5 个', encode(assess('排班',body,'每人最多1个时段。')['warnings']))
        self.assertNotIn('还缺', encode(assess('排班',body,'每人最多3个时段。')['warnings']))

    def test_consistent_survey_and_waiting_rules(self):
        def assess(brief, draft):
            action = dict(name='汇总', work='按组中值折算分钟', output='统计表', people=[1], start=1, day=1)
            body = dict(fallback='样本不足则扩到其他班级。', tasks=[action])
            return course_review.review(**PARAMS, brief=brief, draft=draft, review_json=encode(body))
        draft = '本班一次问卷，按档位顺序编码后计算秩相关。'
        plan = assess('只调查本班学生，匿名问卷。', draft)
        self.assertRegex(plan['fallback'], '本班.*许可')
        self.assertRegex(plan['warnings'][0], '本班.*按档位顺序')
        self.assertEqual(assess('调查本班，允许扩班。', draft)['fallback'], '样本不足则扩到其他班级。')
        line = '排队观察。停收时仍在队列者记滞留，离场时仍在排队者也记滞留。开始服务并观察到服务结束才算完成。'
        self.assertRegex(encode(assess('排队观察', line)['warnings']), '开始服务.*等待时长.*服务时长.*留空')
        self.assertNotIn('跟到离场', encode(assess('停收即终止观察', line)['warnings']))

    def test_trading_day_pairing(self):
        import study
        rows = [dict(name='次日收益', measure='计算t+1日收益；与t日按交易日期匹配，单位%。'),
                dict(name='交易日期', measure='用于t与t+1同日历日匹配。'),
                dict(name='当日价格', measure='收盘价与净值按交易日期匹配。'),
                dict(name='次日收益', measure='已前移一日；与t日按交易日期匹配。')]
        raw = dict(question='当日成交量与下一交易日收益有何关系？', unit='每行一个交易日', method='按日比较',
                   variables=rows, steps=['先核对'], limitation='口径待核', fallback='另取样本')
        result = study.clean_plan(raw)
        for row in result['variables'][:2]:
            self.assertRegex(row['measure'], '交易所日历.*下一交易日')
        for i in (2, 3):
            self.assertEqual(result['variables'][i]['measure'], rows[i]['measure'])
        self.assertEqual(study.clean_plan(result), result)

    def test_public_numbers_and_false_evidence(self):
        text = course_review.scrub('组长：核对截止日期20240229，100000000元，编号 87654321人，13123456789人。组长：测试同学。')
        for expected in ['组长：核对', '20240229', '100000000元']:
            self.assertIn(expected, text)
        for hidden in ['87654321', '13123456789', '测试同学']:
            self.assertNotIn(hidden, text)
        self.assertEqual(course_review.scrub('12345678'), '[号码]')
        rules = [dict(rule='实际工作', quote='须比较两件作品', proof='先选两件作品……没有执行的步骤'),
                 dict(rule='成员', quote='3人', proof='先选两件作品')]
        candidate = dict(requirements=rules, constraints=['伪造约束'], design=['伪造实验'], verification_stop='至少999天')
        plan = course_review.review(**dict(REQUEST, brief=REQUEST['brief']+'抽样13人。'),review_json=encode(candidate))
        self.assertEqual([r['status'] for r in plan['requirements']], ['open','open'])
        self.assertFalse(plan['constraints'] or plan['design'] or plan['pass'])
        self.assertFalse(plan['anchors'][0]['proof'])
        self.assertFalse(plan['anchors'][1]['quote'])

    def test_quote_validation_and_partial_recovery(self):
        v = proposal()
        v['materials'].extend([None, {}, dict(name='新材料', kind=[], fields=[23, dict(column='x')])])
        v['first'] = '保留' * 2500
        body = '核对如下\n' + chr(96) * 3 + 'json\n' + encode(v) + '\n' + chr(96) * 3 + '\n完毕'
        result = course_review.review(**REQUEST, review_json=body)
        self.assertEqual(result['first'], v['first'])
        self.assertEqual([r['status'] for r in result['requirements']], ['linked', 'amend', 'open', 'open', 'open', 'linked'])
        self.assertEqual(result['anchors'][2]['proof'], '')
        self.assertEqual(result['materials'][2]['fields'][0]['name'], 'x')
        self.assertEqual(result['tasks'], v['tasks'])
        self.assertTrue(result['warnings'])
        self.assertRaises(ValueError, course_review.review, **REQUEST, review_json='{"bad":')
        self.assertRaises(ValueError, course_review.review, **REQUEST, review_json='{"evidence":[{}]}')

    def test_evidence_is_scoped_and_exact(self):
        def read(source, column, kind='data', name='表', lead=''):
            data = dict(materials=[dict(name=name, source=source, kind=kind, lead=lead, fields=[dict(name='目标列', column=column)])])
            return checked(data)['evidence'][0]

        data = read('世界银行', 'SP.POP.TOTL')
        self.assertEqual(data['fields'][0]['status'], 'dictionary')
        self.assertNotIn('sample', data['fields'][0]['matches'][0])
        old = read('ＷＤＩ', 'date')['fields'][0]['matches'][0]['sample']
        self.assertTrue(old['rows'] >= old['filled'] > 0)
        self.assertEqual(read('WDI', 'obs_status')['fields'][0]['matches'][0]['sample']['filled'], 0)
        self.assertEqual(read('PISA 2018', 'CNT')['fields'][0]['matches'][0]['source'], 'edu-pisa18')
        self.assertEqual(read('OpenAlex 和 OBIS', 'id')['fields'][0]['status'], 'ambiguous')
        for source, column in [('WDI', 'Date'), ('Crossref', 'SP.POP.TOTL'), ('XWDI42', 'date'),
                               ('日本气象厅震源目录', 'date'), ('未命名', 'year')]:
            self.assertEqual(read(source, column)['fields'][0]['status'], 'unverified')
        self.assertEqual(read('Crossref', '')['fields'][0]['status'], 'unspecified')
        self.assertEqual(read('MoMA', 'ArtistBio')['fields'][0]['status'], 'dictionary')
        self.assertFalse(read('JSTOR', 'name', kind='collect')['campus'])
        self.assertFalse(read('WDI', 'date', kind='make')['registry'])
        self.assertFalse(read('金融实证', 'id')['campus'])
        self.assertTrue(read('', 'id', kind='publication', lead='访问 JSTOR')['campus'])
        self.assertFalse(read('', 'id', kind='course', lead='访问 JSTOR')['campus'])
        self.assertFalse(read('Open-Meteo', 'time', name='Daily wind speed')['campus'])
        self.assertFalse(read('Report', 'id', name='Who counts the votes?')['registry'])
        self.assertFalse(read('Reading', '', name='Which choice was made?')['campus'])
        self.assertEqual(read('', 'Date', name='WHO figures')['registry'][0]['source'], 'who-gho')
        self.assertTrue(read('', '', name='使用 iFinD 终端')['campus'])
        self.assertEqual(read('wdi', 'date')['fields'][0]['status'], 'dictionary')
        self.assertEqual(read('', 'date', name='来自 ＷＤＩ 的某表')['fields'][0]['status'], 'dictionary')

    def test_schedule_invariants(self):
        rng = random.Random(20261226)
        for members in range(1, 11):
            for days in (1, 7, 180):
                params = dict(PARAMS, days=days, members=members)
                raw = [dict(day=rng.choice([None, -2, 5, 80, '3', 1234]), start=rng.randint(-1, 400),
                            people=[rng.randint(-2, 12) for _ in range(i)], work=str(i)) for i in range(8)]
                notes = []
                tasks = course_review._schedule(raw + [None, {'name': '无内容'}], params, notes)
                self.assertTrue(notes)
                self.assertEqual(len(tasks), len(raw))
                for i,t in enumerate(tasks):
                    original = raw[int(t['work'])]
                    first, end = original['start'],original['day']
                    self.assertEqual(t['start'],first if 1<=first<=days else None)
                    self.assertEqual(t['day'],end if type(end)is int and 1<=end<=days and (not t['start'] or end>=first) else None)
                    self.assertEqual(t['people'],sorted({n for n in original['people'] if 1<=n<=members}))
                    self.assertFalse(t['output'])
        base=dict(name='交接',people=[1,2,3],work='复核第3题和第7页',output='说明')
        notes=[]
        tasks=course_review._schedule([dict(base,startDay=4,endDay=1),dict(base,startDay=6,endDay=7)],PARAMS,notes)
        self.assertEqual([(t['start'],t['day'])for t in tasks],[(4,None),(6,7)])
        self.assertEqual(len(notes),1)
        self.assertIn('冲突',notes[0])
        source=proposal()
        source['tasks']=[dict(base,start=5,day=1),dict(base,startDay=7,endDay=8)]
        receipt=course_review.handoff(encode(checked(source)))
        self.assertEqual([(t['start'],t['day'])for t in receipt['tasks']],[(5,None),(7,8)])
        prepared=course_review.review('','研究方案',direction='自选文本')
        public=json.loads(prepared['input'])
        self.assertEqual(public['brief'],'')
        self.assertEqual(public['direction'],'自选文本')
        self.assertNotIn('mode',public['availability'])
        obj = checked(dict(tasks=[dict(start=1, day=1, people=[1, 2, 3], name='操作', work='须持续3天', output='第4天记录')]))
        self.assertTrue(any('日期' in n for n in obj['warnings']))
        self.assertTrue(any('超出' in n for n in obj['warnings']))
        self.assertFalse(checked(dict(requirements=[dict(rule='写两段话')]))['tasks'])

    def test_forged_handoff(self):
        data = checked()
        data['alerts'] += [f'补充意见 {i}' for i in range(45)]
        data.update(brief='private-payload', draft='private-payload', warnings=['private-payload'],
                    evidence=[dict(url='private-payload')], anchors=[dict(quote='private-payload')],
                    samples=[dict(rows=5, columns=2, material=2, origin='confirmed',
                                  fields=[dict(name='数量', column='n', actual='n', status='exact', valid=4,
                                               raw_rows=['private-payload'])], complete=3, path='private-payload')])
        handoff = course_review.handoff(encode(data))
        self.assertNotIn('private-payload', encode(handoff))
        self.assertEqual(handoff['samples'][0]['origin'], 'reported')
        self.assertEqual(handoff['samples'][0]['fields'][0]['valid'], 4)
        self.assertEqual(handoff['alerts'][-1], '补充意见 44')
        self.assertEqual(handoff['requirements'][0]['status'], 'open')
        self.assertEqual(handoff['requirements'][1]['status'], 'amend')
        self.assertEqual(handoff['evidence'][1]['fields'][0]['status'], 'unverified')
        for key in ('params', 'tasks', 'materials', 'first', 'pass', 'fallback', 'title', 'alerts'):
            self.assertEqual(handoff[key], data[key])
        for invalid in ({}, dict(data, version='wrong'), dict(data, params={}), dict(data, title='汉' * 175000)):
            self.assertRaises(ValueError, course_review.handoff, encode(invalid))


class Cli(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(dir=HERE)
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)

    def config(self, data, name='input.json'):
        path = self.path / name
        path.write_text(encode(data), encoding='utf8')
        return str(path)

    def invoke(self, *arguments, error=False):
        proc = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(SCRIPTS / 'course.py'), *arguments],
                              cwd=self.path, capture_output=True, timeout=15, encoding='utf8')
        if error:
            self.assertNotEqual(proc.returncode, 0)
            self.assertNotIn('Traceback', proc.stderr)
            return proc.stderr
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return json.loads(proc.stdout)

    def test_review_and_handoff(self):
        prompt = self.invoke('--review', self.config(REQUEST))
        self.assertEqual(prompt, course_review.review(**REQUEST))
        result = self.invoke('--review', self.config(dict(**REQUEST, review_json=encode(proposal()))))
        self.assertEqual(result, checked())
        threshold = self.invoke('--review', self.config(dict(**REQUEST, review_json=encode(proposal()),
                                                            verification_stop='至少365天。内部备注')))
        self.assertIn('至少365天', threshold['pass'])
        self.assertNotIn('内部备注', encode(threshold))
        path = self.config(result, 'plan.json')
        self.assertEqual(self.invoke('--plan', path), course_review.handoff(encode(result)))
        self.invoke('--plan', path, '--members', '1', error=True)
        legacy = course.plan(mode='case', members=3, days=7)
        legacy['tasks'][0]['work'] = '按学生的实际分工核对'
        old = self.invoke('--plan', self.config(legacy))
        self.assertEqual(old['user_tasks_for_review'], legacy['tasks'])
        self.assertEqual(self.invoke('--topic', 'school')['evidence']['complete'], 33)

    def test_file_only_inspection(self):
        path = self.config(checked(), 'plan.json')
        data = 'code,year,n\n' + '\n'.join(','.join(row) for row in PUBLIC['table']['rows'])
        (self.path / '表.csv').write_text(data + '\nprivate-row,2018,0', encoding='utf-8-sig')
        args = dict(file='表.csv', options=PUBLIC['options'])
        report = self.invoke('--plan', path, '--inspect', self.config(dict(**args, material=2)))
        self.assertEqual(report['material'], 2)
        self.assertEqual(report['complete'], 3)
        self.assertNotIn('private-row', encode(report))
        calls = [dict(file='表.csv', fields=PUBLIC['fields']), dict(file='表.tsv'), dict(file='表.json')]
        (self.path / '表.tsv').write_text(data.replace(',', '\t'), encoding='utf8')
        self.config([dict(zip(PUBLIC['table']['columns'], row)) for row in PUBLIC['table']['rows']], '表.json')
        for config in calls:
            result = self.invoke('--inspect', self.config(dict(config, options=PUBLIC['options'], fields=PUBLIC['fields'])))
            self.assertEqual(result['fields'][0]['status'], 'exact')
            self.assertEqual(result['completeGaps'], [2019])
        for name in ('../表.csv', 'hidden\\表.csv', '//domain/file.csv', 'file:///fake.csv', 'bad.zip'):
            self.invoke('--inspect', self.config(dict(file=name)), error=True)
        self.invoke('--plan', path, '--inspect', self.config(dict(**args, material=99)), error=True)
        self.invoke('--inspect', self.config(dict(**args, material=2)), error=True)

    def test_local_xlsx(self):
        with zipfile.ZipFile(self.path / '表.xlsx', 'w') as z:
            ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
            rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
            z.writestr('xl/workbook.xml', f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets>'
                                          '<sheet name="统计" sheetId="1" r:id="rId1"/></sheets></workbook>')
            z.writestr('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       f'<Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
            z.writestr('xl/worksheets/sheet1.xml', f'<worksheet xmlns="{ns}"><sheetData>'
                       '<row r="1"><c r="A1" t="inlineStr"><is><t>n</t></is></c></row>'
                       '<row r="2"><c r="A2"><v>1234567</v></c></row></sheetData></worksheet>')
        config = dict(file='表.xlsx', sheet='统计', fields=PUBLIC['fields'], options=dict(keys=['n']))
        report = self.invoke('--inspect', self.config(config))
        self.assertEqual(report['complete'], 1)
        self.assertNotIn('1234567', encode(report))


class Protocol(unittest.TestCase):
    def test_official_client(self):
        try:
            import mcp
        except ImportError:
            self.skipTest('Optional official MCP SDK unavailable')
        asyncio.run(self.run_sdk())

    async def run_sdk(self):
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client
        server = StdioServerParameters(command=sys.executable, args=['-X', 'utf8', '-B', str(SCRIPTS / 'mcp_server.py')])
        async with stdio_client(server) as (reader, writer):
            async with ClientSession(reader, writer) as session:
                await session.initialize()
                tools = {t.name: t for t in (await session.list_tools()).tools}
                for name in ('luwen_course_review', 'luwen_course_handoff', 'luwen_course_inspect'):
                    self.assertTrue(tools[name].annotations.readOnlyHint)
                    self.assertFalse(tools[name].annotations.openWorldHint)

                async def call(name, args, error=False):
                    reply = await session.call_tool('luwen_course' + name, args)
                    self.assertEqual(reply.isError, error, reply.content)
                    if error:
                        return
                    self.assertEqual(reply.structuredContent, json.loads(reply.content[0].text))
                    return reply.structuredContent

                self.assertEqual(await call('_review', REQUEST), course_review.review(**REQUEST))
                reviewed = await call('_review', dict(**REQUEST, review_json=encode(proposal())))
                self.assertEqual(reviewed, checked())
                threshold = await call('_review', dict(**REQUEST, review_json=encode(proposal()),
                                                       verification_stop='至少365天。内部备注'))
                self.assertIn('至少365天', threshold['pass'])
                self.assertNotIn('内部备注', encode(threshold))
                imported = await call('_handoff', dict(plan_json=encode(reviewed)))
                self.assertEqual(imported, course_review.handoff(encode(reviewed)))
                revised = dict(imported, materials=[*imported['materials'],
                               dict(name='文献元数据', kind='data', source='Crossref',
                                    fields=[dict(name='标识码', column='doi')])])
                first = await call('_handoff', dict(plan_json=encode(revised)))
                self.assertEqual(first['evidence'][-1]['fields'][0]['status'], 'unverified')
                revised['materials'][-1]['fields'][0]['column'] = 'DOI'
                second = await call('_handoff', dict(plan_json=encode(revised)))
                self.assertEqual(second['evidence'][-1]['fields'][0]['status'], 'dictionary')
                self.assertEqual(second['tasks'], reviewed['tasks'])
                criteria = dict(fields=[dict(name='记录编号')], columns=['row_id','category'])
                self.assertEqual(await call('_columns', criteria), course_columns.suggest(**criteria))
                mapped = await call('_columns', dict(**criteria,reply_json='{"pairs":[[1,1]]}'))
                self.assertFalse(mapped['confirmed'])
                self.assertEqual(mapped['suggestions'][0]['column'],'row_id')
                await call('_columns', dict(**criteria,reply_json='{"pairs":[[1,8]]}'),error=True)
                await call('_columns', dict(**criteria,rows=[['1','X']]),error=True)
                inspected = await call('_inspect', PUBLIC)
                self.assertEqual(inspected['complete'], 2)
                self.assertEqual(inspected['missingYears'], [])
                self.assertEqual(inspected['completeGaps'], [2019])
                for args in (dict(PUBLIC, file='file.xlsx'),
                             dict(PUBLIC, table=dict(file='a.csv')),
                             dict(PUBLIC, options={'url': 'https://example.org'}),
                             dict(PUBLIC, table=dict(columns=['x'], rows=[['v']] * 201)),
                             dict(PUBLIC, table=dict(columns=['n'], rows=[[4]]))):
                    await call('_inspect', args, error=True)
                await call('_review', dict(REQUEST, days=181), error=True)
                await call('_review', dict(REQUEST, review_json='broken'), error=True)
                await call('_handoff', {'plan_json': '../input.json'}, error=True)
                old = await call('', {'mode': 'field', 'members': 1, 'days': 3})
                self.assertEqual(old['version'], 'luwen.course.v1')
                rows = await call('_check', dict(tables=[dict(PUBLIC['table'], keys=['code'], fields=['n'])]))
                self.assertEqual(rows['complete'], 3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
