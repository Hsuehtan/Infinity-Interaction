<h1 align="center"><img src="docs/showcase/banner.png" alt="Infinite Interaction · 让观众决定下一幕 · 《顺路》的故事画布与分支" width="100%"></h1>

**简体中文** · [English](README.en.md)　｜　[试玩作品](#试玩作品) · [故事画布](#故事画布) · [场景剪辑](#场景剪辑) · [素材库](#素材库) · [设定](#设定) · [互动玩法](#互动玩法) · [AI Agent](#用-ai-agent-创作) · [创作 Skill](#创作-skill-套件)

**Infinite Interaction** 是一款在浏览器里创作互动视频的编辑器。把镜头连成故事，在时间线上放入互动，让观众亲手找到下一幕的线索。

<div style="display:grid;grid-template-columns:minmax(0,1fr)">
  <a style="grid-area:1/1;line-height:0" href="docs/showcase/Infinite-Interaction-Shunlu.mp4">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/showcase/product-tour.jpg">
      <img src="docs/showcase/product-tour.webp" width="100%" alt="36 秒产品演示，从《顺路》的画布连线、场景剪辑到双屏比对">
    </picture>
  </a>
  <video style="grid-area:1/1" src="docs/showcase/Infinite-Interaction-Shunlu.mp4" width="100%" autoplay muted loop playsinline controls aria-label="Infinite Interaction 产品演示"></video>
</div>

36 秒产品演示 · [有声版 MP4（1080p，60 帧）](docs/showcase/Infinite-Interaction-Shunlu.mp4) · [本地启动编辑器](docs/guides/getting-started.md#本地启动)

## 试玩作品

### 《顺路》

清晨 8 点 12 分，喂食器拍下了一只白猫。拉开画幅，你会发现门边还有一个人。再翻出一张被裁过的聊天截图，看看那句「顺路」前后，究竟说了什么。

![《顺路》试玩画面，依次为拖动喂食器录像、搜索聊天记录、对照两段监控](docs/showcase/shunlu-scenes.jpg)

**[下载《顺路》离线试玩包](docs/showcase/shunlu.zip)**　约 87 MiB · 中文 · 无需登录

解压后，在含有 `start.py` 的目录打开终端，运行 `python3 start.py`，Windows 可用 `py -3 start.py`。需要 Python 3，推荐用桌面版 Chrome。点击「开始游戏」，选择 **快速调查**（约 2 分钟）或 **三集连看**（约 15 分钟）。两种模式共用一部作品，时长不含操作时间。

> 试玩包基于《顺路》第 7 版。场景、分支和互动已通过 MCP 装配到工程。独立封面、回车搜索、鼠标滚轮和搜索词回显由试玩包额外提供。

## 故事画布

《顺路》用 11 个场景和 12 条连线组织两种观看路线。沿上方的「快速调查」往右看，标记「探头」那一帧，会多看到一段过道回放。标记「挥手」则直接进入「等她下班」。下方的「三集连看」保留了更长的剧情。

![《顺路》故事画布，左侧入口分出快速调查和三集连看两条路线](docs/showcase/canvas.jpg)

## 场景剪辑

在「等她下班」里，过道回放结束后，画面切到微信搜索框。视频、图片和音频可以在时间线上排列，互动有独立轨道。拖动播放头，就能检查输入框出现的时机。

![《顺路》场景剪辑，预览区显示过道回放，下方排列着媒体片段和互动片段](docs/showcase/editor.jpg)

## 素材库

按类型筛选素材，或按名称查找镜头。把清晨和冬夜的两帧画面加入候选，比较人物的手势，再决定哪两帧适合做双屏比对。用过的素材可以追溯到引用它的场景和设定。

![《顺路》素材库，勾选了清晨和冬夜的两张画面](docs/showcase/assets.jpg)

## 设定

给人物、场景、音色和道具建立资料卡。把监控时间、人物位置和参考画面放在一起，后续剪辑时就能核对同一条线索。下图用《顺路》素材示范建卡，原试玩工程未保存这四张卡片。

![设定示例，清晨、过道、微信聊天记录和冬夜各有一张参考卡](docs/showcase/references.jpg)

## 互动玩法

### 原生互动

在「场景剪辑 → 交互」选择工具，把它放到时间线上，再设置触发区域、完成条件和去向。《顺路》在微信查找框出现时暂停，等玩家输入关键词。

![《顺路》的输入互动，中央是微信搜索框，右侧为字段与提交设置](docs/showcase/interactions.jpg)

下面用《顺路》的镜头演示 **8 种原生工具**。限时抓拍、拖入比对框等是玩法设计示例。试玩版中的监控回放和双屏比对使用了自定义组件。

| 点击 · 展开原画 | 选择 · 进入路线 |
| :---: | :---: |
| ![点击查看原画，喂食器画面从竖幅展开](docs/showcase/native/tap.gif) | ![玩家从两种观看方式中选择快速调查](docs/showcase/native/choice.gif) |
| 点击「查看原画」，让观众看到画幅以外的空间。 | 让两个选项各自连接一条观看路线。 |
| **限时操作 · 抓拍挥手** | **长按 · 放大过道** |
| ![在倒计时内按快门，抓拍冬夜的挥手](docs/showcase/native/timed.gif) | ![按住过道，圆形放大镜显示门边的人](docs/showcase/native/hold.gif) |
| 在倒计时结束前按下快门，成功和超时可分别处理。 | 按住画面直到进度环闭合，触发局部放大。 |
| **标记 · 定位人影** | **拖放 · 加入比对** |
| ![在门边标出人物位置](docs/showcase/native/mark.gif) | ![把清晨的录像帧拖入冬夜画面旁的比对框](docs/showcase/native/drag.gif) |
| 记录玩家指出的位置，判断是否命中目标区域。 | 把清晨的画面拖进空框，与冬夜的录像并排查看。 |
| **输入 · 搜索原话** | **结果展示 · 回显线索** |
| ![输入晚上并搜索包含关键词的聊天记录](docs/showcase/native/input.gif) | ![沿用上一步搜索词，在消息中显示匹配结果](docs/showcase/native/result.gif) |
| 输入「晚上」，提交后按预设关键词校验。 | 读取上一步提交的结果，玩家无需重复输入。 |

### 用 AI 和 SDK 扩展玩法

《顺路》的双屏比对让玩家分别拖动两段回放，调出之前标记的画面，找出相同的动作。可以让 AI 助手用[互动组件 SDK](InfiniteInteraction/component-sdk/README.md) 编写、校验并打包这类玩法。项目开启组件能力后，获授权的助手可通过 [MCP V2](skills/ii-mcp-ops/references/mcp-workflow.md) 导入组件，放到时间线上，再把结果接到故事分支。

也可以在「交互 → 自定义组件」导入 SDK 导出的 JSON 包，点击「插入播放头」，再在右侧调整参数。

## 用 AI Agent 创作

Infinite Interaction 通过 **MCP V2** 对接主流 Agent。点击品牌标识查看接入说明或产品页。

<p align="center">
  <a href="https://code.claude.com/docs/en/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/claude.svg" width="48%"><img src="docs/showcase/agents/claude.svg" width="24%" alt="Claude"></picture></a>
  <a href="https://docs.trae.cn/ide/add-mcp-servers"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/trae.svg" width="48%"><img src="docs/showcase/agents/trae.svg" width="24%" alt="TRAE"></picture></a>
  <a href="https://open.workbuddy.cn/docs/connector"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/workbuddy.svg" width="48%"><img src="docs/showcase/agents/workbuddy.svg" width="24%" alt="WorkBuddy"></picture></a>
  <a href="https://docs.qoder.com/zh/qoder/connectors"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/qoder.svg" width="48%"><img src="docs/showcase/agents/qoder.svg" width="24%" alt="Qoder"></picture></a>
  <a href="https://cursor.com/docs/context/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/cursor.svg" width="48%"><img src="docs/showcase/agents/cursor.svg" width="24%" alt="Cursor"></picture></a>
  <a href="https://www.doubao.com/work"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/doubao-work.svg" width="48%"><img src="docs/showcase/agents/doubao-work.svg" width="24%" alt="豆包工作"></picture></a>
  <a href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/chatgpt.svg" width="48%"><img src="docs/showcase/agents/chatgpt.svg" width="24%" alt="ChatGPT"></picture></a>
  <a href="https://docs.qwenwork.cn/features/connectors"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/qwenwork.svg" width="48%"><img src="docs/showcase/agents/qwenwork.svg" width="24%" alt="千问办公"></picture></a>
</p>

支持 Streamable HTTP 和 Bearer 认证的客户端可直连。ChatGPT 需使用远程 MCP 服务。部分客户端还需管理员授权或适配认证方式。

### 一键复制接入指令

[启用 MCP V2](docs/guides/getting-started.md#扩展创作方式) 后，在工作台选择「外部 Agent → 新建连接」。创建成功后，点击下方代码块右上角的复制按钮，把指令发给 Agent。

```text
请帮我连接 Infinite Interaction。
先问我 MCP V2 地址（/api/mcp/v2）。
使用 Streamable HTTP，指导我在客户端
安全设置中填写 Bearer Token。
请勿在对话中索取密钥。连接后只调用
mcp_get_account 和 mcp_list_projects
核对账号、API 版本和项目，不修改数据。
```

> 连接覆盖当前和未来的全部项目。请让 Agent 在付费生成或发布前征得你的确认。可随时在「外部 Agent」撤销连接。[MCP 连接指南](skills/ii-mcp-ops/references/connection.md#通用客户端)

| 创作环节 | Agent 能做什么 |
| --- | --- |
| 视频生产 | 按分镜生成图片和视频，跟踪进度并将素材加入项目。需先配置模型。 |
| 玩法装配 | 在时间线上加入选择、热区或限时挑战，连接不同的剧情分支。 |
| 分支测试 | 模拟成功、失败和超时，检查每种结果会进入哪一幕。 |
| 导出发布 | 导出可编辑的工程包。经你确认后，固定作品版本并发布分享链接。 |

## 创作 Skill 套件

MCP 让 Agent 操作项目，[18 个创作 Skill](skills/README.md) 则提供从剧本设计到工程验收的工作步骤、模板和示例。做完整作品时可以从「游戏统筹」或「课程统筹」开始。只想改一场戏，也可以直接选用「剧本与分支」。

按客户端的说明单独加载所需的 Skill。整套使用时，保留 [`skills/`](skills/) 下的目录结构，方便各 Skill 共享参考资料。写剧本、设计分镜或用 VibeMotion 在本地制作动画时，可以先离线工作，等到要读取或修改平台项目时再连接 MCP。

| 创作任务 | 可选 Skill |
| --- | --- |
| 互动游戏 | [游戏统筹](skills/infinite-interaction-game-creator/SKILL.md) · [剧本与分支](skills/ii-story-design/SKILL.md) · [玩法与成就](skills/ii-gameplay-design/SKILL.md) · [场景设定](skills/ii-environment-design/SKILL.md) · [人物、道具与音色](skills/ii-character-prop-design/SKILL.md) · [第一人称视角](skills/ii-first-person/SKILL.md) |
| 教育互动视频 | [课程统筹](skills/ii-edu-director/SKILL.md) · [学习目标](skills/ii-edu-learning-design/SKILL.md) · [学科审校](skills/ii-edu-content-review/SKILL.md) · [讲解脚本](skills/ii-edu-scriptwriting/SKILL.md) · [练习与反馈](skills/ii-edu-interaction-design/SKILL.md) · [教学分镜](skills/ii-edu-visual-direction/SKILL.md) |
| AI 视频 | [镜头与参考图规划](skills/ii-storyboard-design/SKILL.md) · [生成镜头与检查衔接](skills/ii-video-production/SKILL.md) |
| VibeMotion 动画 | [动效分镜](skills/ii-vibemotion-storyboard/SKILL.md) · [本地渲染与音画同步](skills/ii-vibemotion-production/SKILL.md) |
| 工程装配与验证 | [时间线与互动装配](skills/ii-game-assembly/SKILL.md) · [MCP 操作与分支模拟](skills/ii-mcp-ops/SKILL.md) |

**让 Agent 检查《顺路》里的两条路线**

> 请在我指定的《顺路》工程中，用 `ii-gameplay-design` 梳理喂食器回放的两种结果。说明玩家分别标记「探头」和「挥手」时会进入哪一幕，检查两条路线能否回到「等她下班」。先给我场景名称和连线清单，等我确认后再用 `ii-game-assembly` 调整互动并模拟两条路线。全程不生成素材、不发布作品。

---

[本地启动](docs/guides/getting-started.md#本地启动) · [制作第一个作品](docs/guides/getting-started.md#制作第一个作品) · [接入 AI 助手](docs/guides/getting-started.md#扩展创作方式) · [开发指南](docs/guides/getting-started.md#开发指南)

## 许可

请参阅[应用许可证](InfiniteInteraction/LICENSE)及[代码、品牌和示例素材的许可说明](LICENSING.md)。
