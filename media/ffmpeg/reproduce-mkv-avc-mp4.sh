#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node scripts/package-mkv-avc-mp4.mjs --rebuild
