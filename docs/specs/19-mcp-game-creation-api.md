# Spec 19 · MCP 创作能力接口增量

实现入口为 `/api/mcp/v2`，当前 43 个工具。机器契约以 `InfiniteInteraction/shared/mcp-contracts-v2.ts` 和 `mcp-contracts.ts` 为准。本文记录已实现能力；本地自动化与真实播放器验收见 [完成对照](../../archive/document-review-2026-12-12/recovery.md#mcp19-completion-audit)。

## 读取

- `mcp_list_achievements({projectId,expectedRevision?,limit?,cursor?})`：返回 projectId、revision、items、nextCursor；每项含完整 definition、referenceCount、uses。
- `mcp_list_achievement_components` 使用相同参数，返回 id/name/width/height/achievementIds/referenceCount。
- `mcp_get_achievement_component({projectId,componentId,expectedRevision?})`：完整 component、achievementIds、assetIds、uses。
- 游标绑定用户、项目、工具及项目快照。跨工具游标拒绝；项目变化返回 SNAPSHOT_CHANGED，重新读取第一页。
- `mcp_get_scene` 的 clips 返回成就片段全部布局字段；互动同时返回 style（保存值）、effectiveStyle、qte、achievementActions。
- `mcp_get_account.capabilities.gameCreation` 返回支持的字段名称、成就/组件/图层上限、公式长度和模拟能力。

## 编辑

沿用 `mcp_create_edit_proposal({projectId,baseRevision,idempotencyKey,summary,operations})`，再调用 `mcp_apply_proposal({proposalId,expectedPayloadHash})`。读取原 revision 后修改；pending 可直接执行，确认策略归 Agent。

| 操作 | 参数 |
|---|---|
| achievement.upsert | definition：id/name/description/min/max/initial/target 完整对象 |
| achievement.remove | id |
| achievement-component.upsert | component：id/name/width/height/layers 完整对象，复用产品组件 Schema |
| achievement-component.remove | id |
| achievement-clip.insert | sceneId/clipId/componentId/startTime/duration/rect，可选 trackId/rotation/opacity/enabled/hidden |
| achievement-clip.update | sceneId/clipId/patch；patch 可修改时间、rect、rotation、opacity、enabled、hidden |
| achievement-clip.remove | sceneId/clipId |
| track.create | 原字段；role 新增 achievement |

新建身份使用 `new:名称`。同提案内定义 ID、组件 ID、图层 ID、图层绑定 achievementId、文字 token 绑定、挂载 componentId、互动效果 achievementId 均返回稳定 idMap。时间为秒；片段 rect 为归一化坐标；图层坐标为组件画布像素。

`interaction.upsert` 的 choice 每个 option、其余模板的顶层可以配置：

- style：preset、shape、fillColor/textColor/borderColor、fillOpacity/borderOpacity、borderWidth、shadow、backgroundImageAssetId/backgroundImageFit。
- style 文字：fontSize（8–120）、fontWeight（100–900）、textAlign（left/center/right）、lineHeight（0.8–3）、textWrap（nowrap/wrap）。
- style QTE：cueFontSize/counterFontSize（8–80）、cueColor/counterColor、countdownColor/countdownTrackColor。
- qte：prompt、showCountdown、showCueLabel；choice 不支持 qte。
- achievementActions：success/timeout，每个事件为 `{achievementId,formula}[]`。choice 每个选项独立设置 success。

style 逐字段合并；字段 null 删除该覆盖，style:null 清除整组覆盖。省略 style 保留原值。事件省略保留，空数组清空。背景只接受本项目 ready 图片 ID，地址由服务端解析；backgroundImageSrc 不可写。

更新按 optionId 保留原样式、效果、关键帧和其他配置。锁定轨道返回 TRACK_LOCKED。定义/组件仍被引用时返回 ACHIEVEMENT_IN_USE，details.uses 包含 nodeId/clipId/componentId 和可读标签。

## 模拟

`mcp_simulate_playthrough` 新增可选 `expectedAchievements:[{achievementId,value?,achieved?}]`；每项至少指定一个预期。

结果包含 initialAchievements、trace[].achievements.before/after/changes、final.achievements。状态含 values、achieved、diagnostics。到达目标结局但断言失败仍为 passed:false，issues 包含 ACHIEVEMENT_ASSERTION_FAILED；结算错误返回 ACHIEVEMENT_SETTLEMENT_FAILED，不掩盖原出口推进。

模拟不能证明文字可读、真实点击次数或覆盖层无遮挡；必须打开 mcp_get_preview 的合成播放器。mcp_inspect_asset 只包含素材画面。

## Skill 接入

1. 读取账号 gameCreation 能力和项目 revision。
2. 读取完整定义/组件及场景 clips；不要用摘要替代完整对象更新。
3. 用一个提案装配成就、组件、挂载与互动；保存 idMap 与回执。
4. 用 returned ID 重新读取，检查保存值与有效样式；不要把省略字段当作清空。
5. 对成功/超时/选择分别模拟，并传入数值与达成断言。
6. 使用实际预览验证视频、互动与 HUD；通过发布预检后冻结版本或导出。
7. revision 冲突重新读取并重编提案；响应丢失重放同一幂等请求。禁止通过更换幂等键盲目重复生成。

## 可执行示例与验收

[四场景装配操作](../../InfiniteInteraction/examples/mcp19-beacon.operations.json)与[本地执行脚本](../../InfiniteInteraction/scripts/mcp19-demo.ts)提供完整双结局样例。`rapid_click.clickCount` 可省略：创建默认为 2，更新保留原值；显式配置范围 2–20。

保存的 style 仅包含显式覆盖，effectiveStyle 才填入默认值。改变 preset 会对未覆盖的样式字段使用该 preset 默认值；已有明确配置保持不变。

[验收记录](../../archive/document-review-2026-12-12/recovery.md#mcp19-2026-11-05)分开记录自动化与真实播放器结果。

使用位置 `uses` 对时间线实例提供 `trackId`、`startTime`、`duration`、`rect`，同时保留 `nodeId`、`clipId`；成就定义被组件引用时提供 `componentId`。

若缩短互动会使已有关键帧超出新时长，返回 `UNSUPPORTED_EDIT`，避免静默移动关键帧。删除选择选项同步移除对应出口边。

## 2026-11-08 回归修正

`coverage.testedOutputs` 和 `untestedOutputs` 保持 `string[]`，每个字符串现在是 `JSON.stringify([sourceSceneId, outputId])`，例如 `["qte","button:team-qte:timeout"]`。调用方用 `JSON.parse` 读取二元组；不能再按源/目标场景拼接或拆分。`outputId` 为 `node:default`、`button:<clipId>:click` 或 `button:<clipId>:timeout`。同目标的选择、成功、超时与默认出口分别统计；仅实际运行时跳转计入，纯时间推进和结局停留不计入。自动超时按实际 timeout 出口统计。多路径可对这些字符串取并集。

`trace[].achievements.changes` 比较规范化后的前后状态：缺省 achieved 等价 false，只有数值或达成状态实际改变才返回。未变化指标和结局纯推进返回空变化；已达成后数值下降仍保留 achieved:true。

缺省主文案为 12px、700、center、nowrap；普通按钮行高 4/3（默认 16px），QTE 行高 1.25（默认 15px）。提示缺省 10px、700、15px 行高；计数缺省 10px、600、1 倍行高，未单独设置时继承提示字号与颜色。显式行高是字号倍数。字段 null 或整组 style:null 清除覆盖并恢复相应默认值。读取与编辑预览、试玩/发布共用的样式解析保持一致。

补充协议与 computed style 证据见 [回归报告](../../archive/document-review-2026-12-12/recovery.md#mcp19-regression-2026-11-08)。

## 停帧互动增量 v1

通过 capabilities.activities 发现预设与动作。片段保留在 NodeTimeline v2 的 interaction 轨，用 button.activity.version 区分。时间单位为秒，编辑步长 0.01 秒。每片段 1–32 个目标，每个选择控件 1–32 个选项，最多 12 个出口，单行文字最多 120 个 Unicode 码点。进入时截停，按访问、尝试和事件 ID 去重，提交按声明顺序取首个命中出口，末项无条件兜底。停帧局部结果不存入工程。见[操作指南](../../skills/ii-mcp-ops/references/mcp-workflow.md#停帧互动-v1)与[可执行样例](../../InfiniteInteraction/__tests__/integration/activity.test.ts)。

放置目标可为每个计数选项设置状态图 `assetId`，并以 `transition.assetId` 绑定同项目视频。放置成功后只在图层区域静音播放对应短片，结束或出错显示该次状态图。撤销不重播，回显只使用状态图。缺少动作或预设时，创作端应先报告能力缺口，保留原工程，见[能力检查](../../InfiniteInteraction/shared/activity-client.ts)。

## 互动组件、媒体时钟和本机检查点

先用 mcp_get_account 读取 capabilities.advanced 中的 temporal、components 和 checkpoints，核对模式、SDK 主版本、动作及限制。服务未声明所需能力时保留原工程。旧的 activities 仅说明第一版预设。

- mcp_put_interaction_package 校验并登记项目内不可变源包。mcp_list_interaction_packages 分页查清单，mcp_get_interaction_package 按摘要取回源包。同键同版本异内容须另建版本。包限制为 64 文件、清单与文件正文 UTF-8 共 5 MiB，HTTP 请求还受传输上限约束。大包通过工作台导入。
- 在提案中用 activity.upsert 设置 version 2、kind、mode、命名出口和连接。component.patch 修改单实例配置。预演并应用后按 idMap 和新修订回读。原生模式的子窗使用片段相对秒，模拟推进使用场景秒。不要用系统时间决定结算。
- checkpoints.set 配置作者策略，mcp_get_checkpoint_policy 只读策略。mcp_simulate_playthrough 的 temporal、component、save、restore 步骤仅在模拟会话生效。组件步骤提交摘要、序号和声明结果，服务端不执行作者源码。模拟不能访问本机玩家档，也不能证明点击位置、手势、音画或真实持久化。
