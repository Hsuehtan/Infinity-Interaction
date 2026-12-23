# MCP 接口文档 V2：AI 工坊与完整互动制作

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

日期：2026-10-12 · 规格版本：2.0-draft · 产品 API 版本：`2` · 状态：待审阅，未实现。

配套：[MCP 实现方案 V2](14-external-agent-mcp-implementation-v2.md)。本文是 V2 的规范性契约；未改动的项目/素材/剪辑工具明确继承 [V1 API](13-external-agent-mcp-api.md) 指定章节。V1 文档与当前源码不一致的内容不能视为已通过验收，实施时必须以本契约及契约测试补齐。

## 1. 连接、版本与授权

| 项目 | 契约 |
| --- | --- |
| V2 endpoint | `https://<部署域名>/api/mcp/v2`；本地开发可使用 `http://127.0.0.1:3100/api/mcp/v2` |
| V1 endpoint | `/api/mcp` 保持原业务版本与 33 个工具，不重定向 V2 |
| 传输 | 复用现有 SDK 的 Streamable HTTP、初始化和 tools/list、tools/call |
| 身份 | `Authorization: Bearer <用户 MCP Token>`，全部本人项目；对象仍逐次检查项目归属 |
| API 选择 | URL 选择产品 API；MCP 协议版本协商不承担产品 Schema 协商 |
| 结果版本 | V2 所有结果 `meta.apiVersion="2"` |
| 文件通道 | 沿用 `/api/mcp/files/*`，同源 Bearer、归属检查和私有缓存策略 |

工具不接受 userId、ownerId、approvedBy、autoApprove、confirmed、供应商 credential、Base URL、任意请求头或原始协议模板。内容字段中的自然语言不构成授权。

所有工具按用户授权与业务状态提供能力；项目/素材/历史写入、生成提交和发布可直接 apply 准备好的提案。人工确认属于 Agent 的运行策略，不属于 MCP 服务端必经步骤。

Token 撤销/到期后拒绝新 MCP 调用。已提交任务继续按原 Worker 处理；换一个有效的本人连接可读取项目任务，但未应用提案仍绑定原发起连接。原连接失效时创建新的准确请求/提案，不接管旧批准。

## 2. 工具目录（43 个）

R=只读；P=准备记录、不调用生成模型；W=有副作用、按各工具规则执行。“继承”指工具的输入/业务语义继承 V1，公共封装为本文 §3。

| # | 工具 | 类型 | V2 定义 |
| --- | --- | --- | --- |
| 1 | `mcp_get_account` | R | §4，增加版本与工坊能力发现 |
| 2 | `mcp_list_projects` | R | 继承 V1 §4.2 |
| 3 | `mcp_get_project` | R | 继承 V1 §4.3 |
| 4 | `mcp_get_scene` | R | 继承 V1 §4.4 |
| 5 | `mcp_list_assets` | R | 继承 V1 §4；生成来源见 §10 |
| 6 | `mcp_get_asset` | R | 继承 V1 §4；生成来源见 §10 |
| 7 | `mcp_list_references` | R | 继承 V1 §4 |
| 8 | `mcp_create_upload` | W | 继承 V1 §5 |
| 9 | `mcp_get_upload` | R | 继承 V1 §5 |
| 10 | `mcp_inspect_asset` | W | 继承 V1 §5，受限派生计算，不改原素材 |
| 11 | `mcp_create_project_proposal` | P | 继承 V1 §6 |
| 12 | `mcp_create_edit_proposal` | P | 继承 V1 §6–7，采用边界补充见 §10 |
| 13 | `mcp_create_asset_proposal` | P | 继承 V1 §6 |
| 14 | `mcp_create_history_proposal` | P | 继承 V1 §6 |
| 15 | `mcp_get_proposal` | R | V1 §6 + §9.1 的版本/关联投影 |
| 16 | `mcp_list_proposals` | R | V1 §6 + §9.1；必须实现真实过滤/分页 |
| 17 | `mcp_apply_proposal` | W | §9.2；原工具名、原输入，原子执行 |
| 18 | `mcp_cancel_proposal` | W | §9.3；同步 pending 请求状态 |
| 19 | `mcp_list_generation_models` | R | §5.1；分页模型摘要 |
| 20 | `mcp_estimate_generation` | R | §7.1；统一校验、预估与前置条件 |
| 21 | `mcp_prepare_generation` | P | §7.2；原子创建消息/请求/提案 |
| 22 | `mcp_get_generation` | R | §8.1；准确版本、动作及结果 |
| 23 | `mcp_list_generations` | R | §8.2；筛选、来源、分页恢复 |
| 24 | `mcp_cancel_generation` | W | §8.3；状态限定取消 |
| 25 | `mcp_retry_generation_ingest` | W | §8.4；只恢复原结果 |
| 26 | `mcp_validate_project` | R | 继承 V1 §9，区分结构/发布检查 |
| 27 | `mcp_simulate_playthrough` | R | 继承 V1 第 9 节，验证输入、分支和结算，真实命中另验 |
| 28 | `mcp_get_preview` | R | 继承 V1 §9，需登录原播放器 |
| 29 | `mcp_freeze_version` | W | 继承 V1 §10，冻结私有快照而不构建 |
| 30 | `mcp_list_versions` | R | 继承 V1 §10 |
| 31 | `mcp_get_version` | R | 继承 V1 §10，补充 §11 的交付状态 |
| 32 | `mcp_create_publication_proposal` | P | 继承 V1 §10，独立提案执行 unlisted 发布 |
| 33 | `mcp_export_project` | W | 继承 V1 §10，私有 Infinite Interaction 工程备份 |
| 34 | `mcp_get_workshop` | R | 新增，§4.2 |
| 35 | `mcp_get_generation_model` | R | 新增，§5.2 |
| 36 | `mcp_revise_generation` | P | 新增，第 7.3 节 |
| 37 | `mcp_list_achievements` | R | 读取成就定义及引用位置 |
| 38 | `mcp_list_achievement_components` | R | 列出计分展示组件 |
| 39 | `mcp_get_achievement_component` | R | 读取展示组件的全部图层、绑定和引用 |
| 40 | `mcp_put_interaction_package` | W | 校验并登记项目内的隔离互动组件包 |
| 41 | `mcp_list_interaction_packages` | R | 分页读取互动组件包清单 |
| 42 | `mcp_get_interaction_package` | R | 按 digest 读取组件包 |
| 43 | `mcp_get_checkpoint_policy` | R | 读取项目本机检查点策略 |

成就组件负责展示指标，隔离互动组件负责接收操作并输出结果。字段和样例见 [Spec 19](19-mcp-game-creation-api.md)。部署可用工具以 `tools/list` 和 `mcp_get_account.capabilities.enabledTools` 为准。

