#!/bin/bash
# เปิดเว็บและ Cloudflare พร้อม QR ด้วยตัวติดตั้งเดียวกัน
set -euo pipefail
cd "$(dirname "$0")"
exec /bin/bash ./start.command
