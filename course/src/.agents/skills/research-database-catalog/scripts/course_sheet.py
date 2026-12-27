"""Offline course table inspection. Never evaluate formulas or resolve external links.

The browser implementation is course-sheet.js. The agreement tests under
checks/sheets use the same source bytes and assertions for both runtimes.
"""
from collections import Counter
from pathlib import Path
from io import BytesIO
from zipfile import BadZipFile, ZipFile
from xml.etree import ElementTree as ET
import datetime as dt
import json
import math
import re
import stat
import struct
import unicodedata
import zlib

MB = 1024 ** 2
MAX_FILE, MAX_XML = 8 * MB, 16 * MB
MAX_ROWS, MAX_COLS, MAX_CELLS = 100_000, 300, 1_800_000
TOO_BIG = '单表最多 10 万行、300 列、180 万格，每格不超过 32767 个字符。'
HEADERS = '表头必须为非空文本，每列名称不超过 200 字，不能有隐藏字符、重复或仅大小写/全半角不同的列名。'
WIDTH = '有行的列数与表头不一致，请检查分隔符或空列。'
EMPTY = '没有数据行，请提供带表头和数据的样本。'
ENCODING = '请提供合法的 UTF-8 文本表格。'
JSON_ERR = 'JSON 需为扁平对象数组。各行键名应一致且不重复，值不能嵌套。'
XLS_ERR = '请使用完整、未加密的普通 XLSX 文件，或转为 UTF-8 CSV。'
XLS_LIMIT = '工作簿过大，请另存为只含相关列的小表。'
SHEET_ERR = '请从文件的可见工作表中选择。'
MISSING = {'', 'na', 'n/a', 'nan', 'null', '#n/a', '缺失', '…', '...', '—', '--', '.'}
NUMBER = re.compile(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?')
BAD_TEXT = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]')
BAD_HEAD = re.compile(r'[\t\n\r\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb]')


def _units(v):
    return len(v) if v.isascii() else len(v.encode('utf-16le', errors='surrogatepass')) // 2


def _trim(v):
    return v.strip().strip('\ufeff').strip()


def _text(v, n=32767):
    return isinstance(v, str) and _units(v) <= n and not BAD_TEXT.search(v)


def _headers(columns):
    if not isinstance(columns, list) or not 1 <= len(columns) <= MAX_COLS:
        raise ValueError(HEADERS)
    seen = set()
    for col in columns:
        if not _text(col, 200) or not col.strip() or BAD_HEAD.search(col):
            raise ValueError(HEADERS)
        key = ' '.join(unicodedata.normalize('NFKC', col).lower().split())
        if not key or key in seen:
            raise ValueError(HEADERS)
        seen.add(key)


def _check_size(count, width):
    if count > MAX_ROWS or width > MAX_COLS or count * width > MAX_CELLS:
        raise ValueError(TOO_BIG)


def _check_row(row, width):
    if not isinstance(row, list) or len(row) != width:
        raise ValueError(WIDTH)
    for cell in row:
        if not _text(cell):
            raise ValueError(TOO_BIG if isinstance(cell, str) and _units(cell) > 32767 else ENCODING)


def _pack(columns, rows, sheets=None, sheet='', warnings=None):
    _headers(columns)
    if not rows:
        raise ValueError(EMPTY)
    _check_size(len(rows), len(columns))
    for row in rows:
        _check_row(row, len(columns))
    return dict(columns=columns, rows=rows, sheets=sheets or [], sheet=sheet, warnings=warnings or [])


def _simple(label):
    t = unicodedata.normalize('NFKC', label).lower()
    return re.sub(r"[\s_./\\()（）\[\]·:：\-]+", "", t)


def _signature(label):
    value = _simple(label)
    return value, {value[i:i + 2] for i in range(len(value) - 1)}


