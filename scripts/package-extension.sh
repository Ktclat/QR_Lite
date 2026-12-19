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
install="$tmp/extension"
mkdir -p "$install"
cp -R -- LICENSE README.md INSTALL.txt manifest.json worker.js decoder.js caoliao.js bubble.js \
  result.css result.html result.js icons vendor "$install/"
mkdir -p "$install/tests"
cp -- tests/qr-demo.html tests/demo-qr.png "$install/tests/"
# The folder created by Windows “Extract All” is itself the extension root.
(cd "$install" && zip -q -r "$tmp/$name.zip" .)
unzip -tq "$tmp/$name.zip"
# Refuse to publish if a package ever adds the extra directory level back.
unzip -p "$tmp/$name.zip" manifest.json | cmp - "$install/manifest.json"
cp -- "$tmp/$name.zip" "$out/$name.zip"
(cd "$out" && sha256sum "$name.zip" | tee "$name.zip.sha256" && sha256sum -c "$name.zip.sha256")
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  read -r digest _ < "$out/$name.zip.sha256"
  printf 'name=%s\nsha256=%s\n' "$name" "$digest" >> "$GITHUB_OUTPUT"
fi
