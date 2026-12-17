# 五场景双结局 · 闸门救援

这是一份本地可解析的调用示例。先从工作台现有项目中查找目标，或在授权范围内用 `mcp_create_project_proposal` 创建标题为「闸门救援」的 `16:9`、`zh-CN` 项目。使用新 UUID 作为幂等键，应用提案后读取项目 ID 和当前修订号。以下假定项目为空，已有起点请复用并调整相应操作。

## 准备镜头

| 场景 | 素材时长 | 玩家看到或做什么 | 去向 |
| --- | --- | --- | --- |
| start | 4 秒 | 水位上涨，救援艇被闸门挡住 | 自动进入决策 |
| decision | 6 秒 | 第 1 秒停帧。选择尝试救援或撤回 | 救援进控制台，撤回进失败结局 |
| action | 8 秒 | 第 2 至 6 秒内点亮面板上的圆形开关 | 命中开闸，超时关闭 |
| win | 4 秒 | 闸门升起，救援艇驶出，显示达成 | 结束 |
| lose | 4 秒 | 闸门上锁，远处警报熄灭。镜头同时适用于撤离和超时 | 结束 |

**已有美术或成片**　检查 `mcp_list_assets` 中已有文件。缺少时计算各文件的字节数、MIME 和 SHA-256，通过 `mcp_create_upload` 获取同源 PUT 地址，上传后用 `mcp_get_upload` 查询。只采用 `ready` 素材，用 `mcp_inspect_asset` 核对构图和可用时长。

