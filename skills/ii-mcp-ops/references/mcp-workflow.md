# MCP 操作指南

按 `tools/list` 的输入和输出 Schema 调用。优先读取 `structuredContent`，宿主只给 `text` 时解析其中的 JSON。检查 `isError`、`ok`、`warnings`。错误保留 `code`、`traceId`、`nextAction`，不要泄露令牌或签名地址。

## 读取与一致性

1. `mcp_get_account` 查看用户、授权、能力、提案策略和限制。`mcp_list_projects` 定位项目。新建用 `mcp_create_project_proposal`，传 `idempotencyKey`、`title`、`ratio`、`language`，执行后读回项目。
2. `mcp_get_project` 依次使用 `summary`、`scenes`、`edges`，涉及撤销时读 `history`。`mcp_get_scene` 先读 `summary` 的轨道和出口，再读 `clips` 的片段与 `activity`，需要原文时读 `story`。
3. 列表沿 `nextCursor` 翻页至空值。原文和组件包列表按 `nextOffset` 翻页。游标不要跨工具或跨项目复用。出现 `SNAPSHOT_CHANGED` 时从第一页重读。
4. 记录 `revision`，支持此字段的后续读取带 `expectedRevision`。编辑带 `baseRevision`。冲突时重新读取当前状态并合并意图，避免覆盖他人变更。
5. `mcp_list_assets`、`mcp_get_asset`、`mcp_list_references` 先查已有素材与设定。项目、资产、模型和幂等键使用真实 UUID。新场景、片段、轨道、成就可使用唯一的 `new:短名`，建议短名只用 ASCII 字母、数字、下划线和连字符。

## 提案

- `mcp_create_edit_proposal` 接收 `projectId`、`idempotencyKey`、`baseRevision`、`summary`、`operations`。同批先创建资源或场景，再引用它们。按 `limits.editOperations` 和 `compiledCommands` 分批。不要并发提交依赖同一修订的变更。
- 检查 `validation` 及提示。当前 `agent_managed` 策略下，授权范围内的 `pending` 或 `approved` 提案可直接 `mcp_apply_proposal({proposalId,expectedPayloadHash})`。传本提案返回的真实 `payloadHash`。`reviewUrl` 可用于查看详情。
- 从 `result.idMap` 取新 ID，跨提案前替换全部 `new:` 引用。保存 `result.revision` 并回读。片段内的 `target.id`、选项 `id`、出口 `id` 与 `record` 由创作者指定，不带 `new:`，不当成项目对象做替换。
- 同一请求重试沿用同一 UUID 幂等键和相同参数。响应丢失时使用 `mcp_get_proposal` 或 `mcp_list_proposals` 确认状态。`applied` 直接读结果，`rejected/cancelled` 停止原请求，`stale/invalidated/expired` 重读依赖后重新准备。
- `mcp_cancel_proposal` 需要 `proposalId` 和 `expectedPayloadHash`。已执行的操作需要 `mcp_create_history_proposal`，带方向、`expectedCommandId`、当前 `baseRevision`、项目 ID 和幂等键。先检查是否会撤销别人的工作。

## 素材上传与检查

1. 本地计算文件字节数、MIME 和 SHA-256，调用 `mcp_create_upload({idempotencyKey,projectId,name,mime,bytes,sha256})`。
2. 核对返回的 `upload.url` 同源，按 `method`、`contentType` 和 `auth` 发送原文件字节。不要向 MCP 传本地路径或大文件 base64，不向外域或未知重定向转发 Bearer。
3. `mcp_get_upload({projectId,uploadId})` 按 `pollAfterMs` 轮询。传输中断先查状态，只有 `pending` 且 `canRetryUpload` 时才按原身份重传相同内容。`ready` 后读取真实 `assetId` 并检查。
4. `mcp_inspect_asset` 的 `image` 用 `maxDimension`，`video_frames` 用 `times`，`audio_excerpt` 用 `startTime` 和 `duration`。抽帧只展示素材，不包含互动层。要将帧作为参考图使用，需确保已入库且取得可用素材 ID。
5. `mcp_create_asset_proposal` 可重命名或归档素材，需要 `expectedAssetVersion`。人物、场景、音色和道具的名称、介绍与主图见[设定入库规范](references.md)。

