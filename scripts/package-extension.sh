#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

out=${1:-dist}
mkdir -p -- "$out"
out=$(cd "$out" && pwd)
version=$(node -e '
  const manifest = require("./manifest.json");
  if (manifest.manifest_version !== 3 || !/^\d+(\.\d+){2}$/.test(manifest.version)) {
    throw Error("Expected Manifest V3 and a three-part version");
  }
  process.stdout.write(manifest.version);
')
name="QR_Lite-$version"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
install="$tmp/$name"
mkdir -p "$install"
cp -R -- LICENSE README.md manifest.json worker.js decoder.js caoliao.js bubble.js \
  result.css result.html result.js settings.html settings.js icons vendor "$install/"
mkdir -p "$install/tests"
cp -- tests/qr-demo.html tests/demo-qr.png "$install/tests/"
(cd "$tmp" && zip -q -r "$name.zip" "$name")
unzip -tq "$tmp/$name.zip"
cp -- "$tmp/$name.zip" "$out/$name.zip"
(cd "$out" && sha256sum "$name.zip" | tee "$name.zip.sha256" && sha256sum -c "$name.zip.sha256")
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'name=%s\n' "$name" >> "$GITHUB_OUTPUT"
fi
