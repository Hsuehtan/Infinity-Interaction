# MCP 实现方案 V2：AI 工坊到互动游戏的完整创作链路

## 执行策略修订（2026-10-27，当前生效）

MCP 只提供项目操作接口，不强制人工介入。是否向用户确认、预算控制和自动运行范围由外部 Agent 的运行策略决定；服务端不要求网页批准记录。

- V1/V2 保留准备与执行两步：准备冻结内容，不产生业务提交；`mcp_apply_proposal` 可直接执行 `pending`，也兼容历史 `approved`，正常路径为 `pending → applied`。
- 适用于项目创建、作品/素材/历史编辑、生成提交、互动复核和 unlisted 发布。无需新增 `autoApprove` 或 `confirmed` 参数。
- `confirmationPolicy` 六类操作均返回 `agent_managed`。鉴权、所属用户/发起连接、payloadHash、到期、revision、模型/素材/报价依赖、幂等与并发约束仍保留。
- `validation.canApply` 对未过期且校验通过的 pending/approved 为 true，执行时仍重新检查动态条件。`approval` 不再是执行前置条件，Agent 直接执行后保持 null，不伪造人工批准。
- 保留 `approved`、`approval`、`canApprove`、`reviewUrl` 和 Web 单项/批量审阅接口作为兼容和可选功能。`reviewUrl` 是详情入口，不是必经步骤。
- 兼容字段 `pending_confirmation` 表示尚未提交执行；MCP pending/approved 提案的 `nextAction` 均为 `apply_proposal`，无提案的 Web 请求仍走原工坊流程。
- 取消、拒绝、过期、失效提案不能执行；相同执行重放返回原回执。互动复核仍要求当前指纹和说明，Agent 可通过 MCP 执行，不依赖人工勾选。

本节替代旧版强制网页审批语义。历史验收报告中的审批记录只代表当时行为；可选 Web 审阅的原接口兼容规则继续有效。

日期：2026-10-12 · 规格版本：2.0-draft · 状态：待审阅，尚未实施或验收。

配套契约：[MCP 接口文档 V2](15-external-agent-mcp-api-v2.md)。历史基线：[V1 实现方案](12-external-agent-mcp-implementation.md)、[V1 接口文档](13-external-agent-mcp-api.md)。本文件定义新增范围及必须修正的行为，不把 V1 文档中的完成声明当作 V2 的实现证据。

## 1. 目标、假设与完成条件

外部 Agent 连接用户账号后，能够发现 AI 工坊的实际可用模型，准备并修改生成请求，执行已准备请求，跟踪与恢复任务，检查生成素材，保存设定，采用素材并制作互动，最后交付用户可在 Web 中试玩的游戏。用户不必在 Web 重填提示词、模型参数、参考文件或编辑操作。

本轮只交付规格；不修改业务代码、执行数据库迁移、调用收费模型或发布作品。实施阶段的任务拆分在本规格审阅后进行，不覆盖已有 `tasks/plan.md`、`tasks/todo.md`。

起草假设：

1. Web 与 MCP 使用同一账号、项目、工坊请求、任务、素材库和编辑器，不建立 Agent 专用作品副本。
2. 输出仍为图片、视频；支持哪些模式、角色、参数与参考素材，以现有模型能力为准。音频可以作为参考或已有素材使用，本期不新增声音生成/克隆。
3. 生成成功仅入素材库；采用、修改作品与互动复核是后续明确操作。AI 工坊保持独立，生成目标固定为项目。
4. MCP 不要求人工审批。Agent 可执行准确冻结请求；是否征求用户确认由其运行策略决定。Web 单项/批量审阅保留为可选体验。
5. 本地 Agent 的自动审阅、预算和确认策略由客户端管理；MCP 继续检查用户身份、数据归属、准确依赖和有效期。

“全流程通过”必须同时满足：真实外部 MCP 客户端发起至少一次生图及一次以该图片为显式参考的视频生成；结果在 Web 工坊和素材库中可追溯；通过 MCP 制作包含分支及成功/超时出口的互动游戏；结构与发布预检通过；浏览器实际操作到达预期结局。模拟供应商、真实供应商、逻辑模拟与实际试玩分别记录，不能相互替代。

