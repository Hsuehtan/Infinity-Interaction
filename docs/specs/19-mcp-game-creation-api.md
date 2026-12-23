# Spec 19 · MCP 创作能力接口增量

创作入口为 `/api/mcp/v2`。工具目录和账号能力见 [V2 API](15-external-agent-mcp-api-v2.md)，公共编辑、场景读取与模拟事件见 [MCP API](13-external-agent-mcp-api.md)。机器契约以 [V2 类型](../../InfiniteInteraction/shared/mcp-contracts-v2.ts) 和 [公共类型](../../InfiniteInteraction/shared/mcp-contracts.ts) 为准。各类互动共用 `activity.upsert`、同一套连线和结算流程。

## 读取

先调用 `mcp_get_account`，核对 `capabilities.enabledTools`、`activities.primitives`、`activities.actions`、`advanced` 和 `gameCreation`。其中 `gameCreation.achievements` 给出成就、组件、图层及公式上限，`interaction` 给出状态、计时字段和计分事件，`simulation` 声明可验证的结果。缺少所需能力时保留原工程并报告缺口。

- `mcp_list_achievements({projectId,expectedRevision?,limit?,cursor?})` 返回 `projectId,revision,items,nextCursor`，每项含完整 `definition`、`referenceCount` 和 `uses`。
- `mcp_list_achievement_components` 使用相同参数，返回 `id,name,width,height,achievementIds,referenceCount`。`mcp_get_achievement_component({projectId,componentId,expectedRevision?})` 返回完整 `component`、`achievementIds`、`assetIds` 和 `uses`。
- `uses` 中的时间线实例标明 `nodeId,clipId,trackId,startTime,duration,rect`，成就定义被组件引用时提供 `componentId`。游标绑定用户、项目、工具与项目快照。跨工具游标会被拒绝，`SNAPSHOT_CHANGED` 时从第一页重读。
- `mcp_get_scene(view:"clips")` 分页返回互动的 `interactionId`、`trackId`、`label`、`authorAlias?`、完整 `activity`、`timeoutEffects?`、时间、外框、关联媒体和复核字段。成就片段返回 `componentId` 与时间、外框、旋转、透明度、启用及隐藏状态。
- `mcp_get_scene(view:"summary")` 的 `outputs[]` 给出 `id,label,kind,clipId?,targetSceneId`。按 `id` 对照 `mcp_get_project(view:"edges")` 的 `outputId`。`activity` 声明结果，场景之间的连接单独保存。

## 编辑

读取当前修订后提交 `mcp_create_edit_proposal({projectId,baseRevision,idempotencyKey,summary,operations})`。检查预演差异后可直接对 `pending` 提案调用 `mcp_apply_proposal({proposalId,expectedPayloadHash})`。

| 操作 | 参数 |
|---|---|
| `achievement.upsert` | `definition` 传完整 `id,name,description,min,max,initial,target`，初始值与目标值在范围内 |
| `achievement.remove` | `id` |
| `achievement-component.upsert` | `component` 传完整 `id,name,width,height,layers`，文字层的 `tokens` 和进度层按 `achievementId` 绑定 |
| `achievement-component.remove` | `id` |
| `achievement-clip.insert` | `sceneId,clipId,componentId,startTime,duration,rect`，可选 `trackId,rotation,opacity,enabled,hidden` |
| `achievement-clip.update` | `sceneId,clipId,patch`，可修改起点、时长、外框、旋转、透明度、启用与隐藏状态 |
| `achievement-clip.remove` | `sceneId,clipId` |
| `track.create` | `sceneId,trackId,name,role`，互动轨用 `"interaction"`，成就展示轨用 `"achievement"`，可选 `afterTrackId` |

新建项目对象使用唯一的 `new:名称`。同提案内按依赖顺序引用定义、组件、图层、文字 token 绑定、挂载和计分项。保存 `result.idMap` 和 `result.revision`，后续用真实 ID 读取。时间以秒为单位，片段 `rect` 相对整幅画面归一化，图层坐标为组件画布像素。遇到 `TRACK_LOCKED` 时检查轨道锁。删除在用定义或组件返回 `ACHIEVEMENT_IN_USE`，按 `details.uses` 处理引用。

### 互动与出口