def _suggest(columns, signatures, code, label):
    """Rank similar spellings only. Never substitute a column automatically."""
    terms = [_signature(x) for x in (code, label) if x]
    ranked = []
    for i, (key, b) in enumerate(signatures):
        if not key:
            continue
        best = 0
        for j, (term, a) in enumerate(terms):
            if key == term:
                best = max(best, 1000 - j)
            elif min(len(term), len(key)) >= 3:
                score = 200 * len(a & b) // (len(a) + len(b))
                if score >= 70:
                    best = max(best, score)
        if best:
            ranked.append((-best, i, columns[i]))
    return [col for _, _, col in sorted(ranked)[:3]]


def _match(columns, fields, mapping, *, preview_only=False):
    if not isinstance(fields, list) or len(fields) > 160:
        raise ValueError('最多同时核对 160 个字段。')
    if not isinstance(mapping, list) or len(mapping) > len(fields):
        raise ValueError('手动对应的列与目标字段不一致。')
    result, assigned = [], set()
    signatures = [_signature(col) for col in columns]
    for i, field in enumerate(fields):
        if not isinstance(field, dict):
            raise ValueError('请核对字段说明。')
        label, code = field.get('name'), field.get('column', '')
        if not _text(label, 500) or not label.strip() or not _text(code, 500):
            raise ValueError('请核对字段名称或列名。')
        manual = mapping[i] if i < len(mapping) else ''
        if not isinstance(manual, str) or (manual and manual not in columns):
            raise ValueError('手动选择的列不在本表。')
        actual = manual or (code if code in columns else '')
        if actual and actual in assigned and not preview_only:
            raise ValueError('多个字段对应同一实际列，请逐项检查，避免重复计数。')
        if actual:
            assigned.add(actual)
        suggestions = [] if actual else _suggest(columns, signatures, code, label)
        state = ('mapped' if manual else 'exact' if actual else 'suggest'
                 if suggestions else 'missing' if code else 'unspecified')
        result.append(dict(name=label, column=code, actual=actual, status=state,
                           suggestions=suggestions))
    return result, assigned


def preview(columns, fields):
    """Header-only choices. Users may correct duplicate proposals before inspection."""
    _headers(columns)
    matched, _ = _match(columns, fields, [], preview_only=True)
    return dict(fields=matched)


def _integer(value):
    # The browser represents both 2020 and 2020.0 as integral numbers.
    return type(value) is int or (type(value) is float and value.is_integer())


def _options(columns, options):
    opts = {} if options is None else options
    allowed = {'mapping', 'keys', 'numeric', 'year', 'start', 'end', 'minimum'}
    if not isinstance(opts, dict) or set(opts) - allowed:
        raise ValueError('表格核验选项无效。')
    keys, nums = opts.get('keys', []), opts.get('numeric', [])
    for selection, limit in ((keys, 4), (nums, 160)):
        if (not isinstance(selection, list) or len(selection) > limit
                or not all(isinstance(k, str) and k in columns for k in selection)
                or len(set(selection)) != len(selection)):
            raise ValueError('请选择不重复的有效列，合并键最多 4 列。')
    year, lo, hi = opts.get('year', ''), opts.get('start'), opts.get('end')
    if year is None:
        year = ''
    if not isinstance(year, str) or (year and year not in columns):
        raise ValueError('年份列不在本表。')
    if lo is not None or hi is not None:
        if not year or not _integer(lo) or not _integer(hi) or not 1000 <= lo <= hi <= 9999:
            raise ValueError('请选择年份列并同时填写有序的四位起止年份。')
        lo, hi = int(lo), int(hi)
    minimum = opts.get('minimum', 0)
    if not _integer(minimum) or not 0 <= minimum <= 9_999_999:
        raise ValueError('最低记录数应为 0 至 9999999 的整数。')
    return opts.get('mapping', []), keys, nums, year, lo, hi, int(minimum)