## 2. 现状核对与 V2 差距

核对依据为 2026-10-12 工作区源码；工作区已有未提交 V1 变更。下表是静态核对结论，不声称已经重现所有运行时故障。

| 领域 | 当前代码事实 | V2 必须达到的行为 |
| --- | --- | --- |
| 工具基础 | `shared/mcp-contracts.ts` 注册 33 个工具，已有 7 个生成工具 | 在这些能力上扩展，不能把注册过工具等同于完整工坊验收 |
| 模型发现 | `service.ts` 返回 modes、parameters，但未投影组合 constraints、默认模型及完整目录语义 | 分页摘要 + 单模型完整安全能力；能判断参数与多模态限制 |
| 输入范围 | MCP 允许 prompt 20000、media 20、任意 parameters；generic 实际上限为 prompt 7000、media 12、标量参数 | 对外 Schema 与业务校验一致，非法输入在准备前定位字段 |
| 输入摘要 | estimate 为引用生成随机 refKey；prepare 按幂等键生成 refKey | 同一语义输入的 inputHash 稳定，预估结果可直接用于准备 |
| 设定引用 | prepare 为 media 与 referenceSelections 分别生成 refKey；下层要求三元身份精确相等 | 公开稳定 refKey，设定选择必须指向同一条媒体输入；冻结明确选择的文本与文件 |
| 请求准备 | 消息、请求、提案分别提交事务 | 一个事务保存来源、消息、请求版本、提案与回执，失败无孤儿卡 |
| 执行确认 | `applyProposal` 持 advisory lock，再调用独立业务事务，最后更新提案 | 确认任务与提案 applied/回执同事务；Web/MCP 并发只产生一个任务 |
| 请求修订 | 下层 `createGenericRequest` 支持 baseVersion；MCP 没有改版入口 | 可修改尚未提交的请求，旧提案立即失效，新版可直接 apply |
| 任务发现 | `mcp_list_generations` 接收 state 但未应用过滤，proposalId 固定 null | 真实状态过滤、稳定游标、来源/提案/精确版本关联与断线恢复 |
| 恢复判断 | `generationView` 以部分状态/错误码推导动作，resultAssetIds 未以素材 ready 联合过滤 | 使用业务层同一判定函数；未知提交禁止自动重生成，结果未就绪不能采用 |
| 输出契约 | `mcpOutputSchema.data` 为 unknown，只描述成功封装 | 每个工具有可测试的成功/错误严格联合 Schema |
| 结果采用 | 已有 generated_video.insert/replace、media.insert/replace、reference.upsert | 继续复用；补齐生成来源、稳定结果身份及采用回执测试 |
| 已有 Demo | 上传素材链路已产出场景、互动、模拟和导出记录 | V2 验收必须实际经过 AI 工坊生成，上传图片不能充当生图成功证据 |

主要源码：[MCP 服务](../../InfiniteInteraction/server/mcp/service.ts)、[提案服务](../../InfiniteInteraction/server/mcp/proposals.ts)、[通用生成](../../InfiniteInteraction/server/models/generic/generation.ts)、[生成动作](../../InfiniteInteraction/server/generation/actions.ts)、[引用冻结](../../InfiniteInteraction/server/generation/reference-snapshot.ts)、[通用能力契约](../../InfiniteInteraction/shared/generic/contracts.ts)。

## 3. 范围与用户操作

### 3.1 本期范围

| 阶段 | Agent 负责的操作 | 用户在 Web 可以看到的结果 |
| --- | --- | --- |
| 发现 | 读取工坊健康、模型、参数、参考限制和任务状态 | 同一项目的工坊及实际阻断原因 |
| 准备 | 选择模型、显式参考、校验及预估，创建/修订请求 | 完整请求卡，标明外部 Agent 来源、准确版本和预估 |
| 确认及执行 | 获批后 apply；按并发与轮询提示继续 | 同一任务的排队、执行、入库和错误状态 |
| 素材迭代 | 图片检查、保存设定、参考生视频；取消、入库恢复或准备新提案后重新生成 | 结果素材、请求血缘和可用恢复动作 |
| 制作 | 场景、生成视频采用、图层、音轨、四类互动、出口和复核提案 | 原画布、时间线和预览直接更新 |
| 交付 | 结构检查、路径模拟、实际试玩、私有工程导出 | 可登录试玩的同一游戏及可追溯测试报告 |

