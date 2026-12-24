#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
tmp="$(mktemp -d "${TMPDIR:-/tmp}/ii-local-test.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp/全新用户"
unset CODEX_HOME NODE_PATH NODE_OPTIONS
mkdir "$HOME"
cp -R examples/story "$HOME/作品"
unzip -q dist/ii-local-studio-macos-arm64.zip -d "$tmp"
cd "$tmp/II-Local"
./Install.command
app="$HOME/.codex/skills/ii-local-studio"
"$app/open.command" "$HOME/作品" --check | "$app/bin/node" -e 'const data=JSON.parse(require("node:fs").readFileSync(0)); if (!data.playable) throw Error("示例未通过校验")'
"$app/bin/node" -v
printf '%s\n' 'clean install and validation OK'
./Install.command
[[ -s "$app/.ii-install" ]]
./Uninstall.command
[[ ! -e "$app" && -f "$HOME/作品/project.json" ]]
[[ "$(find "$HOME/.codex/ii-local-studio-backups" -name SKILL.md | wc -l)" -eq 2 ]]
printf '%s\n' 'upgrade, uninstall, backup and work preservation OK'
export CODEX_HOME="$HOME/测试目录"
mkdir -p "$CODEX_HOME/skills/ii-local-studio"
if ./Install.command; then exit 1; fi
rmdir "$CODEX_HOME/skills/ii-local-studio"
echo 'changed' >> payload/SKILL.md
if ./Install.command; then exit 1; fi
[[ ! -e "$CODEX_HOME/skills/ii-local-studio" ]]
printf '%s\n' 'unmanaged path rejection and altered file rejection OK'
