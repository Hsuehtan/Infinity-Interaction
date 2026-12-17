# 本地预览、逐帧导出与装配

## 拉起一个独立工程

准备 Node.js 22 或更高、本机 Google Chrome、支持 PNG 解码、`libx264`、AAC 和音频滤镜的 FFmpeg，以及 FFprobe。按项目画风准备可用的中文字体。在 VibeMotion 生产 Skill 的根目录执行下列命令。`cabinet-work` 是工作副本，可换成你的作品路径。

```sh
mkdir -p cabinet-work/tools
cp -R assets/sound-cabinet cabinet-work/film
cp scripts/package.json scripts/package-lock.json scripts/plan.mjs scripts/vm.mjs cabinet-work/tools/
cd cabinet-work
npm ci --prefix tools --ignore-scripts --no-audit --no-fund
node tools/vm.mjs validate film
node tools/vm.mjs preview film
```

横屏教学镜头用同一工具。在生产 Skill 根目录起一个新的工作副本，复制横屏计划、绘制函数与素材，并复用预览壳。菜单、页面标题及画布尺寸从新计划读取。

```sh
mkdir -p study-work/tools
cp -R assets/motion-studies study-work/film
cp assets/sound-cabinet/index.html assets/sound-cabinet/preview.css assets/sound-cabinet/preview.mjs study-work/film/
cp scripts/package.json scripts/package-lock.json scripts/plan.mjs scripts/vm.mjs study-work/tools/
cd study-work
npm ci --prefix tools --ignore-scripts --no-audit --no-fund
node tools/vm.mjs check film --clip P17
node tools/vm.mjs render film --clip P17 --out media
node tools/vm.mjs preview film
```

浏览器打开终端打印的本机地址，选择片段、拖帧、点“播放”听声画。预览服务会持续运行，Ctrl-C 关闭。在另一个工作副本终端执行下面的命令。默认发现系统 Chrome 以及 PATH 中的 `ffmpeg`、`ffprobe`。使用自选可执行文件时，设置 `VM_CHROME`、`VM_FFMPEG`、`VM_FFPROBE` 为对应完整文件路径。素材、字体、脚本和声音均从工程本地加载。工具依赖装在 `tools`，画面和声音由本地工程导出。

```sh
node tools/vm.mjs plan film
node tools/vm.mjs operations film
node tools/vm.mjs still film --clip MEET --frame 312 --out inspect
node tools/vm.mjs check film --clip MEET
node tools/vm.mjs render film --clip MEET --out media
node tools/vm.mjs render film --clip YES --out media
node tools/vm.mjs render film --clip LATE --out media
```

`plan` 只检查计划，可在只有 JSON 的设计目录运行。在生产 Skill 根目录，`node --test scripts/plan.test.mjs` 可以离线核对样例映射、同屏记录、出口和帧边界。`operations` 从同一组帧窗口生成 `activity.upsert` 草案，支持 `--clip` 筛选。前两项不需要视频、浏览器或账号。`validate` 还检查工程入口及本地资源。`check` 以新页面分别顺播、倒序跳转，比较首末、动作、窗口及停帧的 PNG。`still` 输出指定源帧。在 G2 的代表性操作及两条后果已通过后，`node tools/vm.mjs render film --out media` 会导出全工程。`--clip` 始终只重出该段。`check` 也支持省略 `--clip` 做全片复核。

## 一份工程，一种画面

浏览器入口 `index.html` 加载解码完的素材、已注册的字体，再解析 `window.motionReady`。页面可用 `window.renderFrame(clipKey, frame)` 独立绘制任意合法帧。在 `?capture=1` 下恰好覆盖编码画布，隐藏预览控件。可以采用 SVG、Canvas 或 HTML 图层。DOM/CSS 动画也要显式定位到该帧并等待布局完成。预览的播放时钟只负责选帧。清除画布和上次变换，固定粒子初值、图层顺序、字号、缩放和视口，逐像素比较才有意义。帧号越界、漏图、漏字体应能定位到资源或片段。切镜第一帧画满，再逐层加动效。