四类互动为 choice、timed_click、rapid_click、region。故事规划、提示词创作与分镜推理由外部 Agent 完成；MCP 提供确定性的产品操作。

### 3.2 明确排除

不新增服务端 Agent/工作流 DAG、持久草稿、自动编剧模型、任意代码执行、供应商配置或密钥管理、支付/额度扣减、跨项目资产搬运、无限批量生成或任意 URL 抓取。不增加新模型能力来满足示例，也不承诺所有模型都支持图生视频或多参考输入。

V2 的全流程不以公开发布为必要条件。需要 unlisted 发布时继续使用独立发布提案；私有试玩、私有冻版、工程导出不自动授予公开访问权。

## 4. 技术栈、目录与执行命令

沿用本仓库 `package.json`/lockfile：Next.js 16.2.7、React 19.2.7、TypeScript 5.x、Zod 4.x、PostgreSQL/pg、MCP SDK 1.x（声明范围 `^1.32.1`）、Vitest 1.6.x、FFmpeg/ffprobe、sharp。这里是工作区依赖事实，不是建议升级版本；本期不要求新增依赖或升级 SDK。

所有业务实现位于 `InfiniteInteraction/`：

| 位置 | 现有职责 / 拟改造 |
| --- | --- |
| `app/api/mcp/route.ts`、`server/mcp/server.ts` | 保留 V1 注册及协议入口 |
| `app/api/mcp/v2/route.ts`、`server/mcp/v2/`（拟新增） | V2 注册、工坊/生成适配、安全 DTO；复用业务服务 |
| `shared/mcp-contracts-v2.ts`（拟新增） | 36 个工具输入/输出、错误、规范化类型的唯一机器契约 |
| `server/generation/`、`server/models/generic/` | 共享 preflight、请求改版、确认及动作判定；继续由原 Worker 执行 |
| `server/mcp/proposals.ts`、`server/conversations.ts` | 抽出事务内 helper，维护来源与提案一致性 |
| `app/infinite/Workbench.tsx`、`ExternalAgentDialog.tsx` | 工坊历史来源、准确请求定位、生成请求批量审阅 |
| `db/migrations/` | 增量元数据/约束/索引迁移；编号实施时取下一可用号 |
| `__tests__/unit/`、`__tests__/integration/` | 契约、输入、事务、生命周期及跨入口测试 |
| `scripts/` | 复用 MCP HTTP / 本地 Codex 验收入口，增加 V2 模式 |
| `../docs/specs/14-*`、`15-*` | 本规格及接口；证据保存 `../tasks/reports/` |

现有可执行命令如下。在仓库根目录先 `cd /Users/haon.hsu/Developer/VideoGame/InfiniteInteraction`；生产/测试数据库选择由本地环境提供，命令和报告中不得输出凭据。

```sh
npm run db:migrate
npm run dev
npm run worker:generation
npm run worker:media
npm run worker:publish
npm run typecheck
npm run lint
npm run test:run
npm run test:integration
npm run test:mcp-http
npm run test:mcp-codex-agent
npm run verify:client-secrets
npm run build
```

各 Web/Worker 命令在独立终端运行；`worker:publish` 只在发布构建验收时需要。dev 与 build 串行，避免共享 `.next` 冲突。实施阶段给现有验收脚本增加 `--api-version=2`，届时运行 `npm run test:mcp-http -- --api-version=2` 与 `npm run test:mcp-codex-agent -- --api-version=2`；这些参数目前尚未实现，不把当前脚本的 V1 通过当成 V2 通过。

代码沿用命名导出、camelCase 函数、严格 Zod 输入与 `requireCondition` 错误风格。下面摘自现有生成动作，体现“身份检查—行锁—状态校验—幂等回执”的实现方式：

