#!/bin/bash
cd "$(dirname "$0")"
exec .runtime/node/bin/node scripts/stop.mjs 2>/dev/null || exec node scripts/stop.mjs
