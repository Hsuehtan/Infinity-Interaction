#!/bin/zsh -f
set -eu
set -o pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset NODE_OPTIONS NODE_PATH
cd "${0:A:h}"
stop() { print -ru2 -- "$1"; exit 1; }
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || stop "此安装包适用于 Apple 芯片 Mac。"
home="${CODEX_HOME:-$HOME/.codex}"
[[ "$home" == /* && "$home" != / ]] || stop "请检查 Codex 用户目录。"
base="$home/skills"
target="$base/ii-local-studio"
marker='ii-local-studio/1'
[[ ! -L "$target" ]] || stop "目标是链接，为保护已有文件已停止安装。"
if [[ -e "$target" ]]; then
  [[ -f "$target/.ii-install" && "$(<"$target/.ii-install")" == "$marker" ]] || stop "目标已存在且不是本安装包管理的 Skill，未覆盖。"
fi
mkdir -p "$base"
lock="$base/.ii-local-studio.lock"
mkdir "$lock" 2>/dev/null || stop "正在安装或卸载，请稍后再试。"
stage=''
backup=''
finish() {
  if [[ -n "$backup" && -d "$backup" && ! -e "$target" ]]; then mv "$backup" "$target"; fi
  if [[ -n "$stage" && -d "$stage" ]]; then rm -rf -- "$stage"; fi
  rmdir "$lock"
}
trap finish EXIT
trap 'exit 130' HUP INT TERM
stage="$(mktemp -d "$base/.ii-stage.XXXXXXXX")"
[[ -d payload && ! -L payload && -z "$(find payload ! -type d ! -type f -print -quit)" ]] || stop "发行包中含有异常路径。"
cp -R payload/. "$stage/"
(
 cd "$stage"
 shasum -a 256 -c SHA256SUMS >/dev/null || stop "文件校验失败，请重新获取完整发行包。"
 [[ -x bin/node && -x open.command && -s SKILL.md && -f launcher/main.mjs ]] || stop "发行包缺少启动文件。"
 [[ "$(bin/node -v)" == v24.24.0 ]] || stop "无法运行内置 Node.js。"
)
print -r -- "$marker" > "$stage/.ii-install"
if [[ -e "$target" ]]; then
  mkdir -p "$home/ii-local-studio-backups"
  backup="$(mktemp -d "$home/ii-local-studio-backups/previous.XXXXXXXX")/ii-local-studio"
  mv "$target" "$backup"
  print -r -- "已保留旧版本 $backup"
fi
mv "$stage" "$target"
stage=''
print -r -- "已安装到 $target"
print -r -- '在 Codex 新对话中输入 $ii-local-studio 用现有素材做一个双结局互动短片。若未发现，请重启 Codex。'
