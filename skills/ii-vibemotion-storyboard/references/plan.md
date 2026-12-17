# 分镜与机器计划如何对应

将 `storyboard.md` 和 `motion-plan.json` 放在同一工程根。前者写导演意图、镜头编号、依据与待确认事项，后者记录帧数、构图资产、声音、外框与出口。`rect` 确定外框，`hit` 给出实际轮廓。用 `sceneKey / clipKey / interactionId / targetId` 关联旁表，逐项定位时再加选项 ID。漏交椭圆或凹形轮廓须补齐后装配。用相同 `sceneKey / clipKey` 对照两份产物。一个片段内部的镜头用具名 `cues` 标识，例如 `YES.tile`。一行对白或一次推镜不必产生一个独立 MP4。

| 字段 | 写法与用途 |
| --- | --- |
| `version`、`canvas` | 动效计划版本 `2`。整部工程用同一正整数 `fps`。`width`、`height` 为正偶数，填最终画幅。 |
| `resources` | 按稳定键声明 `{kind,path}`。`kind` 为 `image`、`audio` 或 `font`，`path` 是工程内相对路径。设计时可先规划落盘位置，生产前补齐文件。来源、许可、真实设定身份和裁切要求记在作者分镜里。 |
| `style`、`art`、`copy` | 示例的 `style` 含色板与 CSS 中文字体栈。每段 `art` 将槽名映射到图片资源键。每段 `copy` 放台词与字幕，教学模板可在 `data` 存放试验输入或图表序列，例如 `{"incoming":12,"capacities":[8,14],"scaleMax":16}`。同屏对照沿用共同刻度。换画幅时重排构图，再测热区。 |
| `clips[]` | 每段写唯一 `clipKey`、所属 `sceneKey`、`template`、`sceneStartFrame`、`frameCount`。同一场景多段按场景起帧排序，前段 `exit.type=continue`，最后一段给出场景去向。常用稳定键由英文、数字、连字符、下划线组成。 |
| `cues`、`audio[]` | `cues` 是镜内“事件名 → 从零计的整数帧”。横屏模板将额外的旁白与观察点命名为 `mark_…`，如 `mark_firstSpill`；这些帧参与顺播／跳帧检验。声音事件 `{asset,at,gain}` 同样采用片段本地帧，可选 `sourceStartFrame` 和 `lengthFrames` 以工程帧率裁取音源。增益是线性倍率。 |
| `activities[]` | 每个互动填写 `interactionId`、`label`、片段内的帧窗口 `window`、`activity` 和 `connections`。同屏多任务分条写，分别指定 `trackId`。纯观看段省略此数组。 |
| `exit` | `end` 结束，`next` 指向确定的 `to`，`continue` 接本场下一段。出口全由互动接管时用 `activity`，至少一个互动能在所有结果下离开当前场景。目标填场景键。仅分发局部工程时，外部目标在根级 `externalScenes` 列出。 |

帧区间采用 `[in,out)`。在 24 fps 时，17 秒有 408 帧，最后一个可见帧是 407。13–17 秒写 `[312,408]`，允许点击到帧 407。源素材时长为 `frameCount/fps`。素材放进场景后，窗口开始秒为 `(sceneStartFrame + in)/fps`，持续秒为 `(out-in)/fps`。换算时首尾各取到毫秒再求差，避免相邻窗口错位。停帧互动的第一帧是要保住的构图，窗口长度不限制思考时间。计时互动的 `targets[].window` 若填写，单位是从互动起点算起的秒，和外层片段帧号分开。

矩形 `{x,y,width,height}` 相对**完整成片**，左上角为原点，坐标范围 0–1。禁止用浏览器可视区、带黑边的预览外框或截下来的局部图量取。检查窗口首、中、末帧的同一块实体。重新裁剪或换构图后重测。代码工程内的素材键、场景键与播放器 `assetId`、`sceneId` 分栏保存。

计时出口分别走最早成功、最晚成功、无操作三条路。暂停选择则验证立即选择、延迟选择和持续等待。要比较两次作品时，核对来路是否保留首版及改版；可随时退出时，核对各阶段出口。对每种路线都标出能否提前泄露结局、声音是否被截在词中、下游第一眼是否足以解释结果。把待验项移交 G2。[整份可运行计划](../../ii-vibemotion-production/assets/sound-cabinet/motion-plan.json)

只交脚本也能自查。将同包的 `vm.mjs` 和 `plan.mjs` 放在同一工具目录，运行 `node tools/vm.mjs plan film`，其中 `film` 是仅含计划和作者分镜的目录。这一步读取设计合同。生产时再用 `validate` 核实文件，用预览核实具体模板支持的动作名与素材槽。[渲染入口](../../ii-vibemotion-production/references/rendering.md)

## 从帧计划到互动

每条 `activities[]` 的动作数据直接用 [MCP 活动结构](../../ii-mcp-ops/references/mcp-workflow.md)。`interactionId`、`record` 在作品内各自唯一。需要分流的每条出口按 `connections[].exitId` 连接到 `targetSceneId` 的场景键。原地续播的出口使用 `resume: true`，不要连线。计划中的场景、轨道和素材标识在装配时换成真实 ID 或本次命令的临时引用。

- **停帧选择**。用 `activity.version: 1`，每个决定在同一 `select` 中填写选项 ID、标签与定位。用 `exits[].when.field` 指向目标 ID，`equals` 匹配选项 ID，最后一个出口不加条件。点击即跳用 `completion: "auto"`，需改选用 `"submit"`。《三号声筒》OPEN 在 `[528,552]` 的第 528 帧暂停，点击照片或试音分别进入 FIND_A、FIND_B。
- **计时行动**。用 `version: 2, kind: "native"`，写清边播边计时 `playing` 或停下倒计时 `paused`。MEET 在 `[312,408]` 内点中筒口椭圆，`action: "tap"` 成功去 YES，`timeout` 去 LATE。连续点击填目标的 `clickCount`，键位用 `key`，长按用 `action: "hold"` 和实际阈值。画面构图按真实动作时长复核。
- **受限组件**。仅在原生动作无法表达核心任务时，按 `version: 2, kind: "component"` 提交清单、摘要和资源绑定。没有可验证的组件包时将开发需求留在分镜工作页，清楚标注尚未装配。
- **多轨与改作**。独立任务分别放到重叠的停帧轨，同一决定的互斥选项仍在同一目标里。普通图上单选设置 `layout: "objects"`，每个选项给出自己的 `rect`。已上线内容改作时复核 `record`、目标 ID、选项 ID、跳转、计分、取消和记录依赖。

运行 `node tools/vm.mjs operations film` 可在渲染前预览所有 `activity.upsert` 草案。此命令仅打印本地 JSON。按工程实际映射绑定各字段，补上关联媒体片段，校对真实工具 Schema 和出口后再提交。互动层由播放器绘制，影像模板与互动数据分别编辑。原始帧和音效不因装配而改写。

## 场内操作交接

旁表按镜头与片段键关联，记录导演意图、证据和验证结果。

每镜先写角色目标、可见依据和操作后果。按场景键、片段键、目标键交接帧率与首末帧、出现／可辨／可操作／反馈时点、画幅内归一化外框与真实命中轮廓、避让区、底图及局部素材、输入和等效操作、初值与提交值、撤回、重入及退出。无必要操作的镜头自动续播，不为凑选项添加重复静图重看。

并列写出理想操作、已发现能力可实现的版本、实际损失。缺能力时保留原稿，写清丢失的动作、最小通用改动与第二个使用场景。作品内样式跟随画面，工作台样式遵守编辑器规范。