## 工坊生成

1. `mcp_get_workshop` 检查可用槽位、Worker、生成开关与急停。`mcp_list_generation_models` 查模型，`mcp_get_generation_model` 读取实际版本、模式、参数和参考媒体组合。
2. 组装 `input`，包括 `projectId`、`modelId`、`modelVersion`、`providerVersion`、`outputKind`、`mode`、`prompt`、`parameters`、`media` 和 `referenceSelections`。每项媒体使用 UUID `refKey`、素材 `assetId`、实际 `role`，可加 `alias`。设定选择用 `referenceId`、`assetId`、`refKey` 对应同一显式媒体。不能混用的参考和首尾帧应重新规划。
3. `mcp_estimate_generation(input)`。展示真实预估和适用的预算限制。`consumption.mode=none` 仅表示产品不估价。仅当 `canPrepare` 为真且凭证有效时，使用 `mcp_prepare_generation({idempotencyKey,input:normalizedInput,expectedPreflight:preflight})`。原样传回整份凭证，过期或依赖变化后重新估算。
4. 准备提案不会调用模型，执行才提交生成。按请求和授权逐批推进。`mcp_get_generation` 带项目 ID，按 `requestId + version` 或 `jobId` 轮询，遵守 `pollAfterMs` 和 `retryAfterMs`。`mcp_list_generations` 可恢复查询。只采用请求身份一致、`succeeded` 且已入库 `ready` 的产物。
5. 修改提示词需重新估价，`mcp_revise_generation` 传 `projectId`、`requestId`、`baseVersion`、`input`、`expectedPreflight` 和新幂等键。结果已生成但入库失败时，仅在允许时调用 `mcp_retry_generation_ingest`。`unknown/submit_unknown` 先查询，不盲目重提。取消用 `mcp_cancel_generation`，不承诺退款。

## 时间线和互动

- 项目与场景使用 `project.update`、`scene.create/update/edit_text/copy/move/set_duration/remove`。场景播放完毕的默认去向用 `exit.set`。分支先创建目标场景，再连线。
- 轨道使用 `track.create/update/reorder/remove`。媒体使用 `media.insert/update/move/trim/split/duplicate/replace/remove`、`audio.separate/restore`，工坊视频也能按 `jobId` 使用 `generated_video.insert/replace`。`startTime` 是场景秒数，`sourceStart` 是素材裁剪起点。检查实际时长和媒体覆盖范围。场景时长须覆盖最后一个片段的终点。
- 创建或整体更新用 `activity.upsert`。必填 `sceneId`、`interactionId`、`label`、`startTime`、`duration`、`activity`。可指定 `trackId`、`relatedMediaClipId`、`rect` 和 `connections`。更新现有片段时保留未改动字段、原有 ID、位置和计分。只改一个目标用 `activity.target.patch`，指定 `sceneId`、`interactionId`、`targetId` 和要改的字段。
- `activity.record` 在项目中唯一，用于后续回显。活动内的 ID 和记录使用字母、数字、下划线或连字符，长度 1–100。分支放到 `activity.exits` 中，按顺序取第一个满足 `when` 的出口，最后一条为无条件兜底。`resume: true` 表示续播，不再连线。其余出口用顶层 `connections` 的 `{exitId,targetSceneId}` 对应真实场景，含需要跳转的超时、取消与退出。禁止用未连接出口代替结局。
- 画面 `rect` 为左上角起算的 `x/y/width/height`，范围 0–1，宽高为正且不出画面。`hit` 相对该对象外框，支持 `rect`、`ellipse` 及无自交多边形 `polygon`。图层矩形与命中区需分别检查。视觉和计分见[成就与样式](creation-api.md)。
- 媒体变化出现 `reviewRequired` 时，重新读取关联场景，在合成播放器复核热点、目标时机和手势。只有验证通过才可用 `interaction.review` 提交 `sceneId`、`interactionId`、从当前片段 `reviewFingerprint` 取得的 `expectedReviewFingerprint` 和说明 `note`。不可仅为通过校验清除标记。
- 删除完整互动片段时，用 `interaction.remove` 指定实际 `sceneId` 和 `interactionId`。确认影响范围、连线、结果回显及存档依赖。只删一个选项时更新原 `activity` 的选项和分支。复核和删除均不承担新增互动的功能。