def inspect(table, fields, options=None):
    """Validate actual headers, counts, years and key uniqueness; no raw row is returned."""
    if not isinstance(table, dict):
        raise ValueError(HEADERS)
    columns, rows = table.get('columns'), table.get('rows')
    _headers(columns)
    if not isinstance(rows, list) or not rows:
        raise ValueError(EMPTY)
    _check_size(len(rows), len(columns))
    mapping, keys, nums, year, lo, hi, minimum = _options(columns, options)
    matched, assigned = _match(columns, fields, mapping)
    for entry in matched:
        entry.update(valid=0, missing=0, numeric=0)
    if not set(nums) <= assigned:
        raise ValueError('数值检查只能选已对应的实际字段。')
    idx = [columns.index(k) for k in keys]
    yi = columns.index(year) if year else None
    checks = [(columns.index(v['actual']), v, v['actual'] in nums) for v in matched if v['actual']]
    ready = bool(matched) and len(assigned) == len(matched)
    counts, good, years = Counter(), {}, set()
    valid_rows = scoped = outside = bad_keys = bad_years = invalid_numeric = 0
    special = False
    for row in rows:
        _check_row(row, len(columns))
        y = None
        if year:
            raw = _trim(row[yi])
            if not re.fullmatch('[1-9][0-9]{3}', raw):
                bad_years += 1
                continue
            y = int(raw)
            if lo is not None and not lo <= y <= hi:
                outside += 1
                continue
            years.add(y)
        scoped += 1
        good_row = ready
        for pos, entry, need_number in checks:
            v = _trim(row[pos])
            if v.lower() in MISSING or (BAD_HEAD.search(v) and not BAD_HEAD.sub('', v).strip()):
                special |= bool(v)
                entry['missing'] += 1
                good_row = False
            else:
                entry['valid'] += 1
                if NUMBER.fullmatch(v) and math.isfinite(float(v)):
                    entry['numeric'] += 1
                elif need_number:
                    invalid_numeric += 1
                    good_row = False
        if good_row:
            valid_rows += 1
        if keys:
            key = tuple(_trim(row[p]) for p in idx)
            if any(s.lower() in MISSING or BAD_HEAD.search(s) for s in key):
                special |= any(s and s.lower() in MISSING for s in key)
                bad_keys += 1
                continue
            counts[key] += 1
            if good_row:
                good[key] = y
    unique = sum(n == 1 for n in counts.values()) if keys else None
    duplicates = len(counts) - unique if keys else None
    eligible = [y for k, y in good.items() if counts[k] == 1]
    complete = len(eligible) if ready and keys else None
    bounds = (lo, hi) if lo is not None else (min(years), max(years)) if years else None
    window = set(range(bounds[0], bounds[1] + 1)) if bounds else set()
    gaps = sorted(window - years)
    complete_gaps = sorted(window - set(eligible)) if complete is not None and bounds else None
    period = dict(start=min(years), end=max(years), count=len(years), gaps=gaps) if years else None
    issues = []
    if not matched:
        issues.append('尚未指定需要核对的字段。')
    elif not ready:
        issues.append('仍有字段未对应，候选列需要手动确认。')
    if not keys:
        issues.append('尚未选择主键，不能判断记录是否唯一。')
    if bad_years:
        issues.append('非四位年份或空年份已排除。')
    if not scoped:
        issues.append('所选范围没有可检查的数据行。')
    if gaps:
        issues.append('样本缺少年份，请确认是否要求逐年覆盖。')
    if bad_keys:
        issues.append('已排除含空值或隐藏字符的键。')
    if duplicates:
        issues.append('重复键整组排除，请确认是否需要联合键或预先汇总。')
    if any(v['missing'] for v in matched):
        issues.append('有字段存在缺失值。')
    if invalid_numeric:
        issues.append('指定数值列含非数值，相关行已排除。')
    if complete == 0:
        issues.append('没有同时满足字段与唯一键的记录。')
    if complete_gaps and complete_gaps != gaps:
        issues.append('部分年份缺少完整、唯一的记录。')
    if minimum and complete is None:
        issues.append('仅凭当前字段或主键，无法判断是否达到最低记录数。')
    elif minimum and complete < minimum:
        issues.append('尚未达到可核实的最低记录数。')
    warnings = [w for w in table.get('warnings', []) if w in _LOAD_WARNINGS] if isinstance(table.get('warnings'), list) else []
    if special:
        warnings.append('已将空白、仅含隐藏字符、NA、N/A、NaN、NULL、#N/A、缺失、…、...、—、-- 和单独的小数点视为空，请核对编码。')
    if any(not required and 0 < item['numeric'] < item['valid'] for _, item, required in checks):
        warnings.append('有列同时含数值和文本，当前按非空计入。需要纯数值时请指定数值列。')
    return dict(rows=len(rows), columns=len(columns), fields=matched, keys=keys,
                duplicateKeys=duplicates, badKeys=bad_keys if keys else None, unique=unique,
                complete=complete, completeRows=valid_rows if ready else None, minimum=minimum,
                numeric=nums, invalidNumeric=invalid_numeric, year=year, start=lo, end=hi,
                period=period, missingYears=gaps, completeGaps=complete_gaps,
                scopedRows=scoped, outside=outside, invalidYears=bad_years, issues=issues,
                warnings=warnings)



