# MCP 连接

## 通用客户端

服务需已部署并启用 V2。本 Skill 不负责启动数据库、Worker 或服务。登录工作台「外部 Agent → 创建连接」，设置名称和有效期。Token 只显示一次，由用户存入客户端安全配置，不粘贴到聊天或文档。

选择 Streamable HTTP，URL 使用工作台显示的 `https://<部署域名>/api/mcp/v2`。本地示例为 `http://127.0.0.1:3100/api/mcp/v2`。远程 Agent 的 localhost 指向自身，应使用其可访问的服务地址。

通过安全存储或环境变量注入 `Authorization: Bearer <Token>`。让客户端 SDK 处理 initialize、tools/list、tools/call，不手写第二套 JSON-RPC。枚举工具并调用 `mcp_get_account({})`、`mcp_list_projects({limit:10})`，确认 ok、API 2 和正确账号。以运行时 capabilities、limits 为准，不固定工具数量。

MCP Token 不等于网页登录会话。预览需要网页登录。MCP 按 `agent_managed` 提案策略执行，网页审阅使用独立会话。上传下载使用返回的同源专用文件通道，不能把 Bearer 转发到任意域名。

## Codex

已有连接时直接复用。需要持久连接时，在客户端使用的 `config.toml` 中只合并下面这一项。

```toml
[mcp_servers.infinite_interaction]
url = "http://127.0.0.1:3100/api/mcp/v2"
bearer_token_env_var = "INFINITE_INTERACTION_MCP_TOKEN"
enabled = true
```

环境变量必须存在于启动 MCP 客户端的进程中。在外部终端 export 不会改变已启动桌面应用的环境。使用客户端支持的凭据入口并重新连接。

仅需临时连接时，用 zsh 启动一次 CLI。下列命令不会写持久配置或安装 Skill。

```zsh
read -rs 'INFINITE_INTERACTION_MCP_TOKEN?MCP Token（隐藏输入）：'
print
export INFINITE_INTERACTION_MCP_TOKEN
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost"
export no_proxy="$NO_PROXY"
codex \
  -c 'mcp_servers.infinite_interaction.url="http://127.0.0.1:3100/api/mcp/v2"' \
  -c 'mcp_servers.infinite_interaction.bearer_token_env_var="INFINITE_INTERACTION_MCP_TOKEN"' \
  -c 'mcp_servers.infinite_interaction.enabled=true' \
  '仅调用 Infinite Interaction 的 mcp_get_account 和 mcp_list_projects 验证连接，不修改数据。'
unset INFINITE_INTERACTION_MCP_TOKEN
```

如果复用旧守护进程导致环境未更新，先查 `codex --help`，仅在支持时使用 `--no-daemon`，否则按客户端说明重启。字段依据 [官方 MCP 文档](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)。

## 排错

| 现象 | 处理 |
| --- | --- |
| 无工具 | 检查启用状态、工具过滤、连接日志，重新发现工具 |
| 401、Token 过期/撤销 | 请用户更新安全配置，不搜索磁盘获取密钥 |
| 403 | 核对账号、项目归属与权限 |
| API 1 | `/api/mcp` 是 V1，切换 `/api/mcp/v2` |
| MCP_V2_DISABLED/503 | 请维护者检查 V2 开关、服务前置条件，不自动改部署 |
| GET 405 | 本服务仅接受 MCP POST，用初始化和只读调用验证连接 |
| 本地连接拒绝 | 核对主机、端口、服务与代理绕过 |
| 429 | 遵循 retryAfterMs，有界退避。持续失败报告 traceId |

换 Token 后原提案可能仍绑定此前的连接。先查状态和执行结果，核对作者授权，避免重复操作。