```ts
const owner = await client.query(
  'SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',
  [projectId, actor.id],
);
requireCondition(owner.rowCount, 404, 'PROJECT_NOT_FOUND', '项目不存在或没有访问权限。');
```

V2 的适配层必须使用推导出的输入/输出类型，不能沿用 `input:any`、`data:unknown` 掩盖不一致；所有权从已认证 Actor 得到，不从参数读取。

## 5. API 版本与兼容策略

- 原 `/api/mcp` 继续提供 V1 33 个工具、原字段和 `meta.apiVersion="1"`。
- 新 `/api/mcp/v2` 提供 36 个工具及 `meta.apiVersion="2"`：保留 33 个名字，增加 `mcp_get_workshop`、`mcp_get_generation_model`、`mcp_revise_generation`。改动契约以配套 V2 文档为准。
- URL 显式选择产品 API 版本；它不是 MCP 协议版本，也不通过 initialize 中的协议版本字段选择业务 Schema。
- 共用现有用户级 Token、同一数据库与文件通道。Token 仍只允许规定的 MCP 路径，不开放 Cookie REST API。
- 默认不让一个客户端同时注册两个同名 server；迁移时将其 endpoint 切换到 V2 并重新发现工具。旧客户端不强制迁移。
- 提案保存 `contract_version`、`compiler_version`，按保存时的版本解释，不按当前部署重新编译已批准内容。V1 不能 apply V2 提案，返回 `API_VERSION_MISMATCH`；V2 可读取并通过原版本执行器恢复 V1 提案，不把旧 payload 转成新版。
- Web 识别两种提案版本。旧 V1 回执与批准身份不重写；共用业务层的原子性/安全修复可惠及 V1，但不静默改变其公开字段。

## 6. 同源业务服务与原子性

```text
外部 Agent → MCP V2 → 工坊/生成业务服务 ← 原 Web 工坊
                          │
                 请求版本 + 生成提案
                          │ Web 审阅
                 原子确认 / 同一 jobId
                          │
                 原 generation Worker
                          │
                 同项目 ready 素材
                          │
              独立编辑提案 → 原时间线 / runtime
```

### 6.1 只保留一个事实来源

会话消息用 `conversation_messages`，请求用 `generation_requests`，执行用 `generation_jobs`，文件用 `assets`，编辑用现有项目命令。MCP 来源和提案是关联信息，不再存第二份任务状态、结果文件或作品文档。

新增共享服务边界：`preflightGeneration`、`prepareGenerationInTransaction`、`reviseGenerationInTransaction`、`confirmGenerationInTransaction`、`generationActions`。名称为拟议实现接口；Web 和 MCP 必须调用同一套校验和状态判断。

### 6.2 准备与改版事务

先按用户和幂等键查原回执，命中同请求立即返回；随后才检查当前模型与引用。新请求在一个事务内创建来源、消息、请求 v1、生成提案及回执。错误全部回滚，Worker 不会看到未确认请求。

改版只允许当前最新 pending 请求；绑定 requestId、baseVersion、原 messageId，创建 v+1 并将旧版本 superseded。原消息保留创作历史，新的请求卡显示新版完整输入。旧 pending/approved 提案转 stale；新版本新提案，批准不继承。生成输出类型不可改；切换同输出类型模型可以，但必须重新 preflight。已提交请求必须另建请求，不改写运行任务。

### 6.3 确认与排队事务

现有业务函数的公开包装器仍可开启事务，但内部逻辑必须接受同一个 PoolClient。MCP apply/网页单项确认/网页“批准并执行”在一个事务中验证 Token、提案、请求及冻结依赖，插入或找回唯一 job，更新请求 submitted、提案 applied、确认命令与 MCP 回执。不能用“事务外业务提交后再补提案”实现。

全入口使用同一锁顺序：发起 Token（如有）→ MCP 幂等记录/提案（按 ID 排序）→ 项目 → 请求版本 → job。Web 对 MCP 来源的请求也获取关联锁；撤销 Token 遵循同序。使用唯一约束保证 `(project_id,request_id,request_version)` 最多一个 job。供应商调用和文件下载一律在事务提交后由 Worker 完成。

