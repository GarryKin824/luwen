"""Run native assertions and replay identical *synthetic files* in an offline browser.

Usage from .: py -3.12 -B -X utf8 checks/sheets/run.py
Only Python's standard library is needed to generate the corpus. If available,
openpyxl and XlsxWriter add independent workbooks produced by real writers.
"""
from __future__ import annotations
import csv
import datetime
import io
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parents[1] / 'src/.agents/skills/research-database-catalog/scripts'))
import course_sheet as api  # noqa: E402


def example(rows, *, empty_first=False, stored=False, relpath='worksheets/sheet1.xml',
            external=False, doctype=False, other=False, epoch=False, extra=''):
    """Minimal parts used by the readers, without external libraries."""
    buf = io.BytesIO()
    relns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    ss = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    other_sheet = '<sheet name="另一张" sheetId="2" r:id="rId2"/>' if other else ''
    mode = 'External' if external else 'Internal'
    prefix = '<!DOCTYPE worksheet [<!ENTITY leak SYSTEM "https://never.invalid/read">]>' if doctype else ''
    maybe_empty = '' if empty_first else rows
    with ZipFile(buf, mode='w', compression=ZIP_STORED if stored else ZIP_DEFLATED) as z:
        z.writestr('xl/workbook.xml', f'''<workbook xmlns="{ss}" xmlns:r="{relns}">
            <workbookPr date1904="{int(epoch)}"/><sheets>
            <sheet name="表一" sheetId="1" r:id="rId1"/>{other_sheet}
            <sheet name="隐藏" state="hidden" sheetId="3" r:id="rId3"/>
            </sheets></workbook>''')
        z.writestr('xl/_rels/workbook.xml.rels', f'''<Relationships xmlns="urn:rel">
            <Relationship Id="rId1" Type="{relns}/worksheet" TargetMode="{mode}" Target="{relpath}"/>
            <Relationship Id="rId2" Type="{relns}/worksheet" Target="/xl/worksheets/sheet2.xml"/>
            <Relationship Id="rId3" Type="{relns}/worksheet" Target="/xl/worksheets/sheet3.xml"/>
            <Relationship Id="rId4" Type="{relns}/externalLink" Target="https://never.invalid/"/>
            </Relationships>''')
        z.writestr('xl/sharedStrings.xml', f'''<sst xmlns="{ss}">
             <si><t>code</t></si><si><r><t>读</t></r><r><t>数</t></r><rPh><t>ignored</t></rPh></si>
             <si><t>00041</t></si><si><t>2021</t></si></sst>''')
        z.writestr('xl/styles.xml', f'''<styleSheet xmlns="{ss}">
              <numFmts><numFmt numFmtId="164" formatCode="00000"/>
              <numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
              <cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>''')
        z.writestr('xl/worksheets/sheet1.xml', f'{prefix}<worksheet xmlns="{ss}"><sheetData>'
                   f'{maybe_empty}</sheetData>{extra}</worksheet>')
        z.writestr('xl/worksheets/sheet2.xml', f'''<worksheet xmlns="{ss}">
              <sheetData><row r="3"><c r="A3" t="inlineStr"><is><t>其他</t></is></c></row>
              <row r="5"><c r="A5" t="b"><v>1</v></c></row></sheetData></worksheet>''')
    return buf.getvalue()


HEAD = '''<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>
<c r="C1" t="inlineStr"><is><r><t>年</t></r><r><t>份</t></r></is></c>
<c r="D1" t="str"><v>日期</v></c><c r="E1" s="1"/></row>'''
XROWS = HEAD + '''
<row r="2"><c r="A2" s="1"><v>7</v></c><c r="B2"><v>3.5</v></c>
<c r="C2"><v>2020</v></c><c r="D2" s="2"><v>43831</v></c></row>
<row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3" t="s"><v>3</v></c>
<c r="D3" s="2"><v>60</v></c></row>
<row r="4"><c r="A4" t="inlineStr"><is><t>00152</t></is></c>
<c r="B4"><f>WEBSERVICE("https://never.invalid/")</f><v>9000</v></c>
<c r="C4"><v>2022</v></c><c r="D4" t="e"><v>#VALUE!</v></c></row>
<row r="5"><c r="A5" t="str"><v>00004</v></c><c r="B5"><v>0</v></c>
<c r="C5"><v>2022</v></c><c r="D5" s="2"><v>43831.5</v></c></row>'''


