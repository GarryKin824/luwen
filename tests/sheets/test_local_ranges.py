"""Offline local-only inspection, including real Excel coordinates and scope."""
import json
import subprocess
import tempfile
from pathlib import Path

from run import HERE, api, example


def main():
    with tempfile.TemporaryDirectory(dir=HERE) as work:
        root = Path(work)
        jobs = []

        def check(name, file, fields, options):
            t = api.load(file)
            before = json.dumps(t)
            report = api.inspect(t, fields, options)
            assert json.dumps(t) == before and 'PRIVATE' not in json.dumps(report)
            jobs.append(dict(id=name, filename=file.name, sheet='', fields=fields,
                             options=options, expected=dict(table=t, report=report)))
            return t, report

        # The workbook contains an actual blank, protected formula, horizontal
        # merge, internal sparse row, trailing space and two annotation records.
        book = root / 'groups.xlsx'
        rows = '''<row r="1"><c t="str"><v>站点 </v></c><c t="str"><v>批次</v></c><c t="str"><v>费用</v></c></row>
        <row r="2"><c t="str"><v>PRIVATE-A</v></c><c><v>1</v></c><c><v>0</v></c></row>
        <row r="3"><c r="B3"><v>2</v></c><c><v>5</v></c></row>
        <row r="4"><c r="B4"><v>3</v></c><c><v>4</v></c></row>
        <row r="6"><c t="str"><v>PRIVATE-B</v></c><c><v>4</v></c><c><v>3</v></c></row>
        <row r="7"><c><f>1+1</f><v>2</v></c><c><v>5</v></c><c><v>1</v></c></row>
        <row r="9"><c t="str"><v>备注：</v></c><c t="str"><v>PRIVATE notes</v></c></row>
        <row r="10"><c r="B10" t="str"><v>PRIVATE other</v></c></row>'''
        book.write_bytes(example(rows, extra='''<mergeCells count="3"><mergeCell ref="A2:A3"/>
            <mergeCell ref="A6:A7"/><mergeCell ref="B9:C9"/></mergeCells>'''))
        fields = [dict(name='站点', column='站点'), dict(name='费用', column='费用')]
        options = dict(keys=['站点', '批次'], numeric=['费用'])
        t, r = check('unconfirmed', book, fields, options)
        assert t['merges'] == [[0, 2, 3]] and t['rowNumbers'] == [2, 3, 4, 6, 7]
        assert r['rows'] == 5 and r['badKeys'] == 3 and r['complete'] == 2
        assert len(t['notes']) == 2 and t['notes'][1]['line'] == 10
        _, r = check('one approved group', book, fields, dict(options, groups=[1]))
        assert r['badKeys'] == 2 and r['complete'] == 3
        _, r = check('including notes', book, fields, dict(options, includeNotes=True))
        assert r['rows'] == 7
        for invalid in [dict(groups=[2]), dict(groups=[1, 1]), dict(groups=[1], numeric=['站点'])]:
            try:
                api.inspect(t, fields, invalid)
            except ValueError:
                pass
            else:
                raise AssertionError(invalid)

        sample = root / 'panel.csv'
        sample.write_text('id,year,level,value\nPRIVATE-A,2020,I,0\nPRIVATE-A,2021,I,1\n'
                          'PRIVATE-B,2020,I,\nPRIVATE-B,2021,II,3\nPRIVATE-B,2021,II,4\n'
                          'PRIVATE-C,2021,I,18\n', encoding='utf8')
        opts = dict(keys=['id', 'year', 'level'], numeric=['value'], year='year',
                    start=2020, end=2021, targets=[dict(column='id', values=['PRIVATE-A', 'PRIVATE-B']),
                                                dict(column='level', values=['I', 'II'])])
        _, r = check('absent vs incomplete', sample, [dict(name='读数', column='value')], opts)
        assert r['complete'] == 2 and r['scopedRows'] == 5 and r['outside'] == 1
        assert r['coverage'] == dict(columns=['id', 'level', 'year'], expected=8, observed=4,
                                     complete=2, missing=[2, 3, 5, 6], incomplete=[4, 7])
        manifest = root / 'cases.json'
        manifest.write_text(json.dumps(jobs, ensure_ascii=False), encoding='utf8')
        subprocess.run(['node', str(HERE/'compare.cjs'), str(manifest)], check=True)
        subprocess.run(['node', str(HERE/'local-review.cjs'), str(root)], check=True)


if __name__ == '__main__':
    main()
