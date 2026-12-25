# 本地工作台前端

浏览器加载 `viewer/` 里的静态文件。安装包已带构建产物，在本机打开工程无需安装 npm、运行 Next.js 或启动平台服务。修改前端时，在本目录执行以下命令。

```sh
npm ci
npm run typecheck
npm run build
```

`build.mjs` 将 `main.tsx` 和导入的样式打包为 `../viewer/app.js`、`../viewer/style.css`，并重新生成 `../viewer/THIRD-PARTY-NOTICES.txt`。修改源文件后需一并更新这三份文件，再执行插件打包。页面入口由 `../viewer/index.html` 提供。

## 复用范围

源文件取自本仓库 `InfiniteInteraction` 的 `138406ceb3a8105be7f4520579f3c9fa67d93b54` 版本。以工作台组件为入口，按 esbuild 引用关系和 TypeScript 类型依赖复制源码，保留相对目录，便于逐文件对比平台后续修订。

| 交互 | 复用的源码 | 本地接入 |
| --- | --- | --- |
| 导航和页面布局 | `app/infinite/WorkspaceFrame.tsx`、`workbench-shell.css` | 保留侧栏、折叠、保存状态和撤销重做，按本地能力筛选入口 |
| 故事画布 | `StoryCanvas.tsx`、`StoryGraph.tsx`、`StoryTools.tsx`、`SceneDialog.tsx`、`story-layout.ts` | 直接复用画布、节点和连线，场景弹窗接入本地草稿恢复 |
| 场景剪辑 | `app/_features/node-timeline/` | 保留时间线、预览和交互编辑，素材来自当前工程 |
| 素材与概况 | `MediaLibrary.tsx`、`ProjectSettings.tsx` | 保留浏览和基础编辑，去掉平台存储和生成服务调用 |
| 试玩 | `PlayCheck.tsx`、`app/_components/player/`、`shared/` | 使用平台的检查界面、播放器和剧情运行逻辑 |

`Providers.tsx` 按平台顺序加载 XYFlow、全局样式、工作台、主题及编辑器样式，并沿用简体中文消息。项目级 `.npmrc` 允许仅使用 `next-intl` 的 React 客户端能力，避免 npm 自动安装 Next.js。Tailwind 扫描复制的组件和本地入口。

`useLocalProject.ts` 和 `localOps.ts` 负责把磁盘工程投影到前端状态，并将编辑结果交给本地服务校验和保存。保留平台保存控制器的调用约定，数据通过同一项目地址下的 `./state` 传输。媒体通过 `./media/` 读取。构建只依赖本目录的源码及锁定的 npm 包，更新组件时请单独核对本地适配逻辑。

## 署名

保留平台的 [OpenFMV 许可声明](LICENSE) 和 [组件 SDK 声明](component-sdk/NOTICE)。构建脚本根据实际打包的依赖收集许可文本，补入 Tailwind 和动画插件的声明，随静态文件一起分发。升级依赖或新增素材时需复核授权范围。

## P1 补齐

设定沿用 ReferenceDialog 和工作台设定布局。成就、CheckpointSettings、PlayerProgress、WebStage 和剪辑组件复用平台源码。SDK 2 的资源来自当前目录的登记清单。浏览器通过本机服务按工程、修订、浏览器身份保存进度。工作台和独立包分别构建入口，共用播放器，独立入口不载入 Workbench。

构建还生成 viewer/player.js、player.css、core/tracks.mjs、launcher/svg.mjs、validate-web.mjs、film.mjs。共用引用枚举位于 ../core/references.mjs。发布本地安装包前同步更新。独立播放器使用当前路径下的 assets/摘要，编辑器使用 media/标识/摘要。
