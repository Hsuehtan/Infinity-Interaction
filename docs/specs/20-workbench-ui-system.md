# 工作台共享 UI 规范

2026-12-18 依照 [REQ-030](../../tasks/requirements/REQ-030-workbench-redesign/spec.md) 更新工作台导航、故事画布和剪辑器外围控件。

## 范围与隔离

共享控件覆盖导航、保存、登录、项目、设置、工坊、素材、设定、成就管理、试玩检查、发布、模型配置及其通用弹窗。故事画布、剪辑与作者试玩使用各自的局部样式。保留时间线引擎、作品内拖拽几何、成就组件 SVG 和公开作品的样式边界。

主题入口为 `app/_components/ui/theme.css`。仅给迁移区域添加 `ii-ui` / `data-ui-scope`，不能加在 `.workbench` 根节点上；故事与时间线所在的 `.work-area` 不挂载主题。Dialog、AlertDialog、Tooltip、Popover、Menu、ChoiceSelect 的浮层携带独立主题。不得修改 `:root` 中原有颜色来迁移页面，也不得针对所有 SVG 设置尺寸。

旧的工作台控件选择器通过 `:where(:not([data-ui]))` 排除新组件，保持旧选择器权重，防止影响故事区域。工坊保留专用输入区与结果布局，共享按钮、表单、状态标签及弹层。

## 技术与组件

沿用 Lucide、React 19、Next 16、Tailwind 3。组件沿用 shadcn 的本地源码、CVA 变体及 Radix 组合方式；不运行初始化命令覆盖全局 CSS。新增直接依赖复用已有锁文件中的 Radix 版本；`tailwind-merge` 使用兼容 Tailwind 3 的 2.6.0。

共享源码位于 `app/_components/ui`：

| 用途 | 组件与约定 |
| --- | --- |
| 操作 | `Button`：primary、secondary、ghost、destructive、link、surface；default / sm / icon 尺寸；图标按钮必须提供 `aria-label`，自动提供 Hint |
| 表单 | `Input`、`Textarea`、`Select`、`Checkbox`、`FormField`；保留原生表单事件、校验、字段名称、ref 与 FormData；`Switch` 用于布尔开关 |
| 衍生表单 | `ChoiceSelect` 使用 Radix Select，支持键盘选择、禁用选项和独立主题 Portal；`FileInput` 保留原生文件事件、多选、accept、取消与同文件重选语义 |
| 页面结构 | `PageHeader`、`Toolbar`、`Card`、`EmptyState`；通过 `as` 保持需要的语义元素 |
| 反馈 | `Badge`、`StatusBadge`、`Notice`、`LoadingState`；状态带文字与图标 |
| 浮层 | `dialog` 导出 Root / Trigger / Portal / Overlay / Content / Title / Description / Close；`overlays` 提供 Hint、Popover、Menu |
| 切换 | `Tabs`、`TabsList`、`TabsTrigger`、`TabsContent`；成就使用受控状态与手动激活，继续调用现有离开保护 |
| 确认 | `useConfirmation(scope)`：confirm / prompt / confirmation；scope 变化与卸载取消尚未确认的操作；同一所有者仅允许一个待确认请求 |

`Button` 保留原生默认 submit 行为以兼容既有表单。新增操作按钮明确指定 `type="button"`，提交按钮明确指定 `type="submit"`。不得在业务页面重新实现控件背景、圆角、字号和焦点样式；页面 CSS 仅保留必要的布局与作品展示样式。

`prompt` 可传入异步 `onAccept`：请求期间禁用重复提交，失败保持字段及错误信息，成功才关闭。发布确认仅负责明确用户意图，原发布操作标识、sessionStorage、版本和重试逻辑继续由 PublishPage 管理。

## 视觉与交互

- 深灰背景 `#101114`，面板 `#191b20`，浮起层 `#23262d`；边框 `#373b45`，正文 `#f1f2f5`，辅助文字 `#acb1bd`。
- 主色 `#f78b47`，主按钮深色文字 `#211309`。成功、警告和错误使用语义色与图标，不单靠颜色区分。
- 页面标题 24px、分区标题 18px、正文和控件 14px、辅助文字 12px；以 4px 为间距步长。
- 常规控件至少 40px，紧凑控件与图标按钮 32px；控件圆角 8px、卡片及弹窗 12px。
- 常规操作图标 16px、导航 20px、描边 2px；媒体占位图标属于内容展示，可使用 32px。
- Hover、focus-visible、disabled、loading、empty、error 共用规则；过渡 140ms 并尊重 reduced-motion。
- 统一页面标题和工具栏，保留模块原有信息结构；320 / 768 / 1024 / 1440px 验证不发生横向页面溢出。
- 工坊 Enter 提交、Shift+Enter 换行、中文输入法保护，以及上传中止、模型参数校验、费用估算和历史流程保持原逻辑。