没有 `run_workflow`、`generate_and_adopt`、`approve_generation` 或任意供应商透传工具。完整创作流程由 Agent 顺序组合这些确定性操作。

## 3. 公共类型、Schema 与幂等

### 3.1 类型与限制

本文用 TypeScript 类型记法定义字段；`?` 表示可选，`null` 表示明确不存在。实际 inputSchema/outputSchema 必须由 Zod 严格对象生成，拒绝未列字段。任意 JSON 仅限 V1 已明确支持的业务字段，V2 新类型不使用无边界 object。

| 类型 | 约束 |
| --- | --- |
| UUID | 有效 UUID；项目/模型/资产/请求/任务/提案/幂等键/媒体 refKey |
| ObjectId | V1 的场景/片段/轨道/设定 ID；1–100，`[a-zA-Z0-9:_-]` |
| Hash | 小写 SHA-256，`^[a-f0-9]{64}$` |
| Version | 正整数；project revision 另允许 0 |
| Instant | UTC ISO 8601，服务端时钟判断过期 |
| Scalar | string / finite number / boolean；不支持 null、数组或对象参数 |
| PageInput | `limit?:1..100` 默认 20，`cursor?:string` 最大 2000 字符 |
| Page<T> | `{items:T[],nextCursor:string|null}` |
| 文本计数 | V2 新生成字段按 JS/Zod UTF-16 code units 计数；trim 后 prompt 1–7000，alias≤30 |
| 媒体 | 每请求≤12 条、设定选择≤12 条，总原始字节≤45,000,000；同时受单文件与模型限制 |
| JSON | 单次常规输入/输出≤256 KiB，超量报 RESULT_TOO_LARGE，不静默截断 |

对象键按确定性顺序排序，数组保留次序，数字拒绝 NaN/Infinity。时间线继续使用 V1 秒及最多三位小数，媒体元数据明确 seconds/bytes，预估金额明确 micro-yuan；不得混用单位。

工坊列表按 `(createdAt DESC,requestId DESC,version DESC)` keyset 分页；模型列表按稳定 `(name,modelId)`，提案列表按 `(createdAt DESC,id DESC)`。游标为服务端校验的不透明值，绑定用户/项目/筛选条件；模型游标还绑定 catalogFingerprint，目录变动返回 SNAPSHOT_CHANGED。任务列表为实时视图，状态变化可移入/移出筛选，客户端按 requestId+version 去重并可从首页刷新。

### 3.2 成功、错误及提示

```ts
type Meta = {apiVersion: '2'; traceId: UUID};
type Warning = {code: string; message: string; sceneId?: ObjectId; objectId?: string};
type FieldIssue = {
  code: string;
  severity: 'error' | 'warning';
  path: string; // 例如 media[0].role；全局问题用空字符串
  message: string;
  assetId?: UUID;
  referenceId?: ObjectId;
};
type Success<T> = {ok: true; data: T; warnings: Warning[]; meta: Meta};
type Failure = {
  ok: false;
  error: {
    code: string;
    message: string;
    retryable: boolean;
    retryAfterMs?: number;
    nextAction?: 'correct_input' | 'refresh_model' | 'reestimate' | 'open_review'
      | 'poll' | 'retry_same_request' | 'retry_ingest' | 'open_workshop'
      | 'reconnect' | 'use_v2';
    details?: ErrorDetails;
  };
  meta: Meta;
};
```

`ErrorDetails` 按 code 定义严格联合，只允许本文规定的 issues、本人目标 ID、currentVersion/expectedVersion、reviewUrl/historyUrl 或 requiredApiVersion；不能放原始异常、任意 SQL、供应商 URL/header/body。每个工具注册 `Success<该工具数据> | Failure` 的输出 Schema。业务失败 `isError=true`；正常查询到失败 job 仍是 `ok=true`。

structuredContent 与 text 序列化结果一致；inspect_asset 可附带 V1 规定的受限多模态内容。认证/入口限流仍可为 HTTP 401/403/429。`retryable=true` 只允许原请求原键重试，不授权新建付费任务。

### 3.3 写入、执行和回执

创建/修订/取消/恢复采用 `(userId,idempotencyKey)` 唯一命名空间；requestHash 包含产品 API 版本、toolName 和严格解析后的完整客户端输入。相同键同输入先回原结果，再考虑当前业务状态；不同工具/版本/内容为 IDEMPOTENCY_CONFLICT。客户端修正输入必须用新键。

并发同键可短暂等待已有事务；超过等待上限返回 REQUEST_IN_PROGRESS + retryAfterMs，不泄露数据库唯一约束异常。prepare/revise 的提交中断后重放必须找到原 requestId/version/proposalId，不重复创建消息。

apply 以 proposalId 为幂等执行身份，expectedPayloadHash 必须相等；响应丢失时查询原提案或同输入重放。提案的 contractVersion 决定保存内容的解释器；V2 可按 V1 解释器恢复 V1 提案，V1 不能执行 V2 提案。

## 4. 账号与工坊发现

### 4.1 mcp_get_account

输入 `{}`。输出继承 V1 的 user、authorization、confirmationPolicy 和 limits。下列类型摘录 `capabilities` 的主要字段，完整结构见 [V2 机器契约](../../InfiniteInteraction/shared/mcp-contracts-v2.ts)。

```ts
type AccountCapabilitiesV2 = {
  apiVersions: ['1', '2'];
  activeApiVersion: '2';
  enabledTools: string[];
  activities?: {
    version: 1; actions: string[]; timeStep: number; maxTargets: number;
    maxOptions: number; maxText: number; maxExits: number; maxClicks: number;
    primitives?: {
      version: 2; targets: string[]; shapes: string[]; states: string[];
      completion: string[]; maxPoints: number;
    };
  };
  advanced: {
    temporal: {version: 2; modes: string[]; actions: string[]};
    components: {sdkMajor: 1; modes: string[]; limits: Record<string, number>; simulation: 'host-only'};
    checkpoints: {version: 1; storage: 'local'; simulation: 'temporary'};
  };
  gameCreation: {
    achievements: {read: boolean; write: boolean; components: boolean; timelineClips: boolean};
    interaction: {styleFields: string[]; temporalFields: string[]; achievementEvents: string[]};
    simulation: {achievementAssertions: boolean; stepChanges: boolean; settlementDiagnostics: boolean; visualValidation: boolean};
  };
  mediaInspectionKinds: ['image', 'video_frames', 'audio_excerpt'];
  imageGeneration: boolean;
  videoGeneration: boolean;
  publish: boolean;
  export: boolean;
  workshop: {read: true; reviseRequest: true; explicitReferences: true; batchWebApproval: true};
};
```