def cases(folder):
    jobs = []
    def case(label, data=None, *, ext='csv', sheet='', fields=None, options=None, table=None,
             error=None, msg=None, preview=False):
        name = None
        if data is not None:
            name = f'SYNTHETIC_SENSITIVE_NAME_{len(jobs)}.{ext}'
            (folder / name).write_bytes(data.encode('utf8') if isinstance(data,str) else data)
        stage = 'load'
        report = None
        try:
            if table is None:
                loaded = api.load(folder / name, sheet)
            else:
                loaded = table
            stage = 'preview' if preview else 'inspect'
            before = json.dumps([loaded,fields,options], ensure_ascii=False)
            if preview:
                report = api.preview(loaded['columns'],fields)
            elif fields is not None:
                report = api.inspect(loaded, fields, options)
            assert before == json.dumps([loaded,fields,options], ensure_ascii=False)
            result = dict(table=loaded, report=report)
        except ValueError as exc:
            assert error == stage, f'{label}: {exc}'
            assert msg is None or msg == str(exc), f'{label}: {exc}'
            result = dict(stage=stage, error=str(exc))
        else:
            assert error is None, f'{label} accepted invalid input'
        public = json.dumps(result.get('report',result.get('error','')), ensure_ascii=False)
        for secret in ('SYNTHETIC_SENSITIVE_NAME','DO_NOT_RETURN','never.invalid','RAW_CONTENT'):
            assert secret not in public, f'raw marker exposed: {label}'
        jobs.append(dict(id=label,filename=name,sheet=sheet,fields=fields,options=options,
                         table=table,expected=result,preview=preview))
        return result.get('table'), report

    raw = ('\ufeff编号,year,Reading,说明\r\n'
           '0001,2019,1.0,DO_NOT_RETURN\r\n'
           '0001,2020,2,"有,逗号和""引号""\r\n多行"\r\n'
           '0002,2020,NA,RAW_CONTENT\r\n'
           '0003,2021,3,yes\r\n'
           '0003,2021,,bad\r\n'
           '  ,2021,0,blank\r\n'
           '0004,2023,3e+2,OK\r\n'
           '0005,2023,xx,OK\r\n'
           '0006,2023-01,100,bad\r\n')
    fields = [dict(name='指标',column='Reading',unit='µg/m³'),dict(name='说明',column='说明')]
    opts = dict(year='year',start=2020,end=2023,keys=['编号','year'],minimum=3,numeric=['Reading'])
    table, report = case('coverage and duplicates',raw,fields=fields,options=opts)
    assert table['rows'][1]==['0001','2020','2','有,逗号和"引号"\r\n多行']
    assert (report['rows'],report['scopedRows'],report['outside'],report['invalidYears'])==(9,7,1,1)
    assert report['period']==dict(start=2020,end=2023,count=3,gaps=[2022])
    assert report['completeGaps']==[2021,2022]
    assert (report['completeRows'],report['complete'],report['badKeys'],report['duplicateKeys'])==(4,2,1,1)
    assert (report['unique'],report['invalidNumeric'])==(4,1)
    assert report['fields'][0]['valid']==5 and report['fields'][0]['numeric']==4
    assert '最低记录数' in report['issues'][-1] and report['warnings']
    _, report = case('manual and suggestions',raw,fields=[dict(name='说明',column=''),
        dict(name='空'),dict(name='缺列',column='NONEXISTENT'),dict(name='指标',column='reading'),
        dict(name='编号',column='id')],options={'mapping':['说明']})
    assert [v['status'] for v in report['fields']]==['mapped','unspecified','missing','suggest','suggest']
    assert report['fields'][3]['suggestions']==['Reading'] and not report['fields'][3]['actual']
    assert report['fields'][3]['valid']==0 and report['fields'][3]['missing']==0
    assert all(report[k] is None for k in ('unique','complete','duplicateKeys','badKeys','completeRows'))
    _, report = case('no uniqueness claim',raw,fields=fields,options={'minimum':1})
    assert report['complete'] is None and report['completeRows']>0
    _, report = case('no fields',raw,fields=[],options={'keys':['编号']})
    assert report['complete'] is None and report['completeRows'] is None
    _, report = case('manual overrides exact',raw,fields=fields[:1],options={'mapping':['说明']})
    assert report['fields'][0]['status']=='mapped' and report['fields'][0]['actual']=='说明'
    _, report = case('no observed span',raw,fields=fields,options={**opts,'start':2098,'end':2099})
    assert report['period'] is None and report['missingYears']==[2098,2099] and report['complete']==0
    _, report = case('keys are tuples','a,b,x\na|b,c,4\na,b|c,5\n01,k,1\n1,k,1\n',
        fields=[dict(name='x',column='x')],options={'keys':['a','b']})
    assert report['complete']==4
    _, report = case('missing codes and numbers','key,x\n1,NULL\n2,Nan\n3,Inf\n4,1e999\n5,.5\n'
        '6,0\n7,1%\n8,"1,300"\n9,.\n10,12.0\n11,-7e-2\n12,--\n13,0x10\n14,+.1',
        fields=[dict(name='x',column='x')],options={'numeric':['x'],'keys':['key']})
    assert (report['fields'][0]['missing'], report['invalidNumeric'],report['complete'])==(4,5,5)
    _, report=case('name alone cannot confirm','col,指标\nx,5',fields=[dict(name='指标')])
    assert report['fields'][0]['status']=='suggest'
    _, report=case('near names cannot confirm','x_1,KEY,ymd,湿度（%）\n1,k,3,4',
        fields=[dict(name='x',column='X1'),dict(name='编号',column='key'),dict(name='湿度(%)')])
    assert all(v['status']=='suggest' for v in report['fields'])
    _, report=case('whitespace is not exact',' x ,µ\n1,2',fields=[dict(name='x',column='x')])
    assert report['fields'][0]['status']=='suggest'

    _, report=case('invisible key or value','编号,值\n01,1\n02,\u200b\n0\u200b3,5\n04,有',
        fields=[dict(name='值',column='值')],options={'keys':['编号']})
    assert report['badKeys']==1 and report['complete']==2 and report['fields'][0]['missing']==1
    assert '同时含数值和文本' in report['warnings'][-1]
    _, report=case('wide unmatched schema',table={'columns':['b'*196+str(i) for i in range(300)],
        'rows':[['x']*300]},fields=[dict(name='a'*496+str(i),column='c'*496+str(i)) for i in range(160)])
    assert all(x['status']=='missing' for x in report['fields'])
    good='x,y\n1,2\n'
    for label,bad_opts in [
        ('bad year',{'year':'q'}), ('hidden option',{'url':'https://never.invalid'}),
        ('same twice',{'mapping':['x','x']}), ('invalid name',{'mapping':['fake']}),
        ('nonexistent key',{'keys':['bad']}), ('duplicate key',{'keys':['x','x']}),
        ('key shape',{'keys':'x'}), ('year only',{'start':2019,'end':2020}),
        ('no end',{'year':'x','start':2000}), ('negative',{'minimum':-1}),
        ('fraction',{'minimum':1.5}), ('boolean',{'minimum':True}), ('max',{'minimum':10000000}),
        ('bad span',{'year':'x','start':2021,'end':2020}),('numeric unmapped',{'numeric':['x']}),
        ('mapped too many',{'mapping':['x','y','']}),('mapping object',{'mapping':{}})]:
        case(label,good,fields=fields,options=bad_opts,error='inspect')
    duplicates=[dict(name='测试 A',column='x'),dict(name='测试 B',column='x')]
    _, preview=case('preview only uses headers',table={'columns':['x','y']},fields=duplicates,preview=True)
    assert [f['actual'] for f in preview['fields']]==['x','x']
    assert all('valid' not in f and 'numeric' not in f for f in preview['fields'])
    case('preview malformed headers',table={'columns':['x','X']},fields=duplicates,preview=True,error='preview')
    _, repaired=case('correct duplicate proposal',good,fields=duplicates,options={'mapping':['','y'],'keys':['x']})
    assert repaired['complete']==1 and repaired['fields'][1]['status']=='mapped'
    case('duplicate implicit',good,fields=[dict(name='a',column='x'),dict(name='b',column='x')],error='inspect')
    case('too many fields',good,fields=[{'name':'t'}]*161,error='inspect')
    case('field bad type',good,fields=[{'name':'x','column':['x']}],error='inspect')
    case('five keys','x,y,z,t,d\n0,0,0,0,0',fields=fields,options={'keys':['x','y','z','t','d']},error='inspect')
    case('bad raw width',table={'columns':['a','b'],'rows':[['3']]},fields=[],error='inspect')
    case('bad raw cell',table={'columns':['a'],'rows':[[False]]},fields=[],error='inspect')
    _, report=case('untrusted warning',table={'columns':['a'],'rows':[['1']],'warnings':['RAW_CONTENT']},fields=[])
    assert report['warnings']==[]


    _, report=case('integral JSON limits',raw,fields=fields,options={**opts,'start':2020.0,'minimum':3.0})
    assert report['complete']==2 and report['minimum']==3

    for ext,data in [('tsv','p\tq\tr\n"00\t1"\t\t3\n'), ('CSV','p,q,r\r"00\t1",,3\r')]:
        t,_=case('delimiter '+ext,data,ext=ext)
        assert t['rows']==[['00\t1','','3']]
    for label,data in [
        ('blank header','a,\n1,2\n'),('duplicate header','a,a\nx,y\n'),
        ('NFKC header','ＫｅＹ,key\n1,2'),('whitespace duplicate',' x,x \n1,2'),
        ('invisible header','id,\u200bID\n0,1'),('directional header','a,ab\u202e\n0,1'),
        ('empty data','x,y\n'), ('narrow row','a,b\nx'), ('wide row','a,b\n1,2,'),
        ('unclosed quote','x\n"123'),('trailing token','x\n"123"abc'),('unescaped quote','x\nx"'),
        ('NUL','x\n1\0'),('row cap','A\n'+'1\n'*100001),
        ('column cap',','.join('x'+str(i) for i in range(301))+'\n1'),
        ('cell cap','A\n'+'B'*32768), ('overlong header','A'*201+'\n1'),
        ('bad encoding',b'x\n\xef\xff'), ('empty',b''), ('file cap',b'a'*(8*1024**2+1))]:
        case(label,data,error='load')
    case('total cell cap',','.join('x'+str(i) for i in range(300))+'\n'+(','*299+'\n')*6001,error='load')
    case('wrong file type',good,ext='xlsm',error='load')
    case('sheet on csv',good,sheet='test',error='load')
    obj='[{"b":"000001","1":12345678901234567890,"2":true,"__proto__":"字\\"串","a":null},'+\
        '{"a":"3","2":false,"b":"1","__proto__":"\\ud83d\\ude80","1":-1.23E+467}]'
    table,_=case('json numbers',obj,ext='json',fields=[dict(name='a',column='1')])
    assert table['columns']==['b','1','2','__proto__','a']
    assert table['rows']==[['000001','12345678901234567890','true','字"串',''],['1','-1.23E+467','false','🚀','3']]
    for index,data in enumerate(['{}','[]','[{}]','[[1,2]]','[{"a":1,"a":2}]','[{"a":1,"\\u0061":2}]',
        '[{"x":{}}]','[{"x":true},]','[{"x":"X",}]','[{"x":1},{"y":1}]',
        '[{"x":"\\ud800"}]','[{"a":1}]...','[{"a":+3}]','[{"a":-01}]','[{"x":NaN}]',
        '[{"x":true,"x ":false}]','[{"x":1},{"x":1,"y":3}]','[{"x":1e}]','[{"x":"\\x20"}]']):
        case(f'bad JSON {index}',data,ext='json',error='load')

    # Deterministic round-trips through the standard CSV writer, with literal
    # delimiters, embedded newlines, quotes and empty fields.
    rng=random.Random(391)
    for i in range(10):
        delim=',' if i%2 else '\t'
        matrix=[['a','b','c','d']]
        for _ in range(30):
            matrix.append([''.join(rng.choices('01😀海水 "xyZ,.\t\r\n',k=rng.randrange(20))) for _ in range(4)])
        out=io.StringIO(newline='')
        csv.writer(out, delimiter=delim).writerows(matrix)
        t,_=case(f'roundtrip {i}',out.getvalue(),ext='csv' if delim==',' else 'tsv')
        assert t['rows']==matrix[1:]

    options={'keys':['code'],'numeric':['读数'],'year':'年份','start':2020,'end':2022}
    targets=[dict(name='读数',column='读数')]
    x=example(XROWS,other=True)
    t,r=case('xlsx multi',x,ext='xlsx',fields=targets,options=options)
    assert t['sheet']=='表一' and t['sheets']==['表一','另一张']
    assert t['columns']==['code','读数','年份','日期'] and len(t['warnings'])==4
    assert t['rows']==[['00007','3.5','2020','2020-01-01'],['00041','','2021',''],
        ['00152','','2022',''],['00004','0','2022','2020-01-01T12:00:00.000']]
    assert r['complete']==2 and r['completeGaps']==[2021]
    t,_=case('xlsx second',x,ext='xlsx',sheet='另一张')
    assert t['columns']==['其他'] and t['rows']==[['true']]
    case('unknown sheet',x,sheet='unknown',ext='xlsx',error='load')
    case('hidden sheet',x,sheet='隐藏',ext='xlsx',error='load')
    empty=example(XROWS,empty_first=True,other=True)
    t,_=case('xlsx empty first',empty,ext='xlsx')
    assert not t['rows'] and t['sheets']==['表一','另一张']
    t,_=case('xlsx visible fallback',empty,ext='xlsx',sheet='另一张')
    assert t['rows']==[['true']]
    t,_=case('stored epoch',example(XROWS,stored=True,epoch=True),ext='xlsx')
    assert t['rows'][1][-1]=='1904-03-01'
    t,_=case('empty third and fourth',example(HEAD+'<row r="2"><c r="A2"><v>3</v></c></row>'),ext='xlsx')
    assert t['rows']==[['3','','','']]
    for label,data in [
        ('not zip',b'fake'),('truncated workbook',x[:-45]),('missing columns',example('')),
        ('CRC',example(XROWS,stored=True).replace(b'43831',b'43832')),
        ('internal traversal',example(XROWS,relpath='../outside.xml')),
        ('external target',example(XROWS,external=True)),
        ('DTD',example(XROWS,doctype=True)),
        ('oversize xml',example(XROWS,extra=' '*17_000_000)),
        ('invalid cell position',example(HEAD+'<row r="2"><c r="E2"><v>3</v></c></row>')),
        ('bad shared string',example(XROWS.replace('>2</v>','>999</v>'))),
        ('cell row mismatch',example(XROWS.replace('r="A2"','r="A6"'))),
        ('duplicate cell',example(XROWS.replace('r="B2"','r="A2"'))),
        ('empty header slot',example(XROWS.replace('<c r="B1" t="s"><v>1</v></c>',''))),
        ('formula in header',example(XROWS.replace('<v>1</v>','<f>1</f><v>1</v>'))),
        ('oversize column',example(XROWS.replace('r="D5"','r="XFD5"')))]:
        case(label,data,ext='xlsx',error='load')

    too_many=io.BytesIO()
    with ZipFile(too_many,mode='w') as z:
        for i in range(4097):
            z.writestr(f'xl/part-{i}.xml',b'x')
    case('zip member cap',too_many.getvalue(),ext='xlsx',error='load',msg=api.XLS_LIMIT)
    try:
        import openpyxl
    except ImportError:
        print('openpyxl unavailable; skipped writer smoke test')
    else:
        f=io.BytesIO()
        wb=openpyxl.Workbook()
        ws=wb.active
        ws.title='采样点'
        ws.append(['编号','日期','指标','求和'])
        ws.append([3,datetime.date(2024,2,29),1.25,'=1+2'])
        ws['A2'].number_format='000000'
        ws.append(['000004',datetime.date(2024,3,2),None,'text'])
        ws['A3'].hyperlink='https://never.invalid/data'
        wb.save(f)
        t,_=case('openpyxl',f.getvalue(),ext='xlsx')
        assert t['rows']==[['000003','2024-02-29','1.25',''],['000004','2024-03-02','','text']]
    try:
        import xlsxwriter
    except ImportError:
        print('xlsxwriter unavailable; skipped writer smoke test')
    else:
        f=io.BytesIO()
        with xlsxwriter.Workbook(f,{'in_memory':True}) as book:
            ws=book.add_worksheet('样本')
            ws.write_row(0,0,['编号','类型','读数','备注'])
            ws.write_number(1,0,25,book.add_format({'num_format':'0000'}))
            ws.write_string(1,1,'01')
            ws.write_formula(1,2,'=42',None,42)
            ws.write_url(1,3,'https://never.invalid/',string='仅文本')
        t,_=case('xlsxwriter',f.getvalue(),ext='xlsx')
        assert t['rows']==[['0025','01','','仅文本']]
    return jobs


def main():
    with tempfile.TemporaryDirectory(prefix='synthetic-',dir=HERE) as d:
        directory=Path(d)
        jobs=cases(directory)
        print(f'Native checks: {len(jobs)} cases passed.',flush=True)
        manifest=directory/'jobs.json'
        manifest.write_text(json.dumps(jobs,ensure_ascii=False,separators=(',',':')),encoding='utf8')
        subprocess.run(['node',str(HERE/'compare.cjs'),str(manifest)],cwd=HERE,check=True)


if __name__=='__main__':
    main()

