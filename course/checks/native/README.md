# 原生课程工具离线回归

在 `.` 下运行。测试数据为临时构造的无身份记录，仅验证实现和协议，独立于正式课程作业对照。

```powershell
py -3.12 -B -X utf8 checks/native/test_native_course.py
py -3.12 -B -X utf8 checks/native/check_parity.py
```

第一个脚本用标准库运行原生工具及命令行，用测试环境的官方 MCP SDK 启动 stdio 子进程。若该解释器没有 SDK，会明确跳过协议项。产品运行无需 SDK。第二个脚本由 Node.js 在本地直接执行网页课程模块，比对来源、字段、样本证据、排期和条款结果。

复验解压后的完整插件时设置 `LUWEN_TEST_SKILL` 为插件目录下 `skills/research` 的绝对路径，再运行相同测试。Windows 和其他平台各自使用相应目录。测试子进程禁用字节码写入，临时表和配置只在测试目录中创建及清理。