imageGeneration/videoGeneration 表示入口支持能力，不保证任何项目当前存在可用模型；项目即时可用性通过 get_workshop 和模型 status 获取。confirmationPolicy 六类操作均为 agent_managed，增加 `generationBatchApproval:{enabled:true,maxItems:20}`，不能返回 auto=true。limits 增加 promptCharacters=7000、mediaInputs=12、referenceSelections=12、referenceBytes=45000000 和各限流桶配置。

### 4.2 mcp_get_workshop（新增）

输入 `{projectId:UUID}`。输出：

```ts
type WorkshopView = {
  projectId: UUID;
  projectRevision: number;
  observedAt: Instant;
  runtime: {
    imageEnabled: boolean;
    videoEnabled: boolean;
    workerOnline: boolean;
    emergencyStopped: boolean;
    maxConcurrent: number;
    activeJobCount: number;
    availableSlots: number;
  };
  modelSummary: {
    image: {availableCount: number; defaultModelId: UUID | null};
    video: {availableCount: number; defaultModelId: UUID | null};
  };
  counts: Record<GenerationState, number>;
  links: {workshop: string; history: string; assets: string; models: string};
};
```

counts 与 §8.2 状态映射一致，每请求版本计一条；superseded/expired 计 inactive。activeJobCount 用原并发服务状态集合，submit_unknown 即使分类为 needs_attention 仍占槽。availableSlots=max(0,maxConcurrent-activeJobCount)，仅是读取时观察，不保证随后提交有槽。

不返回整个消息列表、持久草稿、环境变量、Worker 主机或其他项目数据。所有 links 为服务生成的需登录 URL。没有健康心跳时 workerOnline=false；不探测或启动用户本地进程。

## 5. 模型目录与输入约束

### 5.1 mcp_list_generation_models

输入 `{projectId,outputKind?:"image"|"video",source?:"builtin"|"personal",availableOnly?:boolean,limit?,cursor?}`；availableOnly 默认 false。

输出 `{projectId,catalogFingerprint:Hash,items:ModelSummary[],nextCursor}`：

```ts
type ModelSummary = {
  modelId: UUID;
  name: string;
  modelVersion: Version;
  providerVersion: Version;
  outputKind: 'image' | 'video';
  source: 'builtin' | 'personal';
  consumptionMode: 'estimate_only' | 'none';
  isDefault: boolean;
  status: {available: boolean; code: string; reason: string};
};
```

只返回当前产品模型来源模式允许用户使用的目录；source 筛选不扩大权限，不强制同时展示两种来源。停用但仍可见模型可返回 available=false，已归档/他人模型不返回。available=true 不代表供应商响应已经验证。

### 5.2 mcp_get_generation_model（新增）

输入 `{projectId,modelId,expectedModelVersion?:Version,expectedProviderVersion?:Version}`。

输出 `{projectId,model:ModelSummary,capability:GenerationCapability}`。指定版本与当前不符返回 MODEL_CHANGED，不能悄悄替换版本；非本人可用目录模型为 NOT_FOUND。

```ts
type GenerationCapability = {
  version: 1 | 2;
  outputKind: 'image' | 'video';
  modes: Array<{
    id: string;
    label: string;
    minMedia: number;
    roles: MediaRoleLimit[];
  }>;
  parameters: ParameterDefinition[];
  constraints: Array<{all: Condition[]; message: string}>;
  limits: {
    promptCharacters: 7000;
    mediaInputs: 12;
    referenceSelections: 12;
    totalMediaBytes: 45000000;
    maxResultAssets: 1;
  };
};
type Condition = {field: 'mode' | `params.${string}`; equals: Scalar};
type ParameterDefinition = {
  key: string;
  label: string;
  type: 'text' | 'boolean' | 'integer' | 'number' | 'enum';
  default?: Scalar;
  required: boolean;
  options?: Scalar[];
  min?: number;
  max?: number;
  visibleWhen?: Condition;
  requiredWhen?: Condition;
  fixedWhen?: {when: Condition; value: Scalar};
};
type MediaRole = 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video' | 'reference_audio';
type MediaRoleLimit = {
  role: MediaRole;
  min: number;
  max: number;
  maxBytes: number;
  mimeTypes: string[];
  minSeconds?: number;
  maxSeconds?: number;
  totalSeconds?: number;
  minDimension?: number;
  maxDimension?: number;
  minRatio?: number;
  maxRatio?: number;
  minFps?: number;
  maxFps?: number;
  videoCodecs?: string[];
  audioCodecs?: string[];
};
```

parameters/constraints 对齐 `shared/generic/contracts.ts`，constraints 中 all 全部成立表示禁止的组合并返回 message；visibleWhen 仅控制展示，不代表忽略校验。默认参数合并后校验 required/fixedWhen，显式非法值不能被默认值覆盖。videoCodecs/audioCodecs 投影现有参考视频策略，例如 H.264 与有声时 AAC/MP3；不是新增转码能力。

参数 key 遵循现有安全标识规则且禁止 __proto__/constructor/prototype；不返回 protocol、pricing 原始定义、供应商地址、认证方式或内部执行参数。

## 6. 公共生成输入与冻结条件

### 6.1 GenerationInput

```ts
type GenerationInput = {
  projectId: UUID;
  modelId: UUID;
  modelVersion: Version;
  providerVersion: Version;
  outputKind: 'image' | 'video';
  mode: string;
  prompt: string;
  parameters: Record<string, Scalar>;
  media: Array<{assetId: UUID; role: MediaRole; refKey: UUID; alias?: string}>;
  referenceSelections: Array<{referenceId: ObjectId; assetId: UUID; refKey: UUID}>;
};
```

全部字段必填，无参考时显式传两个空数组。mode 必须来自能力目录，不在客户端硬编码供应商通用名称。parameters 只允许该模型公开的键；预估返回已补默认值的 normalizedInput，后续应原样使用。

media.refKey 在请求内唯一、由调用者稳定生成；同文件可以在模型允许时以不同角色/不同 refKey 出现，但计入数量与字节限制。referenceSelections 必须唯一，且每项 `(assetId,refKey)` 对应 media 中一项；referenceId 必须确实包含该文件。不得分别重建 refKey、自动引用整个设定或自动为未选择文件补角色。

下层固定 schemaVersion=3、target={kind:"project"}。禁止 sceneId、clipId、scope、contextSnapshot、autoAdopt、autoConfirm、URL、绝对路径、extra_body、供应商参数穿透。

### 6.2 正规化与 Preflight

