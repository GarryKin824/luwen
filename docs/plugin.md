# 鹭问插件

在支持终端的 AI 工具中，直接发送以下指令即可。

```text
请阅读 https://raw.githubusercontent.com/GarryKin824/research-database-catalog/main/INSTALL.md ，在当前环境安装鹭问并完成试用验证。
```

插件使用当前 AI 助手的模型。无需提供鹭问的共享密钥。

## 手动安装

先安装 Python 3.12 或更新版本。要试读公开资料，还需要 Node.js 20 或更新版本。处理 PDF 建议使用 Node.js 22.13 或更新版本。

在 [Releases](https://github.com/GarryKin824/research-database-catalog/releases/latest) 下载 `luwen-agent.zip`。解压到准备保留的目录，Windows 进入 `luwen-agent/windows`，macOS 和 Linux 进入 `luwen-agent/posix`。

Codex 用户运行

```sh
codex plugin marketplace add .
codex plugin add luwen@luwen-research
```

Claude Code 用户运行

```sh
claude plugin marketplace add ./
claude plugin install luwen@luwen-research
```

其他支持 Skill 或 MCP 的工具，可下载 `luwen-skill.zip`。将 `research-database-catalog` 整个文件夹导入客户端的技能目录。使用本地 stdio MCP 时，以 Python 3.12 启动该文件夹下的 `scripts/mcp_server.py`。默认只查本机资料。允许试读公开网址时在脚本名后添加 `--allow-public-data`。

## 验证

重开会话，让助手按年份列出厦门岛内外常住人口，再查看来源与单位。需要检查一份作业时，先说明目标和限制，再让助手检查所需原表和字段，确认能取得的年份、可用记录和缺口。只有核对过的公开地址才用于试读。
