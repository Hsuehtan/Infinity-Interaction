# 互动样式、成就与回读

连接 `/api/mcp/v2`，读取 `mcp_get_account.capabilities` 下的 `activities.primitives`、`advanced` 与 `gameCreation`，核对目标、状态、时序动作、成就、图层和模拟能力。所有更新都走[编辑提案](mcp-workflow.md#提案)，提交前再核对本次 `tools/list` 的字段及上限。

## 修改既有片段

1. 读取当前项目 `revision`。用 `mcp_get_scene` 的 `summary` 查轨道及各出口的目标场景，用 `clips` 分页取回完整 `activity`、`interactionId`、`trackId`、`label`、时间、关联媒体和复核标记。检查 `editable`、`unsupportedFieldsPresent` 及轨道锁。切勿用片段摘要覆盖整个对象。
2. 工作台右键「重命名」修改作者别名。MCP 的 `activity.upsert` 顶层 `authorAlias` 使用 1–80 个字符，`null` 清除。选项的 `authorAlias` 用于编辑时识别，`label` 是玩家看到的文案。
3. 改单个原生目标优先用 `activity.target.patch`。选择的各项放在 `targets[].options[]`。要改选项文案、独立计分、去向或时间窗口，读取后合并变更，使用 `activity.upsert` 传完整定义，保留其他目标、选项、出口、计分和轨迹。分支按 `exitId` 指定连接，`resume: true` 的出口不要连线。
4. 同一场景的不同选项各自设置目的地。检查 `when.field` 是有效目标、`equals` 是正确选项 ID。清除单独去向时移除这条条件出口与对应连接，保留末尾未加条件的出口。先确认其他选项没有依赖该出口。应用后检查 `summary.outputs`、`clips` 和 `mcp_get_project` 的 `edges`。
5. 修改成功后检查 `result.revision` 与 `result.idMap`，用真实项目对象 ID 回读原有和新增对象。`TRACK_LOCKED` 时保留锁定内容。服务要求复核时先在实际画面检查位置和时机。

## 视觉与命中

- 在选项或目标的 `style`、片段的 `submitStyle` 内使用 `normal`、`hover`、`pressed`、`focus`、`done`、`disabled`。每个状态可设 `fill`、`stroke`、`color` 六位十六进制颜色，`opacity` 0–1、`strokeWidth` 0–12、`fontSize` 10–96、`radius` 0–100、`showLabel` 布尔值。按对应操作实际支持的字段发送。
- 暗画面优先从局部背景取低明度底色，以较亮的同色系描边和文字区分。选中、按下与完成状态应能凭形状、描边或符号分辨。用输入设备和目标屏幕确认可读性，不以预设色替代实测。
- `hit` 可以为矩形、椭圆或多边形。多边形 `points` 是相对外框的 0–1 坐标，至少 3 个点，不自交，上限按 `maxPoints`。模拟动作的坐标则是相对于**整幅画面**。文字列表用控件本身选择。物件选择为每个选项写独立的 `rect` 及可选 `hit`。
- 时序目标以 `frames` 表示各时点外框。调整素材或剪切位置后复核首个可点帧、最后可点帧与轨迹拐点。`showCueLabel` 管理操作提示，`showCountdown` 管理时间提示，`hint` 和 `keyLabel` 使用短文案。与背景融合时仍需让玩家知道点哪里、做什么。
- `activity.target.patch` 只对指定目标修改。`style` 内字段按状态合并，`style: null` 清除该目标全部样式覆盖，`hit: null` 恢复默认轮廓。省略的补丁字段保留原值。此语义仅适用于补丁，完整定义要保留原有配置。

下例是一个 `operations` 成员，改的是[闸门救援](example.md)的开关，应用前替换 `sceneId` 和 `interactionId`。`targetId` 保留目标原值。

```json
{
  "type":"activity.target.patch",
  "sceneId":"action",
  "interactionId":"gate",
  "targetId":"switch",
  "style":{"focus":{"stroke":"#D5FFFC","strokeWidth":3},"pressed":{"fill":"#31545B"}},
  "hint":"点亮开关",
  "errorHint":"请点圆形开关"
}
```

## 成就何时生效

先定好计分时机，选择相应字段。每项效果用 `{achievementId,formula}` 表达。`X` 表示触发前数值。增加 5 用 `X+5`，减少 2 用 `X-2`，设为 3 用 `3`。支持数字、四则运算、括号和负号。禁用脚本。先用初始值及其他可达值试算，再在真实分支核对边界和四位小数。

| 设计目标 | 编辑位置 | 必测路径 |
| --- | --- | --- |
| 完成互动后统一计分 | `activity.effects` | 通过提交才结算。取消、仅回看和练习不计分 |
| 单个选择项加减分 | `activity.targets[].options[].effects` | 用同一个 `select`。先改选再确认，检查只应用最终选中的效果 |
| 计时动作中指定目标计分 | `activity.targets[].effects` | 触发该目标且成功完成本段才应用。另测没有命中和超时 |
| 时序片段超时计分 | `activity.upsert` 操作顶层 `timeoutEffects` | 指定无操作路径，确认未同时结算成功效果 |
| 同局仅首次成功计分 | `activity.milestone` | 对相同计分事件用同一稳定键。核对重做不重复计分，超时不套用成功去重 |

同一次结算避免给同一指标重复公式。需要按选项分别得分时，将不同效果放在对应选项上，检查片段通用效果是否也会命中。自定义组件的回看片段不新增计分。检查 `diagnostics`，计算失败不能当作有效得分。达到目标后即使数值下降也要核对本局达成状态。

## 定义、组件与展示位置

读取操作需要 `projectId`。带当前 `expectedRevision`，列表按 `nextCursor` 翻页。

- `mcp_list_achievements` 返回指标定义、引用数量与 `uses`。
- `mcp_list_achievement_components` 返回组件 ID、名称、尺寸和指标引用。`mcp_get_achievement_component` 带 `componentId`，读取全部图层和绑定。
- `mcp_get_scene` 的 `clips` 视图列出时间线上的成就片段及布局。不可只创建指标和组件而漏挂载。

| 编辑操作 | 内容 |
| --- | --- |
| `achievement.upsert` | `definition` 含 `id/name/description/min/max/initial/target`。范围要容纳初始值与目标 |
| `achievement-component.upsert` | `component` 含 `id/name/width/height/layers`。文字层用 `tokens` 绑定指标，进度层指定 `achievementId`，SVG 层使用已入库项目素材 |
| `track.create` | `role: "achievement"`，按需显式指定展示轨 |
| `achievement-clip.insert` | `sceneId/clipId/componentId/startTime/duration/rect`，可选 `trackId/rotation/opacity/enabled/hidden` |
| `achievement-clip.update` | `sceneId/clipId/patch`，只修改 Schema 允许的时间、外框、角度、透明度和显隐 |
| `achievement-clip.remove` | `sceneId/clipId`，仅移除场景中的挂载 |
| `achievement-component.remove`、`achievement.remove` | 按 `id` 删除。先查 `uses`，处理引用，遇到 `ACHIEVEMENT_IN_USE` 时据返回定位 |

组件及图层尺寸用画布像素，挂到影片上的 `rect` 用归一化坐标。定义、组件、图层、绑定以及计分可在同一提案按依赖顺序使用唯一 `new:` 引用。完整可执行参数见[五场景双结局](example.md#装配提案)。

## 覆盖验证

`mcp_simulate_playthrough` 的 `expectedAchievements` 每项带真实 `achievementId`，至少指定 `value` 或 `achieved`。核对 `initialAchievements`、`trace[].achievements.before/after/changes` 和 `final.achievements`。仅数值或达成状态变化时应出现 `changes`。预期值不符时查看 `ACHIEVEMENT_ASSERTION_FAILED`，结算异常时查看 `ACHIEVEMENT_SETTLEMENT_FAILED`。即便到达结局也不能忽略这些诊断。

读取片段后，分别检查保存字段和实际合成画面。在 `mcp_get_preview` 检查字幕与计分面板避让、鼠标和触屏的命中、键位的反馈和每个结果的可读性。素材抽帧看不到互动覆盖层。
