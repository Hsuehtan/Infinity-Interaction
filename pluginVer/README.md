# Infinite Interaction · 本地故事画布

首个试用目标为 Apple 芯片 Mac、支持本地 Skill 的 Codex 与 Chrome。只使用本地已有媒体，未接生成接口。

## 安装与体验

完整解压 dist/ii-local-studio-macos-arm64.zip，在 II-Local 内双击 Install.command，按宿主要求打开新对话或重启。只为当前账号安装。无需另装运行时。含第三方签名的 Node，本试用安装包未做整包签名公证，请先核对来源及 SHA-256。系统若禁止运行，请遵守本机安全策略。

在 Codex 输入「$ii-local-studio 用随包灯塔素材在当前目录做一个双结局短片，给我可试玩的本机链接」。已有素材也可直接告诉 Agent 授权目录和需求。不要编辑安装目录内的母版。

1. 打开链接即见故事画布。拖动卡片排布，拖动出口连线，或点出口改去向。点场景「···」修改名称、类型和原文，按「保存资料」。左栏可撤销、重做。
2. 点场景缩略图或选中后按 Enter 进入场景剪辑。点时间线片段，在检查器中换素材、改入出点或显示时长。也可在素材库加入候选，对比后指定替换片段。画布连线、拖动和剪辑自动保存到 project.json。
3. 侧栏「试玩」检查路线并从头试玩。可从剪辑器试玩当前场景，结局页可重新开始或返回编辑。
4. 在对话中指定工程和需要改的场景，例如「保留我刚改的连线，只改 C 幕正文」。页面自动检测文件变化。草稿有冲突时先下载自己的版本再重读。备份位于工程的 .ii 文件夹。
5. 本机链接首次打开有效期 30 分钟，凭浏览器会话继续工作。不要分享。再次访问可让 Agent 取新链接，或双击 open.command 选择工程目录。关闭聊天不会主动停止服务。停止服务请让 Agent 运行 open.command 加工程目录和 --stop。重启后重新打开即可。

升级和卸载见安装包内的说明。安装不会删除作者工程。支持平台原生互动、默认续播、图片和浏览器可解码的视频音频。视频换源会核对时长与音轨，无法确认时保留原片。目前仅自动探测 MP4 视频原声。支持 SDK 2 玩法和玩家包。图片、视频生成延后至 P2。文件路径不能穿越、使用软链接或远程地址。

## 夜班放映员与交付

输入「$ii-local-studio 把 examples/night 复制到新工程，给我试玩链接」。在「试玩」选择「从头试玩」，可选临时游玩或同意保存进度。选择检查编号，拖动胶片让两条线重合，匹配后按住开关一秒。点暂存、无法确认或等待超时可到另一结局。后续可说「保留我改过的出口，只把 C 幕长按改成 0.6 秒」。

在「设定」管理人物、场景、道具和音色。在时间线右键 MP4 可抽取片段首尾帧。字幕由 Agent 编排，剪辑器可定位。用「成就」管理定义和组件，项目概况设置本机存档。外部玩法按整幕切换，只在试玩或主动试用时运行。浏览器身份用本机 Cookie 区分，存档位于 ~/Library/Application Support/ii-local-studio/progress，不随工程搬迁。

将 KIT 设为已安装的 Skill 目录，WORK 设为工程路径，两个目标均用工程外尚不存在的目录。

```sh
"$KIT/open.command" "$WORK" --copy "$AUTHOR"
"$KIT/open.command" "$WORK" --export "$PLAYER"
```

作者副本包含工程、全部登记媒体与玩法源码包。玩家目录完整复制后双击 Play.command，在同一台 Mac 的浏览器中游玩，关终端结束服务。玩家目录不依赖创作程序。包是本机测试版本，只交付已获授权的内容。

## 独立开发

只取本目录即可在安装 Xcode 命令行工具的 macOS arm64 执行 `./build.sh`，安装包直接使用 `viewer/` 里的前端成品和 `packaging/runtime/` 里的 Node。修改界面时先在源码目录 `ui/` 执行 `npm ci`、`npm run typecheck`、`npm run build`，再回本目录打包。前端依赖和复用范围见源码 `ui/README.md`。用户安装后无需 npm、平台源码或平台服务。

开发目录先执行 `bash packaging/build-frames.sh .`，再使用 Node 24 运行 `node --test tests/*.test.mjs`。前端测试依赖已安装的 ui 开发依赖，浏览器复验另需 Chrome 和可解析的 playwright-core。在本目录分别运行 `node tests/workbench.cjs`、`node tests/platform-timeline.cjs`、`node tests/sync.cjs` 和 `node tests/replace.cjs`。设置 OUT 为截图目录，KIT 为源码根目录或安装后的 Skill 目录。复验时使用独立样例副本。

参阅署名文件 NOTICE.md、viewer/THIRD-PARTY-NOTICES.txt 和 examples/story/SOURCES.md。源码中安装说明及署名文件位于 packaging/。