_CSV_ERR = '分隔符或双引号格式错误，请检查 CSV/TSV。'
_SIZE_ERR = '请提供本地 CSV、TSV、JSON 或 XLSX 文件，大小不超过 8 MB。'
_LOAD_WARNINGS = (
    '文件有多个工作表，默认读取首个可见表，请确认所选工作表。',
    '公式、错误值或无效日期按缺失处理，未读取计算结果或访问链接。',
    '按原值读取，纯零占位格式保留补零，识别出的日期转为标准日期文本。请核对日期与百分比口径。',
    '未读取隐藏的工作表。',
)


def _delimited(text, delimiter):
    """Bound row width while parsing, before allocating a whole malicious record."""
    n, at = len(text), 0
    stop = re.compile('["\r\n' + delimiter + ']')
    columns, rows = [], []
    while at < n:
        if text[at] in '\r\n':
            at += 1
            continue
        row = []
        while True:
            if len(row) >= MAX_COLS:
                raise ValueError(TOO_BIG)
            if at < n and text[at] == '"':
                at += 1
                first = at
                while True:
                    end = text.find('"', at)
                    if end < 0:
                        raise ValueError(_CSV_ERR)
                    if end - first > 65534:
                        raise ValueError(TOO_BIG)
                    at = end + 1
                    if at == n or text[at] != '"':
                        break
                    at += 1
                value = text[first:end].replace('""', '"')
            else:
                hit = stop.search(text, at)
                end = hit.start() if hit else n
                if end - at > 32767:
                    raise ValueError(TOO_BIG)
                value, at = text[at:end], end
            row.append(value)
            if at == n or text[at] in '\r\n':
                break
            if text[at] != delimiter:
                raise ValueError(_CSV_ERR)
            at += 1
        if not columns:
            columns = row
            _headers(columns)
        else:
            if len(row) != len(columns):
                raise ValueError(WIDTH)
            _check_size(len(rows) + 1, len(columns))
            rows.append(row)
    return _pack(columns, rows)