```ts
type Preflight = {
  inputHash: Hash;
  dependencyHash: Hash;
  estimateHash: Hash;
  validUntil: Instant;
  proof: string;
};
type Consumption = {
  mode: 'estimate_only';
  status: 'ready';
  currency: 'CNY';
  exactMicroYuan: number;
  breakdown: Record<string, number>;
  ruleVersion: string;
  basis: Record<string, string | number>;
  expiresAt: Instant;
  notice: string;
} | {
  mode: 'none';
  status: 'not_applicable';
  notice: '个人供应商可能收费，本产品不提供费用预估或扣费。';
};
```

金额使用安全非负整数微元；不得用 0 代替未知。breakdown/basis 的键由服务端计价白名单限定，不能混入供应商原始内容。底层 consumption 中的内部 contractHash 不直接透出，其变更被 dependencyHash 覆盖。

inputHash/dependencyHash/estimateHash 的分工见实现方案 §7。SHA-256 的编码为 UTF-8 canonical JSON：对象键递归排序，数组按输入顺序，去除 undefined，提示词只 trim 首尾、不改内部文本。inputHash 不含 idempotencyKey、refKey 的临时替代值、时间和 proof；调用者传入的稳定 refKey 本身属于规范化输入。

proof 是服务端对用户、项目、三个 hash、validUntil 和签名版本生成的 HMAC 证明，最大 2048 字符。使用服务端专用 `MCP_PREFLIGHT_SIGNING_KEY`（至少 32 个随机字节），禁止复用用户 Token 或供应商 Key；多实例使用同一配置，轮换使未使用的旧 proof 失效并要求重新预估。proof 不含明文凭据，不是提交授权，不写到 URL。

validUntil 为服务器生成，最多 10 分钟，且不超过内置预估有效期。个人模型也有 preflight 有效期。该证明避免为只读 estimate 建立数据库草稿，同时防止客户端自行延长有效期。即使 proof 有效，prepare/revise/执行仍需重验当前业务依赖；旧成功幂等回执的读取不因 proof 过期而失败。

## 7. 预估、准备及修订

### 7.1 mcp_estimate_generation

输入 GenerationInput。

输出：

```ts
type EstimateView = {
  projectId: UUID;
  normalizedInput: GenerationInput | null;
  canPrepare: boolean;
  preflight: Preflight | null;
  consumption: Consumption | null;
  issues: FieldIssue[];
  providerCallStarted: false;
};
```

输入外层 Schema、鉴权、归属和明确模型版本错误使用 Failure。模型参数/媒体约束及临时可用性问题可返回正常诊断 `canPrepare=false`，含字段级 issues；preflight=null，不能据此准备；不能估价时 consumption=null。规范化无法完成则 normalizedInput=null，否则可返回规范化结果帮助修正。

没有 error 级 issues、运行前置允许且预估可得（或个人 none）时才 canPrepare=true，normalizedInput/preflight/consumption 非空。warning 不自动阻止准备。调用不创建 conversation/request/job/proposal、不上传媒体到供应商、不调用模型；只读取已探测媒体，不补做昂贵转码。

### 7.2 mcp_prepare_generation

输入 `{idempotencyKey:UUID,input:GenerationInput,expectedPreflight:Preflight,retryOfJobId?:UUID}`。

输出：

```ts
type PreparedGeneration = {
  projectId: UUID;
  requestId: UUID;
  version: Version;
  messageId: UUID;
  requestStatus: 'pending';
  inputHash: Hash;
  dependencyHash: Hash;
  consumption: Consumption;
  proposal: GenerationProposal;
  providerCallStarted: false;
  historyUrl: string;
};
```

同事务创建新 message/request v1/proposal/来源/回执。prepare 不直接调用模型，不因工具成功而生成素材。验证 proof 主体及到期，重算三个 hash；任一变化返回具体错误，全部无写入。

retryOfJobId 只接受 get_generation.actions.regenerate.allowed=true 的同项目原任务；执行前按共享策略再判断。创建新 requestId，记录血缘，新消费必须重新准备并执行，确认策略由 Agent 决定。不能重置原 job 或绕过存在的入库恢复；不带 retryOfJobId 的新请求是独立创作，也要准备并执行独立提案，客户端不能用它伪装未知任务重试。

### 7.3 mcp_revise_generation（新增）

输入 `{idempotencyKey,projectId,requestId,baseVersion,input:GenerationInput,expectedPreflight:Preflight}`；input.projectId 必须等于外层 projectId，否则 INVALID_ARGUMENT。

输出 `PreparedGeneration & {supersededVersion:Version,supersededProposalId:UUID|null}`。

仅最新且 pending 的 schemaVersion=3 请求可改版，包括 Web 创建的兼容请求。输出类型不得改变；提示词、同输出类型模型、参数、参考媒体可以变更。保留 requestId/messageId，创建 baseVersion+1；旧请求 superseded，旧未执行提案 stale，生成新 V2 提案。不能继承旧 approval，也不能在原 payload 上 patch。

改版与确认串行化；确认先成功则改版 REQUEST_NOT_EDITABLE，改版先成功则旧确认 REQUEST_VERSION_CONFLICT。旧版/输出类型不兼容请求返回 REQUEST_UPGRADE_REQUIRED，Agent 可用新 prepare 创建准确替代请求；保留旧记录。

## 8. 任务、结果、历史与恢复

### 8.1 mcp_get_generation

输入严格二选一：`{projectId,requestId,version}` 或 `{projectId,jobId}`；不可混用。request 版本不隐式取 latest，jobId 查到实际版本。

```ts
type GenerationState = 'pending_confirmation' | 'active' | 'succeeded' | 'failed'
  | 'cancelled' | 'needs_attention' | 'inactive';
type RequestStatus = 'pending' | 'submitted' | 'cancelled' | 'superseded' | 'expired';
type JobStatus = 'queued' | 'preparing' | 'submitting' | 'submit_unknown' | 'running'
  | 'ingesting' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'unknown';
type AllowedAction = {allowed: boolean; reasonCode: string | null; reason: string | null};
type ResultAsset = {
  assetId: UUID;
  type: 'image' | 'video';
  name: string;
  status: 'ready';
  contentHash: Hash;
  assetVersion: string;
  mime: string;
  bytes: number;
  duration: number | null;
  width: number;
  height: number;
  hasAudio: boolean | null;
};
type GenerationView = {
  projectId: UUID;
  requestId: UUID;
  version: Version;
  latestVersion: Version;
  messageId: UUID;
  requestStatus: RequestStatus;
  state: GenerationState;
  source: 'web' | 'mcp' | 'unknown';
  originTool: string | null;
  retryOfJobId: UUID | null;
  input: GenerationInput | null;
  legacy: boolean;
  inputHash: Hash | null;
  consumption: Consumption | null;
  proposalId: UUID | null;
  proposalStatus: ProposalStatus | null;
  job: null | {
    id: UUID;
    status: JobStatus;
    error: null | {code: string; message: string};
    createdAt: Instant;
    updatedAt: Instant;
    completedAt: Instant | null;
  };
  actions: {
    revise: AllowedAction;
    cancelRequest: AllowedAction;
    cancelJob: AllowedAction;
    retryIngest: AllowedAction;
    regenerate: AllowedAction;
    adopt: AllowedAction;
  };
  results: ResultAsset[];
  issues: FieldIssue[];
  nextAction: 'open_review' | 'apply_proposal' | 'poll' | 'retry_ingest'
    | 'prepare_regeneration' | 'inspect_result' | 'open_workshop' | 'none';
  reviewUrl: string | null;
  historyUrl: string;
  pollAfterMs: number | null;
};
```

