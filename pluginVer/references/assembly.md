# 场景剪辑与装配

以 [工程写入](edit.md) 为准，按镜头表插入 media 主画面、overlay 叠画、audio 声音、interaction 操作、achievement 组件、subtitle 字幕。每个轨道、片段和连线有稳定 ID，已存在的不要改号。视频源时间按 sourceStart + (当前幕时间 − startTime) × playbackRate 计算，出点不含最后边界。核对原片范围、静音和声画同步。

以下示例按原片时间标注，关联视频移动、裁剪和变速后重新计算显示时段。mediaClipId 是同幕视频或音频片段 ID。删除该字段时使用本幕时间，适合静态结局。请勿同时保存转换后的显示时间。画面上方用 top，下方用 bottom。右侧或下方需为交互留白。

```json
{"type":"subtitle","id":"dialogue","name":"对白","clips":[{"type":"subtitle","id":"caption-1","mediaClipId":"shot-A","text":"渡轮正在呼叫","position":"top","startTime":12.5,"duration":1.5}]}
```

编辑器工具栏「字幕」下拉可定位可见字幕。切片、删除或替换源时重查字幕绑定。片段分割后为跨界字幕按两个源区间分别建立引用。对照[完整工程](../examples/night/project.json)逐个检查互动时窗、素材授权、按钮位置、出口、计分触发、成就和字幕是否遮挡。不同结局分别测试。