时点以工程帧率计。源音先换算到 48 kHz，按 `round(at × 48000 / fps)` 样点延迟后混音，超过片尾处裁切。多音叠加时给强音留余量，聆听静音前后的边界。无任何声音事件的片段导出单视频流。若出现节奏漂移，核对音源内部留白、`sourceStartFrame`、素材裁剪和场景起帧。

## 可编辑交付及复核

保留整个 `film`、工具的锁文件和版本、源素材许可记录、采用片段的 MP4 与 `<clipKey>.json`。记录包含真实 FFprobe 时长、帧数、画幅、帧率、编码、SHA-256、计划哈希、场景起点与出口。清单 `operations[]` 与 `operations` 命令按同一函数从 `activities[]` 转换。使用前将本地场景键、互动轨、素材与成就引用映射到项目实际 ID，补上 `relatedMediaClipId`，重新读取当前版本和 API 能力再提交。重叠的独立停帧任务用不同的 `trackId`。涉及重做或保存后续玩时复验记录引用。参见[互动计划与装配](../../ii-vibemotion-storyboard/references/plan.md)。出片先写临时文件，通过 FFprobe 后再切换清单指向。文件名含内容哈希。重出时按清单选择成片。一个目录的不同版本按工程副本或输出目录区分，避免把不同计划哈希的旧段混入同一批交付。

- 按 1× 从线索前看至两条后果的落点。计时任务分别测最早可操作、最晚可操作和超时；暂停选择测立即选择、等待和延迟选择。片内声音听辨、分支跃迁、触控/键盘、成就计数各有自己的验证结果。
- 检查首帧和切镜后首帧有完整构图，文字显示真实汉字。窗口首中末叠上装配矩形检查实体始终在内，复核横竖屏留边和字幕的高度。检查三种切点有无闪黑、错位或声音爆点。
- 暗场查找物件时，把原生热点贴合真实轮廓，避免高亮泄露答案。《三号声筒》中保留原片的铜纹，给中筒目标设置椭圆 `hit`，按需在 `style.normal` 隐藏文字与填充。验证键盘焦点、按下状态及命中反馈仍可见，实测筒口内点、外角和无操作。
- 全片结束前都可点的镜头，额外观察真实播放器是否推进超时。记录媒体时长、场景时钟、实际触发出口及成就值。《三号声筒》一轮实测中，视频结束后时钟停在 16.99999999999997 秒，仅改场景时长没有解决问题。遇到相同现象时，从源片取最后一帧作普通图片，在原媒体轨末端插入一个实际图片片段，再复测。样例在 17.000 秒插入时长 0.042 秒的末帧图，视频仍为 408 帧，热区仍为 13–17 秒。将处理记在装配记录，只对能复现问题的场景使用。

## 普通视频入库

从每条记录取得 `file` 与 `sha256`，计算实际文件字节数，以 `video/mp4` 调用 `mcp_create_upload`。按照返回的同源上传地址与方法发送文件字节，使用 `mcp_get_upload` 查询，等素材 `ready` 后读取真实 `assetId`。服务端实际工具与能力以连接时发现的 Schema 为准。复核类型、时长并用 `mcp_inspect_asset` 看头尾与交互帧，再在装配映射写入 `clipKey → sha256 → assetId → 场景/媒体 clipId`。超时先查原上传，同一逻辑重试保留幂等键。 [MCP 上传流程](../../ii-mcp-ops/references/mcp-workflow.md)

如果系统找不到浏览器，先验证可执行文件路径。若无 `libx264`，换用支持该编码器的 FFmpeg。出现截图漂移时先检查未完成的图片/字体加载、CSS transition、随机数和全局累积状态。结构与渲染检查通过后，仍在产品入口核实真正的交互与交付状态。
