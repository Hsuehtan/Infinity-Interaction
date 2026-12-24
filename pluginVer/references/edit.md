# 工程写入和交还

唯一正文是 project.json。格式 ii-local，schemaVersion 1。场景取 graph.nodes，位置是 position.x/y，标题和画面文字是 data.title/bodyText。节点与 data 的 type 保持一致，场景为 start / scene / end。NodeTimeline v2 片段按 startTime 与 duration 秒定位，源入点为 sourceStart，速度为 playbackRate。素材以 assetId 绑定 assets 中稳定 ID，relativePath 为 assets/ 下普通文件。不要写入 src、URL、绝对路径、凭据、代码或符号链接。引用时核对时长和实际画面。sourceDuration 记录整份原片的时长。可选 sourceSpan 保留不同于 duration × playbackRate 的源区间长度。页面显示时会转换为平台编辑器的片段区间，续改须保留用户已选取的区间。

默认边 sourceHandle 为 node:default。选择片段按 activity.targets[0].options 的 id 匹配 exits[].when.equals 和无条件后备项，边 sourceHandle 采用 activity:片段ID:出口ID。resume 为真时继续本幕。结局没有出口。以随包模板为准，超出当前支持范围保留字段并报告，不擅自降级。

首次写入用临时文件和同目录原子换名。续改在每轮开始重新读 WORK/project.json 和 --check 的 digest，核对内容摘要一致，保留未涉及字段。把完整候选写到工程内独立临时文件，执行：

```sh
"$KIT/open.command" "$WORK" --save "$DIGEST" "$CANDIDATE"
"$KIT/open.command" "$WORK" --check
"$KIT/open.command" "$WORK"
```

路径均为绝对路径。提交前核对差异清单只含用户要求的变化。出现冲突时 .ii/conflict-*.json 留候选，磁盘保留对方改动；成功前的内容在 .ii/backup-*.json。各保留最近 30 份。需要恢复时核对两份差异并按当前摘要重新保存，不覆盖不明版本。非协作编辑器可能忽略锁，改同一处前请与作者协调。关闭该工程服务用 --stop。

使用 [基础结构](../core/schema.json)、[装配规则](assembly.md)和[五幕样片](../examples/night/project.json)核对字段。项目正文只保存玩法声明、参数、资源、结果与包摘要；独立包放 gameplay 目录。--check 返回的 digest 只对应正文，revision 还包含媒体和玩法修订。每次抽帧、变更素材或组件后重新检查。拒绝未知格式、越界路径和临时链接，不覆盖未保存在页面上的作者输入。

成功计分写在片段的 activity.effects，选择单项计分用对应 option.effects，原生计时操作的超时计分用 achievementActions.timeout。不要写非空 achievementActions.success。绑定字幕使用源文件秒数，分割时要让两侧各自绑定保留的源区间。无绑定字幕使用场景秒数。导出前用 --check 检查抽帧来源警告，图片被外部替换后需重新核对画面和使用位置。