结果不明时先查原提案/请求/任务。响应丢失重放同 proposalId 返回同 jobId；并发确认不重复消费。撤销连接阻止新的提交，不回滚已提交任务或删除结果。任务不是因为 MCP 断开而取消。

## 7. 模型能力、规范化和预估

模型摘要包含 source、outputKind、modelVersion、providerVersion、default、available 与 reason。详情返回现有 Capability 的安全投影：modes、roles、参数类型、默认值、条件固定值、组合 constraints、参考文件限制，以及提示词/数量/字节总限制；剔除 protocol、pricing 原始规则、Base URL、header、credentialRef 和执行快照。

“可用”表示配置和运行前置允许提交，不等于供应商调用一定成功。Worker 离线、紧急停止、模型停用、凭据缺失分别返回可操作阻断原因，不能伪称支持生成。

三个前置指纹分工固定：

- `inputHash`：业务版本、项目、模型版本、输出类型、模式、trim 后提示词、有效参数、按序媒体与显式设定选择。对象键排序，数组保持顺序；不含幂等键、随机身份、时间或预估。
- `dependencyHash`：模型/供应商/适配器冻结身份及所选资产摘要、设定冻结指纹；不因未引用场景编辑而变化。不向外泄露内部凭据字段。
- `estimateHash`：消费模式、币种、精确预估、规则版本及计价依据；不含动态 expiresAt。个人模型也有明确 `none` 指纹，不把它当作零元报价。

estimate 返回 normalizedInput、三个指纹、validUntil 和字段级 issues；不写消息、不创建任务、不联系供应商。prepare/revise 必须回传这些前置条件；服务端重新计算，任何差异都给出准确错误，不忽略或替 Agent 更换模型/参数。

为了在不保存估算草稿的前提下验证其有效期，preflight 附加服务端 HMAC proof，绑定用户、项目、三个指纹与最多 10 分钟的 validUntil。新增服务端配置 `MCP_PREFLIGHT_SIGNING_KEY`（至少 32 个随机字节），多实例一致；该值不进入客户端或仓库。proof 只是校验凭据，不是生成授权。密钥轮换使尚未使用的 proof 失效，已保存的请求/提案不因此丢失；其后执行按冻结提案的有效期校验。

费用沿用现有 `estimate_only` / `none`：内置使用 `exactMicroYuan`（1 元 = 1,000,000 微元），个人不计价但可能由供应商收费。V2 不引入预算预扣/退款。preflight 不是授权，payloadHash 冻结最终请求、依赖和已展示的消费信息；到期后新建/改版提案再执行。

## 8. 参考、生成状态与结果恢复

### 8.1 显式引用

外部 Agent 为每个媒体项传唯一 refKey；referenceSelections 必须引用同一 assetId + refKey，服务端不可分别生成两个键。只选择一个文件就只传一个文件，不隐式展开角色全部设定。别名/引用顺序必须保留，用于现有适配器的提示词编译。

先校验同项目、ready、非归档和摘要，再校验该模式的角色、数量、大小、尺寸、比例、时长、编码及总限制。业务上限与模型上限取严格者。准备和确认都冻结/复验，供应商只能收到通过检查的指定媒体。

### 8.2 状态与动作

保留请求状态及 job 原始状态；额外给出适合 Agent 的互斥 state 分类。`submit_unknown`、`cancel_requested`、运行重试耗尽而待人工核对、未知状态均为 needs_attention；不能按“尚未成功”推断 failed。状态映射和允许动作见 API 文档。

长耗时媒体适配器必须优先使用供应商可持久化的异步任务协议：提交阶段只取得并保存供应商任务 ID，随后由 Worker 轮询终态并入库，不能依赖一个延长超时的同步 HTTP 连接等待最终媒体。以兔子 GPT Image 2 为例，文字生图和参考图编辑分别提交到 `/async/v1/images/generations`、`/async/v1/images/edits`，保存返回的 `id`，再查询 `/get-async?id=...`；`queued/not_start/submitted/in_progress` 为非终态，`completed/failure/expired` 为终态，完成后从 `result` 解包并立即复制到产品存储。适配器版本升级，历史 job 继续使用其冻结版本。