def _flat_json(text):
    # Decode individual strings, not arbitrary objects. Preserve the spelling of
    # numbers and input key order, and reject repeated keys before any overwrite.
    at, n = 0, len(text)
    decoder = json.JSONDecoder()
    primitive = re.compile(r'true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?')
    space = re.compile(r'[ \t\n\r]*')

    def take(symbol):
        nonlocal at
        at = space.match(text, at).end()
        if at < n and text[at] == symbol:
            at += 1
            return True
        return False

    def string():
        nonlocal at
        if at >= n or text[at] != '"':
            raise ValueError(JSON_ERR)
        try:
            val, at = decoder.raw_decode(text, at)
        except json.JSONDecodeError:
            raise ValueError(JSON_ERR) from None
        return val

    if not take('['):
        raise ValueError(JSON_ERR)
    columns, rows = [], []
    if not take(']'):
        while True:
            if not take('{'):
                raise ValueError(JSON_ERR)
            record = {}
            while True:
                at = space.match(text, at).end()
                key = string()
                if not _text(key, 200) or key in record or not take(':'):
                    raise ValueError(JSON_ERR)
                if len(record) >= MAX_COLS:
                    raise ValueError(TOO_BIG)
                at = space.match(text, at).end()
                token = primitive.match(text, at)
                if token:
                    at = token.end()
                    value = '' if token[0] == 'null' else token[0]
                else:
                    value = string()
                record[key] = value
                if not take(','):
                    break
            if not take('}'):
                raise ValueError(JSON_ERR)
            if not columns:
                columns = list(record)
                _headers(columns)
            if len(record) != len(columns) or any(key not in record for key in columns):
                raise ValueError(JSON_ERR)
            _check_size(len(rows) + 1, len(columns))
            rows.append([record[key] for key in columns])
            if not take(','):
                break
        if not take(']'):
            raise ValueError(JSON_ERR)
    if space.match(text, at).end() != n:
        raise ValueError(JSON_ERR)
    return _pack(columns, rows)



def _tag(node):
    return node.tag.rsplit('}', 1)[-1]


def _children(node, name):
    return (child for child in node if _tag(child) == name)


def _child(node, name):
    return next(_children(node, name), None) if node is not None else None


def _content(node):
    if node is None:
        return ''
    if len(node):
        raise ValueError(XLS_ERR)
    return node.text or ''


def _rich(node):
    if node is None:
        return ''
    # Phonetic annotations (<rPh>) are not part of the stored text.
    return ''.join(_content(c) if _tag(c) == 't' else _content(_child(c, 't'))
                   for c in node if _tag(c) in ('t', 'r'))


def _unsigned(raw):
    if not isinstance(raw, str) or not re.fullmatch(r'[0-9]{1,9}', raw):
        raise ValueError(XLS_ERR)
    return int(raw)


def _formats(styles):
    if styles is None:
        return []
    formats = {}
    raw = _child(styles, 'numFmts')
    if raw is not None:
        for entry in _children(raw, 'numFmt'):
            key = _unsigned(entry.get('numFmtId'))
            if key in formats:
                raise ValueError(XLS_ERR)
            formats[key] = entry.get('formatCode', '')
    result = []
    style_list = _child(styles, 'cellXfs')
    if style_list is None:
        return []
    for entry in _children(style_list, 'xf'):
        idx = _unsigned(entry.get('numFmtId', '0'))
        code = formats.get(idx, '')
        if idx == 0:
            result.append('')
        elif re.fullmatch('0{2,64}', code):
            result.append(len(code))
        elif (14 <= idx <= 17 or idx == 22 or 27 <= idx <= 36 or 50 <= idx <= 58
              or re.search(r'[yd]', re.sub(r'"[^"]*"|\\.|\[[^\]]*\]', '', code[:512]), re.I)):
            result.append('date')
        else:
            result.append('raw')
    return result


def _excel_date(raw, epoch1904):
    if not NUMBER.fullmatch(raw):
        return ''
    value = float(raw)
    if not 0 <= value < 3_000_000:
        return ''
    stamp = math.floor(value * 86400000 + .5)
    day, remainder = divmod(stamp, 86400000)
    if not epoch1904 and day == 60:
        return ''   # Excel's fictitious 1900-02-29
    epoch = dt.datetime(1904, 1, 1) if epoch1904 else dt.datetime(1899, 12, 31)
    if not epoch1904 and day > 60:
        day -= 1
    try:
        date = epoch + dt.timedelta(days=day, milliseconds=remainder)
    except OverflowError:
        return ''
    return date.isoformat(timespec='milliseconds') if remainder else date.date().isoformat()


