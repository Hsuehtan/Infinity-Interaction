# II 互动组件 SDK 1.0.0

解压后用 Node.js 22 或以上版本操作，不用安装依赖。当前隔离验收面向桌面 Google Chrome 159 及 Chromium 151 测试版。将生成的预览文件保存在本地，在 Chrome 打开，点击开始预览。开发预览不连接业务系统，不模拟剧情或发放成就。浏览器未开放所需能力时保留源码，禁止运行。

```sh
node ii.cjs init demo
node ii.cjs check demo
node ii.cjs preview demo first.html
node ii.cjs pack demo first.json
node ii.cjs unpack copy first.json
node ii.cjs preview copy second.html
```

命令不覆盖原目录或文件。init 后再加 channel 或 balance 可生成完整版引水渠或展台。改动 main.js、view.html、view.css、view.svg 或 manifest.json 后，先 check，再生成新文件。已发布的版本不得复用版本号上传不同内容。pack 输出的 JSON 供项目入库。只打包清单声明的本地文件。assets 中的图片和音频仅用于预览，以槽位名为文件名，扩展名支持 png、jpeg、webp、mpeg、wav，单个本地预览素材不超过 20 MiB。在项目内需另行授权绑定素材。预览页面可在本地临时改参，应用后重新实例化。

## 编写与调试

查看 ii.d.ts。唯一入口是 function update(e) {}，状态存放在顶层变量中。顶部声明只负责初始化，不调用 sdk。modules 数组中的辅助函数按清单顺序参与解析。不执行安装命令、模块加载或动态代码。每次输入同步处理后一次性绘制，建议每次先 clear、重画、再声明按钮。发生错误时检查报出的文件名和行号，编译错误可附从 0 开始的列号。运行记录不包含玩家输入原文。

- mount 首次构造，含宽高和 reducedMotion。params 为本实例参数，inputs 为已经过授权的简单值。review 是可选的本局回显数组，readOnly 时只画结果。重试、重做和恢复都新建执行单元，再次从 mount 开始。首次准备完成前禁止收取玩家输入。
- 画面用归一化坐标。圆半径以短边为单位，字号 12 至 48、线宽 0.5 至 24 用 CSS 像素。颜色仅接受三位或六位十六进制。图片和音效只接收槽位名。svg 绘制已声明的图形。HTML 限无属性的 span、strong、p 标签，最多四条，每条 120 字；CSS 限按这三个标签声明 color、font-size 14 至 24px、font-weight 400 至 800。SVG 限 viewBox="0 0 100 100" 和不带嵌套的自闭合 circle、polygon、rect，属性仅含必要的形状数据和 fill。示例见 starter。所有视图均被重新构造。
- 指针支持 down、move、up、cancel。按住 150 毫秒后有 hold 和 duration。方向键、空格、退格与回车产生 key。请用可聚焦的 button 注册替代操作，收到 action 后看 id。例子中引水渠可以方向键定位、回车逐点；展台用空格切换配重，左右整格，上下微调。键盘焦点在画面时生效，Tab 可转到按钮。
- frame 请求下一帧。time 为本段活动秒数。只有协商 playing 的正式播放器提供 tick 和 mediaTime，开发预览默认停帧。暂停与隐藏时冻结，恢复后收到 resume。进入后台或移出输入前请处理 cancel。离场或出错时宿主强制释放，无需销毁回执。
- draft 通知宿主已声明的临时输出差异，离场即丢弃。submit 只提交 outputs 声明的全部字段及可选回看数组，禁止指定剧情、成就或宿主动作；拒绝后收到 reject，保留当前变量。cancel 请求取消本次尝试。退出与重试由宿主提供。图形、提示、声音和按钮只影响当前组件。
- 受限 JavaScript 支持普通函数、let/const、数值、字符串、布尔、数组、对象、if、for、while、return、条件与算术逻辑运算。支持 length、push、pop，以及 Math.PI、min、max、round、abs、sqrt、hypot、sin、cos、tan、atan2、floor、ceil、pow、sign、trunc。禁用网络、存储、DOM、设备、动态执行、对象原型、模板字符串、异步和闭包。不要依赖宽松类型转换。
- 包最多 64 个文件、5 MiB。解析最多 50000 个节点，深度 90。每步 150000 个解释器计量单位、40 层函数调用、512 条操作指令、最多 12 个操作按钮。消息每批 32 KiB、回看数据 16 KiB。单信道最多每秒 60 批。程序超过预算立即中止。资源准备上限 15 秒，启动 5 秒，运行时每个请求前台 2 秒。受限解释器由独立 Worker 执行，宿主随时可以终止。

## 授权

组件示例与附带地图、配重图为本次制作。依赖许可证见 NOTICE 和 licenses。分发归档包含固定版本的解释器与本地预览工具。