即使采用异步协议，提交响应丢失仍可能形成外部任务已创建而本地没有任务 ID 的窗口。此时只能进入 `submit_unknown` 并按业务指纹、Request-ID 或供应商日志对账，禁止盲目重发；单纯提高客户端超时时间不能消除该窗口。

动作来自共享判定：取消需要 queued/preparing 且尚未提交；入库恢复必须有可恢复的已成功供应商结果；重生成需要确定失败且不存在可恢复结果/未知外部副作用。任何动作最终执行前再校验，查询中的 allowed=true 不是租约。

供应商成功 → 下载/内容探测/存储 → asset ready → job succeeded，只有最后两个条件同时成立才在可用 results 中列出 asset。结果无效、文件归档或丢失时返回阻断信息，不能把 result_asset_id 非空当成成功。

V2 仍使用现有一次任务一个结果的能力；`results` 使用数组投影便于统一消费，但本期上限 1。不通过新增 batch/count 参数承诺供应商多候选。

### 8.3 历史、来源与轮询

工坊历史包括 Web 和 MCP 发起请求，各版本可查询；来源为 web/mcp/unknown，不能通过推测来源补写历史。查询服务按 SQL 条件过滤并使用 keyset 游标，禁止取全表后内存分页。游标绑定用户、项目和筛选条件，状态变化后可能需重新首屏查询，不宣称快照一致性。

活动任务 `pollAfterMs` 默认 5000；needs_attention 不持续快轮询，返回 Web 核对位置。客户端用指数退避并加入抖动，尊重服务端更长等待时间；同用户多任务轮询共用读限流。V2 不新增无限等待工具或服务端常驻 Agent。

## 9. Web 审阅与从生成到采用

### 9.1 可审阅的生成卡

工坊复用现有请求/历史界面，展示来源、模型来源/版本、完整提示词、有效参数、明确参考缩略图及文件身份、消费说明、精确请求版本与提案状态；提供请求/任务定位链接。不可只让用户看一段 JSON 或 Agent 自写摘要。

可选 Web 审阅保留同项目的生成批量批准：每批最多 20 个已冻结 generation_submit 提案，逐项可展开，明确列出所有选中条目、预估合计和未计价条目数量。只有全部通过当前依赖/到期/归属检查才原子批准；任何一项失效则整批不批准，返回逐项问题。已经 applied 的条目不可混入新批次。

批量批准只记录准确 payloadHash，不排供应商任务。Agent 按可用并发逐个 apply；排队失败保留批准态且可按原提案恢复。批准后到执行前依赖仍会复验。没有“批准未来任意请求”、不将发布或编辑混入生成批次。用户也可继续单项批准/批准并执行。

### 9.2 制作闭环

1. 生成图片 ready 后，Agent 用 inspect_asset 检查；可通过 `reference.upsert` 提案存为人物/场景/道具设定。
2. 按目录读取支持参考输入的视频模型；把该图片作为媒体项并显式关联设定；重新 preflight → prepare → apply。
3. 视频成功后用独立单项 `generated_video.insert/replace` 提案采用，绑定当前 revision、任务身份及目标；图片用 `media.insert/replace`。生成请求中没有 sceneId/clipId/autoAdopt。
4. 采用回执必须返回真实 clipId/idMap；读取实际媒体时长，再设置互动窗口。短片默认拒绝，明确 shorten 才缩短，不自动漂移后续素材或出口。
5. 换片影响互动位置/时间时保留 reviewRequired；调整参数后进行独立互动复核。Web 应逐项选择确认，不能由“approve”按钮自动把全部 interactionId 填为已复核。
6. 结构/发布检查、路径模拟和浏览器试玩后，交付私有预览与工程导出。内容不满意是新一次生成，不是故障自动重试；需新提案，是否确认由 Agent 策略决定。

