# 安装鹭问

适用于能操作终端的 AI 助手。只处理当前客户端，沿用它的模型，无需向用户索取密钥。

1. 确认客户端与 Python 3.12 或更高版本。试读公开资料需 Node.js 20 或更高版本。若客户端仅支持网页聊天，请提供[网页版](https://garrykin-luwen.ms.show/)。
2. 下载[安装脚本](https://raw.githubusercontent.com/GarryKin824/research-database-catalog/v3.0.2/src/install.py)到临时目录，先核对 SHA-256，再执行。脚本会从[同版发布页](https://github.com/GarryKin824/research-database-catalog/releases/tag/v3.0.2)下载并校验安装包。已有同名配置冲突时，保留原配置并说明冲突位置。
3. 用下表中对应的参数运行 `python install.py`。Windows 可用 `py -3.12 -X utf8 install.py`，macOS 或 Linux 可用 `python3 install.py`。

| 当前客户端 | 参数 |
| --- | --- |
| Codex、Claude Code | `--client codex` 或 `--client claude` |
| AGY、Gemini CLI、OpenCode | `--client agy`、`--client gemini` 或 `--client opencode` |
| 其他支持 Skill 的客户端 | `--client skill --skills-dir "<客户端实际读取的技能目录绝对路径>"` |
| 仅支持 MCP 的客户端 | `--client mcp`，将输出中的 `luwen` 项合并进该客户端的 stdio 配置，保留其他条目 |

安装脚本 SHA-256

```text
e4e0090698be4214b7a19de4468fd6d91c9ae1c45d1bb0713bf82e005ccebec4
```

脚本会试查厦门岛内外常住人口，应返回 2010 至 2025 年共 16 行。确认客户端已识别插件或技能，向用户报告试查结果、安装目录和是否需要重新打开会话。只通过了脚本自检时，标明客户端识别情况待确认。

[手动安装与使用](docs/plugin.md)
