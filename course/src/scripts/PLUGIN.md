# 鹭问 · 课程与竞赛

用自己的 AI 制定研究方案，按实际的字段、样本和限制决定怎样做。适用于要自己找资料的课程项目、大创和比赛。没有内置密钥，模型用量由所选客户端承担。

只想核对出处时，可说“只查公开资料，核对原表和字段，标出还没核实的范围”。这个流程不需要先生成项目方案。

## 让终端助手帮你安装

在解压后的文件夹里打开终端助手，或附上这个目录的路径。可直接发下面这句话。

> 阅读本目录 README.md，给当前客户端安装并验收鹭问课程插件，保留原版。检查 Python 3.12 和 Node.js，先用虚构作业验证 luwen_course_proof 可生成并预览核验清单，再用空的 confirmed_urls 测试 luwen_course_trial。不要发送密钥、私人文件或访问外部数据。完成后告诉我如何启用。

新会话只启用一份同名工具。可以这样开始。

> 我们有四个人、两周时间。请先按下面的任务独立设计方案，再用鹭问查找决定方案成败的原始资料。试读前列出公开地址。核对实际字段、样本范围、能否合并，最后告诉每个人第一步做什么，以及拿不到数据时如何调整。

## 手动安装

Windows 进入解压后的 `windows`，macOS 和 Linux 进入 `posix`。使用 Python 3.12，跨源试读还需 Node.js 20 或更新版本。PDF 推荐 Node.js 22.13 或更新版本。两个运行时均从本机命令行查找，PDF.js 随包附带，无须 npm 安装。

在有插件市场命令的 Codex 终端，进入所选系统目录后使用下列命令。

```sh
codex plugin marketplace add .
codex plugin add luwen-course@luwen-course-lab
```

在 Claude Code 中可用一次性会话。

```sh
claude --plugin-dir ./plugins/luwen-course
```

其他支持 stdio MCP 的客户端可指定 `plugins/luwen-course/skills/research/scripts/mcp_server.py` 的绝对路径为脚本参数，用 Windows 的 `py -3.12 -B -X utf8` 或其他平台的 `python3 -B -X utf8` 启动。需要开放匿名试读时再加参数 `--allow-public-data`。建议同时加载 `skills/research/SKILL.md`。

启用后，给助手一份去掉个人信息的作业说明。人数、可用天数和汇报时长按实际情况填写，未确定的可以省略。助手先按题目独立拟稿，再核对评分要求、材料来源、实际字段和每人交付。中途想换方向，可以直接追加要求，请它保留已定的分工和材料。

网页导出的课程交接可交给插件继续，保留修改过的任务和备选。若只需本地核对，进入 `plugins/luwen-course/skills/research`，使用下列命令，无需接入模型。

```sh
py -3.12 -B -X utf8 scripts/course.py --plan "鹭问-课程交接.json"
```

课程工具在本机只读核对，保留旧版的课程交接和两表检查。不要把个人信息、私有数据或 Key 发到模型对话里。CSV、TSV、JSON、XLSX 的本地检查方法见 `skills/research/references/course.md`。

## 可用范围

插件用当前助手设计方案。宿主支持并获准联网时可查原始资料。访问公开网址前先核对具体地址，工具只发匿名 GET，XLSX 直链最多 24 MB，其他地址最多 8 MiB。单张 CSV 或 TSV 的 ZIP 解压后最多 48 MiB，最多扫描 100 万行、1250 万格。范围内仍超过行数或单元格上限时，按实际读到的部分核对。较大工作表只试读开头 2 MiB 内至多 1000 个完整行，保留原行号，样本内的唯一性不代表全表唯一，不自动跟随跳转。非常用站点上的公开数据文件默认不选，需核对完整地址并单独同意。插件安装配置已包含试读工具。手工启动时去掉 `--allow-public-data` 即关闭联网试读。若宿主或本地网络限制外部访问，仍可离线核目录。PDF 页码按文件实际顺序，只有文本层才可定位。扫描件请手动核对。
