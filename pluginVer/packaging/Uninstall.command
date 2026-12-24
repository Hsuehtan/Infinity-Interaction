#!/bin/zsh -f
set -eu
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
home="${CODEX_HOME:-$HOME/.codex}"
[[ "$home" == /* && "$home" != / ]] || exit 1
base="$home/skills"
target="$base/ii-local-studio"
[[ -e "$target" ]] || { print '未安装。'; exit 0; }
lock="$base/.ii-local-studio.lock"
mkdir "$lock" 2>/dev/null || { print -u2 '正在安装或卸载。'; exit 1; }
trap 'rmdir "$lock"' EXIT
[[ ! -L "$target" && -f "$target/.ii-install" && "$(<"$target/.ii-install")" == ii-local-studio/1 ]] || { print -u2 '非本安装包管理的目录，不做改动。'; exit 1; }
mkdir -p "$home/ii-local-studio-backups"
dest="$(mktemp -d "$home/ii-local-studio-backups/removed.XXXXXXXX")"
mv "$target" "$dest/"
print -r -- "已从 Codex 移除，保留备份 $dest，未删除任何工程。"
