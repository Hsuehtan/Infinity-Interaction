<img align="right" src="InfiniteInteraction/public/logo.png" alt="Infinite Interaction" width="80">

# Infinite Interaction

**把一段视频剪成一个能玩的故事。** 在浏览器里编排场景、剪辑画面和声音，再让观众的选择决定下一幕。你可以用它制作互动短片、分支游戏或带练习的教学视频。

[本地启动](#本地启动) · [制作第一个作品](#制作第一个作品) · [发布与离线播放](#发布与离线播放) · [创作技能](skills/README.md) · [开发指南](#开发指南)

## 从一个选择开始

在《深夜电台》里，观众听到一声呼叫。视频在第 1 秒停下，等待观众决定是否回应。

```mermaid
flowchart LR
    A["深夜电台"] --> B{"要回应呼叫吗？"}
    B -->|回复呼叫| C["恢复联络 · 响起提示音"]
    B -->|切断信号| D["归于静默 · 保持安静"]
```

- **故事画布**用场景和连线展示剧情。给每个选项指定去向，就能让同一个开场通往不同结局。
- **场景剪辑**把视频、图片、音频和互动放在同一条时间线上。除了选择，还可以设计长按、拖放和限时操作。
- **试玩**可以从当前场景开始，也可以从头走完整条分支，检查跳转、计分和成就。

## 本地启动

准备好 Git、Node.js（推荐 24.x）、npm 和支持 `--wait` 的 Docker Compose v2。以下命令适用于 macOS 或 Linux 的 Bash 和 Zsh。

### 1. 安装依赖并初始化服务

```bash
git clone https://github.com/Hsuehtan/Infinity-Interaction.git
cd Infinity-Interaction/InfiniteInteraction
npm ci
cp -n .env.example .env.local
docker compose up -d --wait postgres storage
npm run db:migrate
```

[本地配置](InfiniteInteraction/.env.example)与 [Docker Compose](InfiniteInteraction/compose.yaml) 配套使用。PostgreSQL 保存项目数据，Garage 存放媒体文件。它们分别监听本机的 `55432` 和 `53900` 端口。示例凭据仅供本机开发。

### 2. 创建本地账号

首次运行时，为 `creator` 设置一个 12 至 256 个字符的密码。输入时终端不会显示密码。

```bash
(
  printf '请设置 creator 的登录密码 '
  IFS= read -rs INITIAL_PASSWORD
  printf '\n'
  INITIAL_PASSWORD="$INITIAL_PASSWORD" npm run user:create -- creator
)
```

### 3. 打开工作台

```bash
npm run dev
```

访问 [http://127.0.0.1:3100](http://127.0.0.1:3100)，用 `creator` 和刚设置的密码登录。开发命令会同时启动网页、素材核验和生成任务处理进程。默认配置关闭付费生成，使用自己的素材即可完成创作。

下次启动时，确认两个容器正在运行，再执行 `npm run dev` 即可。后续命令均在 `InfiniteInteraction/` 目录下执行。

## 制作第一个作品

用仓库里的[三份测试素材](InfiniteInteraction/__tests__/fixtures/media/)复现上面的分支。视频和图片用作占位画面，两个结局用声音区分。

1. **准备素材。** 新建项目「深夜电台」，进入「素材」→「上传素材」，选取 `test-motion.mp4`、`test-purple.png` 和 `test-tone.wav`，等它们显示为「可使用」。
2. **搭建场景。** 在「故事」画布创建开始场景，再新增「恢复联络」和「归于静默」两个场景。在它们各自的「场景资料」中将类型改为「结局」并保存。
3. **放入素材。** 在「场景剪辑」里把视频放入开始场景，给两个结局都加上图片，只给「恢复联络」加上提示音。
4. **设置选择。** 回到开始场景的时间线，将播放头移到第 1 秒，点击「交互」→「选择」。把两个选项改为「回复呼叫」和「切断信号」，在各自的「选这项后」中分别指定「恢复联络」和「归于静默」。
5. **验证两条路线。** 进入「试玩」→「从头试玩」，先选「回复呼叫」，确认图片出现时能听到提示音。再从头试玩，选「切断信号」，这次应看到同一张图，听不到提示音。

## 发布与离线播放

保持工作台运行，另开终端启动发布进程。

```bash
npm run worker:publish
```

进入「发布」，依次选择「固定当前版本」和「发布此版本」。状态变为「已发布」后，可以打开播放链接或选择「下载离线播放包」。后续编辑不会改动已发布的版本。

本机的 `127.0.0.1` 链接只能在当前设备打开。要让其他人在线访问，需要将服务部署到他们可访问的地址。

## 扩展创作方式

- **AI 工坊**可按需生成图片和视频。接入前请阅读[模型配置说明](docs/specs/08-model-source-modes.md)，按供应商要求配置服务端凭据、预算和任务开关。
- **外部 Agent** 可通过 MCP V2 连接工作台。在 `.env.local` 中启用 `MCP_ENABLED=true` 和 `MCP_V2_ENABLED=true`，用 `openssl rand -hex 32` 生成独立的 `MCP_PREFLIGHT_SIGNING_KEY`，然后重启服务。在「外部 Agent」→「新建连接」获取仅显示一次的令牌，按[连接指南](skills/ii-mcp-ops/references/connection.md)将它存入客户端的安全存储。
- **[创作技能](skills/README.md)** 覆盖互动游戏、教育视频和 VibeMotion 制作流程，可按需要选用剧本设计、分镜、视频制作或工程装配等工具。

## 开发指南

工作台使用 Next.js、React 和 TypeScript。可从[应用源码](InfiniteInteraction/)、[架构与数据契约](docs/specs/03-architecture-and-contracts.md)及[互动组件 SDK](InfiniteInteraction/component-sdk/README.md)开始阅读。

运行检查前先生成 IPC 契约文件。开发服务器与构建命令共用 `.next`，执行 `npm run build` 前请先停止开发服务器。

```bash
node scripts/build-ipc-contract.js
npm run typecheck
npm run lint
npm run test:run
npm run build
```

## 致谢与许可

Infinite Interaction 基于 OpenFMV 的 NodeTimeline v2 和共享播放器开发。感谢 OpenFMV 贡献者，原始版权声明见 [MIT 许可证](InfiniteInteraction/LICENSE)。
