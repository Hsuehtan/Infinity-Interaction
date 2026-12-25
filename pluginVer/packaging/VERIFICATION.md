# 本地安装与宿主复验

在 macOS 26.5 arm64 上将本地版源码、运行时、说明和示例复制到独立测试目录，再构建并测试。未安装到日常 Codex 目录。此记录针对安装机制和签名不变的运行时。每次作品或脚本变更后应以最新压缩包重新运行以下步骤。

在 pluginVer 目录执行

```sh
./build.sh
./packaging/test.sh
node packaging/check-host.mjs
codesign --verify --strict --verbose=2 dist/II-Local/payload/bin/node
otool -L dist/II-Local/payload/bin/node
(cd dist && shasum -a 256 -c ii-local-studio-macos-arm64.zip.sha256)
```

- 安装器以 macOS 系统命令和随包程序工作。测试脚本将搜索路径限定到系统目录，用中文临时 HOME 解压 ZIP、执行安装、从已安装位置预检工程，返回可玩。二次安装保留旧版。移除后两份备份及单独存放的工程都在。未接管同名非本包目录。篡改 SKILL.md 后校验拒绝安装。
- [宿主探测脚本](check-host.mjs)另建空目录及隔离 HOME、CODEX_HOME，运行真实 Codex App Server 的 initialize 和 skills/list，核对 Skill 名、路径和启用状态。没有创建模型对话、申请登录或调用生成接口。开发探测需要 Codex CLI，用户安装无需自行运行验证脚本。实际返回如下。

```json
{"cli":"codex-cli 0.180.0-alpha.5.1","name":"ii-local-studio","enabled":true,"scope":"user","isolated":true}
```

- 运行时来源和哈希见 [NOTICE](NOTICE.md)。随包 Node 的原始签名在系统环境验证通过，证书主体为 OpenAI OpCo, LLC，TeamIdentifier 为 2DC432GLL2。依赖仅 CoreFoundation、Security、libc++、libSystem。在受限沙箱内 codesign 可能无法访问签名校验服务，实际以系统环境验证为准。
- 安装器及整包未另行签名公证。此记录不覆盖干净设备的 Gatekeeper、重启系统、真实用户审批、生产分发或全量离线移机测试。
