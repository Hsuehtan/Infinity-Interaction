#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
old="${1:?path to previous release}"
export HOME="$(mktemp -d "$PWD/.local/upgrade.XXXXXX")"
export CODEX_HOME="$HOME/.codex"
kit="$CODEX_HOME/skills/ii-local-studio"
project="$HOME/project"
cp -R examples/story "$project"
"$old/Install.command" >/dev/null
before=$(shasum -a 256 "$project/project.json")
prev=$(shasum -a 256 "$kit/viewer/app.js")
"$kit/open.command" "$project" --check >/dev/null
dist/II-Local/Install.command >/dev/null
new=$(shasum -a 256 "$kit/viewer/app.js")
[[ "$new" != "$prev" ]]
"$kit/open.command" "$project" --check >/dev/null
"$kit/open.command" "$project" --copy "$HOME/copy" >/dev/null
cmp "$project/project.json" "$HOME/copy/project.json"
dist/II-Local/Uninstall.command >/dev/null
[[ ! -e "$kit" ]]
cp -R "$CODEX_HOME"/ii-local-studio-backups/previous.*/ii-local-studio "$kit"
[[ "$(shasum -a 256 "$kit/viewer/app.js")" == "$prev" ]]
"$kit/open.command" "$project" --check >/dev/null
[[ "$before" == "$(shasum -a 256 "$project/project.json")" ]]
printf 'old=%s\nnew=%s\nproject=%s\n' "${prev%% *}" "${new%% *}" "${before%% *}"
echo "PASS isolated P0 -> P1 -> uninstall -> recover P0 from backup, unchanged project bytes"
