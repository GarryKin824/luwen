"""Offline parity check across both actual implementations, not prerecorded model replies."""
import json
import subprocess
from test_native_course import (PARAMS, REQUEST, ROOT, SKILL, checked, encode, proposal)
from atlas_data import dataset
from course_review import evidence


def first_field(table, books):
    return next((k for b in table.get('books', []) for k in books[b]['fields']), 'untested')


def main():
    catalog = dataset()
    routing = catalog['routing']
    web = ROOT / 'src/web/src'
    data = dict(sources=catalog['sources'], routing={key: routing[key] for key in ('tables','aliases','samples','books')},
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
    js = """
const fs=require('node:fs'),vm=require('node:vm');
const {DB,materials,request,reviews}=JSON.parse(fs.readFileSync(0,'utf8'));
const code=['course-core.js','course-intake.js','course-review.js'].map(f=>fs.readFileSync(f,'utf8')).join('\\n');
const out=vm.runInNewContext(code+'\\n({materials:materials.map(m=>courseReview.evidence(m,request.params.days)),reviews:reviews.map(review=>courseReview.assess({...request,review}))})',{DB,materials,request,reviews});
process.stdout.write(JSON.stringify(out));
"""
    request = dict(brief=REQUEST['brief'], draft=REQUEST['draft'], params=PARAMS)
    payload = dict(DB=data, materials=materials, request=request, reviews=tests)
    result = subprocess.run(['node', '-e', js], cwd=web, input=encode(payload), encoding='utf8',
                            capture_output=True, check=True, timeout=50)
    actual = json.loads(result.stdout)
    for index, (m, got) in enumerate(zip(materials, actual['materials'], strict=True)):
        expected = evidence(m, PARAMS['days'])
        assert expected == got, (index, m, expected, got)
    for source, got in zip(tests, actual['reviews'], strict=True):
        expected = checked(source)
        assert expected == got, {k: (expected.get(k), got.get(k)) for k in set(expected)|set(got)
                                if expected.get(k) != got.get(k)}
    print(f'Web/native parity: {len(materials)} source/field cases, {len(tests)} reviews.')


if __name__ == '__main__':
    main()
