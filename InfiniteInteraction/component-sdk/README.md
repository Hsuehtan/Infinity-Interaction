# Infinite Interaction · Web 玩法 SDK 2

使用 Node.js 22+。SDK ZIP 解压后可断网使用，工具仅打包已有静态文件，不安装依赖，也不执行作者脚本。作者点击「开始预览」后才在隔离网页中运行。

```sh
node ii.cjs init my-game web
node ii.cjs check my-game
node ii.cjs preview my-game preview.html
node ii.cjs pack my-game my-game.zip
node ii.cjs pack my-game my-game.json
node ii.cjs unpack restored my-game.zip
```

输出文件和目录必须尚不存在，放在源码目录之外。浏览器打开 preview.html，选择本地视频、调整参数并开始预览。视频不进入包。预览素材可放在 preview-assets/，图片槽使用槽名.png、.jpeg、.webp，声音槽使用 .mpeg 或 .wav。正式工程在编辑器绑定当前项目素材。

- web 示例提供最小完成按钮。静态单页也可在工作台直接上传 HTML，并把 #finish 绑定给 done 等具名结果。绑定元素需唯一，按钮只提交空输出。
- search 示例用表单、输入法和滚动列表查找记录，搜索词只在页面内保存。修改 keyword 参数可更换关键词。
- route 示例用 Canvas 检查路线是否经过指定点，viaY 参数控制位置，map 图片槽提供背景。可选择键盘按钮代替绘制。

## 包与宿主

目录根包含 manifest.json、index.html 与入口引用的本地资源。见 examples 下三个完整样例。打包生成 ZIP 供编辑器导入，JSON 可用于 mcp_put_interaction_package。相同 packageKey 与 packageVersion 不允许不同摘要。改动源码需递增版本。安装到项目后选择「外部玩法」并添加实例，将每个结果接到续播或场景。切换会影响本幕全部互动，先核对引用。离线试玩实际确认，不把 MCP 模拟当成页面通过。

每个包最多 64 个文件，清单和编码后源码合计不超过 5 MiB，资源展开最多 16 MiB。文件名和目录使用英文字母、数字、下划线和连字符。支持 js、css、html、json、静态 svg、png、jpg、jpeg、webp、gif、woff、woff2、ttf、otf、mp3、wav。二进制在 JSON 中使用标准 Base64。入口用相对路径链接 CSS、普通 JS 和图片。CSS 内 url 使用样式文件相对路径。请预先合并 JS 依赖和 CSS 导入。网络、外部导航、表单跳转、脚本安装、事件属性、动态脚本和宿主访问不可用。用 addEventListener 注册事件，表单提交调用 preventDefault。请避免长循环和繁重同步任务。

manifest 必填 packageKey、packageVersion、sdkMajor 2、entry index.html、presentation（overlay、region、fullscreen）、modes（paused 或 playing 的数组）、capabilities、input（pointer、keyboard、step 三项）、params、resources、outputs、exits。inputs 和 bindings 可选。每类最多 32 个槽。结果唯一，不可用系统名 timeout、escape、cancel。实例含超时等系统出口合计最多 12 个。输入输出取 boolean、enum（values）、number（min、max）或 text（maxLength 不超过 120）。不要把私人输入作为结果或回看数据。

```js
const { params, inputs, resources, layout, time, readOnly } = await ii.ready;
const off = ii.on('layout', box => resize(box.width, box.height));
ii.on('dispose', off);
if (!readOnly) {
  await ii.submit({ exit: 'done', outputs: { status: 'done' } });
}
```

示例放在异步函数内运行。完整声明见 ii.d.ts。resources 是当前实例获准的 data URL，inputs 是显式映射的前幕结果或缺省值。layout 以像素提供画面、区域、安全边距和缩放信息。time 以秒区分场景、片段和源文件。按需声明 layout、media.time、media.pause、media.resume、media.seek。调用 ii.media.seek 使用片段区间内的场景绝对秒数，返回实际位置，未授权或越界会拒绝。监听 pause、resume、dispose 控制计时及释放资源。只读回看不重复提交。宿主决定转场、存档和计分。

画面就绪后，layout.media 提供原画在玩法区域内的有效尺寸与偏移。以原片像素 (u, v) 定位时，页面位置为 (x + u × scaleX, y + v × scaleY)。裁剪可能使 x 或 y 为负。没有底图时此字段为空。画面旋转的场景请结合静态预览校对。

单次实例绑定的图片与音频原始文件合计最多 24 MiB，消息每秒最多 60 条（含心跳），每条最多 32 KiB。加载限时 15 秒，就绪后 4 秒未收到心跳则停止。脚本长循环使用协作式检查，建议拆分超过 1 秒的同步操作。