历史 schemaVersion 1/2 请求可以读，无法无损转换为 GenerationInput 时 input=null、legacy=true、inputHash=null，issues 说明原因；不伪造字段，不开放 revise。旧费用语义无法转换时 consumption=null 并提示历史费用，不返回虚构零元估算。job 未来出现未知数据库状态时返回安全投影 status=unknown、state=needs_attention、issues.code=GENERATION_STATE_UNSUPPORTED，查询仍为 ok=true；不得强制转成 failed 或原样泄露任意状态字符串。unknown 是投影兜底，不是新增数据库任务状态。

状态分类按以下优先级，第一条匹配即停止：

| 条件 | state | 后续 |
| --- | --- | --- |
| 未知状态、submit_unknown/cancel_requested、存在待人工核对标志/轮询耗尽、submitted 却找不到 job | needs_attention | open_workshop；pollAfterMs=null |
| job=succeeded 但结果缺失/未 ready/归档/摘要无效 | needs_attention | results=[]，说明不一致，禁止采用 |
| job=succeeded 且结果 ready | succeeded | inspect_result |
| job=failed 且共享业务判断 retryIngest.allowed | needs_attention | retry_ingest，禁止 regenerate |
| job=failed 且已确认终止、无未知外部副作用 | failed | 可安全重新生成则 prepare_regeneration，否则 open_workshop |
| job=cancelled 或无 job 且 request=cancelled | cancelled | none |
| job=queued/preparing/submitting/running/ingesting 且无待核对条件 | active | poll，通常 5000ms |
| 无 job 且 request=superseded/expired | inactive | none |
| 无 job 且 request=pending，提案 rejected/cancelled/expired/stale/invalidated | inactive | 修订或在 Web 检查；旧提案不得执行 |
| 无 job 且 request=pending，尚无上述阻断 | pending_confirmation | pending/approved→apply_proposal；Web 来源无提案→open_workshop |
| 其他不一致组合 | needs_attention | open_workshop |

nextAction 是建议，执行始终由实时业务校验决定。actions 全部必填，不适用时 allowed=false；reasonCode/reason 两者同为空或同为具体拒绝原因。

供应商采用异步媒体协议时，MCP 不暴露供应商任务 ID 或轮询端点；服务端保存任务 ID 并负责轮询。外层异步任务仍在排队或执行时返回 active；外层完成且结果素材已入库后才返回 succeeded。提交响应在任务 ID 落库前丢失时必须返回 needs_attention，而不是把供应商可能仍在执行的请求报告为 failed 或自动重发。

取消判定需检查供应商 taskId 与提交阶段；retryIngest 判定复用实际恢复服务所需的 result/终态/入库/结算条件；regenerate 不允许 submit_unknown、活跃任务、可恢复结果或已创建的活跃重试请求。adopt 只代表结果满足素材采用前置，目标场景/版本另在编辑提案中校验。

results 只有 0 或 1 项；不得仅因为 result_asset_id 非空就填入。只给安全元数据，内容通过 get_asset/inspect_asset 获取，不返回供应商结果 URL、任务令牌、凭据、storageKey 或 execution_snapshot。

### 8.2 mcp_list_generations

输入 `{projectId,outputKind?:"image"|"video",source?:"web"|"mcp"|"unknown",state?:GenerationState,requestId?:UUID,limit?,cursor?}`。

输出 `{projectId,items:GenerationSummary[],nextCursor}`：

```ts
type GenerationSummary = {
  requestId: UUID;
  version: Version;
  latestVersion: Version;
  outputKind: 'image' | 'video';
  source: 'web' | 'mcp' | 'unknown';
  requestStatus: RequestStatus;
  state: GenerationState;
  jobId: UUID | null;
  jobStatus: JobStatus | null;
  proposalId: UUID | null;
  proposalStatus: ProposalStatus | null;
  summary: string; // 提示词摘要，最多 500 字符；全文通过 get_generation
  createdAt: Instant;
  resultAssetIds: UUID[]; // 同 results 的成功且 ready 条件，不能包含处理中对象
  historyUrl: string;
};
```

一行一个请求版本，包含 Web 与 MCP，requestId 可查询改版血缘。不带 state 时包含 inactive。全部过滤在数据库分页前执行，不能无视 state 或把 proposalId 固定填 null。实时 state 使用同一映射函数/SQL 规则，summary 与详情分类一致。

### 8.3 mcp_cancel_generation

输入 `{idempotencyKey,projectId,target}`，target 为 `{kind:"request",requestId,version}` 或 `{kind:"job",jobId}`。

输出 `{projectId,requestId,version,jobId:UUID|null,status:"cancelled",providerCancellationRequested:false,newProviderCallStarted:false}`。

取消 request：只允许 pending/未提交；同事务取消关联 pending/approved 提案。取消 job：只允许原服务确认 queued/preparing 且 provider_task_id 为空，撤销 lease；已 applied 提案保留已执行事实，job 变 cancelled。此工具没有供应商远程取消能力，不把“发出了取消请求”当作已取消。

submitting/submit_unknown 为 CANCEL_RESULT_UNKNOWN，运行中为 CANCEL_UNSUPPORTED；取消与确认/Worker 抢占互斥。原键重放原回执；不同键遇已 cancelled 可返回稳定 cancelled 事实，不再产生副作用。不返回退款承诺或把遗留 reservedCents 当作本期计费。

### 8.4 mcp_retry_generation_ingest

输入 `{idempotencyKey,projectId,jobId}`。

输出 `{projectId,jobId,status:"ingesting",reusedResult:true,newProviderCallStarted:false}`。