## 停帧互动 v1

读取 `capabilities.activities.primitives` 中目标种类、命中轮廓、状态、完成方式和限制，并核对 `capabilities.activities.actions`。在 `activity` 使用 `version: 1`、`targets`、`record`、`exits`，明确完成方式。每个目标都有 `id`、`kind`、`name`、`rect` 和 `feedback`。没有反馈文字也要传空串。

| 玩家操作 | 配置 | 用 `type: "activity"` 模拟 |
| --- | --- | --- |
| 点击检查 | `inspect`，直接触发用 `detail: false`，展开详情用 `true` | `open` 带目标和 `value: {x,y}`。有详情时 `close` |
| 选一项 | `select`，`layout: "objects"` 时每个选项给独立 `rect` 和可选 `hit`，文本列表用 `"text"` | `set` 带目标和选项 ID 作为 `value`，物件选择另传 `point: {x,y}` |
| 输入文字或数字 | `text` 或 `number`，按需使用 `required`、`maxLength`、`min/max`、`accept` | `set` 传实际值，测试空值、越界和改答 |
| 标记 | `mark`，画面标记区可设命中轮廓 | `mark` 传坐标，检查内外边界 |
| 拖放 | `place`，明确 `drop`、`max` 和 `requiredCount`，落区与物件不重合 | `place` 传落点，分别试放错、放对与撤回 |
| 顺序操作 | `step`，将目标 ID 顺序写入 `sequence` | `order` 按顺序传目标，另测逆序 |
| 回显结果 | `display` 的 `source` 指定上游 `record`、`field` 与缺值时的 `empty` | 只读。检查显示玩家看到的选项文字，不显示内部编号 |

`completion: "auto"` 达标即继续，`"submit"` 等待确认，允许反复修改。按可用目标设置 `minimum`，指定数量可用 `minimumMode: "count"`。选填单输入允许留空确认。分支条件使用 `when: {field,equals}`，选择比较选项 ID。避免把分支所需的值排除在允许值之外。`cancel` 放弃未提交内容，`escape` 是整个场景唯一的常驻退出。

在时间线上同屏呈现多个停帧动作时，给每个片段分配独立互动轨和记录。`track.create` 用 `role: "interaction"`，然后在各自的 `activity.upsert` 引用不同 `trackId`。可见且启用的片段在共同区间的起点暂停，一起确认。仅首尾相接时依次播放。同批只需一个取消按钮。所有跳转应指向同一目的地，其余续播。提前确认不能写入部分数据。模拟时先 `advance` 到共同起点，分别向各片段发送动作，再向任一成员发送一次 `submit`。完成后逐条检查回显。

## 计时与组件

读取 `capabilities.advanced.temporal`，核对 `actions`、`modes`、`step` 和限制。计时互动写 `version: 2, kind: "native"`。`mode: "playing"` 让视频继续，`"paused"` 停帧并计时。目标为 `kind: "inspect"`，配置 `action`、`rect`、`window` 等。`completion` 可选 `{any:true}`、`{allOf:[…]}`、`{count:n}` 或 `{sequence:[…]}`。分别配置成功的 `exits` 和超时的 `timeout`。

例如片段 `startTime: 13, duration: 4`，目标 `window: [0,4]`，玩家在场景第 13 秒起至第 17 秒前可以命中。目标窗口及 `frames[].time` 从片段开头计算，`frames[].rect` 描述运动位置。编辑移动热点后检查轨迹的起点、拐点、终点和误触。多个目标交叠时检查 `priority`。

模拟先 `advance` 到互动起点。`temporal` 事件的 `time` 用场景秒数。无操作用 `tick` 到截止时间验证超时。不要直接指定成功或失败。

