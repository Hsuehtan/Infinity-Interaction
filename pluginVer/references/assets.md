# 设定与素材

只用已授权普通文件，复制到 WORK/assets 下。通过 --check 的 media 查看内容摘要、类型和时长。异名同摘要可复用，同名不同摘要不能互换。保留来源、用途、许可、已采用片段和缺失说明。引用多个候选时按稳定 ID 指定实际采用项。

references 数组中的人物、场景、道具关联图片，声音关联音频。用 person、scene、prop、voice 分类，assetIds 首项为首选，旧镜头仍绑定其原 assetId。

```json
{"id":"reel","schemaVersion":2,"category":"prop","name":"胶片","description":"右侧齿孔是对齐依据","details":{},"assetIds":["image-07"]}
```

抽帧先以 --check 取当前工程 digest 与原视频 media[assetId].digest。把以下请求写入普通 JSON 文件，将 sourceDigest 占位符替换为实际摘要。edge 可以用 first 或 last。

```json
{"nodeId":"A","clipId":"shot-A","edge":"last","sourceDigest":"原视频摘要"}
```

```sh
"$KIT/open.command" "$WORK" --frame "$DIGEST" "$REQUEST"
```

使用返回的 frameId，核对 metadata.frameSource，再读新摘要。仅 MP4。抽帧使用片段当前裁剪范围，尾帧在结束点之前。撤销素材登记前先读 --check 的 uses，主动确认作者要求且无引用才执行 `"$KIT/open.command" "$WORK" --unregister "$DIGEST" "$ASSET_ID"`。原文件保留。不要绕过设定、成就、抽帧来源和玩法的保护。

只读核对指定用途和参考顺序时，运行 `"$KIT/bin/node" "$KIT/launcher/select-reference.mjs" "$WORK" "$REFERENCE_ID" "$PURPOSE"`。不加素材 ID 时只取首选。要选多份，在用途后依次追加所需 ID。结果只列工程内路径、摘要、类型和引用，不外发文件。
