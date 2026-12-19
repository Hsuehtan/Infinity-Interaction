<h1 align="center"><img src="docs/showcase/banner.png" alt="Infinite Interaction · 故事画布上的场景与分支" width="100%"></h1>

**简体中文** · [English](README.en.md)　｜　[故事画布](#故事画布) · [场景剪辑](#场景剪辑) · [素材库](#素材库) · [设定](#设定) · [互动玩法](#互动玩法) · [AI Agent](#用-ai-agent-创作) · [创作 Skill](#创作-skill-套件)

**Infinite Interaction** 是一款在浏览器中使用的互动视频编辑器。把镜头连成故事，在画面里放入选择、热区或限时挑战，让观众的操作决定下一幕。

## 故事画布

每张卡片代表一幕，连线表示观众做出选择后会去哪里。图中，选「晴空蓝」和「杏子橙」会走向不同的街景，随后两条路线都能回到「布置橱窗」。切换到「看画面」就能沿着缩略图检查分支，也可以从卡片直接进入剪辑。

![故事画布上七个场景分成两条路线，再汇入同一个橱窗场景](docs/showcase/canvas.jpg)

## 场景剪辑

在时间线上排列视频、图片和音频，选中片段后调整起点、时长和画面位置。互动有独立轨道，图中的三个镜头依次播放，切回街角全景时才出现两个选项。

![剪辑工作台显示素材、画面预览、片段属性和下方的媒体轨与互动轨](docs/showcase/editor.jpg)

## 素材库

按类型筛选视频、图片和音频，或按名称搜索。把晴天和黄昏的两个版本加入候选，切换对比后再决定替换哪一段。已经用过的素材可以追溯到引用它的场景或设定。

![素材库中已勾选晴空和夕阳两版店铺画面，等待对比](docs/showcase/assets.jpg)

## 设定

把人物、场景、音色和道具整理成可复用的资料卡。每张卡都能写简介、关联图片或音频。比如给同一条街建两张场景卡，分别记录晴天的店面配色和黄昏的橱窗灯光，方便后续镜头沿用。

![设定页按分类管理资料，场景卡片展示简介、关联文件数量和参考图](docs/showcase/references.jpg)

## 互动玩法

### 原生互动

在「场景剪辑」打开「交互」，把互动放到对应时间点，再设置触发区域、完成条件和后续去向。图中两个选项各自连接一幕，右侧可以直接修改目标场景。

![交互工具栏列出八种原生工具，预览区显示两个选项，右侧设置分支去向](docs/showcase/interactions.jpg)

上图是实际编辑界面。下面用街角面包店的 **8 张动画示意图** 展示每种互动如何触发、画面如何回应。金色指针表示正在按住。

#### 触发与分支

| 点击 · 点亮橱窗 | 选择 · 切换街景 |
| :---: | :---: |
| ![指针点击吊灯，灯光照亮柜台上的牛角包](docs/showcase/native/tap.gif) | ![在太阳和月亮之间选择月亮，街景从白天切换到夜晚](docs/showcase/native/choice.gif) |
| 点击吊灯所在的热区，橱窗亮起。也可以把点击目标设为文字按钮或移动物件。 | 选月亮进入夜景。文字选项和画面物件都可以指向不同场景。 |

#### 限时与持续操作

| 限时操作 · 按铃 | 长按 · 接咖啡 |
| :---: | :---: |
| ![倒计时走完前按铃三次，计数从零变成三并出现对勾](docs/showcase/native/timed.gif) | ![按住咖啡机按钮，进度环逐渐闭合，杯中的咖啡随之升高](docs/showcase/native/hold.gif) |
| 在倒计时内按铃三次。可改为单击或按键，成功和超时各有去向。 | 按住按钮直到进度环走满。也可以让观众先蓄力，再松开触发。 |

#### 空间操作

| 标记 · 指出店址 | 拖放 · 把面包装袋 |
| :---: | :---: |
| ![指针在街区地图上选中面包店，定位标记落在选中的位置](docs/showcase/native/mark.gif) | ![按住牛角包，拖到纸袋的虚线框内松开，装袋完成](docs/showcase/native/drag.gif) |
| 在地图上点出面包店的位置，记录观众标记的坐标。 | 把牛角包拖到袋口，在目标区域内松开，完成装袋。 |

#### 输入与回显

| 输入 · 取餐号 | 结果展示 · 叫号屏 |
| :---: | :---: |
| ![依次输入数字 2、7、4 并确认，打印出 274 号小票](docs/showcase/native/input.gif) | ![叫号屏自动显示上一幕提交的取餐号 274，无需再次输入](docs/showcase/native/result.gif) |
| 输入取餐号 **274** 并确认。输入框可接收数字或文字。 | 下一幕的叫号屏自动显示 **274**。结果只读，无需再次输入。 |

### 用 AI 和 SDK 扩展玩法

想让观众动手调平橱窗里的展台？可以让 AI 助手用[互动组件 SDK](InfiniteInteraction/component-sdk/README.md)编写、校验并打包玩法。项目开启组件能力后，获授权的助手可通过 [MCP V2](skills/ii-mcp-ops/references/mcp-workflow.md) 直接导入组件、放到时间线上，并把操作结果接到故事分支。

也可以在「交互 → 自定义组件」导入 SDK 导出的 JSON 包，点击「插入播放头」，再在右侧调整参数。下图显示「调平展台」组件在剪辑页中的静态区域。

![自定义组件面板提供导入入口，调平展台已插入互动轨，右侧显示播放方式和实例参数](docs/showcase/sdk.jpg)

## 用 AI Agent 创作

Infinite Interaction 通过 **MCP V2** 对接主流 Agent。点击品牌标识查看接入说明或产品页。

<p align="center">
  <a href="https://code.claude.com/docs/en/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/claude-code.svg" width="48%"><img src="docs/showcase/agents/claude-code.svg" width="24%" alt="Claude Code"></picture></a>
  <a href="https://learn.chatgpt.com/docs/extend/mcp?surface=cli"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/codex.svg" width="48%"><img src="docs/showcase/agents/codex.svg" width="24%" alt="Codex"></picture></a>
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

> 连接覆盖当前和未来的全部项目。请让 Agent 在付费生成或发布前征得你的确认。可随时在「外部 Agent」撤销连接。[Codex 配置示例](skills/ii-mcp-ops/references/connection.md#codex)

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

**试着把上面的按铃动图变成一个剧情分支**

> 请查看我指定的项目素材，用 `ii-gameplay-design` 设计一个面包店场景。观众在 3 秒内按铃 3 次，店员就来接单。超时则引导观众自助取餐。先列出两条路线和缺少的素材，等我确认后再用 `ii-game-assembly` 写入时间线，分别模拟成功和超时。全程不生成素材、不发布作品。

---

[本地启动](docs/guides/getting-started.md#本地启动) · [制作第一个作品](docs/guides/getting-started.md#制作第一个作品) · [接入 AI 助手](docs/guides/getting-started.md#扩展创作方式) · [开发指南](docs/guides/getting-started.md#开发指南)

## 许可

请参阅[应用许可证](InfiniteInteraction/LICENSE)及[代码、品牌和示例素材的许可说明](LICENSING.md)。