**工坊生成**　确认人物与闸门的画风，使用 `reference.upsert` 保存名称、介绍和参考图。按[工坊生成](mcp-workflow.md#工坊生成)查询模型、估价、准备、应用及轮询。先制作一段控制台样片，核实目标在窗口内稳定，画面没有烘焙按钮、倒计时或计分文字。用实际参考素材和模型允许的 `role` 生成其余镜头。供应商已成功但素材缺失时仅恢复入库。

## 装配提案

下面是 `mcp_create_edit_proposal` 的完整参数。将 `projectId`、`baseRevision`、`idempotencyKey` 和 5 个 `assetId` 替换为真实值。素材 ID 尾号 1–5 依次对应上表五个场景。每段的 `sourceStart` 为源素材时间，选用的视频必须覆盖目标长度。先检查服务上限，若需分批则按依赖顺序提交，每批取得真实 ID 后再编排下一批。

```json
{
  "idempotencyKey":"11111111-1111-4111-8111-111111111111",
  "projectId":"22222222-2222-4222-8222-222222222222",
  "baseRevision":0,
  "summary":"装配闸门救援五个场景、一个选择、一处限时开关和救援进度",
  "operations":[
    {"type":"scene.create","sceneId":"new:start","kind":"start","title":"警报响起","position":{"x":0,"y":0}},
    {"type":"scene.create","sceneId":"new:decision","kind":"scene","title":"是否救援","position":{"x":300,"y":0}},
    {"type":"scene.create","sceneId":"new:action","kind":"scene","title":"开启闸门","position":{"x":600,"y":0}},
    {"type":"scene.create","sceneId":"new:win","kind":"end","title":"救援成功","position":{"x":900,"y":0}},
    {"type":"scene.create","sceneId":"new:lose","kind":"end","title":"闸门关闭","position":{"x":900,"y":300}},

    {"type":"media.insert","sceneId":"new:start","clipId":"new:introFilm","assetId":"33333333-3333-4333-8333-333333333331","role":"main","startTime":0,"sourceStart":0,"duration":4},
    {"type":"media.insert","sceneId":"new:decision","clipId":"new:decisionFilm","assetId":"33333333-3333-4333-8333-333333333332","role":"main","startTime":0,"sourceStart":0,"duration":6},
    {"type":"media.insert","sceneId":"new:action","clipId":"new:actionFilm","assetId":"33333333-3333-4333-8333-333333333333","role":"main","startTime":0,"sourceStart":0,"duration":8},
    {"type":"media.insert","sceneId":"new:win","clipId":"new:winFilm","assetId":"33333333-3333-4333-8333-333333333334","role":"main","startTime":0,"sourceStart":0,"duration":4},
    {"type":"media.insert","sceneId":"new:lose","clipId":"new:loseFilm","assetId":"33333333-3333-4333-8333-333333333335","role":"main","startTime":0,"sourceStart":0,"duration":4},
    {"type":"scene.set_duration","sceneId":"new:start","duration":4},
    {"type":"scene.set_duration","sceneId":"new:decision","duration":6},
    {"type":"scene.set_duration","sceneId":"new:action","duration":8},
    {"type":"scene.set_duration","sceneId":"new:win","duration":4},
    {"type":"scene.set_duration","sceneId":"new:lose","duration":4},
    {"type":"exit.set","sourceSceneId":"new:start","exit":{"kind":"default"},"targetSceneId":"new:decision"},

    {"type":"achievement.upsert","definition":{"id":"new:progress","name":"救援进度","description":"决定救援得 1 分，成功开闸再得 1 分","min":0,"max":2,"initial":0,"target":2}},
    {"type":"achievement-component.upsert","component":{
      "id":"new:panel","name":"救援状态","width":320,"height":64,
      "layers":[{"type":"text","id":"new:status","name":"状态文字","x":0,"y":0,"width":320,"height":64,"rotation":0,"opacity":1,"visible":true,
        "tokens":[{"type":"text","text":"救援进度 "},{"type":"binding","achievementId":"new:progress","field":"value"},{"type":"text","text":" / 2"}],
        "fontSize":24,"fontFamily":"sans-serif","color":"#E8F5F7","align":"center","bold":true}]
    }},
    {"type":"achievement-clip.insert","sceneId":"new:action","clipId":"new:actionHud","componentId":"new:panel","startTime":0,"duration":8,"rect":{"x":0.04,"y":0.04,"width":0.25,"height":0.09}},
    {"type":"achievement-clip.insert","sceneId":"new:win","clipId":"new:winHud","componentId":"new:panel","startTime":0,"duration":4,"rect":{"x":0.04,"y":0.04,"width":0.25,"height":0.09}},
    {"type":"achievement-clip.insert","sceneId":"new:lose","clipId":"new:loseHud","componentId":"new:panel","startTime":0,"duration":4,"rect":{"x":0.04,"y":0.04,"width":0.25,"height":0.09}},

    {
      "type":"activity.upsert","sceneId":"new:decision","interactionId":"new:plan",
      "label":"决定下一步","startTime":1,"duration":4,"relatedMediaClipId":"new:decisionFilm",
      "activity":{
        "version":1,"record":"route","minimum":1,"completion":"auto",
        "targets":[{
          "id":"answer","kind":"select","layout":"objects","name":"选择行动","feedback":"","required":true,
          "rect":{"x":0.08,"y":0.7,"width":0.84,"height":0.16},
          "options":[
            {"id":"rescue","label":"前往控制台","authorAlias":"救援路线","rect":{"x":0.08,"y":0.7,"width":0.38,"height":0.16},
             "style":{"normal":{"fill":"#17373E","opacity":0.94,"stroke":"#94C6C7","strokeWidth":2,"color":"#F2FCFB","fontSize":18,"radius":14,"showLabel":true},"pressed":{"fill":"#30565C"}},
             "effects":[{"achievementId":"new:progress","formula":"X+1"}]},
            {"id":"leave","label":"撤回安全区","authorAlias":"撤离路线","rect":{"x":0.54,"y":0.7,"width":0.38,"height":0.16},
             "style":{"normal":{"fill":"#1B2931","opacity":0.94,"stroke":"#8198A8","strokeWidth":2,"color":"#EBF4FC","fontSize":18,"radius":14,"showLabel":true},"pressed":{"fill":"#384A56"}}}
          ]
        }],
        "exits":[{"id":"toGate","name":"前往控制台","when":{"field":"answer","equals":"rescue"}},{"id":"toShelter","name":"撤回安全区"}]
      },
      "connections":[{"exitId":"toGate","targetSceneId":"new:action"},{"exitId":"toShelter","targetSceneId":"new:lose"}]
    },
    {
      "type":"activity.upsert","sceneId":"new:action","interactionId":"new:gate",
      "label":"启动闸门","startTime":2,"duration":4,"relatedMediaClipId":"new:actionFilm",
      "activity":{
        "version":2,"kind":"native","mode":"playing","record":"gateResult",
        "targets":[{
          "id":"switch","kind":"inspect","name":"闸门开关","label":"开闸","feedback":"闸门启动",
          "action":"tap","window":[0,4],"rect":{"x":0.41,"y":0.34,"width":0.18,"height":0.32},"hit":{"type":"ellipse"},
          "style":{"normal":{"fill":"#14343B","opacity":0.84,"stroke":"#95D3CE","strokeWidth":2,"color":"#E3F6F3","fontSize":18,"radius":100,"showLabel":true},"pressed":{"fill":"#32625E"}}
        }],
        "completion":{"any":true},
        "exits":[{"id":"opened","name":"闸门开启"}],
        "timeout":{"id":"closed","name":"闸门上锁"},
        "effects":[{"achievementId":"new:progress","formula":"X+1"}]
      },
      "connections":[{"exitId":"opened","targetSceneId":"new:win"},{"exitId":"closed","targetSceneId":"new:lose"}]
    }
  ]
}
```

选择片段在第 1 秒停下等待玩家，4 秒占轨长度不构成作答倒计时。选项 `rescue` 独立增加 1 分。这里有且仅有两个有效选项，第一条匹配 `rescue`，其余进入 `toShelter`。增加选项时重新检查每条条件和最后一条的目的地。计时片段只在成功时增加 1 分，超时保留已得分。

## 回读并替换 ID

检查提案校验结果。将提案的真实 `proposalId` 和对应 `payloadHash` 作为 `expectedPayloadHash` 发送给 `mcp_apply_proposal`。以下模拟使用短名便于对照。提交前务必完成替换。

| 模拟中的键 | 替换规则 |
| --- | --- |
| `projectId`、`expectedRevision` | 当前项目 UUID 和应用提案后实际读取的修订号 |
| 各步 `sceneId`、`expectedEndSceneId` | 如 `action` 替换为 `result.idMap["new:action"]`，其余场景同理 |
| `interactionId` | `plan`、`gate` 分别取 `result.idMap["new:plan"]`、`result.idMap["new:gate"]` |
| `achievementId` | `progress` 取 `result.idMap["new:progress"]` |
| `targetId`、选项 `value` | `answer`、`switch`、`rescue`、`leave` 是活动内 ID，保持原值 |

用 `mcp_get_scene` 的 `clips` 和 `summary` 对照素材、选择、时序、出口和绑定。检查 `mcp_list_achievements` 与 `mcp_get_achievement_component`。先执行 `mcp_validate_project` 的 `structure` 校验，解决阻断项。

## 三条模拟

每个 JSON 各调用一次 `mcp_simulate_playthrough`，每次从起点重放。验证分支和计分，不能只看最终场景。

### 救援成功

```json
{
  "projectId":"22222222-2222-4222-8222-222222222222","expectedRevision":1,"expectedEndSceneId":"win",
  "steps":[
    {"type":"advance","sceneId":"start","toTime":4},
    {"type":"finish_scene","sceneId":"start"},
    {"type":"advance","sceneId":"decision","toTime":1},
    {"type":"activity","sceneId":"decision","interactionId":"plan","action":"set","targetId":"answer","value":"rescue","point":{"x":0.27,"y":0.78}},
    {"type":"advance","sceneId":"action","toTime":2},
    {"type":"temporal","sceneId":"action","interactionId":"gate","action":"tap","targetId":"switch","time":3,"x":0.5,"y":0.5},
    {"type":"advance","sceneId":"win","toTime":4},
    {"type":"finish_scene","sceneId":"win"}
  ],
  "expectedAchievements":[{"achievementId":"progress","value":2,"achieved":true}]
}
```

### 进入控制台后超时

```json
{
  "projectId":"22222222-2222-4222-8222-222222222222","expectedRevision":1,"expectedEndSceneId":"lose",
  "steps":[
    {"type":"advance","sceneId":"start","toTime":4},
    {"type":"finish_scene","sceneId":"start"},
    {"type":"advance","sceneId":"decision","toTime":1},
    {"type":"activity","sceneId":"decision","interactionId":"plan","action":"set","targetId":"answer","value":"rescue","point":{"x":0.27,"y":0.78}},
    {"type":"advance","sceneId":"action","toTime":2},
    {"type":"temporal","sceneId":"action","interactionId":"gate","action":"tick","time":6},
    {"type":"advance","sceneId":"lose","toTime":4},
    {"type":"finish_scene","sceneId":"lose"}
  ],
  "expectedAchievements":[{"achievementId":"progress","value":1,"achieved":false}]
}
```

### 主动撤离

```json
{
  "projectId":"22222222-2222-4222-8222-222222222222","expectedRevision":1,"expectedEndSceneId":"lose",
  "steps":[
    {"type":"advance","sceneId":"start","toTime":4},
    {"type":"finish_scene","sceneId":"start"},
    {"type":"advance","sceneId":"decision","toTime":1},
    {"type":"activity","sceneId":"decision","interactionId":"plan","action":"set","targetId":"answer","value":"leave","point":{"x":0.73,"y":0.78}},
    {"type":"advance","sceneId":"lose","toTime":4},
    {"type":"finish_scene","sceneId":"lose"}
  ],
  "expectedAchievements":[{"achievementId":"progress","value":0,"achieved":false}]
}
```

## 实机试玩与交付

检查三条结果的 `passed`、每步 `trace`、`final.achievements`、`coverage` 和 `limitations`。解码并合并三次 `testedOutputs` 后应覆盖开场、两个选择和成功及超时共五条连线。

用 `mcp_get_preview` 打开合成播放器，测停帧、开关外角误触、第 2 秒及第 6 秒前的最后一次可用输入、第 6 秒无操作超时。检查进度从 0 到 1 到 2，撤离与超时场景的读数分别为 0 和 1。按实际影片校正位置、明暗、字号和 HUD 避让。确认「看到闸门 → 选择 → 操作 → 结果」连贯后再扩展素材。

交付项目与修订号、入口、模拟和实测证据、未测项。只要求试玩时使用私有预览。冻结、私有导出和公开发布按各自授权执行。
