#!/bin/bash
set -euo pipefail
dest="${1:?expected payload directory}/bin"
mkdir -p "$dest"
cache=$(mktemp -d "${TMPDIR:-/tmp}/ii-frames.XXXXXXXX")
trap 'rm -rf -- "$cache"' EXIT
/usr/bin/xcrun swiftc -O -target arm64-apple-macosx12.0 -module-cache-path "$cache" "$(dirname "$0")/ExtractFrame.swift" -o "$dest/ii-frame"
chmod 755 "$dest/ii-frame"