`activity.upsert` 必填 `sceneId,interactionId,label,startTime,duration,activity`。可选 `trackId,rect,authorAlias,relatedMediaClipId,connections,timeoutEffects`。`interactionId` 是片段 ID。新增时可指定互动轨道，整体更新前须读回并合并完整 `activity`，包括未改动的目标、选项、样式、轨迹、计分及出口。顶层 `authorAlias` 是作者在编辑器中看到的名称，长度 1–80，传 `null` 清除。选项或计时目标也可设置自己的 `authorAlias`，玩家看到的文案用 `label`。

1. 每个活动设置项目内唯一的 `record`。目标、选项、出口等局部 ID 直接写稳定名称，由字母、数字、下划线或连字符组成，长度 1–100。保留原 ID 才能继续匹配条件和连接。
2. `activity.exits[]` 按声明顺序取首个命中条件，最后一项无条件兜底。例如，目标 `route` 的选项 `letter` 打开信封，条件用 `when:{field:"route",equals:"letter"}`，对应出口可命名为 `read`。若后续内容仍在当前场景，可用 `resume:true` 续播。
3. 每个跳转出口用顶层 `connections:[{exitId:"read",targetSceneId:"scene-letter-end"}]` 指定目标。一次最多 35 项，不能重复或连接续播出口。省略已有出口的连接保留原边，`targetSceneId:null` 断开，移除出口同步清理该边。只调整去向用 `exit.set`，传 `sourceSceneId`、`exit:{kind:"activity",interactionId,exitId}` 和 `targetSceneId`。场景默认出口使用 `exit:{kind:"default"}`。
4. `interaction.remove` 按 `sceneId,interactionId` 删除整个片段及出口边。更换素材后先检查首尾可点帧与移动轨迹，修正窗口及热点，再用 `interaction.review` 提交 `sceneId,interactionId,expectedReviewFingerprint,note`。指纹从当前 `clips` 读取，`note` 写 1–500 字复核依据。

### 视觉与命中

- 目标及选项用 `style`，提交按钮用 `activity.submitStyle`。状态为 `normal,hover,pressed,done,disabled,focus`。每个状态可配置 `fill,stroke,color`（`#RRGGBB`）、`opacity,borderOpacity`（0–1）、`strokeWidth`（0–12）、`fontSize`（10–96）、`radius`（0–100）、`showLabel`、`fontWeight,textAlign,lineHeight,textWrap`。提示、计数和倒计时可用 `cueFontSize,counterFontSize,cueColor,counterColor,countdownColor,countdownTrackColor`。背景图通过目标或选项的 `backgroundImageAssetId` 引用项目图片。详见 [外观字段](../../InfiniteInteraction/shared/interaction-appearance.ts)。
- `rect:{x,y,width,height}` 以画面左上角为原点，取值 0–1，宽高为正且不能越界。`hit.type` 支持 `rect,ellipse,polygon`。多边形 `points` 相对对象外框归一化，3–64 个顶点，不能自交或退化。模拟输入的坐标相对整幅画面。
- 只改一个原生目标时用 `activity.target.patch`，标明 `sceneId,interactionId,targetId`。可按目标种类修改 `name,feedback,rect,hit,style,label,detail,requiredCount,errorHint,hint,disabled`。补丁省略的字段保持不变，样式按状态逐字段合并，`style:null` 清除整组样式覆盖，`hit:null` 恢复默认轮廓。编辑某个选项或改变计分时用完整 `activity.upsert`。

## 计分

每个效果数组由 `{achievementId,formula}` 组成。同一数组里每个指标只允许一条公式。公式最多 256 字符，可用当前值 `X`、数字、括号和四则运算，如 `X+1`。

| 生效时机 | 写入位置 |
| --- | --- |
| 活动成功提交 | `activity.effects` |
| 停帧选择最终提交的选项 | `activity.targets[].options[].effects` |
| 原生计时片段成功时已命中的目标 | `activity.targets[].effects` |
| 原生计时片段超时 | `activity.upsert` 操作顶层 `timeoutEffects`，传 `[]` 可清空 |

成功时先计算片段效果，再按目标声明顺序计算选项或目标效果。不同数组若修改同一指标，后面的公式接收前面算出的值。每次计算限制在定义的 `min` 和 `max` 内，保留至多 4 位小数。超时只结算超时效果。若要限制本局首次成功才计分，设置稳定的 `activity.milestone`。取消、练习和仅回看不重复结算。任一公式失败时整次结算回滚，查看 `diagnostics`。详见 [结算实现](../../InfiniteInteraction/shared/achievementRuntime.mjs)。

