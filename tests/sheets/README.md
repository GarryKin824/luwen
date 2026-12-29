# 本地核表回归

在 `.` 运行

```powershell
py -3.12 -B -X utf8 tests/sheets/run.py
py -3.12 -B -X utf8 src/web/build.py
py -3.12 -B -X utf8 tests/sheets/test_local_ranges.py
```

测试需要 Node、`playwright-core` 和本机 Chromium。可用环境变量 `SHEET_CHROME` 指定浏览器。脚本在本目录生成合成文件，Python 核对预期，再交给断网的浏览器处理同一份字节，逐项对照表格、统计、警示和报错。若装有 openpyxl 和 XlsxWriter，各增加一份真实写表测试。临时文件在结束时清除。产品运行不需要上述测试依赖。

## 接口

- 浏览器使用 `await courseSheet.load(file, sheetName = '')` 和 `courseSheet.inspect(table, fields, options = {})`。
- Python 使用 `course_sheet.load(path, sheet='')` 和 `course_sheet.inspect(table, fields, options=None)`。
- `load` 仅供本地使用。返回的 `columns`、`rows`、`sheet`、`sheets`、`warnings` 中含有原表信息。表头和表名需按外部输入转义，原表不能拼入模型请求、分享内容或日志。
- Excel 默认打开首个可见表。若首表无数据或表头、宽度等不合要求，且另有可见表，保留 `sheets` 和警示，返回空行列，供使用者改选。明确选中无效表会直接报错。
- `preview(columns, fields)` 只按表头给出 `{fields}`，无须数据行，不产生计数。若多个建议字段同名，允许在预览中手动改选。正式核对仍会拒绝重复对应。
- `inspect` 只返回结构与统计。含用户指定字段名、所选列名和建议列名，不返回原始行、表名或文件名。列名也可能带隐私信息，对外交接时仍需检查。
- `options.targets` 可设为 `[{"column":"地区","values":["甲","乙"]},{"column":"层级","values":["一级","二级"]}]`。最多 4 列，每列 1 至 200 个目标，连同明确指定的每个年份最多 4096 个组合。实际值去首尾空格后精确匹配。`coverage` 中的 `expected`、`observed`、`complete` 分别统计目标组合、出现过的组合、有至少一条完整且唯一记录的组合。`missing` 和 `incomplete` 分别最多返回前 24 个组合的零基序号，按目标列顺序做笛卡尔积，指定起止年份时年份最后变化。未明确指定的列不参与组合核对。
- XLSX 仅对存在明确合并坐标、续行无独立值的纵向区域提供分组选择。`options.groups` 按从 1 开始的列号指定已确认的分组标识，禁止与数值要求重叠。来源表空白保持不变。单列的疑似尾注可用 `options.includeNotes` 再纳入。两项只用于本地文件。

示例配置

```json
{
  "fields": [
    {"name": "站点", "column": "site"},
    {"name": "读数", "column": "value", "unit": "mm"}
  ],
  "options": {
    "mapping": ["", "测量值"],
    "keys": ["site", "year"],
    "numeric": ["测量值"],
    "year": "year",
    "start": 2020,
    "end": 2024,
    "minimum": 10
  }
}
```

## 统计口径

| 项目 | 解释 |
| --- | --- |
| 字段 | 自动对应只接受目标 `column` 与表头逐字符相同的 `exact`。手选为 `mapped`。相似列或仅中文名相同为 `suggest`，缺列为 `missing`，未指定代码且没有建议为 `unspecified`。禁止多个字段指向同一列。 |
| 值 | 仅在选定范围内计数。已对应列有 `valid` 非缺失数、`missing` 缺失数、`numeric` 有限十进制数。未对应列三项置零，不能解读成已检验缺失率。 |
| 数值 | 只有 `options.numeric` 列出的实际列强制数值。支持普通或科学计数法，不自动换算百分号、千分位或单位。指定数值列中非缺失且非数值的单元格记入 `invalidNumeric`，对应行排除。 |
| 缺失 | 空白、仅隐藏字符、NA、N/A、NaN、NULL、#N/A、缺失、…、...、—、--、单独的小数点。代码若有业务含义请先重编码。 |
| 年份 | 选中年份列时仅接受四位年份。提供起止年份须成对且包含边界。先排除 `invalidYears` 和 `outside`，再核对范围内的字段和键。无指定区间时仅就观察到的最早至最晚年份计算间断。 |
| 主键 | 最多 4 列，以去除首尾空白后的字符串元组比较，保留前导零。含缺失或隐藏字符的行计入 `badKeys`。同一键出现多次，整组排除。`duplicateKeys` 是重复组数，`unique` 是仅出现一次的有效键数。 |
| 完整记录 | `completeRows` 是全部字段符合检查条件的行数。`complete` 再排除空键和重复键。未给出字段或有字段未对应时两者均为 null。无键时仅 `complete` 为 null，最低记录数也无法判定。最低记录数只检验数量。 |
| 年份断档 | `period` 是有效年份的实际跨度和年份数，`missingYears` 是未观测到的年份，`completeGaps` 是没有完整且键唯一记录的年份。该统计覆盖全表，不能证明每个对象都有平衡面板。 |

## 文件边界

- CSV、TSV、扁平同构对象数组 JSON 使用 UTF-8，可带 BOM。保留字符串、原始数字词形和前导零，不自动补齐短行。JSON 拒绝重复键、嵌套值和字段集合不一致的记录。
- XLSX 只读可见表的单元格原值。忽略样式占位空格，补齐省略的空单元格。支持共享与内联字符串、纯零补位、常见日期格式及 1900、1904 日期基准。公式及其缓存值、错误单元格和无效日期按缺失处理。不开启外链，不执行脚本或宏。自定义显示格式、单位与业务口径需对照原表。
- 文件上限 8 MiB。最多 100000 行、300 列、1800000 个数据格、160 个目标字段。表头和单元格上限分别为 200、32767 个 UTF-16 码元。拒绝空表头、重复表头、隐藏控制字符以及仅大小写、全半角或空白不同的易混淆表头。
- XLSX 限常规 ZIP 的存储和 deflate 压缩。目录最多 4096 项、1 MiB，最多 128 个可见工作表。单个读取的 XML 部件最多 16 MiB，累计 24 MiB，单表展开后的文本最多 24 Mi 个 UTF-16 码元。拒绝加密、路径越界、外部工作表、实体声明、损坏校验码和超限解压。