| 操作 | 计时目标配置 | 用 `type: "temporal"` 验证 |
| --- | --- | --- |
| 点击指定热点 | `action: "tap"`，设置 `rect/hit` | `tap` 传画面坐标 `x/y`，测试内点、外角、最早和最晚可点击时刻 |
| 连点 | 同一个 `tap` 目标设置 `clickCount`，在能力上限内明确次数 | 用不同 `eventId` 和递增时间发送多次独立 `tap`，差一次应未通过。另测超时 |
| 按键 | `tap` 目标设置 `key: "KeyK"`、`keyLabel: "K"` | `tap` 带 `targetId` 和 `key: "KeyK"`。先测错误键、再测正确键，不把按住自动重复当成多次按键 |
| 长按 | `action: "hold"`，设置 `holdSec` 和 `trigger`。松开判定还须指定大于阈值的 `releaseBeforeSec` | 同一 `pointer` 发送 `down/move/up`，检查提前松手、越界、中断和达标 |

每幕先读 gameplayMode。原生 native 使用停帧或计时互动。外部 external 整幕只挂 SDK 2 Web 玩法，隐藏、禁用、分轨和错时均不能与原生混用。外部实例可以首尾相接。两种场景之间只传已确认的 record 和 field，指定类型与未经过来源时的 empty 值。

先查 capabilities.advanced.components。用 mcp_put_interaction_package 登记 {projectId,package:{manifest,files}}，通过 mcp_get_interaction_package 按 digest 读回。超过 JSON 请求限制时使用能力返回的 transfer 路径，携带原 MCP 授权、Content-Length 和 X-Content-SHA256，以 PUT 发送 ZIP、JSON 或 HTML，单 HTML 可用 X-Complete-Selector 指定 #id。文件传输上限 8 MiB，包内容上限 5 MiB、64 文件。上传不改变修订或玩法。

同一个 mcp_create_edit_proposal 提交 scene.gameplay {sceneId,gameplayMode}、interaction.remove、activity.upsert 与必要连线。显式列出替换影响，保留其他场景。外部实例填 version 2、kind component、mode、manifest、digest、params、resources、inputs、record、exits。playing 要有 timeout。用 component.patch 修改实例参数、资源或外框。模拟 component 填 sceneId、interactionId、digest、seq、exit、outputs，只验证宿主。用已登录浏览器打开 mcp_get_preview，实测鼠标、键盘、触控、离场和重入。

## 验证、恢复与交付

1. `mcp_validate_project({projectId,expectedRevision,level:"structure"})` 检查已保存结构。`publish` 级做发布预检，先修复阻断项。
2. `mcp_simulate_playthrough` 每次从指定起点或项目起点重新运行。先 `advance`，按活动发送 `activity`、`temporal` 或 `component`，确认实际出口。只有当前场景确实播放至末尾才用 `finish_scene`。跳转后使用新场景 ID 和新时钟。核对 `passed`、`issues`、`trace`、`final` 与 `limitations`。`coverage.testedOutputs` 和 `untestedOutputs` 每项可按 JSON 数组解析为场景与出口对，多路径取并集。
3. `mcp_get_checkpoint_policy` 读取项目设置。授权变更时用 `checkpoints.set` 写完整 `policy`，保留未修改的场景和片段覆盖。`entry/before/after/completed` 分别对应场景入口、互动前、互动后、通关，取值 `auto/manual/off`。同屏共用存档，注意敏感片段限制。用 `save` 和 `restore` 检查恢复位置、必要记录和成就。不得读取玩家本机档。
4. `mcp_get_preview` 返回需网页登录的私有预览。保存修订变更后重验。测试真实点击、移动端可读性、反馈时机和退出。没有浏览器时如实标注未试，不以模拟替代。完整例子见[闸门救援](example.md)。
5. `mcp_export_project({idempotencyKey,projectId,expectedRevision})` 返回私有备份下载，格式为 `infinite_interaction_zip`。检查有效期、认证、`bytes` 和 `sha256`，核对素材完整性。`mcp_freeze_version({idempotencyKey,projectId,sourceRevision})` 只冻结私有版本，按 `mcp_list_versions` 和 `mcp_get_version` 查询。
6. 用户明确要求发布时，以 `versionId`、最新 `expectedBuildGeneration`、`shareScope: "unlisted"`、项目 ID 和幂等键调用 `mcp_create_publication_proposal`，执行后查询版本。仅在 `ready` 且取得 `publicUrl` 后报告成功。
