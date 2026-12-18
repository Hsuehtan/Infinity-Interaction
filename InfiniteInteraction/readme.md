# Infinite Interaction · 应用开发

[中文首页](../README.md) · [English](../README.en.md) · [功能截图](../README.md#故事画布) · [开发指南](../docs/guides/getting-started.md#开发指南)

本目录包含浏览器工作台、服务端、后台任务和播放器。创作者可以用上传的素材编排故事、剪辑场景、设置互动并试玩。AI 工坊及外部 Agent 需要额外配置。可先浏览[功能截图](../README.md)或阅读[入门指南](../docs/guides/getting-started.md)。

## 本机运行

首次安装、数据库迁移与创建本地账号请按[本地启动](../docs/guides/getting-started.md#本地启动)操作。已在此目录时，直接从 `npm ci` 开始。此处的命令都在 `InfiniteInteraction/` 下执行。

```sh
docker compose up -d --wait postgres storage
npm run dev
```

打开 [本地工作台](http://127.0.0.1:3100)。`npm run dev` 会启动网页、素材核验和生成任务处理进程。发布作品时另开终端运行 `npm run worker:publish`，详见[发布与离线播放](../docs/guides/getting-started.md#发布与离线播放)。

示例配置仅供本机开发。外部部署需要独立的私有数据库、对象存储、HTTPS 和服务凭据。

已有浏览器验收账号只属于隔离开发环境，不是生产初始管理员。不得把验收账号或其密码用于公网部署。

## 检查

```sh
node scripts/build-ipc-contract.js
npm run typecheck
npm run lint
npm run test:run
npm run test:integration
npm run build
```

`test:integration` 使用 `.env.local` 的 PostgreSQL，按随机测试账号创建数据，只清理这些账号的数据。禁止对未经授权的现有生产库运行。`node --env-file=.env.local --import tsx scripts/verify-http.ts` 在预览服务运行时验证真实 HTTP 权限边界。

## 外部 Agent MCP

外部 MCP 默认关闭。请按[入门指南的服务端配置](../docs/guides/getting-started.md#扩展创作方式)启用 MCP V2，再按[客户端连接指南](../skills/ii-mcp-ops/references/connection.md)新建连接。服务地址为 `${APP_ORIGIN}/api/mcp/v2`。令牌只显示一次，请保存在客户端的安全存储中。

如需连接 MCP V2，请使用上述连接指南中的 Codex 配置。下方本机辅助脚本连接的是早期的 `/api/mcp` 端点，仅用于该接口的单独联调。

```sh
zsh scripts/mcp-codex-connect.zsh
```

脚本通过 `--no-daemon` 独立启动 CLI，让当前终端的 Token 和本地代理例外传入 MCP 客户端；`0.162.0-alpha.2` 默认复用的后台服务可能没有这些环境变量。Token 仅保留在本次进程环境中。启动后读取实际账号与项目列表；也可添加 `--verify` 做一次性只读验证。该方式不会把 Token 配置给已有桌面会话。

需要验证早期接口和本机客户端时，可按需执行以下检查。

```sh
npm run build
npm run test:mcp-http
npm run test:mcp-codex-agent
```

`test:mcp-codex-agent` 使用本机 Codex CLI 和一次性账号/Token：Agent 经 MCP 创建 pending 提案，第二轮直接执行并回读项目，全程不创建网页登录会话或批准记录，随后清理全部测试数据。它会消耗本机 Codex 账号用量；只在需要真实 Agent 联调时运行。

接口定义见 [MCP V2 规格](../docs/specs/15-external-agent-mcp-api-v2.md)与[互动创作接口](../docs/specs/19-mcp-game-creation-api.md)。公网部署时应使用 HTTPS，确保 `APP_ORIGIN` 与反向代理对外提供的源一致。

dev/build 不同时运行，两者共用 `.next`。原生来源的本机文件/CLI API 没有加入活动路由。`__tests__/legacy/localAssetRoute.test.ts` 仅保留历史测试源码，不再算 SaaS 通过证据。其余原生回归可通过上述测试命令执行。

## 数据与复用

PostgreSQL 是项目真源；浏览器仅保存编辑会话偏好。媒体进入私有 S3，读取经过权限校验并支持 Range。开发使用 Garage v2.3.0 独立单节点容器和持久卷，仅映射本机 53900 端口，不能直接作为生产部署。新应用独立复制 OpenFMV 的 NodeTimeline v2、媒体编辑命令、节点预览与共享播放器，不引用原目录的运行时或可写依赖。MIT 原始许可证见 LICENSE。

媒体默认限制为单文件 100 MiB、音视频 600 秒（MEDIA_MAX_BYTES / MEDIA_MAX_SECONDS）。服务端检查真实格式、编码、尺寸、时长并完整解码。支持 H.264 MP4、VP8/VP9 WebM、PNG/JPEG/WebP 及受支持编码的 MP3/WAV/M4A/Ogg。FFPROBE_PATH / FFMPEG_PATH 可指定部署维护的二进制。当前有大小、超时、线程、协议和单次内存分配限制；生产仍须配置进程级 CPU/内存/磁盘隔离与对象清理。测试素材位于 __tests__/fixtures/media，均在本地合成。

数据库迁移位于 db/migrations，版本校验和保存于 schema_migrations。项目保存通过 commands 表记录的事务执行。原目录保护门禁已于 2026-10-07 退役；`npm run verify:protected` 仅报告 retired，不扫描目录、不代表完整性检查通过。旧 protected-folders.json 随 P2 资料收入归档，不再是当前门禁输入。

用户已授权删除 `__tests__/integration/projectImport.test.ts` 中依赖 OpenFMV 雨夜来电 ZIP 的单条测试及专用 import；另外四条导入测试原文保留，不迁移样本、不新增夹具。旧测试版本收入归档 meta/changes，旧样本收入 payload/OpenFMV。废弃的 Electron main 声明也已移除；正式 Web 启动脚本、MIT 许可证及来源声明不变。
