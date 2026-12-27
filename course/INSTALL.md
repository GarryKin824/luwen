# 鹭问课程插件安装

这份说明供有本机操作能力的终端助手使用。只安装到用户指定的客户端，保留普通研究版和已有设置。安装与离线验收均无需模型密钥。若已解压安装包，从第二步开始。

## 1. 获取安装包

从同一个 GitHub 提交读取以下两个文件。可先查 `GarryKin824/research-database-catalog` 的 main 分支提交号，再把两个网址里的 `main` 换成该提交号。

- [下载课程插件 ZIP](https://raw.githubusercontent.com/GarryKin824/research-database-catalog/main/docs/course/luwen-course-plugin.zip)
- [核对 SHA-256](https://raw.githubusercontent.com/GarryKin824/research-database-catalog/main/docs/course/SHA256SUMS)

核对 ZIP 名称和摘要，检查压缩包内路径都在目标目录内。使用当前用户可写、安装后能保留的独立目录解压。遇到已有版本时先检查是否相同，避免覆盖本地修改。无需下载整个仓库。若网络无法访问 GitHub，用户可以在鹭问课程项目页点「安装课程插件」下载同一文件。

## 2. 选择客户端

阅读解压目录的 README.md。检查 Python 3.12 和 Node.js，推荐 Node.js 22.13 以上，包含 PDF 文字核对。在 Windows 下检查 `py -3.12 --version`，其他系统检查 `python3 --version`。进入 Windows 对应的 `windows` 或 macOS、Linux 对应的 `posix` 目录。只选当前宿主的安装方式。

- Codex 支持本地插件市场时，运行 `codex plugin marketplace add .` 和 `codex plugin add luwen-course@luwen-course-lab`，然后检查插件列表和实际安装版本。已有同名市场时复用并按宿主文档更新。
- Claude Code 可以先用 `claude --plugin-dir ./plugins/luwen-course` 启动一次会话。一次启动只对该会话生效。
- 其他支持标准输入输出 MCP 的终端，在其配置中添加名为 `luwen-course` 的服务。使用 `plugins/luwen-course/skills/research/scripts/mcp_server.py` 的绝对路径。Windows 启动命令为 `py`，依次传入 `-3.12`、`-B`、`-X`、`utf8` 和脚本路径。其他系统以 `python3` 替代 `py -3.12`。需要公开试读时再加 `--allow-public-data`。支持 Skill 的宿主可同时加载同目录上一级的 `SKILL.md`。

## 3. 离线验收

在已安装的客户端或其实际 MCP 进程上执行初始化和工具列表检查，确认有 `luwen_course_proof` 和 `luwen_course_trial`。用下面的虚构清单做预览，将整个对象转为 JSON 字符串作为 `proposal_json`。

```json
{"needs":["每期读数"],"checks":[{"source":"练习表","covers":["每期读数"],"values":["reading"],"numbers":["reading"],"keys":["id","period"]}]}
```

在 `luwen_course_trial` 使用同一份清单，传入 `confirmed_urls=[]`。确认返回零份联网回执，无需连接模型或下载公开数据。若宿主需要重新启动会话，请区分已安装、独立服务验收和当前会话已能调用三种状态。

用用户的语言报告安装位置、版本、已核验的功能和必要的重启步骤。第一次使用时先按学生的原问题设计方案，再检查需求、原表、字段、可用行与分工。试读前核对要访问的具体公开地址。