## 模拟

`mcp_simulate_playthrough({projectId,expectedRevision,startSceneId?,steps,expectedEndSceneId?,expectedAchievements?})` 接受 1–100 步。先 `advance` 到窗口起点，按 [事件参数](13-external-agent-mcp-api.md#92-mcp_simulate_playthrough) 发送动作。在步骤的 `expect` 检查 `exit`、`rejected`、`submissions` 等字段。`expectedAchievements` 每项带真实 `achievementId`，并至少指定 `value` 或 `achieved` 之一。

- 对照 `initialAchievements`、`trace[].achievements.before/after/changes` 和 `final.achievements`。发生数值或达成状态变化时才有 `changes`，未达成按 `false` 处理。达到目标后即使分数下降也保留 `achieved:true`。
- `trace[].activity` 给出动作反馈与局部出口。动作、成就断言失败分别报 `ACTIVITY_ASSERTION_FAILED`、`ACHIEVEMENT_ASSERTION_FAILED`。结算异常报 `ACHIEVEMENT_SETTLEMENT_FAILED`。即使已到预期结局，出现错误仍返回 `passed:false`。
- `coverage.testedOutputs` 和 `untestedOutputs` 是字符串数组，每项为 `JSON.stringify([sourceSceneId,outputId])`，例如 `["gate","activity:switch:timeout"]`。用 `JSON.parse` 读取二元组。`outputId` 取自 `summary.outputs[].id`，可能为 `node:default` 或 `activity:<clipId>:<exitId>`。到达同一目标的不同出口分别统计，仅实际跳转计入，续播和结局停留不计入。对同一修订多次运行的 `testedOutputs` 取并集。
- 模拟不验证界面遮挡、触控手感、组件代码或音画。`mcp_inspect_asset` 只有素材画面。打开 `mcp_get_preview` 检查合成播放器的互动、提示和成就展示。

## Skill 接入

先查能力和项目修订，再读取完整片段及引用。按依赖顺序装配定义、展示组件、挂载与互动。执行后以回执中的 ID 和修订读回，核对各项效果与实际连线。分别模拟每个选项、计时成功和无操作超时，并单独记录播放器试玩结果。修订冲突时重读并重编提案，响应丢失时按同一幂等请求重放，避免重复执行。

## 可执行示例与验收

[车站双选](13-external-agent-mcp-api.md#123-编辑与返工示例) 展示一个选择片段与两条边。[四场景信标](../../InfiniteInteraction/examples/mcp19-beacon.operations.json) 与 [演示脚本](../../InfiniteInteraction/scripts/mcp19-demo.ts) 展示连点成功和超时计分。[闸门救援](../../skills/ii-mcp-ops/references/example.md) 提供五场景双结局、成就、展示组件、计时目标、回执 ID 替换和三条路径模拟。

历史记录供追溯当时版本的验收范围，详见 [完成对照](../../archive/document-review-2026-12-12/recovery.md#mcp19-completion-audit)、[验收记录](../../archive/document-review-2026-12-12/recovery.md#mcp19-2026-11-05) 和 [回归报告](../../archive/document-review-2026-12-12/recovery.md#mcp19-regression-2026-11-08)。

## 停帧互动增量 v1

`activities.primitives.version:2` 描述可用目标和外观，停帧数据使用 `activity.version:1`。直接设置 `targets`、`record`、`exits` 与 `completion`，省略 `preset`。每段支持 1–32 个目标，每个选择控件 1–32 项，含 `cancel` 和 `escape` 在内最多 35 个出口，单行文本上限 120。时间步长 0.01 秒。目标必填 `id,kind,name,feedback,rect`，选择采用 `kind:"select"`，`layout:"objects"` 时每项配置独立 `rect`。可用种类和动作以 `primitives.targets` 和 `activities.actions` 为准。

单段可选 `completion:"auto"` 或 `"submit"`。不同轨道的停帧片段在共同区间起点暂停并一起提交。各段分配独立 `trackId` 与 `record`，跳转统一指向同一目标，其余出口续播。模拟时逐段发送 `activity`，例如 `action:"set",targetId:"route",value:"letter"`。需要确认时对任一成员发送一次 `submit`，检查每项结果。只在边界相接的片段依次播放。详见 [操作指南](../../skills/ii-mcp-ops/references/mcp-workflow.md#停帧互动-v1) 和 [集成测试](../../InfiniteInteraction/__tests__/integration/activity.test.ts)。

放置目标可为每个计数选项设置状态图 `assetId`，并以 `transition.assetId` 绑定同项目视频。放置成功后只在图层区域静音播放对应短片，结束或出错显示该次状态图。撤销不重播，回显只使用状态图。缺少动作、形状或外观能力时，创作端应先报告能力缺口，保留原工程，见[能力检查](../../InfiniteInteraction/shared/activity-client.ts)。

## 互动组件、媒体时钟和本机检查点

按 `capabilities.advanced` 的 `temporal`、`components` 和 `checkpoints` 分别核对支持的模式、动作、SDK 主版本和限制。

- 原生计时使用 `activity.version:2,kind:"native"`。`mode:"playing"` 随视频播放，`mode:"paused"` 停帧计时。目标使用 `kind:"inspect"`，`action:"tap"` 可配 `clickCount`（1–20）、`key:"KeyK"`、`keyLabel:"K"`、`hint`、`showCueLabel` 和 `showCountdown`。`action:"hold"` 指定正数 `holdSec`，触发方式 `threshold` 或 `release`，后者需更大的 `releaseBeforeSec`。完成条件为 `{any:true}`、`{allOf:[…]}`、`{count:n}` 或 `{sequence:[…]}`。成功出口为 `exits`，另设必填 `timeout`，需要时增加 `escape`。
- `window:[start,end]` 和 `frames:[{time,rect}]` 使用片段相对秒，窗口含起点、不含终点。每个目标最多 64 个轨迹点。模拟 `temporal` 的 `time` 用场景秒。点击发送 `action:"tap"` 配目标和坐标，按键发送 `action:"tap",targetId:"switch",key:"KeyK"`，连点逐次发送独立事件。无操作用 `action:"tick"` 到截止点。核对 `advanced.temporal.shapes,states,maxPoints` 及起止位置。
- `mcp_put_interaction_package({projectId,package})` 登记不可变源包。`mcp_list_interaction_packages({projectId,offset?,limit?})` 分页查询，`mcp_get_interaction_package({projectId,digest})` 取回源包。同键同版本异内容须另建版本。包限制为 64 文件，清单与文件正文 UTF-8 共 5 MiB，HTTP 请求还受传输上限约束。大包通过工作台导入。
每幕先读 gameplayMode。原生 native 使用停帧或计时互动。外部 external 整幕只挂 SDK 2 Web 玩法，隐藏、禁用、分轨和错时均不能与原生混用。外部实例可以首尾相接。两种场景之间只传已确认的 record 和 field，指定类型与未经过来源时的 empty 值。

先查 capabilities.advanced.components。用 mcp_put_interaction_package 登记 {projectId,package:{manifest,files}}，通过 mcp_get_interaction_package 按 digest 读回。超过 JSON 请求限制时使用能力返回的 transfer 路径，携带原 MCP 授权、Content-Length 和 X-Content-SHA256，以 PUT 发送 ZIP、JSON 或 HTML，单 HTML 可用 X-Complete-Selector 指定 #id。文件传输上限 8 MiB，包内容上限 5 MiB、64 文件。上传不改变修订或玩法。

同一个 mcp_create_edit_proposal 提交 scene.gameplay {sceneId,gameplayMode}、interaction.remove、activity.upsert 与必要连线。显式列出替换影响，保留其他场景。外部实例填 version 2、kind component、mode、manifest、digest、params、resources、inputs、record、exits。playing 要有 timeout。用 component.patch 修改实例参数、资源或外框。模拟 component 填 sceneId、interactionId、digest、seq、exit、outputs，只验证宿主。用已登录浏览器打开 mcp_get_preview，实测鼠标、键盘、触控、离场和重入。
- `checkpoints.set` 配置作者策略，`mcp_get_checkpoint_policy` 只读策略。`save` 和 `restore` 仅在本次模拟内生效，不能读取玩家本机存档或证明真实持久化。