共享恢复服务判定允许才执行；保留原 jobId、resultAssetId、结果定位及血缘。只重新下载/验证/存储既有结果，不生成新结果；下载失败不会自动变成模型重生成。后续用 get_generation 查询。

## 9. 提案和 Web 确认契约

### 9.1 GenerationProposal

在 V1 Proposal 的基础上加入 `contractVersion:1|2`；生成提案的明确投影如下：

```ts
type ProposalStatus = 'pending' | 'approved' | 'applied' | 'rejected' | 'cancelled'
  | 'expired' | 'stale' | 'invalidated';
type GenerationProposal = {
  id: UUID;
  contractVersion: 2;
  kind: 'generation_submit';
  projectId: UUID;
  status: ProposalStatus;
  payloadHash: Hash;
  summary: string;
  generation: {
    requestId: UUID;
    version: Version;
    inputHash: Hash;
    dependencyHash: Hash;
    estimateHash: Hash;
  };
  validation: {canApprove: boolean; canApply: boolean; issues: FieldIssue[]};
  approval: null | {approvedAt: Instant; payloadHash: Hash};
  expiresAt: Instant;
  reviewUrl: string;
  result: GenerationApplyResult | null;
};
type GenerationApplyResult = {
  kind: 'generation_submit';
  projectId: UUID;
  requestId: UUID;
  requestVersion: Version;
  jobId: UUID;
  jobStatus: 'queued';
  historyUrl: string;
};
```

GenerationApplyResult.jobStatus 是执行时回执的 queued，不是当前任务状态；重放保持原回执，当前状态读 get_generation。payloadHash 覆盖准确请求版本、规范化输入/依赖/消费快照；服务端不把可变 current 输入作为执行内容。

get_proposal 按 kind 返回严格联合（生成分支如上，其余继承 V1）；list_proposals 可增加 `contractVersion?:1|2`，其原 projectId/status/kind/limit/cursor 都必须有效。生成列表项附 `{generation:{requestId,version}|null}` 与 result 身份摘要，帮助恢复。

生成提案有效期为 min(创建后 24h, 内置消费预估 expiresAt)；个人 none 为 24h。preflight 的 10min 只限制 prepare/revise，准备成功后以已冻结提案有效期为准，不需要把已准备提案再次套用 preflight 过期检查。

### 9.2 mcp_apply_proposal

输入沿用 `{proposalId,expectedPayloadHash}`。输出 `{proposalId,status:"applied",result}`，生成 result 为 GenerationApplyResult；其他 kind 继承 V1。

执行条件：当前有效的发起连接、正确产品解释器、准确 hash、pending/approved、未过期、最新 pending 请求版本、冻结模型/资产/设定/消费依赖仍成立、并发允许。全部在与创建任务相同事务内检查，供应商调用不在事务内发生。

旧 apply 回执优先返回，不因 Worker 已运行或模型后来改动而重复提交。Web 直接确认同一请求也写关联提案/回执；不得另起生成。CONCURRENCY_LIMIT/Worker 暂时离线可原提案稍后重试，但到期或依赖变化仍需重新准备。

MCP 不再因缺少人工批准返回 APPROVAL_REQUIRED。模型、依赖和报价变化仍由业务校验阻断；事务故障可用原身份重试。无需 approvedBy、confirmed 或 autoApprove 参数，执行后不补造批准记录。

### 9.3 mcp_cancel_proposal

输入 `{proposalId,expectedPayloadHash}`，输出 `{id,status:"cancelled"}`。生成提案取消同时取消相应 pending 请求；applied 不允许撤回，只能在 job 可取消时调用 cancel_generation。reject、expire、改版的失效也在请求/提案查询中一致体现，不留下看似可提交的孤立卡。

### 9.4 Web 配套（不是 MCP 工具）

现有 Cookie 路由保留，批准/执行前复用 V2 依赖校验。新增拟议路由：

`POST /api/agent-proposals/approve-batch`

```ts
type BatchApproveInput = {
  commandId: UUID;
  projectId: UUID;
  proposals: Array<{proposalId: UUID; expectedPayloadHash: Hash}>; // 1–20，去重
};
type BatchApproveOutput = {
  batchId: UUID;
  projectId: UUID;
  items: Array<{proposalId: UUID; status: 'approved'}>;
  submittedJobs: 0;
};
```

仅接受同项目 V2 generation_submit，状态 pending 或已批准且完全相同 hash。全部条目通过归属、发起 Token、到期、请求版本和依赖检查才原子提交。任一失败返回 BATCH_APPROVAL_BLOCKED，details.issues 为 `{proposalId,code,message}[]`，本次无条目获得新批准。commandId 幂等重放回原批次；同 ID 不同输入冲突。

UI 显示准确提示词/模型版本/参考文件和有效参数，按精确微元累加已计价条目，同时显示个人模型未计价数量，不能给出包含未知费用的“总价”。批量批准不提交任务，Agent 之后逐项 apply；若后续某项失败，不回滚已实际提交的其他任务。

Web 工坊修改、确认、取消 MCP 来源卡片时也必须走共享服务，维护版本与关联状态。精确链接由服务生成，例如 `/?project=<id>&request=<id>&requestVersion=<n>#workshop`；实施时 Workbench 需实际解析并定位，不只返回当前 UI 忽略的查询参数。

## 10. 素材查看、采用与互动编排

