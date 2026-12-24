#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
export COPYFILE_DISABLE=1
unset NODE_OPTIONS NODE_PATH
umask 022
for file in SKILL.md launcher/main.mjs viewer/index.html viewer/app.js viewer/style.css viewer/THIRD-PARTY-NOTICES.txt core/project.mjs core/schema.json open.command examples/story/project.json examples/draft/project.json; do
  [[ -s "$file" ]] || { echo "缺少 $file" >&2; exit 1; }
done
mkdir -p dist
stage="$(mktemp -d "$PWD/dist/.release.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
release="$stage/II-Local"
dir="$release/payload"
mkdir -p "$dir"
(cd packaging/runtime; shasum -a 256 -c SHA256SUMS)
tar -xzf packaging/runtime/node-24.24.0-arm64.tar.gz -C "$dir"
mv "$dir/LICENSE" "$dir/NODE-LICENSE.txt"
[[ "$(shasum -a 256 "$dir/bin/node" | cut -d ' ' -f1)" == 5055b0ac462f4ff075e7d071effbde832f32be73b3ffb4abc6825a02d61e622d ]]
[[ "$("$dir/bin/node" -v)" == v24.24.0 ]]
bash packaging/build-frames.sh "$dir"
cp -R SKILL.md references launcher viewer core examples open.command packaging/NOTICE.md "$dir/"
for doc in README.md LICENSE; do if [[ -f "$doc" ]]; then cp "$doc" "$dir/"; fi; done
cp packaging/{Install.command,Uninstall.command,README.md} "$release/"
chmod 755 "$release"/*.command "$dir/open.command" "$dir/bin/node"
(
  cd "$dir"
  [[ -z "$(find . ! -type d ! -type f -print -quit)" ]] || { echo '不允许打包链接或特殊设备' >&2; exit 1; }
  find . -name .DS_Store -delete
  [[ -z "$(find . -mindepth 1 \( -name '.*' -o -name node_modules -o -name '*.key' -o -name '*.pem' \) -print -quit)" ]] || { echo '请清理隐藏文件和开发目录' >&2; exit 1; }
  find . -type f ! -name SHA256SUMS -print0 | LC_ALL=C xargs -0 shasum -a 256 > SHA256SUMS
  shasum -a 256 -c SHA256SUMS >/dev/null
)
archive=ii-local-studio-macos-arm64.zip
(cd "$stage"; zip -q -X -r -1 "$archive" II-Local)
if [[ -e dist/II-Local ]]; then
  [[ -f dist/II-Local/payload/SHA256SUMS && ! -L dist/II-Local ]] || { echo "发行物目录已占用" >&2; exit 1; }
  mv dist/II-Local "$stage/old"
fi
mv "$release" dist/
mv "$stage/$archive" dist/
(cd dist; shasum -a 256 "$archive" | tee "$archive.sha256")
