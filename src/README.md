# 从源码运行

在仓库根目录使用 Python 3.12 和 Node.js 22.13 或更新版本。

```sh
python -B src/build.py
node --test tests/evidence/*.cjs tests/web/coverage.cjs tests/web/handoff.cjs
python -B tests/native/test_native_course.py
```

构建后打开 `dist/index.html`。`dist/site` 供静态托管，`dist/*.zip` 为独立安装包。构建 Windows 免安装版需要 Go 1.23 或更新版本，命令为 `python -B src/build.py --windows`。发布时按 `dist/SHA256SUMS` 检查安装包与安装器中的校验值。

| 目录 | 内容 |
| --- | --- |
| [web](web) | 网页、浏览器扩展和数据核验逻辑 |
| [skill](skill) | 资料目录、字段依据、命令行与 MCP 服务 |
| [packaging](packaging) | 将网页和插件使用的同一套试读规则打包 |
| [campus](campus) | Windows 校园连接和手机配对 |
| [service](service) | 共享试用的服务端入口和限次逻辑 |

本地浏览和个人模型不依赖共享服务。共享服务仅接受指定网页的请求。构建时会生成服务端提示文件。部署端使用私密环境变量，代码和静态安装包中不得填写服务密钥。
