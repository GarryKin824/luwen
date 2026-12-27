"""Offline proof parity. Run py -3.12 -B -X utf8 checks/headers/run.py."""
from base64 import b64encode
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent / 'sheets'))
from run import example, api  # same synthetic XLSX writer as the local-import suite


def row(n, *values):
    cells = []
    for i, v in enumerate(values):
        if v is None:
            continue
        if v == '=1+2':
            cell = '<f>1+2</f><v>3</v>'
        elif isinstance(v, int):
            cell = f'<v>{v}</v>'
        else:
            cell = f'<v>{escape(v)}</v>'
        typ = ' t="str"' if isinstance(v, str) and v != '=1+2' else ''
        cells.append(f'<c r="{chr(65+i)}{n}"{typ}>{cell}</c>')
    return f'<row r="{n}">' + ''.join(cells) + '</row>'


def cases():
    jobs = []
    default = dict(keys=['id'], values=['value'], numbers=['value'], headerRow=55555)

    def case(name, body, line=None, *, check=None, ext='xlsx', partial=False, **expect):
        data = body.encode('utf8') if isinstance(body, str) else body
        if ext == 'xlsx':
            try:
                strict = api._xlsx(data, '')
                expect['strict'] = strict['columns']
            except ValueError:
                expect['strict'] = None
        jobs.append(dict(name=name, body=b64encode(data).decode('ascii'), ext=ext,
                         partial=partial, check=default if check is None else check,
                         line=line, expect=expect))

    def block(n):
        return row(n, 'id', 'value') + row(n+1, '001', 1) + row(n+2, '002', 0)

    notes = ''.join(row(i, 'PREAMBLE_PRIVATE ' + str(i)) for i in range(1, 389))
    case('xlsx long notes and sparse coordinates',
         example(notes + block(731) + row(810, '003', '=1+2') + row(812, '004')),
         731, complete=2, rows=4, last=['004', ''], flag='公式')
    case('xlsx empty left margin, deep header',
         example(row(2,None,None,'PREAMBLE_PRIVATE')+row(130,None,None,'id','value')+
                 row(131,None,None,'001',0)+row(132,None,None,'002',2)),130,complete=2,rows=2,
         columns=['id','value'],last=['002','2'],flag='全空列')
    case('xlsx filled notes then a separate block',
         example(row(1,'PREAMBLE_PRIVATE','units')+row(2,'legend','miles')+row(5,None,'id','value')+
                 row(6,None,'a',1)+row(7,None,'b',2)),5,complete=2,last=['b','2'])
    case('xlsx no gap between notes and margin',
         example(row(1,'PREAMBLE_PRIVATE')+row(2,None,'id','value')+row(3,None,'a',1)))
    case('xlsx margin but invalid measure under field',
         example(row(1,None,'id','value')+row(2,None,'a','not measured')))
    case('xlsx ordinary and shifted table together',
         example(block(1)+row(9,None,'id','value')+row(10,None,'a',1)),error='多处')
    case('xlsx numeric zero in margin is real',
         example(row(1,None,'id','value')+row(2,0,'a',1)+row(3,None,'b',2)))
    case('xlsx cannot move row separately',
         example(row(3,None,None,'id','value')+row(4,None,'a',1)+row(5,None,None,'b',2)))
    case('xlsx keep internal gaps',
         example(row(3,None,'id',None,'value')+row(4,None,'a',None,1)))
    case('xlsx one match with empty leading column',
         example(row(1,None,'id','quantity')+row(2,None,'a',2)))
    case('xlsx shifted header only',example(row(1,None,'id','value')))
    case('xlsx margin and repeated headers',
         example(row(1,None,'id','value')+row(2,None,'a',0)+row(3,None,'id','value')+
                 row(4,None,'b',1)),error='多处')
    case('xlsx no invented row number', example(block(1)), 1, complete=2)
    case('xlsx sparse first row number', example(block(999001)), 999001, complete=2)
    case('xlsx first visible tab only', example(notes + block(398), other=True),
         398, complete=2, isPartial=True, flag='多个工作表')
    case('xlsx normal header and missing first value',
         example(row(1, 'id', 'value') + row(2, 'A') + row(4, 'B', 6)), 1, complete=1)
    case('xlsx sparse title elsewhere', example(row(1, None, 'PREAMBLE_PRIVATE') + block(5)),
         5, complete=2)
    case('xlsx missing adjacent row', example(notes + row(390, 'id', 'value') + row(392, 'A', 1)))
    case('xlsx no numeric data below', example(notes + row(390, 'id', 'value') + row(391, 'A', '=1+2')))
    case('xlsx similar names', example(notes + row(390, 'id2', 'values') + row(391, 'A', 1)))
    case('xlsx duplicated headers', example(notes + row(390, 'id', 'id') + row(391, 'A', 1)))
    case('xlsx missing header', example(notes + row(390, 'id', None, 'value') + row(391, 'A', 1, 2)))
    case('xlsx repeated blocks', example(notes + block(390) + block(400)), error='多处')
    case('xlsx repeated contiguous', example(block(1) + block(4)), error='多处')
    case('xlsx shuffled second block',
         example(block(1) + row(4, 'value', 'id') + row(5, 3, '003')), error='多处')
    case('xlsx excess column', example(notes + block(390) + row(395, '003', 1, 2)))
    case('xlsx oversized preamble cell', example(row(1, 'a'*32768) + block(2)))
    case('xlsx oversized preamble width', example('<row r="1"><c r="KO1"><v>1</v></c></row>' + block(2)))
    case('xlsx exact text response', example(notes + row(390, 'kind', 'area') + row(391, 'tree', 'west')),
         390, check=dict(keys=['kind'], values=['area']), complete=1)
    case('xlsx no proposed names', example(notes + block(397)), 397, check={}, complete=None)
    case('xlsx no labels, all numbers', example(notes + row(390, 7, 8) + row(391, 9, 10)), check={})
    case('xlsx forged header in rectangular data',
         example(row(1, 'initial', 'secondary') + row(2, 'id', 'value') + row(3, 'x', 8)),
         1, complete=None, columns=['initial', 'secondary'])

    csv = 'id,value\r\n001,1\r\n002,0'
    prefix = 'PREAMBLE_PRIVATE\r\n' * 330 + '"quoted\r\nid,value\r\nA,1"\r\n\r\n'
    case('csv quoted multiline preamble', prefix + csv, 335, ext='csv', complete=2)
    case('tsv long preamble', prefix + csv.replace(',', '\t'), 335, ext='tsv', complete=2)
    case('csv semicolon and multiline data', prefix + 'id;value;description\r\nA;9;"x\r\ny"',
         335, ext='csv', complete=1, last=['A', '9', 'x\r\ny'])
    case('csv first after blank lines', '\n\n' + csv, 3, ext='csv', complete=2)
    case('csv bare CR', 'PREAMBLE_PRIVATE\r' * 315 + csv.replace('\r\n', '\r'), 316, ext='csv', complete=2)
    case('csv repeated blocks', prefix + csv + '\n\n' + csv, ext='csv', error='多处')
    case('csv repeated preamble, unique header', 'label,units\nlabel,units\n\n' + csv,
         4, ext='csv', complete=2)
    case('csv normal first', csv, 1, ext='csv', complete=2)
    case('csv single column', 'id\nA\nB', 1, ext='csv', columns=['id'], rows=2)
    case('csv repeated keys with different extra columns',
         'id,value,zone\nA,1,west\nid,value,kind\nB,2,fish', ext='csv', error='多处')
    case('csv empty optional number', prefix + 'id,value,note\nA,yes,\nB,no,2',
         335, ext='csv', complete=2, check=dict(keys=['id'], values=['value'], optional=['note'], numbers=['note']))
    case('csv two equally plausible separators', 'k,v|other\nA,1|n\nB,2|p',
         ext='csv', error='多处', check={})
    case('csv header only', 'id,value', 1, ext='csv', kind='empty')
    case('csv adjacent gap', prefix + 'id,value\n\nA,1', ext='csv')
    case('csv header in data', 'collection,field,year\nid,value,2019\nx,6,2020',
         1, ext='csv', columns=['collection', 'field', 'year'], complete=None)
    case('csv truncated quoted field', prefix + 'id,value\nA,1\nB,"2', 335,
         ext='csv', partial=True, complete=1, isPartial=True)
    case('csv truncated only observation', prefix + 'id,value\nA,1', ext='csv', partial=True)
    buf = BytesIO()
    with ZipFile(buf, 'w', compression=ZIP_DEFLATED) as z:
        z.writestr('sample.csv', prefix + csv)
    case('zip csv', buf.getvalue(), 335, ext='zip', complete=2)
    # Keep the intended range identical as the container and memo width change.
    def bundle(text):
        buf = BytesIO()
        with ZipFile(buf, 'w', ZIP_DEFLATED) as z:
            z.writestr('readings.csv', text)
        return buf.getvalue()
    case('only empty outer columns',',id,value,\n,a,0,\n,b,5,',1,ext='csv',
         complete=2,columns=['id','value'],flag='全空占位')
    case('before a padded header','PREAMBLE_PRIVATE\n\n,id,value,\n,a,0,\n,b,5,',3,ext='csv',complete=2)
    case('first measure missing','PREAMBLE_PRIVATE\n\nid,value\na,\nb,5',3,ext='csv',complete=1,rows=2)
    case('interior empty header','id,,value\na,,1\nb,,2',ext='csv')
    case('outer column later populated','id,value,\na,0,\nb,2,real',ext='csv')
    casespec = dict(keys=['site','observed'],values=['reading'],numbers=['reading'],
                    time='observed',start='2024-03-01',end='2024-03-02',frequency='day',
                    where=[dict(column='site',values=['east'])])
    pre = 'PREAMBLE_PRIVATE\n\nsite,observed,reading,memo\n'
    off = 'west,2024-01-01,9,'+'x'*2100+'\n'
    memo = off*4100
    hits = 'east,01/03/2024,0,a\neast,02/03/2024,1,b\n'
    hint = 'west,29/02/2024,1,c\n'
    full = pre+memo+hits+hint
    case('late matches with external calendar evidence',bundle(full),3,ext='zip',check=casespec,
         scanned=4103,preselected=2,rows=2,scoped=2,complete=2,isPartial=False)
    case('conflicting calendars outside filter',bundle(full+'west,02/29/2024,1,c'),3,ext='zip',
         check=casespec,complete=0,isPartial=False)
    case('no target rows',bundle(pre+memo),3,ext='zip',check=casespec,
         scanned=4100,preselected=0,rows=0,scoped=0,complete=0,isPartial=False)
    case('second table beyond detection sample',bundle(full+' SITE , OBSERVED , OTHER , MEMO \neast,2024-03-02,777,d'),
         ext='zip',check=casespec,error='多处')
    case('bad width outside filter',bundle(full+'west,1,2'),ext='zip',check=casespec)
    broken = bytearray(bundle(full))
    pos = broken.rindex(b'readings.csv') - 46
    broken[pos+16] ^= 1
    case('bad CRC on large archive',bytes(broken),ext='zip',check=casespec)
    dates = 'east,2024-01-01,7,z\n'*85000
    case('target dates follow 85000 filtered rows',bundle(pre+dates+hits+hint),3,ext='zip',
         check=casespec,scoped=2,complete=2,excludedByDate=85000,isPartial=False)
    case('remaining sample still exceeds limit',bundle(pre+'east,2024-03-01,7,z\n'*85001),3,
         ext='zip',check=casespec,scoped=85000,complete=0,isPartial=True,flag='部分数据')
    # The regular importer must not silently return partial data. Only
    # preview mode may scan an oversized sheet, with the sample flag on.
    tail = ' ' * (17*1024*1024)
    first = row(1,'id','value')+''.join(row(i,'case'+str(i),i)for i in range(2,1003))
    big = example(first+tail)
    case('worksheet bounded sample',big,1,complete=999,rows=999,last=['case1000','1000'],isPartial=True,flag='大表只读')
    case('sheet body beyond prefix',example(tail+block(1)))
    case('no implicit doctype in sampled sheet',example(first+tail,doctype=True))
    # Deliberately invalid directory CRC. A plausible heading cannot make it valid.
    broken=bytearray(big)
    pos=broken.rindex(b'xl/worksheets/sheet1.xml')-46
    assert broken[pos:pos+4]==b'PK\x01\x02'
    broken[pos+16]^=1
    case('bad CRC on large sheet',bytes(broken))
    over=bytearray(big)
    over[pos+24:pos+28]=(128*1024*1024+1).to_bytes(4,'little')
    case('above expanded cap',bytes(over))
    case('multi-sheet large sample',example(first+tail,other=True),1,complete=999,rows=999,isPartial=True,flag='多个工作表')
    return jobs


if __name__ == '__main__':
    subprocess.run(['node', str(HERE/'compare.cjs'), sys.executable], check=True,
                   input=json.dumps(cases(), ensure_ascii=False).encode('utf8'), cwd=HERE)
