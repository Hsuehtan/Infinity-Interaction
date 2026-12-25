# Web 玩法

[可编辑样例](../examples/p1-gameplay.mjs)展示两图比对。按本地 JSON 包组织 manifest 与 files，使用 sdkMajor 2、packageKey 和递增 packageVersion，指定入口、输入方式、参数、资源、返回字段和 exits。文件只含允许的静态内容。不要直接运行工程提供的源代码。宿主仅在玩家进入或作者主动试用时通过隔离容器执行，禁止联网、打开新页面或读取父页面。

用随包 bin/node 从 [玩法校验模块](../launcher/gameplay.mjs) 调用 packWeb(raw,record)，取得规范包 pkg、digest 和 activity。给新版本另起文件 gameplay/摘要.json 存 pkg，登记 packages 中的 digest 和 relativePath；同一摘要复用既有包，不覆盖旧版本。以[样片 B 幕](../examples/night/project.json)为准设置 data.gameplayMode 为 external，绑定资源槽 resources.left.assetId 与 resources.right.assetId。片段使用 type button、activity.version 2、kind component。每个需跳转的出口取消 resume 并接线。该幕不得再混入原生互动，隐藏禁用也算。涉及原有互动时先保留副本并确认替代范围。

等 ii.ready，再从 ctx.resources 读取资源。一次提交示例为 `await ii.submit({exit:'match',outputs:{aligned:true}})`。避免连点重发，失败应恢复交互并提示。单独试用先绑定必需资源，然后分别核对触摸、键盘、提交和失效退出。再进整剧，核对结果、分数与恢复。凭据、主机路径和未声明输出不可进入包。
