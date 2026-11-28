#!/bin/bash
# คลิกไฟล์นี้: เตรียม Node/npm เปิดเว็บ Cloudflare และหน้า QR อัตโนมัติ
set -euo pipefail
cd "$(dirname "$0")"
pause_on_error() {
  status=$?
  if [ "$status" -ne 0 ] && [ "$status" -ne 130 ] && [ -t 0 ]; then
    echo; read -r -p "  เปิดไม่สำเร็จ ดูข้อความด้านบน แล้วกด Enter เพื่อปิด " _ || true
  fi
}
trap pause_on_error EXIT
usable() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }
case "$(uname -s)" in Darwin) OS=darwin;; Linux) OS=linux;; *) echo 'Use start.bat on Windows'; exit 1;; esac
case "$(uname -m)" in arm64|aarch64) ARCH=arm64;; x86_64) ARCH=x64;; *) echo 'Unsupported CPU'; exit 1;; esac
LOCAL_NODE="$PWD/.runtime/node/bin/node"
if [ -z "${FORCE_PORTABLE_NODE:-}" ] && command -v node >/dev/null 2>&1 && usable "$(command -v node)"; then
  NODE="$(command -v node)"
elif [ -x "$LOCAL_NODE" ] && usable "$LOCAL_NODE"; then
  NODE="$LOCAL_NODE"
else
  echo '  Preparing a private Node.js LTS runtime (first run needs internet)...'
  mkdir -p .runtime
  STAGING="$(mktemp -d "$PWD/.runtime/bootstrap.XXXXXX")"
  CHANNEL='https://nodejs.org/dist/latest-v24.x'
  curl -fsSL --connect-timeout 15 --max-time 60 --retry 3 "$CHANNEL/SHASUMS256.txt" -o "$STAGING/SHASUMS256.txt"
  FILE="$(awk -v suffix="-${OS}-${ARCH}.tar.gz" '$2 ~ /^node-v24\./ && substr($2,length($2)-length(suffix)+1)==suffix { print $2; exit }' "$STAGING/SHASUMS256.txt")"
  [ -n "$FILE" ] || { echo 'No compatible Node.js release'; exit 1; }
  curl -fL --connect-timeout 15 --max-time 300 --retry 3 "$CHANNEL/$FILE" -o "$STAGING/node.tar.gz"
  EXPECTED="$(awk -v f="$FILE" '$2==f {print $1}' "$STAGING/SHASUMS256.txt")"
  if command -v shasum >/dev/null 2>&1; then ACTUAL="$(shasum -a 256 "$STAGING/node.tar.gz" | awk '{print $1}')"; else ACTUAL="$(sha256sum "$STAGING/node.tar.gz" | awk '{print $1}')"; fi
  [ -n "$EXPECTED" ] && [ "$EXPECTED" = "$ACTUAL" ] || { echo 'Node.js checksum mismatch; please run again'; exit 1; }
  mkdir "$STAGING/ready"
  tar -xzf "$STAGING/node.tar.gz" -C "$STAGING/ready" --strip-components=1
  usable "$STAGING/ready/bin/node" || { echo 'Downloaded Node.js cannot run'; exit 1; }
  if [ -e .runtime/node ]; then mv .runtime/node "$STAGING/previous-node"; fi
  mv "$STAGING/ready" .runtime/node
  rm -rf "$STAGING"
  NODE="$LOCAL_NODE"
fi
"$NODE" scripts/start.mjs "$@"