私有冻版创建后 `status=pending, build=null, buildGeneration=0` 是稳定的“仅冻结未排构建”状态，pollAfterMs 必须为 null。若用户未要求公开发布，Agent 不等待 publish worker 把它变成 ready，也不为消除 pending 自动发布。

## 10. 数据迁移、限流及可观测性

拟增量迁移（实施前核对当前下一迁移号）：

- `mcp_proposals.contract_version` 默认 1；`mcp_requests` 记录产品 API 版本，requestHash 包含工具、版本和规范化输入。同用户幂等键命名空间不分裂。
- `generation_requests` 增加可空/默认 unknown 的来源元数据（source、origin_token_id、origin_tool、origin_trace_id），不保存 Token 明文；历史只在证据充分时标注来源。
- 为生成提案建立 projectId + requestId + requestVersion 的类型化关联与唯一性约束，避免依赖 payload JSON 扫描；旧记录先校验再回填，冲突记录保留并报告。
- 为请求版本排序、状态/项目/来源过滤、任务 request 唯一身份补足约束/索引；已有约束先复用，迁移不重复创建。
- 预估不新建付费账本；任务状态和恢复信息继续使用 generation_jobs。批量批准可在审计事件记录 batchId，不新建工作流状态机。

沿用读 60/min、写 10/min、媒体检查 6/min 且同时 2 个的默认用户级限制。V2 明确返回 retryAfterMs；部署多进程时不能各自扩大额度，应使用共享存储计数（优先复用 PostgreSQL，不为此强制新增 Redis）。生成并发单独由现有运行配置约束，所有入口共同计数；事务中锁项目后计算活动任务，避免同时确认突破上限。

结构化日志记录 traceId、用户内部 ID、来源、工具、requestId/version、proposalId/jobId、状态迁移、耗时、错误码与是否重放。指标区分 prepare/confirm/submit/ingest、重复请求命中、未知提交、Worker 健康、轮询与限流。默认不记录完整提示词、媒体字节、Token、供应商认证或原始响应。

灰度开关拟用 `MCP_V2_ENABLED`，依赖现有 `MCP_ENABLED`。关闭 V2 只阻止新 V2 请求，既有 Worker 任务继续；Web 仍能读取历史。回退时保留增量列、任务、素材和提案，不执行破坏性 down migration。

V2 启用前必须校验 preflight 签名配置存在且长度合格；缺失时启动健康检查报告不可用，不能使用固定开发密钥兜底。Web 使用内部可信调用或同一 preflight 服务，不能因它是 Cookie 入口而跳过冻结依赖校验。

## 11. 验证策略与验收条件

使用现有 Vitest 单元/集成测试及真实 MCP SDK/CLI。单元关注纯规范化、状态映射、Schema 和错误；集成使用隔离 PostgreSQL 用户/项目及可计数的模拟供应商，重点验证并发、故障窗口和副作用次数。浏览器测试使用原播放器，不能直接注入成功事件代替点击。

