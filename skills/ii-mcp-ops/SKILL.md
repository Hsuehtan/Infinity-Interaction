---
name: ii-mcp-ops
description: 连接 Infinite Interaction MCP V2，创建或更新作品、上传与生成素材、统一装配 activity 互动片段、配置成就和本机存档，执行模拟、预览与授权交付，并恢复冲突或中断的操作。
---

# MCP 连接与创作

处理工作台、Agent 和导入作品时，始终按同一份互动数据读写。实现游戏或教育互动、修订分支、接入计分、验证玩法和恢复请求时使用本 Skill。它可独立使用，无需项目源码、额外 Skill 或预装账号配置。

## 先核验再写入

1. 复用已连接工具。首次连接按[连接指南](references/connection.md)操作。使用 Streamable HTTP 和 Bearer，凭据放到安全存储或客户端继承的环境变量中。
2. 运行 `tools/list`、`mcp_get_account`、`mcp_list_projects`。确认身份、项目归属、API 版本、`confirmationPolicy`、`capabilities` 和 `limits`。按服务真实返回发现工具与字段。
3. 按[操作指南](references/mcp-workflow.md)读完项目及场景，记录 `revision`、已有片段、出口、成就、引用和存档策略。修改现有项目必须保留未要求改变的内容。缺能力时报告具体缺口并继续独立工作。
4. 准备编辑提案，检查返回结果，按 `agent_managed` 策略在授权范围内执行。后续调用使用真实 `result.idMap` 与最新修订号。相同请求重试沿用幂等键，超时先查状态。发生并发冲突时重新读取项目并合并意图。
5. 生成前阅读[设定入库规范](references/references.md)并查实际模型的参考角色和组合限制。抽帧经检查和入库才能作为参考。只在已授权预算内提交。轮询遵守服务提示，供应商已成功的任务只恢复入库。

## 互动统一使用 activity

- 使用 `activity.upsert` 创建和整体更新片段。停帧操作用 `version: 1`，计时动作用 `version: 2, kind: "native"`，外部玩法用 `version: 2, kind: "component"`。这些字段描述动作如何执行，按玩法选择，和作品创建时间无关。
- 为每个片段交接场景和片段 ID、开始和结束秒数、清晰可辨时点、可操作时段、目标、真实命中轮廓、声音与反馈、结果记录、分支和计分。选择的各个选项放在同一个 `select` 里。需要玩家一起完成的多项操作分别放在有共同时间的互动轨上。无操作的镜头直接续播。
- 参阅[停帧操作](references/mcp-workflow.md#停帧互动-v1)、[计时与组件](references/mcp-workflow.md#计时与组件)、[成就与样式](references/creation-api.md)。第一次装配可照[闸门救援的完整步骤](references/example.md)替换素材与真实 ID。
- 已有片段以 `mcp_get_scene` 返回的 `activity` 和场景出口为准。只改一个目标优先用 `activity.target.patch`，仅改组件参数或资源用 `component.patch`。禁止把选项重新拆成多个按钮或用其他命令绕开同一套玩法校验。

## 验收与交付

先做一个完整的“发现线索 → 操作 → 后果”片段。每次变更后分别记录结构校验、各分支模拟、真实合成播放器的点击和可读性。补测拒绝提交、超时、重复输入、返回与重做。涉及本机续玩时核对保存策略，不读取玩家的本机档。只有真实试玩才能确认触控、动效、计时手感和画面遮挡。

交付入口、修订号、覆盖结果、未测环境及恢复办法。区分私有预览、私有工程包、冻结快照与公开发布。只在获得对应授权时外发。

## 每幕的玩法选择

每幕先读 gameplayMode。原生 native 使用停帧或计时互动。外部 external 整幕只挂 SDK 2 Web 玩法，隐藏、禁用、分轨和错时均不能与原生混用。外部实例可以首尾相接。两种场景之间只传已确认的 record 和 field，指定类型与未经过来源时的 empty 值。

先查 capabilities.advanced.components。用 mcp_put_interaction_package 登记 {projectId,package:{manifest,files}}，通过 mcp_get_interaction_package 按 digest 读回。超过 JSON 请求限制时使用能力返回的 transfer 路径，携带原 MCP 授权、Content-Length 和 X-Content-SHA256，以 PUT 发送 ZIP、JSON 或 HTML，单 HTML 可用 X-Complete-Selector 指定 #id。文件传输上限 8 MiB，包内容上限 5 MiB、64 文件。上传不改变修订或玩法。

同一个 mcp_create_edit_proposal 提交 scene.gameplay {sceneId,gameplayMode}、interaction.remove、activity.upsert 与必要连线。显式列出替换影响，保留其他场景。外部实例填 version 2、kind component、mode、manifest、digest、params、resources、inputs、record、exits。playing 要有 timeout。用 component.patch 修改实例参数、资源或外框。模拟 component 填 sceneId、interactionId、digest、seq、exit、outputs，只验证宿主。用已登录浏览器打开 mcp_get_preview，实测鼠标、键盘、触控、离场和重入。
