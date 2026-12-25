#!/bin/zsh
set -eu
kit="${0:A:h}"
if (( $# == 0 )); then
  folder=$(/usr/bin/osascript -e 'POSIX path of (choose folder with prompt "选择包含 project.json 的作品文件夹")')
  result=$("$kit/bin/node" "$kit/launcher/main.mjs" "$folder")
  link=$(print -r -- "$result" | "$kit/bin/node" -p 'JSON.parse(require("fs").readFileSync(0)).url')
  /usr/bin/open "$link"
else
  exec "$kit/bin/node" "$kit/launcher/main.mjs" "$@"
fi
