# 玩法与成就

画面物件查阅用 inspect、可改选用 select、限时长按用原生时序目标。可同时操作的停帧项放在不同轨道，时间有共同交集，分别定位且不得遮挡。若原生能力无法表达连续拖动比对，独立一幕使用 [SDK 2](web.md)。

[计分和长按模板](../examples/p1-tracks.mjs)提供 achievements()、hudTrack(sceneId,duration) 和 holdTrack(startTime,duration,holdSeconds)。将返回的定义放 project.achievements，轨道放入本幕 tracks。设置上限和目标为 2，初始值为 0。示例中 B 仅 effectExit 为 match 对应的提交触发 effects，C 长按达标再加 1。公式 X+1 表示当前值增加 1，无需脚本。达成后一局保留状态，重新开始清零。

计分事件核对实际条件。操作中间态和超时不应误得成功分。重复提交同次事件不重复计分。需要跨次进入只计一次时设稳定 milestone。检查进入、重入、回看、重做和重开。把可见提示、退出、成功、失败、超时的目标 ID 交给装配。四条路线逐一核对[交付矩阵](delivery.md)。