def _cell(cell, shared, formats, epoch1904, flags):
    kind = cell.get('t', 'n')
    if _child(cell, 'f') is not None or kind == 'e':
        flags.add(1)
        return ''
    if kind == 'inlineStr':
        return _rich(_child(cell, 'is'))
    v = _content(_child(cell, 'v'))
    if not v:
        return ''
    if kind == 's':
        index = _unsigned(v)
        if index >= len(shared):
            raise ValueError(XLS_ERR)
        return shared[index]
    if kind == 'b':
        if v not in ('0', '1'):
            raise ValueError(XLS_ERR)
        return 'true' if v == '1' else 'false'
    if kind in ('str', 'd'):
        return v
    if kind != 'n' or not NUMBER.fullmatch(v):
        raise ValueError(XLS_ERR)
    index = _unsigned(cell.get('s', '0'))
    if index and index >= len(formats):
        raise ValueError(XLS_ERR)
    fmt = formats[index] if formats else ''
    if fmt:
        flags.add(2)
        if isinstance(fmt, int) and re.fullmatch(r'[0-9]+(?:\.0+)?', v):
            return v.split('.')[0].zfill(fmt)
        if fmt == 'date':
            stamp = _excel_date(v, epoch1904)
            if not stamp:
                flags.add(1)
            return stamp
    return v


def _read_rows(worksheet, shared, formats, epoch1904, flags, *, proof=False):
    container = _child(worksheet, 'sheetData')
    if container is None:
        raise ValueError(XLS_ERR)
    columns, rows, row_id, units = [], [], 0, 0
    row_numbers, cells = [], 0
    for item in _children(container, 'row'):
        r = _unsigned(item.get('r', str(row_id + 1)))
        if not row_id < r <= 1048576:
            raise ValueError(XLS_ERR)
        row_id, col, row = r, 0, []
        for c in _children(item, 'c'):
            ref = c.get('r')
            pos = col + 1
            if ref is not None:
                match = re.fullmatch('([A-Z]{1,3})([1-9][0-9]{0,6})', ref)
                if not match or int(match[2]) != r:
                    raise ValueError(XLS_ERR)
                pos = 0
                for letter in match[1]:
                    pos = pos * 26 + ord(letter) - 64
            if pos <= col:
                raise ValueError(XLS_ERR)
            if pos > MAX_COLS:
                raise ValueError(TOO_BIG)
            col = pos
            val = _cell(c, shared, formats, epoch1904, flags)
            units += _units(val)
            if units > 24 * MB:
                raise ValueError(XLS_LIMIT)
            if not val and not any(_tag(e) in ('v', 'is', 'f') for e in c):
                continue  # purely styled empty cells
            if columns and pos > len(columns):
                raise ValueError(WIDTH)
            row.extend([''] * (pos - len(row) - 1))
            row.append(val)
        if not row:
            continue
        if proof:
            # Preserve physical coordinates for the shared JS selector. The
            # final rectangular width is bounded again before padding.
            cells += len(row)
            if len(rows) >= MAX_ROWS + 1 or cells > MAX_CELLS + MAX_COLS:
                raise ValueError(TOO_BIG)
            _check_row(row, len(row))
            rows.append(row)
            row_numbers.append(r)
            continue
        if not columns:
            columns = row
            _headers(columns)
        else:
            _check_size(len(rows) + 1, len(columns))
            row.extend([''] * (len(columns) - len(row)))
            rows.append(row)
    if proof:
        return dict(rows=rows, rowNumbers=row_numbers)
    if not columns:
        raise ValueError(EMPTY)
    return _pack(columns, rows)


