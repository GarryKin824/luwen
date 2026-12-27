# 鹭问课程与项目

[插件安装说明](INSTALL.md)

把作业说明和研究想法交给自己的模型。先看原方案，再按各项任务核对材料、字段、筛选和实际可用的样本。只想核对已有数据库时，直接用「只查资料」。人数、天数和汇报时长都可留空。

## 从源码构建

在解压目录下，使用 Python 3.12 构建网页、MV3 扩展和原生插件。构建不需要网络。成品在 dist。源码授权见 src/LICENSE。网页入口和插件共用 src/.agents/skills/research-database-catalog/assets 下的课程提示和字段资料。

```powershell
py -3.12 -B -X utf8 make_lab.py
py -3.12 -B -X utf8 checks/test_failure_audit.py
py -3.12 -B -X utf8 checks/native/test_native_course.py
py -3.12 -B -X utf8 checks/native/check_parity.py
py -3.12 -B -X utf8 checks/sheets/run.py
py -3.12 -B -X utf8 checks/headers/run.py
node --test checks/evidence/pilot.cjs
node checks/browser.cjs
```

完整测试还需 Node、playwright-core、Chrome 或设置 SHEET_CHROME。原生 stdio 测试使用 MCP Python SDK，缺少时跳过该项。详见 checks/native、checks/sheets。浏览器脚本只使用模拟回复，不能代替真实模型对照。评估材料与程序分开保管。

## 每次版本比较

先封存一组新作业及评分标准，记下模型、思考强度、请求上限和输入。对比简短直问、同一首稿普通追问和各次交付。评审先看匿名答卷，再对照模型原始输出、页面与交接文件。不要用已有题目优化后再把它当成独立验收。

将逐项结果存为 UTF-8 JSON。各阶段的位数须与 criteria 相同。reference 为参照，draft 为当前步骤之前，shown 为实际呈现。原始模型输出 model 和交接 shared 未经独立判分时留空或填问号。review 以从 1 开始的条目编号记录核查结论。分数只提示要查的位置。

```json
[{"id":"sample","criteria":["方法可执行","分工完整"],"reference":"11","draft":"11","shown":"01","model":"01","shared":"??","review":{"1":"原始复核把必做方法改成备选。展示与原文一致。"}}]
```

```powershell
py -3.12 -B -X utf8 checks/failure_audit.py grades.json --out findings.json --gate
```

存在未记录原因的退步或漏项时返回 2。代码只检查记录是否存在，归因依据与是否修复仍需独立核对。每个版本应另报新增错误、漏补、补对、调用、用时和材料实测。
