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

## 反馈服务

先构建网页，在虚拟环境安装 `src/service/requirements.txt`，执行 `python tests/test_feedback.py`。浏览器联测另需 Python Playwright 和 Chrome，通过 `CHROME_FOR_TESTING` 指定浏览器路径，再执行 `python tests/feedback_browser.py`。测试使用临时密钥和本地空数据库。

部署时在服务目录放置本实例独有的 P-256 验签公钥 `owner.pub`（PEM）。对应的 PKCS#8 DER 私钥只交给管理者，禁止提交到仓库或上传至部署环境。管理页使用浏览器的 Web Crypto API 在本机签名。反馈内容依赖服务端既有的随机盐解密，部署时保留原有私密变量和数据库所在的持久卷。