def _xlsx(data, sheet, *, proof=False):
    # Bound the directory *before* ZipFile builds an object per member. There is
    # no need for a split archive or ZIP64 directory for these small tables.
    end = data.rfind(b'PK\x05\x06', max(0, len(data) - 65557), len(data) - 18)
    if end < 0 or end + 22 > len(data) or data[max(0, end - 20):end - 16] == b'PK\x06\x07':
        raise ValueError(XLS_ERR)
    disk, info, entries, count, size, offset, note = struct.unpack_from('<4H2IH', data, end + 4)
    if disk or info or entries != count or end + 22 + note != len(data) or offset + size != end:
        raise ValueError(XLS_ERR)
    if count > 4096 or size > MB:
        raise ValueError(XLS_LIMIT)
    with ZipFile(BytesIO(data)) as archive:
        members, total = set(), 0
        if len(archive.filelist) != count:
            raise ValueError(XLS_ERR)
        for member in archive.filelist:
            name = member.filename
            if (name in members or not name or member.orig_filename != name or name.startswith('/')
                    or '\\' in name or '..' in name.split('/') or member.flag_bits & 1
                    or member.compress_type not in (0, 8)):
                raise ValueError(XLS_ERR)
            members.add(name)

        sampled = False
        def xml(name, expected):
            nonlocal total, sampled
            if name not in members:
                raise ValueError(XLS_ERR)
            size = archive.getinfo(name).file_size
            prefix = proof and expected == 'worksheet' and size > MAX_XML
            total += 2 * MB if prefix else size
            if (size > MAX_XML and not prefix) or size > 128 * MB or total > 24 * MB:
                raise ValueError(XLS_LIMIT)
            if prefix:
                # Read to EOF for CRC verification. Keep at most the first
                # 1000 complete rows in a 2 MiB UTF-8 worksheet prefix.
                with archive.open(name) as stream:
                    head = stream.read(2 * MB)
                    received = len(head)
                    while block := stream.read(128 * 1024):
                        received += len(block)
                        if received > size:
                            raise ValueError(XLS_ERR)
                if received != size:
                    raise ValueError(XLS_ERR)
                end = 0
                for idx, m in enumerate(re.finditer(b'</row>', head)):
                    end = m.end()
                    if idx >= 999:
                        break
                if not end:
                    raise ValueError(XLS_LIMIT)
                raw = head[:end]
                if b'<!' in raw or re.search(rb'</sheetData\s*>', raw) or not re.search(rb'<sheetData(?:\s[^<>]*)?>', raw):
                    raise ValueError(XLS_ERR)
                raw += b'</sheetData></worksheet>'
                sampled = True
            else:
                raw = archive.read(name)
                if len(raw) != size:
                    raise ValueError(XLS_ERR)
            source = raw.decode('utf-8-sig')
            if source.count('<') > 600_000:
                raise ValueError(XLS_LIMIT)
            if re.search(r'<!\s*(?:DOCTYPE|ENTITY)', source, re.I):
                raise ValueError(XLS_ERR)
            doc = ET.fromstring(source)
            if _tag(doc) != expected:
                raise ValueError(XLS_ERR)
            return doc

        workbook = xml('xl/workbook.xml', 'workbook')
        rel = xml('xl/_rels/workbook.xml.rels', 'Relationships')
        paths, names, flags = {}, {}, set()
        for entry in _children(rel, 'Relationship'):
            if not entry.get('Type', '').endswith('/worksheet'):
                continue
            target, rid = entry.get('Target', ''), entry.get('Id')
            if (not rid or rid in paths or entry.get('TargetMode', 'Internal') != 'Internal'
                    or not re.fullmatch(r'(?:/xl/)?worksheets/[^/:\\?#]+\.xml', target)):
                raise ValueError(XLS_ERR)
            paths[rid] = target[1:] if target.startswith('/') else 'xl/' + target
        sheet_list = _child(workbook, 'sheets')
        if sheet_list is None:
            raise ValueError(XLS_ERR)
        for entry in _children(sheet_list, 'sheet'):
            if entry.get('state', 'visible') != 'visible':
                flags.add(3)
                continue
            rid = [val for key, val in entry.attrib.items() if key.endswith('}id') or key == 'id']
            if len(rid) != 1 or rid[0] not in paths:
                continue  # chart sheets and other non-tabular content
            name = entry.get('name')
            if not _text(name, 200) or not name.strip() or BAD_HEAD.search(name) or name in names:
                raise ValueError(XLS_ERR)
            names[name] = paths[rid[0]]
        if not names or sheet and sheet not in names and proof != 'route':
            raise ValueError(SHEET_ERR)
        if len(names) > 128:
            raise ValueError(XLS_LIMIT)
        _headers(list(names))
        if proof == 'route' and sheet and sheet not in names:
            return {'indexOnly': True, 'sheets': list(names)}
        selected = sheet or next(iter(names))
        if not sheet and len(names) > 1:
            flags.add(0)
        shared, formats = [], []
        if 'xl/sharedStrings.xml' in members:
            strings = xml('xl/sharedStrings.xml', 'sst')
            shared = [_rich(s) for s in _children(strings, 'si')]
            del strings
        if 'xl/styles.xml' in members:
            formats = _formats(xml('xl/styles.xml', 'styleSheet'))
        props = _child(workbook, 'workbookPr')
        epoch1904 = props is not None and props.get('date1904') in ('1', 'true')
        worksheet = xml(names[selected], 'worksheet')
        try:
            result = _read_rows(worksheet, shared, formats, epoch1904, flags, proof=proof)
            warnings = [_LOAD_WARNINGS[i] for i in sorted(flags)]
        except ValueError as exc:
            if 0 not in flags or str(exc) not in (HEADERS, EMPTY, WIDTH, TOO_BIG, XLS_LIMIT):
                raise
            result = dict(columns=[], rows=[])
            warnings = [str(exc), '请改选其他工作表。']
        if sampled:
            result['sampled'] = True
        result.update(sheet=selected, sheets=list(names), warnings=warnings)
        return result