## 验证

见 [验收记录](../../archive/document-review-2026-12-12/recovery.md#ui-unification-2026-11-05)。此改造不修改服务端接口、业务类型、权限、计费、数据结构或运行时规则。

## 剪辑外围统一补充（UUI02）

- `editor.css` 仅用于 `.ii-editor-*`。新主题挂到素材栏、检查器、播放控制条、时间线工具条、轨道头及弹层；不得挂到作品预览帧、时间线片段轨道或故事画布祖先上。
- 素材按钮使用 surface 变体，保持缩略图、名称和拖拽；图标按钮与含文字的选项不能混用 icon 尺寸。文件输入的 `hidden` 属性必须保留，不能仅依赖旧工具类。
- 检查器使用紧凑 Input / Select / Button，布尔项使用有可访问名称的 Radix Switch；玩法字段显示文字说明。轨道头因既有固定几何保持 24px 控件盒，不能扩大后挤出轨道边界；颜色色板和作品拖拽手柄属于专用控件，保留专用尺寸。
- 浮动样式面板使用 Radix Popover，Portal 自动避让边缘、支持外部点击和 Esc 关闭；关闭后恢复启动按钮焦点，不抢走外部已聚焦的字段。按键录入忽略 IME composition / 229。
- 以剪辑容器宽度而非浏览器全宽判断布局：900px 以下预览在上、素材与属性在下；540px 以下纵向排列。长时间线和工具条局部滚动，作品坐标保持不变。
- 原生 Select 继续服务于依赖 DOM options、原生 ref、change 事件的表单；不要为了统一外观破坏这些契约。新建设定分类与素材选择使用 ChoiceSelect；上传与导入使用 FileInput。
- 旧 ImageComposer / VideoComposer / ModelConnectionsPage 及其对账表单不再由现行工作台渲染，但其中控件也已统一；历史辅助函数、请求协议与存储逻辑不变。

补充验收：[UUI02 报告](../../archive/document-review-2026-12-12/recovery.md#ui-followup-2026-11-05)。

## 画布与单页工坊

- 由 `WorkspaceFrame` 承载 208px 左侧导航，底部显示保存状态和撤销、重做。收起释放整列，左上角展开按钮保留状态提示。小于 1160px 改用抽屉，打开时背景不可交互，按 Esc 关闭并归还焦点。收起不重挂工作区。
- 画布的 `.story-top`、`.story-selection` 和 `.story-dock` 单独设置 `.ii-ui`。左下停靠区承载视图控制，查找按 Ctrl / ⌘ + F 出现。React Flow 保留平移、缩放、Shift 多选、框选与空格临时平移。组卡复用同一套节点数据，缩放不能改变节点模式。
- 剪辑器用 `.scene-workspace` 限定外围样式。素材、交互、音频、成就入口和预览工具不占用作品坐标。下半区沿用轨道头、工具条、片段几何和媒体渐隐缩略图。真实双轨与单轨布局见[实测对比](../../tasks/requirements/REQ-030-workbench-redesign/review.html)。
- 工坊采用 `WorkshopGallery`、`WorkshopDetail`、`GenericComposer` 三个展示组件；任务数据、重试标识、采用与替换仍由 `ConversationPanel` 控制。
- `justifiedRows` 根据实际／预计比例排等高行，尾行不放大。首批 60 项，交叉观察器渐进展开；视频进入附近可视区才载入首帧，详情关闭即卸载视频。
- 新布局仅作用于 `workshop-wall.css` 的明确作用域。输入区单层背景，桌面无参考素材时约 154px，窄屏允许控件换行。
- 历史链接继续读取 `tab=history`、`#queue` 和 `job`，生成新链接不再写入 tab。详情展示历史快照；无快照字段明确提示缺失，不借用当前模型配置。