| 编号 | 必须可证明的条件 | 证据/验证 |
| --- | --- | --- |
| V2-01 | V1 仍列 33 工具；V2 列 36；每个工具成功/错误与 Schema 一致 | SDK tools/list/call、契约夹具和跨版本测试 |
| V2-02 | 他人项目、模型、请求、提案、素材不可读取/操作；撤销 Token 后不能新提交 | 双账号 HTTP 与 Web/MCP 集成测试 |
| V2-03 | 模型详情包含角色/参数/组合规则，离线/停用原因准确 | 目录夹具、Worker 心跳与运行配置测试 |
| V2-04 | 同输入多次预估、对象键换序、不同幂等键得到同 inputHash；引用三元组能正确冻结 | 单元及真实预估→准备；数组换序则改变 hash |
| V2-05 | 预估无消息/job/供应商调用；prepare 创建完整关联但不调用供应商 | 数据计数与模拟供应商调用计数 |
| V2-06 | 在准备任一步故障不留下孤儿消息/请求/提案；同键重放回原身份 | 事务故障注入及并发同键测试 |
| V2-07 | 改版 v+1、旧卡 superseded、旧批准失效；改版/确认竞态只允许一个胜者 | Web/MCP 交错集成测试 |
| V2-08 | 同请求 Web 与 MCP 同时确认/响应丢失，只有一个 job 和一次供应商提交 | 唯一身份断言、重放及进程恢复测试 |
| V2-09 | 模型、所选资产、设定、报价规则改变或过期阻止执行；无关场景编辑不阻止生成 | 各依赖单独变化夹具 |
| V2-10 | batch 精确批准 1–20 条；一条失效整批不批准；个人模型费用不当作 0 | Web 审阅和事务测试 |
| V2-11 | state/source/outputKind 筛选与游标生效；断线可找回待批、执行中、已完成 | 超过一页的混合状态集成测试 |
| V2-12 | 取消只在安全状态成功；submit_unknown 不重发；入库重试不增加供应商生成次数 | 取消/抢占竞态、超时、恢复测试 |
| V2-13 | job succeeded 且 asset ready 才可采用；输出元数据/指纹准确，无原始供应商 URL | 无效内容、处理失败、归档及去敏测试 |
| V2-14 | 生图→设定→显式参考视频→采用→互动全过程同源可追溯 | 模拟 E2E 必跑；至少一个支持的真实供应商组合另行签收 |
| V2-15 | 四类互动实际成功，QTE 超时路由正确；换片复核不被自动清除 | DOM 点击/连点/区域命中、真实计时与截图 |
| V2-16 | 未发布私有冻版不被报告构建失败/无限等待；导出及预览可读取 | freeze/get_version、下载摘要及登录预览 |
| V2-17 | 原 V1 测试、Web 工坊及已有编辑链路不回归；浏览器无密钥 | typecheck/lint/unit/integration/build、client-secrets |

验收游戏使用独立新测试项目，不覆盖现有 Demo。最低包含：3 个以上叙事场景、2 个结局、真实 AI 图片及其参考生成视频、四类互动的成功路径及 QTE 超时路径。若实际供应商不支持所需参考模式，报告能力缺口并选择已配置且可用的模型；不临时改供应商配置或用上传视频冒充生成。

真实供应商验收必须记录符合 Agent 运行策略的准确请求与授权依据、调用次数和预估说明；首次真实成本验收与模拟测试分开执行。没有真实调用证据时状态为“机器测试通过，真实生成待验”，不能标为完整通过。报告包含客户端版本、API/编译版本、projectId/revision、requestId/version、jobId/assetId、验收路径和截图，不含凭据。

## 12. 实施依赖与边界

建议实现依赖顺序：V2 Schema/版本路由 → 共享规范化与动作判定 → 原子准备/改版/确认 → 历史与工坊投影 → Web 批量审阅 → 生成到采用闭环 → 故障/兼容测试 → 真实 Agent 与浏览器验收。各步的验证条件对应上一节；本节是方案依赖，不是已批准的任务清单。

**始终执行：** 所有权、严格输入、有限输出、稳定幂等、状态/版本再校验；引用同项目 ready 资产；Web/MCP 同源；保留历史与未触及编辑字段；按改动范围运行相关测试；如实区分模拟、真实生成和实际试玩。

**实施前明确范围：** 本规格所列增量迁移在整体规格批准后纳入正常实施；额外数据库结构、依赖/CI 变更、新模型或超出具体请求的消费授权另行审阅。公开发布、后续不限请求的额度授权不由 V2 工具可用性推定。

**禁止：** MCP 接受 autoApprove/供应商密钥/任意 URL/底层命令；取消结果未知时自动重发；修改已冻结 payload；通过数据库直接造验收素材或写作品；省略失败测试；把生成、入库、采用、发布任一中间状态称为全部成功。

## 13. 审阅项

1. 当前采用“准备准确请求后 Agent 直接执行”。人工确认、预算与无人值守范围由 Agent 策略决定，MCP 不增加预算托管或审批工作流。
2. 真实生成验收使用哪组已配置且支持“图片→参考视频”的模型、允许多少条具体请求，在执行验收时按实际目录准备供确认；不硬编码供应商或未经核验的价格。
3. 本稿审阅通过后再进入任务拆分与实施；所有 V2-xx 条目目前均为验收要求，未签收。