def load(path, sheet=''):
    """Read one local export, returning text only. Use sheets to select a visible tab."""
    if not isinstance(path, (str, Path)) or str(path).startswith(('\\\\', '//')):
        raise ValueError(_SIZE_ERR)
    if not _text(sheet, 200):
        raise ValueError(SHEET_ERR)
    file = Path(path)
    ext = file.suffix.lower()
    if ext not in ('.csv', '.tsv', '.json', '.xlsx'):
        raise ValueError(_SIZE_ERR)
    if sheet and ext != '.xlsx':
        raise ValueError(SHEET_ERR)
    try:
        info = file.stat()
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_FILE:
            raise ValueError(_SIZE_ERR)
        with file.open('rb') as source:
            data = source.read(MAX_FILE + 1)
    except (ValueError, OSError, OverflowError):
        raise ValueError(_SIZE_ERR) from None
    if not 0 < len(data) <= MAX_FILE:
        raise ValueError(_SIZE_ERR)
    if ext == '.xlsx':
        try:
            return _xlsx(data, sheet)
        except ValueError as exc:
            if str(exc) in (HEADERS, EMPTY, WIDTH, TOO_BIG, XLS_LIMIT, SHEET_ERR, ENCODING):
                raise
            raise ValueError(XLS_ERR) from None
        except (BadZipFile, ET.ParseError, RuntimeError, NotImplementedError, KeyError,
                OverflowError, OSError, EOFError, zlib.error, struct.error):
            raise ValueError(XLS_ERR) from None
    try:
        text = data.decode('utf-8-sig')
    except UnicodeError:
        raise ValueError(ENCODING) from None
    return _flat_json(text) if ext == '.json' else _delimited(text, '\t' if ext == '.tsv' else ',')

