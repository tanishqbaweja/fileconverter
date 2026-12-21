#!/usr/bin/env bash
# Activate the pinned 6.0.4 SDK before invoking this script.
set -euo pipefail
node scripts/package-mkv-aac.mjs --rebuild