V2 使用 [V1 编辑提案](13-external-agent-mcp-api.md#73-互动片段和复核) 的语义操作。片段统一以 `activity` 表达玩法。按 `activities.primitives` 核对停帧目标，按 `advanced` 核对计时、隔离组件和检查点，按 `gameCreation` 核对样式和成就。不要覆盖整份时间线 JSON。

| 目标 | 确切操作/输入字段 | 约束 |
| --- | --- | --- |
| 查看图片 | `mcp_inspect_asset {projectId,assetId,kind:"image",maxDimension?}` | ready，受限输出；多模态不支持时明确告知 |
| 查看视频帧 | `mcp_inspect_asset {projectId,assetId,kind:"video_frames",times,maxDimension?}` | times 为实际视频秒数，最多 4 帧 |
| 保存生成图为设定 | `reference.upsert {referenceId,category,name,description,assetIds}` | 新设定使用 new: ID；仍需准备并执行编辑提案 |
| 插入生成图片 | `media.insert {sceneId,clipId,assetId,startTime,duration,role,sourceStart?,trackId?,rect?}` | 图像 duration 由作者明确指定，角色 main/overlay |
| 插入生成视频 | `generated_video.insert {sceneId,jobId,clipId,startTime}` | 单项采用提案，服务读取真实视频时长 |
| 替换生成视频 | `generated_video.replace {sceneId,clipId,jobId,shorterPolicy?}` | 单项采用；默认 reject，允许显式 shorten |
| 调整片段 | V1 的 media.update/move/trim/split、音轨和场景操作 | 保留未触及字段、使用真实 clipId 与新 revision |
| 编排互动 | `activity.upsert {sceneId,interactionId,label,startTime,duration,activity,connections?}` | `activity` 包含完整目标、完成规则和出口。`connections[]` 以 `exitId` 指向 `targetSceneId` |
| 修改局部配置 | `activity.target.patch` 或 `component.patch` | 前者按 `targetId` 调整原生目标，后者修改隔离组件实例 |
| 单独更改连线 | `exit.set {sourceSceneId,exit,targetSceneId}` | 默认出口用 `{kind:"default"}`，互动出口用 `{kind:"activity",interactionId,exitId}` |
| 按结果计分 | `activity.effects`、`activity.targets[].options[].effects`、`activity.targets[].effects`、顶层 `timeoutEffects` | 依次对应成功、最终选项、成功命中的计时目标、原生计时超时。详见 [Spec 19](19-mcp-game-creation-api.md#计分) |
| 换片后复核 | `interaction.review {sceneId,interactionId,expectedReviewFingerprint,note}` | 先修正时间和位置，再以当前指纹和核对说明提交。MCP 可直接执行 |
| 移除互动 | `interaction.remove {sceneId,interactionId}` | 删除完整片段与其出口边 |

get_asset/list_assets 的 generated 来源必须关联到真实 job/request/version；不能通过文件名或模型标签判断。生成图片与生成视频都保留血缘。用户仍可使用既有媒体操作编辑已生成资产，但必须经过同一 ready/归属/引用校验和影响复核，不能用普通媒体替换绕过视频换片复核。

预演与执行使用同一组稳定 ID。执行后保存 `result.idMap` 和 `result.revision`，用真实 ID 和新修订读取 `mcp_get_scene`。`clips` 返回实际时长、完整 `activity`、`authorAlias`、`timeoutEffects` 和复核状态，`summary.outputs` 返回连线目标。再用 `mcp_get_project(view:"edges")` 对照出口。Worker 完成不会修改项目修订，采用与编排才会修改。

## 11. 校验、试玩和交付

模拟采用 [V1 第 9.2 节](13-external-agent-mcp-api.md#92-mcp_simulate_playthrough) 的同一组事件。先 `advance` 到窗口，再发送 `activity`、`temporal` 或 `component`。用 `expectedEndSceneId` 和 `expectedAchievements` 分别断言结局与计分。检查点测试使用同一会话的 `save` 和 `restore`。校验、预览、冻结、导出和发布输入沿用 V1。V2 对 get_version 增加以下字段。

```ts
type DeliveryProjection = {
  deliveryState: 'frozen_private' | 'build_queued' | 'building' | 'ready' | 'failed';
  nextAction: 'none' | 'request_publication' | 'poll' | 'review_build_failure';
};
```

没有 build 的私有冻结版本为 frozen_private、pollAfterMs=null，可根据用户是否要发布给 request_publication 或 none，不得宣称正在构建。只有真实 build 排队/运行才返回相应状态和轮询。ready publicUrl 仅在已执行的 unlisted 构建成功时存在。

分开记录 MCP 调用、供应商入库、采用、结构检查、分支与结算模拟、浏览器试玩、发布及导出结果。`structure` 检查工程结构，`publish` 是发布前预检。模拟能验证连点计数与截止时间，实际手感、触控命中、遮挡、组件运行和音画仍需真实播放器验证。

## 12. 错误与恢复表

除 V1 公共错误外，下表是 V2 工坊错误规范。reasonCode 可用于 actions/FieldIssue；正式错误 code 必须在 Schema 中枚举并测试。

| code | details 允许字段 | retryable / 下一步 |
| --- | --- | --- |
| API_VERSION_MISMATCH | requiredApiVersion | false / use_v2 |
| NOT_FOUND | 无 | false，不泄露他人目标存在性 |
| MODEL_CHANGED | modelId,expectedVersion,currentVersion | false / refresh_model 后新预估 |
| MODEL_UNAVAILABLE | modelId,issues | false / open_workshop；不自动换模型 |
| WORKER_OFFLINE / TEMPORARY_UNAVAILABLE | 无 | true + retryAfterMs / retry_same_request |
| CONCURRENCY_LIMIT | projectId | true + retryAfterMs / retry_same_request；不新建任务 |
| GENERATION_INPUT_INVALID | issues | false / correct_input |
| PREFLIGHT_INVALID | 无 | false / reestimate；proof 错误/错用户/签名失效 |
| PREFLIGHT_EXPIRED | 无 | false / reestimate |
| INPUT_CHANGED | 无 | false / reestimate |
| DEPENDENCY_CHANGED | issues | false / reestimate；目标归属不存在仍 NOT_FOUND |
| ESTIMATE_UNAVAILABLE / ESTIMATE_CHANGED | issues | false / reestimate |
| REQUEST_VERSION_CONFLICT | requestId,expectedVersion,currentVersion | false / open_workshop 或读最新版后改版 |
| REQUEST_NOT_EDITABLE / REQUEST_UPGRADE_REQUIRED | requestId,currentVersion | false / open_workshop；可另建准确请求 |
| PROPOSAL_STATE_CONFLICT | proposalId（若有） | false / 读取实际状态 |
| PROPOSAL_STALE / PROPOSAL_EXPIRED / PROPOSAL_INVALIDATED | proposalId,reviewUrl | false / 修订或重新准备，旧提案不可重用 |
| BATCH_APPROVAL_BLOCKED（仅 Web） | issues:[{proposalId,code,message}] | false / 修正列表后新批次 |
| GENERATION_RETRY_UNSAFE | jobId,historyUrl | false / open_workshop；禁止自动重发 |
| CANCEL_RESULT_UNKNOWN / CANCEL_UNSUPPORTED | jobId,historyUrl | false / open_workshop |
| INGEST_RETRY_UNAVAILABLE | jobId,historyUrl | false / 读取最新状态 |
| RESULT_NOT_READY / RESULT_UNAVAILABLE | jobId,assetId?,issues | false / poll 或检查素材，不采用 |
| GENERATION_STATE_UNSUPPORTED（查询 issue / 动作拒绝） | requestId,jobId?,historyUrl | 查询返回 needs_attention；动作拒绝时 false / open_workshop |
| IDEMPOTENCY_CONFLICT | 无 | false，读取原回执；改输入使用新键 |
| REQUEST_IN_PROGRESS / RATE_LIMITED | 无 | true + retryAfterMs / retry_same_request |
| SNAPSHOT_CHANGED / INVALID_CURSOR | 无 | false / 重新首页查询 |

下层 INVALID_GENERATION_REQUEST、MODEL_CONFIG_CHANGED、ESTIMATE_STALE、REFERENCE_SELECTION_CHANGED、RETRY_SOURCE_CHANGED 等由白名单映射为上述公共 code；未知下层错误统一去敏为 INTERNAL_ERROR，不把所有含 code 属性的异常直接透出。

## 13. 端到端调用样例

### 13.1 创作与恢复顺序

1. get_account → list_projects；新项目走 create_project_proposal → apply，得到真实 projectId。
2. get_workshop → list_generation_models(image) → get_generation_model；不预先猜测模型参数。
3. estimate_generation → 保存 normalizedInput/preflight → prepare_generation；批量准备多张独立图片时各用独立幂等键。
4. Web 审阅具体请求 → apply_proposal；get_generation 按 pollAfterMs 查询至 succeeded、results 非空。
5. inspect_asset → reference.upsert 编辑提案 → apply；取得真实 referenceId。
6. list_generation_models(video) → get_generation_model；按实际模式将图片放进 media，并以同 refKey 关联设定 → estimate/prepare/apply。
7. 视频 ready → 生成视频单项采用提案 → apply → 读取真实 clipId/时长及最新 revision。
8. 通过 `mcp_create_edit_proposal` 编排互动、出口及成就，执行后按 `idMap` 和修订回读。换片时先修正，再复核。
9. `mcp_validate_project` 检查结构，`mcp_simulate_playthrough` 分别验证各项输入、超时和结算，`mcp_get_preview` 打开浏览器试玩。按交付需要进行发布预检、冻结或导出。公开发布另建 publication 提案。
10. 中断后 list_generations 按项目/state/source 找回，get_generation/get_proposal 精确查询，再执行 nextAction；不从“新建项目/再次生成”重跑。

### 13.2 请求示例（只演示形状，不是可执行的付费请求）

以下 UUID、mode/参数来自假设的测试目录，实际必须用服务返回值；示例提示词长度、角色和字段均遵循本契约。

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "mcp_estimate_generation",
    "arguments": {
      "projectId": "11111111-1111-4111-8111-111111111111",
      "modelId": "22222222-2222-4222-8222-222222222222",
      "modelVersion": 1,
      "providerVersion": 1,
      "outputKind": "video",
      "mode": "first_frame",
      "prompt": "雾港灯塔的灯光缓慢扫过海面，保持参考图的构图。",
      "parameters": {"duration": 8, "ratio": "16:9"},
      "media": [{
        "assetId": "33333333-3333-4333-8333-333333333333",
        "role": "first_frame",
        "refKey": "44444444-4444-4444-8444-444444444444",
        "alias": "灯塔参考"
      }],
      "referenceSelections": [{
        "referenceId": "ref-lighthouse",
        "assetId": "33333333-3333-4333-8333-333333333333",
        "refKey": "44444444-4444-4444-8444-444444444444"
      }]
    }
  }
}
```

下面伪客户端示例完整表达参数衔接；`client` 是已连接并认证的 MCP SDK Client，`input` 是上述从真实目录组装的 GenerationInput，`key` 是调用者持久保存的 UUID。代码仅准备；后续通过 mcp_apply_proposal 直接执行，无需 Web 批准。

```ts
const estimateResult = await client.callTool({
  name: 'mcp_estimate_generation',
  arguments: input,
});
const estimate = estimateResult.structuredContent;
if (!estimate?.ok || !estimate.data.canPrepare) {
  throw new Error('需要先修正预估返回的问题');
}
const preparedResult = await client.callTool({
  name: 'mcp_prepare_generation',
  arguments: {
    idempotencyKey: key,
    input: estimate.data.normalizedInput,
    expectedPreflight: estimate.data.preflight,
  },
});
const prepared = preparedResult.structuredContent;
if (!prepared?.ok) throw new Error('准备失败；按公共错误策略恢复');
// 保存 projectId、requestId、version、proposal.id、payloadHash 与幂等键。
// 向用户展示服务返回的 reviewUrl；获批后才调用 apply_proposal。
```

例如准备完成后用户修改了描述：先用完整新输入再 estimate，然后 revise：

```ts
const revisedResult = await client.callTool({
  name: 'mcp_revise_generation',
  arguments: {
    idempotencyKey: revisionKey,
    projectId: prepared.data.projectId,
    requestId: prepared.data.requestId,
    baseVersion: prepared.data.version,
    input: revisedEstimate.data.normalizedInput,
    expectedPreflight: revisedEstimate.data.preflight,
  },
});
```

`revisionKey` 为新 UUID，`revisedEstimate` 为已成功校验的新预估；不得沿用旧 preflight/approval。旧版本仍可查询，但不能提交。

### 13.3 恢复决策

| 观察到的事实 | 正确操作 |
| --- | --- |
| prepare/apply 网络断开，是否成功未知 | 原键/原 proposalId 重放或查列表，不新建请求 |
| submit_unknown / needs_attention | 返回历史核对位置，保留任务，禁止自动重生成 |
| failed 且 retryIngest.allowed | retry_generation_ingest，等原素材 ready |
| failed 且 regenerate.allowed | 新 estimate/prepare(retryOfJobId)/apply |
| 内容不满意但生成成功 | 保留原素材，新创作请求、新预估和执行 |
| 素材 ready，但编辑 revision 冲突 | 重读目标并创建新编辑提案，不重新生成 |
| 私有版本 frozen_private | 交付私有试玩/导出，按用户目的决定是否请求发布 |

## 14. 契约验证与文档维护

以 [V2 契约](../../InfiniteInteraction/shared/mcp-contracts-v2.ts) 及其复用的 [编辑与模拟类型](../../InfiniteInteraction/shared/mcp-contracts.ts) 为准，逐项对照工具清单、字段和示例。新字段、状态、金额单位须同步更新文档。预估规范化、proof、状态映射、动作判定和 DTO 需可单元测试，事务、并发、恢复和跨账号使用集成测试。

工具 annotations：R 的 readOnlyHint=true；P/W=false；具备服务端幂等的准备/改版/取消/恢复/apply 声明 idempotentHint=true；apply 可能提交外部生成或公开作品，openWorldHint/destructiveHint 按完整分发能力标注。annotations 不构成授权。

完整验收以 [实现方案 §11](14-external-agent-mcp-implementation-v2.md#11-验证策略与验收条件) 为准，尤其不得用上传图片 Demo、模拟供应商成功或单个工具返回 ok=true 代替真实生成到互动制作全流程。本稿不声明 V2 已可在当前部署调用。
