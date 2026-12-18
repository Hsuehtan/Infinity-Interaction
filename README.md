<h1 align="center"><img src="docs/showcase/banner.png" alt="Infinite Interaction · 让观众决定下一幕" width="100%"></h1>

[English](README.en.md) · **简体中文**　｜　[先试一题](docs/showcase/try.md) · [下载 41 秒演示](docs/showcase/workbench.mp4?raw=true) · [完整作品](#试玩作品) · [本地启动](#本地启动) · [创作技能](skills/README.md)

**Infinite Interaction** 是一款浏览器互动视频编辑器。在故事画布连接场景，在时间线上设置选择、点击、长按或拖放，让观众决定剧情走向。用自己的视频就能完成剪辑、试玩和发布，AI 工坊与外部 Agent 可按需接入。

> **开发状态**　当前提供源码自托管和离线作品示例。示例已用桌面 Chrome 验证。移动设备实测和弱网验收仍在进行，仓库中的示例配置仅供本机开发。

## 试玩作品

[先在 GitHub 做一道互动题](docs/showcase/try.md)，或下载下面任一作品。完整解压 ZIP，保留文件夹结构，用桌面 Chrome 打开其中的 `index.html`，点击「开始体验」。无需安装编辑器、注册账号或配置模型。

| 《三号声筒》 · 互动游戏 | 《两段彩带一共多长？》 · 数学微课 |
| :---: | :---: |
| <img src="docs/showcase/sound.jpg" alt="在旧照片和试音之间选择第一条线索" width="212"> | <img src="docs/showcase/ribbon.jpg" alt="比较两条彩带，选择拼接后的总长" width="212"> |
| 闭馆前，你会先看合照，还是先听试音？沿着线索寻找声筒，试试在最后四秒出手或等待。 | 把两段彩带首尾相接。不同的答案会带你回到刻度、重新数格，或进入下一道题。 |
| **6 个场景 · 2 个结局**<br>[下载游戏](docs/showcase/sound.zip?raw=true) · [读分镜](skills/ii-vibemotion-production/assets/sound-cabinet/storyboard.md) | **8 个场景 · 6 处选择**<br>[下载微课](docs/showcase/ribbon.zip?raw=true) · [读教案](skills/ii-edu-director/references/ribbon.md) |

## 从画布到试玩

在《给放学的小街办一场画展》里，观众依次给天空、店面和灯光配色。上一幕的选择会保留在下一幕里。下面是实际试玩片段。

[![依次选定天空、店面和灯光的颜色](docs/showcase/choices.gif)](docs/showcase/workbench.mp4?raw=true)

[下载完整演示 · 41 秒 · 1080p · 中英文字幕](docs/showcase/workbench.mp4?raw=true)　录屏使用演示数据，最后停在发布检查。未发起付费生成或公开发布。

| [故事画布](docs/showcase/canvas.jpg) · 展开分组，检查场景连线 | [场景剪辑](docs/showcase/editor.jpg) · 给每个选项指定去向 |
| --- | --- |
| ![故事画布](docs/showcase/canvas.jpg) | ![场景剪辑](docs/showcase/editor.jpg) |
| **素材库** · 查看作品中的画面与声音 | **候选对比** · 替换前先看画面差异 |
| ![素材库](docs/showcase/assets.jpg) | ![对比素材](docs/showcase/compare.jpg) |
| **试玩检查** · 从当前场景或故事开头进入 | **发布检查** · 核对草稿和已固定的版本 |
| ![试玩检查](docs/showcase/preview.jpg) | ![发布检查](docs/showcase/publish.jpg) |

## 本地启动

准备好 Git、Node.js（推荐 24.x）、npm 和支持 `--wait` 的 Docker Compose v2。以下命令适用于 macOS 或 Linux 下的 Bash 和 Zsh。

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

再次启动同一版本时，确认两个容器正在运行，再在 `InfiniteInteraction/` 下执行 `npm run dev`。后续命令也在此目录执行。

## 制作第一个作品

用仓库里的[三份测试素材](InfiniteInteraction/__tests__/fixtures/media/)制作《深夜电台》。视频在第 1 秒暂停，让观众决定是否回应呼叫。视频和图片用作占位画面，两个结局用声音区分。

```mermaid
flowchart LR
    A["深夜电台"] --> B{"要回应呼叫吗？"}
    B -->|回复呼叫| C["恢复联络 · 响起提示音"]
    B -->|切断信号| D["归于静默 · 保持安静"]
```

1. **准备素材。** 新建项目「深夜电台」，进入「素材库」→「上传素材」，选取 `test-motion.mp4`、`test-purple.png` 和 `test-tone.wav`，等它们显示为「可使用」。
2. **搭建场景。** 在「故事画布」创建开始场景，再新增「恢复联络」和「归于静默」两个场景。在它们各自的「场景资料」中将类型改为「结局」并保存。
3. **放入素材。** 在「场景剪辑」里把视频放入开始场景，给两个结局都加上图片，只给「恢复联络」加上提示音。
4. **设置选择。** 回到开始场景的时间线，将播放头移到第 1 秒，点击「交互」→「选择」。把两个选项改为「回复呼叫」和「切断信号」，在各自的「选这项后」中分别指定「恢复联络」和「归于静默」。
5. **验证两条路线。** 进入「试玩」→「从头试玩」，先选「回复呼叫」，确认图片出现时能听到提示音。再从头试玩，选「切断信号」，这次应看到同一张图，听不到提示音。

## 发布与离线播放

保持工作台运行，另开终端启动发布进程。

```bash
npm run worker:publish
```

进入「发布」，依次选择「固定当前版本」和「发布此版本」。确认分享范围后，等待状态变为「已发布」，再打开播放链接或选择「下载离线播放包」。可访问该服务且持有链接的人都能观看。后续编辑不会改动已发布的版本。

本机的 `127.0.0.1` 链接只能在当前设备打开。要让其他人在线访问，需要将服务部署到他们可访问的地址。

## 扩展创作方式

- **AI 工坊**可按需生成图片和视频。接入前请阅读[模型配置说明](docs/specs/08-model-source-modes.md)，按供应商要求配置服务端凭据、预算和任务开关。
- **外部 Agent** 可通过 MCP V2 连接工作台。在 `.env.local` 中启用 `MCP_ENABLED=true` 和 `MCP_V2_ENABLED=true`，用 `openssl rand -hex 32` 生成独立的 `MCP_PREFLIGHT_SIGNING_KEY`，然后重启服务。在「外部 Agent」→「新建连接」获取仅显示一次的令牌，按[连接指南](skills/ii-mcp-ops/references/connection.md)将它存入客户端的安全存储。
- **[18 个创作技能](skills/README.md)** 覆盖互动游戏、教育视频和 VibeMotion 制作流程，可按需要选用剧本设计、分镜、视频制作或工程装配等工具。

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

Infinite Interaction 沿用 OpenFMV 的 NodeTimeline v2 和共享播放器。感谢 OpenFMV 贡献者。请参阅[原始 MIT 许可证](InfiniteInteraction/LICENSE)和[代码、品牌及示例素材的许可说明](LICENSING.md)。
