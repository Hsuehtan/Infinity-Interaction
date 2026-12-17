# 选用和改编 VibeMotion 模板

## 六个横屏镜头

从[机读计划](../assets/motion-studies/motion-plan.json)和[作者分镜](../assets/motion-studies/storyboard.md)选一个片段，按[建工程与渲染](rendering.md)启动或单独出片。[绘制函数](../assets/motion-studies/templates.mjs)里登记每种模板能读的动作帧；项目可增改镜头。需要人物反应或动态对白时，用下方竖屏工程的 `puppet` 与 `kinetic-type`。

| 模板／片段键 | 可编辑内容 | 成片检查 |
| --- | --- | --- |
| `document-compare / P17` | 两张原图、来源、比对提示、`incoming / align / read`。本例 `marks` 每行是相对等比例 680 × 360 证据板的 [行高、起点、线长] | 图上版本、数量与签样上下文同时可读。换用不同比例的原图时重测留边后的标线 |
| `quantity-flow / RAIN` | `data.incoming` 配单箱 `capacity` 或双方案 `capacities`，可指定共同的 `scaleMax`。本例用 `rain / stop` 控制线性流量 | 能核对任一帧的来水＝留存＋溢流。小来水不会凭空产生溢流 |
| `system-section / SOIL` | 三层部件、原始构图、剖面距离、`open / inspect / close / settle` | 展开后标线跟随对应层，合回原整体 |
| `board-proof / ODDS` | `data.side` 取 2–5、推理文字、`build / finish`。更换证明时同时换构造函数 | 查看新增的整圈与等式累计数相符 |
| `operation-focus / QUEUE` | 对象、操作、前后状态、回执、`move / press / ack` | 按前、按下、确认三个时间点不同。真实界面按截图对齐 |
| `data-trend / READINGS` | 各期值、单位、固定轴上界、标注点索引、`trace / last / inspect` | 逐点重算坐标，检查最值、标签、数字与数据来源 |

横屏工程的 `style.designSize` 指绘制坐标系。等比例提高编码分辨率可沿用该值，换横竖比时需重排坐标、标线、字幕和点击区。

### 双方案比较和旁白时点修改

把 RAIN 的 `data` 换成 `{"incoming":12,"capacities":[8,14],"scaleMax":16}`，同时改标题、情境文字为“每个屋面 2 m²，各自承受 6 mm 雨”。两个屋面各自收到 12 L，两箱和溢流槽共用底线与刻度。可以在 `cues` 自由加 `mark_` 起首的词头或审阅标记。模板驱动动作的名字仍须匹配该模板。例如 24 fps、241 帧的试镜用 `{"rain":72,"stop":192,"mark_firstSpill":153}`，152 帧刚满，153 帧首次溢流。延后半秒且保留末段留读时可改为 253 帧、84、204、165，另检查 `audio[].at` 和 `exit.frame`。静态 `plan` 校验通用合同，`check` 打开实际模板校验参数并复核标记帧。无限等待的原生选择另由装配设置。

### 横屏工程如何新增拍法

在工作副本的 [templates.mjs](../assets/motion-studies/templates.mjs) 编写绘制函数，再向该文件的 `templates` 注册。已有的 `box / label / progress / ease` 可复用。下面的例子在道具标签入库后把它推到架位上；片段给 `copy.title / context` 和 `cues.arrive / dock`。需要数值或美术槽时在 `validateTreatment` 检查字段与范围。

```js
function dockLabel(s) {
  const t = ease(progress(s.f, s.q.arrive, s.q.dock));
  box(s.g, 0, 0, 960, 540, s.style.paper);
  box(s.g, 580, 300, 330, 6, s.style.ink);
  label(s, s.copy.context, 580, 360, 32, s.style.ink);
  label(s, s.copy.title, 80 + 500 * t, 288, 40, s.style.ink);
}
// 放在 templates 对象内
// 'dock-label': { draw: dockLabel, beats: ['arrive', 'dock'] },
```

## 五个游戏专用拍法

[示例工程](../assets/sound-cabinet/index.html) 用 HTML 安排预览，Canvas 合成画面，SVG 保存可编辑的已有美术。运动函数在 [templates.mjs](../assets/sound-cabinet/templates.mjs)，美术、拍法、字幕、配色和节拍参见 [motion-plan.json](../assets/sound-cabinet/motion-plan.json)。

| `template` | 可运行 `clipKey` | 修改入口 |
| --- | --- | --- |
| `archive` | `FIND_A` | `archive` 中的抬手、放大中心和放回终点。替换 `photo` 槽后对准证据两端，核验图中肘、线和屏幕字幕。 |
| `signal-path` | `FIND_B` / `MEET` | 前者按 `tapLeft/tapRight/breathe/rest` 发出空间响应，后者以 `trace/breathe/hat/settle/operate` 描述追线和操作稳定段。移动灯、线、筒口时同步更新 `mouths`、机位和热区，并在窗口内反查实帧。 |
| `puppet` | `LATE` | `actor` 先裁身体、再绕肘转前臂、再画帽与嘴。`chair` 是前景道具。替换图集时测量每块源矩形和关节，在演员近景重看眼睑、手臂的遮挡和重心。 |
| `morph` | `YES` | `morph` 把同一组轮廓从筒口带到扶手和地砖。改两端的中心、半径、斜角与材质，随后编排人的抵达。先单步检查轮廓连续，再听旋律起音。 |
| `kinetic-type` | `OPEN` | `kineticType` 根据 `question/answerSpace/hand/rest` 分段呈现 `copy.lines`、退出、让出选项空间。改对白时重分语气、调安静帧，长句主动换行。 |

