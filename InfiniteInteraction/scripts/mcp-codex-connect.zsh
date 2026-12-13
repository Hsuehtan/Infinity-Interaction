#!/bin/zsh
# A per-launch token must reach the process that actually starts the MCP client.
set -eu

cd "${0:A:h}/.."
agent_cli=${CODEX_CLI_PATH:-/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex}
if [[ ! -x "$agent_cli" ]]; then
  agent_cli=$(command -v codex)
fi
trap 'unset INFINITE_INTERACTION_MCP_TOKEN' EXIT
if [[ -z ${INFINITE_INTERACTION_MCP_TOKEN:-} ]]; then
  read -rs 'INFINITE_INTERACTION_MCP_TOKEN?请粘贴工作台 MCP Token 并回车（输入不显示）：'
  print
fi
if [[ -z "$INFINITE_INTERACTION_MCP_TOKEN" ]]; then
  print -u2 'Token 为空，未启动连接。'
  exit 1
fi
export INFINITE_INTERACTION_MCP_TOKEN
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost"
export no_proxy="$NO_PROXY"

agent_config=(
  -c 'mcp_servers.infinite_interaction.url="http://127.0.0.1:3100/api/mcp"'
  -c 'mcp_servers.infinite_interaction.bearer_token_env_var="INFINITE_INTERACTION_MCP_TOKEN"'
  -c 'mcp_servers.infinite_interaction.enabled=true'
  -c 'mcp_servers.infinite_interaction.required=true'
)
agent_prompt='请仅使用 infinite_interaction MCP，调用 mcp_get_account 和 mcp_list_projects 验证连接。报告实际账号的 id、displayName、启用工具数量及连接结果。不要创建、修改或删除任何数据。如果连接失败，请明确报告，不要尝试获取 Token。'

if [[ ${1:-} == --verify ]]; then
  "$agent_cli" exec --ephemeral "${agent_config[@]}" "$agent_prompt"
else
  # 0.162.0-alpha.2 otherwise reuses a daemon with its own environment/config.
  "$agent_cli" --no-daemon "${agent_config[@]}" "$agent_prompt"
fi