**替换素材。** 图像可用 SVG、PNG、JPEG 或 WebP。将文件随项目保存，再修改 `resources` 中的路径。模板从 `art.room/horn/actor/photo` 查资源键。保留透明图的裁切边界。可用自己的图层和函数改写整段，沿用同一接口。色板 `style` 控制字幕、线索、轮廓和底色，建筑和服装的局部颜色在相应 SVG 中。例如把铜色改为银色，需同时改筒口金属色阶和 `style.brass`，保持窗光与轮廓一致。

**从其他故事的帧计划开工。** 通用计划接受创作者定义的事件名。直接复用《三号声筒》的某段时，先对照对应片段的 `cues` 和 `art`。样例的 `validateTreatment` 会指出缺失或顺序错误的动作。自己的作品可保留“档案拼贴”拍法，重写 `archive` 的构图、事件名与 `validateTreatment` 依赖。例如只有车票与红印两张图时，读 `art.ticket` 和 `art.stamp`，将导演指定的比对、落印、保持三个时点映射到抬起、对准与落定。保持 `renderFrame` 接口和出口合同即可。

**换比例与字体。** 样例按 540 × 960 设计，同纵横比可等比提高输出分辨率。横屏时在新设计坐标系重新布景，更新 `preview.mjs` 的设计尺寸、文字锚点及可点击区域，再抽窗口三帧。系统可用宋体时直接加载。跨机器交接可将有授权的中文 WOFF2 放到工程，声明 `resources.MyCjk={kind:"font",path:"fonts/my-cjk.woff2"}`，将 `MyCjk` 放到 `style.font` 首位。用真实台词抽帧检查字形、换行和最小屏字号。

**声音。** 随包 WAV 可以直接渲染。[声音源程序](../assets/sound-cabinet/make_audio.py) 可用标准 Python 重建它们。其中保留了旧唱片和老人清唱两个可单改的旋律、音区、气息及回响。替换配音时记录音源内起点、时长、词头所落的帧和增益。倒数、按钮声或成就弹窗留给装配。故事内声源写进成片。

**改节拍。** `cues` 是物件与镜头动作的起点或落定位。换帧率或时长时，也要换算动画中以帧表示的短停顿、音轨和交互区间。例如 24 fps 的 12 帧停顿在 30 fps 为 15 帧。沿用新帧号重做 `check`、抽帧及声画对点。竖屏声筒工程新增拍法时将纯绘制函数注册到 `treatments`。预览与导出都会调用它。

## 竖屏声筒工程如何用两张图接新镜头

以车票比对镜头为例。把以下函数放进作品副本的 `templates.mjs`。它用已有的 `ramp` 算缓动，把红印移到票边后保持。图片按原纵横比绘制。

```js
function ticketDetail({ g, f, q, art }) {
  const progress = ramp(f, q.arrive, q.align);
  const ticketWidth = 438;
  const ticketHeight = ticketWidth * art.ticket.naturalHeight / art.ticket.naturalWidth;
  const sealWidth = 92;
  const sealHeight = sealWidth * art.seal.naturalHeight / art.seal.naturalWidth;
  g.drawImage(art.ticket, 51, 390 - ticketHeight / 2, ticketWidth, ticketHeight);
  g.drawImage(art.seal, 70 + 240 * progress, 530 - 125 * progress, sealWidth, sealHeight);
}
```

在同文件的 `treatments` 对象增加下列一项。每种拍法在一个条目内登记绘制函数、素材槽、必需的有序时点。不同片段的时点随叙事变化时，`beats` 也可接收 `clip` 并返回该段的动作顺序。

```js
'ticket-detail': { draw: ticketDetail, art: ['ticket', 'seal'], beats: ['arrive', 'align', 'hold'] },
```

在对应片段填 `template: "ticket-detail"`、`art: {"ticket":"ticket","seal":"redSeal"}` 和 `cues: {"arrive":0,"align":24,"hold":48}`，在 `resources` 登记这两张图。使用这段的镜头只需这两个槽。对齐后在真实票面复量缺角位置。如果题意是“从三个印记中认出正确的一个”，让三个候选在视频中有同样的明暗。限时辨认时在正确位置放原生计时目标，用 `action: "tap"` 和实际轮廓，用中性操作词，实测误触继续计时、正确触发和超时三个结果。需对错选即时反馈时，先确认该玩法另有哪些可接线的出口。
